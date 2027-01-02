// 자연 플레이 여러 시드를 병렬로: node scripts/natural-play-batch.mjs --out DIR [--seeds 1-24] [--paths knight,archmage,...]
//   [--runs 7] [--jobs 2] [--rule-decline none|all|stacked|rank:N] [--rule-pick default|fixed|random] [--economy none|basic|materials]
//   [--chapter-pick none|skip|relic|prefix|enhance|random] [--enhance-branch first|alt|random] [--boss-response none|basic|full]
//   [--relic-pick recommend|first] [--relic-play none|observe|aware] [--auto-explore off|on] [--bag-room off|on|tidy] [--field off|forest|all]
//   [--field-auto off|on|unlimited] [--field-walk-auto off|on] [--map-trait plain|random|elite|chest|event|quiet] [--first-chest on|off]
//   [--node-path chest|fight|random] [--reclimb off|on] [--node-omen ignore|seek] [--slice off|strongest|read] [--max-steps N]
// 결과는 DIR/<path>/seed-<n>.json — 이미 있는 파일은 건너뛴다(중단 뒤 이어 돌리기). 2026-10 Wave 117.
// 판마다 새 프로세스가 작업 트리의 소스를 그때 읽으므로, 측정이 읽는 소스의 지문을 DIR/source-digest.json에 남기고
//   (지문이 다른 폴더는 이어 돌리지 않는다) 도는 동안 소스가 바뀌면 그때 돌던 판을 버리고 멈춘다(원장 §197).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestSources, hashSourceFiles, watchSources } from './naturalPlay/sourceGuard.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : fallback;
};
const parseRange = (text) => text.split(',').flatMap((part) => {
    const [from, to] = part.split('-').map(Number);
    return Number.isInteger(to) ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [from];
});

const out = flag('--out', null);
if (!out) throw new Error('--out DIR is required');
if (args.includes('--map-shape')) throw new Error('--map-shape was removed in driver v6 — field maps are node maps only');
const seeds = parseRange(flag('--seeds', '1-24'));
const paths = flag('--paths', 'knight,berserker,archmage,cleric,assassin').split(',');
const jobs = Number(flag('--jobs', '2'));
const passThrough = ['--runs', '--rule-decline', '--rule-pick', '--max-steps', '--economy', '--chapter-pick', '--enhance-branch', '--boss-response', '--relic-pick', '--relic-play', '--auto-explore', '--bag-room', '--field', '--field-auto', '--field-walk-auto', '--map-trait', '--first-chest', '--node-path', '--reclimb', '--node-omen', '--slice'].flatMap((name) => (args.includes(name) ? [name, flag(name)] : []));
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'natural-play.mjs');
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 측정이 읽는 소스의 지문 — 같은 폴더의 결과는 모두 같은 소스로 만든 것이어야 짝 비교가 성립한다.
const sourceHashes = hashSourceFiles(repoRoot);
const sourceDigest = digestSources(sourceHashes);
const manifestFile = path.join(out, 'source-digest.json');
const hasResults = fs.existsSync(out) && fs.readdirSync(out, { recursive: true }).some((f) => String(f).endsWith('.json') && String(f) !== 'source-digest.json');
if (fs.existsSync(manifestFile)) {
    const recorded = JSON.parse(fs.readFileSync(manifestFile, 'utf8')).digest;
    if (recorded !== sourceDigest) {
        console.error(`natural-play: ${out}의 결과는 다른 소스로 만들었다(지문 ${recorded.slice(0, 12)} → 지금 ${sourceDigest.slice(0, 12)}) — 새 --out을 쓰거나 폴더를 비울 것`);
        process.exit(1);
    }
} else if (hasResults) {
    console.warn(`natural-play: ${out}에 소스 지문 없이 만든 결과가 있다 — 같은 소스인지 확인할 수 없어 지금 소스의 지문을 남긴다`);
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(manifestFile, `${JSON.stringify({ digest: sourceDigest, files: sourceHashes.size })}\n`);

const queue = [];
for (const seed of seeds) for (const name of paths) {
    const file = path.join(out, name, `seed-${seed}.json`);
    if (!fs.existsSync(file)) queue.push({ seed, name, file });
}
console.log(`natural-play: ${queue.length} jobs (${jobs} at a time) → ${out}`);

let failed = 0;
let discarded = 0;
let changedSource = null;
const running = new Set();
// 도는 동안 소스가 바뀌면 그때 돌던 판은 어느 소스를 읽었는지 알 수 없다 — 버리고(결과를 쓰지 않는다) 새 판을 띄우지 않는다.
//   되돌린 뒤 같은 명령을 다시 돌리면 버린 판만 다시 돈다. 되돌리지 않았으면 지문이 달라 이어 돌리기를 거부한다.
const stopWatching = watchSources(repoRoot, sourceHashes, (rel) => {
    if (changedSource) return;
    changedSource = rel;
    console.error(`natural-play: 배치가 도는 동안 소스가 바뀌었다(${rel}) — 돌던 ${running.size}판을 버리고 멈춘다`);
    for (const child of running) child.kill('SIGTERM');
});

const runOne = ({ seed, name, file }) => new Promise((resolve) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.partial`;
    const child = spawn(process.execPath, ['--import', 'tsx', cli, '--seed', String(seed), '--path', name, '--out', temp, ...passThrough], { stdio: ['ignore', 'ignore', 'pipe'] });
    running.add(child);
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => {
        running.delete(child);
        if (changedSource) { discarded += 1; fs.rmSync(temp, { force: true }); }
        else if (code === 0 && fs.existsSync(temp)) fs.renameSync(temp, file);
        else { failed += 1; console.error(`FAIL ${name} seed ${seed} (exit ${code})\n${stderr.slice(-2000)}`); }
        resolve();
    });
});

const workers = Array.from({ length: Math.max(1, jobs) }, async () => {
    while (queue.length && !changedSource) await runOne(queue.shift());
});
await Promise.all(workers);
stopWatching();
// 감시가 놓친 변화는 끝의 지문으로 한 번 더 본다 — 이미 쓴 결과가 어느 소스인지 가를 수 없으니 폴더 전체를 믿을 수 없다.
if (!changedSource && digestSources(hashSourceFiles(repoRoot)) !== sourceDigest) {
    console.error(`natural-play: 끝난 뒤 소스 지문이 시작 때와 다르다 — ${out}의 결과는 섞였을 수 있으니 폴더를 비우고 다시 돌릴 것`);
    process.exitCode = 1;
} else if (changedSource) {
    console.error(`natural-play: 소스 변경(${changedSource})으로 멈췄다 — 버린 판 ${discarded} · 남은 판 ${queue.length}. 소스를 측정 시작 때로 두고 같은 명령으로 다시 돌릴 것`);
    process.exitCode = 1;
} else {
    console.log(`natural-play: done${failed ? ` — ${failed} failed` : ''}`);
    process.exitCode = failed ? 1 : 0;
}
