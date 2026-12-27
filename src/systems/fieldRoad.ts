import { BALANCE } from '../data/constants';
import { FIELD_ROAD_TILE_PX } from '../utils/fieldRoadPaint';
import { isFieldRoadEnabled } from '../utils/playerSettings';
import { createDomainRandom } from '../utils/seededRandom';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout, FieldRoadPoint, FieldRoadTile, FieldRoadTileKind } from '../types/fieldRoad';
import type { Player } from '../types/player';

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

/**
 * 노드의 가로 자리 — 가장자리 한 칸씩(숲의 벽)을 뺀 폭을 세 구역(왼 · 가운데 · 오른쪽 열)으로 나누고 구역 안에서 흔든다.
 * 열 순서는 지키므로 같은 층의 노드는 겹치지 않고, 층마다 자리가 달라 길이 옆으로 굽이친다.
 */
const nodeColumnX = (width: number, col: number, wobble: number): number => {
    const inner = width - 2;
    const zone = Math.floor(inner / 3);
    // 나머지 칸은 가운데 구역이 받는다
    const widths = [zone, inner - zone * 2, zone];
    const safeCol = col >= 0 && col < widths.length ? col : 1;
    const start = 1 + widths.slice(0, safeCol).reduce((sum, w) => sum + w, 0);
    return start + Math.min(widths[safeCol] - 1, Math.floor(wobble * widths[safeCol]));
};

export const pickDecoration = (roll: number): FieldRoadTileKind => (
    roll < 0.58 ? 'tree' : roll < 0.78 ? 'bush' : roll < 0.88 ? 'rock' : 'flowers'
);

/** 한 연결의 오솔길 — 노드에서 곧게 올라가 두 층 사이 높이(`bend`)에서 꺾고 다음 노드로 올라간다. 양 끝 포함. */
const traceRoute = (width: number, from: FieldRoadPoint, to: FieldRoadPoint, bend: number): number[] => {
    const route: number[] = [];
    const push = (x: number, y: number) => {
        const index = tileIndex(width, x, y);
        if (route[route.length - 1] !== index) route.push(index);
    };
    for (let y = from.y; y <= bend; y += 1) push(from.x, y);
    const dir = to.x >= from.x ? 1 : -1;
    for (let x = from.x; x !== to.x + dir; x += dir) push(x, bend);
    for (let y = bend; y <= to.y; y += 1) push(to.x, y);
    return route;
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

    const points: FieldRoadPoint[] = layout.nodes.map((node) => ({ x: nodeColumnX(width, node.col, shape()), y: rowY(node.row) }));
    const edgeRoutes: Record<string, number[]> = {};
    layout.nodes.forEach((node) => {
        const from = points[node.id];
        path.add(tileIndex(width, from.x, from.y));
        node.next.forEach((nextId) => {
            // 꺾이는 높이는 두 층 사이 안쪽이다 — 층 칸(y = from.y · to.y)에는 노드 칸만 길이다.
            const bend = from.y + 1 + Math.floor(shape() * (stride - 1));
            const route = traceRoute(width, from, points[nextId], bend);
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

    const grassRadius = BALANCE.FIELD_ROAD_GRASS_RADIUS;
    const encounterPoints = layout.nodes.filter((node) => node.kind === 'encounter').map((node) => points[node.id]);
    const decor = createDomainRandom(layout.seed, layout.loc, 'road', 'decor');
    const tiles: FieldRoadTile[] = Array.from({ length: width * height }, (_, index) => {
        const roll = decor();
        if (!path.has(index)) return { kind: pickDecoration(roll) };
        const x = index % width;
        const y = Math.floor(index / width);
        const grass = encounterPoints.some((p) => Math.abs(p.x - x) + Math.abs(p.y - y) <= grassRadius);
        return grass ? { kind: 'path', grass: true } : { kind: 'path' };
    });
    const road: FieldRoadLayout = {
        width,
        height,
        tiles,
        nodeTiles: points.map((p) => tileIndex(width, p.x, p.y)),
        edgeRoutes,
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
