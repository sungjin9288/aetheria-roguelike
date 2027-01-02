import type { FieldRoadColorKey } from '../data/fieldRoadPalette';
import type { FieldBiome } from '../systems/fieldBiome';
import { hash01 } from './fieldRoadScene';
import { ROCK, ROCK_STYLE, blank, fillRect, grain, outline, setPx, shadeClumps, type FieldRoadSprite, type Ramp } from './fieldRoadSprites';

/**
 * 2026-12 길 지도의 바이옴 조각(원장 §206, 소유자 결정 "랜드마크 → 전투 → 조각"의 셋째) — 지도마다 길가에 그 지역다운 큰 조각을
 * 한두 개 세워 장소가 기억에 남게 한다. 숲 = 이끼 낀 선돌, 수역 = 돌 우물, 화염 = 용암 분화구, 한랭 = 얼음 첨탑, 창공 = 떠 있는 돌,
 * 비전 = 룬 오벨리스크, 심연 = 핏빛 균열, 폐허 = 무너진 아치, 굴 = 갱목과 광석 수레. 그림은 소품처럼 코드로 칠한 픽셀이고 색은 팔레트 key만 쓴다
 * (key 이름은 숲 기준 — 화염의 `water*`는 용암 빛, 비전은 빛나는 수정, 심연은 핏빛이다). 표시만이고 난수를 쓰지 않는다.
 */

type Key = FieldRoadColorKey;
type Pair = readonly [FieldRoadSprite, FieldRoadSprite];

const GLOW: Ramp = ['waterDeep', 'water', 'waterShallow', 'waterLight', 'petalWhite'];
const STONE: Ramp = ['rockDeep', 'rockDark', 'stone', 'stoneLight', 'rockGlint'];

/** 선 돌 하나 — 위가 둥근 판석. 왼쪽 면이 밝고 오른쪽 면이 어둡다. 윗부분에 이끼(있으면). */
const paintMenhir = (s: FieldRoadSprite, cx: number, top: number, bottom: number, halfWidth: number, salt: number, moss: boolean): void => {
    for (let y = top; y <= bottom; y += 1) {
        const t = (y - top) / Math.max(1, bottom - top);
        const hw = Math.round(halfWidth * (t < 0.18 ? 0.55 + t * 2.5 : 1));
        for (let x = cx - hw; x <= cx + hw; x += 1) {
            const rel = (x - cx) / Math.max(1, hw);
            let key: Key = rel < -0.55 ? 'stoneLight' : rel < 0.3 ? 'stone' : rel < 0.75 ? 'rockDark' : 'rockDeep';
            if (y === top) key = 'rockGlint';
            else if (grain(x >> 1, y >> 2, 200 + salt) < 0.08) key = 'rockMid';
            if (moss && y - top < 9 + Math.floor(hash01(x, 201 + salt) * 6) && grain(x >> 1, y >> 1, 202 + salt) < 0.55) key = grain(x, y, 203) < 0.5 ? 'leafMid' : 'leafLight';
            setPx(s, x, y, key);
        }
    }
};

/** 숲 — 이끼 낀 선돌 셋(가운데가 가장 높다)과 발밑의 풀. */
const makeStandingStones = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(60, 78);
    const stones: readonly (readonly [number, number, number])[] = variant === 0
        ? [[12, 34, 6], [31, 8, 8], [49, 28, 6]]
        : [[13, 26, 6], [32, 12, 8], [48, 36, 5]];
    stones.forEach(([cx, top, hw], i) => paintMenhir(s, cx, top, 74, hw, i + variant * 3, true));
    for (let x = 2; x < 58; x += 2) if (hash01(x, 205 + variant) < 0.6) fillRect(s, x, 72 + Math.floor(hash01(x, 206) * 2), 1, 4, 'tallTip');
    return outline(s);
};

