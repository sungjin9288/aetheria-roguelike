// 자연 플레이 한 시드: node --import tsx scripts/natural-play.mjs --seed 1 [--path knight] [--runs 1] [--max-steps N] [--rule-decline none|all|stacked|rank:N] [--rule-pick default|fixed|random] [--economy none|basic|materials] [--chapter-pick none|skip|relic|prefix|enhance|random] [--enhance-branch first|alt|random] [--boss-response none|basic|full] [--relic-pick recommend|first] [--relic-play none|observe|aware] [--auto-explore off|on] [--bag-room off|on|tidy] [--field off|forest|all] [--field-auto off|on|unlimited] [--field-walk-auto off|on] [--map-trait plain|random|elite|chest|event|quiet] [--first-chest on|off] [--node-path chest|fight|random] [--reclimb off|on] [--node-omen ignore|seek] [--slice off|strongest|read] [--out file.json]
// 2026-10 Wave 117 — 드라이버 본체는 `scripts/naturalPlay/driver.mjs`.
import fs from 'node:fs';
import { JOB_PATHS, runNaturalPlay } from './naturalPlay/driver.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : fallback;
};
if (args.includes('--map-shape')) throw new Error('--map-shape was removed in driver v6 — field maps are node maps only');
const pathName = flag('--path', 'knight');
const jobPath = JOB_PATHS[pathName];
if (!jobPath) throw new Error(`unknown --path ${pathName} (${Object.keys(JOB_PATHS).join(', ')})`);
const result = await runNaturalPlay({
    seed: Number(flag('--seed', '1')),
    jobPath,
    runs: Number(flag('--runs', '1')),
    maxSteps: Number(flag('--max-steps', '400000')),
    ruleDecline: flag('--rule-decline', 'none'),
    rulePick: flag('--rule-pick', 'default'),
    economy: flag('--economy', 'none'),
    chapterPick: flag('--chapter-pick', 'none'),
    enhanceBranch: flag('--enhance-branch', 'first'),
    bossResponse: flag('--boss-response', 'none'),
    relicPick: flag('--relic-pick', 'recommend'),
    relicPlay: flag('--relic-play', 'none'),
    autoExplore: flag('--auto-explore', 'off'),
    bagRoom: flag('--bag-room', 'off'),
    field: flag('--field', 'off'),
    fieldAuto: flag('--field-auto', 'off'),
    fieldWalkAuto: flag('--field-walk-auto', 'off'),
    mapTrait: flag('--map-trait', 'plain'),
    firstChest: flag('--first-chest', 'on'),
    nodePath: flag('--node-path', 'chest'),
    reclimb: flag('--reclimb', 'off'),
    nodeOmen: flag('--node-omen', 'ignore'),
    slice: flag('--slice', 'off'),
});
result.path = pathName;
const out = flag('--out', null);
const text = `${JSON.stringify(result)}\n`;
if (out) fs.writeFileSync(out, text);
else process.stdout.write(text);
