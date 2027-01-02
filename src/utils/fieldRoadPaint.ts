import { getFieldRoadPalette, type FieldRoadColor, type FieldRoadColorKey, type FieldRoadPalette } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import { FIELD_ROAD_TILE_PX, hash01, type FieldRoadProp, type FieldRoadTilemap } from './fieldRoadScene';
import { fbm, lattice, valueNoise } from './fieldRoadNoise';
import { getPavingStone, pavingCover } from './fieldRoadPaving';
import { buildTrails, segDistance } from './fieldRoadTrails';
import { FIELD_ROAD_LILY_BIOMES, getFieldRoadBiomePropSprite, getFieldRoadTufts } from './fieldRoadBiomeSprites';
import { getFieldRoadLandmarkSprite } from './fieldRoadLandmarks';
import { getFieldRoadPillarSprite } from './fieldRoadPillar';
import { CHEST_CLOSED, CHEST_OPEN, bayer, type FieldRoadSprite } from './fieldRoadSprites';

/**
 * 2026-12 숲길 지도의 화가 — 타일 지도(`utils/fieldRoadScene.ts`)를 픽셀 버퍼(RGBA)로 칠한다. 캔버스 없이 도는 순수 함수라 테스트가 픽셀을 본다.
 * 바닥은 칸 단위가 아니라 지도 전체 좌표로 칠한다(칸 경계가 보이지 않는다): 잔디는 잡음 얼룩, 흙길은 길 중심선까지의 거리로 번지듯 섞이고, 연못은 둥근 물가다.
 * 순서: 바닥 → 풀잎 · 자갈 → 풀숲 포기 · 연잎 → 지나온 발자국 → 그림자 → 서 있는 것(위 → 아래, 상자 포함) → 반딧불.
 * 난수를 쓰지 않는다 — 무늬는 픽셀 좌표의 해시다.
 */

export { fbm, lattice } from './fieldRoadNoise';
export { FIELD_ROAD_TILE_PX } from './fieldRoadScene';
const T = FIELD_ROAD_TILE_PX;
// 타일 지도의 흔들림(`dx`)은 칸당 16픽셀 기준이다
const SCENE_PX_SCALE = T / 16;

