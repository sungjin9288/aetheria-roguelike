import { BALANCE } from '../data/constants';
import { DB } from '../data/db';
import { FIELD_ROAD_TILE_PX } from '../utils/fieldRoadPaint';
import { valueNoise } from '../utils/fieldRoadNoise';
import { isFieldRoadEnabled } from '../utils/playerSettings';
import { createDomainRandom } from '../utils/seededRandom';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout, FieldRoadPoint, FieldRoadTile, FieldRoadTileKind, FieldRoadTorch } from '../types/fieldRoad';
import type { Player } from '../types/player';
import { planCaveTorches } from './caveTorch';
import { getFieldBiome } from './fieldBiome';
import { planClimb } from './fieldClimb';

/**
 * 2026-12 길 필드 시제품(docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md, 소유자 결정 "C안 숲 시제품"). 노드 지도의 그래프(입구 → 층 →
 * 꼭대기 마당)를 숲길 격자로 옮긴다 — 노드는 길 위의 자리이고 연결은 꺾인 오솔길이다(Dead Cells식 개념 그래프 + 길).
 *
 * **표시만 한다.** 걷는 규칙 · 판정은 노드 지도 그대로다(이어진 바로 위 층 노드로만 오른다 — `AT.FIELD_STEP`, 조우 노드 = `explore()` 한 번).
 * 그래서 리듀서 · 세이브 · 난수 소비가 바뀌지 않는다. 다른 것은 길로 그린 칸을 어디든 걷는 것뿐이다(화면 상태, `systems/fieldTileWalk.ts`).
 * 순수 함수이고 게임 난수를 쓰지 않는다(지도 씨앗의 도메인 난수만).
 */

const ROAD_CACHE_LIMIT = 4;
const roadCache = new Map<string, FieldRoadLayout>();

const tileIndex = (width: number, x: number, y: number): number => y * width + x;

export const fieldRoadEdgeKey = (from: number, to: number): string => `${from}-${to}`;

/**
 * 이 플레이어 · 지역에 길 지도를 그린다 — 설정이 켜져 있고(기본 켬) 노드 지도를 오르는 사냥 지역이다.
 * 2026-12 확장: 고요한 숲 한 곳이던 시제품을 노드 지도 지역 전부로 넓혔다 — 그림은 같고 색만 지역의 바이옴 팔레트다(`data/fieldRoadPalette.ts`).
 * 기본 켬(원장 §202)부터 오늘의 시련 지도도 길로 그린다 — 시련은 본편의 설정을 가져오므로, 끄지 않은 플레이어가 시련에서만
 * 노드 지도를 보던 것을 없앴다. 표시만이라 판정 · 난수 · 세이브는 노드 지도 그대로다.
 */
export const isFieldRoadActive = (player: Pick<Player, 'settings'> | null | undefined, loc: string | null | undefined): boolean => (
    Boolean(player)
    && isFieldRoadEnabled(player)
    && Boolean(loc && (BALANCE.FIELD_MAP_REGIONS as readonly string[]).includes(loc))
);

/** 지도 가로 칸 수 — 레벨 구간이 오를수록 넓다. */
export const getFieldRoadWidth = (band: number): number => {
    const widths = BALANCE.FIELD_ROAD_WIDTH_BY_BAND;
    return widths[Math.max(0, Math.min(widths.length - 1, band))];
};

/** 같은 층의 노드 사이에 두는 칸 — 붙어 서면 한 덩어리 공터로 보인다 */
const NODE_GAP_TILES = 3;

/**
 * 노드의 가로 자리 — 가장자리 한 칸씩(숲의 벽)을 뺀 폭을 세 구역(왼 · 가운데 · 오른쪽 열)으로 나누고 구역 안에서 고른다. 아래 노드의 자리 쪽으로
 * 절반 끌려가 길이 층마다 크게 꺾이지 않는다. 열 순서를 지키므로 같은 층의 노드는 겹치지 않는다.
 */
