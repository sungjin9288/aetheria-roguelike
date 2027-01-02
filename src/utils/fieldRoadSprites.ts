import type { FieldRoadColorKey } from '../data/fieldRoadPalette';
import { hash01 } from './fieldRoadScene';

/**
 * 2026-12 숲길 지도의 조각 그림 — 나무 · 덤불 · 바위 · 꽃 · 그루터기 · 푯말 · 돌문 · 상자 · 풀숲 포기.
 * 캐릭터 · 몬스터 그림과 같은 밀도(칸당 48픽셀)다. 둥근 것(수관 · 바위)은 뭉치(타원)를 겹쳐 달빛(왼쪽 위)으로 명암 5단을 넣고 테두리를 두른다.
 * 색은 팔레트 key만 쓴다. 화가(`utils/fieldRoadPaint.ts`)만 읽는다. 순수 함수이고 난수를 쓰지 않는다(무늬는 픽셀 좌표의 해시).
 */

type Key = FieldRoadColorKey;

/** 색 key의 그림 — 길 지도의 조각은 길 지도 팔레트의 key만, 마을의 건물(`utils/townSprites.ts`)은 마을 팔레트의 key도 쓴다 */
export interface FieldRoadSprite<K extends string = Key> {
    w: number;
    h: number;
    /** 행 우선, null = 비침 */
    px: (K | null)[];
}

const LEGEND: Readonly<Record<string, Key | null>> = {
    '.': null,
    b: 'tallBase',
    m: 'tallMid',
    t: 'tallTip',
    d: 'grassShadow',
};

/** 글자 그림 → 조각. 줄 길이가 다르거나 모르는 글자면 던진다(모듈을 읽는 테스트가 잡는다). */
export const spriteFromRows = (rows: readonly string[]): FieldRoadSprite => {
    const w = rows[0]?.length ?? 0;
    const px = rows.flatMap((row, y) => {
        if (row.length !== w) throw new Error(`field road sprite row ${y}: width ${row.length} != ${w}`);
        return [...row].map((ch) => {
            if (!(ch in LEGEND)) throw new Error(`field road sprite row ${y}: unknown '${ch}'`);
            return LEGEND[ch];
        });
    });
    return { w, h: rows.length, px };
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
/** 4×4 순서 디더 문턱(0 ~ 1) — 명암 경계를 픽셀 그림답게 섞는다 */
export const bayer = (x: number, y: number): number => BAYER[(y & 3) * 4 + (x & 3)];
export const grain = (x: number, y: number, salt: number): number => hash01(y * 8191 + x, salt);

export const blank = <K extends string = Key>(w: number, h: number): FieldRoadSprite<K> => ({ w, h, px: new Array<K | null>(w * h).fill(null) });

export const setPx = <K extends string>(s: FieldRoadSprite<K>, x: number, y: number, key: NoInfer<K>): void => {
    if (x >= 0 && x < s.w && y >= 0 && y < s.h) s.px[y * s.w + x] = key;
};

export const fillRect = <K extends string>(s: FieldRoadSprite<K>, x: number, y: number, w: number, h: number, key: NoInfer<K>): void => {
    for (let py = y; py < y + h; py += 1) for (let px = x; px < x + w; px += 1) setPx(s, px, py, key);
};

/** 뭉치 하나 — 중심 · 반지름 · 밝기 치우침(뒤에 깔리는 뭉치는 어둡게) */
export type Clump = readonly [cx: number, cy: number, rx: number, ry: number, bias?: number];
export type Ramp = readonly [Key, Key, Key, Key, Key];

export interface ClumpStyle {
    /** 픽셀 잡음의 세기(잎은 크게, 돌은 작게) */
    texture: number;
    /** 가장자리가 울퉁불퉁한 정도 */
    lump: number;
}

/** 뭉치를 차례로 겹쳐 칠한다 — 뭉치마다 왼쪽 위가 밝고, 오른쪽 아래 가장자리는 깊게 꺼져 뭉치 사이가 갈린다. */
export const shadeClumps = (s: FieldRoadSprite, clumps: readonly Clump[], ramp: Ramp, style: ClumpStyle): void => {
    clumps.forEach(([cx, cy, rx, ry, bias = 0], i) => {
        for (let y = Math.floor(cy - ry - 2); y <= cy + ry + 2; y += 1) {
            for (let x = Math.floor(cx - rx - 2); x <= cx + rx + 2; x += 1) {
                const dx = (x + 0.5 - cx) / rx;
                const dy = (y + 0.5 - cy) / ry;
                const edge = 1 + (hash01(Math.round(Math.atan2(dy, dx) * 6) + i * 31, 77) - 0.5) * style.lump;
                const r2 = (dx * dx + dy * dy) / (edge * edge);
                if (r2 > 1) continue;
                const facing = -dx * 0.55 - dy * 0.8;
                let lit = facing * 0.56 + 0.44 + bias + (bayer(x, y) - 0.5) * 0.2 + (grain(x, y, 78 + i) - 0.5) * style.texture;
                if (r2 > 0.74 && facing < -0.2) lit -= 0.28;
                setPx(s, x, y, ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(lit * ramp.length)))]);
            }
        }
    });
};