export interface FieldRoadPixels {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

export interface FieldRoadChestMark {
    cell: number;
    open: boolean;
}

export interface FieldRoadPaintOptions {
    /** 지나온 오솔길(칸 목록) — 금빛 발자국을 찍는다 */
    walked?: readonly (readonly number[])[];
    chests?: readonly FieldRoadChestMark[];
    /** 지역의 바이옴 — 같은 그림을 그 바이옴의 팔레트로 칠한다. 없으면 숲. */
    biome?: FieldBiome;
    /** 땅과 나무를 한 단계 가라앉힌다(숲 조각, 설계서 L1) — 상자 · 돌 · 에테르는 그대로다 */
    toned?: boolean;
    /** 그 바이옴과 다른 땅의 색(사막 마을의 모래) — 지도 하나에 하나만 쓴다(바닥 층의 캐시가 지도 · 바이옴으로 찾는다) */
    palette?: FieldRoadPalette;
    /** 마을의 건물 — 나무 · 바위와 함께 밑동이 위에 있는 것부터 그린다(밑동 순서로 넘긴다). 길 지도에는 없다. */
    structures?: readonly FieldRoadStructure[];
}

/** 자기 색을 드는 큰 그림(마을의 건물) */
export interface FieldRoadStructure {
    sprite: FieldRoadSprite<string>;
    palette: Readonly<Record<string, FieldRoadColor>>;
    /** 밑변의 가운데(px) */
    cx: number;
    baseY: number;
    /** 바닥 그림자의 반폭(px) — 0이면 그림자가 없다 */
    shadow: number;
}

// 흙길 — 중심선에서 이 거리까지는 온전한 흙, 바깥 거리까지 잔디와 섞인다
const PATH_CORE_RADIUS = T * 0.27;
const PATH_FADE_RADIUS = T * 0.52;
// 길 · 풀숲 가장자리가 구불거리는 폭
const EDGE_WOBBLE = T * 0.24;
const TALL_RADIUS = T * 0.5;
// 연못 — 모퉁이를 이 반지름으로 굴리고, 물가는 칸 안쪽으로 이만큼 들어온다
const POND_CORNER_RADIUS = T * 0.5;
const POND_SHORE_INSET = 4;
const POND_WOBBLE = T * 0.26;
const POND_BANK_PX = 6;
const BLADE_GRID_PX = 5;
const BLADE_CHANCE = 0.2;
const GROUND_FLOWER_CHANCE = 0.012;
const PEBBLE_GRID_PX = 6;
const PEBBLE_CHANCE = 0.13;
const TUFT_GRID_PX = 7;
const LILY_CHANCE = 0.55;
// 잔디 칸에 반딧불이 앉는 확률 — 배경 그림의 반딧불 · 등불과 같은 금빛
const FIREFLY_CHANCE = 0.14;
// 서 있는 것의 밑동 — 칸 바닥에서 이만큼 위
const PROP_BASE_INSET = 3;
const CHEST_BASE_INSET = 9;

/** 픽셀이 어떤 바닥인지 — 그 위에 얹는 것(풀잎 · 자갈 · 그림자 · 발자국)이 읽는다 */
const GRASS = 0;
export const DIRT = 1;
const TALL = 2;
const WATER = 3;
const BANK = 4;
const PAVED = 5;

export interface Canvas extends FieldRoadPixels {
    kind: Uint8Array;
    put: (x: number, y: number, key: FieldRoadColorKey) => void;
    putColor: (x: number, y: number, color: FieldRoadColor) => void;
    kindAt: (x: number, y: number) => number;
}

export const createCanvas = (width: number, height: number, palette: FieldRoadPalette, from?: { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array }): Canvas => {
    const data = from ? from.data.slice() : new Uint8ClampedArray(width * height * 4);
    const kind = from ? from.kind.slice() : new Uint8Array(width * height);
    const putColor = (x: number, y: number, [r, g, b]: FieldRoadColor): void => {
        if (x < 0 || x >= width || y < 0 || y >= height) return;
        const i = (y * width + x) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
    };
    return {
        width,
        height,
        data,
        kind,
        put: (x, y, key) => putColor(x, y, palette[key]),
        putColor,
        kindAt: (x, y) => (x < 0 || x >= width || y < 0 || y >= height ? -1 : kind[y * width + x]),
    };
};

const pick = <K>(ramp: readonly K[], v: number): K => ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(v * ramp.length)))];

const GRASS_RAMP: readonly FieldRoadColorKey[] = ['grassDark', 'grassB', 'grassB', 'grassA', 'grassA', 'grassLight'];
const DIRT_RAMP: readonly FieldRoadColorKey[] = ['dirtEdge', 'dirtDark', 'dirt', 'dirt', 'dirtLight'];

/** 잔디 — 큰 얼룩과 잔 얼룩이 겹치고 경계는 디더로 섞인다 */
const grassKey = (x: number, y: number): FieldRoadColorKey => pick(
    GRASS_RAMP,
    fbm(x / 44, y / 44, 31) * 0.62 + fbm(x / 9, y / 9, 33) * 0.3 + (bayer(x, y) - 0.5) * 0.16 + 0.04,
);

const FLAG_PX = 24;

/** 실내의 바닥 — 어긋나게 깐 네모 돌. 줄눈이 어둡고 돌마다 밝기가 다르며, 몇은 깨졌다 */
const flagstoneKey = (x: number, y: number): FieldRoadColorKey => {
    const row = Math.floor(y / FLAG_PX);
    const shifted = x + (row % 2) * (FLAG_PX / 2);
    const col = Math.floor(shifted / FLAG_PX);
    const rx = shifted - col * FLAG_PX;
    const ry = y - row * FLAG_PX;
    if (rx === FLAG_PX - 1 || ry === FLAG_PX - 1) return 'grassDark';
    const tone = lattice(col, row, 81);
    if (tone < 0.12 && Math.abs(rx - ry + (valueNoise(x / 5, y / 5, 83) - 0.5) * 8) < 1) return 'grassDark';
    if (rx === 0 || ry === 0) return tone < 0.35 ? 'grassA' : 'grassLight';
    const worn = tone * 0.5 + fbm(x / 9, y / 9, 82) * 0.5 + (bayer(x, y) - 0.5) * 0.12;
    return worn > 0.72 ? 'grassLight' : worn > 0.42 ? 'grassA' : 'grassB';
};