/** 수역 — 돌을 쌓은 우물. 고인 물 · 나무 기둥 둘과 지붕 · 매달린 두레박. */
const makeWell = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(56, 76);
    // 지붕과 기둥
    for (let y = 4; y <= 16; y += 1) {
        const half = 4 + (y - 4) * 2;
        for (let x = 28 - half; x <= 27 + half; x += 1) setPx(s, x, y, y === 16 ? 'woodDark' : (x + y) % 6 === 0 ? 'woodDark' : x < 28 ? 'woodLight' : 'wood');
    }
    fillRect(s, 8, 16, 4, 36, 'wood');
    fillRect(s, 8, 16, 1, 36, 'woodLight');
    fillRect(s, 44, 16, 4, 36, 'wood');
    fillRect(s, 47, 16, 1, 36, 'woodDark');
    fillRect(s, 10, 22, 36, 2, 'woodDark');
    // 두레박 줄과 통
    fillRect(s, variant === 0 ? 24 : 32, 24, 1, 10, 'trunkDark');
    fillRect(s, variant === 0 ? 21 : 29, 34, 7, 6, 'wood');
    fillRect(s, variant === 0 ? 21 : 29, 34, 7, 1, 'woodLight');
    // 돌 둘레 — 위에서 본 물 + 앞면의 돌 켜
    for (let y = 46; y <= 52; y += 1) {
        for (let x = 6; x <= 49; x += 1) {
            const r = Math.hypot((x + 0.5 - 28) / 22, (y + 0.5 - 49) / 4);
            if (r > 1) continue;
            setPx(s, x, y, r > 0.78 ? 'stoneLight' : r > 0.62 ? 'rockDark' : y < 49 ? 'waterShallow' : 'water');
        }
    }
    for (let y = 52; y <= 73; y += 1) {
        const course = Math.floor((y - 52) / 5);
        for (let x = 6; x <= 49; x += 1) {
            const seam = (y - 52) % 5 === 4 || (x + course * 4) % 9 === 0;
            const rel = (x - 28) / 22;
            setPx(s, x, y, seam ? 'rockDark' : rel < -0.55 ? 'stoneLight' : rel < 0.5 ? 'stone' : 'rockMid');
        }
    }
    for (let x = 6; x <= 49; x += 1) if (grain(x >> 1, 0, 208 + variant) < 0.35) setPx(s, x, 53, grain(x, 1, 209) < 0.5 ? 'leafMid' : 'leafDark');
    return outline(s);
};

/** 화염 — 낮은 용암 분화구. 거친 바위 둔덕의 입이 빛나고 옆면으로 용암이 한 줄 흐른다. */
const makeCrater = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(64, 56);
    shadeClumps(s, variant === 0
        ? [[32, 40, 30, 15, -0.08], [20, 32, 14, 12], [44, 33, 14, 12, -0.04], [32, 26, 18, 10]]
        : [[32, 41, 30, 14, -0.08], [22, 30, 15, 13], [43, 34, 13, 11, -0.04], [33, 25, 16, 10]], ROCK, ROCK_STYLE);
    // 분화구 입 — 가운데가 가장 밝다
    for (let y = 18; y <= 28; y += 1) {
        for (let x = 18; x <= 46; x += 1) {
            const r = Math.hypot((x + 0.5 - 32) / 13, (y + 0.5 - 23) / 4.5);
            if (r > 1) continue;
            setPx(s, x, y, r < 0.35 ? 'waterLight' : r < 0.65 ? 'waterShallow' : r < 0.85 ? 'water' : 'waterDeep');
        }
    }
    // 옆으로 흘러내린 용암 한 줄
    const flowX = variant === 0 ? 38 : 25;
    for (let y = 27; y <= 50; y += 1) {
        const x = flowX + Math.round(Math.sin(y / 4) * 1.5) + (variant === 0 ? Math.floor((y - 27) / 6) : -Math.floor((y - 27) / 6));
        setPx(s, x, y, y % 5 === 0 ? 'waterLight' : 'waterShallow');
        setPx(s, x + 1, y, 'water');
    }
    // 연기 · 불씨 — 입 위에 몇 점
    [[29, 12], [34, 9], [31, 5], [37, 14]].forEach(([x, y], i) => setPx(s, x + variant, y, i % 2 === 0 ? 'petalGold' : 'waterShallow'));
    return outline(s);
};

