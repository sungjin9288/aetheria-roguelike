import type { FieldRoadColorKey } from '../data/fieldRoadPalette';
import { blank, fillRect, grain, outline, setPx, type FieldRoadSprite } from './fieldRoadSprites';

/**
 * 제국 돌기둥(2026-12-25, docs/design/overhaul-2026-12/WORLD_MOOD_PLAN.md §3-A) — 쓰러진 자의 에테르를 모아 되돌려 보내는 돌이다. 모든 길 지도의 입구 곁에
 * 하나씩 서서 어디서 쓰러져도 돌아올 곳이 보인다. 어느 바이옴에서나 같은 조각이다(색은 바꿔 끼우지 않는 key만 — 바위 · 돌 · 에테르).
 * 비전의 오벨리스크(어두운 돌 · 뾰족한 수정)와 달리 닳은 밝은 돌에 계단 받침과 머리돌을 얹은 기둥이고, 앞면의 홈으로 에테르가 흐른다.
 */

type Key = FieldRoadColorKey;

const WIDTH = 34;
const HEIGHT = 84;
const CENTER = 17;
const SHAFT_TOP = 25;
const SHAFT_BOTTOM = 67;
const CAP_TOP = 14;
const LIGHT_Y = 7;
/** 홈에 남은 에테르 획 — 시작 높이와 길이, 옆으로 새긴 글자의 쪽 */
const STROKES: readonly { y: number; length: number; side: -1 | 1 }[] = [
    { y: 30, length: 6, side: 1 },
    { y: 40, length: 5, side: -1 },
    { y: 49, length: 7, side: 1 },
    { y: 60, length: 3, side: -1 },
];

/** 깎은 돌 한 단 — 윗면은 달빛을 받고 왼쪽이 밝다. 밑변은 그늘이다. */
const paintSlab = (s: FieldRoadSprite, halfWidth: number, top: number, bottom: number): void => {
    for (let y = top; y <= bottom; y += 1) {
        for (let x = CENTER - halfWidth; x < CENTER + halfWidth; x += 1) {
            const rel = (x + 0.5 - CENTER) / halfWidth;
            let key: Key = rel < -0.55 ? 'rockGlint' : rel < 0.35 ? 'stoneLight' : rel < 0.75 ? 'rockMid' : 'stone';
            if (y === top) key = rel < 0.7 ? 'rockGlint' : 'stoneLight';
            else if (y === bottom) key = rel < 0.35 ? 'rockMid' : 'rockDark';
            else if (grain(x >> 1, y, 230) < 0.1) key = key === 'rockGlint' ? 'stoneLight' : 'rockMid';
            setPx(s, x, y, key);
        }
    }
};

/** 기둥 몸 — 위로 갈수록 조금 가늘다. 닳은 자국은 세로로 흐른다. */
const paintShaft = (s: FieldRoadSprite): void => {
    for (let y = SHAFT_TOP; y <= SHAFT_BOTTOM; y += 1) {
        const halfWidth = y < 44 ? 8 : 9;
        for (let x = CENTER - halfWidth; x < CENTER + halfWidth; x += 1) {
            const rel = (x + 0.5 - CENTER) / halfWidth;
            let key: Key = rel < -0.65 ? 'rockGlint' : rel < 0.3 ? 'stoneLight' : rel < 0.72 ? 'rockMid' : 'stone';
            if (grain(x, y >> 2, 231) < 0.12) key = key === 'rockGlint' ? 'stoneLight' : key === 'stoneLight' ? 'rockMid' : 'stone';
            // 머리돌 바로 밑은 그늘이다
            if (y < SHAFT_TOP + 2) key = rel < 0.3 ? 'rockMid' : 'rockDark';
            setPx(s, x, y, key);
        }
    }
};

/** 앞면의 홈과 그 안을 흐르는 에테르 — 획마다 옆으로 짧게 새긴 글자가 하나씩 붙는다. */
const paintGroove = (s: FieldRoadSprite): void => {
    fillRect(s, CENTER - 2, SHAFT_TOP + 3, 4, SHAFT_BOTTOM - SHAFT_TOP - 5, 'rockDark');
    fillRect(s, CENTER - 2, SHAFT_TOP + 3, 1, SHAFT_BOTTOM - SHAFT_TOP - 5, 'rockDeep');
    fillRect(s, CENTER + 2, SHAFT_TOP + 3, 1, SHAFT_BOTTOM - SHAFT_TOP - 5, 'rockGlint');
    STROKES.forEach(({ y, length, side }) => {
        fillRect(s, CENTER - 1, y - 1, 2, length + 2, 'aetherDeep');
        fillRect(s, CENTER - 1, y, 2, length, 'aether');
        fillRect(s, CENTER - 1, y + 1, 1, Math.max(1, length - 3), 'aetherLight');
        const from = side < 0 ? CENTER - 6 : CENTER + 3;
        fillRect(s, from, y + 1, 3, 1, 'aether');
        fillRect(s, from, y + 2, 3, 1, 'aetherDeep');
    });
};

/** 닳고 이가 나간 자리 — 떨어져 나간 머리돌의 오른쪽 귀, 몸의 왼쪽 모서리, 받침의 금. */
const CUTS: readonly (readonly [number, number])[] = [
    [28, 17], [27, 17], [26, 17], [28, 18], [27, 18], [28, 19], [8, 53], [8, 54], [8, 55], [9, 54],
];
const CRACKS: readonly (readonly [number, number])[] = [
    [25, 17], [26, 18], [27, 19], [9, 53], [9, 55], [10, 54], [24, 72], [23, 73], [23, 74], [22, 75], [8, 77], [9, 78], [9, 79],
];

const chip = (s: FieldRoadSprite): void => {
    CUTS.forEach(([x, y]) => { s.px[y * s.w + x] = null; });
    CRACKS.forEach(([x, y]) => setPx(s, x, y, 'rockDark'));
};

/** 꼭대기에 떠 있는 작은 빛 — 마름모이고, 바로 밑 머리돌 윗면이 그 빛을 받는다. */
const paintLight = (s: FieldRoadSprite): void => {
    for (let dy = -4; dy <= 4; dy += 1) {
        const halfWidth = Math.min(4, 5 - Math.abs(dy));
        for (let x = CENTER - halfWidth; x < CENTER + halfWidth; x += 1) {
            const isCore = Math.abs(dy) <= 2 && x >= CENTER - 2 && x < CENTER + 1;
            const isShade = x - CENTER + dy >= 3;
            setPx(s, x, LIGHT_Y + dy, isCore ? 'aetherLight' : isShade ? 'aetherDeep' : 'aether');
        }
    }
    fillRect(s, CENTER - 5, CAP_TOP, 9, 1, 'aetherLight');
    fillRect(s, CENTER - 4, CAP_TOP + 1, 7, 1, 'aether');
};

const makePillar = (): FieldRoadSprite => {
    const s = blank(WIDTH, HEIGHT);
    paintSlab(s, 9, 68, 71);
    paintSlab(s, 12, 71, 76);
    paintSlab(s, 15, 76, 82);
    paintShaft(s);
    paintGroove(s);
    paintSlab(s, 10, 21, 24);
    paintSlab(s, 12, 17, 21);
    paintSlab(s, 8, CAP_TOP, 17);
    chip(s);
    paintLight(s);
    return outline(s);
};

const PILLAR = makePillar();

/** 입구 곁의 제국 돌기둥 — 바이옴 · 변형이 없다 */
export const getFieldRoadPillarSprite = (): FieldRoadSprite => PILLAR;