/** 길이 아닌 땅의 색 — 실내만 돌바닥이고 나머지는 잔디의 붓질이다 */
export const groundKey = (biome: FieldBiome, x: number, y: number): FieldRoadColorKey => (biome === 'hall' ? flagstoneKey(x, y) : grassKey(x, y));

/** 흙 — 가운데가 밝고 가장자리(덮임이 옅은 곳)는 이끼 낀 어두운 흙이다 */
export const dirtKey = (x: number, y: number, cover: number): FieldRoadColorKey => pick(
    DIRT_RAMP,
    fbm(x / 12, y / 12, 21) * 0.55 + cover * 0.36 + (bayer(x, y) - 0.5) * 0.2 + 0.02,
);

/** 연못까지의 부호 거리 — 물 안은 음수(깊이), 밖은 양수. 모퉁이는 둥글다. 가까운 물이 없으면 Infinity. */
const pondDistance = (tilemap: FieldRoadTilemap, x: number, y: number): number => {
    const { width, height, ground } = tilemap;
    const col = Math.floor(x / T);
    const row = Math.floor(y / T);
    const lx = x - col * T + 0.5;
    const ly = y - row * T + 0.5;
    const isWater = (c: number, r: number) => c >= 0 && c < width && r >= 0 && r < height && ground[r * width + c] === 'water';
    if (isWater(col, row)) {
        const dx = Math.min(isWater(col - 1, row) ? Infinity : lx, isWater(col + 1, row) ? Infinity : T - lx);
        const dy = Math.min(isWater(col, row - 1) ? Infinity : ly, isWater(col, row + 1) ? Infinity : T - ly);
        const R = POND_CORNER_RADIUS;
        if (dx < R && dy < R) return -(R - Math.hypot(R - dx, R - dy));
        const depth = Math.min(dx, dy);
        return depth === Infinity ? -T : -depth;
    }
    let best = Infinity;
    for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
            if (!isWater(col + dc, row + dr)) continue;
            best = Math.min(best, Math.hypot(dc < 0 ? lx : dc > 0 ? T - lx : 0, dr < 0 ? ly : dr > 0 ? T - ly : 0));
        }
    }
    return best;
};

/** 물 · 물가의 색 — 물도 물가도 아니면 null(잔디 · 길이 칠한다) */
const pondKey = (tilemap: FieldRoadTilemap, x: number, y: number): { key: FieldRoadColorKey; kind: number } | null => {
    const signed = pondDistance(tilemap, x, y);
    if (signed === Infinity) return null;
    const edge = signed + POND_SHORE_INSET + (fbm(x / 13, y / 13, 51) - 0.5) * POND_WOBBLE;
    if (edge >= POND_BANK_PX) return null;
    if (edge >= 0) return { key: edge < 2 || bayer(x, y) < 0.55 ? 'shore' : 'dirtEdge', kind: BANK };
    const depth = -edge;
    if (depth < 2) return { key: bayer(x, y) < 0.6 ? 'waterLight' : 'waterShallow', kind: WATER };
    if (depth < 6) return { key: 'waterShallow', kind: WATER };
    // 잔물결 — 옆으로 누운 짧은 줄
    const ripple = (y + Math.floor(valueNoise(x / 16, y / 16, 53) * 8)) % 6 === 0 && valueNoise(x / 5, y / 3, 54) > 0.6;
    if (ripple) return { key: 'waterShallow', kind: WATER };
    if (lattice(x, y, 55) < 0.004) return { key: 'waterLight', kind: WATER };
    const deep = fbm(x / 14, y / 8, 57) + Math.min(depth, 20) / 40 + (bayer(x, y) - 0.5) * 0.2;
    return { key: deep > 0.78 ? 'waterDeep' : 'water', kind: WATER };
};

