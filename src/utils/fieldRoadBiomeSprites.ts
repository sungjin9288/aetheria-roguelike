import type { FieldRoadColorKey } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import { hash01 } from './fieldRoadScene';
import {
    CAVE_TUFTS, HALL_TUFTS, LEAF, PINE, ROCK, TALL_TUFTS, blank, fillRect, getFieldRoadPropSprite, grain, outline, paintTrunk, setPx,
    type FieldRoadPropSpriteKind, type FieldRoadSprite, type Ramp,
} from './fieldRoadSprites';

/**
 * 2026-12 길 지도의 바이옴별 소품 — 지역마다 서 있는 것이 다르다(색만 바꾸던 것의 다음 걸음).
 * 배치(`utils/fieldRoadScene.ts`)는 그대로다: 같은 자리의 같은 종류 칸에 그 바이옴의 조각을 세운다 — 키 큰 것(참나무 · 침엽수 자리)은 키 큰 것으로,
 * 낮은 것(덤불 · 그루터기 자리)은 낮은 것으로만 바꾼다(길 위의 상자 · 말을 가리지 않는다는 배치 규칙이 그대로 선다).
 * 수역 = 버드나무 · 갈대, 화염 = 탄 나무 · 현무암 기둥 · 마른 가지, 한랭 = 눈 얹힌 것들, 창공 = 꽃 핀 나무 · 돌기둥, 폐허 = 무너진 돌담 · 돌기둥 · 돌무더기, 비전 = 큰 버섯 · 수정 · 버섯 무리, 심연 = 죽은 나무 · 가시 기둥, 굴 = 석순 · 뾰족한 돌 · 빛나는 버섯.
 * 색은 팔레트 key만 쓴다(key 이름은 숲 기준 — 비전의 `water*`는 빛나는 수정, 화염의 `water*`는 용암 빛이다). 순수 함수이고 난수를 쓰지 않는다.
 */

type Key = FieldRoadColorKey;
type Pair = readonly [FieldRoadSprite, FieldRoadSprite];

const clone = (s: FieldRoadSprite): FieldRoadSprite => ({ w: s.w, h: s.h, px: [...s.px] });
const at = (s: FieldRoadSprite, x: number, y: number): Key | null => (x >= 0 && x < s.w && y >= 0 && y < s.h ? s.px[y * s.w + x] : null);

/** 가지 한 줄 — 굵기만큼 옆으로 칠한다(왼쪽이 밝다). */
const limb = (s: FieldRoadSprite, x0: number, y0: number, x1: number, y1: number, thick: number): void => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i += 1) {
        const x = Math.round(x0 + ((x1 - x0) * i) / steps);
        const y = Math.round(y0 + ((y1 - y0) * i) / steps);
        for (let t = 0; t < thick; t += 1) setPx(s, x + t, y, t === 0 ? 'trunkLight' : t === thick - 1 && thick > 1 ? 'trunkDark' : 'trunk');
    }
};

type Limb = readonly [x0: number, y0: number, x1: number, y1: number, thick: number];

const DEAD_TREE_LIMBS: readonly (readonly Limb[])[] = [
    [
        [27, 32, 27, 7, 3], [27, 36, 11, 16, 3], [29, 32, 44, 12, 3], [29, 46, 46, 31, 2], [27, 50, 12, 38, 2],
        [11, 16, 4, 9, 1], [12, 17, 15, 5, 1], [44, 12, 51, 5, 1], [43, 13, 38, 3, 1], [46, 31, 52, 25, 1], [12, 38, 5, 33, 1], [27, 12, 22, 3, 1], [28, 14, 33, 5, 1],
    ],
    [
        [28, 32, 30, 9, 3], [27, 38, 13, 20, 3], [29, 34, 42, 17, 3], [29, 50, 44, 40, 2], [27, 44, 10, 34, 2],
        [13, 20, 6, 15, 1], [14, 21, 12, 8, 1], [42, 17, 50, 12, 1], [42, 17, 44, 5, 1], [44, 40, 51, 35, 1], [10, 34, 4, 27, 1], [30, 13, 35, 4, 1], [29, 15, 24, 6, 1],
    ],
];

