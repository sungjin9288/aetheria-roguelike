import type { TownColorKey } from '../data/townPalette';
import { lattice } from './fieldRoadNoise';
import { bayer, blank, fillRect, grain, outline, setPx, type FieldRoadSprite } from './fieldRoadSprites';
import { stampTownIcon, type TownIconName } from './townIcons';

/**
 * 걷는 마을의 집(2026-12, ONE_WORLD_PLAN.md §4.2) — 여관 · 대장간 · 훈련장 · 잡화점. 길 지도의 조각과 같은 화소 크기(칸당 48px) · 같은 빛(왼쪽 위)이다.
 * 집마다 지붕 색 · 둥근 간판 · 앞에 놓인 것이 다르다. 색은 팔레트 key만 쓰고 난수를 쓰지 않는다(무늬는 화소 좌표의 해시).
 */

export type TownSprite = FieldRoadSprite<TownColorKey>;
type Ramp = readonly [TownColorKey, TownColorKey, TownColorKey, TownColorKey, TownColorKey];

const BLUE: Ramp = ['blue0', 'blue1', 'blue2', 'blue3', 'blue4'];
const RED: Ramp = ['red0', 'red1', 'red2', 'red3', 'red4'];
const GREEN: Ramp = ['green0', 'green1', 'green2', 'green3', 'green4'];
const VIOLET: Ramp = ['violet0', 'violet1', 'violet2', 'violet3', 'violet4'];

const WIDTH = 132;
const HEIGHT = 114;
const CENTER = WIDTH / 2;
const ROOF = { top: 9, bottom: 64, ridgeHalf: 45, eaveHalf: 63 };
const WALL = { left: 14, right: 117, top: 62, bottom: 112, base: 103 };
const SHINGLE_W = 11;
const SHINGLE_H = 7;
const SIGN = { y: 36, radius: 16 };

const step = (ramp: Ramp, level: number): TownColorKey => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(level)))];

/** 지붕 — 위가 좁은 판에 기와 줄을 어긋나게 얹는다. 왼쪽 위가 밝고 줄마다 밑이 그늘이다 */
const paintRoof = (s: TownSprite, ramp: Ramp): void => {
    const { top, bottom, ridgeHalf, eaveHalf } = ROOF;
    for (let y = top; y <= bottom; y += 1) {
        const t = (y - top) / (bottom - top);
        const half = Math.round(ridgeHalf + (eaveHalf - ridgeHalf) * t);
        const band = Math.floor((y - top) / SHINGLE_H);
        const inBand = (y - top) % SHINGLE_H;
        for (let x = CENTER - half; x < CENTER + half; x += 1) {
            const shifted = x + (band % 2) * Math.floor(SHINGLE_W / 2);
            const tile = Math.floor(shifted / SHINGLE_W);
            const rel = (x + 0.5 - CENTER) / half;
            let level = 2.35 - rel * 0.75 - t * 0.35 + (lattice(tile, band, 90) - 0.5) * 0.7 + (bayer(x, y) - 0.5) * 0.7;
            if (inBand === SHINGLE_H - 1) level -= 1.2;
            else if (shifted % SHINGLE_W === 0) level -= 0.9;
            else if (inBand === 0) level += 0.45;
            if (y < top + 3) level = y === top ? 4 : 3.4 - rel * 0.6;
            else if (y === top + 3) level = 1;
            if (y > bottom - 3) level = y === bottom - 2 ? 3 - rel * 0.5 : 1 - (y - bottom + 1);
            setPx(s, x, y, step(ramp, level));
        }
    }
};

const paintStoneRow = (s: TownSprite, x0: number, x1: number, y0: number, y1: number): void => {
    for (let y = y0; y <= y1; y += 1) {
        const row = Math.floor((y - y0) / 5);
        for (let x = x0; x <= x1; x += 1) {
            const shifted = x + (row % 2) * 6;
            const joint = shifted % 12 === 0 || (y - y0) % 5 === 4;
            const tone = lattice(Math.floor(shifted / 12), row, 91);
            const lit = (y - y0) % 5 === 0 || shifted % 12 === 1;
            setPx(s, x, y, joint ? 'rockDark' : lit ? 'rockLight' : tone < 0.35 ? 'stone' : 'rockMid');
        }
    }
};

