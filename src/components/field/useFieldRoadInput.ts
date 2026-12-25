import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { BALANCE } from '../../data/constants';
import { isModalFocusScopeOpen } from '../../platform/modalFocus';
import { getHeldFieldDirection, isOppositeFieldDirection, type FieldStepFeedback, type FieldWalkDirection } from '../../systems/fieldTileWalk';
import { resolveFieldWalkKey } from '../../utils/keyboardShortcuts';

/**
 * 길 지도의 입력(2026-12 한 칸 걷기, STEP_WALK_ENCOUNTER_PLAN §2) — 누르기 · 밀기 · 방향키 · WASD가 모두 한 칸이다.
 * 누르고 있으면 멈칫하지 않고 이어 걷고(길이 하나로 꺾이면 길을 따라 돈다), 떼면 그 칸에서 멈춘다. 다음 노드를 밟거나 막히거나 걸을 수 없게
 * 되면(전투 · 창 · 대화상자) 누르던 입력은 **무효**다 — 뗐다가 다시 눌러야 걷는다(위험을 지나치지 않게). 방향키의 반복 입력(`repeat`)도 같다.
 * 갈림길에서는 멈추지 않는다(2026-12-25) — 방향은 손이 정하고, 노드를 밟기 전에는 언제든 되돌아간다. 거의 모든 노드의 첫 칸이 갈림길이라
 * 누르고 있어도 한 칸에서 멈췄다.
 */

/** 화살표 키를 스스로 쓰는 조작(탭 줄 · 목록 …) — 그 안에 초점이 있으면 걷지 않는다 */
const ARROW_KEY_OWNERS = '[role="tablist"], [role="tabpanel"], [role="radiogroup"], [role="listbox"], [role="menu"], [role="slider"]';

interface Press {
    readonly id: string;
    /** 지금 누르는 쪽 — 손가락은 주인공과의 자리에서, 키는 그 키에서 */
    readonly direction: () => FieldWalkDirection | null;
    /** 손가락 — 처음 누른 자리와 지금 자리(화면 px) */
    readonly start?: { readonly x: number; readonly y: number };
    at?: { x: number; y: number };
    /** waiting 짧은 누르기인지 아직 모른다 · walking 이어 걷는 중 · spent 무효(뗄 때까지) */
    phase: 'waiting' | 'walking' | 'spent';
    last: FieldWalkDirection | null;
    timer: number | undefined;
}

export interface FieldRoadInputOptions {
    /** 지금 걸을 수 있다 */
    enabled: boolean;
    step: (direction: FieldWalkDirection) => FieldStepFeedback;
    /** 다음 칸을 이어 붙일 때까지 남은 시간 */
    nextStepIn: () => number;
    /** 지금 칸에서 갈 수 있는 방향 */
    open: readonly FieldWalkDirection[];
    /** 화면의 한 자리 → 주인공 기준 방향(주인공 칸이면 null) */
    directionAt: (clientX: number, clientY: number) => FieldWalkDirection | null;
    /** 민 거리(화면 px) → 방향 */
    directionOf: (dx: number, dy: number) => FieldWalkDirection | null;
    /** 설정의 한 글자 단축키 — 끄면 WASD로 걷지 않는다(방향키는 글자가 아니라 언제나 걷는다) */
    letterKeys: boolean;
    onBump: (direction: FieldWalkDirection) => void;
}

export interface FieldRoadInput {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    /** 방금 손가락 · 마우스로 누른 클릭인가 — 그 누르기는 이미 한 칸 걸었다 */
    isPointerClick: (event: { readonly detail: number; readonly timeStamp: number }) => boolean;
}