/** 잎이 진 나무 — 굵은 줄기와 갈라지는 가지. `tip`이면 잔가지 끝에 불씨 · 붉은 눈을 단다. */
const makeDeadTree = (variant: 0 | 1, tip?: Key): FieldRoadSprite => {
    const s = blank(56, 78);
    paintTrunk(s, 28, 30, 75, 3);
    DEAD_TREE_LIMBS[variant].forEach(([x0, y0, x1, y1, thick]) => limb(s, x0, y0, x1, y1, thick));
    outline(s);
    if (tip) {
        DEAD_TREE_LIMBS[variant].filter(([, , , , thick]) => thick === 1).forEach(([, , x1, y1]) => {
            setPx(s, x1, y1, tip);
            setPx(s, x1, y1 - 1, tip);
        });
    }
    return s;
};

const DEAD_BUSH_LIMBS: readonly (readonly Limb[])[] = [
    [[19, 24, 8, 9, 2], [20, 24, 20, 4, 2], [21, 24, 32, 8, 2], [12, 15, 4, 12, 1], [14, 17, 13, 5, 1], [20, 12, 26, 3, 1], [20, 14, 15, 6, 1], [29, 12, 36, 12, 1], [30, 11, 31, 3, 1]],
    [[19, 24, 6, 13, 2], [20, 24, 17, 5, 2], [21, 24, 34, 11, 2], [10, 17, 3, 8, 1], [11, 18, 11, 7, 1], [18, 12, 23, 5, 1], [18, 13, 12, 3, 1], [30, 15, 37, 7, 1], [31, 14, 28, 5, 1]],
];

/** 마른 가지 덤불 — 가시처럼 뻗는다. */
const makeDeadBush = (variant: 0 | 1, tip?: Key): FieldRoadSprite => {
    const s = blank(40, 27);
    DEAD_BUSH_LIMBS[variant].forEach(([x0, y0, x1, y1, thick]) => limb(s, x0, y0, x1, y1, thick));
    outline(s);
    if (tip) DEAD_BUSH_LIMBS[variant].filter(([, , , , thick]) => thick === 1).forEach(([, , x1, y1]) => setPx(s, x1, y1, tip));
    return s;
};

/** 뾰족한 조각 하나(밑 중심 x · 밑 반폭 · 끝 x · 끝 y) */
type Shard = readonly [baseX: number, halfWidth: number, tipX: number, tipY: number];

const SPIRE_SHARDS: readonly (readonly Shard[])[] = [
    [[9, 6, 5, 30], [31, 6, 35, 22], [20, 9, 18, 3]],
    [[31, 6, 36, 34], [9, 6, 6, 20], [20, 9, 23, 4]],
];
const SPIRE_BASE_Y = 68;

/** 깎인 기둥(수정 · 현무암 · 가시) — 능선 왼쪽 면이 밝고 오른쪽 면이 어둡다. `crack`이면 어두운 면에 빛이 샌다. */
const makeSpire = (variant: 0 | 1, ramp: Ramp, crack?: Key): FieldRoadSprite => {
    const s = blank(40, 71);
    SPIRE_SHARDS[variant].forEach(([baseX, halfWidth, tipX, tipY], shard) => {
        for (let y = tipY; y <= SPIRE_BASE_Y; y += 1) {
            const t = (y - tipY) / (SPIRE_BASE_Y - tipY);
            const ridge = tipX + (baseX - tipX) * t;
            const hw = Math.max(0.6, halfWidth * Math.min(1, t * 2.4));
            for (let x = Math.ceil(ridge - hw); x <= Math.floor(ridge + hw); x += 1) {
                const rel = (x - ridge) / hw;
                let key: Key = rel < -0.72 ? ramp[2] : rel < -0.12 ? ramp[3] : rel < 0.12 ? ramp[4] : rel < 0.7 ? ramp[1] : ramp[0];
                // 면을 가로지르는 결 — 가끔 한 단 어둡게
                if (rel < -0.12 && grain(x >> 1, (y + x) >> 2, 120 + shard) < 0.16) key = ramp[2];
                if (crack && rel >= 0.12 && grain(x >> 1, (y - x) >> 2, 123 + shard) < 0.12) key = crack;
                setPx(s, x, y, key);
            }
        }
    });
    return outline(s);
};

