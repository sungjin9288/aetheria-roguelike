import { STAGE_RANGED_OUT_MS, STAGE_RANGED_RELEASE_MS, STAGE_STRIKE_OUT_MS } from '../data/combatStage';
import type { FoeAct, FoeMotionId } from '../data/foeMotion';
import type { SkillTint } from '../data/skillMotion';
import {
    LINGER_MS, disc, draw, paintArrow, paintBurst, paintCut, paintLightning, paintOrb, paintRing, paintShock, paintStab, type EffectPiece,
} from './combatSkillEffects';
import type { CombatStageLayout } from './combatStageLayout';
import type { FieldRoadPixels } from './fieldRoadPaint';
import { bayer } from './fieldRoadSprites';

/**
 * 몬스터 공격의 화소 효과(2026-12-30) — 주인공 기술(`combatSkillEffects`)과 같은 격자 · 색 · 붓을 쓰고, 오른쪽의 적에게서 왼쪽의 주인공에게로 간다.
 * 순수 함수이고 난수를 쓰지 않는다. 시각은 적이 움직이기 시작한 때부터다(반격 박자는 화면이 더한다).
 */

/** 왼쪽을 보게 뒤집는다 — 주인공 쪽 붓은 오른쪽으로 날아간다. */
export const flipPixels = ({ width, height, data }: FieldRoadPixels): FieldRoadPixels => {
    const flipped = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const from = (y * width + x) * 4;
            flipped.set(data.subarray(from, from + 4), (y * width + (width - 1 - x)) * 4);
        }
    }
    return { width, height, data: flipped };
};

const JAW = { width: 38, height: 15 } as const;
/** 이빨 한 줄 — 위턱은 아래로, 아래턱은 위로 뾰족하다 */
const paintJaw = (tint: SkillTint, upper: boolean) => draw(JAW.width, JAW.height, tint, (plot) => {
    const row = (y: number): number => (upper ? y : JAW.height - 1 - y);
    for (let x = 1; x < JAW.width - 1; x += 1) for (let y = 0; y < 3; y += 1) plot(x, row(y), y === 0 ? 0 : 1);
    [[5, 11], [12, 7], [19, 9], [26, 7], [33, 11]].forEach(([cx, length]) => {
        for (let y = 0; y < length; y += 1) {
            const half = Math.round(3 * (1 - y / length));
            for (let k = -half; k <= half; k += 1) plot(cx + k, row(y + 3), k === half && half > 0 ? 1 : 2);
        }
    });
});

/** 물린 자국 — 이빨이 파고든 구멍 두 줄과 흐르는 피(원소와 무관하게 붉다) */
const paintPunctures = () => draw(36, 26, 'blood', (plot) => {
    [[4, 5], [13, 2], [22, 2], [31, 5], [8, 17], [18, 19], [28, 17]].forEach(([x, y]) => {
        disc(plot, x, y, 1);
        for (let drop = 2; drop < 6; drop += 1) plot(x, y + drop, drop < 4 ? 1 : 0);
    });
});

/** 나란히 그어진 발톱 자국 셋 */
const paintClaws = (tint: SkillTint) => draw(38, 38, tint, (plot) => {
    [-10, 0, 10].forEach((shift, line) => {
        for (let i = 0; i <= 56; i += 1) {
            const t = i / 56;
            const thick = Math.round(Math.sin(t * Math.PI) * (line === 1 ? 2 : 1.4));
            const x = 9 + t * 19 + shift * 0.9;
            const y = 3 + t * 31 - shift * 0.35;
            for (let k = -thick; k <= thick; k += 1) plot(x + k, y, Math.abs(k) === thick && thick > 0 ? 1 : 2);
        }
    });
});

/** 부딪힌 자리에서 사방으로 튀는 굵은 금 */
const paintImpact = (tint: SkillTint) => draw(49, 49, tint, (plot) => {
    for (let ray = 0; ray < 8; ray += 1) {
        const a = (ray / 8) * Math.PI * 2 + 0.2;
        const far = ray % 2 === 0 ? 23 : 17;
        for (let r = 9; r <= far; r += 0.5) {
            const half = Math.round((1 - (r - 9) / (far - 9)) * 2);
            for (let k = -half; k <= half; k += 1) plot(24 + Math.cos(a) * r - Math.sin(a) * k, 24 + Math.sin(a) * r + Math.cos(a) * k, k === 0 ? 2 : 1);
        }
    }
});

const BREATH_HEIGHT = 46;
/** 입에서 주인공까지 벌어지는 숨결 — 오른쪽 끝이 입이다 */
const paintBreath = (tint: SkillTint, width: number) => draw(width, BREATH_HEIGHT, tint, (plot) => {
    const mid = (BREATH_HEIGHT - 1) / 2;
    for (let x = 0; x < width; x += 1) {
        const along = 1 - x / width;
        const half = 2 + along * 19 + Math.sin(x * 0.55) * 1.6 * along;
        for (let k = -Math.round(half); k <= half; k += 1) {
            const edge = Math.abs(k) / half;
            if (bayer(x, k + BREATH_HEIGHT) < (edge - 0.5) * 1.5 || bayer(x + 3, k + BREATH_HEIGHT) < (along - 0.68) * 2.8) continue;
            plot(x, mid + k, edge < 0.34 ? 2 : edge < 0.74 ? 1 : 0);
        }
    }
});

