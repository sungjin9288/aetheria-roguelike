import { getFieldRoadPalette, type FieldRoadColor, type FieldRoadPalette } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import { getFieldRoadBiomePropSprite, getFieldRoadTufts } from './fieldRoadBiomeSprites';
import { getFieldRoadLandmarkSprite } from './fieldRoadLandmarks';
import {
    DIRT, createCanvas, dirtKey, fbm, groundKey, lattice, paintGroundDetail, paintShadow, stamp,
    type Canvas, type FieldRoadPixels,
} from './fieldRoadPaint';
import { bayer, type FieldRoadSprite } from './fieldRoadSprites';
import { createDomainRandom, type RandomSource } from './seededRandom';

/**
 * 2026-12 전투 무대의 땅 — 지도(`fieldRoadPaint`)와 같은 화가 · 팔레트 · 조각으로 옆에서 본 싸움터를 칠한다. 걷던 그 숲에 두 배로 다가간 그림이다.
 * 뒤에서 앞으로: 나무 줄이 겹겹이(멀수록 작고 어둡다) → 넓은 흙길(발이 닿는 바닥선) → 맨 앞의 풀 · 돌(발을 살짝 가린다, 따로 한 장).
 * 배치는 지도 씨앗 · 지역의 도메인 난수다 — 같은 지도에서 만나면 같은 자리이고, 게임 난수를 쓰지 않는다. 단위는 모두 칸(무대의 화소)이다.
 */
export interface StageSceneInput {
    biome: FieldBiome;
    seed: number;
    /** 가로 칸 수 */
    width: number;
    /** 무대의 가운데가 놓이는 칸 — 두 사람이 서는 빈터가 여기를 중심으로 열린다 */
    center: number;
    /** 바닥선 위 · 아래의 칸 수 */
    above: number;
    below: number;
    /** 땅과 나무를 한 단계 가라앉힌다(숲 조각 싸움, 설계서 L1) — 지도와 같은 색이다 */
    toned?: boolean;
}

export interface StageScene {
    back: FieldRoadPixels;
    front: FieldRoadPixels;
}

/** 바닥선에서 길의 뒤 · 앞 끝까지 */
const PATH_BEHIND = 26;
const PATH_FRONT = 15;
const PATH_FADE = 9;
const PATH_WOBBLE = 10;
/** 나무 줄 — 바닥선 위로 밑동까지의 거리 · 크기 · 그늘(0 = 제 색, 1 = 어둠) */
const TREE_ROWS: readonly { rise: number; scale: number; shade: number; step: number }[] = [
    { rise: 178, scale: 0.42, shade: 0.8, step: 15 },
    { rise: 160, scale: 0.46, shade: 0.76, step: 17 },
    { rise: 142, scale: 0.52, shade: 0.71, step: 20 },
    { rise: 124, scale: 0.58, shade: 0.65, step: 23 },
    { rise: 106, scale: 0.65, shade: 0.57, step: 27 },
    { rise: 87, scale: 0.74, shade: 0.47, step: 32 },
    { rise: 67, scale: 0.86, shade: 0.33, step: 39 },
    { rise: 45, scale: 1, shade: 0.14, step: 50 },
];
const PINE_SHARE = 0.45;
const CLEARING_BUSH_SHARE = 0.62;
const LANDMARK_CHANCE = 0.5;
/** 두 사람이 서는 가운데 — 앞줄의 큰 나무는 이 반폭 밖에만 서고, 안에는 낮은 덤불만 둔다(머리 바로 뒤의 바위 · 그루터기는 모자처럼 보인다) */
const CLEARING_HALF = 58;
const FRONT_GRASS_START = 23;
const FRONT_TUFT_GRID = 7;
const FRONT_EDGE_WOBBLE = 26;
const FRONT_SHADE_REACH = 44;
const FOOT_CLUMPS = 7;
const SHADE_STEPS = 9;

type Rgb = [number, number, number];

const mix = (color: FieldRoadColor, toward: FieldRoadColor, t: number): Rgb => [
    color[0] + (toward[0] - color[0]) * t,
    color[1] + (toward[1] - color[1]) * t,
    color[2] + (toward[2] - color[2]) * t,
];

/** 숲 깊은 곳의 색 — 바이옴의 가장 어두운 잎과 공허의 사이 */
const deepColor = (palette: FieldRoadPalette): Rgb => mix(palette.leafDeep, palette.void, 0.35);

