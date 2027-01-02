import { BALANCE } from '../data/constants';
import type { FieldRoadLayout } from '../types/fieldRoad';
import { getWalkableNeighbors, type FieldWalkDirection } from './fieldTileWalk';

/**
 * 조이스틱 걷기(2026-12-26, FREE_WALK_PLAN §3) — 민 쪽(각도)에서 다음 한 칸을 고른다. 밀기 · 방향키 · WASD가 같이 쓴다. 순수 함수이고 게임 난수가 없다.
 *
 * 1. 민 쪽으로 난 길이 열려 있으면 그쪽이다(손이 먼저다). 비스듬히 밀어 두 쪽이 다 열렸으면 앞으로 더 나아가는 쪽이다.
 * 2. 막혔으면 `FIELD_ROAD_STEER_LOOKAHEAD`칸 앞까지 내다보고 민 쪽의 길이 다시 열리는 가장 가까운 곳까지 따라 돈다(기울인 쪽이 있으면 그쪽을 더 친다).
 *    돌아가는 동안에는 그 길을 끝까지 걷는다. 그런 곳이 없으면 민 쪽으로 조금이라도 나아가는 데까지 간다.
 * 3. 방금 온 칸으로는 되돌아가지 않는다 — 민 쪽이 뒤쪽이거나, 미는 쪽을 바꿨는데 앞에는 길이 없을 때만이다. 민 쪽의 정반대로 걷는 길도 고르지 않는다 — 그래서 같은 쪽을 미는 한 그 축으로는
 *    뒤로 가지 않고, 제자리를 맴돌지 않는다.
 */

/** 민 쪽 — 화면 방향(오른쪽 · 아래가 +), 길이 1 */
export interface FieldSteerVector {
    readonly x: number;
    readonly y: number;
}

/** 한 번 미는 동안 이어지는 기억 */
export interface FieldSteerMemory {
    /** 방금 떠나온 칸 — 새로 밀면 없다 */
    readonly left: number | null;
    /** 막힌 곳을 돌아가는 길의 남은 칸 */
    readonly detour: readonly number[];
    readonly heading: FieldSteerVector;
}

export const NO_STEER_MEMORY: FieldSteerMemory = { left: null, detour: [], heading: { x: 0, y: 0 } };

/** 민 거리 → 민 쪽. 너무 짧으면 null이다 */
export const toFieldSteerVector = (dx: number, dy: number, dead: number): FieldSteerVector | null => {
    const length = Math.hypot(dx, dy);
    return length > dead ? { x: dx / length, y: dy / length } : null;
};

/** 민 쪽에 가장 가까운 네 방향 — 막혔을 때 돌아보고 부딪히는 쪽이다 */
export const getSteerDirection = ({ x, y }: FieldSteerVector): FieldWalkDirection => {
    if (Math.abs(x) > Math.abs(y)) return x < 0 ? 'left' : 'right';
    return y < 0 ? 'up' : 'down';
};

const dot = (a: FieldSteerVector, b: FieldSteerVector): number => a.x * b.x + a.y * b.y;

/** 두 칸 사이의 거리를 민 쪽으로 잰 값 — 칸 좌표는 위가 +이고 화면은 아래가 +다 */
const getGain = (road: FieldRoadLayout, from: number, to: number, vector: FieldSteerVector): number => (
    ((to % road.width) - (from % road.width)) * vector.x - (Math.floor(to / road.width) - Math.floor(from / road.width)) * vector.y
);

interface Reach {
    readonly path: readonly number[];
    readonly gain: number;
}

/** `start`에서 민 쪽의 정반대로는 걷지 않으며 닿는 칸들 — 가까운 칸부터 */
const lookAhead = function* (
    road: FieldRoadLayout, start: number, banned: number | null, vector: FieldSteerVector, depth: number,
): Generator<Reach> {
    const seen = new Set([start]);
    if (banned !== null) seen.add(banned);
    let front: Array<readonly number[]> = [[]];
    for (let step = 0; step < depth && front.length > 0; step += 1) {
        const next: Array<readonly number[]> = [];
        for (const path of front) {
            const at = path.at(-1) ?? start;
            for (const to of getWalkableNeighbors(road, at)) {
                if (seen.has(to) || getGain(road, at, to, vector) <= -BALANCE.FIELD_ROAD_STEER_ALIGN) continue;
                seen.add(to);
                const walked = [...path, to];
                next.push(walked);
                yield { path: walked, gain: getGain(road, start, to, vector) };
            }
        }
        front = next;
    }
};

