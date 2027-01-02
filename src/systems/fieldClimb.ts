import type { ClimbBlessingId } from '../data/climbBlessings.js';
import { BALANCE } from '../data/constants.js';
import { DB } from '../data/db.js';
import { isTimedGuardEnabled } from '../utils/playerSettings.js';
import { createDomainRandom, deriveSeed } from '../utils/seededRandom.js';
import type { FieldMapState } from '../types/fieldMap.js';
import type { FieldNode, FieldNodeLayout, FieldNodeOmen } from '../types/fieldNodeMap.js';
import type { GameMap } from '../types/map.js';
import type { Monster, Player } from '../types/index.js';
import { getClimbBlessings, getUnlockedClimbBlessings, isClimbBlessingId } from './climbBlessing.js';
import { getCompanionRoadWork } from './companion.js';
import { isMealActive } from './townMeal.js';
import { getFieldNodeLayout, resolveFieldNodeStep, type FieldNodeStepOptions, type FieldNodeStepOutcome } from './fieldNodeState.js';
import { isForestSliceActive, prepareSliceEnemy } from './forestSlice.js';

/**
 * 숲 조각의 등반 판정(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §5 자리 · §6) — 어느 층이 제단이고 어느 층이 무리인가,
 * 제단이 무엇을 보이는가, 나타난 적에게 무엇을 찍는가. 순수 함수이고 게임 난수를 쓰지 않는다: 자리 · 후보 · 첫 예고가 모두 지도 씨앗의
 * 도메인 난수라 다시 불러와도 같다. 노드의 모양 · 종류(`FieldNodeLayout`)는 바꾸지 않는다 — 그 층의 상자가 아닌 노드가 맡는 일만 다르다.
 *
 * 걷기(리듀서 `FIELD_STEP`) · 화면의 걷기 배선(`useFieldMap`) · 적의 등장(`SET_ENEMY`)이 같은 판정을 읽는다. 숲 조각이 서지 않으면 받은
 * 값을 그대로 돌려준다.
 */

const RULES = BALANCE.FOREST_SLICE;

/** 지역이 적은 레벨 — 범위로 적은 지역은 아래쪽 값이고, 숫자가 아니면 0이다. */
const getRegionLevel = (mapData: GameMap | undefined): number => Number([mapData?.level].flat()[0]) || 0;

type ClimbPlayer = Pick<Player, 'settings' | 'loc' | 'trialRun' | 'fieldMap' | 'meta' | 'meal' | 'challengeModifiers' | 'companions'>;

export type ClimbNodeRole = 'altar' | 'pack';

export interface ClimbPlan {
    /** 제단이 서는 층(오름차순) — ⌊n/3⌋ · ⌊2n/3⌋에 가장 가까운, 맡을 노드가 있는 서로 다른 두 층. */
    readonly altarFloors: readonly number[];
    /** 상자가 아닌 노드가 모두 무리인 층(오름차순). 제단 층은 아니다. */
    readonly packFloors: readonly number[];
}

// ── 자리(§5 · §6) ───────────────────────────────────────────────────────────

/**
 * 제단 · 무리가 될 수 있는 노드인가 — 상자 · 입구 · 꼭대기가 아닌 노드 전부다. 조우 노드에만 붙이던 동안 빈 길이 섞인 층에서 비켜 가
 * 무작위로 오르면 등반마다 제단 0.88번 · 무리 0.69번이었다(명세 §10).
 */
const canHoldRole = (node: FieldNode | undefined): boolean => node?.kind === 'encounter' || node?.kind === 'path';

/** 목표 층에 가장 가까운 층(같으면 아래층) — 없으면 null. */
const nearestFloor = (floors: readonly number[], target: number): number | null => (
    floors.reduce<number | null>((best, row) => (best === null || Math.abs(row - target) < Math.abs(best - target) ? row : best), null)
);

/** 지도 모양의 등반 계획 — 같은 지도면 언제나 같다. */
export const planClimb = (layout: Pick<FieldNodeLayout, 'loc' | 'seed' | 'rows' | 'nodes'>): ClimbPlan => {
    const floors = [...new Set(layout.nodes.filter(canHoldRole).map((node) => node.row))].sort((a, b) => a - b);
    const altarFloors: number[] = [];
    for (const target of [Math.floor(layout.rows / 3), Math.floor((layout.rows * 2) / 3)]) {
        const row = nearestFloor(floors.filter((floor) => !altarFloors.includes(floor)), target);
        if (row !== null) altarFloors.push(row);
    }
    const open = floors.filter((row) => !altarFloors.includes(row));
    const rng = createDomainRandom(layout.seed, layout.loc, 'node-map', 'climb-pack');
    const packFloors: number[] = [];
    while (packFloors.length < RULES.PACK_FLOORS && open.length > 0) {
        packFloors.push(open.splice(Math.floor(rng() * open.length), 1)[0]);
    }
    return { altarFloors: altarFloors.sort((a, b) => a - b), packFloors: packFloors.sort((a, b) => a - b) };
};