/** 부서진 돌기둥 — 세로 홈과 받침, 들쭉날쭉한 윗면. `shaft`는 기둥 몸의 높이다. */
const makeColumn = (shaft: number, salt: number): FieldRoadSprite => {
    const s = blank(30, shaft + 9);
    const cx = 15;
    const bottom = s.h - 2;
    for (let x = cx - 8; x <= cx + 7; x += 1) {
        // 윗면은 한쪽으로 기울어 깨졌다
        const top = 2 + Math.round((x - cx + 8) * 0.35 + hash01(x >> 1, 130 + salt) * 5);
        for (let y = top; y <= bottom - 5; y += 1) {
            const rel = (x - cx + 0.5) / 8;
            let key: Key = rel < -0.5 ? 'stoneLight' : rel < 0.35 ? 'stone' : 'rockDark';
            if ((x - cx + 8) % 4 === 3) key = rel < 0.35 ? 'rockMid' : 'rockDeep';
            if (y === top) key = 'rockGlint';
            else if (y - top < 4 && grain(x >> 1, y >> 1, 131 + salt) < 0.35) key = grain(x, y, 132) < 0.5 ? 'leafMid' : 'leafLight';
            else if (grain(x >> 2, y >> 2, 133 + salt) < 0.06) key = 'rockDark';
            setPx(s, x, y, key);
        }
    }
    // 받침 — 두 단
    fillRect(s, cx - 10, bottom - 5, 20, 2, 'stoneLight');
    fillRect(s, cx - 10, bottom - 4, 20, 1, 'rockMid');
    fillRect(s, cx - 12, bottom - 3, 24, 4, 'stone');
    fillRect(s, cx - 12, bottom - 3, 24, 1, 'stoneLight');
    fillRect(s, cx - 12, bottom, 24, 1, 'rockDark');
    fillRect(s, cx + 9, bottom - 3, 3, 4, 'rockDark');
    return outline(s);
};

/** 버섯 갓 — 위가 둥글고 아래가 평평한 반구. 왼쪽 위가 밝고 갓 밑은 깊게 꺼진다. */
const paintCap = (s: FieldRoadSprite, cx: number, cy: number, rx: number, ry: number, salt: number): void => {
    for (let y = Math.floor(cy - ry); y <= cy + 3; y += 1) {
        for (let x = Math.floor(cx - rx); x <= cx + rx; x += 1) {
            const dx = (x + 0.5 - cx) / rx;
            const dy = (y + 0.5 - cy) / ry;
            if (dy > 0 ? Math.abs(dx) > 1 - (y - cy) * 0.05 : dx * dx + dy * dy > 1) continue;
            if (y >= cy + 1) {
                setPx(s, x, y, y === cy + 3 || (x + salt) % 3 === 0 ? 'leafDeep' : 'leafDark');
                continue;
            }
            const lit = 0.5 - dx * 0.34 - dy * 0.5 + (grain(x, y, 140 + salt) - 0.5) * 0.16;
            setPx(s, x, y, LEAF[Math.max(0, Math.min(4, Math.floor(lit * 5)))]);
        }
    }
};

const paintSpots = (s: FieldRoadSprite, spots: readonly (readonly [number, number, number])[]): void => spots.forEach(([x, y, size]) => {
    fillRect(s, x, y, size, size, 'waterShallow');
    setPx(s, x, y, 'waterLight');
});

/** 큰 버섯 — 굵은 대와 넓은 갓, 갓 위의 빛나는 점. */
const makeMushroomTree = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(58, 72);
    if (variant === 0) {
        paintTrunk(s, 29, 26, 69, 4);
        paintCap(s, 29, 27, 26, 21, 0);
        paintSpots(s, [[14, 16, 3], [27, 10, 4], [41, 17, 3], [35, 23, 2], [20, 23, 2], [8, 24, 2], [47, 24, 2]]);
    } else {
        paintTrunk(s, 24, 30, 69, 4);
        paintCap(s, 24, 31, 22, 19, 1);
        paintSpots(s, [[12, 21, 3], [23, 15, 4], [34, 22, 3], [18, 27, 2], [30, 27, 2]]);
        paintTrunk(s, 46, 52, 69, 2);
        paintCap(s, 46, 53, 10, 9, 2);
        paintSpots(s, [[43, 47, 2], [49, 49, 2]]);
    }
    return outline(s);
};

