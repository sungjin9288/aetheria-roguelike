import { STAGE_RANGED_OUT_MS, STAGE_RANGED_RELEASE_MS, STAGE_STRIKE_OUT_MS } from '../data/combatStage';
import { MELEE_MOTIONS, RANGED_MOTIONS, type CombatAct, type SkillMotionId, type SkillTint } from '../data/skillMotion';
import type { FieldRoadColor } from '../data/fieldRoadPalette';
import type { CombatStageLayout } from './combatStageLayout';
import type { FieldRoadPixels } from './fieldRoadPaint';
import { bayer } from './fieldRoadSprites';

/**
 * 전투 기술의 화소 효과(2026-12-30) — 무대와 같은 격자에 코드로 찍는다. 순수 함수이고 난수를 쓰지 않는다(같은 기술은 언제나 같은 그림).
 * 몬스터의 공격(`combatFoeEffects`)도 여기의 붓을 쓴다.
 * 조각마다 어디서 어떻게 움직이는지(`move`)를 함께 정하고, 움직이는 일은 CSS(`.ae-stage-fx`)가 한다.
 */
export type EffectMove = 'travel' | 'pop' | 'rise' | 'settle' | 'stream';

export interface EffectPiece {
    id: string;
    pixels: FieldRoadPixels;
    /** 도착한 자리의 가운데(CSS px) */
    x: number;
    y: number;
    /** 출발한 자리 — 도착한 자리에서의 거리(CSS px). `rise`는 올라가는 거리다. */
    dx: number;
    dy: number;
    move: EffectMove;
    delayMs: number;
    durationMs: number;
}

/** 어두운 · 가운데 · 밝은 색. 청록은 되돌림의 색이라 쓰지 않는다. */
const TINTS: Readonly<Record<SkillTint, readonly [FieldRoadColor, FieldRoadColor, FieldRoadColor]>> = {
    steel: [[74, 82, 98], [184, 194, 208], [248, 250, 255]],
    fire: [[150, 40, 22], [240, 122, 38], [255, 226, 130]],
    ice: [[52, 92, 164], [128, 182, 240], [236, 247, 255]],
    dark: [[46, 22, 74], [128, 66, 178], [222, 170, 250]],
    holy: [[164, 112, 32], [248, 208, 92], [255, 252, 222]],
    nature: [[38, 92, 38], [104, 186, 66], [218, 248, 150]],
    earth: [[84, 56, 34], [168, 122, 74], [232, 204, 154]],
    wind: [[92, 116, 104], [178, 206, 188], [244, 255, 246]],
    arcane: [[72, 48, 150], [146, 112, 236], [228, 214, 255]],
    blood: [[96, 14, 24], [206, 42, 52], [255, 150, 140]],
};

export type Shade = 0 | 1 | 2;
export type Plot = (x: number, y: number, shade: Shade) => void;

export const draw = (width: number, height: number, tint: SkillTint, paint: (plot: Plot) => void): FieldRoadPixels => {
    const data = new Uint8ClampedArray(width * height * 4);
    paint((px, py, shade) => {
        const x = Math.round(px);
        const y = Math.round(py);
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const i = (y * width + x) * 4;
        [data[i], data[i + 1], data[i + 2]] = TINTS[tint][shade];
        data[i + 3] = 255;
    });
    return { width, height, data };
};

export const disc = (plot: Plot, cx: number, cy: number, r: number): void => {
    for (let y = -r; y <= r; y += 1) {
        for (let x = -r; x <= r; x += 1) {
            const d = Math.sqrt(x * x + y * y) / (r + 0.4);
            if (d <= 1) plot(cx + x, cy + y, d > 0.8 ? 0 : d > 0.45 ? 1 : 2);
        }
    }
};