/** 채운 픽셀에 맞닿은 빈 픽셀을 테두리로 칠한다. */
export const outline = <K extends string>(s: FieldRoadSprite<K | 'outline'>): FieldRoadSprite<K | 'outline'> => {
    const filled = s.px.map((key) => key !== null);
    const at = (x: number, y: number) => x >= 0 && x < s.w && y >= 0 && y < s.h && filled[y * s.w + x];
    for (let y = 0; y < s.h; y += 1) {
        for (let x = 0; x < s.w; x += 1) {
            if (!filled[y * s.w + x] && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) setPx(s, x, y, 'outline');
        }
    }
    return s;
};

export const LEAF: Ramp = ['leafDeep', 'leafDark', 'leafMid', 'leafLight', 'leafGlint'];
export const PINE: Ramp = ['pineDeep', 'pineDark', 'pineMid', 'pineLight', 'pineGlint'];
export const ROCK: Ramp = ['rockDeep', 'rockDark', 'rockMid', 'rockLight', 'rockGlint'];
export const LEAF_STYLE: ClumpStyle = { texture: 0.3, lump: 0.26 };
export const ROCK_STYLE: ClumpStyle = { texture: 0.1, lump: 0.1 };

/** 줄기 — 왼쪽이 밝고 오른쪽이 어둡다. 결은 세로로 흐르고 밑동은 뿌리로 벌어진다. */
export const paintTrunk = (s: FieldRoadSprite, cx: number, top: number, bottom: number, halfWidth: number): void => {
    for (let y = top; y <= bottom; y += 1) {
        const w = halfWidth + Math.round(Math.max(0, y - (bottom - 5)) * 0.8);
        for (let x = cx - w; x <= cx + w; x += 1) {
            const rel = (x - cx) / w;
            let key: Key = rel < -0.35 ? 'trunkLight' : rel < 0.3 ? 'trunk' : 'trunkDark';
            if (key !== 'trunkDark' && grain(x, y >> 2, 81) < 0.22) key = key === 'trunkLight' ? 'trunk' : 'trunkDark';
            // 수관 바로 아래는 그늘이다
            if (y < top + 12 && key === 'trunkLight') key = 'trunk';
            setPx(s, x, y, key);
        }
    }
};