/** 버섯 무리 — 작은 버섯 셋. */
const makeMushrooms = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(42, 28);
    const one = (cx: number, capY: number, rx: number, salt: number) => {
        fillRect(s, cx - 1, capY, 3, 25 - capY, 'petalWhite');
        fillRect(s, cx + 1, capY, 1, 25 - capY, 'trunkLight');
        paintCap(s, cx, capY, rx, Math.round(rx * 0.8), salt);
        setPx(s, cx - Math.round(rx / 2), capY - Math.round(rx * 0.4), 'waterLight');
        setPx(s, cx + Math.round(rx / 3), capY - Math.round(rx * 0.55), 'waterShallow');
    };
    if (variant === 0) {
        one(31, 15, 7, 3);
        one(10, 17, 6, 4);
        one(20, 10, 9, 5);
    } else {
        one(9, 13, 7, 6);
        one(33, 17, 6, 7);
        one(22, 12, 8, 8);
    }
    return outline(s);
};

/** 갈대 무리 — 가는 줄기와 부들 이삭. 줄기가 가늘어 테두리를 두르지 않는다(풀숲 포기와 같다). */
const makeReeds = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(40, 40);
    for (let i = 0; i < 10; i += 1) {
        const x = 3 + i * 3 + Math.floor(hash01(i, 150 + variant) * 3);
        const top = 4 + Math.floor(hash01(i, 152 + variant) * 16);
        const lean = hash01(i, 154 + variant) < 0.5 ? -1 : 1;
        for (let y = top; y <= 38; y += 1) {
            const px = x + (y < top + 8 ? lean : 0);
            setPx(s, px, y, y > 32 ? 'tallBase' : 'tallTip');
            setPx(s, px + 1, y, y > 32 ? 'grassShadow' : 'tallMid');
        }
        if (i % 3 === variant) {
            fillRect(s, x + lean - 1, top + 1, 3, 7, 'trunk');
            fillRect(s, x + lean + 1, top + 1, 1, 7, 'trunkDark');
            setPx(s, x + lean - 1, top + 1, 'trunkLight');
        }
    }
    fillRect(s, 2, 39, 36, 1, 'grassShadow');
    return s;
};

/** 버드나무 — 참나무 수관 아래로 가지가 길게 늘어져 줄기를 가린다. */
const makeWillow = (variant: 0 | 1): FieldRoadSprite => {
    const s = clone(getFieldRoadPropSprite('oak', variant));
    const isLeaf = (key: Key | null) => key !== null && key.startsWith('leaf');
    for (let x = 2; x < s.w - 2; x += 2) {
        if (hash01(x, 160 + variant) >= 0.9) continue;
        let y = s.h - 1;
        while (y > 0 && !isLeaf(at(s, x, y))) y -= 1;
        if (y < 24) continue;
        const length = 14 + Math.floor(hash01(x, 162 + variant) * 16);
        for (let i = 1; i <= length && y + i < s.h - 4; i += 1) {
            const last = i === length || y + i === s.h - 5;
            setPx(s, x, y + i, last ? 'leafGlint' : i % 4 === 0 ? 'leafLight' : 'leafMid');
            setPx(s, x + 1, y + i, last ? 'leafLight' : 'leafDark');
        }
    }
    return s;
};

/** 꽃 핀 것 — 잎 뭉치 위에 꽃송이를 얹는다(창공의 정원). */
const blossom = (source: FieldRoadSprite, salt: number): FieldRoadSprite => {
    const s = clone(source);
    for (let y = 1; y < s.h - 1; y += 1) {
        for (let x = 1; x < s.w - 1; x += 1) {
            const key = at(source, x, y);
            if (key !== 'leafLight' && key !== 'leafGlint' && key !== 'leafMid') continue;
            if (hash01((y >> 1) * 97 + (x >> 1), 180 + salt) >= (key === 'leafMid' ? 0.1 : 0.34)) continue;
            setPx(s, x, y, ((x >> 1) + (y >> 1)) % 3 === 0 ? 'petalPink' : 'petalWhite');
        }
    }
    return s;
};

const WALL_COURSE = 6;
const WALL_BRICK = 10;