const readLayout = (field: FieldMapState): FieldNodeLayout | null => {
    const mapData = DB.MAPS[field.loc];
    return mapData ? getFieldNodeLayout(field, mapData) : null;
};

/** 이 지도의 등반 계획 — 숲 조각이 서는지는 보지 않는다(`getActiveClimbRole`이 본다). */
export const getClimbPlan = (field: FieldMapState): ClimbPlan => {
    const layout = readLayout(field);
    return layout ? planClimb(layout) : { altarFloors: [], packFloors: [] };
};

/** 그 노드가 맡는 일 — 제단 층 · 무리 층의 상자가 아닌 노드는 모두 그 일을 한다. */
export const getClimbNodeRole = (field: FieldMapState, nodeId: number): ClimbNodeRole | null => {
    const layout = readLayout(field);
    const node = layout?.nodes[nodeId];
    if (!layout || !node || !canHoldRole(node)) return null;
    const plan = planClimb(layout);
    if (plan.altarFloors.includes(node.row)) return 'altar';
    return plan.packFloors.includes(node.row) ? 'pack' : null;
};

/** 지금 걷는 지도 — 숲 조각이 서고 그 지도가 지금 지역의 것일 때만. */
const getClimbField = (player: ClimbPlayer | null | undefined): FieldMapState | null => {
    const field = player?.fieldMap;
    return field && field.loc === player?.loc && isForestSliceActive(player) ? field : null;
};

/** 지금 지도에서 그 노드가 맡는 일 — 화면의 기척 · 걷기 · 적의 등장이 읽는다. */
export const getActiveClimbRole = (player: ClimbPlayer | null | undefined, nodeId: number): ClimbNodeRole | null => {
    const field = getClimbField(player);
    return field ? getClimbNodeRole(field, nodeId) : null;
};

/** 제단 · 무리에는 기척을 달지 않는다 — 둘 다 탐험하지 않으므로 기척이 말하는 일이 일어나지 않는다. */
export const withoutClimbRoleOmens = (
    player: ClimbPlayer | null | undefined, omens: ReadonlyMap<number, FieldNodeOmen>,
): ReadonlyMap<number, FieldNodeOmen> => {
    const field = getClimbField(player);
    if (!field || omens.size === 0) return omens;
    return new Map([...omens].filter(([nodeId]) => getClimbNodeRole(field, nodeId) === null));
};

// ── 제단(§6-1) ──────────────────────────────────────────────────────────────

/** 제단이 한 번에 보이는 축복의 수 — 한 끼 '맑은 차'나 빛의 길동무가 하나 더 보인다(함께여도 하나다) */
export const getAltarOfferCount = (player: ClimbPlayer | null | undefined): number => (
    RULES.ALTAR_OFFER_COUNT + (isMealActive(player, 'tea') || getCompanionRoadWork(player) === 'altar' ? RULES.EXTRA_OFFERS : 0)
);

/**
 * 그 층의 제단이 보일 축복 — 그 계승 단계까지 열린 것을 지도 씨앗 · 층으로 섞은 순서에서 아직 없는 것 앞 셋이다. 섞기 전에 거르므로 계승하지
 * 않은 플레이어의 제단은 묶음이 늘어도 그대로다.
 */
export const drawAltarOffer = (field: Pick<FieldMapState, 'loc' | 'seed'>, floor: number, owned: readonly ClimbBlessingId[], rank = 0, count: number = RULES.ALTAR_OFFER_COUNT): ClimbBlessingId[] => {
    const rng = createDomainRandom(field.seed, field.loc, 'node-map', 'altar', floor);
    const pool = getUnlockedClimbBlessings(rank);
    const order: ClimbBlessingId[] = [];
    while (pool.length > 0) order.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    return order.filter((id) => !owned.includes(id)).slice(0, count);
};

/** 아직 쓰지 않은 제단인가 — 제단은 층마다 한 번이다. 같은 층의 다른 제단을 밟았으면 이미 썼다. */
export const isUnusedAltar = (player: ClimbPlayer | null | undefined, nodeId: number): boolean => {
    const field = getClimbField(player);
    const layout = field ? readLayout(field) : null;
    if (!field || !layout || getClimbNodeRole(field, nodeId) !== 'altar') return false;
    const { row } = layout.nodes[nodeId];
    return !field.visited.some((id) => layout.nodes[id]?.row === row && canHoldRole(layout.nodes[id]));
};

/**
 * 고르기를 기다리는 축복 — 없으면 null. 세이브에서 온 값은 여기서 거른다: 모르는 축복 · 이미 가진 축복 · 겹친 것을 빼고, 제단에 서 있지
 * 않거나 남은 것이 없으면 없는 것으로 본다(망가진 세이브 · 설정을 끈 플레이어가 걷지 못하게 되지 않는다).
 */