/** 그 바닥이 이웃(여덟 칸)이나 제자리에 있는 칸 — 픽셀마다 먼 칸까지 재지 않게 한다 */
const getCellsNear = ({ width, height, ground }: FieldRoadTilemap, target: FieldRoadTilemap['ground'][number]): boolean[] => ground.map((_, cell) => {
    for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
            const col = (cell % width) + dc;
            const row = Math.floor(cell / width) + dr;
            if (col >= 0 && col < width && row >= 0 && row < height && ground[row * width + col] === target) return true;
        }
    }
    return false;
});

const paintGround = (c: Canvas, tilemap: FieldRoadTilemap, biome: FieldBiome): void => {
    const { width } = tilemap;
    const trails = buildTrails(tilemap);
    const nearWater = getCellsNear(tilemap, 'water');
    const nearPaving = getCellsNear(tilemap, 'paved');
    for (let y = 0; y < c.height; y += 1) {
        for (let x = 0; x < c.width; x += 1) {
            const cell = Math.floor(y / T) * width + Math.floor(x / T);
            const i = y * c.width + x;
            const pond = nearWater[cell] ? pondKey(tilemap, x, y) : null;
            if (pond) {
                c.put(x, y, pond.key);
                c.kind[i] = pond.kind;
                continue;
            }
            const paving = nearPaving[cell] ? pavingCover(tilemap, x, y) : -1;
            if (paving >= 0) {
                c.put(x, y, getPavingStone(x, y, paving));
                c.kind[i] = PAVED;
                continue;
            }
            const hasTall = trails.tall[cell].length > 0;
            const hasDirt = trails.dirt[cell].length > 0;
            const wobble = hasTall || hasDirt ? (fbm(x / 17, y / 17, 11) - 0.5) * EDGE_WOBBLE : 0;
            if (hasTall && segDistance(trails.tall[cell], x, y) + wobble < TALL_RADIUS) {
                c.put(x, y, fbm(x / 7, y / 7, 61) + (bayer(x, y) - 0.5) * 0.3 > 0.5 ? 'tallBase' : 'grassShadow');
                c.kind[i] = TALL;
                continue;
            }
            const cover = hasDirt ? Math.min(1, (PATH_FADE_RADIUS - segDistance(trails.dirt[cell], x, y) - wobble) / (PATH_FADE_RADIUS - PATH_CORE_RADIUS)) : 0;
            // 덮임이 옅어질수록 흙 픽셀이 듬성해진다(잔디로 번진다)
            if (cover > 0 && cover >= bayer(x, y) * 0.7 + lattice(x, y, 12) * 0.3) {
                c.put(x, y, dirtKey(x, y, cover));
                c.kind[i] = DIRT;
            } else c.put(x, y, groundKey(biome, x, y));
        }
    }
};

/** 한 줄 간격으로 흩어 놓은 자리 — 격자마다 확률로 하나, 격자 안에서 비껴 선다 */
const scatter = (c: Canvas, grid: number, chance: number, salt: number, place: (x: number, y: number, roll: number) => void): void => {
    for (let gy = 0; gy < c.height; gy += grid) {
        for (let gx = 0; gx < c.width; gx += grid) {
            const roll = lattice(gx, gy, salt);
            if (roll >= chance) continue;
            place(gx + Math.floor(lattice(gx, gy, salt + 1) * grid), gy + Math.floor(lattice(gx, gy, salt + 2) * grid), roll / chance);
        }
    }
};