/** 민 쪽으로 난 이웃 칸 — 둘이면 그 앞으로 더 나아가는 쪽 */
const pickAligned = (road: FieldRoadLayout, tile: number, vector: FieldSteerVector): number | null => {
    const aligned = getWalkableNeighbors(road, tile).filter((to) => getGain(road, tile, to, vector) >= BALANCE.FIELD_ROAD_STEER_ALIGN);
    if (aligned.length < 2) return aligned[0] ?? null;
    const reach = (to: number): number => {
        const gains = [...lookAhead(road, to, tile, vector, BALANCE.FIELD_ROAD_STEER_PEEK)].map(({ gain }) => gain);
        return getGain(road, tile, to, vector) + Math.max(0, ...gains);
    };
    return aligned.reduce((best, to) => (reach(to) > reach(best) ? to : best));
};

/**
 * 막힌 곳을 도는 길 — 민 쪽의 길이 다시 열리는 곳까지(마지막 걸음이 민 쪽이다). 걸음이 적고 기울인 쪽으로 나아가는 길이 먼저다. 그런 곳이 없으면
 * 민 쪽으로 `FIELD_ROAD_STEER_GAIN_TILES`만큼 나아가는 가장 가까운 칸까지다. 막다른 옆길로 들어가 서지 않게 앞의 것을 먼저 본다.
 */
const planDetour = (road: FieldRoadLayout, tile: number, banned: number | null, vector: FieldSteerVector): readonly number[] => {
    let reopened: Reach | null = null;
    let nearer: Reach | null = null;
    const cost = ({ path, gain }: Reach): number => path.length - gain;
    for (const reach of lookAhead(road, tile, banned, vector, BALANCE.FIELD_ROAD_STEER_LOOKAHEAD)) {
        const { path } = reach;
        const last = getGain(road, path.at(-2) ?? tile, path[path.length - 1], vector);
        if (last >= BALANCE.FIELD_ROAD_STEER_ALIGN && (!reopened || cost(reach) < cost(reopened))) reopened = reach;
        if (reach.gain >= BALANCE.FIELD_ROAD_STEER_GAIN_TILES && !nearer) nearer = reach;
    }
    return (reopened ?? nearer)?.path ?? [];
};

/** 민 쪽의 다음 한 칸 — 그쪽으로 길이 없으면 `next`가 null이다 */
export const steerFieldTile = (
    road: FieldRoadLayout, tile: number, vector: FieldSteerVector, memory: FieldSteerMemory,
): { readonly next: number | null; readonly memory: FieldSteerMemory } => {
    const go = (path: readonly number[]) => ({ next: path[0], memory: { left: tile, detour: path.slice(1), heading: vector } });
    const { left, detour, heading } = memory;
    // 돌아가는 중이다 — 민 쪽이 그대로면 그 길을 마저 걷는다
    if (detour.length > 0 && dot(heading, vector) >= BALANCE.FIELD_ROAD_STEER_SAME && getWalkableNeighbors(road, tile).includes(detour[0])) {
        return { next: detour[0], memory: { left: tile, detour: detour.slice(1), heading } };
    }
    const aligned = pickAligned(road, tile, vector);
    if (aligned !== null) return go([aligned]);
    const ahead = planDetour(road, tile, left, vector);
    if (ahead.length > 0) return go(ahead);
    // 앞에는 길이 없다 — 민 쪽이 조금이라도 뒤쪽이거나, 갈림길을 지나친 뒤에 미는 쪽을 바꿨으면 온 길로 돌아간다
    const mayReturn = left !== null && (getGain(road, tile, left, vector) > 0 || dot(heading, vector) < BALANCE.FIELD_ROAD_STEER_SAME);
    const back = mayReturn ? planDetour(road, tile, null, vector) : [];
    return back.length > 0 ? go(back) : { next: null, memory: { ...memory, detour: [], heading: vector } };
};