/** 적을 가르는 빗금 — 가운데가 두껍다 */
export const paintCut = (tint: SkillTint) => draw(34, 34, tint, (plot) => {
    for (let i = 0; i <= 64; i += 1) {
        const t = i / 64;
        const thick = Math.round(Math.sin(t * Math.PI) * 3);
        const x = 31 - t * 28;
        const y = 2 + t * 29 - Math.sin(t * Math.PI) * 5;
        for (let k = -thick; k <= thick; k += 1) plot(x, y + k, Math.abs(k) === thick ? 1 : 2);
    }
});

/** 곧게 뚫고 지나간 자국 — 끝이 뾰족하고 끝에 불꽃이 튄다 */
export const paintStab = (tint: SkillTint) => draw(46, 15, tint, (plot) => {
    for (let x = 0; x < 40; x += 1) {
        const half = Math.floor((x / 40) * 2.6);
        for (let k = -half; k <= half; k += 1) if (x > 10 || bayer(x, k + 7) < x / 10) plot(x, 7 + k, Math.abs(k) === half && half > 0 ? 1 : 2);
    }
    [[41, 7], [42, 7], [44, 7], [40, 4], [42, 2], [40, 10], [42, 12]].forEach(([x, y]) => plot(x, y, 2));
});

/** 땅이 갈라지고 돌이 튄다 */
export const paintShock = (tint: SkillTint) => draw(64, 34, tint, (plot) => {
    for (let x = 0; x < 64; x += 1) {
        const d = Math.abs(x - 32) / 32;
        const height = Math.round((1 - d) * 11 + ((x * 7) % 9));
        for (let y = 0; y < height; y += 1) if (bayer(x, y) > d * 0.8) plot(x, 32 - y, y > height - 4 ? 2 : y > 1 ? 1 : 0);
    }
    [[7, 13, 2], [17, 5, 3], [47, 4, 3], [57, 14, 2], [31, 2, 2]].forEach(([x, y, r]) => disc(plot, x, y, r));
});

export const paintArrow = (tint: SkillTint, down = false) => {
    const put = (plot: Plot, along: number, across: number, shade: Shade) => (down ? plot(across, along, shade) : plot(along, across, shade));
    return draw(down ? 7 : 26, down ? 26 : 7, tint, (plot) => {
        for (let i = 0; i < 21; i += 1) put(plot, i, 3, i < 5 ? 0 : 1);
        for (let i = 0; i < 5; i += 1) { put(plot, i, 1 + (i > 2 ? 1 : 0), 2); put(plot, i, 5 - (i > 2 ? 1 : 0), 2); }
        for (let i = 0; i < 5; i += 1) for (let k = -Math.max(0, 3 - i); k <= Math.max(0, 3 - i); k += 1) put(plot, 20 + i, 3 + k, 2);
    });
};

/** 날아가는 덩이와 뒤로 흩어지는 꼬리 */
export const paintOrb = (tint: SkillTint) => draw(32, 17, tint, (plot) => {
    for (let x = 0; x < 20; x += 1) {
        const half = Math.round((x / 20) * 6);
        for (let k = -half; k <= half; k += 1) if (bayer(x, k + 8) < x / 24) plot(x, 8 + k, Math.abs(k) > half - 2 ? 0 : 1);
    }
    disc(plot, 23, 8, 7);
});

/** 불타는 돌과 위로 뻗는 불꼬리 */
const paintMeteor = (tint: SkillTint) => draw(26, 50, tint, (plot) => {
    for (let y = 0; y < 38; y += 1) {
        const half = Math.round((y / 38) * 9);
        for (let k = -half; k <= half; k += 1) if (bayer(k + 13, y) < y / 42) plot(13 + k, y, Math.abs(k) > half * 0.6 ? 0 : y > 22 ? 2 : 1);
    }
    disc(plot, 13, 39, 10);
});

