import { useEffect, useRef } from 'react';
import { isModalFocusScopeOpen } from '../../platform/modalFocus';
import { toFieldSteerVector } from '../../systems/fieldSteer';
import type { FieldWalkDirection } from '../../systems/fieldTileWalk';
import { createStickDriver, type FieldStickDriver, type FieldWalkDriver } from '../../systems/fieldWalkDrivers';
import type { FieldRoadLayout } from '../../types/fieldRoad';
import { resolveFieldWalkKey } from '../../utils/keyboardShortcuts';

/**
 * 길 지도의 방향키 · WASD(2026-12-26, FREE_WALK_PLAN §3) — 조이스틱과 같은 걷기다. 누르고 있는 키들을 더한 쪽으로 밀고(두 키면 대각선), 다 떼면 선다.
 * 전투 · 창이 열려 무효가 된 키는 뗐다가 다시 눌러야 한다 — 누르고 있는 키의 반복 입력(`repeat`)은 쓰지 않는다.
 */

/** 화살표 키를 스스로 쓰는 조작(탭 줄 · 목록 · 꼭대기 마당의 고르기 …) — 그 안에 초점이 있으면 걷지 않는다 */
const ARROW_KEY_OWNERS = '[role="tablist"], [role="tabpanel"], [role="radiogroup"], [role="listbox"], [role="menu"], [role="slider"], .ae-node-summit';

const KEY_PUSH: Readonly<Record<FieldWalkDirection, readonly [x: number, y: number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export interface FieldRoadKeysOptions {
    /** 지금 누르기를 받는다 */
    accepts: boolean;
    road: FieldRoadLayout;
    drive: (driver: FieldWalkDriver) => void;
    release: (driver?: FieldWalkDriver) => void;
    /** 설정의 한 글자 단축키 — 끄면 WASD로 걷지 않는다(방향키는 글자가 아니라 언제나 걷는다) */
    letterKeys: boolean;
    /** 이동할 곳을 고르는 중이다 — 걷는 화면이 아니므로 글자 키를 가로채지 않는다(W는 빠른 칸 2다) */
    choosingRoute: boolean;
    onBump: (direction: FieldWalkDirection) => void;
}

const keyId = (event: KeyboardEvent): string => event.code || event.key;

const readKey = (event: KeyboardEvent, letterKeys: boolean) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const command = resolveFieldWalkKey({
        key: event.key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
        isComposing: event.isComposing, targetTagName: target?.tagName, targetIsContentEditable: target?.isContentEditable,
    }, { modalOpen: isModalFocusScopeOpen(), shortcutsEnabled: letterKeys });
    return command && { ...command, target };
};

/** 누르고 있는 키들과 그 키들이 미는 조이스틱 하나 */
const createKeyStick = (read: () => FieldRoadKeysOptions) => {
    const held = new Map<string, FieldWalkDirection>();
    let driver: FieldStickDriver | null = null;
    const push = () => {
        const [x, y] = [...held.values()].reduce<[number, number]>(([sx, sy], direction) => [sx + KEY_PUSH[direction][0], sy + KEY_PUSH[direction][1]], [0, 0]);
        return toFieldSteerVector(x, y, 0);
    };
    return {
        press: (id: string, direction: FieldWalkDirection) => {
            held.set(id, direction);
            if (driver) {
                driver.aim(push());
                return;
            }
            const next = createStickDriver(() => read().road, (blocked) => read().onBump(blocked), () => {
                // 무효가 됐다 — 누르고 있던 키는 뗐다가 다시 눌러야 한다
                if (driver !== next) return;
                driver = null;
                held.clear();
            });
            driver = next;
            next.aim(push());
            read().drive(next);
        },
        lift: (id: string) => {
            if (!held.delete(id) || !driver) return;
            if (held.size > 0) {
                driver.aim(push());
                return;
            }
            const last = driver;
            driver = null;
            if (last.letGo()) read().release(last);
        },
        drop: () => {
            held.clear();
            const last = driver;
            driver = null;
            if (last) read().release(last);
        },
    };
};

export function useFieldRoadKeys(options: FieldRoadKeysOptions): void {
    const optionsRef = useRef(options);
    useEffect(() => {
        optionsRef.current = options;
    });
    useEffect(() => {
        const stick = createKeyStick(() => optionsRef.current);
        // 걸으려고 누른 뒤 아직 떼지 않은 키 — 무효가 된 뒤에도 화면을 굴리지 않게 계속 막는다
        const down = new Set<string>();
        const press = (event: KeyboardEvent, direction: FieldWalkDirection) => {
            event.preventDefault();
            // 반복이 아닌 같은 키는 떼는 신호를 놓친 것이다 — 새로 누른 것으로 받는다
            if (event.repeat || !optionsRef.current.accepts) return;
            down.add(keyId(event));
            stick.press(keyId(event), direction);
        };
        // WASD는 먼저 받는다 — W는 빠른 칸 단축키이기도 해서, 지도에서 걷는 동안 한 걸음마다 물약을 쓰지 않게 여기서 끝낸다
        const onLetter = (event: KeyboardEvent) => {
            // macOS는 Cmd를 누른 동안 다른 키를 떼도 알리지 않는다 — 누르던 키를 여기서 놓는다
            if (event.key === 'Meta') stick.drop();
            const command = readKey(event, optionsRef.current.letterKeys);
            if (command?.source !== 'letter' || optionsRef.current.choosingRoute) return;
            event.stopImmediatePropagation();
            press(event, command.direction);
        };
        const onArrow = (event: KeyboardEvent) => {
            const command = readKey(event, optionsRef.current.letterKeys);
            if (command?.source !== 'arrow' || event.defaultPrevented || command.target?.closest(ARROW_KEY_OWNERS)) return;
            // 걸을 수 없는 동안(자동 걷기)의 방향키는 화면을 굴리는 키다 — 걷다가 누르고 있던 키만 계속 막는다
            if (!optionsRef.current.accepts && !down.has(keyId(event))) return;
            press(event, command.direction);
        };
        const onKeyUp = (event: KeyboardEvent) => {
            down.delete(keyId(event));
            stick.lift(keyId(event));
        };
        const onHidden = () => {
            if (document.visibilityState === 'hidden') stick.drop();
        };
        window.addEventListener('keydown', onLetter, true);
        document.addEventListener('keydown', onArrow);
        window.addEventListener('keyup', onKeyUp, true);
        window.addEventListener('blur', stick.drop);
        document.addEventListener('visibilitychange', onHidden);
        return () => {
            window.removeEventListener('keydown', onLetter, true);
            document.removeEventListener('keydown', onArrow);
            window.removeEventListener('keyup', onKeyUp, true);
            window.removeEventListener('blur', stick.drop);
            document.removeEventListener('visibilitychange', onHidden);
            stick.drop();
        };
    }, []);
}
