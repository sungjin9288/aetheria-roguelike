import type { WorldLandmark } from '../data/worldMapLayout';
import type { FieldRoadColorKey } from '../data/fieldRoadPalette';
import { LEAF, LEAF_STYLE, PINE, ROCK, ROCK_STYLE, blank, fillRect, outline, paintTrunk, setPx, shadeClumps, type FieldRoadSprite, type Ramp } from './fieldRoadSprites';

/**
 * 2026-12-28 세계 지도의 표지(docs/design/overhaul-2026-12/GAME_OVERHAUL_PLAN.md §5 L5) — 지역마다 그 이름이 말하는 것 하나가 땅 위에 선다(성 · 탑 · 화산 · 무덤 …).
 * 가 보지 않은 곳도 무엇이 있는 땅인지 그림으로 말한다. 24 × 24칸, 밑변이 맨 아래 줄이다. 색은 길 지도 팔레트의 key만 써서 그 지역 바이옴의 색으로 칠해진다
 * (key 이름은 숲 기준 — 화염의 `water*`는 용암, 비전은 빛나는 물, 심연은 핏빛). 순수 함수이고 난수를 쓰지 않는다.
 */
type Key = FieldRoadColorKey;
type Sprite = FieldRoadSprite;

export const LANDMARK_SIZE = 24;
const BASE = LANDMARK_SIZE - 2;
const GLOW: Ramp = ['waterDeep', 'water', 'waterShallow', 'waterLight', 'petalWhite'];

/** 돌벽 — 왼쪽 한 줄이 밝고 오른쪽 한 줄이 어둡다 */
const wall = (s: Sprite, x: number, y: number, w: number, h: number, body: Key = 'stone', light: Key = 'stoneLight', dark: Key = 'rockDark'): void => {
    fillRect(s, x, y, w, h, body);
    fillRect(s, x, y, 1, h, light);
    fillRect(s, x + w - 1, y, 1, h, dark);
};

/** 뾰족지붕 — 밑변이 `y`, 위로 갈수록 좁아진다 */
const spire = (s: Sprite, cx: number, y: number, half: number, height: number, light: Key, dark: Key): void => {
    for (let row = 0; row < height; row += 1) {
        const hw = Math.round(half * (1 - row / height));
        for (let x = cx - hw; x <= cx + hw; x += 1) setPx(s, x, y - row, x <= cx - hw / 3 ? light : dark);
    }
};

const crenels = (s: Sprite, x: number, y: number, w: number): void => {
    for (let px = x; px < x + w; px += 2) setPx(s, px, y - 1, 'stoneLight');
};

const disc = (s: Sprite, cx: number, cy: number, rx: number, ry: number, colorAt: (r: number, dx: number, dy: number) => Key): void => {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y += 1) {
        for (let x = Math.floor(cx - rx); x <= cx + rx; x += 1) {
            const [dx, dy] = [(x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry];
            const r = Math.hypot(dx, dy);
            if (r <= 1) setPx(s, x, y, colorAt(r, dx, dy));
        }
    }
};

const house = (s: Sprite, x: number, y: number, w: number): void => {
    wall(s, x, y, w, BASE - y + 1, 'woodLight', 'dirtLight', 'wood');
    for (let row = 0; row < 4; row += 1) fillRect(s, x - 1 + row, y - 1 - row, w + 2 - row * 2, 1, row % 2 ? 'trunk' : 'woodDark');
    fillRect(s, x + 2, y + 2, 2, 2, 'goldLight');
};

const shard = (s: Sprite, x: number, top: number, half: number, ramp: Ramp): void => {
    for (let y = top; y <= BASE; y += 1) {
        const hw = Math.min(half, Math.round((y - top) * 0.7));
        for (let px = x - hw; px <= x + hw; px += 1) setPx(s, px, y, px < x ? ramp[3] : px === x ? ramp[4] : ramp[1]);
    }
};

const column = (s: Sprite, x: number, top: number, bottom = BASE): void => {
    wall(s, x, top, 3, bottom - top + 1);
    fillRect(s, x - 1, top, 5, 1, 'rockGlint');
};

const peak = (s: Sprite, cx: number, top: number, half: number): void => {
    const height = BASE - top;
    for (let y = top; y <= BASE; y += 1) {
        const hw = Math.round((half * (y - top + 1)) / height);
        for (let x = cx - hw; x <= cx + hw; x += 1) {
            const snow = y - top < 4 + ((x * 5) % 3);
            setPx(s, x, y, snow ? (x <= cx ? 'petalWhite' : 'rockGlint') : x <= cx - 1 ? 'rockMid' : 'rockDark');
        }
    }
};

