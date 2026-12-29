import type { FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { CompanionRoadWork } from '../data/companions.js';
import type { FieldMapState } from '../types/fieldMap.js';
import type { FieldLandRule, FieldRoadLand, FieldRoadLayout } from '../types/fieldRoad.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import { DB } from '../data/db.js';
import { LAND_REGION_RULE } from '../data/landText.js';
import { getFieldBiome, type FieldBiome } from './fieldBiome.js';
import { findSideSpots, getSideNodes, isSpotClear, type SideSpot } from './fieldSideSpots.js';

/**
 * 땅마다 하나인 걷는 규칙(2026-12-30, LAND_RULES_SPEC) — 물은 물레, 건물은 열쇠, 불은 굳은 용암, 얼음은 빙판, 하늘 · 마력은 짝 돌기둥이다. 모두
 * 샛길에만 걸린다: 노드 · 이음 · 본길은 그대로라 막히는 지도가 없고, 노드로 걷는 자동 걷기 · 드라이버는 이 규칙을 모른다. 자리는 지도 씨앗의 도메인
 * 난수이고 게임 난수를 쓰지 않는다.
 */

/** 땅의 샛길 하나 — `gateTile`을 지나 `cacheTile`에 닿는다 */
export interface FieldLandSpur {
    readonly nodeId: number;
    readonly gateTile: number;
    readonly cacheTile: number;
}

export interface FieldLandPlan {
    readonly rule: FieldLandRule;
    /** 물 · 불은 두 곳, 나머지는 한 곳 */
    readonly spurs: readonly FieldLandSpur[];
    /** 물레 · 짝 돌기둥이 선 칸(노드 옆 한 칸) */
    readonly device?: { readonly nodeId: number; readonly tile: number };
    /** 지나면 열쇠를 얻는 조우 노드 */
    readonly keyNode?: number;
    /** 빙판 — 들어서는 칸(`gateTile`) 너머의 미끄러운 칸과 바위 */
    readonly ice?: { readonly slick: readonly number[]; readonly rocks: readonly number[] };
}

const BIOME_RULE: Readonly<Record<FieldBiome, FieldLandRule | null>> = {
    forest: null, cave: null, water: 'flood', ember: 'crust', frost: 'ice', sky: 'rift', arcane: 'rift', abyss: 'door', ruin: 'door', hall: 'door',
};

export const getFieldLandRule = (loc: string): FieldLandRule | null => (
    loc in LAND_REGION_RULE ? LAND_REGION_RULE[loc] : BIOME_RULE[getFieldBiome(loc, DB.MAPS[loc])]
);

/**
 * 빙판의 모양(위 줄부터) — `.` 미끄러운 칸, `#` 바위, `C` 끝 칸(멈춘다). `entry`는 들어서는 줄이고, 그 줄의 노드 쪽 바깥 칸(`gateTile`)은 눈이라 멈춘다.
 * 칸은 노드에서 가까운 쪽부터 읽는다(왼쪽 옆이면 저절로 거울이다). 어느 칸에 멈춰도 미끄러져 나올 수 있어야 한다(계약) — 들어서는 줄에 멈출 바위가 없으면 갇힌다. 큰 판이 먼저이고, 자리가 모자라면 작은 판이다.
 */
export interface IceBoard { readonly rows: readonly string[]; readonly entry: number }
export const ICE_BOARDS: readonly IceBoard[] = [
    { rows: ['C..', '...', '#..'], entry: 1 },
    { rows: ['#..', '...', 'C..'], entry: 1 },
    { rows: ['..C', '..#', '#..'], entry: 1 },
    { rows: ['#..', '..#', '..C'], entry: 1 },
    { rows: ['C..', '...'], entry: 1 },
    { rows: ['#C.', '...'], entry: 1 },
    { rows: ['...', 'C..'], entry: 0 },
    { rows: ['...', '#C.'], entry: 0 },
    { rows: ['C.', '..'], entry: 1 },
    { rows: ['..', 'C.'], entry: 0 },
];
/** 큰 판부터 자리를 찾는다 */
const ICE_TIERS: readonly (readonly IceBoard[])[] = [
    ICE_BOARDS.filter(({ rows }) => rows.length === 3),
    ICE_BOARDS.filter(({ rows }) => rows.length === 2 && rows[0].length === 3),
    ICE_BOARDS.filter(({ rows }) => rows[0].length === 2),
];

const toSpur = ({ nodeId, tiles }: SideSpot): FieldLandSpur => ({ nodeId, gateTile: tiles[0], cacheTile: tiles[1] });

/** 고른 자리 하나와, 그 노드 · 칸을 뺀 나머지 */
const drawSpot = (road: FieldRoadLayout, spots: readonly SideSpot[], used: readonly SideSpot[], rng: () => number): SideSpot | null => {
    const taken = new Set(used.flatMap(({ tiles }) => tiles));
    const free = spots.filter((spot) => used.every(({ nodeId }) => nodeId !== spot.nodeId) && isSpotClear(road.width, spot.tiles, taken));
    return free[Math.floor(rng() * free.length)] ?? null;
};

/** 두 샛길 — 굳은 용암 · 물레의 짝 */
const drawPair = (road: FieldRoadLayout, layout: FieldNodeLayout, rng: () => number): readonly [SideSpot, SideSpot] | null => {
    const spots = findSideSpots(road, layout, 2);
    const first = drawSpot(road, spots, [], rng);
    const second = first && drawSpot(road, spots, [first], rng);
    return first && second ? [first, second] : null;
};

interface IcePad { readonly nodeId: number; readonly gate: number; readonly cells: readonly { readonly mark: string; readonly tile: number }[] }

const placeIce = (road: FieldRoadLayout, layout: FieldNodeLayout, rng: () => number): FieldLandPlan | null => {
    const { width, height, tiles } = road;
    const isFree = (tile: number): boolean => tile >= width && tile < width * (height - 1)
        && [tile, tile + width, tile - width, tile - 1, tile + 1].every((near) => tiles[near]?.kind !== 'path');
    const padsOf = (boards: readonly IceBoard[]): readonly IcePad[] => boards.flatMap(({ rows, entry }) => findSideSpots(road, layout, 1 + rows[0].length).flatMap(({ nodeId, tiles: [gate, ...middle] }) => {
        const cells = rows.flatMap((row, y) => [...row].map((mark, x) => ({ mark, tile: middle[x] + (entry - y) * width })));
        return cells.every(({ tile }) => isFree(tile)) ? [{ nodeId, gate, cells }] : [];
    }));
    const pads = ICE_TIERS.reduce<readonly IcePad[]>((found, boards) => (found.length > 0 ? found : padsOf(boards)), []);
    const pad = pads[Math.floor(rng() * pads.length)];
    if (!pad) return null;
    const only = (wanted: string): readonly number[] => pad.cells.filter(({ mark }) => mark === wanted).map(({ tile }) => tile);
    return {
        rule: 'ice',
        spurs: [{ nodeId: pad.nodeId, gateTile: pad.gate, cacheTile: only('C')[0] }],
        ice: { slick: only('.'), rocks: only('#') },
    };
};

const placeFlood = (road: FieldRoadLayout, layout: FieldNodeLayout, rng: () => number): FieldLandPlan | null => {
    const pair = drawPair(road, layout, rng);
    const wheel = pair && drawSpot(road, findSideSpots(road, layout, 1), pair, rng);
    return pair && wheel ? { rule: 'flood', spurs: pair.map(toSpur), device: { nodeId: wheel.nodeId, tile: wheel.tiles[0] } } : null;
};

const placeCrust = (road: FieldRoadLayout, layout: FieldNodeLayout, rng: () => number): FieldLandPlan | null => {
    const pair = drawPair(road, layout, rng);
    return pair ? { rule: 'crust', spurs: pair.map(toSpur) } : null;
};

const placeDoor = (road: FieldRoadLayout, layout: FieldNodeLayout, rng: () => number): FieldLandPlan | null => {
    const room = drawSpot(road, findSideSpots(road, layout, 2), [], rng);
    if (!room) return null;
    // 제단 층은 뺀다 — 싸움이 아니라 축복을 만나는 자리다
    const fights = getSideNodes(road, layout).filter((id) => layout.nodes[id].kind === 'encounter' && id !== room.nodeId);
    const keyNode = fights[Math.floor(rng() * fights.length)];
    return keyNode === undefined ? null : { rule: 'door', spurs: [toSpur(room)], keyNode };
};

const placeRift = (road: FieldRoadLayout, layout: FieldNodeLayout, rng: () => number): FieldLandPlan | null => {
    const island = drawSpot(road, findSideSpots(road, layout, 2), [], rng);
    const stone = island && drawSpot(road, findSideSpots(road, layout, 1), [island], rng);
    return island && stone ? { rule: 'rift', spurs: [toSpur(island)], device: { nodeId: stone.nodeId, tile: stone.tiles[0] } } : null;
};

const PLACE: Readonly<Record<FieldLandRule, (road: FieldRoadLayout, layout: FieldNodeLayout, rng: () => number) => FieldLandPlan | null>> = {
    flood: placeFlood, door: placeDoor, crust: placeCrust, ice: placeIce, rift: placeRift,
};

const plans = new WeakMap<FieldRoadLayout, FieldLandPlan | null>();

/** 이 지도의 땅의 규칙 — 규칙이 없는 땅이거나 설 자리가 모자라면 null */
export const planFieldLand = (road: FieldRoadLayout, layout: FieldNodeLayout): FieldLandPlan | null => {
    const cached = plans.get(road);
    if (cached !== undefined) return cached;
    const rule = getFieldLandRule(layout.loc);
    const plan = rule ? PLACE[rule](road, layout, createDomainRandom(layout.seed, layout.loc, 'road', 'land')) : null;
    plans.set(road, plan);
    return plan;
};

/** 땅의 규칙이 쓰는 칸 — 다른 샛길은 이 칸들과 닿지 않는 자리에 선다 */
export const getFieldLandTiles = (plan: FieldLandPlan | null): readonly number[] => (plan ? [
    ...plan.spurs.flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile]),
    ...(plan.device ? [plan.device.tile] : []),
    ...(plan.ice ? [...plan.ice.slick, ...plan.ice.rocks] : []),
] : []);

