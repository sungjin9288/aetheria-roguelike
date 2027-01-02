import { getFieldRoadPalette, type FieldRoadColorKey } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import type { FieldNodeOmen } from '../types/fieldNodeMap';
import type { FieldRoadSpur } from '../types/fieldRoad';
import { LAND_OBJECTS, type LandMarkLayer } from './fieldRoadLandSprites';
import { FIELD_ROAD_TILE_PX, type FieldRoadPixels } from './fieldRoadPaint';
import { getFieldRoadPillarSprite } from './fieldRoadPillar';
import { getFieldRoadTufts } from './fieldRoadBiomeSprites';
import { blank, fillRect, outline, setPx, shadeClumps, type FieldRoadSprite, LEAF, LEAF_STYLE, ROCK, ROCK_STYLE } from './fieldRoadSprites';

/**
 * 길 위에 놓인 표식 — 모닥불(돌을 두른 불) · 사건(빛나는 선돌) · 숲 조각의 제단(제국 돌기둥, 쓴 제단은 빛이 꺼진다). 몬스터가 있는 자리(조우 · 정예의
 * 기척 · 무리)는 그리지 않는다 — 걷다가 만난다(2026-12-29 소유자 결정, WILD_WALK_PLAN §1). 지도 그림(`utils/fieldRoadPaint.ts`)과 같은
 * 밀도(칸당 48픽셀) · 같은 바이옴 팔레트다. 순수 함수이고 난수를 쓰지 않는다.
 */

/** 물건 뒤 · 앞의 풀 — 앞 포기는 물건 밑동을 가리는 맨 아랫줄만이다. 겹마다 따로 흔들린다(CSS). */
export type FieldRoadMarkLayer = 'grassBack' | 'grassLow' | 'campfire' | 'flame' | 'event' | 'pedestal' | 'altar' | 'altarSpent' | 'torch' | 'torchFlame' | 'thicket' | 'boulder' | 'web' | 'snowWall' | 'pool' | 'poolIce' | 'cache' | LandMarkLayer;

const T = FIELD_ROAD_TILE_PX;

