// 지역마다 새 전투를 잰다(FOREST_SLICE_SPEC §11) — 그 지역에 막 닿은 실제 캐릭터(`snapshots.mjs`)로 같은 씨앗 · 같은 길을 전투 정책만 바꿔 오른다.
//
//   node --import tsx scripts/naturalPlay/snapshots.mjs --out snap.json --seeds 1-6 --paths knight,berserker,archmage,cleric,assassin,ranger --levels 1,3,5,...
//   node --import tsx scripts/naturalPlay/sliceRegions.mjs --snapshots snap.json [--regions 고요한 숲,서쪽 평원] [--shift 0] [--climbs 2] [--per 12]
//     [--policy strongest,read,turtle,guard_always_on_heavy] [--blessing random] [--workers 4] [--out table.json]
//
// 캐릭터의 레벨은 그 지역에 처음 걸어 들어갈 수 있는 레벨(경로 게이트) + `--shift` 이상인 가장 낮은 스냅숏이다. 그보다 높은 스냅숏이 없으면
// 가장 높은 것을 쓰고 `*`로 표시한다(그 지역의 난이도를 말하지 못한다).
import fs from 'node:fs';

import { BALANCE } from '../../src/data/constants.ts';
import { DB } from '../../src/data/db.ts';
import { MAP_ROUTE_START_LOCATION, mapRouteGateLevels } from '../../src/utils/mapRouteGate.ts';
import { comparePaired, dominates, runParallel, SLICE_POLICIES, summarizeRuns } from './slice.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const list = (name, fallback) => flag(name, fallback).split(',');

const { snapshots, source: snapshotSource } = JSON.parse(fs.readFileSync(flag('--snapshots'), 'utf8'));
const levels = [...new Set(snapshots.map((one) => one.level))].sort((a, b) => a - b);
const gates = mapRouteGateLevels(MAP_ROUTE_START_LOCATION, DB.MAPS);
const declared = (region) => [DB.MAPS[region].level].flat()[0];
const gateOf = (region) => (gates instanceof Map ? gates.get(region) : gates[region]) ?? declared(region);

const shift = Number(flag('--shift', '0'));
const policies = list('--policy', SLICE_POLICIES.join(','));
const blessing = flag('--blessing', 'random');
const climbs = Number(flag('--climbs', '2'));
const perRegion = Number(flag('--per', '12'));
const regions = list('--regions', BALANCE.FOREST_SLICE.REGIONS.join(','))
    .map((region) => {
        const want = gateOf(region) + shift;
        const level = levels.find((one) => one >= want) ?? levels[levels.length - 1];
        return { region, want, level, short: level < want };
    })
    .sort((a, b) => a.want - b.want);

// 캐릭터마다 씨앗이 다르다 — 짝은 (지역, 씨앗)이고 정책만 다르다. 직업 경로가 고르게 섞이게 경로를 먼저 돈다.
const pickPlayers = (level) => {
    const pool = snapshots.filter((one) => one.level === level).sort((a, b) => a.seed - b.seed || a.path.localeCompare(b.path));
    return pool.slice(0, perRegion);
};
const cells = regions.flatMap(({ region, level }) => pickPlayers(level).flatMap(({ player }, index) => (
    policies.map((policy) => ({ region, policy, blessing, climbs, level, player, seed: 5000 + index }))
)));
// 자식 프로세스마다 같은 무게가 가게 섞는다(셀은 순서대로 나뉜다).
const { runs, source } = await runParallel(cells, Math.max(1, Math.min(5, Number(flag('--workers', '4')))));

console.log(`지역 ${regions.length} · 캐릭터 ${perRegion} × 등반 ${climbs} · 축복 ${blessing} · 레벨 +${shift} · 소스 ${source.slice(0, 12)} · 스냅숏 ${snapshotSource.slice(0, 12)}`);
const rows = regions.map(({ region, want, level, short }) => {
    const byPolicy = Object.fromEntries(policies.map((policy) => [policy, runs.filter((run) => run.region === region && run.policy === policy).sort((a, b) => a.seed - b.seed)]));
    const summary = Object.fromEntries(policies.map((policy) => [policy, summarizeRuns(byPolicy[policy])]));
    const reference = byPolicy.read ?? byPolicy[policies[0]];
    const paired = Object.fromEntries(policies.filter((policy) => byPolicy[policy] !== reference).map((policy) => [policy, {
        lossPerFight: comparePaired(byPolicy[policy], reference, 'lossPerFight'), completed: comparePaired(byPolicy[policy], reference, 'completedRate'),
        dominatesRead: dominates(byPolicy[policy], reference),
    }]));
    return { region, declared: declared(region), gate: want - shift, level, short, summary, paired };
});
const cell = (value, width) => String(value).padStart(width);
for (const { region, declared: own, level, short, summary, paired } of rows) {
    const parts = policies.map((policy) => {
        const one = summary[policy];
        const mark = paired[policy]?.dominatesRead ? '!' : ' ';
        return `${policy.slice(0, 5)}${mark} 생명 ${cell(one.lossPerFight, 6)} 턴 ${cell(one.turnsMedian ?? '-', 3)}/${cell(one.turnsMean, 5)} 완등 ${cell(one.completed, 5)}`;
    });
    const read = summary.read ?? summary[policies[0]];
    const c = read.perClimb;
    console.log(`Lv${cell(own, 2)}←${cell(level, 2)}${short ? '*' : ' '} ${region} | ${parts.join(' | ')} | 등반마다 싸움 ${c.fights} 벤 ${c.slashes} 무리 ${c.packs} 끊음 ${c.breaks} 막은강타 ${c.heavyGuards} 지킴이 ${read.guardian.won}/${read.guardian.lost}`);
}
if (args.includes('--out')) fs.writeFileSync(flag('--out'), `${JSON.stringify({ shift, climbs, perRegion, blessing, source, snapshotSource, rows })}\n`);
process.exit(0);