/** 하늘에서 땅까지 꺾이는 번개 */
export const paintLightning = (tint: SkillTint) => draw(30, 104, tint, (plot) => {
    const turns = [16, 7, 19, 10, 23, 12, 15];
    for (let y = 0; y < 104; y += 1) {
        const leg = Math.min(turns.length - 2, Math.floor(y / 17.4));
        const x = turns[leg] + (turns[leg + 1] - turns[leg]) * ((y - leg * 17.4) / 17.4);
        for (let k = -3; k <= 3; k += 1) plot(x + k, y, Math.abs(k) === 3 ? 0 : Math.abs(k) === 2 ? 1 : 2);
    }
});

/** 그 자리에서 터지는 빛살 */
export const paintBurst = (tint: SkillTint) => draw(57, 57, tint, (plot) => {
    for (let y = -28; y <= 28; y += 1) {
        for (let x = -28; x <= 28; x += 1) {
            const d = Math.sqrt(x * x + y * y);
            const reach = 13 + Math.abs(Math.cos(Math.atan2(y, x) * 4)) ** 5 * 15;
            if (d > reach || bayer(x + 28, y + 28) < (d / reach - 0.62) * 1.6) continue;
            plot(28 + x, 28 + y, d < reach * 0.34 ? 2 : d < reach * 0.74 ? 1 : 0);
        }
    }
});

/** 땅에 눕거나 몸을 조이는 고리 */
export const paintRing = (tint: SkillTint, width = 52, height = 15) => draw(width, height, tint, (plot) => {
    const steps = width * 4;
    for (let i = 0; i < steps; i += 1) {
        const a = (i / steps) * Math.PI * 2;
        const x = (width - 3) / 2 * Math.cos(a) + (width - 1) / 2;
        const y = (height - 3) / 2 * Math.sin(a) + (height - 1) / 2;
        plot(x, y, i % 12 < 3 ? 2 : 1);
        plot(x, y + 1, 0);
    }
});

const paintMote = (tint: SkillTint) => draw(9, 9, tint, (plot) => disc(plot, 4, 4, 4));

/** 회복의 십자 */
const paintPlus = (tint: SkillTint) => draw(11, 11, tint, (plot) => {
    for (let y = 0; y < 11; y += 1) for (let x = 0; x < 11; x += 1) {
        const inside = (x >= 3 && x <= 7) || (y >= 3 && y <= 7);
        const core = (x >= 4 && x <= 6 && y >= 1 && y <= 9) || (y >= 4 && y <= 6 && x >= 1 && x <= 9);
        if (inside) plot(x, y, core ? 2 : 0);
    }
});

/** 강화의 위쪽 갈매기 */
const paintChevron = (tint: SkillTint) => draw(17, 13, tint, (plot) => {
    for (let x = 0; x < 17; x += 1) for (let k = 0; k < 5; k += 1) plot(x, Math.abs(x - 8) + k, k === 0 ? 2 : k === 4 ? 0 : 1);
});

/** 앞에 서는 방패 판 */
const paintShield = (tint: SkillTint) => draw(27, 44, tint, (plot) => {
    for (let y = 0; y < 44; y += 1) {
        const half = y < 24 ? 12 : Math.round(12 * Math.sqrt(Math.max(0, 1 - ((y - 24) / 20) ** 2)));
        for (let k = -half; k <= half; k += 1) {
            const rim = Math.abs(k) >= half - 1 || y < 2;
            if (rim || Math.abs(k) < 2 || Math.abs(y - 15) < 2) plot(13 + k, y, rim ? 2 : 1);
            else if (bayer(k + 13, y) < 0.42) plot(13 + k, y, 0);
        }
    }
});

const paintSmoke = (tint: SkillTint) => draw(40, 26, tint, (plot) => {
    [[8, 17, 7], [19, 12, 10], [31, 16, 8]].forEach(([cx, cy, r]) => {
        for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) {
            const d = (x * x + y * y) / (r * r);
            if (d <= 1 && bayer(cx + x, cy + y) > d * 0.75) plot(cx + x, cy + y, d > 0.5 ? 0 : 1);
        }
    });
});

