// 2026-12 원장 §197 — 자연 플레이 배치는 판마다 새 프로세스가 작업 트리의 소스를 그때 읽는다. 배치가 도는 동안
// 결함 주입 시험이 `fieldNodeWalk.ts`를 몇 초씩 바꿨다 되돌린 사이에 뜬 세 판이 주입 코드를 읽었고, 결과에는 아무 표시가
// 없어 "같은 코드 · 같은 시드가 실행마다 다르다"로 보였다(원장 §196.2). 드라이버는 결정론이다 — 여기서는 소스 지문과
// 변경 감시가 그 오염을 잡는지, 배치가 지문이 다른 폴더를 이어 돌리지 않는지를 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MEASURED_SOURCE_ROOTS, digestSources, hashSourceFiles, watchSources } from '../scripts/naturalPlay/sourceGuard.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BATCH = path.join(REPO_ROOT, 'scripts', 'natural-play-batch.mjs');

const makeRepo = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'np-source-guard-'));
    fs.mkdirSync(path.join(root, 'src', 'systems'), { recursive: true });
    fs.mkdirSync(path.join(root, 'scripts', 'naturalPlay'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'systems', 'walk.ts'), 'export const pick = (a, b) => a - b;\n');
    fs.writeFileSync(path.join(root, 'scripts', 'naturalPlay', 'driver.mjs'), 'export const v = 1;\n');
    fs.writeFileSync(path.join(root, 'package.json'), '{}\n');
    return root;
};

const waitFor = async (predicate, ms) => {
    const until = Date.now() + ms;
    while (!predicate() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
    return predicate();
};

test('측정 소스는 게임 코드 · 드라이버 · 한 판 진입점 · 모듈 해석 설정이고, 저장소에 실제로 있다', () => {
    for (const root of MEASURED_SOURCE_ROOTS) assert.ok(fs.existsSync(path.join(REPO_ROOT, root)), root);
    const hashes = hashSourceFiles(REPO_ROOT);
    for (const rel of ['src/systems/fieldNodeWalk.ts', 'scripts/naturalPlay/driver.mjs', 'scripts/natural-play.mjs']) assert.ok(hashes.has(rel), rel);
});

test('지문은 파일 내용 · 집합이 같으면 같고, 한 글자만 달라도 다르다 — .DS_Store는 소스가 아니다', () => {
    const root = makeRepo();
    const file = path.join(root, 'src', 'systems', 'walk.ts');
    const original = digestSources(hashSourceFiles(root));
    assert.equal(digestSources(hashSourceFiles(root)), original, '두 번 재도 같다');
    fs.writeFileSync(file, 'export const pick = (a, b) => b - a;\n');
    assert.notEqual(digestSources(hashSourceFiles(root)), original, '내용이 바뀌면 다르다');
    fs.writeFileSync(file, 'export const pick = (a, b) => a - b;\n');
    assert.equal(digestSources(hashSourceFiles(root)), original, '되돌리면 같다');
    fs.writeFileSync(path.join(root, 'src', 'systems', 'extra.ts'), '');
    assert.notEqual(digestSources(hashSourceFiles(root)), original, '파일이 늘면 다르다');
    fs.rmSync(path.join(root, 'src', 'systems', 'extra.ts'));
    fs.writeFileSync(path.join(root, 'src', '.DS_Store'), 'finder');
    assert.equal(digestSources(hashSourceFiles(root)), original, '.DS_Store는 세지 않는다');
});

test('감시는 몇 초 만에 되돌린 편집(결함 주입)도 잡고, 같은 내용의 쓰기는 변화로 보지 않는다', async () => {
    const root = makeRepo();
    const file = path.join(root, 'src', 'systems', 'walk.ts');
    const original = fs.readFileSync(file, 'utf8');
    const changes = [];
    const stop = watchSources(root, hashSourceFiles(root), (rel) => changes.push(rel));
    try {
        fs.writeFileSync(file, original); // 같은 내용 — 변화가 아니다
        fs.writeFileSync(path.join(root, 'src', '.DS_Store'), 'finder');
        await new Promise((resolve) => setTimeout(resolve, 300));
        assert.deepEqual(changes, []);

        fs.writeFileSync(file, original.replace('a - b', 'b - a')); // 주입
        assert.ok(await waitFor(() => changes.length > 0, 3000), '주입을 잡는다');
        fs.writeFileSync(file, original); // 되돌림 — 이미 잡힌 기록은 남는다
        assert.equal(changes[0], 'src/systems/walk.ts');

        const fileRoot = path.join(root, 'package.json');
        changes.length = 0;
        fs.writeFileSync(fileRoot, '{"x":1}\n');
        assert.ok(await waitFor(() => changes.includes('package.json'), 3000), '파일 하나짜리 측정 소스도 감시한다');
    } finally {
        stop();
    }
});

test('배치는 지문이 다른 폴더를 이어 돌리지 않고, 새 폴더에는 지금 소스의 지문을 남긴다', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'np-batch-'));
    const args = [BATCH, '--out', out, '--seeds', '1', '--paths', 'knight', '--runs', '1', '--max-steps', '20', '--jobs', '1'];

    const fresh = spawnSync(process.execPath, args, { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(fresh.status, 0, fresh.stderr);
    assert.ok(fs.existsSync(path.join(out, 'knight', 'seed-1.json')));
    const manifest = JSON.parse(fs.readFileSync(path.join(out, 'source-digest.json'), 'utf8'));
    assert.equal(manifest.digest, digestSources(hashSourceFiles(REPO_ROOT)));

    fs.writeFileSync(path.join(out, 'source-digest.json'), `${JSON.stringify({ digest: 'f'.repeat(64), files: 1 })}\n`);
    fs.rmSync(path.join(out, 'knight', 'seed-1.json'));
    const mixed = spawnSync(process.execPath, args, { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(mixed.status, 1);
    assert.match(mixed.stderr, /다른 소스로 만들었다/);
    assert.ok(!fs.existsSync(path.join(out, 'knight', 'seed-1.json')), '거부하면 한 판도 돌지 않는다');
});