const writePixel = (c: FieldRoadPixels, x: number, y: number, color: FieldRoadColor): void => {
    if (x < 0 || y < 0 || x >= c.width || y >= c.height) return;
    const i = (y * c.width + x) * 4;
    [c.data[i], c.data[i + 1], c.data[i + 2]] = color;
    c.data[i + 3] = 255;
};

/** 조각 그림을 줄여 찍는다 — 먼 나무는 작고 어둡다. 줄여도 칸은 그대로다(칸마다 원본의 한 점). */
const stampShaded = (
    c: FieldRoadPixels, palette: FieldRoadPalette, sprite: FieldRoadSprite,
    spot: { x: number; baseY: number; scale: number; shade: number; flip: boolean },
): void => {
    const w = Math.max(1, Math.round(sprite.w * spot.scale));
    const h = Math.max(1, Math.round(sprite.h * spot.scale));
    const deep = deepColor(palette);
    const x0 = spot.x - Math.floor(w / 2);
    const y0 = spot.baseY - h + 1;
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            const sx = Math.min(sprite.w - 1, Math.floor(((spot.flip ? w - 1 - x : x) + 0.5) / w * sprite.w));
            const key = sprite.px[Math.min(sprite.h - 1, Math.floor((y + 0.5) / h * sprite.h)) * sprite.w + sx];
            if (key) writePixel(c, x0 + x, y0 + y, spot.shade > 0 ? mix(palette[key], deep, spot.shade) : palette[key]);
        }
    }
};

/** 바닥 — 잔디 위에 가로로 넓은 흙길. 지도와 같은 붓질이라 색 · 결이 이어진다. */
const paintStageGround = (c: Canvas, floor: number, biome: FieldBiome): void => {
    for (let y = 0; y < c.height; y += 1) {
        for (let x = 0; x < c.width; x += 1) {
            const wobble = (fbm(x / 23, y / 17, 71) - 0.5) * PATH_WOBBLE * 2;
            const inside = Math.min(y - (floor - PATH_BEHIND) + wobble, floor + PATH_FRONT - y + wobble);
            const cover = Math.min(1, inside / PATH_FADE);
            const isDirt = cover > 0 && cover >= bayer(x, y) * 0.7 + lattice(x, y, 12) * 0.3;
            if (isDirt) c.kind[y * c.width + x] = DIRT;
            c.put(x, y, isDirt ? dirtKey(x, y, cover) : groundKey(biome, x, y));
        }
    }
};

/** 뒤로 갈수록 바닥도 그늘진다 — 단계 사이는 디더로 섞는다(매끈한 번짐은 화소 그림에서 떠 보인다). */
const shadeGround = (c: Canvas, floor: number, palette: FieldRoadPalette): void => {
    const deep = deepColor(palette);
    const start = floor - PATH_BEHIND - 4;
    for (let y = 0; y < start; y += 1) {
        const depth = Math.min(1, (start - y) / 118);
        for (let x = 0; x < c.width; x += 1) {
            const level = Math.floor(depth * SHADE_STEPS + bayer(x, y)) / SHADE_STEPS;
            const i = (y * c.width + x) * 4;
            writePixel(c, x, y, mix([c.data[i], c.data[i + 1], c.data[i + 2]], deep, Math.min(1, level) * 0.84));
        }
    }
};

const pickVariant = (rng: RandomSource): 0 | 1 => (rng() < 0.5 ? 0 : 1);

const paintTreeRows = (c: Canvas, input: StageSceneInput, palette: FieldRoadPalette, rng: RandomSource): void => {
    const center = input.center;
    const landmarkSide = rng() < LANDMARK_CHANCE ? (rng() < 0.5 ? -1 : 1) : 0;
    const landmarkVariant = pickVariant(rng);
    TREE_ROWS.forEach((row, index) => {
        const isFront = index === TREE_ROWS.length - 1;
        const offset = Math.floor(rng() * row.step);
        const baseY = input.above - row.rise;
        const spots: Parameters<typeof stampShaded>[3][] = [];
        for (let x = offset - row.step; x < input.width + row.step; x += row.step) {
            const jitterX = Math.round((rng() - 0.5) * row.step * 0.5);
            const jitterY = Math.round((rng() - 0.5) * 6);
            spots.push({ x: x + jitterX, baseY: baseY + jitterY, scale: row.scale, shade: row.shade, flip: rng() < 0.5 });
        }
        spots.sort((a, b) => a.baseY - b.baseY);
        spots.forEach((spot) => {
            const roll = rng();
            const variant = pickVariant(rng);
            const isClearing = isFront && Math.abs(spot.x - center) < CLEARING_HALF;
            if (isClearing && roll >= CLEARING_BUSH_SHARE) return;
            const kind = isClearing ? 'bush' : roll < PINE_SHARE ? 'pine' : 'oak';
            const sprite = getFieldRoadBiomePropSprite(input.biome, kind, variant);
            if (isFront) paintShadow(c, spot.x, spot.baseY, Math.round(sprite.w * 0.4));
            stampShaded(c, palette, sprite, spot);
        });
        if (isFront && landmarkSide !== 0) {
            const sprite = getFieldRoadLandmarkSprite(input.biome, landmarkVariant);
            const x = center + landmarkSide * (CLEARING_HALF + 22);
            paintShadow(c, x, baseY + 7, Math.round(sprite.w * 0.4));
            stampShaded(c, palette, sprite, { x, baseY: baseY + 7, scale: 1, shade: 0.06, flip: landmarkSide > 0 });
        }
    });
};

