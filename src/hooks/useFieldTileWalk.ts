import { useCallback, useEffect, useRef, useState } from 'react';
import { BALANCE } from '../data/constants';
import { isModalFocusScopeOpen } from '../platform/modalFocus';
import {
    getFieldTileDirection, getFieldTileWalkKey, planFieldTilePath, settleFieldArrival, startFieldTileWalk, walkFieldTile,
    type FieldStepFeedback, type FieldTileWalkState, type FieldWalkDirection,
} from '../systems/fieldTileWalk';
import type { FieldMapState } from '../types/fieldMap';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout } from '../types/fieldRoad';

/**
 * 길 지도의 한 칸 걷기(2026-12, `systems/fieldTileWalk.ts`) — 노드 사이에서 선 칸을 화면 상태로 들고, 다음 노드의 칸을 밟으면 한 칸
 * 걷는 동작이 끝난 뒤 그 노드를 **한 번** 알린다(`onArrive` → `AT.FIELD_STEP`). 세이브 봉투 · 리듀서는 모른다 — 리로드하면 마지막
 * 노드에서 다시 선다. 노드 단추(키보드 · 화면 읽기)와 자동 걷기가 고른 곳은 같은 걸음을 한 칸씩 부른다.
 *
 * 걸음은 겹치지 않는다 — 한 칸은 `stepMs`가 걸리고, 걷는 동안 받은 입력은 `FIELD_ROAD_STEP_BUFFER`칸까지만 줄을 선다(그보다 많으면 `busy`).
 * 연타한 만큼 칸이 먼저 달아나면 주인공이 한참 뒤까지 따라간다.
 */

interface FieldTileWalkInput {
    /** 길 지도가 켜진 지도 — 아니면 null(이 훅은 아무것도 하지 않는다) */
    road: FieldRoadLayout | null;
    layout: FieldNodeLayout | null;
    field: FieldMapState | null;
    canWalk: boolean;
    /** 한 칸 걷는 시간 */
    stepMs: number;
    reducedMotion: boolean;
    /** 한 칸씩 걸어갈 다음 노드 — 없으면 null */
    goal: number | null;
    onArrive: (nodeId: number) => void;
    /** 고른 곳으로 더 걸을 수 없다(대화상자 · 막힘) */
    onGoalLost: () => void;
}

export interface FieldTileWalk {
    /** 주인공이 선 칸 — 길 지도가 아니면 null */
    tile: number | null;
    /** 한 방향으로 한 칸 */
    step: (direction: FieldWalkDirection) => FieldStepFeedback;
    /** 다음 칸을 이어 붙일 때까지 남은 시간 — 앞 칸이 끝나기 조금 전이다 */
    nextStepIn: () => number;
}

// 타이머가 한두 장 늦거나 일러도 이어 걷기의 다음 칸을 거절하지 않는다
const TIMER_SLACK_MS = 4;

export function useFieldTileWalk(input: FieldTileWalkInput): FieldTileWalk {
    const { road, layout, field, canWalk, goal } = input;
    const pos = field?.pos ?? null;
    const key = road && layout && field ? getFieldTileWalkKey(layout, field.seq, field.pos) : null;
    const [walk, setWalk] = useState<FieldTileWalkState | null>(null);
    const walkRef = useRef<FieldTileWalkState | null>(null);
    const latestRef = useRef({ input, key });
    useEffect(() => {
        latestRef.current = { input, key };
    });
    const arrivalTimerRef = useRef<number | undefined>(undefined);
    // 지금 걷는 칸(들)이 화면에서 끝나는 때
    const busyUntilRef = useRef(0);
    useEffect(() => () => window.clearTimeout(arrivalTimerRef.current), []);

    const commit = useCallback((next: FieldTileWalkState) => {
        walkRef.current = next;
        setWalk(next);
    }, []);
    const settle = useCallback(() => {
        const { input: now, key: currentKey } = latestRef.current;
        const current = walkRef.current;
        if (!current || current.key !== currentKey) return;
        // 걷는 동작 사이에 대화상자가 열렸으면 밟지 않은 것이다 — 그 뒤에서 상자가 열리거나 조우가 시작되지 않는다
        const { state, arrived } = settleFieldArrival(current, now.canWalk && !isModalFocusScopeOpen());
        if (arrived === null) {
            commit(state);
            return;
        }
        // 노드에 올랐다 — 노드 사이의 자리는 끝났다. 남겨 두면 지난 노드로 세이브를 되돌렸을 때 주인공이 다음 노드의 칸에 서서 위로 걷지 못한다.
        walkRef.current = null;
        setWalk(null);
        now.onArrive(arrived);
    }, [commit]);
    const nextStepIn = useCallback((): number => {
        const lead = latestRef.current.input.reducedMotion ? 0 : BALANCE.FIELD_ROAD_STEP_LEAD_MS;
        return Math.max(0, busyUntilRef.current - lead - performance.now());
    }, []);
    const step = useCallback((direction: FieldWalkDirection): FieldStepFeedback => {
        const { input: now, key: currentKey } = latestRef.current;
        if (!now.road || !now.layout || !now.field || currentKey === null || !now.canWalk || isModalFocusScopeOpen()) return 'refused';
        const at = now.field.pos;
        const current = walkRef.current?.key === currentKey ? walkRef.current : startFieldTileWalk(currentKey, now.road, at);
        const clock = performance.now();
        if (busyUntilRef.current - clock > now.stepMs * BALANCE.FIELD_ROAD_STEP_BUFFER + TIMER_SLACK_MS) return 'busy';
        const { state, step: result } = walkFieldTile(now.road, now.layout, at, current, direction);
        if (result.kind === 'waiting') return 'busy';
        if (result.kind === 'blocked') return 'blocked';
        commit(state);
        busyUntilRef.current = Math.max(clock, busyUntilRef.current) + now.stepMs;
        if (result.arrived === null) return 'walk';
        window.clearTimeout(arrivalTimerRef.current);
        arrivalTimerRef.current = window.setTimeout(settle, now.reducedMotion ? 0 : busyUntilRef.current - clock);
        return 'halt';
    }, [commit, settle]);

    const live = walk && walk.key === key ? walk : null;
    const tile = road && pos !== null ? live?.tile ?? road.nodeTiles[pos] : null;
    const arriving = live !== null && live.arriving !== null;

    // 고른 곳까지 — 한 칸씩, 앞 칸의 동작이 끝날 즈음 다음 칸이다
    useEffect(() => {
        if (goal === null || !road || !layout || pos === null || tile === null || !canWalk || arriving) return undefined;
        const [next] = planFieldTilePath(road, layout, pos, tile, goal);
        const direction = next === undefined ? null : getFieldTileDirection(road, tile, next);
        const timer = window.setTimeout(() => {
            const feedback = direction ? step(direction) : 'blocked';
            if (feedback === 'refused' || feedback === 'blocked') latestRef.current.input.onGoalLost();
        }, nextStepIn());
        return () => window.clearTimeout(timer);
    }, [goal, road, layout, pos, tile, canWalk, arriving, step, nextStepIn]);

    return { tile, step, nextStepIn };
}
