import type { TownColorKey } from '../data/townPalette';
import { lattice } from './fieldRoadNoise';
import { bayer, blank, fillRect, grain, outline, setPx } from './fieldRoadSprites';
import type { TownSprite } from './townHouses';

/**
 * 걷는 마을의 집이 아닌 것(2026-12, ONE_WORLD_PLAN.md §4.2) — 게시판 · 분수 · 세공사 수레 · 모래시계 제단 · 북쪽 돌문 · 푯말.
 * 길 지도의 조각과 같은 화소 크기 · 같은 빛(왼쪽 위)이다. 돌문 · 제단의 빛은 제국 돌기둥과 같은 에테르 색이다. 난수를 쓰지 않는다.
 */

/** 깎은 돌 한 단 — 윗면이 밝고 아래 · 오른쪽이 그늘이다 */
const paintSlab = (s: TownSprite, x: number, y: number, w: number, h: number): void => {
    for (let dy = 0; dy < h; dy += 1) {
        for (let dx = 0; dx < w; dx += 1) {
            const rel = dx / w;
            const worn = grain((x + dx) >> 1, y + dy, 95) < 0.12;
            const base: TownColorKey = rel < 0.12 ? 'rockGlint' : rel < 0.62 ? 'rockLight' : rel < 0.86 ? 'rockMid' : 'stone';
            setPx(s, x + dx, y + dy, dy < 2 ? 'rockGlint' : dy === h - 1 ? 'rockDark' : worn ? 'rockMid' : base);
        }
    }
};

const makeBoard = (): TownSprite => {
    const s = blank<TownColorKey>(68, 58);
    [10, 53].forEach((x) => {
        fillRect(s, x, 10, 5, 46, 'trunk');
        fillRect(s, x, 10, 1, 46, 'trunkLight');
        fillRect(s, x + 4, 10, 1, 46, 'trunkDark');
    });
    fillRect(s, 6, 12, 56, 31, 'wood');
    fillRect(s, 6, 12, 56, 2, 'woodLight');
    fillRect(s, 6, 41, 56, 2, 'woodDark');
    [21, 31].forEach((y) => fillRect(s, 6, y, 56, 1, 'woodDark'));
    // 붙인 종이 — 줄글과 붉은 못
    ([[10, 16, 12, 11], [25, 15, 11, 14], [40, 17, 14, 10], [13, 30, 13, 9], [43, 30, 12, 9], [29, 32, 10, 8]] as const).forEach(([x, y, w, h], i) => {
        fillRect(s, x + 1, y + 1, w, h, 'woodDark');
        fillRect(s, x, y, w, h, i % 2 === 0 ? 'cream' : 'paper');
        for (let line = y + 3; line < y + h - 1; line += 3) fillRect(s, x + 2, line, w - 4 - (line % 2), 1, 'plasterDark');
        fillRect(s, x + Math.floor(w / 2), y, 2, 2, 'red2');
    });
    // 작은 지붕
    for (let y = 3; y < 12; y += 1) {
        const spread = Math.floor((y - 3) / 3);
        for (let x = 5 - spread; x < 63 + spread; x += 1) setPx(s, x, y, y === 3 ? 'straw4' : y > 9 ? 'straw0' : (x + y * 3) % 9 === 0 ? 'straw1' : x < 40 ? 'straw3' : 'straw2');
    }
    return outline(s);
};

