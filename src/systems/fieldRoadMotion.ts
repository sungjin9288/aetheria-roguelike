import { BALANCE } from '../data/constants';
import type { FieldRoadLayout } from '../types/fieldRoad';

/**
 * 길 지도에서 걷는 모습의 계산(2026-12-25, 소유자 요청 "자연스러운 무빙 등이 없잖아 / 지도에서도 한칸씩 움직여야지", STEP_WALK_ENCOUNTER_PLAN §9).
 * 주인공의 자리 · 화면 굴림 · 발의 그림이 **한 시계**에서 나온다 — 셋이 따로 돌던 동안(CSS 전환 · 감속 굴림 · CSS 걸음) 주인공은 0.22초에 한 칸을 다
 * 갔는데 땅은 0.6 ~ 0.9초를 더 미끄러졌다. 표시만이다(판정 · 난수 · 세이브와 무관). 화면에 옮기는 것은 `useFieldRoadMotion`이다.
 */

/** 걸어갈 한 칸 */
export interface RoadWalkSegment {
    readonly tile: number;
    readonly ms: number;
}

export interface RoadWalk {
    /** 지금 떠난 칸 */
    readonly from: number;
    /** 앞으로 밟을 칸들 — 첫 칸으로 가는 중이다. 비었으면 `from`에 서 있다 */
    readonly queue: readonly RoadWalkSegment[];
    /** 첫 칸까지 온 만큼(0 ~ 1) */
    readonly progress: number;
    /** 걸은 칸 수 — 발이 번갈아 나가게 한다 */
    readonly steps: number;
}

export const standRoadWalk = (tile: number, steps = 0): RoadWalk => ({ from: tile, queue: [], progress: 0, steps });

export const pushRoadWalk = (walk: RoadWalk, segments: readonly RoadWalkSegment[]): RoadWalk => ({ ...walk, queue: [...walk.queue, ...segments] });

/** 같은 빠르기로 `ms`만큼 걷는다 — 칸이 이어지면 남은 시간을 다음 칸에 쓴다(칸 사이에서 멈칫하지 않는다) */
export const advanceRoadWalk = (walk: RoadWalk, ms: number): RoadWalk => {
    let { from, progress, steps } = walk;
    let left = Math.max(0, ms);
    let index = 0;
    while (index < walk.queue.length) {
        const segment = walk.queue[index];
        const need = (1 - progress) * segment.ms;
        if (left < need) {
            progress += left / segment.ms;
            break;
        }
        left -= need;
        from = segment.tile;
        steps += 1;
        progress = 0;
        index += 1;
    }
    return { from, queue: index > 0 ? walk.queue.slice(index) : walk.queue, progress, steps };
};

/** 다 걸을 때까지 남은 시간 */
export const getRoadWalkRemainingMs = (walk: RoadWalk): number => (
    walk.queue.reduce((sum, segment, index) => sum + segment.ms * (index === 0 ? 1 - walk.progress : 1), 0)
);

export interface RoadPoint {
    /** 지도 왼쪽 위에서부터, 칸 단위(칸의 가운데는 + 0.5) */
    readonly x: number;
    readonly y: number;
}

/** 칸 가운데의 자리 — 칸 좌표는 아래(입구)가 y = 0이라 위에서부터 거꾸로 센다 */
export const getRoadTilePoint = (road: Pick<FieldRoadLayout, 'width' | 'height'>, tile: number): RoadPoint => ({
    x: (tile % road.width) + 0.5,
    y: road.height - 1 - Math.floor(tile / road.width) + 0.5,
});

/** 지금 그려질 자리 */
export const getRoadWalkPoint = (road: Pick<FieldRoadLayout, 'width' | 'height'>, walk: RoadWalk): RoadPoint => {
    const from = getRoadTilePoint(road, walk.from);
    const next = walk.queue[0];
    if (!next) return from;
    const to = getRoadTilePoint(road, next.tile);
    return { x: from.x + (to.x - from.x) * walk.progress, y: from.y + (to.y - from.y) * walk.progress };
};

/** 걷기 시트의 칸 — 0 · 2는 디딤(왼발 · 오른발), 1 · 3은 두 발을 모은 자세다. 서 있을 때는 1이다 */
export const ROAD_STAND_FRAME = 1;

export interface RoadStride {
    readonly frame: number;
    /** 몸이 솟은 높이(px) */
    readonly lift: number;
    /** 디딘 발 쪽으로 몸이 기운 만큼(px, 앞 · 뒤로 걸을 때만 쓴다) */
    readonly sway: number;
}

const STANDING: RoadStride = { frame: ROAD_STAND_FRAME, lift: 0, sway: 0 };
// 한 칸의 앞쪽은 발을 내딛고, 뒤쪽은 두 발이 모인다
const STRIDE_SHARE = 0.55;

/**
 * 걸음의 그림은 시간이 아니라 **걸은 거리**가 정한다 — 한 칸에 한 걸음(디딤 → 모음)이고 다음 칸은 반대 발이다. 한 칸씩 끊어 걸어도, 이어
 * 걸어도, 빨리 걸어도 발이 땅에서 미끄러지지 않는다.
 */
export const getRoadStride = (walk: RoadWalk): RoadStride => {
    if (walk.queue.length === 0) return STANDING;
    const foot = walk.steps % 2;
    const striding = walk.progress < STRIDE_SHARE;
    return {
        frame: foot * 2 + (striding ? 0 : 1),
        lift: Math.round(Math.sin(walk.progress * Math.PI) * BALANCE.FIELD_ROAD_LIFT_PX),
        sway: striding ? (foot === 0 ? -1 : 1) * BALANCE.FIELD_ROAD_SWAY_PX : 0,
    };
};

/** 화면이 제자리(주인공을 따르는 자리)에서 벗어난 만큼과 그 빠르기 */
export interface RoadDrift {
    readonly at: number;
    readonly speed: number;
}

export const NO_DRIFT: RoadDrift = { at: 0, speed: 0 };
const DRIFT_REST_PX = 0.4;

export const isRoadDriftSettled = (drift: RoadDrift, goal: number): boolean => Math.abs(drift.at - goal) < DRIFT_REST_PX && Math.abs(drift.speed) < 0.02;

/** 벗어난 만큼을 `goal`로 되돌린다 — 임계 감쇠라 천천히 떠나 천천히 닿고, 지나치지 않으며, 도중에 목표가 바뀌어도 빠르기가 끊기지 않는다 */
export const settleRoadDrift = (drift: RoadDrift, goal: number, ms: number): RoadDrift => {
    const omega = 1 / BALANCE.FIELD_ROAD_CAMERA_EASE_MS;
    const gap = drift.at - goal;
    const pull = drift.speed + omega * gap;
    const decay = Math.exp(-omega * ms);
    const next = { at: goal + (gap + pull * ms) * decay, speed: (drift.speed - pull * omega * ms) * decay };
    return isRoadDriftSettled(next, goal) ? { at: goal, speed: 0 } : next;
};