/** 벽 — 회벽에 나무 뼈대(대장간은 돌벽), 처마 밑은 그늘, 아래는 돌 기단 */
const paintWall = (s: TownSprite, stone: boolean): void => {
    const { left, right, top, bottom, base } = WALL;
    if (stone) paintStoneRow(s, left, right, top, base - 1);
    else {
        for (let y = top; y < base; y += 1) {
            for (let x = left; x <= right; x += 1) {
                const shade = y < top + 7 || x > right - 9;
                const speck = grain(x >> 1, y, 92);
                setPx(s, x, y, shade ? (speck < 0.12 ? 'plasterDark' : 'plaster') : speck < 0.1 ? 'plaster' : 'plasterLight');
            }
        }
        [left, CENTER - 16, CENTER + 12, right - 3].forEach((x) => {
            fillRect(s, x, top, 4, base - top, 'beam');
            fillRect(s, x, top + 5, 1, base - top - 5, 'beamLight');
            fillRect(s, x + 3, top, 1, base - top, 'beamDark');
        });
        fillRect(s, left, base - 3, right - left + 1, 3, 'beam');
    }
    fillRect(s, left, top + 1, right - left + 1, 4, 'beamDark');
    paintStoneRow(s, left - 2, right + 2, base, bottom - 1);
};

/** 불 켜진 창 — 창살 네 칸, 왼쪽 위가 가장 밝다 */
const paintWindow = (s: TownSprite, x: number, y: number): void => {
    fillRect(s, x, y, 17, 18, 'beamDark');
    fillRect(s, x + 1, y + 1, 15, 1, 'beamLight');
    [[2, 2], [9, 2], [2, 9], [9, 9]].forEach(([dx, dy], i) => {
        fillRect(s, x + dx, y + dy, 6, 6, i === 3 ? 'glowDeep' : 'glow');
        fillRect(s, x + dx, y + dy, i === 0 ? 5 : 3, i === 0 ? 4 : 2, 'glowLight');
    });
    fillRect(s, x - 1, y + 17, 19, 2, 'beamLight');
};

const paintDoor = (s: TownSprite, halfWidth: number, top: number): void => {
    const { bottom } = WALL;
    for (let y = top; y < bottom; y += 1) {
        const inset = Math.max(0, 4 - (y - top)) + (y - top < 2 ? 1 : 0);
        for (let x = CENTER - halfWidth - 2 + inset; x < CENTER + halfWidth + 2 - inset; x += 1) {
            const edge = x < CENTER - halfWidth + inset || x >= CENTER + halfWidth - inset || y < top + 2;
            const plank = (x - CENTER + 40) % 5 === 0;
            setPx(s, x, y, edge ? 'beamDark' : plank ? 'woodDark' : x < CENTER - 3 ? 'woodLight' : 'wood');
        }
    }
    fillRect(s, CENTER + halfWidth - 5, Math.floor((top + bottom) / 2) + 2, 2, 3, 'gold');
};

const paintChimney = (s: TownSprite, x: number, width: number, top: number): void => {
    paintStoneRow(s, x, x + width - 1, top, 26);
    fillRect(s, x - 1, top, width + 2, 3, 'rockLight');
    fillRect(s, x - 1, top + 3, width + 2, 1, 'rockDeep');
    fillRect(s, x + width - 2, top + 4, 2, 22 - top, 'rockDark');
};

/** 지붕에 건 둥근 간판 */
const paintSign = (s: TownSprite, icon: TownIconName): void => {
    const { y: cy, radius } = SIGN;
    for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
            const d = Math.hypot(dx + 0.5, dy + 0.5);
            if (d > radius) continue;
            const rim = d > radius - 3;
            const lit = dx + dy < 0;
            setPx(s, CENTER + dx, cy + dy, d > radius - 1 ? 'outline' : rim ? (lit ? 'beamLight' : 'beam') : lit || d < radius - 6 ? 'cream' : 'paper');
        }
    }
    stampTownIcon(s, icon, CENTER, cy);
};

const makeHouse = (ramp: Ramp, icon: TownIconName, options: { stone?: boolean; chimney?: readonly [x: number, width: number, top: number] }, dress: (s: TownSprite) => void): TownSprite => {
    const s = blank<TownColorKey>(WIDTH, HEIGHT);
    if (options.chimney) paintChimney(s, ...options.chimney);
    paintWall(s, options.stone === true);
    dress(s);
    paintRoof(s, ramp);
    paintSign(s, icon);
    return outline(s);
};

const paintBarrel = (s: TownSprite, x: number, bottom: number): void => {
    for (let dy = 0; dy < 17; dy += 1) {
        const inset = dy < 2 || dy > 14 ? 1 : 0;
        for (let dx = inset; dx < 13 - inset; dx += 1) {
            const hoop = dy === 3 || dy === 13;
            setPx(s, x + dx, bottom - 16 + dy, hoop ? 'rockDark' : dx % 4 === 3 ? 'woodDark' : dx < 5 ? 'woodLight' : 'wood');
        }
    }
};