/** 분수 — 낮은 둥근 물통이라 뒤(북쪽)에 선 주인공을 가리지 않는다 */
const makeFountain = (): TownSprite => {
    const [w, h, cx, cy, rx, ry] = [64, 46, 32, 19, 29, 13];
    const s = blank<TownColorKey>(w, h);
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            const dx = (x + 0.5 - cx) / rx;
            const top = dx * dx + ((y + 0.5 - cy) / ry) ** 2;
            const side = Math.abs(dx) <= 1 && y >= cy && y <= cy + 13 + ry * Math.sqrt(Math.max(0, 1 - dx * dx));
            if (top > 1 && !side) continue;
            if (top > 1) {
                const row = Math.floor((y - cy + dx * dx * 9) / 6);
                const joint = Math.floor((y - cy + dx * dx * 9) % 6) === 5 || (x + row * 5) % 11 === 0;
                setPx(s, x, y, joint ? 'rockDark' : dx < -0.3 ? 'rockLight' : dx < 0.5 ? 'rockMid' : 'stone');
            } else if (top > 0.62) setPx(s, x, y, dx + (y - cy) / ry < -0.4 ? 'rockGlint' : top > 0.94 ? 'rockMid' : 'rockLight');
            else {
                const ripple = Math.sin(Math.sqrt(top) * 15) > 0.55;
                setPx(s, x, y, top > 0.52 ? 'waterDeep' : ripple ? 'waterShallow' : bayer(x, y) < 0.18 ? 'waterShallow' : 'water');
            }
        }
    }
    // 가운데 물기둥
    for (let y = 2; y < 20; y += 1) {
        const half = y < 6 ? 1 : 2;
        for (let x = cx - half; x < cx + half; x += 1) setPx(s, x, y, x < cx ? 'waterLight' : 'waterShallow');
    }
    [[-6, 7], [-8, 11], [5, 6], [8, 10], [-4, 4], [3, 4], [-9, 16], [9, 15]].forEach(([dx, y]) => fillRect(s, cx + dx, y, 1, 2, 'waterLight'));
    fillRect(s, cx - 6, 18, 12, 2, 'waterLight');
    return outline(s);
};

const paintWheel = (s: TownSprite, cx: number, cy: number, radius: number): void => {
    for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
            const d = Math.hypot(dx, dy);
            if (d > radius + 0.3) continue;
            const spoke = dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
            const key: TownColorKey | null = d > radius - 2.2 ? (dx + dy < 0 ? 'beamLight' : 'beam') : d < 2 ? 'gold' : spoke ? 'beam' : 'outline';
            setPx(s, cx + dx, cy + dy, key);
        }
    }
};

/** 뾰족한 결정 하나 */
const paintCrystal = (s: TownSprite, cx: number, bottom: number, height: number, half: number): void => {
    for (let y = 0; y < height; y += 1) {
        const w = Math.max(1, Math.round(half * Math.min(1, (y + 1) / (height * 0.45))));
        for (let dx = -w; dx < w; dx += 1) setPx(s, cx + dx, bottom - height + 1 + y, dx < -w / 3 ? 'aetherLight' : dx < w / 3 ? 'aether' : 'aetherDeep');
    }
};

/** 세공사 수레 — 노란 줄무늬 천막 아래 결정을 늘어놓았다 */
const makeCart = (): TownSprite => {
    const s = blank<TownColorKey>(86, 74);
    [[14, 24], [69, 24]].forEach(([x, y]) => {
        fillRect(s, x, y, 3, 26, 'beam');
        fillRect(s, x, y, 1, 26, 'beamLight');
    });
    fillRect(s, 17, 24, 52, 20, 'beamDark');
    [[25, 15, 5], [36, 20, 6], [48, 13, 5], [59, 17, 5]].forEach(([x, height, half]) => paintCrystal(s, x, 44, height, half));
    fillRect(s, 8, 44, 70, 4, 'woodLight');
    fillRect(s, 8, 47, 70, 1, 'woodDark');
    for (let y = 48; y < 62; y += 1) {
        for (let x = 11; x < 75; x += 1) setPx(s, x, y, (y - 48) % 7 === 6 ? 'woodDark' : x < 30 ? 'woodLight' : 'wood');
    }
    fillRect(s, 76, 50, 9, 3, 'beam');
    paintWheel(s, 23, 63, 9);
    paintWheel(s, 62, 63, 9);
    for (let y = 3; y < 28; y += 1) {
        const spread = Math.floor((y - 3) / 2.6);
        for (let x = 14 - spread; x < 72 + spread; x += 1) {
            const band = Math.floor((x + 5) / 9) % 2 === 0;
            if (y > 23 && (x + 5) % 9 < y - 23) continue;
            const shade = y > 22 || x > 66;
            setPx(s, x, y, y === 3 ? 'straw4' : band ? (shade ? 'straw2' : 'straw3') : shade ? 'clothShade' : 'cloth');
        }
    }
    return outline(s);
};

