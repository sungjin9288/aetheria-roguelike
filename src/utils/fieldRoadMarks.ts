import { getFieldRoadPalette, type FieldRoadColorKey } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import type { FieldNodeOmen } from '../types/fieldNodeMap';
import { FIELD_ROAD_TILE_PX, type FieldRoadPixels } from './fieldRoadPaint';
import { TALL_TUFTS, blank, fillRect, outline, setPx, shadeClumps, type FieldRoadSprite, ROCK, ROCK_STYLE } from './fieldRoadSprites';

/**
 * 2026-12 한 칸 걷기(STEP_WALK_ENCOUNTER_PLAN §2) — 길 위에 놓인 표식. 떠 있는 동그라미 고리 대신 조우 자리는 흔들리는 풀숲이고, 기척은
 * 그 풀숲에 놓인 물건이다: 정예 = 짐승의 뼈 · 모닥불 = 돌을 두른 불 · 사건 = 빛나는 선돌. **몬스터 종은 그리지 않는다** — 결과는 밟았을 때
 * 탐험이 정한다(원장 §202). 지도 그림(`utils/fieldRoadPaint.ts`)과 같은 밀도(칸당 48픽셀) · 같은 바이옴 팔레트다. 순수 함수이고 난수를 쓰지 않는다.
 */

/** 풀숲 두 겹 — 뒤 포기는 물건 뒤에 서고, 앞 포기(물건이 있으면 맨 아랫줄 `grassLow`만)는 물건 밑동을 가린다. 겹마다 따로 흔들린다(CSS). */
export type FieldRoadMarkLayer = 'grassBack' | 'grassFront' | 'grassLow' | 'elite' | 'campfire' | 'flame' | 'event' | 'pedestal';

const T = FIELD_ROAD_TILE_PX;

/** 포기 자리 — [왼쪽, 바닥(칸 위에서), 모양]. 칸 가운데가 봉긋하고 가장자리가 성기다. */
type Tuft = readonly [left: number, bottom: number, shape: 0 | 1];
const LOW_TUFTS: readonly Tuft[] = [[7, 42, 0], [14, 43, 1], [21, 43, 0], [28, 43, 1], [34, 42, 0], [14, 47, 0], [25, 47, 1]];
const TUFTS: Readonly<Record<'grassBack' | 'grassFront' | 'grassLow', readonly Tuft[]>> = {
    grassBack: [
        [15, 14, 0], [25, 13, 1],
        [7, 21, 1], [14, 22, 0], [21, 20, 1], [29, 21, 0], [35, 22, 1],
        [4, 28, 0], [11, 29, 1], [18, 28, 0], [25, 29, 1], [32, 28, 0], [38, 30, 1],
    ],
    grassFront: [
        [3, 35, 1], [10, 36, 0], [17, 35, 1], [24, 36, 0], [31, 35, 1], [37, 36, 0],
        ...LOW_TUFTS,
    ],
    grassLow: [[2, 35, 1], [38, 36, 0], ...LOW_TUFTS],
};

/** 짐승의 머리뼈 — 이 자리를 차지한 것이 남긴 것. 종은 말하지 않는다. */
const makeSkull = (): FieldRoadSprite => {
    const s = blank(26, 24);
    // 굽은 뿔
    [[2, 9], [2, 8], [3, 7], [3, 6], [4, 5], [5, 5]].forEach(([x, y]) => {
        fillRect(s, x, y, 2, 2, 'woodLight');
        fillRect(s, 24 - x, y, 2, 2, 'wood');
    });
    shadeClumps(s, [[13, 9, 8, 6.5, 0.24], [13, 16, 5, 5.5, 0.16]], ROCK, ROCK_STYLE);
    // 눈구멍 · 코 · 이
    fillRect(s, 7, 8, 4, 4, 'void');
    fillRect(s, 15, 8, 4, 4, 'void');
    fillRect(s, 12, 14, 2, 2, 'void');
    [9, 11, 13, 15].forEach((x) => fillRect(s, x, 19, 1, 3, 'rockGlint'));
    return outline(s);
};

const makeCampfire = (): FieldRoadSprite => {
    const s = blank(32, 18);
    // 엇걸린 장작
    for (let i = 0; i < 16; i += 1) {
        fillRect(s, 7 + i, 6 + (i >> 2), 2, 4, i % 5 === 0 ? 'trunkDark' : 'trunk');
        fillRect(s, 23 - i, 6 + (i >> 2), 2, 4, i % 5 === 0 ? 'trunkDark' : 'trunkLight');
    }
    // 두른 돌
    [[3, 11, 4], [9, 14, 4], [16, 15, 4], [23, 14, 4], [28, 11, 3]].forEach(([cx, cy, r]) => {
        shadeClumps(s, [[cx, cy, r, r * 0.75, 0.1]], ROCK, ROCK_STYLE);
    });
    return outline(s);
};

const FLAME_ROWS: readonly (readonly [y: number, half: number, core: number])[] = [
    [1, 1, 0], [2, 1, 0], [3, 2, 0], [4, 2, 0], [5, 3, 0], [6, 3, 1], [7, 4, 1], [8, 5, 1], [9, 5, 2], [10, 6, 2], [11, 6, 3], [12, 6, 3], [13, 6, 3], [14, 5, 3], [15, 4, 2],
];

