import { BALANCE } from '../data/constants.js';
import { DB } from '../data/db.js';
import type { CompanionRoadWork } from '../data/companions.js';
import type { FieldMapState } from '../types/fieldMap.js';
import type { FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { FieldRoadLayout, FieldRoadSpur, FieldRoadSpurKind } from '../types/fieldRoad.js';
import type { Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import { getCompanionRoadWork } from './companion.js';
import { getFieldRegionEnemyGold, getFieldRegionMaterials, type FieldChestReward } from './fieldChest.js';
import { getFieldBiome, type FieldBiome } from './fieldBiome.js';
import { planClimb } from './fieldClimb.js';
import { isFieldRoadActive } from './fieldRoad.js';
import { isForestSliceActive } from './sliceRegion.js';

/**
 * 막힌 샛길(2026-12-29, COMPANION_LOOP_SPEC §3) — 덤불은 자연, 바위는 대지, 거미줄 · 눈벽은 화염, 웅덩이는 냉기 길동무가 연다. 땅마다 두 종류다. 자리는 지도 씨앗의 도메인 난수이고 게임 난수를
 * 쓰지 않는다. **지나가는 길이 아니다**: 노드 하나의 옆으로 두 칸이고 다른 길과 닿지 않아, 열리지 않아도 막히는 지도가 없고 열려도 노드를 건너뛰지
 * 못한다. 칸 · 노드의 번호는 그대로다.
 */

type SpurPlan = Omit<FieldRoadSpur, 'open'>;

/** 그 땅의 샛길 두 종류 — 앞이 흔한 것이다(자리가 하나뿐이면 앞의 것만 선다) */
const BIOME_SPURS: Readonly<Record<FieldBiome, readonly [FieldRoadSpurKind, FieldRoadSpurKind]>> = {
    forest: ['thicket', 'boulder'],
    cave: ['boulder', 'thicket'],
    water: ['pool', 'thicket'],
    ember: ['pool', 'boulder'],
    frost: ['web', 'pool'],
    sky: ['boulder', 'thicket'],
    arcane: ['web', 'boulder'],
    abyss: ['web', 'pool'],
    ruin: ['boulder', 'web'],
};

/** 막은 것을 여는 일 */
const SPUR_WORK: Readonly<Record<FieldRoadSpurKind, CompanionRoadWork>> = { thicket: 'thicket', boulder: 'boulder', web: 'glow', pool: 'freeze' };

/** 이 플레이어의 지금 지도에 샛길이 보이는가 — 새 전투를 끈 게임 · 노드 지도 · 오늘의 시련 · 길 잃은 여행에는 없다 */
export const hasFieldSpurs = (player: Player): boolean => (
    isForestSliceActive(player) && isFieldRoadActive(player, player.loc) && !isBlindMap(player)
);

/** 노드의 한쪽 옆 두 칸 — 지도 가장자리이거나 다른 길과 닿으면 null */
const findSpurTiles = (road: FieldRoadLayout, nodeTile: number, side: -1 | 1): readonly [gate: number, cache: number] | null => {
    const { width, tiles } = road;
    const x = nodeTile % width;
    if (x + side * 2 < 1 || x + side * 2 > width - 2) return null;
    const [gate, cache] = [nodeTile + side, nodeTile + side * 2];
    const around = [gate, gate + width, gate - width, cache, cache + width, cache - width, cache + side];
    return around.some((tile) => tiles[tile]?.kind === 'path') ? null : [gate, cache];
};

const plans = new WeakMap<FieldRoadLayout, readonly SpurPlan[]>();

/** 이 지도의 샛길 — 그 땅의 두 종류가 하나씩까지(설 자리가 없으면 비운다). 상자 · 제단 · 횃불 곁에는 두지 않는다 */
export const planFieldSpurs = (road: FieldRoadLayout, layout: FieldNodeLayout): readonly SpurPlan[] => {
    const cached = plans.get(road);
    if (cached) return cached;
    const rng = createDomainRandom(layout.seed, layout.loc, 'road', 'spur');
    const { altarFloors } = planClimb(layout);
    const torchNodes = (road.torches ?? []).map(({ nodeId }) => nodeId);
    const spots = layout.nodes
        .filter(({ id, kind, row }) => (kind === 'encounter' || kind === 'path') && !altarFloors.includes(row) && !torchNodes.includes(id))
        .flatMap(({ id }) => ([-1, 1] as const).flatMap((side) => {
            const found = findSpurTiles(road, road.nodeTiles[id], side);
            return found ? [{ nodeId: id, gateTile: found[0], cacheTile: found[1] }] : [];
        }));
    const plan = BIOME_SPURS[getFieldBiome(layout.loc, DB.MAPS[layout.loc])].reduce<readonly SpurPlan[]>((made, kind) => {
        const free = spots.filter((spot) => made.every((other) => other.nodeId !== spot.nodeId && other.cacheTile !== spot.cacheTile && other.cacheTile !== spot.gateTile));
        const spot = free[Math.floor(rng() * free.length)];
        return spot ? [...made, { kind, ...spot }] : made;
    }, []);
    plans.set(road, plan);
    return plan;
};

const opened = new WeakMap<FieldRoadLayout, Map<CompanionRoadWork | null, FieldRoadLayout>>();

/** 샛길을 그려 넣은 길 — 지금 길동무가 여는 샛길은 걷는 칸이 된다. 같은 길 · 같은 일이면 같은 객체다 */
export const withFieldSpurs = (road: FieldRoadLayout, layout: FieldNodeLayout, work: CompanionRoadWork | null): FieldRoadLayout => {
    const cache = opened.get(road) ?? new Map<CompanionRoadWork | null, FieldRoadLayout>();
    opened.set(road, cache);
    const cached = cache.get(work);
    if (cached) return cached;
    const spurs = planFieldSpurs(road, layout).map((spur) => ({ ...spur, open: SPUR_WORK[spur.kind] === work }));
    const walkable = new Set(spurs.filter(({ open }) => open).flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile]));
    const tiles = road.tiles.map((tile, index) => (walkable.has(index) ? { kind: 'path' as const } : tile));
    const result: FieldRoadLayout = { ...road, tiles, spurs };
    cache.set(work, result);
    return result;
};

