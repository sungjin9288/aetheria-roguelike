import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** 지도의 위 · 아래를 덮는 것의 높이(px, 안전 영역 포함) — 주인공이 그 사이에 서도록 초점이 비켜 간다. */
export interface WorldInsets {
    readonly top: number;
    readonly bottom: number;
}

interface MeasuredInsets {
    topRef: RefObject<HTMLDivElement | null>;
    bottomRef: RefObject<HTMLDivElement | null>;
    insets: WorldInsets;
}

/** 위 표시와 아래 아이콘(이동 중에는 갈림길 시트)의 높이를 잰다 — 글이 줄을 넘기거나 시트가 열리면 다시 잰다. */
export function useWorldInsets(): MeasuredInsets {
    const topRef = useRef<HTMLDivElement>(null);
    const bottomRef = useRef<HTMLDivElement>(null);
    const [insets, setInsets] = useState<WorldInsets>({ top: 0, bottom: 0 });
    useLayoutEffect(() => {
        const measure = () => {
            const next = { top: topRef.current?.offsetHeight ?? 0, bottom: bottomRef.current?.offsetHeight ?? 0 };
            setInsets((prev) => (prev.top === next.top && prev.bottom === next.bottom ? prev : next));
        };
        measure();
        if (typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(measure);
        [topRef.current, bottomRef.current].forEach((node) => { if (node) observer.observe(node); });
        return () => observer.disconnect();
    }, []);
    return { topRef, bottomRef, insets };
}