const OAK_CLUMPS: readonly (readonly Clump[])[] = [
    [
        [31, 31, 26, 23, -0.2], [15, 39, 13, 11, -0.08], [47, 38, 13, 11, -0.1], [31, 45, 15, 10, -0.12],
        [12, 27, 10, 9], [51, 26, 10, 9, -0.05], [22, 20, 14, 12], [41, 19, 14, 12], [30, 30, 13, 11, 0.04], [31, 11, 13, 10, 0.05],
    ],
    [
        [30, 32, 25, 23, -0.2], [15, 37, 12, 11, -0.08], [45, 41, 14, 11, -0.1], [29, 46, 14, 9, -0.12],
        [11, 26, 9, 8], [52, 29, 9, 8, -0.05], [40, 21, 15, 12], [20, 19, 13, 12], [33, 31, 12, 10, 0.04], [27, 10, 12, 9, 0.05],
    ],
];

const makeOak = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(64, 80);
    paintTrunk(s, 31, 46, 77, 4);
    shadeClumps(s, OAK_CLUMPS[variant], LEAF, LEAF_STYLE);
    return outline(s);
};

// 층(꼭대기 y, 높이, 맨 아래 반폭) — 아래층부터 그려 윗층이 덮는다
const PINE_TIERS: readonly (readonly (readonly [number, number, number])[])[] = [
    [[50, 24, 24], [37, 22, 20], [25, 19, 16], [13, 18, 12], [2, 16, 8]],
    [[51, 23, 23], [39, 21, 19], [26, 20, 15], [14, 18, 11], [2, 17, 8]],
];

const paintPineTier = (s: FieldRoadSprite, cx: number, tier: number, top: number, h: number, maxHw: number): void => {
    for (let i = 0; i < h; i += 1) {
        const y = top + i;
        const fromBottom = h - 1 - i;
        const hw = Math.max(1, maxHw * ((i + 1) / h) ** 0.85 + (hash01(i, 83 + tier) - 0.5) * 2.4);
        for (let x = Math.ceil(cx - hw); x < cx + hw; x += 1) {
            // 층의 맨 아래 석 줄은 바늘잎 끝이 톱니처럼 빠진다
            if (fromBottom < 3 && (x + tier * 2) % 4 > fromBottom) continue;
            const rel = (x + 0.5 - cx) / hw;
            // 윗층 바로 밑은 그늘, 층의 아래쪽 왼편이 달빛을 받는다
            const lit = 0.46 - rel * 0.4 + (i / h - 0.45) * 0.4 + (bayer(x, y) - 0.5) * 0.2 + (grain(x, y, 84) - 0.5) * 0.3 - (fromBottom < 2 ? 0.3 : 0);
            setPx(s, x, y, PINE[Math.max(0, Math.min(4, Math.floor(lit * 5)))]);
        }
    }
};

const makePine = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(54, 86);
    paintTrunk(s, 27, 70, 84, 3);
    PINE_TIERS[variant].forEach(([top, h, maxHw], tier) => paintPineTier(s, 27, tier, top, h, maxHw));
    return outline(s);
};

const makeBush = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(46, 32);
    shadeClumps(s, [[23, 19, 19, 11, -0.18], [12, 21, 10, 8, -0.05], [34, 21, 10, 8, -0.08], [23, 24, 13, 6, -0.1], [17, 13, 10, 8], [29, 12, 10, 8, 0.03]], LEAF, LEAF_STYLE);
    if (variant === 1) {
        [[14, 15], [27, 9], [33, 19], [20, 22], [9, 22]].forEach(([x, y]) => {
            setPx(s, x, y, 'petalPink');
            setPx(s, x + 1, y, 'petalPink');
            setPx(s, x, y + 1, 'petalPink');
            setPx(s, x + 1, y + 1, 'leafDeep');
        });
    }
    return outline(s);
};

