import { BALANCE } from '../data/constants';
import { getFieldRoadRoute } from './fieldRoad';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout } from '../types/fieldRoad';

/**
 * 2026-12 한 칸 걷기(docs/design/overhaul-2026-12/STEP_WALK_ENCOUNTER_PLAN.md §2, 소유자 요청 "맵에서 한칸씩 움직여야하고").
 * 길 지도에서 입력 한 번 = 한 칸이다. 판정은 노드 지도 그대로다 — 다음 노드의 칸을 밟는 순간 `AT.FIELD_STEP`이고, 그 사이의 칸은
 * 화면 상태일 뿐이다(세이브 · 리듀서 · 난수와 무관). 이 모듈은 그 칸들의 순수 함수다.
 *
 * 걸을 수 있는 칸은 **지금 노드에서 이어진 다음 노드들로 가는 오솔길의 합집합**이다. 그림에는 다른 노드의 길도 있지만 합집합
 * 밖이라 막힌다 — 오솔길은 다른 노드의 칸을 지나지 않으므로 이 안에서 닿는 노드는 이어진 다음 노드뿐이다.
 */

export type FieldWalkDirection = 'up' | 'down' | 'left' | 'right';

export const FIELD_WALK_DIRECTIONS: readonly FieldWalkDirection[] = ['up', 'left', 'right', 'down'];

const OFFSETS: Readonly<Record<FieldWalkDirection, readonly [dx: number, dy: number]>> = {
    // 칸 좌표는 아래(입구)가 y = 0이다 — 위로 한 칸은 y + 1
    up: [0, 1],
    down: [0, -1],
    left: [-1, 0],
    right: [1, 0],
};

export type FieldTileStep =
    | { readonly kind: 'blocked' }
    /** `arrived` — 그 칸이 다음 노드의 칸이면 그 노드 id */
    | { readonly kind: 'moved'; readonly tile: number; readonly arrived: number | null };

/** 이웃 칸 번호 — 지도 밖이면 null(가로 끝에서 다음 줄로 넘어가지 않는다) */
export const getNeighborFieldTile = (
    road: Pick<FieldRoadLayout, 'width' | 'height'>, tile: number, direction: FieldWalkDirection,
): number | null => {
    const [dx, dy] = OFFSETS[direction];
    const x = (tile % road.width) + dx;
    const y = Math.floor(tile / road.width) + dy;
    return x >= 0 && x < road.width && y >= 0 && y < road.height ? y * road.width + x : null;
};

/** 두 이웃 칸 사이의 방향 — 이웃이 아니면 null */
export const getFieldTileDirection = (
    road: Pick<FieldRoadLayout, 'width' | 'height'>, from: number, to: number,
): FieldWalkDirection | null => FIELD_WALK_DIRECTIONS.find((direction) => getNeighborFieldTile(road, from, direction) === to) ?? null;

const getNextRoutes = (road: FieldRoadLayout, layout: FieldNodeLayout, pos: number): readonly (readonly number[])[] => (
    (layout.nodes[pos]?.next ?? []).map((next) => getFieldRoadRoute(road, pos, next))
);

/** 걸을 수 있는 칸 — 지금 노드의 칸과, 이어진 다음 노드들로 가는 오솔길의 칸 전부(다음 노드의 칸 포함) */
export const getWalkableFieldTiles = (road: FieldRoadLayout, layout: FieldNodeLayout, pos: number): ReadonlySet<number> => (
    new Set([road.nodeTiles[pos], ...getNextRoutes(road, layout, pos).flat()])
);

const findArrivedNode = (road: FieldRoadLayout, layout: FieldNodeLayout, pos: number, tile: number): number | null => (
    layout.nodes[pos]?.next.find((next) => road.nodeTiles[next] === tile) ?? null
);

