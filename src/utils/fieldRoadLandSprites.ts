import { ROCK, ROCK_STYLE, blank, fillRect, grain, outline, setPx, shadeClumps, type FieldRoadSprite } from './fieldRoadSprites';

/**
 * 땅의 규칙이 놓는 것들의 픽셀(LAND_RULES_SPEC §4) — 물레 · 문 · 굳은 용암 · 빙판 · 짝 돌기둥 · 금화 자루. 색은 그 땅의 팔레트 key만 쓴다. 청록(에테르)은
 * 되돌림의 색이라 쓰지 않는다. 순수 함수이고 난수를 쓰지 않는다.
 */

/** 나무 물레 — 둥근 테와 손잡이 여덟, 가운데 쇠심 */
const makeWheel = (): FieldRoadSprite => {
    const s = blank(40, 42);
    const [cx, cy] = [19.5, 18];
    for (let y = 0; y < 38; y += 1) for (let x = 0; x < 40; x += 1) {
        const [dx, dy] = [x - cx, y - cy];
        const r = Math.hypot(dx, dy);
        const spoke = Math.min(Math.abs(dx), Math.abs(dy), Math.abs(dx - dy) * 0.7, Math.abs(dx + dy) * 0.7);
        if (r < 4) setPx(s, x, y, r < 2 ? 'rockLight' : 'rockDark');
        else if (r > 11 && r < 14.5) setPx(s, x, y, dy < -3 ? 'woodLight' : r > 13.5 ? 'woodDark' : 'wood');
        else if (r < 18 && spoke < 1.2) setPx(s, x, y, dx + dy < 0 ? 'woodLight' : 'woodDark');
    }
    fillRect(s, 15, 34, 10, 7, 'rockMid');
    fillRect(s, 15, 34, 10, 1, 'rockLight');
    fillRect(s, 23, 35, 2, 6, 'rockDark');
    return outline(s);
};

/** 돌틀에 낀 나무 문 — 열리면 틀만 남고 안쪽이 어둡다 */
const makeDoor = (open: boolean): FieldRoadSprite => {
    const s = blank(44, 44);
    fillRect(s, 2, 4, 40, 40, 'rockMid');
    fillRect(s, 2, 4, 40, 2, 'rockLight');
    [12, 22, 32].forEach((y, i) => {
        fillRect(s, 2, y, 7, 1, 'rockDark');
        fillRect(s, 35, y + (i % 2), 7, 1, 'rockDark');
    });
    fillRect(s, 9, 11, 26, 33, open ? 'rockDeep' : 'wood');
    if (open) {
        // 문짝이 안으로 젖혀져 있다
        fillRect(s, 9, 11, 4, 33, 'woodDark');
        fillRect(s, 9, 11, 1, 33, 'woodLight');
        return outline(s);
    }
    [15, 22, 29].forEach((x) => fillRect(s, x, 11, 1, 33, 'woodDark'));
    [16, 34].forEach((y) => {
        fillRect(s, 9, y, 26, 3, 'rockDark');
        fillRect(s, 9, y, 26, 1, 'rockLight');
    });
    fillRect(s, 26, 24, 6, 7, 'gold');
    fillRect(s, 28, 26, 2, 3, 'rockDeep');
    return outline(s);
};

/** 굳은 용암 — 검은 판 사이로 붉은 금이 비친다 */
const makeCrust = (): FieldRoadSprite => {
    const s = blank(48, 44);
    shadeClumps(s, [[12, 13, 13, 12, 0], [35, 12, 13, 12, -0.04], [14, 32, 14, 12, -0.06], [36, 32, 12, 12, 0.02]], ROCK, ROCK_STYLE);
    for (let i = 0; i < 44; i += 1) {
        const x = 23 + Math.round(Math.sin(i * 0.55) * 3);
        const y = 22 + Math.round(Math.sin(i * 0.6 + 1) * 3);
        fillRect(s, x, i, 2, 1, i % 5 === 0 ? 'waterLight' : 'waterShallow');
        fillRect(s, i + 2, y, 1, 2, i % 6 === 0 ? 'waterLight' : 'water');
    }
    return s;
};

/** 빙판의 가장자리 — 얼음이 끝나는 쪽(위 1 · 오른쪽 2 · 아래 4 · 왼쪽 8을 더한 수) */
export const ICE_EDGE = { top: 1, right: 2, bottom: 4, left: 8 } as const;
const ICE_EDGE_COUNT = 16;
const ICE_RIM = 4;