interface FoeScene {
    tint: SkillTint;
    cell: number;
    floor: number;
    /** 맞는 자리 — 주인공의 몸에서 적 쪽으로 조금 치우친다 */
    x: number;
    mid: number;
    /** 나가는 자리 — 적의 손이나 입 */
    from: { x: number; y: number };
}
/** `impact`는 맞았을 때만 있는 조각이다 — 피한 공격은 날아오거나 휘두른 것만 보인다. */
type Draft = Omit<EffectPiece, 'dx' | 'dy'> & Partial<Pick<EffectPiece, 'dx' | 'dy'>> & { impact?: boolean };

const flight = STAGE_RANGED_OUT_MS - STAGE_RANGED_RELEASE_MS;
const JAW_CLOSE_MS = 90;
const onHero = (s: FoeScene, id: string, pixels: FieldRoadPixels, delayMs: number = STAGE_STRIKE_OUT_MS): Draft => (
    { id, pixels, x: s.x, y: s.mid, move: 'pop', delayMs, durationMs: LINGER_MS, impact: true }
);
const flying = (s: FoeScene, id: string, pixels: FieldRoadPixels): Draft => (
    { id, pixels, x: s.x, y: s.mid, dx: s.from.x - s.x, dy: s.from.y - s.mid, move: 'travel', delayMs: STAGE_RANGED_RELEASE_MS, durationMs: flight }
);
const jaw = (s: FoeScene, upper: boolean): Draft => {
    const side = upper ? -1 : 1;
    return {
        id: upper ? 'jaw-upper' : 'jaw-lower', pixels: paintJaw('steel', upper), x: s.x, y: s.mid + side * 7 * s.cell, dy: side * 13 * s.cell,
        move: 'travel', delayMs: STAGE_STRIKE_OUT_MS - JAW_CLOSE_MS, durationMs: JAW_CLOSE_MS,
    };
};

const BUILD: Readonly<Record<FoeMotionId, (s: FoeScene) => Draft[]>> = {
    bite: (s) => [jaw(s, true), jaw(s, false), onHero(s, 'punctures', paintPunctures())],
    claw: (s) => [onHero(s, 'claws', flipPixels(paintClaws(s.tint)))],
    slash: (s) => [onHero(s, 'cut', flipPixels(paintCut(s.tint)))],
    thrust: (s) => [{ ...onHero(s, 'stab', flipPixels(paintStab(s.tint))), dx: 18 * s.cell, move: 'travel' }],
    smash: (s) => [{ ...onHero(s, 'shock', paintShock(s.tint)), y: s.floor - 13 * s.cell }],
    ram: (s) => [onHero(s, 'impact', paintImpact(s.tint))],
    shoot: (s) => [flying(s, 'arrow', flipPixels(paintArrow(s.tint))), onHero(s, 'hit', flipPixels(paintStab(s.tint)), STAGE_RANGED_OUT_MS)],
    bolt: (s) => [flying(s, 'orb', flipPixels(paintOrb(s.tint))), onHero(s, 'splash', paintRing(s.tint, 38, 38), STAGE_RANGED_OUT_MS)],
    burst: (s) => [
        { ...onHero(s, 'sigil', paintRing(s.tint), 0), y: s.floor, durationMs: STAGE_RANGED_OUT_MS + LINGER_MS, impact: false },
        onHero(s, 'burst', paintBurst(s.tint), STAGE_RANGED_OUT_MS),
    ],
    fall: (s) => [
        { id: 'lightning', pixels: paintLightning(s.tint), x: s.x, y: s.floor - 50 * s.cell, move: 'settle', delayMs: STAGE_RANGED_OUT_MS - 40, durationMs: LINGER_MS },
        { ...onHero(s, 'ground', paintRing(s.tint), STAGE_RANGED_OUT_MS), y: s.floor },
    ],
    breath: (s) => {
        // 주인공의 몸을 지나 조금 더 뻗는다
        const width = Math.max(24, Math.round((s.from.x - s.x) / s.cell) + 14);
        return [{
            id: 'breath', pixels: paintBreath(s.tint, width), x: s.from.x - (width * s.cell) / 2, y: (s.from.y + s.mid) / 2,
            move: 'stream', delayMs: STAGE_RANGED_RELEASE_MS, durationMs: flight + LINGER_MS,
        }];
    },
};

/** 맞는 자리 · 나가는 자리(몸 크기의 비율) */
const NEAR_SIDE = 0.1;
const MUZZLE = { side: 0.36, up: 0.6 } as const;

/** 이 적의 이번 공격이 그리는 조각 — 주인공이 없는 무대(가장 낮은 가로 줄)에는 맞는 사람이 없어 그리지 않는다. */
export const getFoeEffectPieces = (
    { motion, tint }: FoeAct,
    { cell, floorY, enemy, hero }: Pick<CombatStageLayout, 'cell' | 'floorY' | 'enemy' | 'hero'>,
    hit = true,
): EffectPiece[] => (hero ? BUILD[motion]({
    tint, cell, floor: floorY,
    x: hero.centerX + hero.width * NEAR_SIDE,
    mid: floorY - hero.height * 0.5,
    from: { x: enemy.centerX - enemy.width * MUZZLE.side, y: floorY - enemy.lift - enemy.height * MUZZLE.up },
}).filter((piece) => hit || !piece.impact).map(({ impact: _impact, ...piece }) => ({ dx: 0, dy: 0, ...piece })) : []);