const nodeColumnX = (width: number, col: number, wobble: number, below: readonly number[], left: number | null): number => {
    const inner = width - 2;
    const zone = Math.floor(inner / 3);
    // 나머지 칸은 가운데 구역이 받는다
    const widths = [zone, inner - zone * 2, zone];
    const safeCol = col >= 0 && col < widths.length ? col : 1;
    const start = 1 + widths.slice(0, safeCol).reduce((sum, w) => sum + w, 0);
    const end = start + widths[safeCol] - 1;
    const free = start + Math.min(widths[safeCol] - 1, Math.floor(wobble * widths[safeCol]));
    const pulled = below.length === 0 ? free : Math.round((free + below.reduce((sum, x) => sum + x, 0) / below.length) / 2);
    return Math.min(end, Math.max(start, left === null ? 0 : left + NODE_GAP_TILES, pulled));
};

export const pickDecoration = (roll: number): FieldRoadTileKind => (
    roll < 0.58 ? 'tree' : roll < 0.78 ? 'bush' : roll < 0.88 ? 'rock' : 'flowers'
);

/** 곧은 길이 옆으로 한 칸 휘었다 돌아올 확률 */
const SWAY_CHANCE = 0.6;

/**
 * 한 연결의 오솔길 — 두 층 사이의 줄마다 조금씩 비껴 오른다(한 줄에서 몰아 꺾지 않는다). 곧장 위인 노드로 가는 길은 가끔 한 칸 휘었다 돌아온다.
 * 층의 줄(양 끝)에서는 옆으로 가지 않으므로 그 줄의 길은 노드의 칸뿐이다. 양 끝 포함.
 */
const traceRoute = (width: number, from: FieldRoadPoint, to: FieldRoadPoint, roll: () => number): number[] => {
    const between = to.y - from.y - 1;
    const shifts = new Array<number>(between).fill(0);
    const total = to.x - from.x;
    for (let i = 0; i < Math.abs(total); i += 1) {
        // 줄마다 고르게 나누고 남는 칸만 무작위 줄에 얹는다
        const row = i < Math.floor(Math.abs(total) / between) * between ? i % between : Math.floor(roll() * between);
        shifts[row] += Math.sign(total);
    }
    if (total === 0 && between >= 2 && roll() < SWAY_CHANCE) {
        const side = roll() < 0.5 ? -1 : 1;
        if (from.x + side >= 1 && from.x + side <= width - 2) {
            shifts[0] = side;
            shifts[between - 1] = -side;
        }
    }
    const route = [tileIndex(width, from.x, from.y)];
    let { x } = from;
    shifts.forEach((shift, i) => {
        const y = from.y + 1 + i;
        route.push(tileIndex(width, x, y));
        for (let step = 0; step < Math.abs(shift); step += 1) {
            x += Math.sign(shift);
            route.push(tileIndex(width, x, y));
        }
    });
    route.push(tileIndex(width, to.x, to.y));
    return route;
};

/** 조우할 수 있는 자리인가 — 빈 길도 조우 노드와 똑같이 풀숲이라 겉으로 가를 수 없다 */
const isWildNode = (kind: FieldNodeLayout['nodes'][number]['kind']): boolean => kind === 'encounter' || kind === 'path';

/** 풀숲 — 조우가 어디 있는지와 무관하게 잡음 얼룩으로 자란다. 조우할 수 있는 노드(빈 길도)의 둘레는 모두 풀숲이고, 상자 · 입구 · 마당 둘레는 맨길이다. */
const growGrass = (layout: FieldNodeLayout, points: readonly FieldRoadPoint[], width: number, path: ReadonlySet<number>): Set<number> => {
    const salt = layout.seed % 9973;
    const bare = layout.nodes.filter((node) => !isWildNode(node.kind)).map((node) => points[node.id]);
    const grass = new Set<number>();
    path.forEach((tile) => {
        const x = tile % width;
        const y = Math.floor(tile / width);
        if (bare.some((p) => Math.abs(p.x - x) + Math.abs(p.y - y) <= 1)) return;
        if (valueNoise(x / BALANCE.FIELD_ROAD_GRASS_PATCH, y / BALANCE.FIELD_ROAD_GRASS_PATCH, salt) < BALANCE.FIELD_ROAD_GRASS_SHARE) grass.add(tile);
    });
    layout.nodes.forEach((node) => {
        if (!isWildNode(node.kind)) return;
        const at = tileIndex(width, points[node.id].x, points[node.id].y);
        // 한 칸만 홀로 자란 풀숲은 자리를 가리킨다 — 이어진 길까지 함께 자란다
        [at, at - 1, at + 1, at - width, at + width].forEach((tile) => path.has(tile) && grass.add(tile));
    });
    return grass;
};

