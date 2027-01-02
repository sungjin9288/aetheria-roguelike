import type { FieldRoadLayout } from '../types/fieldRoad.js';
import { getRoadTilePoint, type RoadPoint } from './fieldRoadMotion.js';
import { getWalkableNeighbors } from './fieldTileWalk.js';

/**
 * 길동무가 따라 걷는 자리(2026-12-29, COMPANION_LOOP_SPEC §3) — 주인공이 지나온 자취 위에서 한 칸 남짓 뒤다. 표시만이다: 걷는 칸 · 판정 · 세이브를
 * 모르고, 주인공을 그리는 그림마다 같은 자리에서 나온다(`useFieldRoadMotion`의 `onPaint`).
 */

/** 주인공과의 거리(칸) */
export const COMPANION_GAP_TILES = 0.95;
// 이보다 멀리 뛰었으면 다른 자리에 선 것이다
const JUMP_TILES = 1.6;

export interface CompanionTrail {
    /** 지나온 자리 — 마지막이 지금 주인공이다 */
    readonly points: readonly RoadPoint[];
    readonly at: RoadPoint;
    /** 걸은 거리(칸) — 들썩임이 읽는다 */
    readonly walked: number;
    readonly facing: 'left' | 'right';
}

const distance = (a: RoadPoint, b: RoadPoint): number => Math.hypot(a.x - b.x, a.y - b.y);

/** 처음 서는 자리 — 주인공 아래 · 옆의 걷는 칸(없으면 바로 아래) */
export const startCompanionTrail = (road: FieldRoadLayout, tile: number): CompanionTrail => {
    const hero = getRoadTilePoint(road, tile);
    const near = getWalkableNeighbors(road, tile);
    const beside = near.length > 0 ? getRoadTilePoint(road, Math.min(...near)) : { x: hero.x, y: hero.y + 1 };
    const share = COMPANION_GAP_TILES;
    const at = { x: hero.x + (beside.x - hero.x) * share, y: hero.y + (beside.y - hero.y) * share };
    return { points: [at, hero], at, walked: 0, facing: at.x > hero.x ? 'left' : 'right' };
};

/** 자취를 거슬러 `gap`만큼 뒤의 자리와, 거기까지 남길 자취 */
const lookBack = (points: readonly RoadPoint[], gap: number): { at: RoadPoint; from: number } => {
    let left = gap;
    for (let i = points.length - 1; i > 0; i -= 1) {
        const length = distance(points[i], points[i - 1]);
        if (length >= left && length > 0) {
            const share = left / length;
            return { at: { x: points[i].x + (points[i - 1].x - points[i].x) * share, y: points[i].y + (points[i - 1].y - points[i].y) * share }, from: i - 1 };
        }
        left -= length;
    }
    return { at: points[0], from: 0 };
};

/** 주인공이 여기로 왔다 — 멀리 뛰었으면 그 옆에 다시 선다 */
export const followCompanionTrail = (trail: CompanionTrail, hero: RoadPoint): CompanionTrail => {
    const last = trail.points[trail.points.length - 1];
    const step = distance(last, hero);
    if (step === 0) return trail;
    if (step > JUMP_TILES) {
        const at = { x: hero.x, y: hero.y + COMPANION_GAP_TILES };
        return { points: [at, hero], at, walked: trail.walked, facing: trail.facing };
    }
    const points = [...trail.points, hero];
    const { at, from } = lookBack(points, COMPANION_GAP_TILES);
    const dx = at.x - trail.at.x;
    return {
        points: points.slice(from), at, walked: trail.walked + distance(at, trail.at),
        facing: Math.abs(dx) < 0.01 ? trail.facing : dx < 0 ? 'left' : 'right',
    };
};
