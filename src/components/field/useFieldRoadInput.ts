import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BALANCE } from '../../data/constants';
import { isModalFocusScopeOpen } from '../../platform/modalFocus';
import type { RoadPoint } from '../../systems/fieldRoadMotion';
import { getSteerDirection, toFieldSteerVector } from '../../systems/fieldSteer';
import { findNearestFieldTile, type FieldWalkDirection } from '../../systems/fieldTileWalk';
import {
    createFollowDriver, createStickDriver, createTapDriver, type FieldFollowDriver, type FieldStickDriver, type FieldWalkDriver, type FieldWalkMap,
} from '../../systems/fieldWalkDrivers';
import { useFieldRoadKeys } from './useFieldRoadKeys';
import type { FieldRoadStick, ScreenPoint } from './useFieldRoadStick';

/**
 * 길 지도의 입력(2026-12-26, FREE_WALK_PLAN §3 · 소유자 요청 "어딜 눌러도 이동이 되어야하고 / 이동을 선택하는 조이스틱 느낌").
 * - 짧게 누르기 = 누른 곳에서 가장 가까운 길 칸까지 끝까지 걷는다. 걷는 중에 다시 누르면 목적지가 바뀐다. 주인공을 누르면 선다.
 * - 누르고 있기 = 손가락을 따라간다. 떼면 선다.
 * - 밀기 = 누른 자리에 떠오르는 조이스틱(`useFieldRoadStick`). 떼면 선다.
 * - 방향키 · WASD = 조이스틱과 같다(`useFieldRoadKeys`).
 * 노드를 밟아도 아무것도 열리지 않으면 이어지고, 전투 · 사건 · 창 · 유물 선택 · 꼭대기 마당의 고르기가 열리면 누르던 입력은 **무효**다 — 뗐다가 다시
 * 눌러야 걷는다(위험을 지나치지 않게).
 */

interface Press {
    readonly pointerId: number;
    readonly start: ScreenPoint;
    at: ScreenPoint;
    /** waiting 아직 모른다 · follow 손가락 따라가기 · stick 조이스틱 · spent 무효(뗄 때까지) */
    phase: 'waiting' | 'follow' | 'stick' | 'spent';
    /** 조이스틱의 한가운데 — 멀리 밀면 끌려온다 */
    origin: ScreenPoint;
    /** 목적지를 마지막으로 다시 잡은 손가락 자리 */
    aimedAt: ScreenPoint;
    driver: FieldFollowDriver | FieldStickDriver | null;
    timer: number | undefined;
}

export interface FieldRoadInputOptions {
    /** 지금 누르기를 받는다 — 처리할 일을 넘기는 짧은 동안에도 받는다(그 뒤에 이어 걷는다) */
    accepts: boolean;
    /** 고르기 카드가 떴다 — 뜨는 순간 누르던 입력은 무효이고, 그 뒤에 새로 누르면 걸어서 내려간다 */
    choosing: boolean;
    map: FieldWalkMap;
    /** 주인공이 선 칸 */
    tile: number;
    drive: (driver: FieldWalkDriver) => void;
    release: (driver?: FieldWalkDriver) => void;
    /** 화면의 한 자리 → 지도의 자리(칸 단위) */
    pointAt: (at: ScreenPoint) => RoadPoint | null;
    /** 눈에 보이는 주인공의 자리(칸 단위) */
    heroPoint: () => RoadPoint;
    stick: Pick<FieldRoadStick, 'show' | 'hide'>;
    letterKeys: boolean;
    /** 이동할 곳을 고르는 중 — 글자 키는 지도의 것이 아니다 */
    choosingRoute: boolean;
    onBump: (direction: FieldWalkDirection) => void;
}

export interface FieldRoadInput {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    /** 방금 손가락 · 마우스로 누른 클릭인가 — 그 누르기는 이미 걷기로 받았다 */
    isPointerClick: (event: { readonly detail: number; readonly timeStamp: number }) => boolean;
    /** 걸어가는 목적지 칸 — 누르기로 걷는 동안만 */
    goal: number | null;
}

// 뗀 뒤 이 안에 온 클릭은 그 누르기의 클릭이다
const POINTER_CLICK_WINDOW_MS = 700;
const getDistance = (a: ScreenPoint, b: ScreenPoint): number => Math.hypot(a.x - b.x, a.y - b.y);