const makeFlame = (): FieldRoadSprite => {
    const s = blank(16, 17);
    FLAME_ROWS.forEach(([y, half, core]) => {
        const lean = y < 6 ? 1 : 0;
        for (let x = 8 - half + lean; x < 8 + half + lean; x += 1) {
            const inside = Math.abs(x + 0.5 - 8 - lean);
            setPx(s, x, y, inside < core ? 'petalWhite' : inside < half - 1.5 ? 'goldLight' : 'gold');
        }
    });
    return s;
};

/** 빛나는 선돌 — 기울어 선 돌에 새긴 물결 자국에서 빛이 샌다(묘비로 읽히지 않게 위가 비스듬히 깎였다) */
const makeStandingStone = (): FieldRoadSprite => {
    const s = blank(24, 34);
    for (let y = 1; y < 32; y += 1) {
        const lean = Math.floor((31 - y) / 9);
        const left = 4 + lean + (y > 27 ? -1 : 0);
        const right = 17 + lean + (y > 27 ? 2 : 0);
        for (let x = left; x < right; x += 1) {
            // 왼쪽 위에서 오른쪽 아래로 깎인 꼭대기
            if (y < 8 && x - left > y * 2) continue;
            setPx(s, x, y, x < left + 3 ? 'stoneLight' : x > right - 4 ? 'rockDark' : 'stone');
        }
    }
    [[10, 11], [12, 12], [13, 14], [11, 16], [9, 18], [9, 20], [11, 22], [12, 24]].forEach(([x, y]) => fillRect(s, x, y, 2, 2, 'waterLight'));
    [[15, 11], [7, 24]].forEach(([x, y]) => fillRect(s, x, y, 2, 2, 'waterLight'));
    return outline(s);
};

/** 유물을 올려 둔 받침돌(ONE_WORLD_PLAN §4.3) — 몸통에 선돌과 같은 물결 빛이 새겨져 있다 */
const makePedestal = (): FieldRoadSprite => {
    const s = blank(36, 26);
    const slab = (y: number, left: number, width: number, height: number): void => {
        fillRect(s, left, y, width, height, 'stone');
        fillRect(s, left, y, width, 1, 'stoneLight');
        fillRect(s, left, y, 3, height, 'stoneLight');
        fillRect(s, left + width - 4, y, 4, height, 'rockDark');
    };
    slab(1, 2, 32, 5);
    slab(6, 7, 22, 13);
    slab(19, 3, 30, 5);
    [[12, 10], [14, 12], [16, 14], [18, 12], [20, 10], [22, 12]].forEach(([x, y]) => fillRect(s, x, y, 2, 2, 'waterLight'));
    return outline(s);
};

const OBJECTS: Readonly<Record<'elite' | 'campfire' | 'flame' | 'event' | 'pedestal', { sprite: FieldRoadSprite; bottom: number }>> = {
    elite: { sprite: makeSkull(), bottom: 38 },
    campfire: { sprite: makeCampfire(), bottom: 40 },
    flame: { sprite: makeFlame(), bottom: 33 },
    event: { sprite: makeStandingStone(), bottom: 40 },
    pedestal: { sprite: makePedestal(), bottom: 46 },
};

const isGrassLayer = (layer: FieldRoadMarkLayer): layer is 'grassBack' | 'grassFront' | 'grassLow' => layer in TUFTS;

/** 표식을 그리는 겹(뒤에서 앞으로) — 밟은 자리(`passed`)는 풀이 눕고 불이 꺼져 물건만 남는다 */
export const getFieldRoadMarkLayers = (omen: FieldNodeOmen | null, passed = false): readonly FieldRoadMarkLayer[] => {
    if (passed) return omen ? [omen] : [];
    if (omen === 'campfire') return ['grassBack', 'campfire', 'flame', 'grassLow'];
    return omen ? ['grassBack', omen, 'grassLow'] : ['grassBack', 'grassFront'];
};

const cache = new Map<string, FieldRoadPixels>();

/** 한 겹의 픽셀(칸 하나 크기, 빈 곳은 비침) */
export const paintFieldRoadMark = (layer: FieldRoadMarkLayer, biome: FieldBiome): FieldRoadPixels => {
    const key = `${layer}:${biome}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const palette = getFieldRoadPalette(biome);
    const data = new Uint8ClampedArray(T * T * 4);
    const put = (x: number, y: number, color: FieldRoadColorKey): void => {
        if (x < 0 || x >= T || y < 0 || y >= T) return;
        data.set([...palette[color], 255], (y * T + x) * 4);
    };
    const stamp = (sprite: FieldRoadSprite, left: number, bottom: number): void => {
        sprite.px.forEach((color, i) => {
            if (color) put(left + (i % sprite.w), bottom - sprite.h + Math.floor(i / sprite.w), color);
        });
    };
    if (isGrassLayer(layer)) TUFTS[layer].forEach(([left, bottom, shape]) => stamp(TALL_TUFTS[shape], left, bottom));
    else {
        const { sprite, bottom } = OBJECTS[layer];
        stamp(sprite, Math.round((T - sprite.w) / 2), bottom);
    }
    const pixels = { width: T, height: T, data };
    cache.set(key, pixels);
    return pixels;
};
