import { useImperativeHandle, useLayoutEffect, useMemo, useRef, type CSSProperties, type Ref } from 'react';
import { getCaveHeroLight, type CaveLight } from '../../systems/caveTorch';
import type { RoadPoint } from '../../systems/fieldRoadMotion';
import { CAVE_CELLS_PER_TILE, getCaveLightBox, paintCaveDark, type CaveDarkBox } from '../../utils/caveDarkPaint';

export interface CaveDarkHandle {
    /** 주인공이 지금 그려진 자리(지도 왼쪽 위에서, 칸 단위) — 걷는 그림마다 부른다 */
    follow: (hero: RoadPoint) => void;
}

interface CaveDarkProps {
    ref: Ref<CaveDarkHandle>;
    /** 그리는 땅의 칸 수(바깥 땅까지) */
    width: number;
    height: number;
    /** 지도 위로 이어 그린 바깥 땅의 줄 수 */
    skirtTop: number;
    /** 움직이지 않는 빛(지도 왼쪽 위에서) */
    lights: readonly CaveLight[];
    /** 주인공 둘레에서 다 보이는 거리 */
    sight: number;
    style?: CSSProperties;
}

const union = (a: CaveDarkBox, b: CaveDarkBox): CaveDarkBox => ({
    x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
});

/**
 * 굴의 어둠(2026-12-29, LIVING_LOOP_SPEC §2) — 지도와 함께 굴러가는 캔버스 한 장이다. 걷는 동안에는 주인공의 불이 닿던 자리와 닿는 자리만 다시
 * 칠한다 — 지도 전체를 그림마다 칠하면 휴대폰에서 걸음이 끊긴다.
 */
const CaveDark = ({ ref, width, height, skirtTop, lights, sight, style }: CaveDarkProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const cols = width * CAVE_CELLS_PER_TILE;
    const rows = height * CAVE_CELLS_PER_TILE;
    const heroRef = useRef<RoadPoint | null>(null);
    const paintedRef = useRef<CaveDarkBox | null>(null);
    const sheet = useMemo(() => ({ data: new Uint8ClampedArray(cols * rows * 4), lights: lights.map((light) => ({ ...light, y: light.y + skirtTop })) }), [cols, rows, lights, skirtTop]);

    const paint = (whole: boolean): void => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        const hero = heroRef.current && getCaveHeroLight({ x: heroRef.current.x, y: heroRef.current.y + skirtTop }, sight);
        const reach = hero ? getCaveLightBox(hero, cols, rows) : null;
        const box = whole || !reach ? { x0: 0, y0: 0, x1: cols, y1: rows } : paintedRef.current ? union(paintedRef.current, reach) : reach;
        paintCaveDark(sheet.data, cols, box, hero ? [...sheet.lights, hero] : sheet.lights);
        ctx.putImageData(new ImageData(sheet.data, cols, rows), 0, 0, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
        paintedRef.current = reach;
    };
    const paintRef = useRef(paint);
    useLayoutEffect(() => {
        paintRef.current = paint;
    });
    useLayoutEffect(() => paintRef.current(true), [sheet, sight]);
    useImperativeHandle(ref, () => ({
        follow: (hero) => {
            if (heroRef.current && heroRef.current.x === hero.x && heroRef.current.y === hero.y) return;
            heroRef.current = hero;
            paintRef.current(false);
        },
    }), []);

    return <canvas ref={canvasRef} aria-hidden="true" data-testid="cave-dark" className="ae-cave-dark" style={style} width={cols} height={rows} />;
};

export default CaveDark;