/** 화면 읽기(VoiceOver · TalkBack)가 고른 것을 누르며 보내는 가짜 손가락 — 걷기가 아니라 그 단추의 클릭이다 */
export const isAssistivePointer = (
    event: Pick<PointerEvent, 'width' | 'height' | 'pressure' | 'pointerType'>, userAgent: string,
): boolean => (
    (event.width === 0 && event.height === 0)
    || (/android/i.test(userAgent) && event.pointerType === 'mouse' && event.width === 1 && event.height === 1 && event.pressure === 0)
);

export function useFieldRoadInput(options: FieldRoadInputOptions): FieldRoadInput {
    const optionsRef = useRef(options);
    useEffect(() => {
        optionsRef.current = options;
    });
    const [goal, setGoal] = useState<number | null>(null);
    const pressRef = useRef<Press | null>(null);
    const unlistenRef = useRef<(() => void) | null>(null);
    const lastPointerUpRef = useRef(-Infinity);
    const assistivePointerRef = useRef<number | null>(null);

    /** 누르던 입력을 버린다 — 손가락이 아직 붙어 있어도 뗄 때까지 아무것도 하지 않는다 */
    const spend = useCallback(() => {
        const press = pressRef.current;
        if (!press || press.phase === 'spent') return;
        window.clearTimeout(press.timer);
        press.phase = 'spent';
        optionsRef.current.stick.hide();
    }, []);
    /** 손가락을 놓았다 — 짧게 튕긴 조이스틱은 한 칸을 마저 걷는다 */
    const lift = useCallback((flicked: boolean) => {
        const press = pressRef.current;
        pressRef.current = null;
        unlistenRef.current?.();
        unlistenRef.current = null;
        if (!press) return;
        window.clearTimeout(press.timer);
        optionsRef.current.stick.hide();
        const { driver } = press;
        if (!driver || press.phase === 'spent') return;
        if (!flicked || !('letGo' in driver) || driver.letGo()) optionsRef.current.release(driver);
    }, []);

    const aimAt = useCallback((at: ScreenPoint): number => {
        const { map, pointAt, tile } = optionsRef.current;
        const point = pointAt(at);
        return point ? findNearestFieldTile(map.road, point) : tile;
    }, []);
    const walkTo = useCallback((at: ScreenPoint) => {
        const { tile, pointAt, heroPoint, drive, release, onBump } = optionsRef.current;
        const next = aimAt(at);
        if (next !== tile) {
            let ended = false;
            drive(createTapDriver(() => optionsRef.current.map, next, () => {
                ended = true;
                setGoal((current) => (current === next ? null : current));
            }));
            if (!ended) setGoal(next);
            return;
        }
        // 가장 가까운 길이 지금 선 칸이다 — 선다. 멀리 눌렀으면 그쪽에는 길이 없다
        release();
        const point = pointAt(at);
        const hero = heroPoint();
        const away = point ? toFieldSteerVector(point.x - hero.x, point.y - hero.y, BALANCE.FIELD_ROAD_PRESS_DEAD_TILES) : null;
        if (away) onBump(getSteerDirection(away));
    }, [aimAt]);

    const follow = useCallback((press: Press) => {
        press.phase = 'follow';
        press.aimedAt = press.at;
        const driver = createFollowDriver(() => optionsRef.current.map, () => aimAt(press.at), setGoal, () => {
            setGoal(null);
            if (pressRef.current === press) spend();
        });
        press.driver = driver;
        optionsRef.current.drive(driver);
    }, [aimAt, spend]);
    const steer = useCallback((press: Press) => {
        window.clearTimeout(press.timer);
        press.phase = 'stick';
        const driver = createStickDriver(() => optionsRef.current.map.road, (direction) => optionsRef.current.onBump(direction), () => {
            if (pressRef.current === press) spend();
        });
        press.driver = driver;
        driver.aim(toFieldSteerVector(press.at.x - press.origin.x, press.at.y - press.origin.y, BALANCE.FIELD_ROAD_STICK_DEAD_PX));
        optionsRef.current.stick.show(press.origin, press.at);
        optionsRef.current.drive(driver);
    }, [spend]);
    const onFinger = useCallback((press: Press) => {
        const { driver, at } = press;
        if (press.phase === 'waiting' && getDistance(at, press.start) >= BALANCE.FIELD_ROAD_PRESS_SLOP_PX) steer(press);
        else if (press.phase === 'follow' && driver && 'moved' in driver && getDistance(at, press.aimedAt) >= BALANCE.FIELD_ROAD_PRESS_SLOP_PX) {
            press.aimedAt = at;
            driver.moved();
        } else if (press.phase === 'stick' && driver && 'aim' in driver) {
            const [dx, dy] = [at.x - press.origin.x, at.y - press.origin.y];
            const over = 1 - BALANCE.FIELD_ROAD_STICK_RADIUS_PX / Math.max(BALANCE.FIELD_ROAD_STICK_RADIUS_PX, Math.hypot(dx, dy));
            press.origin = { x: press.origin.x + dx * over, y: press.origin.y + dy * over };
            driver.aim(toFieldSteerVector(dx, dy, BALANCE.FIELD_ROAD_STICK_DEAD_PX));
            optionsRef.current.stick.show(press.origin, at);
        }
    }, [steer]);

    // 다른 것이 열리거나 마당의 고르기가 떴다 — 누르던 입력은 무효다(걷고 있던 것은 `useFieldTileWalk`와 여기서 놓는다)
    const { accepts, choosing, tile: standing } = options;
    useEffect(() => {
        if (!accepts) spend();
    }, [accepts, spend]);
    useEffect(() => {
        if (!choosing) return;
        spend();
        optionsRef.current.release();
    }, [choosing, spend]);
    useEffect(() => {
        const drop = () => lift(false);
        const onHidden = () => {
            if (document.visibilityState === 'hidden') drop();
        };
        // 뗀 때는 누르기가 도중에 무효가 돼도(키를 누름 · 창이 바뀜) 적는다 — 빠뜨리면 뒤따르는 클릭을 키보드 클릭으로 읽어 그 노드까지 걸어간다
        const onAnyUp = (up: PointerEvent) => {
            if (assistivePointerRef.current === up.pointerId) assistivePointerRef.current = null;
            else lastPointerUpRef.current = up.timeStamp;
        };
        window.addEventListener('pointerup', onAnyUp, true);
        window.addEventListener('blur', drop);
        document.addEventListener('visibilitychange', onHidden);
        return () => {
            window.removeEventListener('pointerup', onAnyUp, true);
            window.removeEventListener('blur', drop);
            document.removeEventListener('visibilitychange', onHidden);
            drop();
            // 지도가 사라졌다(전투 · 다른 화면) — 누른 곳으로 걷던 것도 끝이다
            optionsRef.current.release();
        };
    }, [lift]);

    const listen = useCallback((press: Press) => {
        const isMine = (other: PointerEvent) => other.pointerId === press.pointerId;
        const onMove = (move: PointerEvent) => {
            if (!isMine(move)) return;
            press.at = { x: move.clientX, y: move.clientY };
            onFinger(press);
        };
        const onUp = (up: PointerEvent) => {
            if (!isMine(up)) return;
            const tapped = press.phase === 'waiting';
            lift(true);
            if (tapped) walkTo({ x: up.clientX, y: up.clientY });
        };
        const onCancel = (cancel: PointerEvent) => {
            if (isMine(cancel)) lift(false);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        unlistenRef.current = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
        };
    }, [lift, onFinger, walkTo]);
    const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        assistivePointerRef.current = isAssistivePointer(event, navigator.userAgent) ? event.pointerId : null;
        if (assistivePointerRef.current !== null) return;
        if (!event.isPrimary || event.button !== 0 || !optionsRef.current.accepts || isModalFocusScopeOpen()) return;
        lift(false);
        // 손가락이 지도 밖으로 나가도 떼는 순간을 놓치지 않게 지도가 손가락을 잡는다
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // 이미 뗀 손가락이면 잡을 수 없다 — window 수신기가 그대로 받는다
        }
        const at = { x: event.clientX, y: event.clientY };
        const press: Press = { pointerId: event.pointerId, start: at, at, origin: at, aimedAt: at, phase: 'waiting', driver: null, timer: undefined };
        pressRef.current = press;
        press.timer = window.setTimeout(() => {
            if (pressRef.current === press && press.phase === 'waiting') follow(press);
        }, BALANCE.FIELD_ROAD_PRESS_MS);
        listen(press);
    }, [follow, lift, listen]);

    useFieldRoadKeys({
        accepts, road: options.map.road, drive: options.drive, release: options.release, letterKeys: options.letterKeys,
        choosingRoute: options.choosingRoute, onBump: options.onBump,
    });
    const isPointerClick = useCallback((event: { readonly detail: number; readonly timeStamp: number }) => (
        event.detail > 0 && event.timeStamp - lastPointerUpRef.current < POINTER_CLICK_WINDOW_MS
    ), []);

    return { onPointerDown, isPointerClick, goal: goal === standing ? null : goal };
}