interface Scene {
    tint: SkillTint;
    cell: number;
    floor: number;
    foe: { x: number; mid: number; w: number; h: number };
    hero: { x: number; mid: number; h: number; hand: number } | null;
}

const flight = STAGE_RANGED_OUT_MS - STAGE_RANGED_RELEASE_MS;
export const LINGER_MS = 260;
const SUPPORT_MS = 420;
type Draft = Omit<EffectPiece, 'dx' | 'dy'> & Partial<Pick<EffectPiece, 'dx' | 'dy'>>;
const atFoe = (s: Scene, id: string, pixels: FieldRoadPixels, delayMs = STAGE_RANGED_OUT_MS): Draft => (
    { id, pixels, x: s.foe.x, y: s.foe.mid, move: 'pop', delayMs, durationMs: LINGER_MS }
);
/** 주인공 둘레에서 위로 오르는 조각들 */
const risers = (s: Scene, id: string, pixels: FieldRoadPixels, spots: readonly (readonly [number, number])[]): Draft[] => (s.hero ? spots.map(([dx, up], i) => (
    { id: `${id}-${i}`, pixels, x: s.hero!.x + dx * s.cell, y: s.floor - up * s.cell, dy: -26 * s.cell, move: 'rise' as const, delayMs: i * 60, durationMs: SUPPORT_MS }
)) : []);