/** 모래시계 제단 — 두 단 돌 위에 금테 모래시계 */
const makeHourglass = (): TownSprite => {
    const s = blank<TownColorKey>(66, 82);
    paintSlab(s, 3, 68, 60, 12);
    paintSlab(s, 11, 57, 44, 12);
    fillRect(s, 28, 62, 10, 4, 'aetherDeep');
    fillRect(s, 30, 63, 6, 2, 'aether');
    const [cx, top, bottom] = [33, 8, 52];
    for (let y = top; y <= bottom; y += 1) {
        const t = Math.abs(y - (top + bottom) / 2) / ((bottom - top) / 2);
        const half = Math.round(2 + 11 * t ** 0.8);
        for (let x = cx - half; x < cx + half; x += 1) {
            const upperSand = y < 30 && y > 19;
            const pile = y > 52 - (12 - Math.abs(x - cx)) * 0.9;
            const edge = x === cx - half || x === cx + half - 1;
            setPx(s, x, y, edge ? 'aetherLight' : upperSand || pile || (x === cx && y >= 30) ? (x < cx ? 'goldLight' : 'gold') : x < cx - half / 3 ? 'aether' : 'aetherDeep');
        }
    }
    [16, 47].forEach((x) => {
        fillRect(s, x, 6, 3, 49, 'gold');
        fillRect(s, x, 6, 1, 49, 'goldLight');
        fillRect(s, x + 2, 6, 1, 49, 'straw1');
    });
    [[3, 13, 40], [53, 13, 40]].forEach(([y, x, w]) => {
        fillRect(s, x, y, w, 5, 'gold');
        fillRect(s, x, y, w, 1, 'goldLight');
        fillRect(s, x, y + 4, w, 1, 'straw1');
    });
    return outline(s);
};

const paintGatePillar = (s: TownSprite, x: number, y0: number, y1: number, w: number): void => {
    for (let y = y0; y <= y1; y += 1) {
        const row = Math.floor((y - y0) / 11);
        const inRow = (y - y0) % 11;
        for (let dx = 0; dx < w; dx += 1) {
            const joint = inRow === 10 || (row % 2 === 0 ? dx === 14 : dx === 9);
            const rel = dx / w;
            const tone = lattice(row * 3 + (dx > 11 ? 1 : 0), x, 96);
            const base: TownColorKey = rel < 0.14 || inRow === 0 ? 'rockLight' : rel > 0.84 ? 'stone' : tone < 0.35 ? 'stone' : 'rockMid';
            setPx(s, x + dx, y, joint ? 'rockDark' : base);
        }
    }
};

/** 북쪽 돌문 — 두 기둥과 머리돌 사이가 에테르로 차 있다. 문 안쪽(가운데)이 마을 길과 이어진다 */
const makeGate = (): TownSprite => {
    const [w, h] = [140, 112];
    const s = blank<TownColorKey>(w, h);
    const [left, right, top, bottom] = [40, 100, 24, 106];
    for (let y = top; y <= bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
            const arch = Math.hypot((x + 0.5 - 70) / 30, Math.min(0, y - 52) / 28);
            if (arch > 1) continue;
            const flow = lattice(x >> 1, (y + x) >> 3, 97) * 0.35 + Math.sin((y + Math.sin(x / 7) * 6) / 6) * 0.16;
            const lit = 1 - arch * 0.62 + flow - 0.2 + (bayer(x, y) - 0.5) * 0.22;
            setPx(s, x, y, lit > 0.86 ? 'aetherLight' : lit > 0.42 ? 'aether' : 'aetherDeep');
        }
    }
    // 아치 안쪽의 두께
    for (let y = top - 4; y <= bottom; y += 1) {
        for (let x = left - 4; x < right + 4; x += 1) {
            const inner = Math.hypot((x + 0.5 - 70) / 30, Math.min(0, y - 52) / 28);
            const outer = Math.hypot((x + 0.5 - 70) / 35, Math.min(0, y - 52) / 33);
            if (inner > 1 && outer <= 1) setPx(s, x, y, x < 70 ? 'rockDeep' : 'rockLight');
        }
    }
    paintGatePillar(s, 12, 26, 104, 24);
    paintGatePillar(s, 104, 26, 104, 24);
    for (let y = 26; y < 52; y += 1) {
        for (let x = 36; x < 104; x += 1) {
            if (Math.hypot((x + 0.5 - 70) / 35, (y - 52) / 33) > 1) setPx(s, x, y, (x + y * 3) % 17 === 0 ? 'rockDark' : grain(x >> 1, y >> 1, 98) < 0.3 ? 'stone' : 'rockMid');
        }
    }
    paintSlab(s, 6, 13, 128, 14);
    paintSlab(s, 22, 4, 96, 10);
    [8, 100].forEach((x) => paintSlab(s, x, 103, 32, 7));
    // 머리돌과 기둥에 새긴 글자 — 에테르가 남아 있다
    [[66, 16, 8, 8], [69, 6, 2, 5]].forEach(([x, y, bw, bh]) => fillRect(s, x, y, bw, bh, 'aetherDeep'));
    fillRect(s, 68, 18, 4, 4, 'aetherLight');
    [22, 114].forEach((x) => [38, 52, 66, 80].forEach((y, i) => {
        fillRect(s, x, y, 4, 8, 'aetherDeep');
        fillRect(s, x + 1, y + 1, 2, i % 2 === 0 ? 6 : 3, 'aether');
    }));
    return outline(s);
};