/** 한 방향으로 한 칸 — 막혔거나, 옮긴 칸과 그 칸에서 밟은 다음 노드 */
export const stepFieldTile = (
    road: FieldRoadLayout, layout: FieldNodeLayout, pos: number, tile: number, direction: FieldWalkDirection,
): FieldTileStep => {
    const to = getNeighborFieldTile(road, tile, direction);
    if (to === null || !getWalkableFieldTiles(road, layout, pos).has(to)) return { kind: 'blocked' };
    return { kind: 'moved', tile: to, arrived: findArrivedNode(road, layout, pos, to) };
};

/** 이웃 네 방향 가운데 갈 수 있는 방향 */
export const getOpenFieldDirections = (
    road: FieldRoadLayout, layout: FieldNodeLayout, pos: number, tile: number,
): readonly FieldWalkDirection[] => {
    const walkable = getWalkableFieldTiles(road, layout, pos);
    return FIELD_WALK_DIRECTIONS.filter((direction) => {
        const to = getNeighborFieldTile(road, tile, direction);
        return to !== null && walkable.has(to);
    });
};

const OPPOSITE: Readonly<Record<FieldWalkDirection, FieldWalkDirection>> = { up: 'down', down: 'up', left: 'right', right: 'left' };

/**
 * 누르고 있을 때의 다음 한 칸 — 누른 쪽이 열려 있으면 그쪽이고, 막혔으면 **길이 하나로 꺾일 때만** 길을 따라 돈다(온 쪽과 누른 쪽의
 * 반대로는 가지 않는다). 갈래가 둘이면 누른 쪽 그대로다 — 막혀서 멈추고, 어느 쪽인지는 플레이어가 고른다.
 * `last`는 바로 전에 걸은 쪽(없으면 null), `held`는 지금 누르는 쪽이다.
 */
export const getHeldFieldDirection = (
    held: FieldWalkDirection, last: FieldWalkDirection | null, open: readonly FieldWalkDirection[],
): FieldWalkDirection => {
    if (last === null || open.includes(held)) return held;
    const turns = open.filter((direction) => direction !== OPPOSITE[last] && direction !== OPPOSITE[held]);
    return turns.length === 1 ? turns[0] : held;
};

/** 되돌아가는 쪽인가 */
export const isOppositeFieldDirection = (a: FieldWalkDirection, b: FieldWalkDirection): boolean => OPPOSITE[a] === b;

/**
 * 누른 자리 → 걸을 방향. `dx` · `dy`는 주인공 칸 중심에서 누른 자리까지의 화면 거리(칸 단위, 아래가 +)다.
 * 큰 축을 따르고, 그쪽이 막혔고 작은 축이 열려 있으면 작은 축이다. 주인공이 선 칸을 누르면 방향이 없다(null).
 * 작은 축은 손가락 떨림보다 커야 한다 — 바로 위의 막힌 나무를 눌렀는데 옆으로 걷지 않게.
 */
export const getFieldWalkDirection = (
    dx: number, dy: number, open: readonly FieldWalkDirection[],
): FieldWalkDirection | null => {
    const width = Math.abs(dx);
    const height = Math.abs(dy);
    if (Math.max(width, height) < BALANCE.FIELD_ROAD_PRESS_DEAD_TILES) return null;
    const horizontal: FieldWalkDirection = dx < 0 ? 'left' : 'right';
    const vertical: FieldWalkDirection = dy < 0 ? 'up' : 'down';
    const [major, minor, minorSize] = width > height
        ? [horizontal, vertical, height] as const
        : [vertical, horizontal, width] as const;
    if (!open.includes(major) && open.includes(minor) && minorSize >= BALANCE.FIELD_ROAD_PRESS_MINOR_TILES) return minor;
    return major;
};