/**
 * 조우가 터지는 칸 — 노드로 가는 길마다, 그 노드로만 이어지는 풀숲 가운데 하나(또는 노드의 칸)다. 어디서 터질지는 지도 씨앗이 정하고 화면은
 * 말하지 않는다. 그 칸을 비켜 가면 노드의 칸에서 터지므로 조우 수는 노드 지도 그대로다. 제단이 서는 층은 돌기둥 앞에서 열려야 하므로 빼고, 횃불대가 선 노드도
 * 그 앞에 닿아야 불이 켜지므로 뺀다.
 */
const pickMeetTiles = (layout: FieldNodeLayout, edgeRoutes: Readonly<Record<string, readonly number[]>>, grass: ReadonlySet<number>, torches: readonly FieldRoadTorch[]): Record<number, number> => {
    const roll = createDomainRandom(layout.seed, layout.loc, 'road', 'meet');
    const { altarFloors } = planClimb(layout);
    const leadsTo = new Map<number, Set<number>>();
    const edges = layout.nodes.flatMap((node) => node.next.map((to) => ({ to, inner: (edgeRoutes[fieldRoadEdgeKey(node.id, to)] ?? []).slice(1, -1) })));
    edges.forEach(({ to, inner }) => inner.forEach((tile) => leadsTo.set(tile, (leadsTo.get(tile) ?? new Set<number>()).add(to))));
    const meet: Record<number, number> = {};
    edges.forEach(({ to, inner }) => {
        const pick = roll();
        const node = layout.nodes[to];
        if (!isWildNode(node.kind) || altarFloors.includes(node.row) || torches.some(({ nodeId }) => nodeId === to)) return;
        const spots = inner.filter((tile) => grass.has(tile) && leadsTo.get(tile)?.size === 1);
        const tile = spots[Math.floor(pick * (spots.length + 1))];
        if (tile !== undefined) meet[tile] = to;
    });
    return meet;
};

/** 굴의 횃불대 — 노드의 왼쪽이나 오른쪽 옆 칸(길이 아닌 쪽)이다. 굴이 아니면 없다. */
const placeTorches = (layout: FieldNodeLayout, points: readonly FieldRoadPoint[], width: number, path: ReadonlySet<number>): FieldRoadTorch[] => {
    if (getFieldBiome(layout.loc, DB.MAPS[layout.loc]) !== 'cave') return [];
    const roll = createDomainRandom(layout.seed, layout.loc, 'road', 'torch-side');
    return planCaveTorches(layout).flatMap((nodeId) => {
        const at = tileIndex(width, points[nodeId].x, points[nodeId].y);
        const tile = (roll() < 0.5 ? [at - 1, at + 1] : [at + 1, at - 1]).find((side) => !path.has(side));
        return tile === undefined ? [] : [{ nodeId, tile }];
    });
};

