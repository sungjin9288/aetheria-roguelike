import { STAGE_RANK_GLOW } from '../data/combatStage';
import { FIELD_ROAD_PALETTE, getFieldRoadPalette, type FieldRoadColor } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import type { EnemyRank } from './enemyRank';
import type { FieldRoadPixels } from './fieldRoadPaint';
import { bayer } from './fieldRoadSprites';
import { createDomainRandom } from './seededRandom';

/**
 * 2026-12 전투 무대의 작은 조각 — 발 그림자 · 적의 무게를 두르는 빛 · 착지 먼지 · 튀는 잎 · 느낌표. 땅과 같은 화소 격자 · 팔레트로 찍는다.
 */
const createPixels = (width: number, height: number): FieldRoadPixels => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

const put = (p: FieldRoadPixels, x: number, y: number, color: FieldRoadColor, alpha = 255): void => {
    if (x < 0 || y < 0 || x >= p.width || y >= p.height) return;
    const i = (y * p.width + x) * 4;
    [p.data[i], p.data[i + 1], p.data[i + 2]] = color;
    p.data[i + 3] = alpha;
};

/** 그림자 둘레에 두르는 빛의 두께(칸) — 가로 · 세로 */
const GLOW_PAD = { x: 6, y: 3 } as const;
const SHADOW_RATIO = 0.11;
const SHADOW_ALPHA = 118;

/** 발밑 그림자 — 가운데는 진하고 가장자리는 디더로 흩어진다. 정예 · 우두머리 · 보스는 둘레에 빛이 땅에서 배어난다(또렷한 고리는 화면 표시처럼 떠 보였다). */
export const paintActorShadow = (widthCells: number, rank: EnemyRank | 'hero'): FieldRoadPixels => {
    const glow = rank === 'hero' ? null : STAGE_RANK_GLOW[rank];
    const pad = glow ? GLOW_PAD : { x: 0, y: 0 };
    const rx = Math.max(6, Math.round(widthCells / 2));
    const ry = Math.max(3, Math.round(widthCells * SHADOW_RATIO));
    const p = createPixels((rx + pad.x) * 2 + 1, (ry + pad.y) * 2 + 1);
    const cx = rx + pad.x;
    const cy = ry + pad.y;
    for (let y = 0; y < p.height; y += 1) {
        for (let x = 0; x < p.width; x += 1) {
            const inner = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
            const outer = Math.sqrt(((x - cx) / (rx + pad.x)) ** 2 + ((y - cy) / (ry + pad.y)) ** 2);
            if (inner <= 0.55 || (inner <= 1 && bayer(x, y) > (inner - 0.55) / 0.45)) put(p, x, y, FIELD_ROAD_PALETTE.void, SHADOW_ALPHA);
            // 가운데에서 가장자리로 갈수록 빛이 성겨진다
            else if (glow && outer <= 1 && bayer(x, y) < (1 - outer) * 3.4) put(p, x, y, glow, 190);
        }
    }
    return p;
};

const PUFF = { width: 30, height: 17 } as const;
/** 먼지는 흙길 위에서 보여야 하므로 흙의 밝은 색을 이만큼 희게 띄운다. */
const DUST_LIFT = 0.36;

const lift = (color: FieldRoadColor, t: number): FieldRoadColor => [
    color[0] + (255 - color[0]) * t,
    color[1] + (255 - color[1]) * t,
    color[2] + (255 - color[2]) * t,
];

/** 착지할 때 발밑에서 이는 흙먼지 한 덩이(왼쪽으로 퍼지는 쪽) */
export const paintDust = (biome: FieldBiome): FieldRoadPixels => {
    const palette = getFieldRoadPalette(biome);
    const bright = lift(palette.dirtLight, DUST_LIFT);
    const body = lift(palette.dirtLight, DUST_LIFT * 0.45);
    const p = createPixels(PUFF.width, PUFF.height);
    [[5, 13, 3], [11, 11, 5], [19, 9, 7], [25, 12, 4]].forEach(([cx, cy, r]) => {
        for (let y = -r; y <= r; y += 1) {
            for (let x = -r; x <= r; x += 1) {
                const d = (x * x + y * y) / (r * r);
                if (d > 1 || (d > 0.55 && bayer(cx + x, cy + y) < d * 0.8)) continue;
                put(p, cx + x, cy + y, d > 0.3 && y < 0 ? bright : body);
            }
        }
    });
    return p;
};

const LEAVES = { width: 58, height: 46, count: 26 } as const;
const LEAF_SHAPES = [[[0, 1], [1, 0], [1, 1], [2, 0]], [[0, 0], [1, 0], [1, 1], [2, 1]], [[0, 0], [0, 1], [1, 1]]] as const;

/** 적이 튀어나온 덤불에서 흩어지는 잎 */
export const paintLeaves = (biome: FieldBiome, seed: number): FieldRoadPixels => {
    const palette = getFieldRoadPalette(biome);
    const rng = createDomainRandom(seed, 'combat-stage-leaves');
    const p = createPixels(LEAVES.width, LEAVES.height);
    for (let i = 0; i < LEAVES.count; i += 1) {
        const x = Math.floor(rng() * (LEAVES.width - 4));
        const y = Math.floor(rng() * (LEAVES.height - 4));
        const color = rng() < 0.6 ? palette.leafGlint : palette.leafLight;
        LEAF_SHAPES[Math.floor(rng() * LEAF_SHAPES.length)].forEach(([dx, dy]) => {
            put(p, x + dx, y + dy + 1, palette.leafDark);
            put(p, x + dx, y + dy, color);
        });
    }
    return p;
};

const ALERT_ROWS = ['.ooooo.', 'ollllgo', 'olllggo', 'olllggo', '.ollgo.', '.ollgo.', '.olggo.', '..olo..', '..ooo..', '.olggo.', '.olggo.', '..ooo..'];

/** 놀란 주인공 머리 위의 느낌표 */
export const paintAlert = (): FieldRoadPixels => {
    const colors: Record<string, FieldRoadColor> = { o: FIELD_ROAD_PALETTE.outline, l: FIELD_ROAD_PALETTE.goldLight, g: FIELD_ROAD_PALETTE.gold };
    const p = createPixels(ALERT_ROWS[0].length, ALERT_ROWS.length);
    ALERT_ROWS.forEach((row, y) => [...row].forEach((key, x) => { if (colors[key]) put(p, x, y, colors[key]); }));
    return p;
};