const tree = (s: Sprite, cx: number, cy: number, r: number, ramp: Ramp = LEAF): void => {
    paintTrunk(s, cx, cy, Math.min(BASE, cy + r + 4), 1);
    shadeClumps(s, [[cx, cy, r, r * 0.9]], ramp, LEAF_STYLE);
};

const fortWall = (s: Sprite): void => {
    wall(s, 5, 13, 14, BASE - 12);
    crenels(s, 5, 13, 14);
    [2, 17].forEach((x) => { wall(s, x, 8, 5, BASE - 7); crenels(s, x, 8, 5); fillRect(s, x + 2, 12, 1, 3, 'void'); });
    fillRect(s, 10, 16, 4, BASE - 15, 'void');
};

const PAINTERS: Readonly<Record<WorldLandmark, (s: Sprite) => void>> = {
    village: (s) => { house(s, 2, 12, 9); house(s, 13, 14, 8); fillRect(s, 8, 5, 2, 4, 'rockMid'); fillRect(s, 5, 18, 2, 5, 'trunkDark'); },
    camp: (s) => { spire(s, 9, BASE, 8, 15, 'dirtLight', 'wood'); fillRect(s, 8, 15, 2, 8, 'void'); fillRect(s, 18, 20, 4, 3, 'trunkDark'); fillRect(s, 19, 16, 2, 4, 'gold'); setPx(s, 20, 15, 'goldLight'); },
    fort: fortWall,
    palace: (s) => {
        wall(s, 4, 13, 16, BASE - 12, 'stoneLight', 'rockGlint', 'stone');
        disc(s, 12, 11, 6, 6, (_r, dx) => (dx < -0.2 ? 'goldLight' : 'gold'));
        fillRect(s, 6, 12, 12, 2, 'rockGlint');
        [3, 19].forEach((x) => { wall(s, x - 1, 10, 4, BASE - 9, 'stoneLight', 'rockGlint', 'stone'); spire(s, x + 1, 9, 2, 5, 'goldLight', 'gold'); });
        fillRect(s, 11, 2, 2, 3, 'gold');
        fillRect(s, 10, 17, 4, 6, 'woodDark');
    },
    temple: (s) => {
        spire(s, 12, 9, 10, 7, 'rockGlint', 'stoneLight');
        fillRect(s, 2, 9, 20, 2, 'stoneLight');
        [3, 8, 13, 18].forEach((x) => wall(s, x, 11, 3, 9));
        fillRect(s, 2, 20, 20, 1, 'rockGlint');
        fillRect(s, 1, 21, 22, 2, 'stone');
        fillRect(s, 11, 5, 2, 2, 'waterShallow');
    },
    castle: (s) => {
        wall(s, 5, 14, 14, BASE - 13, 'rockDark', 'rockMid', 'rockDeep');
        [[4, 10], [20, 10], [12, 7]].forEach(([cx, top]) => {
            wall(s, cx! - 2, top!, 5, BASE - top! + 1, 'rockDark', 'rockMid', 'rockDeep');
            spire(s, cx!, top! - 1, 3, 6, 'leafMid', 'leafDark');
            fillRect(s, cx!, top! + 3, 1, 2, 'waterLight');
        });
        fillRect(s, 11, 18, 3, 5, 'void');
    },
    demonKeep: (s) => {
        wall(s, 3, 13, 18, BASE - 12, 'rockDeep', 'rockDark', 'void');
        wall(s, 8, 7, 8, BASE - 6, 'rockDeep', 'rockDark', 'void');
        [[8, -1], [15, 1]].forEach(([x, side]) => { for (let i = 0; i < 6; i += 1) fillRect(s, x! + side! * Math.round(Math.sin(i / 2) * 3), 6 - i, 2, 1, i > 3 ? 'petalWhite' : 'rockLight'); });
        [[4, 11], [20, 11]].forEach(([cx, y]) => spire(s, cx!, y! + 1, 2, 7, 'leafMid', 'leafDark'));
        fillRect(s, 9, 11, 2, 2, 'waterLight'); fillRect(s, 13, 11, 2, 2, 'waterLight');
        fillRect(s, 9, 17, 6, 6, 'water'); fillRect(s, 11, 18, 2, 5, 'waterLight');
    },
    tower: (s) => { wall(s, 8, 8, 8, BASE - 7); fillRect(s, 7, 8, 10, 2, 'stoneLight'); spire(s, 12, 7, 6, 7, 'leafLight', 'leafDark'); [12, 16].forEach((y) => fillRect(s, 11, y, 2, 2, 'waterLight')); fillRect(s, 10, 19, 3, 4, 'void'); },
    // 사람이 판 갱도(cave)와 달리 버팀목이 없는 입 — 위아래로 종유석이 났다
    cavern: (s) => {
        shadeClumps(s, [[12, 13, 11, 10, -0.05], [5, 17, 5, 5], [19, 17, 5, 5]], ROCK, ROCK_STYLE);
        disc(s, 12, 17, 8, 6, () => 'void');
        fillRect(s, 5, 18, 14, 5, 'void');
        [[7, 4], [10, 6], [14, 3], [17, 5]].forEach(([x, long]) => { for (let row = 0; row < long!; row += 1) fillRect(s, x! - (row < 2 ? 1 : 0), 11 + row, row < 2 ? 2 : 1, 1, row < 2 ? 'rockMid' : 'rockGlint'); });
        [[8, 3], [15, 4]].forEach(([x, high]) => { for (let row = 0; row < high!; row += 1) fillRect(s, x! - (row < 2 ? 1 : 0), BASE - row, row < 2 ? 3 : 1, 1, 'rockMid'); });
    },
    cave: (s) => { shadeClumps(s, [[12, 16, 11, 9, -0.05], [7, 14, 6, 6], [16, 12, 7, 6]], ROCK, ROCK_STYLE); disc(s, 12, 20, 5, 6, () => 'void'); fillRect(s, 6, 13, 2, 10, 'wood'); fillRect(s, 17, 13, 2, 10, 'woodDark'); fillRect(s, 5, 12, 15, 2, 'woodLight'); },
    maze: (s) => {
        wall(s, 2, 6, 20, BASE - 5, 'rockDark', 'stone', 'rockDeep');
        [[4, 8, 16, 2], [4, 8, 2, 12], [18, 8, 2, 8], [8, 12, 8, 2], [8, 12, 2, 8], [8, 18, 12, 2], [13, 14, 2, 4]].forEach(([x, y, w, h]) => fillRect(s, x!, y!, w!, h!, 'dirtLight'));
        fillRect(s, 11, 20, 3, 3, 'dirtLight');
    },
    pyramid: (s) => {
        for (let y = 4; y <= BASE; y += 1) {
            const hw = Math.round((y - 3) * 0.6);
            for (let x = 12 - hw; x <= 12 + hw; x += 1) setPx(s, x, y, y % 4 === 3 ? 'dirtDark' : x < 13 - hw * 0.1 ? 'dirtLight' : 'dirt');
        }
        fillRect(s, 11, 19, 3, 4, 'void');
        fillRect(s, 11, 4, 3, 2, 'goldLight');
    },
    graves: (s) => {
        [[4, 13, 5], [11, 10, 6], [18, 15, 4]].forEach(([x, y, w]) => { wall(s, x! - 1, y!, w!, BASE - y! + 1); fillRect(s, x!, y! - 1, w! - 2, 1, 'rockGlint'); });
        fillRect(s, 13, 13, 1, 5, 'rockDeep'); fillRect(s, 12, 14, 3, 1, 'rockDeep');
        fillRect(s, 20, 5, 1, 9, 'trunkDark'); fillRect(s, 17, 7, 3, 1, 'trunkDark'); fillRect(s, 21, 5, 2, 1, 'trunkDark');
    },
    volcano: (s) => {
        for (let y = 7; y <= BASE; y += 1) { const hw = 4 + Math.round((y - 7) * 0.5); for (let x = 12 - hw; x <= 12 + hw; x += 1) setPx(s, x, y, x < 11 ? 'rockDark' : 'rockDeep'); }
        fillRect(s, 8, 7, 9, 2, 'waterLight');
        fillRect(s, 10, 9, 2, 8, 'waterShallow'); fillRect(s, 14, 9, 2, 5, 'water'); fillRect(s, 9, 16, 2, 6, 'water');
        fillRect(s, 11, 2, 3, 3, 'rockMid'); fillRect(s, 14, 1, 3, 2, 'rockDark');
    },
    canyon: (s) => { shadeClumps(s, [[5, 14, 5, 9], [19, 13, 5, 10, -0.08]], ROCK, ROCK_STYLE); for (let y = 6; y <= BASE; y += 1) { const x = 11 + Math.round(Math.sin(y / 3)); fillRect(s, x - 1, y, 4, 1, 'waterDeep'); fillRect(s, x, y, 2, 1, 'waterShallow'); } },
    nest: (s) => {
        disc(s, 12, 18, 11, 5, (r) => (r > 0.72 ? 'trunkLight' : 'trunkDark'));
        [[8, 14], [15, 14], [12, 12]].forEach(([x, y]) => disc(s, x!, y!, 3, 4, (_r, dx) => (dx < 0 ? 'petalWhite' : 'petalGold')));
        for (let x = 2; x < 22; x += 1) setPx(s, x, 19 + (x % 3), x % 2 ? 'trunkLight' : 'trunk');
        spire(s, 4, 14, 1, 9, 'rockLight', 'rockMid'); spire(s, 20, 14, 1, 9, 'rockLight', 'rockMid');
    },
    lake: (s) => { disc(s, 12, 16, 11, 7, (r) => (r > 0.86 ? 'shore' : r > 0.6 ? 'waterShallow' : 'water')); fillRect(s, 6, 14, 4, 1, 'waterLight'); fillRect(s, 12, 17, 5, 1, 'waterLight'); spire(s, 12, 12, 2, 9, 'petalWhite', 'waterLight'); },
    river: (s) => { for (let y = 3; y <= BASE; y += 1) { const x = 12 + Math.round(Math.sin(y / 3.4) * 5); fillRect(s, x - 4, y, 9, 1, 'shore'); fillRect(s, x - 3, y, 7, 1, y % 4 === 0 ? 'waterLight' : x % 2 ? 'waterShallow' : 'water'); } },
    vortex: (s) => { disc(s, 12, 14, 11, 9, (r, dx, dy) => (r < 0.2 ? 'void' : GLOW[Math.floor(((Math.atan2(dy, dx) / Math.PI + 1) * 2 + r * 4) % 4)]!)); },
    island: (s) => {
        for (let y = 11; y <= 21; y += 1) { const hw = Math.round(10 * (1 - ((y - 11) / 11) ** 1.6)); for (let x = 12 - hw; x <= 12 + hw; x += 1) setPx(s, x, y, y < 13 ? 'leafLight' : x < 10 ? 'stoneLight' : x < 14 ? 'stone' : 'rockDark'); }
        tree(s, 9, 6, 4); house(s, 14, 8, 5); fillRect(s, 14, 11, 5, 12, 'stone'); fillRect(s, 14, 11, 5, 2, 'leafLight'); fillRect(s, 15, 19, 5, 4, 'void');
        for (let y = 13; y < LANDMARK_SIZE; y += 1) for (let x = 0; x < LANDMARK_SIZE; x += 1) if (Math.abs(x - 12) > 10 * (1 - ((y - 11) / 11) ** 1.6)) s.px[y * LANDMARK_SIZE + x] = null;
    },
    peaks: (s) => { peak(s, 17, 9, 6); peak(s, 8, 3, 8); },
    grove: (s) => { tree(s, 12, 8, 6); tree(s, 5, 14, 5); tree(s, 18, 14, 5); },
    worldTree: (s) => { paintTrunk(s, 12, 10, BASE, 3); shadeClumps(s, [[6, 9, 6, 5, -0.06], [18, 9, 6, 5, -0.06], [12, 6, 8, 6], [12, 11, 6, 3, -0.1]], LEAF, LEAF_STYLE); [[5, 7], [12, 4], [18, 8]].forEach(([x, y]) => setPx(s, x!, y!, 'goldLight')); },
    crystals: (s) => { shard(s, 6, 11, 3, GLOW); shard(s, 18, 9, 3, GLOW); shard(s, 12, 3, 4, GLOW); },
    rift: (s) => {
        for (let y = 2; y <= BASE; y += 1) { const hw = Math.round(4.5 * Math.sin(((y - 1) / 22) * Math.PI)); const x = 12 + Math.round(Math.sin(y / 2.2)); for (let px = x - hw; px <= x + hw; px += 1) setPx(s, px, y, Math.abs(px - x) === hw ? 'waterLight' : Math.abs(px - x) > hw - 2 ? 'waterShallow' : 'void'); }
        [[2, 17, 4], [19, 15, 4], [3, 8, 2], [20, 7, 2]].forEach(([x, y, w]) => wall(s, x!, y!, w!, w! + 1));
    },
    portal: (s) => { disc(s, 12, 12, 10, 10, (r) => (r > 0.72 ? 'stone' : r > 0.62 ? 'rockDark' : r > 0.35 ? 'waterShallow' : 'waterLight')); fillRect(s, 2, 12, 3, 11, 'stoneLight'); fillRect(s, 19, 12, 3, 11, 'rockDark'); fillRect(s, 6, 13, 12, 10, 'water'); fillRect(s, 9, 13, 6, 10, 'waterShallow'); },
    ruins: (s) => { column(s, 3, 9); column(s, 9, 5); column(s, 16, 13); fillRect(s, 2, 21, 20, 2, 'rockDark'); fillRect(s, 8, 4, 6, 2, 'stoneLight'); fillRect(s, 19, 19, 3, 2, 'stoneLight'); fillRect(s, 13, 20, 2, 2, 'leafMid'); },
    garden: (s) => { fillRect(s, 2, 17, 20, 6, 'leafDark'); fillRect(s, 2, 17, 20, 2, 'leafMid'); [[5, 9], [12, 7], [19, 9]].forEach(([x, y]) => tree(s, x!, y! + 1, 4)); [[4, 16], [8, 19], [12, 16], [15, 19], [19, 17], [5, 8], [12, 6], [19, 8]].forEach(([x, y], i) => fillRect(s, x!, y!, 2, 2, i % 2 ? 'petalPink' : 'petalGold')); },
    oasis: (s) => { disc(s, 12, 19, 10, 4, (r) => (r > 0.8 ? 'dirtLight' : r > 0.5 ? 'waterShallow' : 'water')); fillRect(s, 7, 8, 2, 11, 'trunkLight'); fillRect(s, 17, 11, 2, 8, 'trunk'); [[8, 7, 6], [18, 10, 5]].forEach(([x, y, r]) => { for (let d = -r!; d <= r!; d += 1) fillRect(s, x! + d, y! + Math.floor((d * d) / 9) - 1, 1, 2, d < 0 ? 'leafLight' : 'leafMid'); }); },
    mill: (s) => { wall(s, 9, 11, 7, BASE - 10, 'dirtLight', 'petalWhite', 'dirt'); spire(s, 12, 10, 5, 5, 'trunkLight', 'trunkDark'); for (let d = -8; d <= 8; d += 1) { fillRect(s, 12 + d, 9 + d, 2, 1, 'petalWhite'); fillRect(s, 12 + d, 9 - d, 2, 1, 'woodLight'); } fillRect(s, 11, 19, 3, 4, 'woodDark'); },
    machine: (s) => { wall(s, 3, 13, 18, BASE - 12, 'rockDark', 'rockMid', 'rockDeep'); [[5, 5], [16, 8]].forEach(([x, y]) => { wall(s, x!, y!, 4, 13 - y!, 'rockMid', 'rockLight', 'rockDark'); fillRect(s, x!, y!, 4, 1, 'gold'); }); disc(s, 12, 16, 5, 5, (r, dx, dy) => (r < 0.3 ? 'waterLight' : (Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 4) % 2 && r > 0.75) ? 'rockDark' : 'stoneLight')); fillRect(s, 6, 2, 3, 2, 'rockLight'); },
    lab: (s) => {
        wall(s, 3, 15, 18, BASE - 14, 'stone', 'stoneLight', 'rockDark');
        disc(s, 11, 14, 8, 9, (r, dx) => (r > 0.84 ? 'rockDark' : dx < -0.3 ? 'waterLight' : 'waterShallow'));
        fillRect(s, 3, 15, 18, 1, 'rockGlint'); fillRect(s, 11, 6, 1, 9, 'rockDark'); fillRect(s, 4, 11, 14, 1, 'rockDark');
        for (let y = 3; y < 10; y += 1) for (let x = 14; x < 21; x += 1) s.px[y * LANDMARK_SIZE + x] = null;
        fillRect(s, 19, 6, 1, 9, 'rockMid'); fillRect(s, 17, 5, 5, 1, 'rockLight'); fillRect(s, 9, 18, 4, 5, 'void'); fillRect(s, 16, 18, 3, 2, 'waterLight');
    },
    battlefield: (s) => {
        [[5, 7], [18, 9]].forEach(([x, y]) => { fillRect(s, x!, y!, 1, BASE - y! + 1, 'woodLight'); fillRect(s, x! + 1, y!, 5, 4, 'leafMid'); fillRect(s, x! + 1, y! + 3, 3, 2, 'leafDark'); });
        fillRect(s, 12, 8, 2, 13, 'rockGlint'); fillRect(s, 13, 8, 1, 13, 'rockMid'); fillRect(s, 9, 10, 8, 1, 'gold'); fillRect(s, 12, 5, 2, 3, 'woodDark');
        disc(s, 12, 21, 11, 2, (r) => (r > 0.6 ? 'dirtDark' : 'dirt'));
    },
    vault: (s) => { shadeClumps(s, [[12, 14, 11, 10, -0.06]], ROCK, ROCK_STYLE); disc(s, 12, 15, 7, 8, (r) => (r > 0.76 ? 'gold' : 'woodDark')); fillRect(s, 5, 15, 14, 8, 'woodDark'); fillRect(s, 5, 15, 2, 8, 'gold'); fillRect(s, 17, 15, 2, 8, 'gold'); fillRect(s, 11, 11, 2, 12, 'gold'); fillRect(s, 10, 16, 4, 3, 'goldLight'); },
};