/** 노드 그래프 → 숲길 격자. 같은 노드 지도면 같은 길이다. */
export const generateFieldRoad = (layout: FieldNodeLayout): FieldRoadLayout => {
    const key = `${layout.loc}|${layout.seed}|${layout.nodes.map((n) => `${n.kind[0]}${n.col}${n.next.join('.')}`).join(',')}`;
    const cached = roadCache.get(key);
    if (cached) return cached;

    const width = getFieldRoadWidth(layout.band);
    const stride = BALANCE.FIELD_ROAD_ROW_STRIDE;
    const summitRow = layout.rows + 1;
    // 입구 아래 한 칸(들어오는 오솔길) · 꼭대기 마당 위 한 칸(마당의 공터)
    const rowY = (row: number) => 1 + row * stride;
    const height = rowY(summitRow) + 2;
    const shape = createDomainRandom(layout.seed, layout.loc, 'road', 'shape');
    const path = new Set<number>();

    const points: FieldRoadPoint[] = [];
    // 노드 번호는 층 순서이고 같은 층에서는 왼쪽부터다 — 아래 노드와 왼쪽 노드의 자리가 먼저 정해져 있다
    layout.nodes.forEach((node) => {
        const below = layout.nodes.filter((from) => from.next.includes(node.id)).map((from) => points[from.id].x);
        const beside = layout.nodes[node.id - 1];
        const left = beside && beside.row === node.row ? points[beside.id].x : null;
        points.push({ x: nodeColumnX(width, node.col, shape(), below, left), y: rowY(node.row) });
    });
    const edgeRoutes: Record<string, number[]> = {};
    layout.nodes.forEach((node) => {
        const from = points[node.id];
        path.add(tileIndex(width, from.x, from.y));
        node.next.forEach((nextId) => {
            const route = traceRoute(width, from, points[nextId], shape);
            route.forEach((index) => path.add(index));
            edgeRoutes[fieldRoadEdgeKey(node.id, nextId)] = route;
        });
    });
    const entrance = points[layout.entrance];
    const summit = points[layout.summit];
    path.add(tileIndex(width, entrance.x, entrance.y - 1));
    [-1, 0, 1].forEach((dx) => {
        const x = summit.x + dx;
        if (x >= 0 && x < width) path.add(tileIndex(width, x, summit.y + 1));
    });

    const grass = growGrass(layout, points, width, path);
    const decor = createDomainRandom(layout.seed, layout.loc, 'road', 'decor');
    const tiles: FieldRoadTile[] = Array.from({ length: width * height }, (_, index) => {
        const roll = decor();
        if (!path.has(index)) return { kind: pickDecoration(roll) };
        return grass.has(index) ? { kind: 'path', grass: true } : { kind: 'path' };
    });
    const torches = placeTorches(layout, points, width, path);
    const road: FieldRoadLayout = {
        width,
        height,
        tiles,
        nodeTiles: points.map((p) => tileIndex(width, p.x, p.y)),
        edgeRoutes,
        meetTiles: pickMeetTiles(layout, edgeRoutes, grass, torches),
        ...(torches.length > 0 ? { torches } : {}),
    };
    if (roadCache.size >= ROAD_CACHE_LIMIT) {
        const oldest = roadCache.keys().next().value;
        if (oldest !== undefined) roadCache.delete(oldest);
    }
    roadCache.set(key, road);
    return road;
};

/** 주인공이 보는 쪽(보는 사람 기준) — 정식 초상화 18장은 모두 왼쪽을 본다(생성 지시의 "facing right"는 캐릭터 기준이었다). */
export type FieldRoadFacing = 'left' | 'right' | 'up' | 'down';

/**
 * 한 칸 걸음의 방향(2026-12 걷는 모습) — 움직인 쪽을 본다(2026-12-25부터 위 · 아래 · 옆 걸음 그림이 따로 있다). 제자리면 보던 쪽 그대로다.
 * 표시만이다(판정 · 난수 · 세이브와 무관).
 */
export const getFieldRoadHeroFacing = (
    road: Pick<FieldRoadLayout, 'width'>,
    fromTile: number,
    toTile: number,
    previous: FieldRoadFacing,
): FieldRoadFacing => {
    const dx = (toTile % road.width) - (fromTile % road.width);
    if (dx < 0) return 'left';
    if (dx > 0) return 'right';
    if (fromTile === toTile) return previous;
    // 칸 번호는 아래(입구)에서 위로 커진다
    return toTile > fromTile ? 'up' : 'down';
};

/** 노드 하나에서 이어진 다음 노드까지 걷는 칸(양 끝 포함). 이어지지 않았으면 빈 목록이다. */
export const getFieldRoadRoute = (road: FieldRoadLayout, from: number, to: number): readonly number[] => (
    road.edgeRoutes[fieldRoadEdgeKey(from, to)] ?? []
);

/** 노드 단추의 반지름(px) — `.ae-road-node`가 44px이다. 갈 곳이 '보인다'는 단추 전체가 화면 안이라는 뜻이다(중심만 보면 반쯤 잘린 단추도 보인다고 센다). */
export const FIELD_ROAD_NODE_HALF_PX = 22;
/** 화면 가장자리와 갈 곳 · 말 사이에 남기는 숨 쉴 틈(px) — 위 칩 줄 · 아래 소식 줄이 놓이는 `.ae-field-map-top` · `.ae-field-map-news`의 8px 여백과 같다. */
export const FIELD_ROAD_FOCUS_EDGE_PX = 8;
/** 칸 위 · 아래를 덮는 줄(칩 줄 · 첫 걸음 안내)과 갈 곳 · 말 사이에 남기는 틈(px) */
export const FIELD_ROAD_OVERLAY_GAP_PX = 4;
const FOCUS_EPSILON = 1e-6;