/** 깎인 결정 하나(밑 중심 · 밑 반폭 · 끝 · 끝 높이) — 능선 왼쪽 면이 밝다. */
const paintShard = (s: FieldRoadSprite, baseX: number, baseY: number, halfWidth: number, tipX: number, tipY: number, ramp: Ramp): void => {
    for (let y = tipY; y <= baseY; y += 1) {
        const t = (y - tipY) / Math.max(1, baseY - tipY);
        const ridge = tipX + (baseX - tipX) * t;
        const hw = Math.max(0.6, halfWidth * Math.min(1, t * 2.2));
        for (let x = Math.ceil(ridge - hw); x <= Math.floor(ridge + hw); x += 1) {
            const rel = (x - ridge) / hw;
            setPx(s, x, y, rel < -0.7 ? ramp[2] : rel < -0.1 ? ramp[3] : rel < 0.12 ? ramp[4] : rel < 0.68 ? ramp[1] : ramp[0]);
        }
    }
};

/** 한랭 — 얼음 첨탑 무리. 큰 결정 하나와 작은 결정들, 끝에 눈. */
const makeIceSpires = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(60, 84);
    const shards: readonly (readonly [number, number, number, number])[] = variant === 0
        ? [[14, 8, 9, 40], [45, 7, 50, 34], [29, 11, 27, 3], [38, 6, 40, 46]]
        : [[16, 7, 11, 34], [44, 8, 49, 40], [30, 12, 33, 4], [22, 6, 19, 50]];
    shards.forEach(([baseX, hw, tipX, tipY]) => paintShard(s, baseX, 80, hw, tipX, tipY, GLOW));
    // 끝에 얹힌 눈
    shards.forEach(([, , tipX, tipY]) => { setPx(s, tipX, tipY, 'petalWhite'); setPx(s, tipX, tipY + 1, 'petalWhite'); });
    fillRect(s, 4, 80, 52, 2, 'petalWhite');
    return outline(s);
};

/** 떠 있는 섬 하나 — 위는 풀이 덮인 평평한 땅, 아래로 좁아지는 바위 뿌리와 늘어진 덩굴. */
const paintIsland = (s: FieldRoadSprite, cx: number, top: number, halfWidth: number, depth: number, salt: number): void => {
    for (let y = top; y <= top + depth; y += 1) {
        const t = (y - top) / depth;
        const hw = Math.max(1, Math.round(halfWidth * (1 - t * t) + (hash01(y, 220 + salt) - 0.5) * 2));
        for (let x = cx - hw; x <= cx + hw; x += 1) {
            const rel = (x - cx) / hw;
            let key: Key;
            if (y - top < 3) key = y === top ? 'leafGlint' : rel < 0 ? 'leafLight' : 'leafMid';
            else if (y - top < 5) key = grain(x, y, 221 + salt) < 0.5 ? 'leafDark' : 'trunkDark';
            else key = rel < -0.45 ? 'stoneLight' : rel < 0.25 ? 'stone' : 'rockDark';
            if (y - top >= 5 && grain(x >> 1, y >> 1, 222 + salt) < 0.08) key = 'rockMid';
            setPx(s, x, y, key);
        }
    }
    // 늘어진 덩굴 두 가닥과 꽃 한 송이
    [[-halfWidth + 3, 5], [halfWidth - 4, 7]].forEach(([dx, length], i) => {
        for (let k = 0; k < length; k += 1) setPx(s, cx + dx, top + 5 + k, k === length - 1 ? 'leafLight' : 'leafMid');
        setPx(s, cx + dx + (i === 0 ? 3 : -3), top - 1, i === 0 ? 'petalPink' : 'petalWhite');
    });
};