const makeRock = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(42, 30);
    shadeClumps(s, variant === 0
        ? [[21, 18, 18, 10, -0.06], [14, 13, 10, 8], [28, 15, 9, 7, -0.04]]
        : [[20, 19, 16, 9, -0.06], [28, 14, 10, 9], [10, 21, 7, 6, -0.04]], ROCK, ROCK_STYLE);
    // 윗면의 이끼와 옆면의 금
    for (let y = 0; y < 14; y += 1) {
        for (let x = 0; x < s.w; x += 1) {
            const key = s.px[y * s.w + x];
            if ((key === 'rockGlint' || key === 'rockLight') && grain(x >> 1, y >> 1, 85 + variant) < 0.3) setPx(s, x, y, grain(x, y, 86) < 0.5 ? 'leafMid' : 'leafLight');
        }
    }
    for (let i = 0; i < 6; i += 1) setPx(s, 22 + (i >> 1) + variant * 2, 14 + i, 'rockDeep');
    return outline(s);
};

/** 꼭대기 마당의 돌문 — 돌을 쌓은 기둥 둘과 상인방, 가운데 금빛 표식. 문 안은 비친다(뒤의 길이 보인다). */
const makeGate = (): FieldRoadSprite => {
    const s = blank(88, 46);
    const block = (x0: number, y0: number, w: number, h: number, courseHeight: number) => {
        for (let y = y0; y < y0 + h; y += 1) {
            const course = Math.floor((y - y0) / courseHeight);
            for (let x = x0; x < x0 + w; x += 1) {
                const seam = (y - y0) % courseHeight === courseHeight - 1 || (x - x0 + course * 5) % 11 === 0;
                let key: Key = seam ? 'rockDark' : grain(x >> 1, y >> 1, 87) < 0.25 ? 'stoneLight' : 'stone';
                if (x < x0 + 2 && !seam) key = 'stoneLight';
                if (x >= x0 + w - 2) key = 'rockDark';
                setPx(s, x, y, key);
            }
        }
    };
    block(7, 12, 17, 33, 8);
    block(64, 12, 17, 33, 8);
    block(2, 2, 84, 11, 6);
    fillRect(s, 2, 2, 84, 1, 'rockGlint');
    fillRect(s, 2, 12, 84, 1, 'rockDeep');
    // 상인방 위의 이끼
    for (let x = 2; x < 86; x += 1) if (grain(x >> 1, 0, 88) < 0.45) setPx(s, x, 2, grain(x, 1, 89) < 0.5 ? 'leafMid' : 'leafLight');
    // 가운데 표식(마름모)
    for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3 + Math.abs(dy); dx <= 3 - Math.abs(dy); dx += 1) setPx(s, 44 + dx, 7 + dy, dx + dy < 0 ? 'goldLight' : 'gold');
    }
    return outline(s);
};

const PETALS: readonly Key[] = ['petalPink', 'petalGold', 'petalWhite'];

const makeFlowers = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(36, 24);
    for (let i = 0; i < 6; i += 1) {
        const x = 3 + Math.floor(hash01(i, 90 + variant) * 30);
        const y = 3 + Math.floor(hash01(i, 92 + variant) * 15);
        const petal = PETALS[(i + variant) % PETALS.length];
        setPx(s, x, y + 2, 'leafMid');
        setPx(s, x, y + 3, 'leafDark');
        setPx(s, x + 1, y + 3, 'leafMid');
        [[0, -1], [-1, 0], [1, 0], [0, 1]].forEach(([dx, dy]) => setPx(s, x + dx, y + dy, petal));
        setPx(s, x, y, petal === 'petalGold' ? 'petalWhite' : 'goldLight');
    }
    return s;
};

const makeStump = (): FieldRoadSprite => {
    const s = blank(32, 24);
    for (let y = 8; y <= 21; y += 1) {
        const w = 11 + (y > 18 ? y - 18 : 0);
        for (let x = 16 - w; x <= 15 + w; x += 1) {
            const rel = (x - 15.5) / w;
            const bark = grain(x >> 1, y >> 2, 94) < 0.3;
            setPx(s, x, y, rel < -0.4 && !bark ? 'trunkLight' : rel > 0.35 || bark ? 'trunkDark' : 'trunk');
        }
    }
    // 잘린 면 — 나이테
    for (let y = 1; y <= 14; y += 1) {
        for (let x = 3; x <= 28; x += 1) {
            const r = Math.hypot((x + 0.5 - 16) / 12, (y + 0.5 - 8) / 6);
            if (r > 1) continue;
            setPx(s, x, y, r > 0.84 ? 'trunkLight' : (r > 0.5 && r < 0.62) || r < 0.14 ? 'wood' : 'woodLight');
        }
    }
    return outline(s);
};

