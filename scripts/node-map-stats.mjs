// 2026-12 노드 지도 규칙 코어(docs/design/overhaul-2026-12/NODE_MAP_RULES.md) — 생성기 측정 도구.
// 사냥 지역 전부 × 시드 N개의 노드 지도를 만들어 구간별로 경로 제약 · 비상 지도 비율 · 상자 최대 경로 · 자동 걷기 경로를 센다.
// 'auto*'는 자동 걷기(지도 전체)다.
// 사용: node --import tsx scripts/node-map-stats.mjs [--seeds 48] [--trait plain|elite|chest|event|quiet] [--json]
import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap, tallyFieldNodePaths } from '../src/systems/fieldNodeMapGen.ts';
import { planFieldSweep, planNodeChestRoute } from '../src/systems/fieldNodeWalk.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const parseArgs = (args) => {
    const options = { seeds: 48, trait: 'plain', json: false };
    for (let index = 0; index < args.length; index += 1) {
        const flag = args[index];
        if (flag === '--seeds') options.seeds = Number(args[++index]);
        else if (flag === '--trait') options.trait = args[++index];
        else if (flag === '--json') options.json = true;
        else throw new Error(`unknown flag ${flag}`);
    }
    if (!Number.isInteger(options.seeds) || options.seeds < 1) throw new Error('--seeds requires a positive integer');
    return options;
};

const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const kindCount = (layout, ids, kind) => ids.filter((id) => layout.nodes[id].kind === kind).length;

// 자동 걷기 — 지도 전체를 돌고 꼭대기에서 끝난다
const walkSweep = (layout) => {
    const path = [];
    const visited = [layout.entrance];
    let pos = layout.entrance;
    for (let next = planFieldSweep(layout, { pos, visited }); next !== null; next = planFieldSweep(layout, { pos, visited })) {
        path.push(next);
        visited.push(next);
        pos = next;
    }
    return { path, reachedSummit: pos === layout.summit };
};

const measureLayout = (layout) => {
    const tallies = tallyFieldNodePaths(layout.nodes);
    const chestRoute = planNodeChestRoute(layout, layout.entrance);
    const sweep = walkSweep(layout);
    return {
        band: layout.band,
        emergency: layout.emergency ? 1 : 0,
        rows: layout.rows,
        nodes: layout.nodes.length - 2,
        tallies: tallies.length,
        encounterMin: Math.min(...tallies.map((tally) => tally.encounters)),
        encounterMax: Math.max(...tallies.map((tally) => tally.encounters)),
        chestMax: Math.max(...tallies.map((tally) => tally.chests)),
        targetChests: layout.targets.chests,
        chestRouteChests: kindCount(layout, chestRoute, 'chest'),
        chestRouteEncounters: kindCount(layout, chestRoute, 'encounter'),
        autoEncounters: kindCount(layout, sweep.path, 'encounter'),
        autoChests: kindCount(layout, sweep.path, 'chest'),
        autoReachedSummit: sweep.reachedSummit ? 1 : 0,
    };
};

const run = ({ seeds, trait, json }) => {
    const rows = [];
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const map = MAPS[loc];
        for (let index = 0; index < seeds; index += 1) {
            const seed = deriveSeed(index, loc, 'node-map-stats');
            rows.push(measureLayout(generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], trait)));
        }
    }
    const bands = [...new Set(rows.map((row) => row.band))].sort((a, b) => a - b);
    const summary = bands.map((band) => {
        const group = rows.filter((row) => row.band === band);
        const pick = (key) => Number(mean(group.map((row) => row[key])).toFixed(2));
        return {
            band, maps: group.length, emergencyPct: Number((pick('emergency') * 100).toFixed(2)), rows: pick('rows'), nodes: pick('nodes'),
            tallies: pick('tallies'), encounterMin: pick('encounterMin'), encounterMax: pick('encounterMax'), chestMax: pick('chestMax'),
            targetChests: pick('targetChests'), chestRouteChests: pick('chestRouteChests'), chestRouteEncounters: pick('chestRouteEncounters'),
            autoEncounters: pick('autoEncounters'), autoChests: pick('autoChests'), autoSummitPct: Number((pick('autoReachedSummit') * 100).toFixed(1)),
        };
    });
    if (json) process.stdout.write(`${JSON.stringify({ seeds, trait, summary }, null, 2)}\n`);
    else console.table(summary);
};

run(parseArgs(process.argv.slice(2)));
