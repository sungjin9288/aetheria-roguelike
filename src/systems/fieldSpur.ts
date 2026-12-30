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
import {
    LAND_WORK, getFieldLandRule, getFieldLandTiles, getLandEntryNode, getLandWalkTiles, isLandSpurOpen, planFieldLand, toRoadLand, type FieldLandProgress,
} from './fieldLand.js';
import { findSideSpots, isSpotClear } from './fieldSideSpots.js';
import { generateFieldRoad, isFieldRoadActive } from './fieldRoad.js';
import { isForestSliceActive } from './sliceRegion.js';
import { isMealActive } from './townMeal.js';

/**
 * 막힌 샛길(2026-12-29, COMPANION_LOOP_SPEC §3) — 덤불은 자연, 바위는 대지, 거미줄 · 눈벽은 화염, 웅덩이는 냉기 길동무가 연다. 땅마다 두 종류다. 자리는 지도 씨앗의 도메인 난수이고 게임 난수를
 * 쓰지 않는다. **지나가는 길이 아니다**: 노드 하나의 옆으로 두 칸이고 다른 길과 닿지 않아, 열리지 않아도 막히는 지도가 없고 열려도 노드를 건너뛰지
 * 못한다. 칸 · 노드의 번호는 그대로다.
 */

type SpurPlan = Omit<FieldRoadSpur, 'open' | 'walkOnly'>;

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
    hall: ['web', 'boulder'],
};

/** 막은 것을 여는 일 */
const SPUR_WORK: Readonly<Record<FieldRoadSpurKind, CompanionRoadWork>> = { thicket: 'thicket', boulder: 'boulder', web: 'glow', pool: 'freeze', ...LAND_WORK };

/** 이 플레이어의 지금 지도에 샛길이 보이는가 — 새 전투를 끈 게임 · 노드 지도 · 오늘의 시련 · 길 잃은 여행에는 없다 */
export const hasFieldSpurs = (player: Player): boolean => (
    isForestSliceActive(player) && isFieldRoadActive(player, player.loc) && !isBlindMap(player)
);

const plans = new WeakMap<FieldRoadLayout, readonly SpurPlan[]>();

/** 이 지도의 샛길 — 그 땅의 두 종류가 하나씩까지(설 자리가 없으면 비운다). 상자 · 제단 · 횃불 곁에는 두지 않는다 */
export const planFieldSpurs = (road: FieldRoadLayout, layout: FieldNodeLayout): readonly SpurPlan[] => {
    const cached = plans.get(road);
    if (cached) return cached;
    const rng = createDomainRandom(layout.seed, layout.loc, 'road', 'spur');
    // 땅의 규칙이 먼저 자리를 잡는다 — 닿으면 두 샛길이 이어진다
    const land = planFieldLand(road, layout);
    const taken = new Set(getFieldLandTiles(land));
    const landNodes = new Set([...(land?.spurs ?? []), ...(land?.device ? [land.device] : [])].map(({ nodeId }) => nodeId));
    const spots = findSideSpots(road, layout, 2)
        .filter(({ nodeId, tiles }) => !landNodes.has(nodeId) && isSpotClear(road.width, tiles, taken))
        .map(({ nodeId, tiles: [gateTile, cacheTile] }) => ({ nodeId, gateTile, cacheTile }));
    const plan = BIOME_SPURS[getFieldBiome(layout.loc, DB.MAPS[layout.loc])].reduce<readonly SpurPlan[]>((made, kind) => {
        const free = spots.filter((spot) => made.every((other) => other.nodeId !== spot.nodeId && other.cacheTile !== spot.cacheTile && other.cacheTile !== spot.gateTile));
        const spot = free[Math.floor(rng() * free.length)];
        return spot ? [...made, { kind, ...spot }] : made;
    }, []);
    plans.set(road, plan);
    return plan;
};

const NOTHING_WALKED: FieldLandProgress = { visited: [] };