/**
 * 화면 가로 가운데에 둘 자리(칸 단위, 칸 중심 기준) — **다음에 갈 수 있는 노드가 가장 많이 다 보이는 자리**다.
 * 말은 화면 안(가장자리 한 칸 안쪽)에 남고, 지도 끝을 넘어 굴리지 않는다(스크롤이 그 끝에서 멈추므로 끝 밖의 초점은 보이는 것을 잘못 센다).
 * 다 보이는 수가 같은 자리 중에서는 말과 갈 곳 전체의 가운데에 가장 가까운 자리다 — 갈 곳이 없으면(걷는 중 · 마당) 말이 가운데다.
 * 2026-12 이전에는 말과 갈 곳의 가운데를 말의 손 닿는 범위로 자르기만 해서, 넓은 지도에서 양쪽으로 벌어진 갈 곳이 둘 다 반쯤 잘렸다.
 *
 * @param nodeMarginTiles 갈 곳 단추의 중심이 화면 가장자리에서 떨어져야 하는 거리(칸 단위) — 단추 반지름 + 숨 쉴 틈을 화면의 칸 하나 px로 나눈 값
 */
export const getFieldRoadFocusX = (
    road: Pick<FieldRoadLayout, 'width' | 'nodeTiles'>, heroTile: number, nextNodeIds: readonly number[], viewTiles: number,
    nodeMarginTiles = (FIELD_ROAD_NODE_HALF_PX + FIELD_ROAD_FOCUS_EDGE_PX) / FIELD_ROAD_TILE_PX,
): number => {
    const half = viewTiles / 2;
    const mapLo = Math.min(half, road.width / 2);
    const mapHi = Math.max(road.width - half, road.width / 2);
    const clampMap = (x: number): number => Math.min(mapHi, Math.max(mapLo, x));
    const heroX = (heroTile % road.width) + 0.5;
    const xs = nextNodeIds.map((id) => road.nodeTiles[id]).filter((tile) => tile !== undefined).map((tile) => (tile % road.width) + 0.5);
    if (xs.length === 0) return clampMap(heroX);
    const reach = Math.max(0, half - 1);
    const lo = Math.max(heroX - reach, mapLo);
    const hi = Math.min(heroX + reach, mapHi);
    // 말이 지도 끝 칸에 서 있으면 손 닿는 범위가 지도 끝 밖뿐이다 — 끝까지 굴린 자리에서도 말은 화면 안이다
    if (lo > hi) return clampMap(heroX);
    const center = (Math.min(heroX, ...xs) + Math.max(heroX, ...xs)) / 2;
    const room = half - nodeMarginTiles;
    const seen = (focus: number): number => xs.filter((x) => Math.abs(x - focus) <= room + FOCUS_EPSILON).length;
    // 보이는 수는 갈 곳마다 [x − room, x + room] 구간이 바뀌는 끝에서만 바뀐다 — 그 끝들과 가운데(범위 안으로 자른)를 후보로 센다
    const candidates = [lo, hi, Math.min(hi, Math.max(lo, center)), ...xs.flatMap((x) => [x - room, x + room])]
        .filter((focus) => focus >= lo - FOCUS_EPSILON && focus <= hi + FOCUS_EPSILON);
    let best = candidates[0];
    let bestSeen = seen(best);
    candidates.forEach((focus) => {
        const count = seen(focus);
        if (count > bestSeen || (count === bestSeen && Math.abs(focus - center) < Math.abs(best - center))) {
            best = focus;
            bestSeen = count;
        }
    });
    return Math.min(hi, Math.max(lo, best));
};

/**
 * 걷는 동안 화면 가로 가운데에 둘 자리(칸 단위) — 노드에 서서 고른 자리(`focusX`, `getFieldRoadFocusX`)에 머물다가, 말이 화면 가장자리로
 * 다가가면 말과 함께 간다. 말의 자리에만 달린 이어진 함수라 말이 가만히 있는 축으로는 화면도 가만히 있다 — 칸마다 초점을 다시 고르던 동안
 * 위로 걷는데 땅이 옆으로 두 칸 밀렸다.
 *
 * @param anchorX `focusX`를 고를 때 말이 선 자리 — 그때 이미 가장자리에 가까웠으면 그만큼은 봐준다(첫 걸음에 화면이 튀지 않게)
 */