const makeSign = (): FieldRoadSprite => {
    const s = blank(32, 36);
    fillRect(s, 14, 16, 4, 19, 'trunk');
    fillRect(s, 14, 16, 1, 19, 'trunkLight');
    fillRect(s, 17, 16, 1, 19, 'trunkDark');
    fillRect(s, 2, 2, 28, 15, 'wood');
    fillRect(s, 2, 2, 28, 1, 'woodLight');
    fillRect(s, 2, 9, 28, 1, 'woodDark');
    fillRect(s, 2, 16, 28, 1, 'woodDark');
    fillRect(s, 29, 2, 1, 15, 'woodDark');
    // 위쪽을 가리키는 화살표(오르는 길)
    for (let i = 0; i < 4; i += 1) fillRect(s, 15 - i, 4 + i, 2 + i * 2, 1, 'woodDark');
    fillRect(s, 15, 8, 2, 6, 'woodDark');
    [[4, 4], [27, 4], [4, 14], [27, 14]].forEach(([x, y]) => setPx(s, x, y, 'stoneLight'));
    return outline(s);
};

/** 상자 몸통 — 널빤지 결과 금빛 띠 */
const paintChestBody = (s: FieldRoadSprite, top: number): void => {
    for (let y = top; y < top + 14; y += 1) {
        for (let x = 3; x < 33; x += 1) {
            const band = (x >= 7 && x <= 9) || (x >= 26 && x <= 28);
            let key: Key = band ? (x === 7 || x === 26 ? 'goldLight' : 'gold') : (x - 3) % 6 === 5 ? 'woodDark' : 'wood';
            if (!band && y >= top + 11) key = 'woodDark';
            if (!band && x < 5 && key === 'wood') key = 'woodLight';
            setPx(s, x, y, key);
        }
    }
};

const makeChest = (open: boolean): FieldRoadSprite => {
    const lid = open ? 16 : 11;
    const s = blank(36, lid + 16);
    paintChestBody(s, lid + 1);
    if (open) {
        // 젖힌 뚜껑의 안쪽과 빈 속
        for (let y = 1; y < 10; y += 1) for (let x = 4 + (y < 3 ? 3 - y : 0); x < 32 - (y < 3 ? 3 - y : 0); x += 1) setPx(s, x, y, y < 2 || x < 6 || x > 29 ? 'gold' : 'woodDark');
        fillRect(s, 3, 10, 30, 7, 'void');
        fillRect(s, 3, 10, 30, 1, 'woodDark');
        [[9, 14], [17, 13], [25, 15]].forEach(([x, y]) => setPx(s, x, y, 'gold'));
    } else {
        for (let y = 1; y <= lid; y += 1) {
            const cut = y < 4 ? 4 - y : 0;
            for (let x = 3 + cut; x < 33 - cut; x += 1) {
                const band = (x >= 7 && x <= 9) || (x >= 26 && x <= 28);
                setPx(s, x, y, band ? (x === 7 || x === 26 ? 'goldLight' : 'gold') : y < 3 ? 'woodLight' : y > lid - 2 ? 'woodDark' : 'wood');
            }
        }
        fillRect(s, 3, lid, 30, 2, 'gold');
        fillRect(s, 3, lid, 30, 1, 'goldLight');
        fillRect(s, 16, lid - 2, 4, 7, 'goldLight');
        fillRect(s, 19, lid - 2, 1, 7, 'gold');
        fillRect(s, 17, lid + 1, 2, 2, 'void');
    }
    return outline(s);
};

