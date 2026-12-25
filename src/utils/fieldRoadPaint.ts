import { getFieldRoadPalette, type FieldRoadColorKey, type FieldRoadPalette } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import { hash01, type FieldRoadProp, type FieldRoadTilemap } from './fieldRoadScene';
import { FIELD_ROAD_LILY_BIOMES, getFieldRoadBiomePropSprite } from './fieldRoadBiomeSprites';
import { getFieldRoadLandmarkSprite } from './fieldRoadLandmarks';
import { getFieldRoadPillarSprite } from './fieldRoadPillar';
import { CHEST_CLOSED, CHEST_OPEN, TALL_TUFTS, bayer, type FieldRoadSprite } from './fieldRoadSprites';

/**
 * 2026-12 숲길 지도의 화가 — 타일 지도(`utils/fieldRoadScene.ts`)를 픽셀 버퍼(RGBA)로 칠한다. 캔버스 없이 도는 순수 함수라 테스트가 픽셀을 본다.
 * 바닥은 칸 단위가 아니라 지도 전체 좌표로 칠한다(칸 경계가 보이지 않는다): 잔디는 잡음 얼룩, 흙길은 길 중심선까지의 거리로 번지듯 섞이고, 연못은 둥근 물가다.
 * 순서: 바닥 → 풀잎 · 자갈 → 풀숲 포기 · 연잎 → 지나온 발자국 → 그림자 → 서 있는 것(위 → 아래, 상자 포함) → 반딧불.
 * 난수를 쓰지 않는다 — 무늬는 픽셀 좌표의 해시다.
 */

export const FIELD_ROAD_TILE_PX = 48;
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

export interface Canvas extends FieldRoadPixels {
    kind: Uint8Array;
    put: (x: number, y: number, key: FieldRoadColorKey) => void;
    kindAt: (x: number, y: number) => number;
}

export const createCanvas = (width: number, height: number, palette: FieldRoadPalette, from?: { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array }): Canvas => {
    const data = from ? from.data.slice() : new Uint8ClampedArray(width * height * 4);
    const kind = from ? from.kind.slice() : new Uint8Array(width * height);
    return {
        width,
        height,
        data,
        kind,
        put: (x, y, key) => {
            if (x < 0 || x >= width || y < 0 || y >= height) return;
            const [r, g, b] = palette[key];
            const i = (y * width + x) * 4;
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = 255;
        },
        kindAt: (x, y) => (x < 0 || x >= width || y < 0 || y >= height ? -1 : kind[y * width + x]),
    };
};

/** 격자점 해시 → [0, 1) */
export const lattice = (ix: number, iy: number, salt: number): number => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(salt, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** 부드러운 값 잡음(0 ~ 1) — 얼룩 · 구불거림에 쓴다 */
const valueNoise = (x: number, y: number, salt: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const top = lattice(ix, iy, salt) + (lattice(ix + 1, iy, salt) - lattice(ix, iy, salt)) * sx;
    const bottom = lattice(ix, iy + 1, salt) + (lattice(ix + 1, iy + 1, salt) - lattice(ix, iy + 1, salt)) * sx;
    return top + (bottom - top) * sy;
};

export const fbm = (x: number, y: number, salt: number): number => valueNoise(x, y, salt) * 0.62 + valueNoise(x * 2.3, y * 2.3, salt + 1) * 0.38;

const pick = <K>(ramp: readonly K[], v: number): K => ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(v * ramp.length)))];

const GRASS_RAMP: readonly FieldRoadColorKey[] = ['grassDark', 'grassB', 'grassB', 'grassA', 'grassA', 'grassLight'];
const DIRT_RAMP: readonly FieldRoadColorKey[] = ['dirtEdge', 'dirtDark', 'dirt', 'dirt', 'dirtLight'];

/** 잔디 — 큰 얼룩과 잔 얼룩이 겹치고 경계는 디더로 섞인다 */
export const grassKey = (x: number, y: number): FieldRoadColorKey => pick(
    GRASS_RAMP,
    fbm(x / 44, y / 44, 31) * 0.62 + fbm(x / 9, y / 9, 33) * 0.3 + (bayer(x, y) - 0.5) * 0.16 + 0.04,
);