/** 무너진 돌담 — 벽돌 켜와 한쪽으로 허물어진 윗면, 가운데의 아치 창, 위에 낀 이끼. */
const makeWall = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(58, 62);
    const bottom = s.h - 2;
    const archX = variant === 0 ? 30 : 26;
    for (let x = 3; x <= 54; x += 1) {
        const step = Math.floor((variant === 0 ? x - 3 : 54 - x) / 9);
        const top = 3 + step * WALL_COURSE + Math.floor(hash01(Math.floor(x / 5), 190 + variant) * 2) * 3;
        for (let y = top; y <= bottom; y += 1) {
            const course = Math.floor(y / WALL_COURSE);
            const inBrick = (x + (course % 2) * (WALL_BRICK / 2)) % WALL_BRICK;
            let key: Key = x > 47 ? 'rockMid' : 'stone';
            if (y % WALL_COURSE === 0 || inBrick === 0) key = 'rockDark';
            else if (y % WALL_COURSE === 1 || inBrick === 1) key = x > 47 ? 'stone' : 'stoneLight';
            else if (grain(x >> 1, y >> 1, 191 + variant) < 0.08) key = 'rockMid';
            if (y - top < 4 && grain(x >> 1, y >> 1, 192 + variant) < 0.5) key = grain(x, y, 193) < 0.5 ? 'leafMid' : 'leafLight';
            if (y === top && key !== 'leafMid' && key !== 'leafLight') key = 'rockGlint';
            // 아치 창 — 안은 어둡고 창틀 왼쪽이 밝다
            const ax = x - archX;
            const inArch = Math.abs(ax) <= 5 && y >= 38 && y <= 52 && (y >= 43 || ax * ax + (y - 43) * (y - 43) <= 26);
            if (inArch && y > top + 5) key = ax === -5 ? 'rockDark' : y > 50 ? 'rockDark' : 'rockDeep';
            setPx(s, x, y, key);
        }
    }
    return outline(s);
};

type Block = readonly [x: number, y: number, w: number, h: number];
const RUBBLE_BLOCKS: readonly (readonly Block[])[] = [
    [[3, 13, 13, 9], [17, 8, 12, 14], [14, 16, 9, 6], [28, 14, 9, 8], [22, 3, 8, 6]],
    [[4, 10, 11, 12], [16, 14, 13, 8], [28, 9, 9, 13], [19, 6, 8, 7], [9, 17, 8, 5]],
];

/** 돌무더기 — 굴러떨어진 벽돌 몇 덩이. */
const makeRubble = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(40, 25);
    RUBBLE_BLOCKS[variant].forEach(([bx, by, bw, bh], i) => {
        fillRect(s, bx, by, bw, bh, 'stone');
        fillRect(s, bx, by, bw, 1, 'rockGlint');
        fillRect(s, bx, by + 1, bw - 2, 1, 'stoneLight');
        fillRect(s, bx + bw - 2, by + 1, 2, bh - 1, 'rockMid');
        fillRect(s, bx, by + bh - 1, bw, 1, 'rockDark');
        for (let x = bx; x < bx + bw; x += 1) if (hash01(x, 195 + i + variant * 7) < 0.3) setPx(s, x, by, hash01(x, 196) < 0.5 ? 'leafMid' : 'leafLight');
    });
    return outline(s);
};

const SNOW_DEPTH = 3;

/** 눈을 얹는다 — 위가 하늘로 열린 면(위 픽셀이 비었거나 테두리)의 맨 위 몇 픽셀을 눈으로 덮는다. */
const snowCap = (source: FieldRoadSprite): FieldRoadSprite => {
    const s = clone(source);
    for (let x = 0; x < s.w; x += 1) {
        for (let y = 1; y < s.h; y += 1) {
            const key = at(source, x, y);
            const above = at(source, x, y - 1);
            if (key === null || key === 'outline' || (above !== null && above !== 'outline')) continue;
            // 가는 것(가지 · 줄기 옆면)은 한 줄만, 넓은 윗면은 두툼하게
            const depth = Math.min(SNOW_DEPTH, 1 + Math.floor(hash01(x >> 1, 170) * SNOW_DEPTH));
            for (let d = 0; d < depth; d += 1) {
                const under = at(source, x, y + d);
                if (under === null || under === 'outline') break;
                setPx(s, x, y + d, d === depth - 1 && depth > 1 ? 'grassLight' : 'petalWhite');
            }
        }
    }
    return s;
};

/** 석순 하나(가운데 x · 꼭대기 y · 밑 반폭) — 끝이 둥글고 아래로 갈수록 퍼진다 */
type Stalagmite = readonly [cx: number, top: number, half: number];
const STALAGMITES: readonly (readonly Stalagmite[])[] = [
    [[13, 34, 9], [36, 42, 8], [25, 4, 13]],
    [[36, 28, 9], [11, 46, 8], [22, 10, 13]],
];
const STALAGMITE_BASE = 68;