export const getAltarOffer = (player: ClimbPlayer | null | undefined): ClimbBlessingId[] | null => {
    const field = getClimbField(player);
    if (!field || !Array.isArray(field.altarOffer) || getClimbNodeRole(field, field.pos) !== 'altar') return null;
    const owned = getClimbBlessings(player);
    const offer = [...new Set(field.altarOffer.filter(isClimbBlessingId))].filter((id) => !owned.includes(id));
    return offer.length > 0 ? offer.slice(0, getAltarOfferCount(player)) : null;
};

/** 축복을 고른(또는 지나친) 지도 — 제단은 닫힌다. */
export const settleAltarOffer = (player: ClimbPlayer, field: FieldMapState, blessingId: ClimbBlessingId | null): FieldMapState => {
    const { altarOffer: _offer, ...rest } = field;
    return blessingId === null ? rest : { ...rest, blessings: [...getClimbBlessings(player), blessingId] };
};

export type ClimbStepOutcome = FieldNodeStepOutcome | { kind: 'altar' } | { kind: 'pack' };

/**
 * 한 걸음 — 노드 지도의 걸음(`resolveFieldNodeStep`) 그대로이고, 숲 조각의 제단 · 무리만 다르다. 처음 밟으면 탐험(처리할 일 `encounter`)이나
 * 조용한 길 대신 제단은 축복을 보이고 무리는 싸움(처리할 일 `pack`)을 남긴다. 이미 밟은 노드 · 이미 쓴 층의 제단 · 보일 축복이 남지 않은
 * 제단은 조용한 걸음이다.
 */
export const resolveClimbStep = (
    player: ClimbPlayer | null | undefined, field: FieldMapState, layout: FieldNodeLayout, nodeId: number, options: FieldNodeStepOptions = {},
): { state: FieldMapState; outcome: ClimbStepOutcome } => {
    const step = resolveFieldNodeStep(field, layout, nodeId, options);
    if (step.outcome.kind === 'blocked' || field.visited.includes(nodeId)) return step;
    const role = getActiveClimbRole(player, nodeId);
    if (role === null) return step;
    if (role === 'pack') return { state: { ...step.state, pending: { kind: 'pack' } }, outcome: { kind: 'pack' } };
    const { altarOffer: _stale, ...rest } = step.state;
    const reached: FieldMapState = { ...rest, pending: null };
    const offer = isUnusedAltar(player, nodeId) ? drawAltarOffer(field, layout.nodes[nodeId].row, getClimbBlessings(player), player?.meta?.prestigeRank, getAltarOfferCount(player)) : [];
    return offer.length > 0
        ? { state: { ...reached, altarOffer: offer }, outcome: { kind: 'altar' } }
        : { state: reached, outcome: { kind: 'moved' } };
};

/** 밟아도 아무 일이 없는 노드인가 — 화면은 이런 노드에서 결과를 기다리지 않고 이어 걷는다. */
export const isQuietClimbStep = (
    player: ClimbPlayer | null | undefined, field: FieldMapState, layout: FieldNodeLayout, nodeId: number, options: FieldNodeStepOptions = {},
): boolean => resolveClimbStep(player, field, layout, nodeId, options).outcome.kind === 'moved';

// ── 적의 등장(§3 · §5) ──────────────────────────────────────────────────────

/**
 * 숲 조각에서 나타난 적에게 규칙을 찍는다 — 무리 노드가 세운 우두머리(`climbPack`)와 꼭대기 지킴이에게만 동료가 붙는다(무리를 이끌 수 없는
 * 적이면 붙지 않는다). 선 자리로 정하지 않는다: 지나간 무리 노드에서 정찰로 만난 적까지 무리가 됐다.
 * 부르는 곳은 적이 나타나는 전이 `SET_ENEMY` 하나다(예상 피해를 먼저 말해야 하는 지킴이만 미리 찍는다). 이미 찍었거나 숲 조각이 서지
 * 않으면 같은 참조. 첫 예고의 씨앗은 지도 씨앗 · 노드 · 종이다 — 탐험 난수를 쓰지 않는다.
 */
export const stampSliceEnemy = (player: ClimbPlayer, enemy: Monster): Monster => {
    if (enemy.slice || !isForestSliceActive(player)) return enemy;
    const field = getClimbField(player);
    const seed = deriveSeed(field?.seed ?? 0, String(player.loc), 'slice-enemy', field?.pos ?? 0, String(enemy.baseName ?? enemy.name ?? ''));
    const stamped = prepareSliceEnemy(enemy, {
        seed, pack: Boolean(enemy.climbGuardian || enemy.climbPack), counters: getRegionLevel(DB.MAPS[String(player.loc)]) >= RULES.COUNTER_MIN_LEVEL,
    });
    //   맞춰 막기(TIMED_GUARD_SPEC) — 서는 지역 · 설정을 여기서 한 번만 읽는다
    const timed = BALANCE.TIMED_GUARD.REGIONS.includes(String(player.loc)) && isTimedGuardEnabled(player);
    return timed && stamped.slice ? { ...stamped, slice: { ...stamped.slice, timed: true } } : stamped;
};
