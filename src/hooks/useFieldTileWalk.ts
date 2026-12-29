import { useCallback, useEffect, useRef, useState } from 'react';
import { BALANCE } from '../data/constants';
import { isModalFocusScopeOpen } from '../platform/modalFocus';
import { ROAD_CORNER_SAVING_TILES, getRoadEaseMs, isRoadCorner } from '../systems/fieldRoadMotion';
import {
    confirmFieldArrival, getFieldTileWalkKey, isFieldArrivalPending, isFieldTileWalkLive, planFieldTilePath, settleFieldArrival, startFieldTileWalk, walkFieldTile,
    type FieldTileWalkState,
} from '../systems/fieldTileWalk';
import { getRiftCrossing, getRiftReturn, getSlideTile } from '../systems/fieldLandWalk';
import type { FieldWalkDriver } from '../systems/fieldWalkDrivers';
import type { FieldMapState } from '../types/fieldMap';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout } from '../types/fieldRoad';

/**
 * 길 지도의 걷기(2026-12-26, FREE_WALK_PLAN §3 · `systems/fieldTileWalk.ts`) — 주인공이 선 칸을 화면 상태로 들고 한 칸씩 이어 걷는다. 어디로 갈지는
 * **모는 것**(`systems/fieldWalkDrivers.ts` — 누른 자리 · 조이스틱 · 방향키) 또는 `goal`(노드 단추 · 자동 걷기 · 자동 탐험)이 정한다. 노드의 칸을 밟으면
 * 그 순간 한 번 알린다(`onArrive` → `AT.FIELD_STEP`). 세이브 봉투 · 리듀서는 모른다 — 리로드하면 마지막 노드에서 다시 선다.
 *
 * 다음 칸은 지금 칸의 절반에 닿기 조금 전에 정한다 — 그림이 모퉁이를 둥글게 돌 수 있고(`systems/fieldRoadMotion.ts`), 손을 떼면 늦어도 다음 칸에 선다.
 * 밟아도 아무 일이 없는 노드(이미 밟았거나 빈 길)는 멈칫하지 않고 지나가고, 결과가 있는 노드(조우 · 상자 · 마당)에서는 알린 결과를 본 뒤에 이어 걷는다.
 */

interface FieldTileWalkInput {
    /** 길 지도가 켜진 지도 — 아니면 null(이 훅은 아무것도 하지 않는다) */
    road: FieldRoadLayout | null;
    layout: FieldNodeLayout | null;
    field: FieldMapState | null;
    canWalk: boolean;
    /** 다른 것이 열렸다(전투 · 사건 · 창 · 유물 선택 · 자동 진행) — 모는 것을 놓는다. 처리할 일을 넘기는 짧은 동안은 아니다 */
    interrupted: boolean;
    /** 한 칸 걷는 시간 */
    stepMs: number;
    reducedMotion: boolean;
    /** 걸어갈 다음 노드(이어진 위쪽 노드) — 없으면 null */
    goal: number | null;
    /** 밟아도 아무 일이 없는 노드인가 */
    isQuiet: (nodeId: number) => boolean;
    onArrive: (nodeId: number) => void;
    /** 고른 노드로 더 걸을 수 없다(대화상자 · 막힘) */
    onGoalLost: () => void;
}

export interface FieldTileWalk {
    /** 주인공이 선(걸어가는) 칸 — 길 지도가 아니면 null */
    tile: number | null;
    /** 이제부터 이것이 몬다 — 앞의 것은 놓는다 */
    drive: (driver: FieldWalkDriver) => void;
    /** 모는 것을 놓는다 — 넘긴 것이 지금 모는 것이 아니면 그대로 둔다(없으면 무엇이든 놓는다) */
    release: (driver?: FieldWalkDriver) => void;
    /** 다음 칸을 그만큼 늦춘다 — 모는 것 · 목표는 그대로라 지나면 이어 걷는다(레벨 · 축복의 순간, `utils/momentScale.ts`) */
    hold: (ms: number) => void;
}

// 타이머가 한두 장 늦거나 일러도 다음 칸을 미루지 않는다
const TIMER_SLACK_MS = 4;
// 갈 칸이 없거나 결과를 기다리는 동안 다시 묻는 간격 — 누르고 있는 손가락이 돌아가면 곧 따라 걷는다
const RETRY_MS = 40;
// 알린 노드를 리듀서가 이만큼 지나도 받지 않았으면(알린 그 순간 다른 것이 열렸다) 밟지 않은 것이다 — 마지막 노드에서 다시 걷는다
const UNCONFIRMED_MS = 500;