/** 줄무늬 차양 — 잡화점 앞 */
const paintAwning = (s: TownSprite, stripe: TownColorKey, stripeDark: TownColorKey): void => {
    for (let y = 65; y < 79; y += 1) {
        const spread = Math.floor((y - 65) / 4);
        for (let x = WALL.left - 2 - spread; x <= WALL.right + 2 + spread; x += 1) {
            const band = Math.floor((x + 6) / 9) % 2 === 0;
            const scallop = y > 75 && (x + 6) % 9 < (y - 75);
            if (scallop) continue;
            const shade = y < 68 || y > 75;
            setPx(s, x, y, band ? (shade ? stripeDark : stripe) : shade ? 'clothShade' : 'cloth');
        }
    }
};

const makeInn = (): TownSprite => makeHouse(BLUE, 'moon', { chimney: [90, 13, 1] }, (s) => {
    paintWindow(s, 25, 73);
    paintWindow(s, 90, 73);
    paintDoor(s, 10, 78);
});

/** 대장간 — 돌벽 · 굵은 굴뚝 · 붉게 달은 화덕 · 모루 */
const makeSmithy = (): TownSprite => makeHouse(RED, 'hammer', { stone: true, chimney: [88, 20, 0] }, (s) => {
    paintDoor(s, 10, 78);
    // 화덕
    fillRect(s, 20, 76, 25, 24, 'rockDeep');
    fillRect(s, 22, 79, 21, 20, 'outline');
    for (let y = 82; y < 99; y += 1) {
        for (let x = 23; x < 42; x += 1) {
            const heat = (y - 82) / 17 + lattice(x >> 1, y >> 1, 94) * 0.5 - Math.abs(x - 32) / 26;
            if (heat > 0.32) setPx(s, x, y, heat > 0.95 ? 'glowLight' : heat > 0.66 ? 'glow' : heat > 0.46 ? 'glowDeep' : 'red2');
        }
    }
    // 모루
    fillRect(s, 87, 91, 24, 4, 'rockMid');
    fillRect(s, 87, 91, 24, 1, 'rockGlint');
    fillRect(s, 82, 92, 6, 2, 'rockLight');
    fillRect(s, 94, 95, 10, 5, 'rockDark');
    fillRect(s, 90, 100, 18, 4, 'stone');
    fillRect(s, 88, 104, 22, 8, 'trunk');
    fillRect(s, 88, 104, 22, 2, 'trunkLight');
});

/** 훈련장 — 넓은 두 짝 문과 벽에 건 깃발 둘 */
const makeHall = (): TownSprite => makeHouse(VIOLET, 'swords', {}, (s) => {
    paintDoor(s, 15, 76);
    fillRect(s, CENTER - 1, 79, 2, 33, 'beamDark');
    [22, 92].forEach((x) => {
        fillRect(s, x - 1, 71, 20, 2, 'gold');
        for (let y = 73; y < 100; y += 1) {
            const tip = Math.max(0, y - 92);
            for (let dx = tip; dx < 18 - tip; dx += 1) {
                setPx(s, x + dx, y, dx < 2 || dx > 15 ? 'gold' : dx < 7 ? 'violet3' : dx < 13 ? 'violet2' : 'violet1');
            }
        }
        fillRect(s, x + 8, 78, 2, 11, 'goldLight');
        fillRect(s, x + 5, 81, 8, 2, 'goldLight');
    });
});

/** 잡화점 — 줄무늬 차양 · 진열창 · 통과 상자 */
const makeShop = (): TownSprite => makeHouse(GREEN, 'pouch', {}, (s) => {
    paintDoor(s, 10, 78);
    paintWindow(s, 24, 80);
    paintWindow(s, 91, 80);
    paintAwning(s, 'green2', 'green1');
    paintBarrel(s, 15, 112);
    paintBarrel(s, 105, 112);
    fillRect(s, 89, 101, 15, 11, 'wood');
    fillRect(s, 89, 101, 15, 2, 'woodLight');
    fillRect(s, 89, 106, 15, 1, 'woodDark');
    [[91, 'red3'], [95, 'glow'], [99, 'red3']].forEach(([x, key]) => fillRect(s, x as number, 98, 4, 4, key as TownColorKey));
});

const HOUSES = { inn: makeInn(), smithy: makeSmithy(), hall: makeHall(), shop: makeShop() } as const;

export type TownHouseLook = keyof typeof HOUSES;

export const getTownHouseSprite = (look: TownHouseLook): TownSprite => HOUSES[look];