export const paintGroundDetail = (c: Canvas, biome: FieldBiome): void => {
    const onGrass = (x: number, y: number, key: FieldRoadColorKey) => { if (c.kindAt(x, y) === GRASS) c.put(x, y, key); };
    // 돌바닥에는 풀잎이 나지 않는다
    if (biome !== 'hall') scatter(c, BLADE_GRID_PX, BLADE_CHANCE, 41, (x, y, roll) => {
        if (roll < GROUND_FLOWER_CHANCE / BLADE_CHANCE) {
            onGrass(x, y, roll < GROUND_FLOWER_CHANCE / BLADE_CHANCE / 2 ? 'petalWhite' : 'petalGold');
            onGrass(x, y + 1, 'grassDark');
            return;
        }
        // 풀잎 한 가닥 — 끝이 밝고 밑이 어둡다
        onGrass(x, y, 'grassLight');
        onGrass(x + (roll < 0.5 ? 1 : -1), y - 1, 'grassLight');
        onGrass(x, y + 1, 'grassDark');
    });
    scatter(c, PEBBLE_GRID_PX, PEBBLE_CHANCE, 44, (x, y, roll) => {
        if ([[0, 0], [1, 0], [0, 1], [1, 1]].some(([dx, dy]) => c.kindAt(x + dx, y + dy) !== DIRT)) return;
        c.put(x, y, 'dirtLight');
        c.put(x + 1, y, roll < 0.5 ? 'dirtLight' : 'dirt');
        c.put(x, y + 1, 'dirtDark');
        c.put(x + 1, y + 1, 'dirtEdge');
    });
};

export const stamp = (c: Canvas, s: FieldRoadSprite, x0: number, y0: number, flip = false): void => {
    for (let y = 0; y < s.h; y += 1) {
        for (let x = 0; x < s.w; x += 1) {
            const key = s.px[y * s.w + (flip ? s.w - 1 - x : x)];
            if (key) c.put(x0 + x, y0 + y, key);
        }
    }
};

const stampStructure = (c: Canvas, { sprite, palette, cx, baseY }: FieldRoadStructure): void => {
    const x0 = cx - Math.floor(sprite.w / 2);
    const y0 = baseY - sprite.h + 1;
    sprite.px.forEach((key, i) => {
        if (key) c.putColor(x0 + (i % sprite.w), y0 + Math.floor(i / sprite.w), palette[key]);
    });
};

/** 건물의 그림자를 먼저 깔고, 밑동이 그 높이까지인 건물을 차례로 세우는 함수를 돌려준다 */
const startStructures = (c: Canvas, structures: readonly FieldRoadStructure[]): ((upToY: number) => void) => {
    structures.forEach(({ cx, baseY, shadow }) => {
        if (shadow > 0) paintShadow(c, cx, baseY, shadow);
    });
    let next = 0;
    return (upToY) => {
        for (; next < structures.length && structures[next].baseY <= upToY; next += 1) stampStructure(c, structures[next]);
    };
};

/** 풀숲 포기 — 풀숲 바닥 위에만, 위에서 아래로 심어 아랫줄이 윗줄을 덮는다 */
const paintTallGrass = (c: Canvas, tufts: readonly FieldRoadSprite[]): void => scatter(c, TUFT_GRID_PX, 1, 47, (x, y, roll) => {
    if (c.kindAt(x, y) !== TALL) return;
    const tuft = tufts[roll < 0.5 ? 0 : 1];
    stamp(c, tuft, x - Math.floor(tuft.w / 2), y - tuft.h + 1, lattice(x, y, 50) < 0.5);
});

const paintLilies = (c: Canvas, tilemap: FieldRoadTilemap): void => tilemap.ground.forEach((kind, cell) => {
    if (kind !== 'water' || hash01(cell, 200) >= LILY_CHANCE) return;
    const cx = (cell % tilemap.width) * T + 10 + Math.floor(hash01(cell, 201) * (T - 20));
    const cy = Math.floor(cell / tilemap.width) * T + 10 + Math.floor(hash01(cell, 202) * (T - 20));
    for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
            if ((dx * dx) / 12 + (dy * dy) / 5 > 1 || (dx > 0 && dy === 0)) continue;
            if (c.kindAt(cx + dx, cy + dy) === WATER) c.put(cx + dx, cy + dy, dy < 0 ? 'leafLight' : 'leafMid');
        }
    }
});