/** 땅의 샛길 — 맞는 길동무가 있으면 길동무가 열고, 아니면 땅의 규칙대로다 */
const readLandSpurs = (road: FieldRoadLayout, layout: FieldNodeLayout, work: CompanionRoadWork | null, progress: FieldLandProgress): readonly FieldRoadSpur[] => {
    const plan = planFieldLand(road, layout);
    if (!plan) return [];
    const friend = work === LAND_WORK[plan.rule];
    return plan.spurs.map((spur, index) => ({ ...spur, kind: plan.rule, open: friend || isLandSpurOpen(plan, progress, index), ...(friend ? {} : { walkOnly: true }) }));
};

const opened = new WeakMap<FieldRoadLayout, Map<string, FieldRoadLayout>>();

/**
 * 샛길을 그려 넣은 길 — 지금 열린 샛길은 걷는 칸이 된다: 길동무가 여는 것과 땅의 규칙(`systems/fieldLand.ts`)으로 열린 것이다.
 * `freed`는 길손의 주먹밥이다 — 길동무가 여는 샛길만 모두 열고 땅의 규칙은 그대로 둔다. 같은 길 · 같은 일 · 같은 열림이면 같은 객체다.
 */
export const withFieldSpurs = (
    road: FieldRoadLayout, layout: FieldNodeLayout, work: CompanionRoadWork | null, progress: FieldLandProgress = NOTHING_WALKED, freed = false,
): FieldRoadLayout => {
    const landSpurs = readLandSpurs(road, layout, work, progress);
    const turned = Boolean(progress.sluice);
    // 걷는 칸과 그림을 정하는 것만 키에 넣는다 — 길에서 하는 일이 달라도 여는 것이 같으면 같은 길이다
    const others = planFieldSpurs(road, layout).map((spur): FieldRoadSpur => ({ ...spur, open: freed || SPUR_WORK[spur.kind] === work }));
    const key = [turned, ...landSpurs.map(({ open, walkOnly }) => `${open}:${walkOnly}`), ...others.map(({ open }) => open)].join();
    const cache = opened.get(road) ?? new Map<string, FieldRoadLayout>();
    opened.set(road, cache);
    const cached = cache.get(key);
    if (cached) return cached;
    const plan = planFieldLand(road, layout);
    const spurs: readonly FieldRoadSpur[] = [...landSpurs, ...others];
    const walkable = new Set([
        ...spurs.filter(({ open, walkOnly }) => open && !walkOnly).flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile]),
        ...(plan ? landSpurs.flatMap(({ open }, index) => (open ? getLandWalkTiles(plan, index) : [])) : []),
        ...(plan?.device ? [plan.device.tile] : []),
    ]);
    const tiles = road.tiles.map((tile, index) => (walkable.has(index) ? { kind: 'path' as const } : tile));
    const result: FieldRoadLayout = { ...road, tiles, spurs, ...(plan ? { land: toRoadLand(plan, work, turned) } : {}) };
    cache.set(key, result);
    return result;
};

export const isCacheTaken = (field: Pick<FieldMapState, 'caches'>, nodeId: number): boolean => Boolean(field.caches?.includes(nodeId));

/** 이 샛길을 연 것이 지금 길동무인가 — 아니면 길손의 주먹밥이거나 땅의 규칙이다 */
export const isSpurOpenedByFriend = (player: Player, { kind, walkOnly }: Pick<FieldRoadSpur, 'kind' | 'walkOnly'>): boolean => (
    !walkOnly && SPUR_WORK[kind] === getCompanionRoadWork(player)
);

/** 지금 찾을 수 있는 샛길 — 들어서는 노드를 밟았고, 길동무나 땅의 규칙이 열었고, 아직 찾지 않았다 */
export const findOpenSpur = (
    player: Player, field: FieldMapState, road: FieldRoadLayout, layout: FieldNodeLayout, nodeId: number,
): FieldRoadSpur | null => {
    if (!hasFieldSpurs(player) || isCacheTaken(field, nodeId)) return null;
    const work = getCompanionRoadWork(player);
    const spurs = withFieldSpurs(road, layout, work, field, isMealActive(player, 'riceball')).spurs ?? [];
    const index = spurs.findIndex((spur) => spur.nodeId === nodeId && spur.open);
    if (index < 0) return null;
    // 땅의 샛길이 앞에 있다 — 외딴 칸은 짝 돌기둥의 노드에서 들어선다
    const plan = spurs[index].walkOnly ? planFieldLand(road, layout) : null;
    return field.visited.includes(plan ? getLandEntryNode(plan, index) : nodeId) ? spurs[index] : null;
};