/** 창공 — 받침 위로 떠 있는 작은 섬 셋. 큰 섬 밑에 구름 자락. */
const makeFloatingStones = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(62, 82);
    // 받침 — 두 단(가운데 섬이 이 위에 떠 있다)
    fillRect(s, 15, 72, 32, 8, 'stone');
    fillRect(s, 15, 72, 32, 1, 'stoneLight');
    fillRect(s, 19, 66, 24, 6, 'stone');
    fillRect(s, 19, 66, 24, 1, 'rockGlint');
    fillRect(s, 41, 66, 2, 14, 'rockDark');
    fillRect(s, 45, 72, 2, 8, 'rockDark');
    const islands: readonly (readonly [number, number, number, number])[] = variant === 0
        ? [[31, 38, 14, 16], [13, 16, 8, 10], [48, 6, 9, 11]]
        : [[31, 36, 15, 17], [49, 14, 8, 10], [14, 4, 9, 11]];
    islands.forEach(([cx, top, hw, depth], i) => paintIsland(s, cx, top, hw, depth, i + variant * 3));
    // 큰 섬 밑 구름 자락
    const [cx, top, hw, depth] = islands[0];
    for (let x = cx - hw + 2; x <= cx + hw - 2; x += 1) if (hash01(x, 225 + variant) < 0.75) setPx(s, x, top + depth + 3 + (x % 3 === 0 ? 1 : 0), 'petalWhite');
    return outline(s);
};

/** 비전 — 룬 오벨리스크. 어두운 돌기둥에 빛나는 룬 세 줄, 꼭대기에 수정. */
const makeObelisk = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(44, 88);
    const cx = 22;
    for (let y = 14; y <= 84; y += 1) {
        const hw = 7 + Math.floor((y - 14) / 20);
        for (let x = cx - hw; x <= cx + hw; x += 1) {
            const rel = (x - cx) / hw;
            setPx(s, x, y, rel < -0.6 ? 'rockMid' : rel < 0.3 ? 'rockDark' : 'rockDeep');
        }
    }
    fillRect(s, cx - 12, 80, 25, 6, 'stone');
    fillRect(s, cx - 12, 80, 25, 1, 'stoneLight');
    // 꼭대기 수정
    paintShard(s, cx, 15, 6, cx + (variant === 0 ? -1 : 1), 1, GLOW);
    // 룬 — 짧은 획 몇 개(변형마다 다른 무늬)
    const runes = variant === 0 ? [[-3, 24], [1, 32], [-2, 44], [2, 54], [-1, 64]] : [[2, 26], [-2, 36], [1, 46], [-3, 56], [0, 66]];
    runes.forEach(([dx, y], i) => {
        fillRect(s, cx + dx - 2, y, 5, 1, 'waterLight');
        fillRect(s, cx + dx + (i % 2 === 0 ? -2 : 2), y - 3, 1, 4, 'waterShallow');
        setPx(s, cx + dx, y + 2, 'waterShallow');
    });
    return outline(s);
};

/** 심연 — 땅에서 솟은 검은 바위 둘 사이로 핏빛이 새는 균열. */
const makeRift = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(60, 70);
    paintShard(s, 16, 66, 11, variant === 0 ? 20 : 12, 10, ['rockDeep', 'rockDeep', 'rockDark', 'rockMid', 'rockLight']);
    paintShard(s, 44, 66, 10, variant === 0 ? 40 : 47, 18, ['rockDeep', 'rockDeep', 'rockDark', 'rockMid', 'rockLight']);
    // 사이의 균열 — 아래가 넓고 가장 밝다
    for (let y = 22; y <= 66; y += 1) {
        const t = (y - 22) / 44;
        const hw = Math.max(1, Math.round(1 + t * 5));
        const mid = 30 + Math.round(Math.sin(y / 5) * 2);
        for (let x = mid - hw; x <= mid + hw; x += 1) setPx(s, x, y, Math.abs(x - mid) <= hw / 3 ? 'waterLight' : Math.abs(x - mid) <= hw * 0.7 ? 'waterShallow' : 'water');
    }
    // 떠오르는 불티
    [[28, 14], [33, 9], [30, 4], [26, 18]].forEach(([x, y], i) => setPx(s, x + variant, y, i % 2 === 0 ? 'waterLight' : 'waterShallow'));
    return outline(s);
};

