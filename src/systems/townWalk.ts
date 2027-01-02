import { BALANCE } from '../data/constants';
import { HIDDEN_TOWN, TOWN_MAPS, type TownMap, type TownSpot, type TownSpotId } from '../data/townMaps';
import type { FieldRoadLayout } from '../types/fieldRoad';
import type { Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules';
import { getFieldTileNode, getFieldTilePath } from './fieldTileWalk';

/**
 * 걷는 마을의 판정(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.2) — 손으로 짠 격자(`data/townMaps.ts`)를 길 지도와 같은 걷는 땅으로 옮기고,
 * 선 칸이 어느 시설의 문 앞인지 · 시설까지의 길 · 걸리는 시간을 셈한다. 경로 찾기 · 누르기 · 조이스틱은 길 지도의 것(`systems/fieldTileWalk.ts`)이다.
 * 마을 안의 위치는 화면 상태다 — 세이브 봉투 · 리듀서 · 게임 난수와 무관하다.
 */

/** 걷는 칸 — 흙길 · 돌바닥 */
export const TOWN_WALK_MARKS: readonly string[] = ['#', '='];

export interface TownRect {
    readonly col: number;
    readonly row: number;
    readonly w: number;
    readonly h: number;
}

export interface TownPlace {
    readonly spot: TownSpot;
    /** 막힌 자리(건물 발자국) — 위가 0행인 칸 */
    readonly footprint: TownRect;
    /** 문 앞 칸 번호 */
    readonly door: number;
}

/** 걷는 마을 하나 — 길 지도와 같은 칸 번호(아래가 y = 0)를 쓴다 */
export interface TownWorld {
    readonly map: TownMap;
    readonly road: FieldRoadLayout;
    readonly entrance: number;
    readonly exit: number;
    readonly places: readonly TownPlace[];
}

export const getTownMark = (map: TownMap, col: number, row: number): string => map.rows[row]?.[col] ?? '';

/** 위가 0행인 칸 → 걷기 · 화면이 쓰는 칸 번호 */
export const toTownTile = (map: TownMap, col: number, row: number): number => (map.rows.length - 1 - row) * map.rows[0].length + col;

const findFootprint = (map: TownMap, mark: string): TownRect => {
    const cells = map.rows.flatMap((line, row) => [...line].flatMap((ch, col) => (ch === mark ? [{ col, row }] : [])));
    // 격자에 없는 시설을 적었다 — 지도 데이터의 잘못이다
    if (cells.length === 0) throw new RangeError(`${map.loc} [${mark}]`);
    const cols = cells.map((cell) => cell.col);
    const rows = cells.map((cell) => cell.row);
    const [col, row] = [Math.min(...cols), Math.min(...rows)];
    return { col, row, w: Math.max(...cols) - col + 1, h: Math.max(...rows) - row + 1 };
};

/** 손으로 짠 격자 하나를 걷는 땅으로 옮긴다 — 심연의 방(`systems/abyssRoom.ts`)도 쓴다 */
export const buildTownWorld = (map: TownMap): TownWorld => {
    const width = map.rows[0].length;
    const height = map.rows.length;
    const places = map.spots.map((spot): TownPlace => {
        const footprint = findFootprint(map, spot.mark);
        return { spot, footprint, door: toTownTile(map, footprint.col + Math.floor(footprint.w / 2), footprint.row + footprint.h) };
    });
    const walkTiles = map.rows.flatMap((line, row) => [...line].flatMap((ch, col) => (TOWN_WALK_MARKS.includes(ch) ? [toTownTile(map, col, row)] : [])));
    const walkable = new Set(walkTiles);
    const exit = toTownTile(map, ...map.exit);
    const road: FieldRoadLayout = {
        width,
        height,
        tiles: Array.from({ length: width * height }, (_, tile) => ({ kind: walkable.has(tile) ? 'path' : 'tree' })),
        nodeTiles: [...places.map(({ door }) => door), exit],
        edgeRoutes: {},
        walkTiles,
    };
    return { map, road, entrance: toTownTile(map, ...map.entrance), exit, places };
};

const worlds = new Map<string, TownWorld>();

/** 그 안전지대의 걷는 마을 — 아직 없으면 null(지금 화면 그대로다) */
export const getTownWorld = (loc: string | null | undefined): TownWorld | null => {
    if (!loc || !Object.hasOwn(TOWN_MAPS, loc)) return null;
    const world = worlds.get(loc) ?? buildTownWorld(TOWN_MAPS[loc]);
    worlds.set(loc, world);
    return world;
};

let hiddenTown: TownWorld | null = null;

/** 지금 이 플레이어가 걸을 마을 — 길 잃은 여행이면 어느 안전지대에서나 같은 마을이다(그림이 어디인지 말하지 않는다) */
export const getVisibleTownWorld = (player: Pick<Player, 'loc' | 'challengeModifiers'>): TownWorld | null => {
    const world = getTownWorld(player.loc);
    if (!world || !isBlindMap(player)) return world;
    hiddenTown ??= buildTownWorld(HIDDEN_TOWN);
    return hiddenTown;
};

/** 그 칸이 어느 자리의 문 앞인가 — 남쪽 길 끝이면 'leave', 아무 데도 아니면 null */
export const getTownSpotAt = (world: TownWorld, tile: number): TownSpotId | null => {
    const node = getFieldTileNode(world.road, tile);
    if (node === null) return null;
    return world.places[node]?.spot.id ?? 'leave';
};

/** 그 자리의 문 앞 칸 — 마을에 없는 자리면 null */
export const getTownSpotTile = (world: TownWorld, id: TownSpotId): number | null => (
    id === 'leave' ? world.exit : world.places.find(({ spot }) => spot.id === id)?.door ?? null
);

/** 선 칸에서 그 자리의 문 앞까지 걸을 칸들(선 칸 제외) — 이미 그 앞이면 빈 목록 */
export const getTownPath = (world: TownWorld, from: number, id: TownSpotId): readonly number[] => {
    const goal = getTownSpotTile(world, id);
    return goal === null ? [] : getFieldTilePath(world.road, from, goal);
};

export interface TownWalkDistance {
    readonly id: TownSpotId;
    readonly tiles: number;
    readonly ms: number;
}

/** 입구에서 자리마다 걷는 칸 수와 시간 — 한 칸은 길 지도의 한 칸(`FIELD_ROAD_STEP_MS`)이다 */
export const getTownWalkDistances = (world: TownWorld): readonly TownWalkDistance[] => (
    [...world.places.map(({ spot }) => spot.id), 'leave' as const].map((id) => {
        const tiles = getTownPath(world, world.entrance, id).length;
        return { id, tiles, ms: tiles * BALANCE.FIELD_ROAD_STEP_MS };
    })
);

/** 그 자리(칸 단위, 지도 왼쪽 위에서)에 선 건물 — 건물을 누르면 문 앞까지 걷는다. 발자국에 지붕 · 이름표가 솟은 만큼(`rise`)을 더한 자리다 */
export const findTownPlaceAt = (world: TownWorld, point: { readonly x: number; readonly y: number }): TownPlace | null => (
    world.places.find(({ spot: { rise }, footprint: { col, row, w, h } }) => (
        point.x >= col && point.x < col + w && point.y >= row - rise && point.y < row + h
    )) ?? null
);
