import { useCallback, useEffect, useRef, useState } from 'react';
import { BALANCE } from '../../data/constants';
import { isModalFocusScopeOpen } from '../../platform/modalFocus';
import { ROAD_CORNER_SAVING_TILES, isRoadCorner } from '../../systems/fieldRoadMotion';
import { getWalkableNeighbors } from '../../systems/fieldTileWalk';
import type { FieldWalkDriver } from '../../systems/fieldWalkDrivers';
import type { TownWorld } from '../../systems/townWalk';

/**
 * 걷는 마을의 걷기(2026-12, ONE_WORLD_PLAN.md §4.2) — 주인공이 선 칸을 화면 상태로 들고 한 칸씩 이어 걷는다. 어디로 갈지는 길 지도와 같은 **모는 것**
 * (`systems/fieldWalkDrivers.ts`)이 정하고, 박자(다음 칸을 정하는 때 · 모퉁이)는 `hooks/useFieldTileWalk.ts`와 같다. 마을에는 노드의 도착 · 리듀서의
 * 판정이 없어 그 부분이 없다. 세이브 봉투 · 리듀서는 이 칸을 모른다.
 */

interface TownWalkInput {
    world: TownWorld;
    /** 처음 서는 칸 */
    start: number;
    /** 다른 것이 열렸다(시트 · 이동 고르기) — 걷던 것을 놓고 새로 받지 않는다 */
    inert: boolean;
    stepMs: number;
    reducedMotion: boolean;
}

export interface TownWalk {
    /** 주인공이 선(걸어가는) 칸 */
    tile: number;
    /** 지금 이 순간의 칸 — 그리기를 기다리지 않는다 */
    now: () => number;
    drive: (driver: FieldWalkDriver) => void;
    release: (driver?: FieldWalkDriver) => void;
}

// 타이머가 한두 장 늦거나 일러도 다음 칸을 미루지 않는다
const TIMER_SLACK_MS = 4;
// 갈 칸이 없는 동안 다시 묻는 간격 — 누르고 있는 손가락이 돌아가면 곧 따라 걷는다
const RETRY_MS = 40;

export function useTownWalk(input: TownWalkInput): TownWalk {
    const [tile, setTile] = useState(input.start);
    const atRef = useRef({ tile: input.start, from: input.start });
    const latestRef = useRef(input);
    useEffect(() => {
        latestRef.current = input;
    });
    const driverRef = useRef<FieldWalkDriver | null>(null);
    const busyUntilRef = useRef(0);
    const timerRef = useRef<number | undefined>(undefined);
    const pumpRef = useRef<() => void>(() => undefined);

    /** 모는 것을 바꾼다 — 앞의 것은 끝났다 */
    const setDriver = useCallback((next: FieldWalkDriver | null) => {
        const last = driverRef.current;
        if (last === next) return;
        driverRef.current = next;
        last?.onEnd();
    }, []);
    const again = useCallback((ms: number) => {
        window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => pumpRef.current(), ms);
    }, []);
    const step = useCallback((to: number, stepMs: number) => {
        const { tile: at, from } = atRef.current;
        const clock = performance.now();
        const saved = busyUntilRef.current > clock && isRoadCorner(from, at, to) ? ROAD_CORNER_SAVING_TILES : 0;
        busyUntilRef.current = Math.max(clock, busyUntilRef.current) + stepMs * (1 - saved);
        atRef.current = { tile: to, from: at };
        setTile(to);
    }, []);
    // 다음 칸을 정할 때가 되었으면 정하고, 아니면 그때 다시 온다
    const pump = useCallback(() => {
        window.clearTimeout(timerRef.current);
        const { world, inert, stepMs, reducedMotion } = latestRef.current;
        const driver = driverRef.current;
        if (!driver) return;
        if (inert || isModalFocusScopeOpen()) {
            setDriver(null);
            return;
        }
        const lead = reducedMotion ? 0 : stepMs / 2 + BALANCE.FIELD_ROAD_STEP_LEAD_MS;
        const wait = busyUntilRef.current - lead - performance.now();
        if (wait > TIMER_SLACK_MS) {
            again(wait);
            return;
        }
        const at = atRef.current.tile;
        const to = driver.next(at, busyUntilRef.current - performance.now() > TIMER_SLACK_MS);
        if (to === 'done') {
            setDriver(null);
            return;
        }
        if (to === null || !getWalkableNeighbors(world.road, at).includes(to)) {
            again(RETRY_MS);
            return;
        }
        step(to, stepMs);
        again(Math.max(0, busyUntilRef.current - lead - performance.now()));
    }, [again, setDriver, step]);
    useEffect(() => {
        pumpRef.current = pump;
    }, [pump]);

    const drive = useCallback((driver: FieldWalkDriver) => {
        if (latestRef.current.inert) {
            driver.onEnd();
            return;
        }
        setDriver(driver);
        pump();
    }, [pump, setDriver]);
    const release = useCallback((driver?: FieldWalkDriver) => {
        if (!driver || driverRef.current === driver) setDriver(null);
    }, [setDriver]);
    const now = useCallback(() => atRef.current.tile, []);

    const { inert } = input;
    useEffect(() => {
        if (inert) setDriver(null);
    }, [inert, setDriver]);
    useEffect(() => () => {
        window.clearTimeout(timerRef.current);
        setDriver(null);
    }, [setDriver]);

    return { tile, now, drive, release };
}