export const getFieldRoadCameraX = (
    road: Pick<FieldRoadLayout, 'width'>, focusX: number, anchorX: number, heroX: number, viewTiles: number,
): number => {
    const half = viewTiles / 2;
    const reach = Math.max(0, half - BALANCE.FIELD_ROAD_FOLLOW_EDGE_TILES, Math.abs(anchorX - focusX));
    const followed = Math.min(heroX + reach, Math.max(heroX - reach, focusX));
    return Math.min(Math.max(road.width - half, road.width / 2), Math.max(Math.min(half, road.width / 2), followed));
};

export interface FieldRoadFocusYInput {
    /** 굴리는 칸의 높이(px) */
    viewHeight: number;
    /** 말이 선 칸 중심의 높이 — 지도 맨 위에서(px) */
    heroY: number;
    /** 말 위로 함께 보여야 할 높이(px) — 가장 높은 갈 곳의 중심까지. 0이면 말만 담는다(마당) */
    riseY: number;
    /** 칸이 넉넉할 때 말을 둘 화면 높이 비율(위에서) */
    ratio: number;
    /** 칸 위를 덮는 띠의 높이(px, 틈 포함) — 칩 줄. 갈 곳 단추는 그 아래에 선다. 없으면 숨 쉴 틈 */
    topInset?: number;
    /** 칸 아래를 덮는 띠의 높이(px, 틈 포함) — 첫 걸음 안내 줄. 말은 그 위에 선다. 없으면 숨 쉴 틈 */
    bottomInset?: number;
}

/**
 * 세로로 굴릴 자리(scrollTop, px) — 말(지금 노드 중심)을 칸의 어느 높이에 둘지를 아래 순서로 정한다. 앞 조건을 지킬 수 없으면 그 조건에 가장 가까운 자리에
 * 서고, 뒤 조건은 그 자리가 허락할 때만 지킨다.
 *   1. 위의 갈 곳 단추가 칸 안이다(누를 수 있는 것이 먼저)  2. 지금 노드 고리가 칸 안이다
 *   3. 갈 곳 단추가 위 칩 줄 아래다  4. 지금 노드 고리가 아래 안내 줄 위다  5. 칸의 `ratio` 높이에 가깝다(위로 오를 곳이 더 보이게 아래쪽)
 * 칩 · 안내 줄은 누르기를 통과시키는 덮개라(pointer-events: none) 칸 끝보다 뒤다 — 그 둘을 비우려고 말을 칸 밖으로 밀지 않는다.
 * 2026-12: 비율만 쓰던 동안 375×667(칸 약 227px)에서 다음 층(3칸 = 144px 위)이 언제나 위로 잘렸고, 첫 걸음 안내가 말을 가렸다.
 */
export const getFieldRoadFocusY = ({
    viewHeight, heroY, riseY, ratio, topInset = FIELD_ROAD_FOCUS_EDGE_PX, bottomInset = FIELD_ROAD_FOCUS_EDGE_PX,
}: FieldRoadFocusYInput): number => {
    const half = FIELD_ROAD_NODE_HALF_PX;
    // 말이 설 화면 높이(칸 위에서)의 아래 · 위 한계 — 갈 곳은 말보다 riseY 위다. 마당(riseY 0)은 위의 갈 곳이 없다
    const above = (inset: number): number => (riseY > 0 ? riseY + half + inset : -Infinity);
    const below = (inset: number): number => viewHeight - inset - half;
    const bounds: Array<{ kind: 'min' | 'max'; at: number }> = [
        { kind: 'min', at: above(FIELD_ROAD_FOCUS_EDGE_PX) },
        { kind: 'max', at: below(FIELD_ROAD_FOCUS_EDGE_PX) },
        { kind: 'min', at: above(Math.max(FIELD_ROAD_FOCUS_EDGE_PX, topInset)) },
        { kind: 'max', at: below(Math.max(FIELD_ROAD_FOCUS_EDGE_PX, bottomInset)) },
    ];
    let lo = -Infinity;
    let hi = Infinity;
    bounds.forEach(({ kind, at }) => {
        if (kind === 'min') lo = at <= hi ? Math.max(lo, at) : hi;
        else hi = at >= lo ? Math.min(hi, at) : lo;
    });
    const screenY = Math.min(hi, Math.max(lo, viewHeight * ratio));
    return Math.max(0, heroY - screenY);
};