const paintFootprints = (c: Canvas, tilemap: FieldRoadTilemap, route: readonly number[]): void => {
    route.forEach((cell, i) => {
        if (tilemap.ground[cell] !== 'path') return;
        const cx = (cell % tilemap.width) * T + T / 2;
        const cy = Math.floor(cell / tilemap.width) * T + T / 2;
        const side = i % 2 === 0 ? 1 : -1;
        [[-5 * side, 7], [5 * side, -8]].forEach(([ox, oy]) => {
            for (let dy = 0; dy < 4; dy += 1) {
                for (let dx = 0; dx < 3; dx += 1) {
                    if ((dy === 0 || dy === 3) && dx !== 1) continue;
                    if (c.kindAt(cx + ox + dx, cy + oy + dy) === DIRT) c.put(cx + ox + dx, cy + oy + dy, dy < 2 ? 'goldLight' : 'gold');
                }
            }
        });
    });
};

/** 밑동의 납작한 그림자 — 가장자리는 디더로 흩어진다. 잔디 · 흙 위에만 드리운다. `clipCell`이면 그 칸 안에만. */
export const paintShadow = (c: Canvas, cx: number, baseY: number, rx: number, clipCell?: { x0: number; y0: number }): void => {
    const ry = Math.max(3, Math.round(rx * 0.34));
    for (let dy = -ry; dy <= ry; dy += 1) {
        for (let dx = -rx; dx <= rx; dx += 1) {
            const n = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
            const x = cx + dx + 2;
            const y = baseY + dy;
            if (n > 1 || (n > 0.5 && (x + y) % 2 === 0)) continue;
            if (clipCell && (x < clipCell.x0 || x >= clipCell.x0 + T || y < clipCell.y0 || y >= clipCell.y0 + T)) continue;
            const kind = c.kindAt(x, y);
            if (kind === GRASS) c.put(x, y, 'grassShadow');
            else if (kind === DIRT || kind === BANK) c.put(x, y, 'dirtEdge');
            else if (kind === PAVED) c.put(x, y, 'rockDark');
        }
    }
};

const paintFireflies = (c: Canvas, tilemap: FieldRoadTilemap): void => tilemap.ground.forEach((kind, cell) => {
    if (kind !== 'grass' || hash01(cell, 190) >= FIREFLY_CHANCE) return;
    const x = (cell % tilemap.width) * T + 8 + Math.floor(hash01(cell, 191) * (T - 16));
    const y = Math.floor(cell / tilemap.width) * T + 8 + Math.floor(hash01(cell, 192) * (T - 16));
    for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
            const d = Math.abs(dx) + Math.abs(dy);
            if (d <= 1 || (d <= 3 && (dx + dy) % 2 === 0)) c.put(x + dx, y + dy, 'fireflyGlow');
        }
    }
    c.put(x, y, 'firefly');
    c.put(x + 1, y, 'firefly');
});

/** 서 있는 것의 그림 — 바이옴 조각(원장 §206)은 그 바이옴의 큰 조각, 돌기둥은 어디서나 같은 기둥, 나머지는 바이옴 소품이다. */
const propSprite = (biome: FieldBiome, prop: FieldRoadProp): FieldRoadSprite => {
    if (prop.kind === 'landmark') return getFieldRoadLandmarkSprite(biome, prop.variant);
    if (prop.kind === 'pillar') return getFieldRoadPillarSprite();
    return getFieldRoadBiomePropSprite(biome, prop.kind, prop.variant);
};

