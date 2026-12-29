import type { FieldRoadLayout } from '../types/fieldRoad.js';
import { getFieldTileDirection, getNeighborFieldTile, getWalkableFieldTiles } from './fieldTileWalk.js';

/**
 * 땅의 규칙을 걷는 법(LAND_RULES_SPEC §3) — 빙판의 미끄러짐과 짝 돌기둥의 건너기. 칸의 순수 함수이고, 선 칸은 화면 상태일 뿐이라 게임 상태 · 세이브와
 * 무관하다. 빙판 밖으로 걸어 나올 때(노드 단추 · 빙판 밖을 누름)는 미끄러지지 않는다 — 어느 칸에서도 갇히지 않는다.
 */

const findSpur = (road: FieldRoadLayout, rule: 'ice' | 'rift') => (road.land?.rule === rule ? road.spurs?.find(({ kind }) => kind === rule) : undefined);

/** 미끄러운 칸인가 — 길동무가 녹인 빙판은 아니다 */
export const isSlickTile = (road: FieldRoadLayout, tile: number): boolean => Boolean(road.land?.slick.includes(tile));

/** 빙판의 칸인가 — 미끄러운 칸과 그 끝 칸. 여기를 누르면 답을 찾아 주지 않고 한 번만 미끄러진다 */
export const isIceTile = (road: FieldRoadLayout, tile: number): boolean => (
    isSlickTile(road, tile) || (Boolean(road.land?.slick.length) && findSpur(road, 'ice')?.cacheTile === tile)
);

/** 미끄러지는 중이면 다음 칸 — 온 쪽 그대로 이어 간다. 미끄러운 칸이 아니거나 막혔으면 null이다 */
export const getSlideTile = (road: FieldRoadLayout, from: number, tile: number): number | null => {
    const direction = isSlickTile(road, tile) ? getFieldTileDirection(road, from, tile) : null;
    const next = direction ? getNeighborFieldTile(road, tile, direction) : null;
    return next !== null && getWalkableFieldTiles(road).has(next) ? next : null;
};

/** 짝 돌기둥에 걸어 들어섰으면 건너갈 외딴 칸 */
export const getRiftCrossing = (road: FieldRoadLayout, from: number, tile: number): number | null => (
    from !== tile && road.land?.device?.tile === tile ? findSpur(road, 'rift')?.cacheTile ?? null : null
);

/** 외딴 칸에서 떠나려 하면 돌아갈 돌기둥 — 길동무가 틈을 이어 걸어 나갈 수 있으면 null이다 */
export const getRiftReturn = (road: FieldRoadLayout, tile: number): number | null => {
    const spur = findSpur(road, 'rift');
    if (!spur || spur.cacheTile !== tile || getWalkableFieldTiles(road).has(spur.gateTile)) return null;
    return road.land?.device?.tile ?? null;
};
