import { useLayoutEffect, useRef } from 'react';
import { WORLD_MAP_CELL, paintWorldMap } from '../../utils/worldMapTerrain';

interface WorldMapGroundProps {
    /** 지도 틀의 폭(px) */
    width: number;
    lit: ReadonlySet<string>;
    open: ReadonlySet<string>;
    current: string | null;
}

/** 세계 지도의 땅 그림 — 화면에 나오기 전에 칠한다(뒤에 칠하면 어두운 바탕이 번쩍인다). 장식이다: 지역의 뜻은 그 위의 단추가 말한다. */
const WorldMapGround = ({ width, lit, open, current }: WorldMapGroundProps) => {
    const ref = useRef<HTMLCanvasElement | null>(null);
    useLayoutEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const pixels = paintWorldMap({ width: Math.ceil(width / WORLD_MAP_CELL), lit, open, current });
        canvas.width = pixels.width;
        canvas.height = pixels.height;
        canvas.style.width = `${pixels.width * WORLD_MAP_CELL}px`;
        canvas.style.height = `${pixels.height * WORLD_MAP_CELL}px`;
        canvas.getContext('2d')?.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    }, [width, lit, open, current]);
    return <canvas ref={ref} aria-hidden="true" data-testid="world-region-ground" className="ae-world-atlas-ground" />;
};

export default WorldMapGround;