/** 물레를 돌릴 수 있는가 — 물 지도이고, 물레 곁 노드를 밟았다 */
export const canTurnSluice = (player: Player, field: FieldMapState, road: FieldRoadLayout, layout: FieldNodeLayout): boolean => {
    const plan = hasFieldSpurs(player) ? planFieldLand(road, layout) : null;
    return plan?.rule === 'flood' && plan.device !== undefined && field.visited.includes(plan.device.nodeId);
};

/** 이 노드를 지나며 문의 열쇠를 얻는가 — 처음 지날 때 한 번이고, 길동무가 이미 연 문이면 아니다 */
export const isKeyFoundAt = (player: Player, field: FieldMapState, layout: FieldNodeLayout, nodeId: number): boolean => {
    if (!hasFieldSpurs(player) || field.visited.includes(nodeId)) return false;
    const plan = planFieldLand(generateFieldRoad(layout), layout);
    return plan?.keyNode === nodeId && !isCacheTaken(field, plan.spurs[0].nodeId);
};

const levelOf = (loc: string): number => {
    const level = DB.MAPS[loc]?.level;
    const first = Array.isArray(level) ? level[0] : level;
    return typeof first === 'number' ? first : 0;
};

/** 굳은 용암 너머의 재료 — 그 지역에 재료가 없으면(화염의 사원 · 용암 지대) 레벨이 가장 가까운 불땅의 것이다. 한쪽이 빈손이면 고를 것이 없다 */
const getCrustMaterials = (loc: string): readonly string[] => {
    const near = BALANCE.FIELD_MAP_REGIONS.filter((region) => getFieldLandRule(region) === 'crust')
        .sort((a, b) => Math.abs(levelOf(a) - levelOf(loc)) - Math.abs(levelOf(b) - levelOf(loc)));
    return [loc, ...near].map((region) => getFieldRegionMaterials(DB.MAPS[region])).find((names) => names.length > 0) ?? [];
};

/** 샛길 끝에 있는 것 — 지역 재료 하나와 적 한 마리 몫의 골드. 굳은 용암의 두 곳은 하나가 골드만 두 몫, 하나가 재료만 둘이다 */
export const getCacheReward = (field: Pick<FieldMapState, 'loc' | 'seed'>, nodeId: number, spur: CrustSide | null = null): FieldChestReward => {
    const mapData = DB.MAPS[field.loc];
    const materials = spur === 'materials' ? getCrustMaterials(field.loc) : getFieldRegionMaterials(mapData);
    const rng = createDomainRandom(field.seed, field.loc, nodeId, 'cache');
    const draw = (): string[] => {
        const pick = materials[Math.floor(rng() * materials.length)];
        return pick ? [pick] : [];
    };
    const gold = Math.floor(getFieldRegionEnemyGold(mapData) * BALANCE.COMPANION.CACHE_GOLD_MULT);
    if (spur === 'gold') return { gold: gold * 2, items: [] };
    if (spur === 'materials') return { gold: 0, items: [...draw(), ...draw()] };
    return { gold, items: draw() };
};

export type CrustSide = 'gold' | 'materials';

/** 굳은 용암 너머에 있는 것 — 앞 샛길이 골드, 뒤 샛길이 재료다. 다른 땅이면 null */
export const getCrustSide = (road: FieldRoadLayout, layout: FieldNodeLayout, nodeId: number): CrustSide | null => {
    const plan = planFieldLand(road, layout);
    if (plan?.rule !== 'crust') return null;
    const index = plan.spurs.findIndex((spur) => spur.nodeId === nodeId);
    return index < 0 ? null : index === 0 ? 'gold' : 'materials';
};