const BUILD: Readonly<Record<SkillMotionId, (s: Scene) => Draft[]>> = {
    slash: (s) => [atFoe(s, 'cut', paintCut(s.tint), STAGE_STRIKE_OUT_MS)],
    thrust: (s) => [{ ...atFoe(s, 'stab', paintStab(s.tint), STAGE_STRIKE_OUT_MS), dx: -18 * s.cell, move: 'travel' }],
    smash: (s) => [{ ...atFoe(s, 'shock', paintShock(s.tint), STAGE_STRIKE_OUT_MS), y: s.floor - 13 * s.cell }],
    shoot: (s) => [
        ...(s.hero ? [{ id: 'arrow', pixels: paintArrow(s.tint), x: s.foe.x - 6 * s.cell, y: s.foe.mid, dx: s.hero.hand - s.foe.x, dy: s.hero.mid - s.foe.mid, move: 'travel' as const, delayMs: STAGE_RANGED_RELEASE_MS, durationMs: flight }] : []),
        atFoe(s, 'hit', paintStab(s.tint)),
    ],
    rain: (s) => [-16, 7, -4, 18].map((dx, i) => (
        { id: `arrow-${i}`, pixels: paintArrow(s.tint, true), x: s.foe.x + dx * s.cell, y: s.floor - (16 + (i % 2) * 12) * s.cell, dx: -30 * s.cell, dy: -110 * s.cell, move: 'travel' as const, delayMs: STAGE_RANGED_RELEASE_MS + i * 35, durationMs: flight }
    )),
    bolt: (s) => [
        ...(s.hero ? [{ id: 'orb', pixels: paintOrb(s.tint), x: s.foe.x, y: s.foe.mid, dx: s.hero.hand - s.foe.x, dy: s.hero.mid - s.foe.mid, move: 'travel' as const, delayMs: STAGE_RANGED_RELEASE_MS, durationMs: flight }] : []),
        atFoe(s, 'splash', paintRing(s.tint, 38, 38)),
    ],
    fall: (s) => (s.tint === 'holy'
        ? [
            { id: 'lightning', pixels: paintLightning(s.tint), x: s.foe.x, y: s.floor - 50 * s.cell, move: 'settle', delayMs: STAGE_RANGED_OUT_MS - 40, durationMs: LINGER_MS },
            { ...atFoe(s, 'ground', paintRing(s.tint)), y: s.floor },
        ]
        : [
            { id: 'meteor', pixels: paintMeteor(s.tint), x: s.foe.x, y: s.floor - 24 * s.cell, dx: -34 * s.cell, dy: -100 * s.cell, move: 'travel', delayMs: 40, durationMs: STAGE_RANGED_OUT_MS - 40 },
            { ...atFoe(s, 'shock', paintShock(s.tint)), y: s.floor - 13 * s.cell },
        ]),
    burst: (s) => [
        { ...atFoe(s, 'sigil', paintRing(s.tint), 0), y: s.floor, durationMs: STAGE_RANGED_OUT_MS + LINGER_MS },
        atFoe(s, 'burst', paintBurst(s.tint)),
    ],
    drain: (s) => [
        atFoe(s, 'grip', paintRing(s.tint, 40, 40)),
        ...(s.hero ? [-12, 6, -2].map((up, i) => (
            { id: `mote-${i}`, pixels: paintMote(s.tint), x: s.hero!.x, y: s.hero!.mid + up * s.cell, dx: s.foe.x - s.hero!.x, dy: up * 2 * s.cell, move: 'travel' as const, delayMs: STAGE_RANGED_OUT_MS + i * 50, durationMs: LINGER_MS }
        )) : []),
    ],
    heal: (s) => risers(s, 'plus', paintPlus(s.tint), [[-18, 14], [14, 24], [-4, 6], [22, 8]]),
    power: (s) => risers(s, 'chevron', paintChevron(s.tint), [[0, 6], [-20, 16], [20, 16]]),
    guard: (s) => (s.hero ? [{ id: 'shield', pixels: paintShield(s.tint), x: s.hero.x + 27 * s.cell, y: s.hero.mid, move: 'pop', delayMs: 0, durationMs: SUPPORT_MS }] : []),
    hex: (s) => [0.78, 0.5, 0.22].map((up, i) => (
        { id: `bind-${i}`, pixels: paintRing(s.tint, 46, 13), x: s.foe.x, y: s.floor - s.foe.h * up, dy: -14 * s.cell, move: 'travel' as const, delayMs: i * 60, durationMs: SUPPORT_MS }
    )),
    veil: (s) => (s.hero ? [-12, 12].map((dx, i) => (
        { id: `smoke-${i}`, pixels: paintSmoke(s.tint), x: s.hero!.x + dx * s.cell, y: s.floor - (10 + i * 20) * s.cell, move: 'pop' as const, delayMs: i * 60, durationMs: SUPPORT_MS }
    )) : []),
    flee: () => [],
};

/** 맞는 자리는 적의 칸 가운데보다 주인공 쪽이다(폭의 비율) — 맞는 자세는 몸이 앞으로 몰린다(대부분 0.03, 늑대는 0.26). */
const HIT_NEAR_SIDE = 0.15;
const isHitMotion = (motion: SkillMotionId): boolean => MELEE_MOTIONS.has(motion) || RANGED_MOTIONS.has(motion);

/** 이번 행동의 효과 조각 — 주인공이 없는 무대(가장 낮은 가로 줄)에서는 적에게 닿는 조각만 남는다. */
export const getSkillEffectPieces = ({ motion, tint }: CombatAct, { cell, floorY, enemy, hero }: Pick<CombatStageLayout, 'cell' | 'floorY' | 'enemy' | 'hero'>): EffectPiece[] => BUILD[motion]({
    tint, cell, floor: floorY,
    foe: { x: enemy.centerX - (isHitMotion(motion) ? enemy.width * HIT_NEAR_SIDE : 0), mid: floorY - enemy.lift - enemy.height * 0.5, w: enemy.width, h: enemy.height },
    hero: hero ? { x: hero.centerX, mid: floorY - hero.height * 0.55, h: hero.height, hand: hero.centerX + hero.width * 0.4 } : null,
}).map((piece) => ({ dx: 0, dy: 0, ...piece }));