/** 남쪽 길의 푯말 — 화살표가 나가는 쪽(아래)을 가리킨다 */
const makeSignpost = (): TownSprite => {
    const s = blank<TownColorKey>(36, 42);
    fillRect(s, 16, 14, 5, 26, 'trunk');
    fillRect(s, 16, 14, 1, 26, 'trunkLight');
    fillRect(s, 20, 14, 1, 26, 'trunkDark');
    fillRect(s, 2, 3, 32, 18, 'wood');
    fillRect(s, 2, 3, 32, 2, 'woodLight');
    fillRect(s, 2, 19, 32, 2, 'woodDark');
    fillRect(s, 17, 6, 3, 7, 'cream');
    [5, 4, 3, 2, 1].forEach((half, i) => fillRect(s, 18 - half, 12 + i, half * 2 + 1, 1, 'cream'));
    return outline(s);
};

/** 심연의 계단 — 돌 테두리 안에서 단마다 어두워지며 내려간다. 되돌림의 청록은 쓰지 않는다(돌기둥의 색이다) */
const makeStairs = (): TownSprite => {
    const [w, h] = [112, 84];
    const s = blank<TownColorKey>(w, h);
    const steps: readonly TownColorKey[] = ['rockLight', 'rockMid', 'stone', 'rockDark', 'rockDeep', 'violet1', 'violet0'];
    paintSlab(s, 2, 6, 108, 72);
    // 앞(아래)이 첫 단이고 안쪽(위)으로 내려간다 — 뒤로 갈수록 좁고 어둡다
    steps.forEach((color, i) => {
        const inset = 13 + i * 3;
        const y = 66 - i * 8;
        fillRect(s, inset, y, w - inset * 2, 8, color);
        fillRect(s, inset, y, w - inset * 2, 1, i < 5 ? steps[Math.max(0, i - 1)]! : 'violet2');
        fillRect(s, inset, y + 7, w - inset * 2, 1, steps[Math.min(steps.length - 1, i + 1)]!);
    });
    // 양쪽 벽 — 안으로 기운 돌
    for (let y = 14; y < 74; y += 1) {
        const depth = Math.max(0, Math.min(steps.length, Math.ceil((74 - y) / 8)));
        for (let x = 10; x < 13 + depth * 3; x += 1) {
            if (y < 74 - (depth - 1) * 8 || depth > 0) setPx(s, x, y, grain(x >> 1, y >> 1, 99) < 0.25 ? 'rockDeep' : 'rockDark');
            setPx(s, w - 1 - x, y, grain(x >> 1, y >> 1, 100) < 0.25 ? 'violet0' : 'rockDeep');
        }
    }
    // 밑바닥에서 새어 나오는 빛
    for (let y = 12; y < 26; y += 1) {
        for (let x = 34; x < w - 34; x += 1) {
            const lit = 1 - Math.hypot((x - w / 2) / 24, (y - 12) / 14) + (bayer(x, y) - 0.5) * 0.4;
            setPx(s, x, y, lit > 0.72 ? 'violet3' : lit > 0.36 ? 'violet2' : lit > 0.05 ? 'violet1' : 'violet0');
        }
    }
    // 앞 귀퉁이의 돌기둥
    [2, w - 14].forEach((x) => {
        paintSlab(s, x, 52, 12, 30);
        fillRect(s, x - 1 < 0 ? 0 : x - 1, 50, 14, 4, 'rockGlint');
    });
    return outline(s);
};

const FIXTURES = {
    board: makeBoard(), fountain: makeFountain(), cart: makeCart(), hourglass: makeHourglass(), gate: makeGate(), signpost: makeSignpost(), stairs: makeStairs(),
} as const;

export type TownFixtureLook = keyof typeof FIXTURES;

export const getTownFixtureSprite = (look: TownFixtureLook): TownSprite => FIXTURES[look];
