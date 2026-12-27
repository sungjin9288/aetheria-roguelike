/**
 * 동작 시트의 규격(2026-12-25) — 빌드(`scripts/build_character_sprites.mjs`)가 이 칸으로 자르고 화면이 이 칸 번호로 그린다. 표시만이다.
 * 주인공은 지도(한 칸 1px)와 전투(한 칸 2px)에서 같은 키(60칸)라 같은 사람으로 보인다. 칸마다 발 가운데가 `anchor`에 온다.
 * 걷기의 키는 무기를 뺀 머리 꼭대기까지이고 앞 · 옆 · 뒤 줄마다 맞춘다(`headRows`) — 원본의 옆모습이 5 ~ 16% 작아 방향을 틀면 몸이 줄어 보였다.
 */
export interface SpriteSheetSpec {
    /** 원본 시트의 줄 · 칸 */
    cols: number;
    rows: number;
    /** 결과 한 칸의 크기와 발 자리(칸 단위) */
    cell: readonly [number, number];
    anchor: readonly [number, number];
    /** 기준 자세의 키 — 넓은 몸은 `bodyCols`가 먼저 닿는다 */
    bodyRows: number;
    bodyCols?: number;
    /** 줄마다 머리 꼭대기까지를 `bodyRows`로 맞춘다 — 머리 위로 솟은 지팡이 · 창은 키가 아니다 */
    headRows?: boolean;
    /** 칸마다 따로 정한 키 — 물건은 사람과 견준 크기가 저마다 다르다(배낭은 무릎, 석상은 사람 키). 있으면 `bodyRows` 대신 쓴다 */
    frameRows?: readonly number[];
    /** 배율을 정하는 자세(칸 번호) */
    reference: readonly number[];
}

export const SPRITE_SHEETS = {
    walk: { cols: 4, rows: 3, cell: [64, 80], anchor: [32, 76], bodyRows: 60, headRows: true, reference: [1, 3, 5, 7, 9, 11] },
    battle: { cols: 3, rows: 2, cell: [136, 92], anchor: [60, 86], bodyRows: 60, reference: [0] },
    monster: { cols: 3, rows: 1, cell: [296, 216], anchor: [150, 206], bodyRows: 150, bodyCols: 160, reference: [0] },
    // 2026-12 지도 위의 사람과 물건(ONE_WORLD_PLAN §6) — 주인공의 걷기 시트와 같은 화소 · 같은 키(60)로 서 있는 한 자세씩이다
    town: { cols: 3, rows: 3, cell: [64, 84], anchor: [32, 80], bodyRows: 60, headRows: true, reference: [0, 1, 2, 3, 4, 5, 6, 7, 8] },
    actor: { cols: 4, rows: 3, cell: [96, 84], anchor: [48, 80], bodyRows: 60, reference: [5, 6, 10] },
    prop: {
        cols: 4, rows: 3, cell: [96, 84], anchor: [48, 80], bodyRows: 60,
        frameRows: [32, 62, 44, 58, 46, 40, 44, 36, 44, 46, 66, 54], reference: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    },
} as const satisfies Record<string, SpriteSheetSpec>;

export type SpriteSheetKind = keyof typeof SPRITE_SHEETS;

/**
 * 정지 그림 — 도감 · 상태 창 · 마을 · 임무 · 사망 화면처럼 움직이지 않는 자리는 시트의 한 자세를 따로 자른 한 장을 쓴다(시트보다 가볍고, 작은 칸에
 * 맞게 꽉 찬다). hero = 정면으로 선 주인공, stance = 오른쪽 상대를 겨눈 주인공, monster = 왼쪽을 보는 몬스터.
 */
export const SPRITE_STILLS = {
    hero: { from: 'walk', frame: 1, upright: true },
    stance: { from: 'battle', frame: 0 },
    monster: { from: 'monster', frame: 0 },
} as const satisfies Record<string, { from: SpriteSheetKind; frame: number; upright?: boolean }>;

export type SpriteStillKind = keyof typeof SPRITE_STILLS;

/** 정지 그림의 정사각 칸 — 몸은 `body` 안에 들어가고 발은 `ground` 줄에 닿는다. */
export const STILL_CANVAS = { size: 160, body: 152, ground: 158 } as const;

/** 걷기 시트의 줄 — 원본의 옆모습은 왼쪽을 본다(오른쪽은 뒤집는다). */
export const WALK_ROW = { down: 0, side: 1, up: 2 } as const;
export const WALK_FRAMES = 4;

/** 전투 자세(칸 번호) */
export const HERO_POSE = { ready: 0, dash: 1, windup: 2, strike: 3, hurt: 4, cast: 5 } as const;
export const MONSTER_POSE = { ready: 0, attack: 1, hurt: 2 } as const;
export type HeroPose = keyof typeof HERO_POSE;
export type MonsterPose = keyof typeof MONSTER_POSE;
