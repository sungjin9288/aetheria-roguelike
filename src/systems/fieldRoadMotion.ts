import { BALANCE } from '../data/constants';
import { getFieldRoadHeroFacing, type FieldRoadFacing } from './fieldRoad';
import type { FieldRoadLayout } from '../types/fieldRoad';

/**
 * 길 지도에서 걷는 모습의 계산(2026-12-25, 소유자 요청 "자연스러운 무빙 등이 없잖아 / 지도에서도 한칸씩 움직여야지", STEP_WALK_ENCOUNTER_PLAN §9).
 * 주인공의 자리 · 화면 굴림 · 발의 그림이 **한 시계**에서 나온다 — 셋이 따로 돌던 동안(CSS 전환 · 감속 굴림 · CSS 걸음) 주인공은 0.22초에 한 칸을 다
 * 갔는데 땅은 0.6 ~ 0.9초를 더 미끄러졌다. 2026-12-26부터 모퉁이를 둥글게 돌고 떠날 때 · 설 때만 빠르기가 오르내린다(FREE_WALK_PLAN §3).
 * 표시만이다(판정 · 난수 · 세이브와 무관). 화면에 옮기는 것은 `useFieldRoadMotion`이다.
 */

/** 걸어갈 한 칸 */
export interface RoadWalkSegment {
    readonly tile: number;
    readonly ms: number;
    /** 이 칸으로 떠나는 모퉁이를 둥글게 돈다 — 모퉁이에 들어서기 전에 갈 쪽을 알았을 때만이다 */
    readonly round: boolean;
}

export interface RoadWalk {
    /** `from`에 오기 전의 칸 — 모퉁이를 도는 곡선의 시작 쪽이다. 선 자리에서 떠나면 없다 */
    readonly before: number | null;
    /** 지금 떠난 칸 */
    readonly from: number;
    /** 앞으로 밟을 칸들 — 첫 칸으로 가는 중이다. 비었으면 `from`에 서 있다 */
    readonly queue: readonly RoadWalkSegment[];
    /** 첫 칸까지 온 만큼(0 ~ 1) */
    readonly progress: number;
    /** 걸은 칸 수 — 발이 번갈아 나가게 한다 */
    readonly steps: number;
    /** 지금 빠르기(이어 걷는 빠르기가 1) */
    readonly speed: number;
}

export const standRoadWalk = (tile: number, steps = 0): RoadWalk => ({ before: null, from: tile, queue: [], progress: 0, steps, speed: 0 });

/** 걷기 시작하고 설 때 빠르기를 올리고 내리는 시간 — 빠른 걸음은 한 칸 시간의 절반까지다 */
export const getRoadEaseMs = (stepMs: number): number => Math.min(BALANCE.FIELD_ROAD_EASE_MS, stepMs / 2);

/** `a` → `b` → `c`가 직각으로 꺾이는가(곧장 · 되돌아가기는 모퉁이가 아니다) */
export const isRoadCorner = (a: number, b: number, c: number): boolean => Math.abs(b - a) !== Math.abs(c - b);

/** 다음 칸을 이어 붙인다 — 앞 칸의 절반을 넘기 전이면 그 모퉁이를 둥글게 돈다(넘은 뒤에 알면 한가운데를 거쳐 꺾는다) */
export const pushRoadWalk = (walk: RoadWalk, { tile, ms }: Pick<RoadWalkSegment, 'tile' | 'ms'>): RoadWalk => {
    const { queue } = walk;
    const last = queue.at(-1);
    const prev = queue.length > 1 ? queue[queue.length - 2].tile : walk.from;
    const inTime = queue.length > 1 || walk.progress <= 0.5;
    const round = last !== undefined && inTime && isRoadCorner(prev, last.tile, tile);
    return { ...walk, queue: [...queue, { tile, ms, round }] };
};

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

/** 모퉁이를 도는 중이면 그 곡선에서 온 만큼(0 ~ 1) — 두 칸 경계의 가운데를 잇고 칸 가운데를 조절점으로 하는 2차 곡선이다 */
const getCornerShare = (walk: RoadWalk): number | null => {
    const [head, next] = walk.queue;
    if (head?.round && walk.before !== null && walk.progress < 0.5) return walk.progress + 0.5;
    if (next?.round && walk.progress >= 0.5) return walk.progress - 0.5;
    return null;
};

const between = (a: RoadPoint, b: RoadPoint, share: number): RoadPoint => ({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });

/** 지금 그려질 자리 */
export const getRoadWalkPoint = (road: Pick<FieldRoadLayout, 'width' | 'height'>, walk: RoadWalk): RoadPoint => {
    const at = (tile: number): RoadPoint => getRoadTilePoint(road, tile);
    const [head, next] = walk.queue;
    if (!head) return at(walk.from);
    const share = getCornerShare(walk);
    if (share === null) return between(at(walk.from), at(head.tile), walk.progress);
    // 곡선의 앞쪽 절반은 다음 모퉁이로 들어서는 길이고, 뒤쪽 절반은 떠나온 모퉁이를 빠져나가는 길이다
    const [a, corner, c] = share < 0.5 && next ? [walk.from, head.tile, next.tile] : [walk.before ?? walk.from, walk.from, head.tile];
    const turn = at(corner);
    const [enter, leave] = [between(at(a), turn, 0.5), between(turn, at(c), 0.5)];
    return between(between(enter, turn, share), between(turn, leave, share), share);
};