/** 굴의 석순 무리 — 물이 흘러 굳은 층이 테처럼 둘러 있다. 수정 · 현무암 기둥과 달리 모서리가 없다. */
const makeStalagmites = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(48, 71);
    STALAGMITES[variant].forEach(([cx, top, half], index) => {
        for (let y = top; y <= STALAGMITE_BASE; y += 1) {
            const t = (y - top) / (STALAGMITE_BASE - top);
            // 층마다 살짝 불거진다
            const ring = (y + index * 3) % 9;
            const hw = Math.min(half, 2 + half * Math.pow(t, 0.72) * 0.94) + (ring < 3 ? 1 : 0);
            for (let x = Math.ceil(cx - hw); x <= Math.floor(cx + hw); x += 1) {
                const rel = (x - cx) / hw;
                let step = rel < -0.6 ? 2 : rel < -0.1 ? 3 : rel < 0.42 ? 2 : rel < 0.76 ? 1 : 0;
                if (ring === 0) step += 1;
                else if (ring === 3) step -= 1;
                if (grain(x >> 1, y >> 1, 221 + index) < 0.12) step -= 1;
                setPx(s, x, y, PINE[Math.max(0, Math.min(4, step))]);
            }
        }
    });
    return outline(s);
};

type Color3 = readonly [face: Key, light: Key, dark: Key];
const SPINES: readonly Color3[] = [['dirt', 'dirtLight', 'dirtDark'], ['leafMid', 'leafLight', 'leafDark'], ['wood', 'woodLight', 'woodDark'], ['rockMid', 'rockLight', 'rockDark'], ['petalGold', 'goldLight', 'wood']];

/** 실내의 높은 선반 — 네 단에 책 · 단지가 꽂혔고 몇 칸은 비었다. 감옥 · 연구소 · 도서관 어디에나 있을 물건이다. */
const makeShelf = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(46, 64);
    fillRect(s, 3, 3, 40, 59, 'woodDark');
    fillRect(s, 3, 3, 40, 3, 'wood');
    fillRect(s, 3, 3, 40, 1, 'woodLight');
    [0, 1, 2, 3].forEach((tier) => {
        const top = 8 + tier * 13;
        const floor = top + 10;
        fillRect(s, 6, top, 34, 10, 'rockDeep');
        let x = 7;
        for (let i = 0; x < 38; i += 1) {
            const roll = hash01(tier * 17 + i, 230 + variant);
            const w = 2 + Math.floor(hash01(tier * 17 + i, 231 + variant) * 3);
            // 빈 자리 — 뽑아 간 책
            if (roll < 0.2) { x += w + 2; continue; }
            const h = 6 + Math.floor(hash01(tier * 17 + i, 232 + variant) * 4);
            const [face, light, dark] = SPINES[Math.floor(roll * 97) % SPINES.length];
            const width = Math.min(w, 39 - x);
            fillRect(s, x, floor - h, width, h, face);
            fillRect(s, x, floor - h, 1, h, light);
            fillRect(s, x, floor - 2, width, 1, dark);
            x += width + 1;
        }
        fillRect(s, 4, floor, 38, 3, 'wood');
        fillRect(s, 4, floor, 38, 1, 'woodLight');
    });
    fillRect(s, 3, 3, 2, 59, 'wood');
    fillRect(s, 41, 3, 2, 59, 'woodDark');
    return outline(s);
};

/** 실내의 나무 상자 · 통 — 낮은 자리 */
const makeCrates = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(38, 27);
    const crate = (x: number, y: number, w: number, h: number): void => {
        fillRect(s, x, y, w, h, 'wood');
        fillRect(s, x, y, w, 2, 'woodLight');
        fillRect(s, x + w - 2, y + 2, 2, h - 2, 'woodDark');
        fillRect(s, x, y + h - 2, w, 2, 'woodDark');
        for (let i = 3; i < Math.min(w, h) - 3; i += 1) fillRect(s, x + i, y + 1 + i, 2, 1, 'woodDark');
        fillRect(s, x, y, 2, h, 'woodLight');
    };
    if (variant === 0) { crate(3, 9, 16, 16); crate(20, 13, 14, 12); crate(8, 2, 10, 8); }
    else { crate(17, 8, 17, 17); crate(3, 13, 13, 12); fillRect(s, 6, 9, 7, 4, 'stone'); fillRect(s, 6, 9, 7, 1, 'stoneLight'); }
    return outline(s);
};

