// 2026-12 노드 지도 규칙 코어(docs/design/overhaul-2026-12/NODE_MAP_RULES.md) — 생성기 측정 도구.
// 사냥 지역 전부 × 시드 N개의 노드 지도를 만들어 구간별로 경로 제약 · 비상 지도 비율 · 상자 최대 경로 · 자동 오르기 경로를 센다.
// 'autoOpen*'은 자동 오르기가 상자 앞에서 멈추면 가장 왼쪽 상자를 열고 다시 켜는 정책이다.
// 사용: node --import tsx scripts/node-map-stats.mjs [--seeds 48] [--trait plain|elite|chest|event|quiet] [--json]
import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap, tallyFieldNodePaths } from '../src/systems/fieldNodeMapGen.ts';
import { getNextFieldNodes, planNodeAutoClimb, planNodeChestRoute, walkNodeAutoClimb } from '../src/systems/fieldNodeWalk.ts';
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

// 자동 오르기 + 손: 자동이 상자 앞에서 멈추면 가장 왼쪽 상자를 열고 다시 켠다(v4 자동 걷기 켬 정책과 같은 뜻)
const walkAutoOpeningChests = (layout) => {
    const path = [];
    let pos = layout.entrance;
    let resumes = 0;
    for (let guard = 0; guard < layout.nodes.length; guard += 1) {
        const step = planNodeAutoClimb(layout, pos);
        if (step.kind === 'stop' && step.reason !== 'chest') break;
        const next = step.kind === 'step' ? step.nodeId : getNextFieldNodes(layout, pos).sort((a, b) => a.col - b.col)[0].id;
        if (step.kind === 'stop') resumes += 1;
        path.push(next);
        pos = next;
    }
    return { path, resumes, reachedSummit: layout.nodes[pos].kind === 'summit' };
};

const measureLayout = (layout) => {
    const tallies = tallyFieldNodePaths(layout.nodes);
    const chestRoute = planNodeChestRoute(layout, layout.entrance);
    const autoRoute = walkNodeAutoClimb(layout, layout.entrance);
    const autoOpen = walkAutoOpeningChests(layout);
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
        autoEncounters: kindCount(layout, autoRoute.path, 'encounter'),
        autoReachedSummit: autoRoute.stop === 'summit' ? 1 : 0,
        autoOpenEncounters: kindCount(layout, autoOpen.path, 'encounter'),
        autoOpenChests: kindCount(layout, autoOpen.path, 'chest'),
        autoOpenResumes: autoOpen.resumes,
        autoOpenSummit: autoOpen.reachedSummit ? 1 : 0,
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
            autoEncounters: pick('autoEncounters'), autoSummitPct: Number((pick('autoReachedSummit') * 100).toFixed(1)),
            autoOpenEnc: pick('autoOpenEncounters'), autoOpenChests: pick('autoOpenChests'), autoOpenResumes: pick('autoOpenResumes'),
            autoOpenSummitPct: Number((pick('autoOpenSummit') * 100).toFixed(1)),
        };
    });
    if (json) process.stdout.write(`${JSON.stringify({ seeds, trait, summary }, null, 2)}\n`);
    else console.table(summary);
};

run(parseArgs(process.argv.slice(2)));