/** 돌 켜를 쌓은 기둥 · 상인방 칸 하나 */
const paintBlocks = (s: FieldRoadSprite, x0: number, y0: number, w: number, h: number, salt: number): void => {
    for (let y = y0; y < y0 + h; y += 1) {
        const course = Math.floor((y - y0) / 7);
        for (let x = x0; x < x0 + w; x += 1) {
            const seam = (y - y0) % 7 === 6 || (x - x0 + course * 4) % 9 === 0;
            let key: Key = seam ? 'rockDark' : x < x0 + 2 ? 'stoneLight' : x >= x0 + w - 2 ? 'rockMid' : 'stone';
            if (!seam && grain(x >> 1, y >> 1, 215 + salt) < 0.1) key = 'rockMid';
            setPx(s, x, y, key);
        }
    }
};

/** 폐허 — 무너진 아치. 기둥 둘 · 한쪽만 남은 상인방 · 떨어진 돌덩이 · 이끼. */
const makeBrokenArch = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(64, 82);
    const left = variant === 0 ? 6 : 42;
    const right = variant === 0 ? 42 : 6;
    paintBlocks(s, left, 10, 16, 70, 0);
    paintBlocks(s, right, 34, 16, 46, 1);
    // 남은 상인방 — 높은 기둥 쪽에서 비스듬히 끊겼다
    const lintelX = variant === 0 ? 6 : 26;
    paintBlocks(s, lintelX, 4, 32, 8, 2);
    for (let x = lintelX; x < lintelX + 32; x += 1) {
        const broken = variant === 0 ? x > lintelX + 26 : x < lintelX + 6;
        if (broken) for (let y = 4; y < 12; y += 1) if ((variant === 0 ? x - (lintelX + 26) : lintelX + 6 - x) > (y - 4) / 2) setPx(s, x, y, 'rockDark');
    }
    fillRect(s, lintelX, 4, 32, 1, 'rockGlint');
    // 기둥 윗면 · 이끼
    for (let x = 0; x < 64; x += 1) {
        for (let y = 0; y < 82; y += 1) {
            const i = y * 64 + x;
            const key = s.px[i];
            const above = y > 0 ? s.px[i - 64] : null;
            if (key && key !== 'outline' && above === null && grain(x >> 1, y, 218 + variant) < 0.55) setPx(s, x, y, grain(x, y, 219) < 0.5 ? 'leafMid' : 'leafLight');
        }
    }
    // 떨어진 돌덩이
    paintBlocks(s, 26, 70, 10, 10, 3);
    return outline(s);
};

