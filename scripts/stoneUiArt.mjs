/** 돌 재료의 그림 — 칸 지도를 그리는 순수 함수들(scripts/build_stone_ui.mjs가 PNG로 만든다). 색은 `[r, g, b, a?]`, 빈칸은 null이다. */
import { FIELD_ROAD_PALETTE } from '../src/data/fieldRoadPalette.ts';

export const STONE_CELL_PIXELS = 6;

const { rockDeep, rockDark, rockMid, rockGlint, aetherDeep, aether, aetherLight } = FIELD_ROAD_PALETTE;
const mix = (a, b, t) => a.map((value, i) => Math.round(value + (b[i] - value) * t));
const VOID = [8, 10, 16];

/** 판의 돌 — 돌기둥의 그늘진 쪽이다. 밝은 글자가 읽히도록 어둡다. */
const FACE = mix(rockDeep, VOID, 0.22);
const SLAB = {
    outline: VOID, face: FACE, hi: mix(rockMid, rockDark, 0.35), side: rockDark, lo: mix(FACE, VOID, 0.55), glint: mix(rockGlint, rockMid, 0.55),
};

const blank = (w, h) => ({ w, h, px: Array(w * h).fill(null) });
const set = (s, x, y, color) => { if (x >= 0 && y >= 0 && x < s.w && y < s.h) s.px[y * s.w + x] = color; };
const rect = (s, x, y, w, h, color) => { for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) set(s, i, j, color); };
/** 결정론 잡음 0 ~ 1 */
const grain = (x, y, seed) => {
    let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};

/** 귀가 계단으로 깎인 판의 안쪽인가 — `cut`은 귀에서 깎아 낸 칸 수 */
const insideCut = (x, y, w, h, cut) => {
    const dx = Math.min(x, w - 1 - x);
    const dy = Math.min(y, h - 1 - y);
    return dx >= 0 && dy >= 0 && dx + dy >= cut;
};

/** 솟은 판 — 윤곽 → 윗변 빛 · 아랫변 그늘 → 면. `lip`은 아래로 보이는 두께(칸)다. */
const raised = (size, cut, tone, lip = 0) => {
    const s = blank(size, size);
    const h = size - lip;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            if (!insideCut(x, y, size, size, cut)) continue;
            const inFace = insideCut(x - 1, y - 1, size - 2, h - 2, cut);
            if (!inFace) { set(s, x, y, y >= h - 1 && y < size - 1 && insideCut(x - 1, y, size - 2, size - 1, cut) ? tone.lip ?? tone.lo : tone.outline); continue; }
            const core = insideCut(x - 2, y - 2, size - 4, h - 4, cut);
            if (core) { set(s, x, y, tone.face); continue; }
            const top = y - 1 <= Math.min(x - 1, size - 2 - x) + cut - 1 && y < h / 2;
            const bottom = h - 2 - y <= Math.min(x - 1, size - 2 - x) + cut - 1 && y >= h / 2;
            set(s, x, y, top ? tone.hi : bottom ? tone.lo : x < size / 2 ? tone.side : tone.lo);
        }
    }
    return s;
};

/** 파인 홈 — 빛이 반대다: 윗변이 그늘이고 아랫변이 빛을 받는다. */
const sunken = (size, cut, tone) => {
    const s = blank(size, size);
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            if (!insideCut(x, y, size, size, cut)) continue;
            const core = insideCut(x - 1, y - 1, size - 2, size - 2, cut);
            set(s, x, y, core ? tone.face : y >= size / 2 && size - 1 - y <= Math.min(x, size - 1 - x) + cut - 1 ? tone.hi : tone.lo);
        }
    }
    return s;
};

/** 단추의 돌 — 같은 모양에 의미 색을 먹인다. 두께(lip) 2칸이 눌리는 단추로 읽힌다. */
const keyTone = (face, hi, lo) => ({ outline: VOID, face, hi, side: mix(face, hi, 0.4), lo, lip: mix(lo, VOID, 0.35) });
const GOLD = keyTone([226, 176, 86], [255, 232, 170], [176, 122, 46]);
const WILL = keyTone(mix(FACE, [47, 127, 184], 0.46), mix([47, 127, 184], [108, 196, 245], 0.5), mix(FACE, [24, 62, 96], 0.6));
const GOOD = keyTone(mix(FACE, [66, 140, 94], 0.4), mix([66, 140, 94], [143, 220, 172], 0.4), mix(FACE, [26, 66, 44], 0.6));
/** 되돌릴 수 없는 행동 — 붉은 기가 도는 돌. */
const PERIL = keyTone(mix(FACE, [180, 64, 95], 0.42), mix([180, 64, 95], [242, 125, 154], 0.4), mix(FACE, [86, 26, 44], 0.6));
const STEEL = keyTone(mix(rockDark, FACE, 0.3), rockGlint, mix(rockDeep, VOID, 0.2));
const PLAIN = keyTone(mix(FACE, rockDark, 0.22), mix(rockDark, rockMid, 0.2), mix(FACE, VOID, 0.45));
const OFF = keyTone(mix(FACE, VOID, 0.18), mix(FACE, rockDark, 0.3), mix(FACE, VOID, 0.45));

const TABLET = { outline: VOID, face: mix(FACE, rockDark, 0.34), hi: mix(rockDark, rockMid, 0.45), side: mix(FACE, rockDark, 0.6), lo: mix(FACE, VOID, 0.4) };
/** 빛이 든 돌 — 고른 기술. 테두리로 에테르가 흐른다. */
const TABLET_LIT = { outline: mix(aetherDeep, VOID, 0.35), face: mix(FACE, aetherDeep, 0.42), hi: aether, side: aether, lo: mix(aether, aetherDeep, 0.45) };
const SOCKET = { face: mix(FACE, VOID, 0.52), hi: mix(rockDark, rockMid, 0.1), lo: VOID };
const TAG = { outline: VOID, face: mix(FACE, VOID, 0.2), hi: mix(rockDark, FACE, 0.2), side: mix(rockDark, FACE, 0.5), lo: mix(FACE, VOID, 0.5) };