/** 지금 칸에서 다음 노드 `nextId`의 칸까지 걸을 칸들(지금 칸 제외, 도착 칸 포함) — 걸을 수 있는 칸 안의 가장 짧은 길. 이어지지 않았으면 빈 목록 */
export const planFieldTilePath = (
    road: FieldRoadLayout, layout: FieldNodeLayout, pos: number, tile: number, nextId: number,
): readonly number[] => {
    if (!layout.nodes[pos]?.next.includes(nextId)) return [];
    const goal = road.nodeTiles[nextId];
    const walkable = getWalkableFieldTiles(road, layout, pos);
    const cameFrom = new Map<number, number | null>([[tile, null]]);
    const queue = [tile];
    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
        if (at === goal) break;
        for (const direction of FIELD_WALK_DIRECTIONS) {
            const to = getNeighborFieldTile(road, at, direction);
            // 가는 길에 다른 다음 노드를 밟지 않는다 — 밟으면 그 노드로 오른 것이 된다
            if (to === null || !walkable.has(to) || cameFrom.has(to) || (to !== goal && findArrivedNode(road, layout, pos, to) !== null)) continue;
            cameFrom.set(to, at);
            queue.push(to);
        }
    }
    if (tile === goal || !cameFrom.has(goal)) return [];
    const path: number[] = [];
    for (let at: number | null = goal; at !== null && at !== tile; at = cameFrom.get(at) ?? null) path.unshift(at);
    return path;
};

/**
 * 노드 사이에서 주인공이 선 칸(화면 상태 — 세이브 봉투 · 리듀서에 넣지 않는다). `key`는 그 지도 · 순번 · 노드이고, 바뀌면 새 노드의
 * 칸에서 다시 시작한다. `arriving`은 밟았지만 아직 알리지 않은 다음 노드다 — 알리기 전에는 다른 입력을 받지 않으므로 한 번만 알린다.
 */
export interface FieldTileWalkState {
    readonly key: string;
    readonly tile: number;
    /** 바로 전 칸 — 도착을 알릴 수 없게 되면(대화상자가 열렸다) 이 칸으로 물러난다 */
    readonly from: number;
    readonly arriving: number | null;
}

export const getFieldTileWalkKey = (layout: FieldNodeLayout, seq: number, pos: number): string => `${layout.loc}:${layout.seed}:${seq}:${pos}`;

export const startFieldTileWalk = (key: string, road: FieldRoadLayout, pos: number): FieldTileWalkState => (
    { key, tile: road.nodeTiles[pos], from: road.nodeTiles[pos], arriving: null }
);

/** 한 칸 걷기 — 도착을 알리는 중이면 `waiting`이고 상태는 그대로다 */
export const walkFieldTile = (
    road: FieldRoadLayout, layout: FieldNodeLayout, pos: number, state: FieldTileWalkState, direction: FieldWalkDirection,
): { readonly state: FieldTileWalkState; readonly step: FieldTileStep | { readonly kind: 'waiting' } } => {
    if (state.arriving !== null) return { state, step: { kind: 'waiting' } };
    const step = stepFieldTile(road, layout, pos, state.tile, direction);
    if (step.kind === 'blocked') return { state, step };
    return { state: { ...state, tile: step.tile, from: state.tile, arriving: step.arrived }, step };
};

/** 밟은 노드를 알린다 — `allowed`가 거짓이면(대화상자가 덮었다 · 걸을 수 없다) 알리지 않고 한 칸 물러난다. 두 번 부르면 두 번째는 null이다. */
export const settleFieldArrival = (
    state: FieldTileWalkState, allowed: boolean,
): { readonly state: FieldTileWalkState; readonly arrived: number | null } => {
    if (state.arriving === null) return { state, arrived: null };
    return allowed
        ? { state: { ...state, arriving: null }, arrived: state.arriving }
        : { state: { ...state, tile: state.from, arriving: null }, arrived: null };
};

/**
 * 화면이 한 칸 걷기의 결과로 할 일 — walk 이어 걸어도 된다 · halt 옮겼지만 여기서 멈춘다(다음 노드) · blocked 막혔다 ·
 * busy 앞 칸을 아직 걷는 중이다(조금 뒤에 다시) · refused 지금은 걷지 않는다
 */
export type FieldStepFeedback = 'walk' | 'halt' | 'blocked' | 'busy' | 'refused';