export const isCacheTaken = (field: Pick<FieldMapState, 'caches'>, nodeId: number): boolean => Boolean(field.caches?.includes(nodeId));

/** 지금 열 수 있는 샛길 — 곁 노드를 밟았고, 함께 걷는 길동무가 여는 종류이고, 아직 찾지 않았다 */
export const findOpenSpur = (
    player: Player, field: FieldMapState, road: FieldRoadLayout, layout: FieldNodeLayout, nodeId: number,
): SpurPlan | null => {
    if (!hasFieldSpurs(player) || !field.visited.includes(nodeId) || isCacheTaken(field, nodeId)) return null;
    const work = getCompanionRoadWork(player);
    return planFieldSpurs(road, layout).find((spur) => spur.nodeId === nodeId && SPUR_WORK[spur.kind] === work) ?? null;
};

/** 샛길 끝에 있는 것 — 지역 재료 하나와 적 한 마리 몫의 골드 */
export const getCacheReward = (field: Pick<FieldMapState, 'loc' | 'seed'>, nodeId: number): FieldChestReward => {
    const mapData = DB.MAPS[field.loc];
    const materials = getFieldRegionMaterials(mapData);
    const rng = createDomainRandom(field.seed, field.loc, nodeId, 'cache');
    const pick = materials[Math.floor(rng() * materials.length)];
    return { gold: Math.floor(getFieldRegionEnemyGold(mapData) * BALANCE.COMPANION.CACHE_GOLD_MULT), items: pick ? [pick] : [] };
};
