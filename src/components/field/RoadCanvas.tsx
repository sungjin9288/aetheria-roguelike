import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { paintFieldRoad, type FieldRoadChestMark } from '../../utils/fieldRoadPaint';
import type { FieldRoadTilemap } from '../../utils/fieldRoadScene';
import type { FieldBiome } from '../../systems/fieldBiome';

interface RoadCanvasProps {
    tilemap: FieldRoadTilemap;
    biome: FieldBiome;
    walkedKeys: readonly string[];
    chests: readonly FieldRoadChestMark[];
    /** 땅과 나무를 한 단계 가라앉힌다(숲 조각) */
    toned?: boolean;
    /** 지도 칸 밖까지 그릴 때의 자리(넓은 지도 화면의 바깥 땅) */
    style?: CSSProperties;
}

/** 길 지도 한 장(색은 지역의 바이옴 팔레트) — 잔디 · 흙길 · 풀숲 · 연못 · 나무 · 상자를 픽셀 타일로 칠한 캔버스(`utils/fieldRoadPaint.ts`). */
const RoadCanvas = ({ tilemap, biome, walkedKeys, chests, toned = false, style }: RoadCanvasProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pixels = useMemo(() => paintFieldRoad(tilemap, {
        walked: walkedKeys.flatMap((key) => (tilemap.routeCells[key] ? [tilemap.routeCells[key]] : [])),
        chests,
        biome,
        toned,
    }), [tilemap, walkedKeys, chests, biome, toned]);
    // 픽셀 버퍼(칸당 48픽셀 — 휴대폰에서 칸의 CSS 크기와 같다)를 캔버스와 같은 크기로 곧바로 옮긴다. 화면 폭 · 화소 밀도에는 CSS(`image-rendering: pixelated`)가 맞춘다.
    //   걸음마다 다시 칠한다(지나온 길) — 지도 크기의 임시 캔버스를 걸음마다 만들어 늘이던 동안 넓은 지도에서 한 걸음에 수 MB를 새로 잡았다.
    //   버퍼는 걸음마다 새로 만든 값이라 복사 없이 감싼다.
    //   화면에 나오기 전에 칠한다 — 나온 뒤에 칠하던 동안 전투에서 돌아올 때 뒤의 어두운 풍경이 한순간 번쩍였다.
    useLayoutEffect(() => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        ctx.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    }, [pixels]);
    return (
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="ae-road-scene"
            style={style}
            width={pixels.width}
            height={pixels.height}
            data-testid="field-road-scene"
            data-walked={walkedKeys.length}
        />
    );
};

export default RoadCanvas;
