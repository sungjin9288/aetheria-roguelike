import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** 무대 칸의 크기(CSS px)와 화면 배율 — 재기 전에는 390 × 844 전투의 크기로 본다(서버 렌더 · 첫 그림). */
export interface StageBox {
    width: number;
    height: number;
    dpr: number;
    /** 실제 칸을 쟀다 — 재기 전의 크기로 땅을 칠하면 곧바로 버린다 */
    measured: boolean;
}

const DEFAULT_BOX: StageBox = { width: 374, height: 520, dpr: 2, measured: false };

export const useStageBox = (): { ref: RefObject<HTMLDivElement | null>; box: StageBox } => {
    const ref = useRef<HTMLDivElement | null>(null);
    const [box, setBox] = useState<StageBox>(DEFAULT_BOX);
    useLayoutEffect(() => {
        const node = ref.current;
        if (!node) return undefined;
        const measure = () => {
            const next = { width: node.clientWidth, height: node.clientHeight, dpr: window.devicePixelRatio || 1, measured: true };
            if (next.width === 0 || next.height === 0) return;
            setBox((current) => (current.measured && current.width === next.width && current.height === next.height && current.dpr === next.dpr ? current : next));
        };
        measure();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    return { ref, box };
};
