import { DB } from '../data/db';
import { WORLD_MAP_COLS, WORLD_MAP_PLACES, WORLD_MAP_ROWS } from '../data/worldMapLayout';

/**
 * 세계 지도의 그림(2026-12, ONE_WORLD_PLAN §4.6) — 지역 52곳의 자리와 길을 화면 좌표로 옮긴다. 어디로 갈 수 있는지는 지도 탭의 판정 그대로다.
 */
export const WORLD_MAP_ROW_PX = 92;
const EDGE_ROWS = 0.75;
// 홀수 줄은 반 칸쯤 비켜 선다 — 길이 위아래로 겹치지 않는다
const STAGGER = 0.28;

export interface WorldMapPoint {
    /** 지도 폭의 % */
    readonly x: number;
    /** 위에서부터 px */
    readonly y: number;
}

export const WORLD_MAP_HEIGHT_PX = Math.round((WORLD_MAP_ROWS - 1 + EDGE_ROWS * 2) * WORLD_MAP_ROW_PX);

export const getWorldMapPoint = (name: string): WorldMapPoint | null => {
    const place = Object.hasOwn(WORLD_MAP_PLACES, name) ? WORLD_MAP_PLACES[name] : null;
    if (!place) return null;
    const [col, row] = place;
    return {
        x: ((col + 0.5 + (row % 2 ? STAGGER : 0)) / (WORLD_MAP_COLS + STAGGER)) * 100,
        y: Math.round((WORLD_MAP_ROWS - row + EDGE_ROWS) * WORLD_MAP_ROW_PX),
    };
};

export interface WorldMapRoad {
    readonly from: string;
    readonly to: string;
}

/** 지역 사이의 길 — 어느 한쪽에서만 갈 수 있는 길도 한 번 그린다 */
export const WORLD_MAP_ROADS: readonly WorldMapRoad[] = (() => {
    const seen = new Set<string>();
    return Object.entries(DB.MAPS).flatMap(([from, map]) => (map.exits ?? []).flatMap((to) => {
        const key = [from, to].sort().join('|');
        if (seen.has(key) || !DB.MAPS[to]) return [];
        seen.add(key);
        return [{ from, to }];
    }));
})();