/** 포기 자리 — [왼쪽, 바닥(칸 위에서), 모양]. 칸 가운데가 봉긋하고 가장자리가 성기다. */
type Tuft = readonly [left: number, bottom: number, shape: 0 | 1];
const LOW_TUFTS: readonly Tuft[] = [[7, 42, 0], [14, 43, 1], [21, 43, 0], [28, 43, 1], [34, 42, 0], [14, 47, 0], [25, 47, 1]];
const TUFTS: Readonly<Record<'grassBack' | 'grassLow', readonly Tuft[]>> = {
    grassBack: [
        [15, 14, 0], [25, 13, 1],
        [7, 21, 1], [14, 22, 0], [21, 20, 1], [29, 21, 0], [35, 22, 1],
        [4, 28, 0], [11, 29, 1], [18, 28, 0], [25, 29, 1], [32, 28, 0], [38, 30, 1],
    ],
    grassLow: [[2, 35, 1], [38, 36, 0], ...LOW_TUFTS],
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

/** 횃불대 — 박아 세운 나무 기둥과 쇠테 두른 불그릇. 불은 따로 한 겹이다(`torchFlame`) */
const makeTorchStand = (): FieldRoadSprite => {
    const s = blank(16, 38);
    fillRect(s, 6, 12, 4, 23, 'wood');
    fillRect(s, 6, 12, 1, 23, 'woodLight');
    fillRect(s, 9, 12, 1, 23, 'woodDark');
    fillRect(s, 5, 22, 6, 2, 'rockDark');
    fillRect(s, 3, 6, 10, 5, 'rockDark');
    fillRect(s, 3, 6, 10, 1, 'rockLight');
    fillRect(s, 3, 7, 2, 4, 'rockMid');
    fillRect(s, 5, 11, 6, 2, 'rockDeep');
    // 밑동을 괸 돌
    fillRect(s, 3, 33, 5, 4, 'stone');
    fillRect(s, 3, 33, 5, 1, 'stoneLight');
    fillRect(s, 9, 34, 5, 3, 'rockDark');
    return outline(s);
};

/** 샛길을 막은 덤불 — 길가의 덤불보다 크고 가시 줄기가 엇갈린다(COMPANION_LOOP_SPEC §3) */
const makeThicket = (): FieldRoadSprite => {
    const s = blank(44, 40);
    shadeClumps(s, [[12, 26, 11, 11, 0.02], [32, 25, 11, 12, 0], [22, 15, 13, 12, 0.08], [22, 30, 13, 9, -0.04]], LEAF, LEAF_STYLE);
    for (let i = 0; i < 26; i += 1) {
        fillRect(s, 8 + i, 32 - Math.round(i * 0.72), 2, 2, i % 6 === 0 ? 'woodLight' : 'woodDark');
        fillRect(s, 36 - i, 33 - Math.round(i * 0.6), 2, 2, i % 6 === 3 ? 'woodLight' : 'wood');
    }
    return outline(s);
};

/** 샛길을 막은 바위 — 칸을 꽉 채운다 */
const makeBoulder = (): FieldRoadSprite => {
    const s = blank(44, 38);
    shadeClumps(s, [[21, 21, 19, 16, 0.02], [32, 26, 11, 10, -0.06], [13, 14, 10, 9, 0.12]], ROCK, ROCK_STYLE);
    [[19, 12], [20, 14], [22, 16], [22, 18], [24, 20], [23, 22]].forEach(([x, y]) => fillRect(s, x, y, 2, 2, 'rockDeep'));
    return outline(s);
};

/** 샛길을 막은 거미줄 — 말뚝 둘 사이에 걸려 있다. 줄은 성기어 너머의 땅이 비친다 */
const makeWeb = (): FieldRoadSprite => {
    const s = blank(46, 42);
    const [cx, cy] = [22, 19];
    const line = (x0: number, y0: number, x1: number, y1: number, color: FieldRoadColorKey): void => {
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
        for (let i = 0; i <= steps; i += 1) setPx(s, Math.round(x0 + ((x1 - x0) * i) / steps), Math.round(y0 + ((y1 - y0) * i) / steps), color);
    };
    const anchors: readonly (readonly [number, number])[] = [[5, 4], [22, 2], [40, 4], [41, 20], [40, 35], [22, 37], [5, 35], [4, 20]];
    [0.34, 0.62, 0.88].forEach((ratio) => anchors.forEach(([x, y], i) => {
        const [nx, ny] = anchors[(i + 1) % anchors.length];
        line(Math.round(cx + (x - cx) * ratio), Math.round(cy + (y - cy) * ratio), Math.round(cx + (nx - cx) * ratio), Math.round(cy + (ny - cy) * ratio), 'rockLight');
    }));
    anchors.forEach(([x, y]) => line(cx, cy, x, y, 'petalWhite'));
    [2, 40].forEach((x) => {
        fillRect(s, x, 3, 4, 38, 'wood');
        fillRect(s, x, 3, 1, 38, 'woodLight');
        fillRect(s, x + 3, 3, 1, 38, 'woodDark');
    });
    fillRect(s, cx - 1, cy - 1, 3, 3, 'petalWhite');
    return s;
};

/** 설원에서는 거미줄 대신 굳은 눈벽이 막는다 */
const makeSnowWall = (): FieldRoadSprite => {
    const s = blank(46, 38);
    shadeClumps(s, [[14, 22, 13, 14, 0.04], [32, 22, 13, 14, 0], [23, 13, 14, 11, 0.12], [23, 29, 18, 8, -0.08]], ['waterShallow', 'rockLight', 'rockGlint', 'petalWhite', 'petalWhite'], ROCK_STYLE);
    [[9, 24], [27, 19], [35, 28], [18, 31]].forEach(([x, y]) => { fillRect(s, x, y, 5, 1, 'waterLight'); fillRect(s, x + 2, y + 1, 4, 1, 'waterShallow'); });
    return outline(s);
};

/** 샛길을 막은 웅덩이 — 화염 지대에서는 용암이다(팔레트의 `water*`). 얼면 서리 낀 판이 된다 */
const makePool = (frozen: boolean): FieldRoadSprite => {
    const s = blank(48, 42);
    for (let y = 0; y < 42; y += 1) {
        for (let x = 0; x < 48; x += 1) {
            const wobble = ((x * 7 + y * 13) % 5) * 0.008;
            const d = ((x - 23.5) / 24) ** 2 + ((y - 20.5) / 20.5) ** 2 + wobble;
            if (d > 1) continue;
            const rim = frozen ? 'rockMid' : 'shore';
            setPx(s, x, y, d > 0.86 ? rim : frozen ? (d > 0.72 ? 'rockLight' : 'rockGlint') : d > 0.7 ? 'waterShallow' : d > 0.34 ? 'water' : 'waterDeep');
        }
    }
    if (frozen) {
        [[12, 14], [13, 15], [14, 16], [15, 16], [16, 17], [17, 18], [18, 18], [29, 24], [30, 25], [31, 25], [32, 26], [33, 27], [30, 23], [31, 22], [32, 21]].forEach(([x, y]) => setPx(s, x, y, 'rockMid'));
        fillRect(s, 26, 10, 7, 1, 'petalWhite');
        fillRect(s, 12, 28, 8, 1, 'petalWhite');
    } else [[14, 13, 8], [27, 17, 9], [17, 26, 10], [32, 28, 5]].forEach(([x, y, w]) => fillRect(s, x, y, w, 1, 'waterLight'));
    return s;
};

/** 샛길 끝에 놓인 낡은 짐 보따리 */
const makeCache = (): FieldRoadSprite => {
    const s = blank(26, 20);
    shadeClumps(s, [[13, 12, 11, 7, 0.05]], ['woodDark', 'trunkDark', 'trunk', 'trunkLight', 'woodLight'], ROCK_STYLE);
    fillRect(s, 11, 2, 5, 5, 'trunkLight');
    fillRect(s, 10, 6, 7, 2, 'gold');
    fillRect(s, 20, 13, 2, 2, 'goldLight');
    return outline(s);
};

const OBJECTS: Readonly<Record<'campfire' | 'flame' | 'event' | 'pedestal' | 'torch' | 'torchFlame' | 'thicket' | 'boulder' | 'web' | 'snowWall' | 'pool' | 'poolIce' | 'cache' | LandMarkLayer, { sprite: FieldRoadSprite; bottom: number }>> = {
    campfire: { sprite: makeCampfire(), bottom: 40 },
    flame: { sprite: makeFlame(), bottom: 33 },
    event: { sprite: makeStandingStone(), bottom: 40 },
    pedestal: { sprite: makePedestal(), bottom: 46 },
    torch: { sprite: makeTorchStand(), bottom: 44 },
    torchFlame: { sprite: makeFlame(), bottom: 14 },
    thicket: { sprite: makeThicket(), bottom: 45 },
    boulder: { sprite: makeBoulder(), bottom: 44 },
    web: { sprite: makeWeb(), bottom: 45 },
    snowWall: { sprite: makeSnowWall(), bottom: 45 },
    pool: { sprite: makePool(false), bottom: 45 },
    poolIce: { sprite: makePool(true), bottom: 45 },
    cache: { sprite: makeCache(), bottom: 36 },
    ...LAND_OBJECTS,
};

/**
 * 샛길 어귀의 그림 — 설원의 거미줄은 눈벽이다. 땅의 규칙(LAND_RULES_SPEC)은 열려도 남는 것이 있다: 문은 열린 문, 굳은 용암은 건너는 동안 판이고 무너지면
 * 용암이다. 빙판 · 외딴 칸의 어귀에는 막은 것이 없다.
 */
export const getSpurMarkLayer = ({ kind, open }: Pick<FieldRoadSpur, 'kind' | 'open'>, biome: FieldBiome): FieldRoadMarkLayer | null => {
    switch (kind) {
        case 'web': return biome === 'frost' ? 'snowWall' : 'web';
        case 'flood': return 'pool';
        case 'door': return open ? 'doorOpen' : 'door';
        case 'crust': return open ? 'crust' : 'pool';
        case 'ice':
        case 'rift': return null;
        default: return kind;
    }
};

const isGrassLayer = (layer: FieldRoadMarkLayer): layer is 'grassBack' | 'grassLow' => layer in TUFTS;

/** 표식을 그리는 겹(뒤에서 앞으로) — 밟은 자리(`passed`)는 풀이 눕고 불이 꺼져 물건만 남는다 */
export const getFieldRoadMarkLayers = (omen: Exclude<FieldNodeOmen, 'elite'>, passed = false): readonly FieldRoadMarkLayer[] => {
    if (passed) return [omen];
    return omen === 'campfire' ? ['grassBack', 'campfire', 'flame', 'grassLow'] : ['grassBack', omen, 'grassLow'];
};

/** 제단이 바닥에 닿는 줄 — 칸의 가운데 뒤쪽이라 앞에 선 주인공이 기둥을 가리지 않는다. */
const ALTAR_BOTTOM = T + 30;
/** 꺼진 제단 — 꼭대기에 떠 있던 빛(이 줄 위)이 없고, 홈의 에테르는 돌빛이다. */
const ALTAR_LIGHT_ROWS = 13;
const SPENT_COLORS: Partial<Record<FieldRoadColorKey, FieldRoadColorKey>> = { aether: 'stone', aetherLight: 'stoneLight', aetherDeep: 'rockDark' };

const cache = new Map<string, FieldRoadPixels>();

/** 한 겹의 픽셀(칸 하나 크기, 제단은 위로 한 칸 더, 빈 곳은 비침). `toned`면 풀을 지도와 함께 가라앉힌다 — 제단은 언제나 또렷하다. */
export const paintFieldRoadMark = (layer: FieldRoadMarkLayer, biome: FieldBiome, toned = false): FieldRoadPixels => {
    const key = `${layer}:${biome}:${toned}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const isAltar = layer === 'altar' || layer === 'altarSpent';
    const palette = getFieldRoadPalette(biome, toned);
    const height = isAltar ? T * 2 : T;
    const data = new Uint8ClampedArray(T * height * 4);
    const put = (x: number, y: number, color: FieldRoadColorKey): void => {
        if (x < 0 || x >= T || y < 0 || y >= height) return;
        data.set([...palette[color], 255], (y * T + x) * 4);
    };
    const stamp = (sprite: FieldRoadSprite, left: number, bottom: number): void => {
        sprite.px.forEach((color, i) => {
            if (color) put(left + (i % sprite.w), bottom - sprite.h + Math.floor(i / sprite.w), color);
        });
    };
    if (isAltar) {
        const pillar = getFieldRoadPillarSprite();
        const spent = layer === 'altarSpent';
        const px = spent ? pillar.px.map((color, i) => (i < ALTAR_LIGHT_ROWS * pillar.w || !color ? null : SPENT_COLORS[color] ?? color)) : pillar.px;
        stamp({ ...pillar, px }, Math.round((T - pillar.w) / 2), ALTAR_BOTTOM);
    } else if (isGrassLayer(layer)) TUFTS[layer].forEach(([left, bottom, shape]) => stamp(getFieldRoadTufts(biome)[shape], left, bottom));
    else {
        const { sprite, bottom } = OBJECTS[layer];
        stamp(sprite, Math.round((T - sprite.w) / 2), bottom);
    }
    const pixels = { width: T, height, data };
    cache.set(key, pixels);
    return pixels;
};
