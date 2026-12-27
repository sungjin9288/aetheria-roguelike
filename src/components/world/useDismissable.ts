import { useEffect, useRef, type RefObject } from 'react';
import { usePlatformBackHandler } from '../../platform/platformBackRegistry';

// 기록 창(30)보다 앞이다 — 묶음이 열려 있으면 뒤로가기는 묶음부터 닫는다
const WORLD_MENU_BACK_PRIORITY = 32;

/** 지도 위의 작은 묶음 — 바깥을 누르거나 Escape · 기기의 뒤로가기로 닫는다. 바깥을 누른 손가락은 그대로 지도를 걷는다. */
export function useDismissable(open: boolean, close: () => void): RefObject<HTMLDivElement | null> {
    const areaRef = useRef<HTMLDivElement>(null);
    usePlatformBackHandler(open, close, WORLD_MENU_BACK_PRIORITY);
    useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (event: PointerEvent) => {
            if (event.target instanceof Node && areaRef.current?.contains(event.target)) return;
            close();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            // 묶음 안에 있던 초점이 사라지지 않게 연 단추로 돌려준다
            areaRef.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
            close();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open, close]);
    return areaRef;
}