/** 그 땅의 샛길을 규칙 없이 여는 길동무의 일 */
export const LAND_WORK: Readonly<Record<FieldLandRule, CompanionRoadWork>> = { flood: 'freeze', door: 'boulder', crust: 'freeze', ice: 'glow', rift: 'thicket' };

export type FieldLandProgress = Pick<FieldMapState, 'visited' | 'caches' | 'sluice'>;

/** 길동무 없이 지금 열려 있는 샛길인가 — `index`는 `plan.spurs`의 자리다 */
export const isLandSpurOpen = (plan: FieldLandPlan, progress: FieldLandProgress, index: number): boolean => {
    switch (plan.rule) {
        case 'flood': return index === (progress.sluice ? 1 : 0);
        case 'door': return plan.keyNode !== undefined && progress.visited.includes(plan.keyNode);
        case 'crust': return !plan.spurs.some(({ nodeId }, other) => other !== index && progress.caches?.includes(nodeId));
        case 'ice':
        case 'rift': return true;
    }
};

/** 그 샛길로 들어서는 노드 — 외딴 칸은 짝 돌기둥이 선 노드에서 건너간다 */
export const getLandEntryNode = (plan: FieldLandPlan, index: number): number => (
    plan.rule === 'rift' && plan.device ? plan.device.nodeId : plan.spurs[index].nodeId
);

/** 규칙으로 열린 샛길에서 걷는 칸 — 외딴 칸은 틈(`gateTile`)을 건너지 못해 끝 칸만이다 */
export const getLandWalkTiles = (plan: FieldLandPlan, index: number): readonly number[] => {
    const { gateTile, cacheTile } = plan.spurs[index];
    return plan.rule === 'rift' ? [cacheTile] : [gateTile, cacheTile, ...(plan.ice?.slick ?? [])];
};

export const toRoadLand = (plan: FieldLandPlan, work: CompanionRoadWork | null, turned: boolean): FieldRoadLand => {
    const ice = plan.ice?.slick ?? [];
    return {
        rule: plan.rule, ...(plan.device ? { device: plan.device } : {}), slick: work === LAND_WORK.ice ? [] : ice, ice, rocks: plan.ice?.rocks ?? [], turned,
    };
};
