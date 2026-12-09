import { BALANCE } from '../data/constants';
import { isFieldRoadPrototypeEnabled } from '../utils/playerSettings';
import { createDomainRandom } from '../utils/seededRandom';
import { isTrialPlayer } from '../utils/trialPlayer';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout, FieldRoadPoint, FieldRoadTile, FieldRoadTileKind } from '../types/fieldRoad';
import type { GameMap } from '../types/map';
import type { Player } from '../types/player';

/**
 * 2026-12 길 필드 시제품(docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md, 소유자 결정 "C안 숲 시제품"). 노드 지도의 그래프(입구 → 층 →
 * 꼭대기 마당)를 숲길 격자로 옮긴다 — 노드는 길 위의 자리이고 연결은 꺾인 오솔길이다(Dead Cells식 개념 그래프 + 길).
 *
 * **표시만 한다.** 걷는 규칙 · 판정은 노드 지도 그대로다(이어진 바로 위 층 노드로만 오른다 — `AT.FIELD_STEP`, 조우 노드 = `explore()` 한 번).
 * 그래서 리듀서 · 세이브 · 난수 소비가 바뀌지 않는다. 다른 것은 한 걸음 사이에 말이 오솔길을 따라 걷는 연출뿐이다(`getFieldRoadWalkMs`).
 * 순수 함수이고 게임 난수를 쓰지 않는다(지도 씨앗의 도메인 난수만).
 */

const ROAD_CACHE_LIMIT = 4;
const roadCache = new Map<string, FieldRoadLayout>();

const tileIndex = (width: number, x: number, y: number): number => y * width + x;

export const fieldRoadEdgeKey = (from: number, to: number): string => `${from}-${to}`;

/**
 * 이 플레이어 · 지역에 길 지도를 그린다 — 설정에서 켰고 노드 지도를 오르는 사냥 지역이며 오늘의 시련이 아니다.
 * 2026-12 확장: 고요한 숲 한 곳이던 시제품을 노드 지도 지역 전부로 넓혔다 — 그림은 같고 색만 지역의 바이옴 팔레트다(`data/fieldRoadPalette.ts`).
 */
export const isFieldRoadActive = (player: Pick<Player, 'settings' | 'trialRun'> | null | undefined, loc: string | null | undefined): boolean => (
    isFieldRoadPrototypeEnabled(player)
    && !isTrialPlayer(player)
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

const pickDecoration = (roll: number): FieldRoadTileKind => (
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

/** 노드 하나에서 이어진 다음 노드까지 걷는 칸(양 끝 포함). 이어지지 않았으면 빈 목록이다. */
export const getFieldRoadRoute = (road: FieldRoadLayout, from: number, to: number): readonly number[] => (
    road.edgeRoutes[fieldRoadEdgeKey(from, to)] ?? []
);

/**
 * 화면 가로 가운데에 둘 자리(칸 단위, 칸 중심 기준) — 말과 다음에 갈 수 있는 노드를 함께 담는 가운데다.
 * 다 담기지 않을 만큼 벌어져 있으면 말이 화면 안(가장자리 한 칸 안쪽)에 남는 데까지만 옮긴다. 갈 곳이 없으면(걷는 중 · 마당) 말이 가운데다.
 */
export const getFieldRoadFocusX = (
    road: Pick<FieldRoadLayout, 'width' | 'nodeTiles'>, heroTile: number, nextNodeIds: readonly number[], viewTiles: number,
): number => {
    const heroX = (heroTile % road.width) + 0.5;
    const xs = nextNodeIds.map((id) => road.nodeTiles[id]).filter((tile) => tile !== undefined).map((tile) => (tile % road.width) + 0.5);
    if (xs.length === 0) return heroX;
    const center = (Math.min(heroX, ...xs) + Math.max(heroX, ...xs)) / 2;
    const reach = Math.max(0, viewTiles / 2 - 1);
    return Math.max(heroX - reach, Math.min(heroX + reach, center));
};

/** 한 걸음(노드 → 다음 노드)을 걷는 연출 시간 — 칸 수 × 한 칸 시간 × 전투 속도 배율. 연결이 없으면 노드 지도의 걸음 간격이다. */
export const getFieldRoadWalkMs = (road: FieldRoadLayout, from: number, to: number, timeScale = 1): number => {
    const route = getFieldRoadRoute(road, from, to);
    const tiles = Math.max(0, route.length - 1);
    return (tiles > 0 ? tiles * BALANCE.FIELD_ROAD_STEP_MS : BALANCE.FIELD_WALK_REPEAT_MS) * timeScale;
};

/**
 * 조우 노드에 서 있는 그림자 — 이 지역 일반 몬스터 중 하나(표시만). 조우 결과는 노드가 정하지 않으므로(전투 · 사건 · 모닥불은 `explore()`가 정한다)
 * 화면은 실루엣으로만 그린다. 지역에 일반 몬스터가 없으면 null.
 */
export const getFieldRoadShadowMonster = (
    layout: Pick<FieldNodeLayout, 'loc' | 'seed'>,
    mapData: Pick<GameMap, 'monsters' | 'bossMonsters'> | null | undefined,
    nodeId: number,
): string | null => {
    const bosses = new Set(mapData?.bossMonsters ?? []);
    const pool = (mapData?.monsters ?? []).filter((name) => !bosses.has(name));
    if (pool.length === 0) return null;
    const roll = createDomainRandom(layout.seed, layout.loc, 'road', 'shadow', nodeId)();
    return pool[Math.floor(roll * pool.length)] ?? null;
};
