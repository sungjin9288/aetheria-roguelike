import type { FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { FieldRoadLayout } from '../types/fieldRoad.js';
import { planClimb } from './fieldClimb.js';

/**
 * 노드 옆의 빈자리(샛길 · 땅의 규칙이 서는 칸) — 다른 길과 닿지 않는 칸만 고른다. 그래서 무엇을 놓아도 본길이 그대로이고 노드를 건너뛰는 길이
 * 생기지 않는다. 칸 번호의 순수 함수다(난수를 쓰지 않는다).
 */

export type SideDirection = -1 | 1;

export interface SideSpot {
    readonly nodeId: number;
    readonly side: SideDirection;
    /** 노드에서 가까운 칸부터 */
    readonly tiles: readonly number[];
}

/** 그 칸과 위 · 아래 · 좌우 */
const withNeighbors = (width: number, tile: number): readonly number[] => [tile, tile + width, tile - width, tile - 1, tile + 1];

/** 노드의 한쪽 옆 `length`칸 — 지도 가장자리이거나 노드 말고 다른 길과 닿으면 null */
const findSideTiles = (road: FieldRoadLayout, nodeTile: number, side: SideDirection, length: number): readonly number[] | null => {
    const { width, tiles } = road;
    const end = (nodeTile % width) + side * length;
    if (end < 1 || end > width - 2) return null;
    const found = Array.from({ length }, (_, index) => nodeTile + side * (index + 1));
    const touches = found.flatMap((tile) => withNeighbors(width, tile)).some((tile) => tile !== nodeTile && tiles[tile]?.kind === 'path');
    return touches ? null : found;
};

/** 옆자리를 둘 수 있는 노드 — 조우 · 빈 길이고 제단 층 · 횃불 곁이 아니다 */
export const getSideNodes = (road: FieldRoadLayout, layout: FieldNodeLayout): readonly number[] => {
    const { altarFloors } = planClimb(layout);
    const torchNodes = (road.torches ?? []).map(({ nodeId }) => nodeId);
    return layout.nodes
        .filter(({ id, kind, row }) => (kind === 'encounter' || kind === 'path') && !altarFloors.includes(row) && !torchNodes.includes(id))
        .map(({ id }) => id);
};

/** 이 지도에서 옆으로 `length`칸이 비어 있는 자리 전부(노드 번호 · 왼쪽 먼저) */
export const findSideSpots = (road: FieldRoadLayout, layout: FieldNodeLayout, length: number): readonly SideSpot[] => (
    getSideNodes(road, layout).flatMap((nodeId) => ([-1, 1] as const).flatMap((side) => {
        const tiles = findSideTiles(road, road.nodeTiles[nodeId], side, length);
        return tiles ? [{ nodeId, side, tiles }] : [];
    }))
);

/** 이미 놓은 칸과 닿지 않는 자리인가 — 닿으면 두 샛길이 이어져 노드를 건너뛰는 길이 된다 */
export const isSpotClear = (width: number, tiles: readonly number[], taken: ReadonlySet<number>): boolean => (
    !tiles.flatMap((tile) => withNeighbors(width, tile)).some((tile) => taken.has(tile))
);