const cache = new Map<WorldLandmark, Sprite>();

export const getWorldLandmarkSprite = (kind: WorldLandmark): Sprite => {
    const cached = cache.get(kind);
    if (cached) return cached;
    const s = blank(LANDMARK_SIZE, LANDMARK_SIZE);
    PAINTERS[kind](s);
    const sprite = outline(s);
    cache.set(kind, sprite);
    return sprite;
};

/** 땅에 흩어진 작은 것 — 바이옴마다 둘. 큰 표지보다 작고 어두워 배경에 남는다. */
export type WorldScatter = readonly [Sprite, Sprite];

const small = (w: number, h: number, paint: (s: Sprite) => void): Sprite => { const s = blank(w, h); paint(s); return outline(s); };
const smallTree = (ramp: Ramp): Sprite => small(9, 11, (s) => { fillRect(s, 4, 7, 1, 3, 'trunkDark'); shadeClumps(s, [[4.5, 4.5, 3.4, 3.6]], ramp, LEAF_STYLE); });
const smallPine = (): Sprite => small(9, 12, (s) => { fillRect(s, 4, 9, 1, 2, 'trunkDark'); spire(s, 4, 9, 3, 8, 'pineLight', 'pineDark'); fillRect(s, 4, 1, 1, 2, 'pineGlint'); });
const smallRock = (): Sprite => small(9, 7, (s) => shadeClumps(s, [[4.5, 3.6, 3.4, 2.4]], ROCK, ROCK_STYLE));
const smallShard = (): Sprite => small(7, 10, (s) => { for (let y = 1; y <= 8; y += 1) { const hw = Math.min(2, y >> 1); for (let x = 3 - hw; x <= 3 + hw; x += 1) setPx(s, x, y, x < 3 ? 'waterLight' : x === 3 ? 'petalWhite' : 'water'); } });
const smallPillar = (): Sprite => small(7, 9, (s) => { wall(s, 2, 2, 3, 6); fillRect(s, 1, 1, 5, 1, 'rockGlint'); });
const smallDead = (): Sprite => small(9, 11, (s) => { fillRect(s, 4, 2, 1, 8, 'trunkLight'); fillRect(s, 2, 4, 2, 1, 'trunkLight'); setPx(s, 1, 3, 'trunk'); fillRect(s, 5, 3, 2, 1, 'trunk'); setPx(s, 7, 2, 'trunk'); });
const smallPond = (): Sprite => small(12, 7, (s) => disc(s, 6, 3.5, 4.6, 2.4, (r) => (r > 0.7 ? 'waterShallow' : 'water')));

export const WORLD_SCATTER = {
    forest: [smallTree(LEAF), smallPine()],
    water: [smallPond(), smallTree(LEAF)],
    ember: [smallRock(), smallTree(LEAF)],
    frost: [smallPine(), smallRock()],
    sky: [smallTree(LEAF), smallRock()],
    arcane: [smallShard(), smallTree(PINE)],
    abyss: [smallDead(), smallRock()],
    ruin: [smallPillar(), smallTree(LEAF)],
    cave: [smallRock(), smallShard()],
    hall: [smallPillar(), smallRock()],
} as const satisfies Record<string, WorldScatter>;