// 뗀 뒤 이 안에 온 클릭은 그 누르기의 클릭이다
const POINTER_CLICK_WINDOW_MS = 700;
// 도착을 알리는 중처럼 곧 풀릴 일을 기다릴 때 다시 묻는 간격(그림 한 장)
const RETRY_MS = 16;
/** 화면 읽기(VoiceOver · TalkBack)가 고른 것을 누르며 보내는 가짜 손가락 — 한 칸 걷기가 아니라 그 단추의 클릭이다 */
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
    const pressRef = useRef<Press | null>(null);
    const releaseListenersRef = useRef<(() => void) | null>(null);
    const lastPointerUpRef = useRef(-Infinity);
    const assistivePointerRef = useRef<number | null>(null);

    const spend = useCallback(() => {
        const press = pressRef.current;
        if (!press) return;
        window.clearTimeout(press.timer);
        press.phase = 'spent';
    }, []);
    const release = useCallback(() => {
        spend();
        pressRef.current = null;
        releaseListenersRef.current?.();
        releaseListenersRef.current = null;
    }, [spend]);

    const walk = useCallback((direction: FieldWalkDirection): FieldStepFeedback => {
        const feedback = optionsRef.current.step(direction);
        if (feedback === 'blocked') optionsRef.current.onBump(direction);
        return feedback;
    }, []);

    /** 이어 걷기의 한 칸 — 걸었으면 다음 칸을 예약하고, 멈추는 자리면 누르던 입력을 버린다 */
    const continueWalk = useCallback((press: Press) => {
        const again = (): void => {
            if (pressRef.current !== press || press.phase === 'spent') return;
            const held = press.direction();
            // 주인공이 손가락 자리에 닿았거나 지나쳤다 — 앞뒤로 왔다 갔다 하지 않고 선다
            if (!held || (press.last && isOppositeFieldDirection(press.last, held))) {
                spend();
                return;
            }
            press.phase = 'walking';
            const direction = getHeldFieldDirection(held, press.last, optionsRef.current.open);
            const feedback = walk(direction);
            if (feedback === 'walk') press.last = direction;
            else if (feedback !== 'busy') {
                spend();
                return;
            }
            press.timer = window.setTimeout(again, Math.max(feedback === 'busy' ? RETRY_MS : 0, optionsRef.current.nextStepIn()));
        };
        again();
    }, [spend, walk]);

    // 걸을 수 없게 되면(전투 · 처리할 일 · 덮은 창) 누르던 입력은 무효다 — 다시 걸을 수 있게 돼도 뗐다가 눌러야 한다
    const { enabled } = options;
    useEffect(() => {
        if (!enabled) spend();
    }, [enabled, spend]);
    useEffect(() => {
        const drop = () => {
            if (document.visibilityState === 'hidden') release();
        };
        // 뗀 때는 누르기가 도중에 무효가 돼도(키를 누름 · 창이 바뀜) 적는다 — 빠뜨리면 뒤따르는 클릭을 키보드 클릭으로 읽어 그 노드까지 걸어간다
        const onAnyUp = (up: PointerEvent) => {
            if (assistivePointerRef.current === up.pointerId) assistivePointerRef.current = null;
            else lastPointerUpRef.current = up.timeStamp;
        };
        window.addEventListener('pointerup', onAnyUp, true);
        window.addEventListener('blur', release);
        document.addEventListener('visibilitychange', drop);
        return () => {
            window.removeEventListener('pointerup', onAnyUp, true);
            window.removeEventListener('blur', release);
            document.removeEventListener('visibilitychange', drop);
            release();
        };
    }, [release]);

    const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const { enabled: canPress } = optionsRef.current;
        assistivePointerRef.current = isAssistivePointer(event, navigator.userAgent) ? event.pointerId : null;
        if (assistivePointerRef.current !== null) return;
        if (!event.isPrimary || event.button !== 0 || !canPress || isModalFocusScopeOpen()) return;
        release();
        // 누른 화살표 단추가 걷는 동안 사라져도 떼는 순간을 놓치지 않게 지도가 손가락을 잡는다
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // 이미 뗀 손가락이면 잡을 수 없다 — 아래 window 수신기가 그대로 받는다
        }
        const id = `pointer:${event.pointerId}`;
        const start = { x: event.clientX, y: event.clientY };
        const press: Press = {
            id, start, at: start, phase: 'waiting', last: null, timer: undefined,
            direction: () => (press.at ? optionsRef.current.directionAt(press.at.x, press.at.y) : null),
        };
        pressRef.current = press;
        // 떼기를 기다리지 않고 첫 칸을 걷는다 — 미는 중이거나 주인공을 누른 손가락은 그대로 지켜본다(밀기일 수 있다)
        press.timer = window.setTimeout(() => {
            const moved = press.at ? Math.hypot(press.at.x - start.x, press.at.y - start.y) : 0;
            if (press.phase === 'waiting' && moved < BALANCE.FIELD_ROAD_PRESS_SLOP_PX && press.direction()) continueWalk(press);
        }, BALANCE.FIELD_ROAD_PRESS_MS);

        const isMine = (other: PointerEvent) => `pointer:${other.pointerId}` === id;
        const onMove = (move: PointerEvent) => {
            if (!isMine(move)) return;
            press.at = { x: move.clientX, y: move.clientY };
            if (press.phase !== 'waiting') return;
            const dx = move.clientX - start.x;
            const dy = move.clientY - start.y;
            if (Math.hypot(dx, dy) < BALANCE.FIELD_ROAD_SWIPE_MIN_PX) return;
            // 밀기 한 번에 한 칸 — 손가락을 떼지 않아도 더 걷지 않는다
            spend();
            const direction = optionsRef.current.directionOf(dx, dy);
            if (direction) walk(direction);
        };
        const onUp = (up: PointerEvent) => {
            if (!isMine(up)) return;
            const tapped = press.phase === 'waiting';
            release();
            if (!tapped) return;
            const direction = optionsRef.current.directionAt(up.clientX, up.clientY);
            if (direction) walk(direction);
        };
        const onCancel = (cancel: PointerEvent) => {
            if (isMine(cancel)) release();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        releaseListenersRef.current = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
        };
    }, [continueWalk, release, spend, walk]);

    useEffect(() => {
        const read = (event: KeyboardEvent) => {
            const target = event.target instanceof HTMLElement ? event.target : null;
            const command = resolveFieldWalkKey({
                key: event.key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
                isComposing: event.isComposing, targetTagName: target?.tagName, targetIsContentEditable: target?.isContentEditable,
            }, { modalOpen: isModalFocusScopeOpen(), shortcutsEnabled: optionsRef.current.letterKeys });
            return command && { ...command, target };
        };
        const keyId = (event: KeyboardEvent): string => `key:${event.code || event.key}`;
        const isHeld = (event: KeyboardEvent): boolean => pressRef.current?.id === keyId(event);
        const press = (event: KeyboardEvent, direction: FieldWalkDirection) => {
            event.preventDefault();
            // 누르고 있는 키의 반복 입력은 쓰지 않는다 — 이어 걷기는 아래 박자가 맡고, 멈춘 뒤에는 뗐다가 다시 눌러야 한다
            //   (반복이 아닌 같은 키는 떼는 신호를 놓친 것이다 — 새로 누른 것으로 받는다)
            if (event.repeat || !optionsRef.current.enabled) return;
            release();
            const held: Press = { id: keyId(event), phase: 'waiting', last: null, timer: undefined, direction: () => direction };
            pressRef.current = held;
            continueWalk(held);
        };
        // WASD는 먼저 받는다 — W는 빠른 칸 단축키이기도 해서, 지도에서 걷는 동안 한 걸음마다 물약을 쓰지 않게 여기서 끝낸다
        const onLetter = (event: KeyboardEvent) => {
            // macOS는 Cmd를 누른 동안 다른 키를 떼도 알리지 않는다 — 누르던 키를 여기서 놓는다
            if (event.key === 'Meta' && pressRef.current?.id.startsWith('key:')) release();
            const command = read(event);
            if (command?.source !== 'letter') return;
            event.stopImmediatePropagation();
            press(event, command.direction);
        };
        const onArrow = (event: KeyboardEvent) => {
            const command = read(event);
            if (command?.source !== 'arrow' || event.defaultPrevented || command.target?.closest(ARROW_KEY_OWNERS)) return;
            // 걸을 수 없는 동안(꼭대기 마당 카드 · 자동 걷기)의 방향키는 화면을 굴리는 키다 — 걷다가 누르고 있던 키만 계속 막는다
            if (!optionsRef.current.enabled && !isHeld(event)) return;
            press(event, command.direction);
        };
        const onKeyUp = (event: KeyboardEvent) => {
            if (isHeld(event)) release();
        };
        window.addEventListener('keydown', onLetter, true);
        document.addEventListener('keydown', onArrow);
        window.addEventListener('keyup', onKeyUp, true);
        return () => {
            window.removeEventListener('keydown', onLetter, true);
            document.removeEventListener('keydown', onArrow);
            window.removeEventListener('keyup', onKeyUp, true);
        };
    }, [continueWalk, release, spend, walk]);

    const isPointerClick = useCallback((event: { readonly detail: number; readonly timeStamp: number }) => (
        event.detail > 0 && event.timeStamp - lastPointerUpRef.current < POINTER_CLICK_WINDOW_MS
    ), []);

    return { onPointerDown, isPointerClick };
}
