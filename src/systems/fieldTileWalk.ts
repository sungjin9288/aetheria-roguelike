import { buildFieldRoadTilemap, roadTileToCell } from '../utils/fieldRoadScene';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout } from '../types/fieldRoad';

/**
 * 길 지도의 걷기(2026-12-26 소유자 결정 "맵에서 길 모양은 전부 다 갈 수 있어야", docs/design/overhaul-2026-12/FREE_WALK_PLAN.md §2 · §3).
 * 걸을 수 있는 칸은 **그림에 길로 칠한 칸 전부**다 — 지나온 길 · 옆 갈래 · 꼭대기 마당도 걷는다. 판정은 노드 지도 그대로다: 노드의 칸을 밟는
 * 순간 `AT.FIELD_STEP`이고, 그 사이의 칸은 화면 상태일 뿐이다(세이브 · 리듀서 · 게임 난수와 무관). 이 모듈은 그 칸들의 순수 함수다.
 *
 * 층의 줄에는 노드 칸만 길이라 노드를 밟지 않고 다음 층으로 갈 수 없다 — 그래서 칸으로 걸어 닿는 노드는 언제나 밟은 가장 높은 층 + 1 이하다.
 */

export type FieldWalkDirection = 'up' | 'down' | 'left' | 'right';

export const FIELD_WALK_DIRECTIONS: readonly FieldWalkDirection[] = ['up', 'left', 'right', 'down'];

type RoadSize = Pick<FieldRoadLayout, 'width' | 'height'>;

const OFFSETS: Readonly<Record<FieldWalkDirection, readonly [dx: number, dy: number]>> = {
    // 칸 좌표는 아래(입구)가 y = 0이다 — 위로 한 칸은 y + 1
    up: [0, 1],
    down: [0, -1],
    left: [-1, 0],
    right: [1, 0],
};

/** 이웃 칸 번호 — 지도 밖이면 null(가로 끝에서 다음 줄로 넘어가지 않는다) */
export const getNeighborFieldTile = (road: RoadSize, tile: number, direction: FieldWalkDirection): number | null => {
    const [dx, dy] = OFFSETS[direction];
    const x = (tile % road.width) + dx;
    const y = Math.floor(tile / road.width) + dy;
    return x >= 0 && x < road.width && y >= 0 && y < road.height ? y * road.width + x : null;
};

/** 두 이웃 칸 사이의 방향 — 이웃이 아니면 null */
export const getFieldTileDirection = (road: RoadSize, from: number, to: number): FieldWalkDirection | null => (
    FIELD_WALK_DIRECTIONS.find((direction) => getNeighborFieldTile(road, from, direction) === to) ?? null
);

interface WalkGround {
    readonly walkable: ReadonlySet<number>;
    /** 칸 → 그 칸을 밟으면 오르는 노드(노드의 칸 · 조우가 터지는 풀숲 칸). 꼭대기 마당은 공터(3×2) 전체가 마당이다 — 옆으로 들어서도 마당에 선 것이다 */
    readonly nodes: ReadonlyMap<number, number>;
}

// 길 객체는 `generateFieldRoad`가 캐시한다 — 그 객체가 살아 있는 동안만 들고 있는다
const groundCache = new WeakMap<FieldRoadLayout, WalkGround>();

/** 길 지도의 땅 — 그림이 길로 칠하는 칸을 그대로 읽는다. 두 번째 기준을 만들면 길로 보이는데 막히는 칸이 생긴다 */
const buildRoadGround = (road: FieldRoadLayout): WalkGround => {
    const { ground, plaza } = buildFieldRoadTilemap(road);
    const toTile = (cell: number): number => roadTileToCell(road, cell); // 위아래를 뒤집는 같은 식이라 거꾸로도 쓴다
    const nodes = new Map(plaza.map((cell) => [toTile(cell), road.nodeTiles.length - 1]));
    // 풀숲에서 조우가 터지는 칸 — 노드의 칸보다 먼저 밟힌다
    Object.entries(road.meetTiles ?? {}).forEach(([tile, id]) => nodes.set(Number(tile), id));
    road.nodeTiles.forEach((tile, id) => nodes.set(tile, id));
    return { walkable: new Set(ground.flatMap((kind, cell) => (kind === 'path' || kind === 'tall' ? [toTile(cell)] : []))), nodes };
};

/** 손으로 짠 땅(걷는 마을) — 걸을 칸을 스스로 든다. 꼭대기 마당이 없어 노드는 그 칸 하나뿐이다 */
const buildHandmadeGround = (road: FieldRoadLayout, walkTiles: readonly number[]): WalkGround => ({
    walkable: new Set(walkTiles),
    nodes: new Map(road.nodeTiles.map((tile, id) => [tile, id])),
});

const readGround = (road: FieldRoadLayout): WalkGround => {
    const cached = groundCache.get(road);
    if (cached) return cached;
    const built = road.walkTiles ? buildHandmadeGround(road, road.walkTiles) : buildRoadGround(road);
    groundCache.set(road, built);
    return built;
};