/** 실내의 촛대 — 꽃 자리. 초 셋이 타고 있다. */
const makeCandles = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(20, 16);
    const heights = variant === 0 ? [5, 8, 4] : [7, 4, 6];
    fillRect(s, 2, 12, 16, 2, 'rockDark');
    heights.forEach((h, i) => {
        const x = 3 + i * 5;
        fillRect(s, x, 12 - h, 3, h, 'petalWhite');
        fillRect(s, x + 2, 12 - h, 1, h, 'tallTip');
        setPx(s, x + 1, 11 - h, 'petalGold');
        setPx(s, x + 1, 10 - h, 'goldLight');
    });
    return outline(s);
};

const both = (make: (variant: 0 | 1) => FieldRoadSprite): Pair => [make(0), make(1)];
const base = (kind: FieldRoadPropSpriteKind): Pair => [getFieldRoadPropSprite(kind, 0), getFieldRoadPropSprite(kind, 1)];
const snowy = (pair: Pair): Pair => [snowCap(pair[0]), snowCap(pair[1])];

const CRYSTAL: Ramp = ['waterDeep', 'water', 'waterShallow', 'waterLight', 'petalWhite'];
const COLUMNS: Pair = [makeColumn(60, 0), makeColumn(44, 1)];
const COLUMN_STUB: Pair = [makeColumn(15, 2), makeColumn(15, 2)];
const blooming = (pair: Pair): Pair => [blossom(pair[0], 0), blossom(pair[1], 1)];

/** 바이옴마다 바꿔 세우는 조각 — 적지 않은 종류는 숲의 조각 그대로다. */
const BIOME_PROP_SPRITES: Readonly<Record<FieldBiome, Partial<Record<FieldRoadPropSpriteKind, Pair>>>> = {
    forest: {},
    water: { oak: both(makeWillow), bush: both(makeReeds) },
    ember: { oak: both((v) => makeDeadTree(v, 'petalGold')), pine: both((v) => makeSpire(v, ROCK, 'waterShallow')), bush: both((v) => makeDeadBush(v, 'petalPink')) },
    frost: {
        oak: snowy(both((v) => makeDeadTree(v))), pine: snowy(base('pine')), bush: snowy(base('bush')), rock: snowy(base('rock')),
        stump: snowy(base('stump')), sign: snowy(base('sign')), gate: snowy(base('gate')),
    },
    sky: { oak: blooming(base('oak')), pine: COLUMNS, bush: blooming(base('bush')), stump: COLUMN_STUB },
    arcane: { oak: both(makeMushroomTree), pine: both((v) => makeSpire(v, CRYSTAL)), bush: both(makeMushrooms) },
    abyss: { oak: both((v) => makeDeadTree(v, 'petalPink')), pine: both((v) => makeSpire(v, PINE, 'waterLight')), bush: both((v) => makeDeadBush(v)) },
    ruin: { oak: both(makeWall), pine: COLUMNS, bush: both(makeRubble), stump: COLUMN_STUB },
    cave: { oak: both(makeStalagmites), pine: both((v) => makeSpire(v, PINE)), bush: both(makeMushrooms), stump: both(makeRubble) },
    hall: { oak: both(makeWall), pine: both((v) => (v === 0 ? makeShelf(0) : makeColumn(52, 3))), bush: both(makeCrates), stump: COLUMN_STUB, flowers: both(makeCandles) },
};

/** 풀숲 자리에 빽빽하게 나는 것 — 굴은 작은 버섯밭, 실내는 먼지와 잔해다. 나머지는 풀 포기다. */
export const getFieldRoadTufts = (biome: FieldBiome): readonly FieldRoadSprite[] => (
    biome === 'cave' ? CAVE_TUFTS : biome === 'hall' ? HALL_TUFTS : TALL_TUFTS
);

/** 물 위에 연잎을 띄우는 바이옴 — 용암 · 얼음 · 핏빛 물에는 띄우지 않는다. */
export const FIELD_ROAD_LILY_BIOMES: readonly FieldBiome[] = ['forest', 'water', 'sky', 'arcane', 'ruin'];

/** 이 바이옴에서 이 자리에 세울 조각 — 바이옴이 바꾸지 않는 종류는 숲의 조각이다. */
export const getFieldRoadBiomePropSprite = (biome: FieldBiome, kind: FieldRoadPropSpriteKind, variant: 0 | 1): FieldRoadSprite => (
    BIOME_PROP_SPRITES[biome]?.[kind]?.[variant] ?? getFieldRoadPropSprite(kind, variant)
);
