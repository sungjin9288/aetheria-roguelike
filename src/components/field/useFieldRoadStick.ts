import { useCallback, useRef, type RefObject } from 'react';
import { BALANCE } from '../../data/constants';

/** 화면의 한 자리(px) */
export interface ScreenPoint {
    readonly x: number;
    readonly y: number;
}

export interface FieldRoadStick {
    stickRef: RefObject<HTMLDivElement | null>;
    /** 누른 자리에 고리를, 손가락 쪽에 손잡이를 놓는다 */
    show: (origin: ScreenPoint, finger: ScreenPoint) => void;
    hide: () => void;
}

/**
 * 조이스틱 그림(2026-12-26, FREE_WALK_PLAN §3) — 누른 자리에 떠오르는 고리와 손잡이. 손가락이 움직일 때마다 바뀌므로 React를 거치지 않고 자리만
 * 곧바로 쓴다. 화면을 나누는 고정 조작부가 아니라 미는 동안만 있다.
 */
export function useFieldRoadStick(): FieldRoadStick {
    const stickRef = useRef<HTMLDivElement>(null);
    const show = useCallback((origin: ScreenPoint, finger: ScreenPoint) => {
        const stick = stickRef.current;
        const box = stick?.parentElement?.getBoundingClientRect();
        if (!stick || !box) return;
        const [dx, dy] = [finger.x - origin.x, finger.y - origin.y];
        const reach = Math.max(1, Math.hypot(dx, dy) / BALANCE.FIELD_ROAD_STICK_RADIUS_PX);
        stick.style.setProperty('--ae-stick-x', `${origin.x - box.left}px`);
        stick.style.setProperty('--ae-stick-y', `${origin.y - box.top}px`);
        stick.style.setProperty('--ae-stick-knob-x', `${dx / reach}px`);
        stick.style.setProperty('--ae-stick-knob-y', `${dy / reach}px`);
        stick.dataset.stick = 'on';
    }, []);
    const hide = useCallback(() => {
        if (stickRef.current) stickRef.current.dataset.stick = 'off';
    }, []);
    return { stickRef, show, hide };
}