/** 걸을 수 있는 칸 — 길 지도는 그림에 길로 칠한 칸 전부, 손으로 짠 땅은 그 땅이 든 칸 */
export const getWalkableFieldTiles = (road: FieldRoadLayout): ReadonlySet<number> => readGround(road).walkable;

/** 그 칸을 밟으면 오르는 노드 — 노드 사이의 길이면 null */
export const getFieldTileNode = (road: FieldRoadLayout, tile: number): number | null => readGround(road).nodes.get(tile) ?? null;

/** 걸을 수 있는 이웃 칸 */
export const getWalkableNeighbors = (road: FieldRoadLayout, tile: number): readonly number[] => {
    const walkable = getWalkableFieldTiles(road);
    return FIELD_WALK_DIRECTIONS.flatMap((direction) => {
        const to = getNeighborFieldTile(road, tile, direction);
        return to !== null && walkable.has(to) ? [to] : [];
    });
};

/**
 * 가장 싼 길(지금 칸 제외, 도착 칸 포함) — `stepCost`는 그 칸을 밟는 값이고 `Infinity`면 밟지 않는다. 값이 같으면 위 → 왼쪽 → 오른쪽 → 아래
 * 순으로 먼저 닿은 길이다(같은 지도 · 같은 자리면 같은 길). 닿을 수 없거나 이미 그 칸이면 빈 목록이다.
 */
const findCheapestPath = (road: FieldRoadLayout, start: number, goal: number, stepCost: (tile: number) => number): readonly number[] => {
    const cost = new Map<number, number>([[start, 0]]);
    const cameFrom = new Map<number, number>();
    const open = [start];
    const closed = new Set<number>();
    while (open.length > 0) {
        const index = open.reduce((best, tile, i) => ((cost.get(tile) ?? 0) < (cost.get(open[best]) ?? 0) ? i : best), 0);
        const [at] = open.splice(index, 1);
        if (at === goal) break;
        closed.add(at);
        for (const to of getWalkableNeighbors(road, at)) {
            const next = (cost.get(at) ?? 0) + stepCost(to);
            if (closed.has(to) || !Number.isFinite(next) || next >= (cost.get(to) ?? Infinity)) continue;
            if (!cost.has(to)) open.push(to);
            cost.set(to, next);
            cameFrom.set(to, at);
        }
    }
    if (start === goal || !cameFrom.has(goal)) return [];
    const path = [goal];
    for (let at = cameFrom.get(goal); at !== undefined && at !== start; at = cameFrom.get(at)) path.unshift(at);
    return path;
};

/** 두 칸을 잇는 가장 짧은 길 — 그림이 뒤처졌을 때 따라 걸을 칸들이다(`useFieldRoadMotion`) */
export const getFieldTilePath = (road: FieldRoadLayout, from: number, to: number): readonly number[] => findCheapestPath(road, from, to, () => 1);

/**
 * 이어진 다음 노드 `nextId`까지 걸을 칸들 — 노드 단추 · 자동 걷기 · 자동 탐험의 걸음이다. 가는 길에 다른 노드를 밟지 않는다(밟으면 그 노드로 오른 것이
 * 된다). 이미 밟은 노드(`visited`)와 `pos`(마지막으로 밟은 노드)는 지나가도 된다 — 옆 갈래로 돌아가려면 아래 노드를 거친다.
 */
export const planFieldTilePath = (
    road: FieldRoadLayout, pos: number, tile: number, nextId: number, visited: readonly number[] = [],
): readonly number[] => {
    const goal = road.nodeTiles[nextId];
    if (goal === undefined) return [];
    return findCheapestPath(road, tile, goal, (to) => {
        const node = getFieldTileNode(road, to);
        return node === null || node === pos || node === nextId || visited.includes(node) ? 1 : Infinity;
    });
};

// 닫힌 상자를 밟는 값 — 지도의 어떤 돌아가는 길보다 비싸다(돌아갈 길이 있으면 언제나 돌아간다)
const CLOSED_CHEST_COST = 10_000;
// 마당은 한가운데(노드의 칸)로 들어선다 — 길이가 같은 길이면 옆 칸으로 들어가지 않는다
const PLAZA_EDGE_COST = 0.5;

/**
 * 누른 칸까지 걸을 칸들 — 가장 짧은 길이되, 목적지가 아닌 닫힌 상자는 비켜 간다. 비켜 갈 길이 없으면 밟는다(가장 적게).
 * `visited`는 밟은 노드다 — 밟은 상자는 이미 열렸다.
 */
export const planFieldTapPath = (
    road: FieldRoadLayout, layout: Pick<FieldNodeLayout, 'nodes'>, visited: readonly number[], tile: number, goal: number,
): readonly number[] => findCheapestPath(road, tile, goal, (to) => {
    const node = getFieldTileNode(road, to);
    if (node === null || to === goal) return 1;
    if (layout.nodes[node]?.kind === 'chest' && !visited.includes(node)) return CLOSED_CHEST_COST;
    return node === road.nodeTiles.length - 1 && to !== road.nodeTiles[node] ? 1 + PLAZA_EDGE_COST : 1;
});

