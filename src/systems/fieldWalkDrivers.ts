import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout } from '../types/fieldRoad';
import { NO_STEER_MEMORY, getSteerDirection, steerFieldTile, type FieldSteerVector } from './fieldSteer';
import { isIceTile, isSlickTile } from './fieldLandWalk';
import { getNeighborFieldTile, getWalkableFieldTiles, planFieldTapPath, type FieldWalkDirection } from './fieldTileWalk';

/**
 * 길 지도에서 주인공을 모는 것(2026-12-26, FREE_WALK_PLAN §3) — 누른 자리로 걷기 · 손가락 따라가기 · 조이스틱(밀기 · 방향키). 선 칸을 받아 다음 칸을 고른다.
 * 언제 묻고 언제 걷는지는 `hooks/useFieldTileWalk.ts`가 정한다. 여기에는 화면(DOM) · 시계 · 게임 난수가 없다.
 */

/** 다음 칸 — null이면 지금은 갈 칸이 없다(누르고 있는 동안 다시 묻는다) · 'done'이면 다 왔다 */
export type FieldWalkChoice = number | null | 'done';

export interface FieldWalkDriver {
    /** `rolling`은 아직 앞 칸을 걷는 중인가다 */
    readonly next: (tile: number, rolling: boolean) => FieldWalkChoice;
    /** 빙판에서 미끄러지는가 — 없으면 조심히 걷는다(노드 단추 · 빙판 밖으로 나오기) */
    readonly slides?: () => boolean;
    /** 더는 몰지 않는다 — 다 왔거나, 놓았거나, 다른 것이 열려 무효가 됐다. 한 번 부른다 */
    readonly onEnd: () => void;
}

/** 지금 지도와 밟은 노드 — 걷는 사이에 바뀐다(노드를 밟는다) */
export interface FieldWalkMap {
    readonly road: FieldRoadLayout;
    readonly layout: Pick<FieldNodeLayout, 'nodes'>;
    readonly visited: readonly number[];
}

/** 누른 칸까지 — 떼고 나서도 끝까지 걷는다 */
export const createTapDriver = (map: () => FieldWalkMap, goal: number, onEnd: () => void): FieldWalkDriver => {
    // 빙판을 누르면 한 번만 미끄러진다 — 끝 칸까지 가는 답은 플레이어가 찾는다
    let slid = false;
    return {
        next: (tile) => {
            const { road, layout, visited } = map();
            if (slid) return 'done';
            const to = planFieldTapPath(road, layout, visited, tile, goal)[0];
            if (to === undefined) return 'done';
            slid = isIceTile(road, goal) && isIceTile(road, to);
            return to;
        },
        slides: () => isIceTile(map().road, goal),
        onEnd,
    };
};

export interface FieldFollowDriver extends FieldWalkDriver {
    /** 손가락이 움직였다 — 목적지를 다시 잡는다 */
    readonly moved: () => void;
}

/**
 * 누르고 있는 손가락 따라가기 — `aim`은 지금 손가락에서 가장 가까운 길 칸이다(화면이 주인공을 따라 굴러가면 손가락 밑의 칸도 바뀐다). 목적지에 닿으면
 * 다시 잡아 이어 걷는다. 손가락이 가만히 있는데 떠나온 칸 · 이미 갔던 칸이 다시 잡히면 그 자리에 선다 — 두 칸 사이를 오가지 않는다.
 */
export const createFollowDriver = (map: () => FieldWalkMap, aim: () => number, onGoal: (goal: number) => void, onEnd: () => void): FieldFollowDriver => {
    let goal: number | null = null;
    let reached = new Set<number>();
    let fresh = true;
    let slid = false;
    return {
        next: (tile) => {
            // 빙판에서는 손가락이 움직일 때마다 한 번 미끄러진다
            if (fresh) slid = false;
            if (slid && isSlickTile(map().road, tile)) return null;
            if (fresh) reached = new Set([tile]);
            if (fresh || goal === null || tile === goal) {
                if (goal !== null && tile === goal) reached.add(goal);
                const aimed = aim();
                if (!fresh && reached.has(aimed)) return null;
                fresh = false;
                if (aimed !== goal) onGoal(aimed);
                goal = aimed;
            }
            const { road, layout, visited } = map();
            const to = planFieldTapPath(road, layout, visited, tile, goal)[0] ?? null;
            slid = to !== null && isIceTile(road, goal) && isIceTile(road, to);
            return to;
        },
        slides: () => goal !== null && isIceTile(map().road, goal),
        moved: () => {
            fresh = true;
        },
        onEnd,
    };
};

export interface FieldStickDriver extends FieldWalkDriver {
    /** 미는 쪽이 바뀌었다 — 한가운데로 돌아왔으면(또는 반대쪽 두 키) null이고 그동안 선다 */
    readonly aim: (vector: FieldSteerVector | null) => void;
    /** 손을 뗐다 — 짧게 튕겨 아직 한 칸도 못 걸었으면 한 칸은 걷고 끝난다(참이면 곧바로 놓아도 된다) */
    readonly letGo: () => boolean;
}

/** 조이스틱 — 미는 동안 그쪽으로 난 길을 따라 이어 걷는다. 그쪽으로 길이 없으면 한 번 부딪히고, 미는 쪽이 바뀌기를 기다린다. */
export const createStickDriver = (
    road: () => FieldRoadLayout, onBlocked: (direction: FieldWalkDirection) => void, onEnd: () => void,
): FieldStickDriver => {
    let vector: FieldSteerVector | null = null;
    let last: FieldSteerVector | null = null;
    let memory = NO_STEER_MEMORY;
    let walked = false;
    let closing = false;
    let bumped: FieldWalkDirection | null = null;
    return {
        aim: (next) => {
            vector = next;
            last = next ?? last;
        },
        letGo: () => {
            closing = true;
            return walked || last === null;
        },
        next: (tile, rolling) => {
            if (closing && walked) return 'done';
            const heading = closing ? last : vector;
            if (!heading) return closing ? 'done' : null;
            const ground = road();
            // 빙판에서는 미는 쪽으로만 나선다 — 길을 따라 돌아 주지 않는다
            const ahead = isSlickTile(ground, tile) ? getNeighborFieldTile(ground, tile, getSteerDirection(heading)) : null;
            const steer = isSlickTile(ground, tile)
                ? { next: ahead !== null && getWalkableFieldTiles(ground).has(ahead) ? ahead : null, memory: NO_STEER_MEMORY }
                : steerFieldTile(ground, tile, heading, memory);
            memory = steer.memory;
            if (steer.next !== null) {
                walked = true;
                bumped = null;
                return steer.next;
            }
            // 아직 앞 칸을 걷는 중이면 다 걷고 나서 부딪힌다
            if (rolling) return null;
            const direction = getSteerDirection(heading);
            if (bumped !== direction) onBlocked(direction);
            bumped = direction;
            return closing ? 'done' : null;
        },
        slides: () => true,
        onEnd,
    };
};