const paintStanding = (
    c: Canvas, tilemap: FieldRoadTilemap, biome: FieldBiome, chestMarks: readonly FieldRoadChestMark[], structures: readonly FieldRoadStructure[],
): void => {
    const { width, height } = tilemap;
    const baseOf = (col: number, row: number, inset: number) => ({ cx: col * T + T / 2, baseY: row * T + T - 1 - inset });
    tilemap.props.forEach((prop) => {
        if (prop.kind === 'flowers' || prop.kind === 'gate') return;
        const sprite = propSprite(biome, prop);
        const { cx, baseY } = baseOf(prop.col, prop.row, PROP_BASE_INSET);
        paintShadow(c, cx + prop.dx * SCENE_PX_SCALE, baseY, Math.round(sprite.w * 0.4));
    });
    const flushStructures = startStructures(c, structures);
    const chestsByRow = new Map<number, FieldRoadChestMark[]>();
    chestMarks.forEach((mark) => {
        const row = Math.floor(mark.cell / width);
        chestsByRow.set(row, [...(chestsByRow.get(row) ?? []), mark]);
    });
    const paintChests = (row: number) => chestsByRow.get(row)?.forEach((mark) => {
        const sprite = mark.open ? CHEST_OPEN : CHEST_CLOSED;
        const col = mark.cell % width;
        const { cx, baseY } = baseOf(col, row, CHEST_BASE_INSET);
        paintShadow(c, cx, baseY, Math.round(sprite.w * 0.5), { x0: col * T, y0: row * T });
        stamp(c, sprite, cx - Math.floor(sprite.w / 2), baseY - sprite.h + 1);
    });
    let paintedRow = -1;
    const flushChests = (upTo: number) => {
        for (let row = paintedRow + 1; row <= upTo; row += 1) paintChests(row);
        paintedRow = Math.max(paintedRow, upTo);
    };
    tilemap.props.forEach((prop) => {
        // 이 줄보다 위의 상자는 먼저 그린다(아랫줄 나무가 덮는다) — 같은 줄의 상자는 그 줄의 것들 뒤에
        flushChests(prop.row - 1);
        const sprite = propSprite(biome, prop);
        const { cx, baseY } = baseOf(prop.col, prop.row, prop.kind === 'gate' ? 0 : PROP_BASE_INSET);
        flushStructures(baseY);
        stamp(c, sprite, cx + prop.dx * SCENE_PX_SCALE - Math.floor(sprite.w / 2), baseY - sprite.h + 1, prop.flip && prop.kind !== 'sign');
    });
    flushChests(height - 1);
    flushStructures(Infinity);
};

// 바닥 층(바닥 · 풀잎 · 자갈 · 풀숲 · 연잎)은 발자국 · 상자와 무관하다 — 지도마다 한 번만 칠해 두고, 걸음마다 다시 칠할 때는 복사해서 그 위에 얹는다.
// 바닥이 그림 시간의 대부분이라, 노드를 밟을 때마다 지도 전체를 다시 칠하면 휴대폰에서 걸음이 끊긴다.
const groundLayers = new WeakMap<FieldRoadTilemap, Map<string, { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array }>>();

const getGroundLayer = (tilemap: FieldRoadTilemap, biome: FieldBiome, palette: FieldRoadPalette, toned: boolean): { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array } => {
    const byBiome = groundLayers.get(tilemap) ?? new Map<string, { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array }>();
    groundLayers.set(tilemap, byBiome);
    const key = toned ? `${biome}:toned` : biome;
    const cached = byBiome.get(key);
    if (cached) return cached;
    const c = createCanvas(tilemap.width * T, tilemap.height * T, palette);
    paintGround(c, tilemap, biome);
    paintGroundDetail(c, biome);
    paintTallGrass(c, getFieldRoadTufts(biome));
    if (FIELD_ROAD_LILY_BIOMES.includes(biome)) paintLilies(c, tilemap);
    const layer = { data: c.data, kind: c.kind };
    byBiome.set(key, layer);
    return layer;
};

/** 타일 지도 → 픽셀 버퍼(칸당 48픽셀). 같은 입력이면 같은 그림이다. 바이옴은 색과 서 있는 조각을 바꾼다(배치 · 바닥 붓질은 같다). */
export const paintFieldRoad = (tilemap: FieldRoadTilemap, options: FieldRoadPaintOptions = {}): FieldRoadPixels => {
    const biome = options.biome ?? 'forest';
    const toned = options.toned === true;
    const palette = options.palette ?? getFieldRoadPalette(biome, toned);
    const c = createCanvas(tilemap.width * T, tilemap.height * T, palette, getGroundLayer(tilemap, biome, palette, toned));
    options.walked?.forEach((route) => paintFootprints(c, tilemap, route));
    paintStanding(c, tilemap, biome, options.chests ?? [], options.structures ?? []);
    paintFireflies(c, tilemap);
    return { width: c.width, height: c.height, data: c.data };
};