export function useFieldTileWalk(input: FieldTileWalkInput): FieldTileWalk {
    const { road, layout, field, canWalk, interrupted, goal } = input;
    const pos = field?.pos ?? null;
    // 출구의 길이 생기거나 없어지면(넓은 지도 화면을 켜고 끔) 마지막 노드에서 다시 선다 — 없어진 길 위에 남지 않는다
    const key = road && layout && field ? `${getFieldTileWalkKey(layout, field.seq)}${road.exits ? ':open' : ''}` : null;
    const [walk, setWalk] = useState<FieldTileWalkState | null>(null);
    const walkRef = useRef<FieldTileWalkState | null>(null);
    const latestRef = useRef({ input, key });
    useEffect(() => {
        latestRef.current = { input, key };
    });
    const driverRef = useRef<FieldWalkDriver | null>(null);
    const toldAtRef = useRef(0);
    // 지금 정한 칸(들)을 다 걷는 때 — 그림도 같은 시간에 걷는다
    const busyUntilRef = useRef(0);
    const pumpTimerRef = useRef<number | undefined>(undefined);
    // 빙판에서 미끄러지는 중인가 — 손을 떼도 막힐 때까지 간다
    const slidingRef = useRef(false);
    const arrivalTimersRef = useRef(new Set<number>());

    const commit = useCallback((next: FieldTileWalkState) => {
        walkRef.current = next;
        setWalk(next);
    }, []);
    /** 모는 것을 바꾼다 — 앞의 것은 끝났다 */
    const setDriver = useCallback((next: FieldWalkDriver | null) => {
        const last = driverRef.current;
        if (last === next) return;
        driverRef.current = next;
        last?.onEnd();
    }, []);
    /** 지금 지도에서 주인공이 선 칸 — 지도가 바뀌었으면 노드의 칸이다 */
    const read = useCallback((): FieldTileWalkState | null => {
        const { input: now, key: currentKey } = latestRef.current;
        if (!now.road || !now.field || currentKey === null) return null;
        const current = walkRef.current;
        return current && isFieldTileWalkLive(current, currentKey, now.field.pos) ? current : startFieldTileWalk(currentKey, now.road, now.field.pos);
    }, []);

    /** 밟은 노드를 알린다 — 걷는 사이에 대화상자가 덮었으면 밟지 않은 것이다(그 뒤에서 상자가 열리거나 조우가 시작되지 않는다) */
    const settle = useCallback(() => {
        const { input: now } = latestRef.current;
        const current = read();
        if (!current) return;
        const { state, arrived } = settleFieldArrival(current, now.canWalk && !isModalFocusScopeOpen());
        if (state === current) return;
        commit(state);
        if (arrived === null) setDriver(null);
        else if (arrived !== now.field?.pos) {
            toldAtRef.current = performance.now();
            now.onArrive(arrived);
        }
    }, [commit, read, setDriver]);

    /** 다음 칸으로 — 걷는 시간을 잡고, 노드의 칸이면 밟는 순간 알리게 한다 */
    const advance = useCallback((current: FieldTileWalkState, to: number): boolean => {
        const { input: now } = latestRef.current;
        if (!now.road) return false;
        const next = walkFieldTile(now.road, current, to, now.isQuiet);
        if (next === current) return false;
        const clock = performance.now();
        const rolling = busyUntilRef.current > clock;
        const saved = rolling && isRoadCorner(current.from, current.tile, to) ? ROAD_CORNER_SAVING_TILES : 0;
        busyUntilRef.current = Math.max(clock, busyUntilRef.current) + now.stepMs * (1 - saved);
        commit(next);
        if (next.arrivals.length > current.arrivals.length) {
            // 서는 노드에는 그림이 다 닿은 뒤에 알린다 — 떠날 때 · 설 때 빠르기를 올리고 내린 만큼 그림이 늦다
            const rest = isFieldArrivalPending(next) ? getRoadEaseMs(now.stepMs) : 0;
            const timer = window.setTimeout(() => {
                arrivalTimersRef.current.delete(timer);
                settle();
            }, now.reducedMotion ? 0 : busyUntilRef.current - clock + rest);
            arrivalTimersRef.current.add(timer);
        }
        return true;
    }, [commit, settle]);

    // 박자마다 한 번 — 다음 칸을 정할 때가 되었으면 정하고, 아니면 그때 다시 온다
    const pumpRef = useRef<() => void>(() => undefined);
    const again = useCallback((ms: number) => {
        window.clearTimeout(pumpTimerRef.current);
        pumpTimerRef.current = window.setTimeout(() => pumpRef.current(), ms);
    }, []);
    const pump = useCallback(() => {
        window.clearTimeout(pumpTimerRef.current);
        const { input: now, key: currentKey } = latestRef.current;
        const current = read();
        const driver = driverRef.current;
        if (!current || !now.road || !now.field) return;
        const slideTo = slidingRef.current ? getSlideTile(now.road, current.from, current.tile) : null;
        if (slideTo === null) slidingRef.current = false;
        const crossTo = getRiftCrossing(now.road, current.from, current.tile);
        if (!driver && now.goal === null && slideTo === null && crossTo === null) return;
        if (isModalFocusScopeOpen()) {
            setDriver(null);
            if (now.goal !== null) now.onGoalLost();
            return;
        }
        // 결과를 기다린다(알리기 전 · 리듀서가 받기 전 · 조우를 탐험으로 넘기는 중) — 아무것도 열리지 않으면 그대로 이어 걷는다
        if (!now.canWalk || isFieldArrivalPending(current)) {
            again(RETRY_MS);
            return;
        }
        if (current.pos !== now.field.pos) {
            if (performance.now() - toldAtRef.current > UNCONFIRMED_MS && currentKey !== null) commit(startFieldTileWalk(currentKey, now.road, now.field.pos));
            again(RETRY_MS);
            return;
        }
        // 짝 돌기둥 — 돌기둥에 다 들어선 뒤 건너가고, 외딴 칸에서 떠나려 하면 돌아온다
        const jumpTo = crossTo ?? getRiftReturn(now.road, current.tile);
        if (jumpTo !== null) {
            const rest = busyUntilRef.current - performance.now();
            if (rest > TIMER_SLACK_MS) {
                again(rest);
                return;
            }
            commit({ ...current, tile: jumpTo, from: jumpTo });
            if (crossTo !== null) setDriver(null);
            busyUntilRef.current = performance.now() + now.stepMs;
            again(now.stepMs);
            return;
        }
        const lead = now.reducedMotion ? 0 : now.stepMs / 2 + BALANCE.FIELD_ROAD_STEP_LEAD_MS;
        const wait = busyUntilRef.current - lead - performance.now();
        if (wait > TIMER_SLACK_MS) {
            again(wait);
            return;
        }
        // 고른 노드의 칸에 들어섰다 — 밟는 순간을 알리면 다음에 갈 곳이 온다
        if (!driver && now.goal !== null && current.tile === now.road.nodeTiles[now.goal]) return;
        const rolling = busyUntilRef.current - performance.now() > TIMER_SLACK_MS;
        const to = slideTo ?? (driver ? driver.next(current.tile, rolling) : planFieldTilePath(now.road, now.field.pos, current.tile, now.goal ?? -1, now.field.visited)[0] ?? 'done');
        if (to === 'done') {
            if (driver) setDriver(null);
            else now.onGoalLost();
            return;
        }
        if (to === null || !advance(current, to)) {
            again(RETRY_MS);
            return;
        }
        slidingRef.current = slideTo !== null || Boolean(driver?.slides?.());
        again(Math.max(0, busyUntilRef.current - lead - performance.now()));
    }, [again, advance, commit, read, setDriver]);
    useEffect(() => {
        pumpRef.current = pump;
    }, [pump]);

    const drive = useCallback((driver: FieldWalkDriver) => {
        // 덮은 화면 뒤에서 받은 입력은 무효다 — 들고 있다가 화면이 닫힌 뒤에 걷지 않는다
        if (latestRef.current.input.interrupted) {
            driver.onEnd();
            return;
        }
        setDriver(driver);
        pump();
    }, [pump, setDriver]);
    const release = useCallback((driver?: FieldWalkDriver) => {
        if (!driver || driverRef.current === driver) setDriver(null);
    }, [setDriver]);

    const hold = useCallback((ms: number) => {
        busyUntilRef.current = Math.max(performance.now(), busyUntilRef.current) + ms;
    }, []);

    // 다른 것이 열렸거나 새 지도다 — 앞의 것은 놓는다
    useEffect(() => {
        if (interrupted) setDriver(null);
    }, [interrupted, setDriver]);
    useEffect(() => () => {
        slidingRef.current = false;
        setDriver(null);
    }, [key, setDriver]);
    // 리듀서가 노드를 받았다 — 그 뒤에 앞 노드로 되돌아간 지도(세이브)는 다른 지도다
    useEffect(() => {
        const current = walkRef.current;
        if (!current || pos === null) return;
        const confirmed = confirmFieldArrival(current, pos);
        if (confirmed !== current) commit(confirmed);
    }, [pos, commit]);
    // 고른 곳이 생겼거나 다시 걸을 수 있게 되었다
    useEffect(() => {
        pump();
    }, [goal, canWalk, key, pos, pump]);
    useEffect(() => {
        const arrivals = arrivalTimersRef.current;
        return () => {
            window.clearTimeout(pumpTimerRef.current);
            arrivals.forEach((timer) => window.clearTimeout(timer));
            arrivals.clear();
        };
    }, []);

    const live = walk && key !== null && pos !== null && isFieldTileWalkLive(walk, key, pos) ? walk : null;
    return { tile: road && pos !== null ? live?.tile ?? road.nodeTiles[pos] : null, drive, release, hold };
}
