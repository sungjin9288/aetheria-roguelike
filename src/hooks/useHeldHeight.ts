import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * 칸의 높이를 붙잡는다 — `live`인 동안의 높이를 기억했다가 `hold`인 동안 그대로 쓴다(넘치는 위쪽은 잘린다).
 * 처치 순간 조작판이 먼저 대기 화면으로 바뀌어 높이가 달라지면 위의 무대가 그만큼 늘거나 줄고, 쓰러지는 적과 주인공이 함께 튄다.
 */
export const useHeldHeight = (live: boolean, hold: boolean): RefObject<HTMLDivElement | null> => {
    const ref = useRef<HTMLDivElement | null>(null);
    const height = useRef(0);
    useLayoutEffect(() => {
        const node = ref.current;
        if (!node) return;
        const held = hold && height.current > 0;
        node.style.height = held ? `${height.current}px` : '';
        node.style.overflow = held ? 'hidden' : '';
    }, [hold]);
    useEffect(() => {
        const node = ref.current;
        if (!live || !node || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(() => { height.current = node.offsetHeight; });
        observer.observe(node);
        return () => observer.disconnect();
    }, [live]);
    return ref;
};
