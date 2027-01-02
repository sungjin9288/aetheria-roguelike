import { useEffect, useState } from 'react';
import type { StageArtSpec } from '../utils/combatStageLayout';
import type { FieldRoadPixels } from '../utils/fieldRoadPaint';
import { eraseFlatMarks, rasterizeToGrid, type PixelGridPlan } from '../utils/pixelGrid';

/**
 * 몬스터 그림을 무대의 화소 격자로 옮긴다(`utils/pixelGrid`) — 160px 원본은 종마다 화소 크기가 달라 주인공 · 땅과 섞이지 않았다.
 * 옮긴 그림은 최근 것만 기억한다(같은 전투의 다시 그리기 · 처치 순간). 무대 높이가 바뀌어 격자가 달라지면 새 격자를 옮기는 동안
 * 같은 그림의 직전 격자를 보인다 — 적이 깜박 사라지지 않는다. 불러오지 못하면 `failed`이고 화면이 원본 그림을 그대로 보인다.
 */
const CACHE_LIMIT = 8;
const cache = new Map<string, readonly FieldRoadPixels[]>();

/** 이 격자의 그림, 아직 없으면 같은 그림(`src`)의 가장 최근 격자 — 둘 다 없으면 undefined */
export const pickStageFrames = (stored: ReadonlyMap<string, readonly FieldRoadPixels[]>, src: string, key: string): readonly FieldRoadPixels[] | undefined => (
    stored.get(key) ?? stored.get([...stored.keys()].filter((other) => other.startsWith(`${src}|`)).at(-1) ?? '')
);

const remember = (key: string, pixels: readonly FieldRoadPixels[]): void => {
    cache.delete(key);
    cache.set(key, pixels);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
};

const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(src));
    image.src = src;
});

const readPixels = (image: HTMLImageElement, width: number, height: number, left: number): FieldRoadPixels => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('canvas');
    context.imageSmoothingEnabled = false;
    context.drawImage(image, left, 0, width, height, 0, 0, width, height);
    return { width, height, data: context.getImageData(0, 0, width, height).data };
};

export interface StageMonsterPixels {
    pixels: FieldRoadPixels | null;
    failed: boolean;
}

export const useStageMonsterPixels = (spec: StageArtSpec | null, plan: PixelGridPlan, frame = 0): StageMonsterPixels => {
    const key = spec ? `${spec.src}|${plan.cols}x${plan.rows}` : '';
    const [loaded, setLoaded] = useState<{ key: string; failed: boolean }>({ key: '', failed: false });
    useEffect(() => {
        if (!spec || cache.has(key)) return undefined;
        let live = true;
        loadImage(spec.src)
            .then((image) => {
                const { width, height } = spec.art;
                // 자세마다 같은 격자 · 같은 배율로 옮긴다 — 자세가 바뀌어도 발 자리와 화소 크기가 그대로다.
                remember(key, Array.from({ length: spec.frames ?? 1 }, (_, index) => (
                    rasterizeToGrid(eraseFlatMarks(readPixels(image, width, height, index * width), spec.marks), spec.body, plan)
                )));
                if (live) setLoaded({ key, failed: false });
            })
            .catch(() => { if (live) setLoaded({ key, failed: true }); });
        return () => { live = false; };
        // 열쇠가 그림 · 격자 크기를 모두 담는다.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    const frames = spec ? pickStageFrames(cache, spec.src, key) : undefined;
    return { pixels: frames ? frames[frame] ?? frames[0] : null, failed: !spec || (loaded.key === key && loaded.failed) };
};