// 한 그림을 이만큼(ms)씩 나눠 걷는다 — 그림 간격이 달라도 같은 자리를 지난다
const WALK_SLICE_MS = 4;
// 설 때의 가장 느린 빠르기 — 0으로 다가가기만 하면 끝나지 않는다
const WALK_SPEED_FLOOR = 0.15;

/** 다 걸을 때까지 남은 길(이어 걷는 빠르기로 잰 시간) */
const getRestMs = (walk: RoadWalk): number => (
    walk.queue.reduce((sum, segment, index) => sum + segment.ms * (index === 0 ? 1 - walk.progress : 1), 0)
);

/** 모퉁이의 곡선은 직각보다 짧다 — 같은 빠르기로 보이게 그만큼 빨리 지나간다 */
const getCornerPace = (walk: RoadWalk): number => {
    const share = getCornerShare(walk);
    return share === null ? 1 : Math.hypot(1 - share, share);
};

const walkSlice = (walk: RoadWalk, ms: number): RoadWalk => {
    const [head] = walk.queue;
    const ease = getRoadEaseMs(head.ms);
    // 설 자리까지 남은 길이 짧아지면 빠르기를 내린다 — 다음 칸이 이어져 있으면 내리지 않는다
    const allowed = Math.min(1, Math.sqrt((2 * getRestMs(walk)) / ease));
    const speed = Math.max(WALK_SPEED_FLOOR, Math.min(allowed, walk.speed + ms / ease));
    const progress = walk.progress + (speed * ms) / (head.ms * getCornerPace(walk));
    if (progress < 1 - 1e-9) return { ...walk, progress, speed };
    const queue = walk.queue.slice(1);
    if (queue.length === 0) return standRoadWalk(head.tile, walk.steps + 1);
    return { before: walk.from, from: head.tile, queue, progress: ((progress - 1) * head.ms) / queue[0].ms, steps: walk.steps + 1, speed };
};

/** `ms`만큼 걷는다 — 이어 걷는 동안 빠르기가 같고(모퉁이도), 떠날 때와 설 때만 부드럽게 오르내린다 */
export const advanceRoadWalk = (walk: RoadWalk, ms: number): RoadWalk => {
    let current = walk;
    for (let left = ms; left > 0 && current.queue.length > 0; left -= WALK_SLICE_MS) current = walkSlice(current, Math.min(WALK_SLICE_MS, left));
    return current;
};

/** 모퉁이 하나에서 줄어드는 길(칸) — 걸음을 부르는 쪽(`useFieldTileWalk`)의 시계가 그림과 어긋나지 않게 뺀다 */
export const ROAD_CORNER_SAVING_TILES = 0.19;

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
    // 빨리 걸으면 보폭이 넓다(두 칸에 한 걸음) — 발이 땅에서 미끄러지지 않으면서 떨리지도 않는다
    const tiles = walk.queue[0].ms < BALANCE.FIELD_ROAD_LONG_STRIDE_MS ? 2 : 1;
    const foot = Math.floor(walk.steps / tiles) % 2;
    const share = ((walk.steps % tiles) + walk.progress) / tiles;
    const striding = share < STRIDE_SHARE;
    return {
        frame: foot * 2 + (striding ? 0 : 1),
        lift: Math.round(Math.sin(share * Math.PI) * BALANCE.FIELD_ROAD_LIFT_PX),
        sway: striding ? (foot === 0 ? -1 : 1) * BALANCE.FIELD_ROAD_SWAY_PX : 0,
    };
};

const OPPOSITE: Readonly<Record<FieldRoadFacing, FieldRoadFacing>> = { left: 'right', right: 'left', up: 'down', down: 'up' };

/**
 * 걷는 동안 보는 쪽(2026-12-29) — 비스듬히 오르는 길은 한 칸씩 번갈아 꺾이므로 칸마다 고개를 돌리면 주인공이 떤다. 같은 쪽으로 두 칸 이어 걷거나, 막
 * 떠났거나, 되돌아설 때 돌아본다. 다음 칸은 지금 칸의 절반쯤에 정해지므로 모퉁이를 도는 도중에 몸을 돌린다.
 */
export const getRoadWalkFacing = (road: Pick<FieldRoadLayout, 'width'>, walk: RoadWalk, previous: FieldRoadFacing): FieldRoadFacing => {
    const [head, next] = walk.queue;
    if (!head) return previous;
    const toward = getFieldRoadHeroFacing(road, walk.from, head.tile, previous);
    if (toward === previous || toward === OPPOSITE[previous] || walk.before === null) return toward;
    const kept = getFieldRoadHeroFacing(road, walk.before, walk.from, previous) === toward;
    const keeps = next ? getFieldRoadHeroFacing(road, head.tile, next.tile, previous) === toward : walk.progress >= 0.5;
    return kept || keeps ? toward : previous;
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