/** 판의 결 — 되풀이되는 바탕(64 × 64칸). 점무늬와 가는 금 몇 줄이고 면 색에서 크게 벗어나지 않는다. */
const CRACKS = [
    { x: 9, y: 14, path: 'RRDRRRDDRDRR' }, { x: 40, y: 6, path: 'DDLDDLDLLD' }, { x: 47, y: 38, path: 'RRRDRRDRRRD' }, { x: 18, y: 47, path: 'RDRRDDRDD' },
];
const STEP = { R: [1, 0], L: [-1, 0], D: [0, 1] };
const paintGrain = () => {
    const s = blank(64, 64);
    for (let y = 0; y < 64; y += 1) {
        for (let x = 0; x < 64; x += 1) {
            const coarse = grain(x >> 2, y >> 1, 11);
            const fine = grain(x, y, 12);
            const light = coarse > 0.72 && fine > 0.45;
            const dark = coarse < 0.26 && fine > 0.5;
            set(s, x, y, light ? mix(FACE, rockDark, 0.2) : dark ? mix(FACE, VOID, 0.2) : FACE);
        }
    }
    for (const crack of CRACKS) {
        let { x, y } = crack;
        for (const move of crack.path) {
            set(s, x, y, mix(FACE, VOID, 0.6));
            set(s, x, y + 1, mix(FACE, rockDark, 0.42));
            x += STEP[move][0];
            y += STEP[move][1];
        }
    }
    return s;
};

/** 판 윗변에 새긴 되돌림의 글자 — 가운데 마름모 빛과 양옆으로 흐르는 획. 돌기둥 앞면의 홈과 같은 빛이다. */
const GLYPHS = [
    { x: 6, bars: [[0, 1, 1, 3], [2, 1, 2, 1]] }, { x: 14, bars: [[0, 1, 4, 1], [3, 2, 1, 2]] }, { x: 24, bars: [[0, 3, 5, 1], [1, 1, 1, 2]] },
];
const paintRune = () => {
    const w = 77;
    const mid = 38;
    const s = blank(w, 5);
    for (let x = 0; x < w; x += 1) {
        const reach = Math.abs(x - mid);
        if (reach > 36) continue;
        rect(s, x, 1, 1, 3, mix(FACE, VOID, 0.72));
        set(s, x, 4, mix(rockDark, rockMid, 0.2));
    }
    const bar = (x, y, bw, bh, dim) => rect(s, x, y, bw, bh, dim ? aetherDeep : aether);
    for (const { x, bars } of GLYPHS) {
        for (const [dx, dy, bw, bh] of bars) {
            bar(x + dx, dy, bw, bh, x < 12);
            bar(w - 1 - x - dx - bw + 1, dy, bw, bh, x < 12);
        }
    }
    for (let dy = -2; dy <= 2; dy += 1) {
        const half = 3 - Math.abs(dy);
        for (let dx = -half; dx <= half; dx += 1) set(s, mid + dx, 2 + dy, Math.abs(dx) + Math.abs(dy) <= 1 ? aetherLight : Math.abs(dx) === half ? aetherDeep : aether);
    }
    return s;
};

/** 예고의 판 — 모양이 행동이다: 공격은 둥근 판, 강타는 붉은 마름모(방어 자세는 판 없이 방패 그림 하나다). */
const shaped = (w, h, inside, tone) => {
    const s = blank(w, h);
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            if (!inside(x, y)) continue;
            const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !inside(x + dx, y + dy));
            const nearTop = !inside(x, y - 2) || !inside(x - 2, y);
            const nearBottom = !inside(x, y + 2) || !inside(x + 2, y);
            set(s, x, y, edge ? tone.outline : nearTop ? tone.hi : nearBottom ? tone.lo : tone.face);
        }
    }
    return s;
};
const DISC = { outline: VOID, face: mix(rockDark, FACE, 0.2), hi: rockMid, lo: mix(FACE, VOID, 0.2) };
const THREAT = { outline: VOID, face: [226, 92, 116], hi: [255, 168, 180], lo: [150, 44, 70] };
const within = (w, h, test) => (x, y) => x >= 0 && y >= 0 && x < w && y < h && test(x, y);

export const STONE_SHEETS = Object.freeze({
    slab: () => raised(16, 2, SLAB),
    grain: paintGrain,
    rune: paintRune,
    socket: () => sunken(12, 1, SOCKET),
    'key-gold': () => raised(16, 2, GOLD, 2),
    'key-will': () => raised(16, 2, WILL, 2),
    'key-good': () => raised(16, 2, GOOD, 2),
    'key-peril': () => raised(16, 2, PERIL, 2),
    'key-steel': () => raised(16, 2, STEEL, 2),
    'key-plain': () => raised(16, 2, PLAIN, 2),
    'key-off': () => raised(16, 2, OFF, 2),
    tablet: () => raised(12, 1, TABLET),
    'tablet-lit': () => raised(12, 1, TABLET_LIT),
    tag: () => raised(12, 1, TAG),
    'mark-disc': () => shaped(18, 18, within(18, 18, (x, y) => (x - 8.5) ** 2 + (y - 8.5) ** 2 <= 80), DISC),
    'mark-diamond': () => shaped(21, 21, within(21, 21, (x, y) => Math.abs(x - 10) + Math.abs(y - 10) <= 10), THREAT),
});