/** 흙 — 가운데가 밝고 가장자리(덮임이 옅은 곳)는 이끼 낀 어두운 흙이다 */
export const dirtKey = (x: number, y: number, cover: number): FieldRoadColorKey => pick(
    DIRT_RAMP,
    fbm(x / 12, y / 12, 21) * 0.55 + cover * 0.36 + (bayer(x, y) - 0.5) * 0.2 + 0.02,
);

interface Seg {
    ax: number;
    ay: number;
    bx: number;
    by: number;
}

const segDistance = (segs: readonly Seg[], x: number, y: number): number => {
    let best = Infinity;
    for (const s of segs) {
        const vx = s.bx - s.ax;
        const vy = s.by - s.ay;
        const len2 = vx * vx + vy * vy;
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * vx + (y - s.ay) * vy) / len2));
        const dx = x - (s.ax + vx * t);
        const dy = y - (s.ay + vy * t);
        best = Math.min(best, dx * dx + dy * dy);
    }
    return Math.sqrt(best);
};

/** 칸마다 그 둘레를 지나는 길 중심선(흙길 · 풀숲) — 픽셀은 자기 칸의 목록만 본다 */
const buildTrails = (tilemap: FieldRoadTilemap): { dirt: Seg[][]; tall: Seg[][] } => {
    const { width, height, ground } = tilemap;
    const dirt: Seg[][] = ground.map(() => []);
    const tall: Seg[][] = ground.map(() => []);
    const center = (cell: number) => ({ x: (cell % width) * T + T / 2, y: Math.floor(cell / width) * T + T / 2 });
    const register = (list: Seg[][], seg: Seg, cells: readonly number[]) => {
        const seen = new Set<number>();
        cells.forEach((cell) => {
            for (let dr = -1; dr <= 1; dr += 1) {
                for (let dc = -1; dc <= 1; dc += 1) {
                    const col = (cell % width) + dc;
                    const row = Math.floor(cell / width) + dr;
                    const n = row * width + col;
                    if (col < 0 || col >= width || row < 0 || row >= height || seen.has(n)) continue;
                    seen.add(n);
                    list[n].push(seg);
                }
            }
        });
    };
    ground.forEach((kind, cell) => {
        if (kind !== 'path' && kind !== 'tall') return;
        const a = center(cell);
        register(kind === 'path' ? dirt : tall, { ax: a.x, ay: a.y, bx: a.x, by: a.y }, [cell]);
        [[1, 0], [0, 1]].forEach(([dc, dr]) => {
            if ((cell % width) + dc >= width || Math.floor(cell / width) + dr >= height) return;
            const next = cell + dc + dr * width;
            const other = ground[next];
            if (other !== 'path' && other !== 'tall') return;
            const b = center(next);
            if (other === kind) register(kind === 'path' ? dirt : tall, { ax: a.x, ay: a.y, bx: b.x, by: b.y }, [cell, next]);
            // 흙길은 풀숲 칸의 문턱까지만 이어진다(풀숲이 길을 삼킨다)
            else register(dirt, kind === 'path' ? { ax: a.x, ay: a.y, bx: (a.x + b.x) / 2, by: (a.y + b.y) / 2 } : { ax: b.x, ay: b.y, bx: (a.x + b.x) / 2, by: (a.y + b.y) / 2 }, [cell, next]);
        });
    });
    return { dirt, tall };
};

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

const paintGround = (c: Canvas, tilemap: FieldRoadTilemap): void => {
    const { width, height, ground } = tilemap;
    const trails = buildTrails(tilemap);
    const nearWater = ground.map((_, cell) => {
        for (let dr = -1; dr <= 1; dr += 1) {
            for (let dc = -1; dc <= 1; dc += 1) {
                const col = (cell % width) + dc;
                const row = Math.floor(cell / width) + dr;
                if (col >= 0 && col < width && row >= 0 && row < height && ground[row * width + col] === 'water') return true;
            }
        }
        return false;
    });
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
            } else c.put(x, y, grassKey(x, y));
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