/** 빙판 한 칸 — 얼음이 이어지는 쪽은 끝까지 채우고, 끝나는 쪽은 들쭉날쭉한 눈 턱이다 */
const makeIce = (edges: number): FieldRoadSprite => {
    const s = blank(48, 48);
    for (let y = 0; y < 48; y += 1) for (let x = 0; x < 48; x += 1) {
        const rim = Math.min(
            edges & ICE_EDGE.top ? y : 48, edges & ICE_EDGE.right ? 47 - x : 48, edges & ICE_EDGE.bottom ? 47 - y : 48, edges & ICE_EDGE.left ? x : 48,
        ) - Math.floor(grain(x >> 2, y >> 2, 19) * 4);
        // 눈 턱 바깥은 비워 땅의 눈과 이어진다
        if (rim < 0) continue;
        const streak = (x + y * 2) % 48;
        if (rim < ICE_RIM) setPx(s, x, y, rim < 2 ? 'grassLight' : 'water');
        else setPx(s, x, y, streak < 3 ? 'petalWhite' : streak < 8 ? 'waterLight' : grain(x >> 1, y >> 1, 17) > 0.95 ? 'water' : 'waterShallow');
    }
    [[10, 30], [30, 12], [32, 36]].forEach(([x, y]) => fillRect(s, x, y, 7, 1, 'water'));
    return s;
};

type IceLayer = `ice${number}`;
const ICE_OBJECTS = Object.fromEntries(Array.from({ length: ICE_EDGE_COUNT }, (_, edges) => [`ice${edges}`, { sprite: makeIce(edges), bottom: 48 }])) as Readonly<Record<IceLayer, { sprite: FieldRoadSprite; bottom: number }>>;

/** 그 칸의 얼음 — 이웃이 얼음이 아닌 쪽에 턱을 둔다. 칸 번호는 아래에서 위로 커진다 */
export const getIceLayer = (tile: number, width: number, icy: ReadonlySet<number>): IceLayer => {
    const edges = (icy.has(tile + width) ? 0 : ICE_EDGE.top) + (icy.has(tile + 1) ? 0 : ICE_EDGE.right)
        + (icy.has(tile - width) ? 0 : ICE_EDGE.bottom) + (icy.has(tile - 1) ? 0 : ICE_EDGE.left);
    return `ice${edges}`;
};

/** 짝 돌기둥 — 둥근 머리에 같은 소용돌이가 새겨 있다 */
const makeTwinStone = (): FieldRoadSprite => {
    const s = blank(30, 44);
    shadeClumps(s, [[15, 13, 12, 12, 0.08], [15, 26, 11, 16, 0], [15, 38, 14, 5, -0.06]], ROCK, ROCK_STYLE);
    for (let i = 0; i < 40; i += 1) {
        const r = 1 + i * 0.16;
        setPx(s, Math.round(14.5 + Math.cos(i * 0.42) * r), Math.round(16 + Math.sin(i * 0.42) * r), i % 3 === 0 ? 'goldLight' : 'gold');
    }
    return outline(s);
};

/** 금화가 비어져 나온 자루 — 굳은 용암 너머의 골드 */
const makeGoldSack = (): FieldRoadSprite => {
    const s = blank(30, 24);
    shadeClumps(s, [[14, 14, 11, 9, 0.02]], ['woodDark', 'trunkDark', 'trunk', 'trunkLight', 'woodLight'], ROCK_STYLE);
    fillRect(s, 10, 3, 8, 4, 'trunkLight');
    [[8, 4], [12, 1], [17, 3], [22, 18], [25, 20], [19, 20], [3, 20]].forEach(([x, y]) => {
        fillRect(s, x, y, 4, 3, 'gold');
        fillRect(s, x, y, 2, 1, 'goldLight');
    });
    return outline(s);
};

type LandObject = { readonly sprite: FieldRoadSprite; readonly bottom: number };

const THINGS = {
    wheel: { sprite: makeWheel(), bottom: 45 },
    door: { sprite: makeDoor(false), bottom: 47 },
    doorOpen: { sprite: makeDoor(true), bottom: 47 },
    crust: { sprite: makeCrust(), bottom: 46 },
    twinStone: { sprite: makeTwinStone(), bottom: 42 },
    goldSack: { sprite: makeGoldSack(), bottom: 37 },
} as const satisfies Readonly<Record<string, LandObject>>;

export type LandMarkLayer = keyof typeof THINGS | IceLayer;

export const LAND_OBJECTS: Readonly<Record<LandMarkLayer, LandObject>> = { ...THINGS, ...ICE_OBJECTS };
