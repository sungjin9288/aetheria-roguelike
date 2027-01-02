import { FIELD_ROAD_PALETTE, FIELD_ROAD_PALETTES, type FieldRoadColor, type FieldRoadPalette } from './fieldRoadPalette';

/**
 * 걷는 마을의 건물 색(2026-12, ONE_WORLD_PLAN.md §4.2) — 바닥 · 나무 · 돌은 길 지도의 팔레트를 그대로 쓰고, 지붕 · 벽 · 불빛만 더한다.
 * 지붕은 시설마다 색이 다르다(여관 파랑 · 대장간 빨강 · 훈련장 보라 · 잡화점 초록 · 수레 노랑). 단계는 어두운 쪽 → 밝은 쪽이다. 캔버스에 찍는 색이라 CSS 토큰이 아니다.
 */
const TOWN_COLORS = {
    blue0: [18, 32, 70], blue1: [34, 58, 112], blue2: [52, 86, 150], blue3: [86, 124, 186], blue4: [140, 172, 216],
    red0: [70, 20, 26], red1: [116, 36, 34], red2: [160, 58, 44], red3: [200, 92, 60], red4: [236, 146, 92],
    green0: [14, 48, 42], green1: [26, 80, 60], green2: [44, 116, 78], green3: [84, 156, 96], green4: [150, 204, 128],
    violet0: [38, 22, 70], violet1: [66, 42, 112], violet2: [98, 70, 156], violet3: [140, 112, 198], violet4: [190, 166, 232],
    straw0: [88, 56, 24], straw1: [134, 90, 38], straw2: [178, 128, 58], straw3: [214, 170, 88], straw4: [244, 214, 136],
    // 회벽 · 간판 · 종이
    plasterDark: [150, 126, 92], plaster: [188, 164, 126], plasterLight: [212, 192, 154], cream: [238, 224, 190], paper: [226, 214, 184],
    // 목재 기둥 · 문
    beamDark: [58, 34, 24], beam: [90, 54, 32], beamLight: [128, 82, 48],
    // 불 켜진 창 · 화덕
    glowDeep: [196, 110, 40], glow: [250, 190, 90], glowLight: [255, 226, 140],
    // 천막의 흰 줄
    cloth: [232, 224, 208], clothShade: [186, 174, 160],
} as const satisfies Record<string, FieldRoadColor>;

export const TOWN_PALETTE = { ...FIELD_ROAD_PALETTE, ...TOWN_COLORS } as const;

export type TownColorKey = keyof typeof TOWN_PALETTE;

/** 필드에는 없는 땅 — 사막 마을의 모래 · 사암 기둥 · 푸른 샘(화염 지대의 조각을 쓰되 색은 모래다). */
export type TownGround = 'sand';
export const TOWN_GROUND_PALETTES: Readonly<Record<TownGround, FieldRoadPalette>> = {
    sand: {
        ...FIELD_ROAD_PALETTES.ember,
        grassA: [214, 180, 122], grassB: [204, 168, 112], grassDark: [178, 142, 94], grassLight: [234, 206, 150], grassShadow: [142, 110, 78],
        tallBase: [92, 116, 62], tallMid: [132, 152, 78], tallTip: [190, 200, 112],
        dirt: [162, 120, 82], dirtLight: [190, 148, 102], dirtDark: [126, 90, 64], dirtEdge: [116, 88, 62],
        leafDeep: [26, 70, 44], leafDark: [44, 104, 54], leafMid: [74, 140, 64], leafLight: [122, 180, 82], leafGlint: [180, 216, 118],
        rockDeep: [92, 64, 48], rockDark: [138, 98, 68], rockMid: [178, 132, 92], rockLight: [212, 172, 122], rockGlint: [240, 210, 162],
        waterDeep: FIELD_ROAD_PALETTE.waterDeep, water: FIELD_ROAD_PALETTE.water, waterShallow: FIELD_ROAD_PALETTE.waterShallow, waterLight: FIELD_ROAD_PALETTE.waterLight,
        shore: [96, 136, 80],
    },
};