export const paintGroundDetail = (c: Canvas): void => {
    const onGrass = (x: number, y: number, key: FieldRoadColorKey) => { if (c.kindAt(x, y) === GRASS) c.put(x, y, key); };
    scatter(c, BLADE_GRID_PX, BLADE_CHANCE, 41, (x, y, roll) => {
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

/** 풀숲 포기 — 풀숲 바닥 위에만, 위에서 아래로 심어 아랫줄이 윗줄을 덮는다 */
const paintTallGrass = (c: Canvas): void => scatter(c, TUFT_GRID_PX, 1, 47, (x, y, roll) => {
    if (c.kindAt(x, y) !== TALL) return;
    const tuft = TALL_TUFTS[roll < 0.5 ? 0 : 1];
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

const paintStanding = (c: Canvas, tilemap: FieldRoadTilemap, biome: FieldBiome, chestMarks: readonly FieldRoadChestMark[]): void => {
    const { width, height } = tilemap;
    const baseOf = (col: number, row: number, inset: number) => ({ cx: col * T + T / 2, baseY: row * T + T - 1 - inset });
    tilemap.props.forEach((prop) => {
        if (prop.kind === 'flowers' || prop.kind === 'gate') return;
        const sprite = propSprite(biome, prop);
        const { cx, baseY } = baseOf(prop.col, prop.row, PROP_BASE_INSET);
        paintShadow(c, cx + prop.dx * SCENE_PX_SCALE, baseY, Math.round(sprite.w * 0.4));
    });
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
        stamp(c, sprite, cx + prop.dx * SCENE_PX_SCALE - Math.floor(sprite.w / 2), baseY - sprite.h + 1, prop.flip && prop.kind !== 'sign');
    });
    flushChests(height - 1);
};

// 바닥 층(바닥 · 풀잎 · 자갈 · 풀숲 · 연잎)은 발자국 · 상자와 무관하다 — 지도마다 한 번만 칠해 두고, 걸음마다 다시 칠할 때는 복사해서 그 위에 얹는다.
// 바닥이 그림 시간의 대부분이라, 노드를 밟을 때마다 지도 전체를 다시 칠하면 휴대폰에서 걸음이 끊긴다.
const groundLayers = new WeakMap<FieldRoadTilemap, Map<FieldBiome, { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array }>>();

const getGroundLayer = (tilemap: FieldRoadTilemap, biome: FieldBiome, palette: FieldRoadPalette): { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array } => {
    const byBiome = groundLayers.get(tilemap) ?? new Map<FieldBiome, { data: Uint8ClampedArray<ArrayBuffer>; kind: Uint8Array }>();
    groundLayers.set(tilemap, byBiome);
    const cached = byBiome.get(biome);
    if (cached) return cached;
    const c = createCanvas(tilemap.width * T, tilemap.height * T, palette);
    paintGround(c, tilemap);
    paintGroundDetail(c);
    paintTallGrass(c);
    if (FIELD_ROAD_LILY_BIOMES.includes(biome)) paintLilies(c, tilemap);
    const layer = { data: c.data, kind: c.kind };
    byBiome.set(biome, layer);
    return layer;
};

/** 타일 지도 → 픽셀 버퍼(칸당 48픽셀). 같은 입력이면 같은 그림이다. 바이옴은 색과 서 있는 조각을 바꾼다(배치 · 바닥 붓질은 같다). */
export const paintFieldRoad = (tilemap: FieldRoadTilemap, options: FieldRoadPaintOptions = {}): FieldRoadPixels => {
    const biome = options.biome ?? 'forest';
    const palette = getFieldRoadPalette(biome);
    const c = createCanvas(tilemap.width * T, tilemap.height * T, palette, getGroundLayer(tilemap, biome, palette));
    options.walked?.forEach((route) => paintFootprints(c, tilemap, route));
    paintStanding(c, tilemap, biome, options.chests ?? []);
    paintFireflies(c, tilemap);
    return { width: c.width, height: c.height, data: c.data };
};