export const CHEST_CLOSED = makeChest(false);
export const CHEST_OPEN = makeChest(true);

/** 풀숲 포기 — 풀숲 바닥에 촘촘히 심는다 */
export const TALL_TUFTS: readonly FieldRoadSprite[] = [
    spriteFromRows([
        '....t....',
        '...tm..t.',
        '.t.mm.tm.',
        '.mtmb.mm.',
        'tmmmbtmb.',
        'mmbmbmmbm',
        'mbbmmmbbm',
        'bbbmbbbbm',
        'dbbbbbbbd',
        '.dbbbbbd.',
    ]),
    spriteFromRows([
        '..t......',
        '..m...t..',
        '.tm..tm.t',
        '.mb.tmm.m',
        'tmb.mmbtm',
        'mmbmmbbmm',
        'mbbmbbbmb',
        'bbbbbmbbb',
        'dbbbbbbbd',
        '.dbbbbbd.',
    ]),
];

export type FieldRoadPropSpriteKind = 'oak' | 'pine' | 'bush' | 'rock' | 'flowers' | 'stump' | 'sign' | 'gate';

const pair = (sprite: FieldRoadSprite): readonly [FieldRoadSprite, FieldRoadSprite] => [sprite, sprite];

const PROP_SPRITES: Readonly<Record<FieldRoadPropSpriteKind, readonly [FieldRoadSprite, FieldRoadSprite]>> = {
    oak: [makeOak(0), makeOak(1)],
    pine: [makePine(0), makePine(1)],
    bush: [makeBush(0), makeBush(1)],
    rock: [makeRock(0), makeRock(1)],
    flowers: [makeFlowers(0), makeFlowers(1)],
    stump: pair(makeStump()),
    sign: pair(makeSign()),
    gate: pair(makeGate()),
};

export const getFieldRoadPropSprite = (kind: FieldRoadPropSpriteKind, variant: 0 | 1): FieldRoadSprite => PROP_SPRITES[kind][variant];

/** 실내의 먼지 · 잔해 더미(풀 포기와 같은 크기 · 같은 key) — 깨진 돌 조각과 쌓인 먼지 */
export const HALL_TUFTS: readonly FieldRoadSprite[] = [
    spriteFromRows([
        '..........',
        '...tt.....',
        '..tmmt.t..',
        '.tmmmb.tm.',
        'tmmmbbtmmb',
        'mmmbbtmmmb',
        'mbbbtmmmbb',
        'bbbbmmmbbb',
        'dbbbbbbbbd',
        'dddddddddd',
    ]),
    spriteFromRows([
        '..........',
        '.....ttt..',
        '.tt.tmmmb.',
        'tmmtmmmmbb',
        'mmmbmmmbbb',
        'mmbbtmbbbt',
        'mbbttmmbtm',
        'bbtmmmbbmb',
        'dbbmmbbbbd',
        'dddddddddd',
    ]),
];

/** 굴의 버섯밭 포기(풀 포기와 같은 크기 · 같은 key) — 갓이 빛나는 작은 버섯 두셋 */
export const CAVE_TUFTS: readonly FieldRoadSprite[] = [
    spriteFromRows([
        '..........',
        '..ttt.....',
        '.tttmm....',
        'ttmmmmb...',
        'bbbmbbb.t.',
        '...m...tmm',
        '...m..tmmb',
        '...m...bm.',
        '.ddmdd.dmd',
        'dddddddddd',
    ]),
    spriteFromRows([
        '..........',
        '.....tt...',
        '....ttmm..',
        '...ttmmmb.',
        '.t.bbmmbb.',
        'tmm..mm...',
        'bmmb.mm...',
        '.mm..mm...',
        'ddmdddmdd.',
        'dddddddddd',
    ]),
];