/** 굴 — 버려진 갱목과 광석 수레. 기둥 둘에 걸친 들보 아래에 빛나는 광석을 실은 수레가 멈춰 있다. */
const makeMineCart = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(64, 66);
    const post = (x: number, top: number): void => {
        fillRect(s, x, top, 6, 62 - top, 'wood');
        fillRect(s, x, top, 2, 62 - top, 'woodLight');
        fillRect(s, x + 5, top, 1, 62 - top, 'woodDark');
        for (let y = top + 6; y < 60; y += 9) fillRect(s, x + 2, y + (x % 3), 2, 1, 'woodDark');
    };
    post(5, 8);
    post(53, 8);
    // 들보 — 한쪽이 내려앉았다
    for (let x = 1; x < 63; x += 1) {
        const y = 4 + Math.floor((variant === 0 ? x : 63 - x) / 16);
        fillRect(s, x, y, 1, 7, 'wood');
        setPx(s, x, y, 'woodLight');
        setPx(s, x, y + 6, 'woodDark');
    }
    // 버팀목
    for (let i = 0; i < 9; i += 1) { fillRect(s, 11 + i, 20 - i, 3, 3, 'woodDark'); fillRect(s, 50 - i, 20 - i, 3, 3, 'wood'); }
    // 수레 — 아래로 좁아지는 통과 쇠테, 바퀴 둘
    const left = variant === 0 ? 15 : 17;
    for (let y = 40; y <= 54; y += 1) {
        const inset = Math.floor((y - 40) / 5);
        fillRect(s, left + inset, y, 32 - inset * 2, 1, y % 5 === 4 ? 'woodDark' : 'wood');
        fillRect(s, left + inset, y, 2, 1, 'woodLight');
    }
    fillRect(s, left - 1, 39, 34, 2, 'rockMid');
    fillRect(s, left - 1, 39, 34, 1, 'rockLight');
    [left + 8, left + 24].forEach((cx) => {
        for (let y = 53; y <= 62; y += 1) for (let x = cx - 5; x <= cx + 5; x += 1) {
            const r = Math.hypot(x - cx, y - 57.5) / 4.8;
            if (r <= 1) setPx(s, x, y, r > 0.72 ? 'rockDark' : r > 0.3 ? 'rockMid' : 'rockGlint');
        }
    });
    // 실린 광석 — 푸른 결정이 섞여 있다
    shadeClumps(s, [[left + 8, 36, 8, 5], [left + 23, 36, 9, 5, -0.05], [left + 16, 32, 8, 5, 0.08]], ROCK, ROCK_STYLE);
    [[left + 6, 33], [left + 15, 29], [left + 25, 34], [left + 19, 35]].forEach(([x, y]) => { fillRect(s, x, y, 3, 3, 'waterShallow'); setPx(s, x, y, 'waterLight'); });
    return outline(s);
};

/** 실내 — 쇠창살 문이 닫힌 돌 아치. 창살 너머는 어둡고, 창살 하나가 휘어 있다. */
const makeIronGate = (variant: 0 | 1): FieldRoadSprite => {
    const s = blank(64, 78);
    paintBlocks(s, 5, 14, 13, 62, 4);
    paintBlocks(s, 46, 14, 13, 62, 5);
    paintBlocks(s, 3, 4, 58, 13, 6);
    fillRect(s, 3, 4, 58, 1, 'rockGlint');
    fillRect(s, 18, 17, 28, 57, 'void');
    fillRect(s, 18, 17, 28, 3, 'rockDeep');
    const bent = variant === 0 ? 2 : 4;
    [21, 26, 31, 36, 41].forEach((x, i) => {
        for (let y = 17; y < 74; y += 1) {
            const lean = i === bent ? Math.round(Math.sin(((y - 17) / 57) * Math.PI) * (variant === 0 ? 3 : -3)) : 0;
            setPx(s, x + lean, y, 'rockLight');
            setPx(s, x + lean + 1, y, 'rockDark');
        }
    });
    [28, 50].forEach((y) => { fillRect(s, 18, y, 28, 2, 'rockMid'); fillRect(s, 18, y + 2, 28, 1, 'rockDeep'); });
    // 자물쇠
    fillRect(s, 29, 46, 7, 8, 'gold');
    fillRect(s, 29, 46, 7, 1, 'goldLight');
    fillRect(s, 32, 49, 1, 3, 'woodDark');
    return outline(s);
};

const both = (make: (variant: 0 | 1) => FieldRoadSprite): Pair => [make(0), make(1)];

const LANDMARKS: Readonly<Record<FieldBiome, Pair>> = {
    forest: both(makeStandingStones),
    water: both(makeWell),
    ember: both(makeCrater),
    frost: both(makeIceSpires),
    sky: both(makeFloatingStones),
    arcane: both(makeObelisk),
    abyss: both(makeRift),
    ruin: both(makeBrokenArch),
    cave: both(makeMineCart),
    hall: both(makeIronGate),
};

/** 이 바이옴의 큰 조각 */
export const getFieldRoadLandmarkSprite = (biome: FieldBiome, variant: 0 | 1): FieldRoadSprite => LANDMARKS[biome][variant];