/** 선 칸이 그 칸이거나 바로 곁인가(대각선 포함) */
export const isBesideTile = (width: number, target: number, tile: number): boolean => (
    Math.abs((target % width) - (tile % width)) <= 1 && Math.abs(Math.floor(target / width) - Math.floor(tile / width)) <= 1
);

/** 화면의 한 자리에서 가장 가까운 걸을 수 있는 칸 — 자리는 지도 왼쪽 위에서 잰 칸 단위(칸의 가운데는 + 0.5) */
export const findNearestFieldTile = (road: FieldRoadLayout, point: { readonly x: number; readonly y: number }): number => {
    let best = road.nodeTiles[0];
    let bestDistance = Infinity;
    getWalkableFieldTiles(road).forEach((tile) => {
        const dx = (tile % road.width) + 0.5 - point.x;
        const dy = road.height - 1 - Math.floor(tile / road.width) + 0.5 - point.y;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance || (distance === bestDistance && tile < best)) {
            best = tile;
            bestDistance = distance;
        }
    });
    return best;
};

/** 밟았고 아직 알리지 않은 노드 */
export interface FieldArrival {
    readonly nodeId: number;
    /** 그 노드를 밟기 전의 칸 — 알릴 수 없게 되면 이 칸으로 물러난다 */
    readonly back: number;
    /** 결과를 봐야 한다(조우 · 상자 · 마당) — 알리기 전에는 더 걷지 않는다 */
    readonly stop: boolean;
}

/**
 * 주인공이 선 칸(화면 상태 — 세이브 봉투 · 리듀서에 넣지 않는다). `key`는 그 지도 · 순번이고 `pos`는 마지막으로 알린 노드다.
 */
export interface FieldTileWalkState {
    readonly key: string;
    readonly pos: number;
    /** 알리기 전의 노드 — 리듀서가 받을 때까지는 지도의 자리가 아직 여기다 */
    readonly was: number;
    readonly tile: number;
    readonly from: number;
    readonly arrivals: readonly FieldArrival[];
}

export const getFieldTileWalkKey = (layout: Pick<FieldNodeLayout, 'loc' | 'seed'>, seq: number): string => `${layout.loc}:${layout.seed}:${seq}`;

export const startFieldTileWalk = (key: string, road: FieldRoadLayout, pos: number): FieldTileWalkState => (
    { key, pos, was: pos, tile: road.nodeTiles[pos], from: road.nodeTiles[pos], arrivals: [] }
);

/** 이 칸이 지금 지도의 것인가 — 지도 · 순번이 같고 지도의 자리가 알린 노드(받기 전이면 그 앞 노드)다. 아니면(세이브를 되돌렸다) 노드의 칸에서 다시 선다 */
export const isFieldTileWalkLive = (state: FieldTileWalkState, key: string, pos: number): boolean => (
    state.key === key && (state.pos === pos || state.was === pos)
);

/** 리듀서가 그 노드를 받았다 — 이제 앞 노드로 되돌아간 지도는 다른 지도다 */
export const confirmFieldArrival = (state: FieldTileWalkState, pos: number): FieldTileWalkState => (
    state.pos === pos && state.was !== pos ? { ...state, was: pos } : state
);

/** 도착을 알리고 결과를 봐야 다음 칸을 걸을 수 있다 */
export const isFieldArrivalPending = (state: FieldTileWalkState): boolean => state.arrivals.some((arrival) => arrival.stop);

/**
 * 이웃 칸으로 한 칸 — 걸을 수 없는 칸이거나 도착을 기다리는 중이면 같은 상태다. `isQuiet`은 밟아도 아무 일이 없는 노드인가다(이미 밟았거나 빈 길) —
 * 그런 노드는 기다리지 않고 이어 걷고, 알리는 것만 밟은 순간에 한다.
 */
export const walkFieldTile = (
    road: FieldRoadLayout, state: FieldTileWalkState, to: number, isQuiet: (nodeId: number) => boolean,
): FieldTileWalkState => {
    if (isFieldArrivalPending(state) || !getWalkableNeighbors(road, state.tile).includes(to)) return state;
    const node = getFieldTileNode(road, to);
    const last = state.arrivals.at(-1)?.nodeId ?? state.pos;
    const arrivals = node === null || node === last
        ? state.arrivals
        : [...state.arrivals, { nodeId: node, back: state.tile, stop: !isQuiet(node) }];
    return { ...state, tile: to, from: state.tile, arrivals };
};

/**
 * 밟은 노드를 하나 알린다 — 밟은 순서대로, 한 번씩. `allowed`가 거짓이면(대화상자가 덮었다 · 걸을 수 없다) 알리지 않고 그 노드를 밟기 전 칸으로
 * 물러난다. 알릴 것이 없으면 null이다.
 */
export const settleFieldArrival = (
    state: FieldTileWalkState, allowed: boolean,
): { readonly state: FieldTileWalkState; readonly arrived: number | null } => {
    const [first, ...rest] = state.arrivals;
    if (!first) return { state, arrived: null };
    return allowed
        ? { state: { ...state, pos: first.nodeId, was: state.pos, arrivals: rest }, arrived: first.nodeId }
        : { state: { ...state, tile: first.back, from: state.tile, arrivals: [] }, arrived: null };
};