/** 아래로 갈수록 앞의 풀숲이 그늘진다 — 생명 줄이 그 위에서 읽힌다. */
const shadeFront = (c: Canvas, floor: number, palette: FieldRoadPalette): void => {
    const deep = deepColor(palette);
    for (let y = floor + FRONT_GRASS_START; y < c.height; y += 1) {
        const depth = Math.min(1, (y - floor - FRONT_GRASS_START) / FRONT_SHADE_REACH);
        for (let x = 0; x < c.width; x += 1) {
            const i = (y * c.width + x) * 4;
            if (c.data[i + 3] === 0) continue;
            const level = Math.floor(depth * SHADE_STEPS + bayer(x, y)) / SHADE_STEPS;
            writePixel(c, x, y, mix([c.data[i], c.data[i + 1], c.data[i + 2]], deep, Math.min(1, level) * 0.72));
        }
    }
};

/** 맨 앞 — 발등을 살짝 가리는 포기 몇 개와 아래쪽 풀숲 · 돌. 비어 있는 곳은 투명하다. */
const paintFront = (input: StageSceneInput, palette: FieldRoadPalette, rng: RandomSource): FieldRoadPixels => {
    const floor = input.above;
    const c = createCanvas(input.width, floor + input.below, palette);
    const tufts = getFieldRoadTufts(input.biome);
    const tuftAt = (x: number, y: number) => {
        const tuft = tufts[rng() < 0.5 ? 0 : 1];
        stamp(c, tuft, x - Math.floor(tuft.w / 2), y - tuft.h + 1, rng() < 0.5);
    };
    for (let i = 0; i < FOOT_CLUMPS; i += 1) {
        const x = Math.round(((i + rng()) / FOOT_CLUMPS) * input.width);
        const y = floor + 4 + Math.floor(rng() * 14);
        const clump = 1 + Math.floor(rng() * 4);
        for (let k = 0; k < clump; k += 1) tuftAt(x + k * 6, y + Math.floor(rng() * 3));
    }
    for (let y = floor + FRONT_GRASS_START; y < c.height + 8; y += FRONT_TUFT_GRID - 2) {
        for (let x = -4; x < input.width + 4; x += FRONT_TUFT_GRID) {
            const edge = (fbm(x / 27, 3, 83) - 0.5) * FRONT_EDGE_WOBBLE;
            if (y < floor + FRONT_GRASS_START + 6 + edge) continue;
            tuftAt(x + Math.floor(rng() * 4), y + Math.floor(rng() * 3));
        }
    }
    [-1, 1].forEach((side) => {
        const sprite = getFieldRoadBiomePropSprite(input.biome, rng() < 0.55 ? 'rock' : 'bush', pickVariant(rng));
        const x = Math.round(input.center + side * (70 + rng() * 16));
        stampShaded(c, palette, sprite, { x, baseY: floor + 42 + Math.floor(rng() * 8), scale: 1, shade: 0, flip: side > 0 });
    });
    shadeFront(c, floor, palette);
    return { width: c.width, height: c.height, data: c.data };
};

/** 무대의 땅 두 장 — 뒤(바닥 · 나무)와 앞(풀 · 돌). 같은 입력이면 같은 그림이다. */
export const paintCombatStageScene = (input: StageSceneInput): StageScene => {
    const palette = getFieldRoadPalette(input.biome, input.toned);
    const rng = createDomainRandom(input.seed, 'combat-stage', input.biome);
    const c = createCanvas(input.width, input.above + input.below, palette);
    paintStageGround(c, input.above, input.biome);
    paintGroundDetail(c, input.biome);
    shadeGround(c, input.above, palette);
    paintTreeRows(c, input, palette, rng);
    return { back: { width: c.width, height: c.height, data: c.data }, front: paintFront(input, palette, rng) };
};
