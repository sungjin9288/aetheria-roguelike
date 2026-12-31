import type { FieldBiome } from '../systems/fieldBiome';

/**
 * 2026-12 숲길 지도(픽셀 타일)의 색 — 캔버스에 직접 찍는 그림이라 CSS 토큰이 아니라 여기 한 곳이 소유한다.
 * 캐릭터 · 몬스터 그림(public/assets/avatars · monsters)의 색 세계에 맞춘다: 채도 높은 초록 · 따뜻한 갈색 흙 · 맑은 파랑 물 · 따뜻한 검은 외곽선 — 캐릭터가 지도 위에서 떠 보이지 않게. 화가(`utils/fieldRoadPaint.ts`)와 조각 그림(`utils/fieldRoadSprites.ts`)만 읽는다.
 */
export type FieldRoadColor = readonly [number, number, number];

export const FIELD_ROAD_PALETTE = {
    outline: [24, 18, 22],
    grassA: [62, 116, 54],
    grassB: [54, 104, 52],
    grassDark: [40, 82, 48],
    grassLight: [92, 150, 62],
    grassShadow: [28, 58, 44],
    tallBase: [30, 74, 46],
    tallMid: [52, 118, 56],
    tallTip: [124, 184, 76],
    dirt: [150, 112, 72],
    dirtLight: [182, 142, 92],
    dirtDark: [112, 80, 54],
    dirtEdge: [72, 60, 44],
    leafDeep: [16, 44, 36],
    leafDark: [28, 76, 44],
    leafMid: [48, 116, 52],
    leafLight: [96, 164, 64],
    leafGlint: [160, 208, 92],
    pineDeep: [12, 38, 36],
    pineDark: [22, 66, 48],
    pineMid: [38, 100, 60],
    pineLight: [76, 146, 78],
    pineGlint: [132, 190, 104],
    trunk: [120, 72, 36],
    trunkLight: [160, 104, 52],
    trunkDark: [64, 36, 24],
    rockDeep: [44, 48, 62],
    rockDark: [76, 84, 100],
    rockMid: [112, 124, 140],
    rockLight: [160, 172, 184],
    rockGlint: [204, 214, 220],
    waterDeep: [16, 56, 132],
    water: [24, 100, 188],
    waterShallow: [48, 148, 216],
    waterLight: [140, 208, 240],
    shore: [120, 112, 84],
    petalPink: [240, 120, 160],
    petalGold: [250, 214, 110],
    petalWhite: [236, 240, 244],
    wood: [150, 92, 44],
    woodLight: [196, 136, 72],
    woodDark: [84, 48, 28],
    gold: [244, 196, 72],
    goldLight: [255, 236, 150],
    stone: [100, 108, 124],
    stoneLight: [160, 170, 184],
    firefly: [255, 240, 170],
    fireflyGlow: [150, 150, 70],
    // 제국 돌기둥의 에테르 — 화면의 에테르 색(`--aether-ether-rgb`)이다. 어느 바이옴에서나 같은 빛이라 바꿔 끼우지 않는다.
    aetherDeep: [34, 116, 128],
    aether: [125, 212, 216],
    aetherLight: [214, 250, 248],
    void: [8, 12, 20],
} as const satisfies Record<string, FieldRoadColor>;

export type FieldRoadColorKey = keyof typeof FIELD_ROAD_PALETTE;
export type FieldRoadPalette = Readonly<Record<FieldRoadColorKey, FieldRoadColor>>;

/**
 * 바이옴마다 숲 팔레트의 같은 key를 다른 색으로 읽는다(팔레트 바꿔 끼우기) — 그림(배치 · 조각 · 붓질)은 숲과 같고 색 세계만 지역을 따른다.
 * 바위 · 나무 상자 · 금빛 · 돌문 · 에테르 · 외곽선은 어느 지역에서나 같은 물건이라 숲의 색 그대로다. 바닥(grass · tall · dirt) · 수관(leaf · pine) · 줄기 · 물 · 꽃 · 반딧불만 바꾼다.
 * key 이름은 숲 기준이다: 설원의 `grass*`는 눈밭, 화염 지대의 `water*`는 용암, 폐허의 `leaf*`는 마른 잎이다.
 */
type BiomeOverride = Partial<Record<FieldRoadColorKey, FieldRoadColor>>;

const BIOME_OVERRIDES: Readonly<Record<Exclude<FieldBiome, 'forest'>, BiomeOverride>> = {
    // 수역 — 청록 습지 · 젖은 모래 · 짙은 물
    water: {
        grassA: [48, 124, 104], grassB: [40, 110, 98], grassDark: [28, 84, 84], grassLight: [84, 164, 124], grassShadow: [18, 56, 66],
        tallBase: [22, 78, 76], tallMid: [44, 130, 104], tallTip: [132, 200, 132],
        dirt: [168, 150, 104], dirtLight: [204, 188, 132], dirtDark: [124, 110, 82], dirtEdge: [70, 80, 72],
        leafDeep: [10, 44, 52], leafDark: [20, 80, 72], leafMid: [36, 124, 96], leafLight: [84, 176, 120], leafGlint: [156, 220, 156],
        pineDeep: [8, 36, 50], pineDark: [16, 66, 72], pineMid: [30, 102, 92], pineLight: [70, 152, 116], pineGlint: [136, 200, 150],
        waterDeep: [10, 44, 120], water: [16, 92, 176], waterShallow: [40, 150, 208], waterLight: [150, 220, 240], shore: [150, 142, 104],
        petalPink: [240, 150, 190], petalGold: [250, 226, 140], firefly: [200, 250, 240], fireflyGlow: [70, 150, 150],
    },
    // 화염 — 그을린 땅 · 재 길 · 붉은 잎 · 용암
    ember: {
        grassA: [108, 58, 44], grassB: [96, 50, 42], grassDark: [70, 36, 36], grassLight: [150, 84, 48], grassShadow: [44, 22, 28],
        tallBase: [84, 36, 28], tallMid: [164, 78, 34], tallTip: [240, 160, 60],
        dirt: [112, 100, 96], dirtLight: [150, 136, 126], dirtDark: [78, 68, 70], dirtEdge: [48, 38, 42],
        leafDeep: [60, 16, 22], leafDark: [120, 32, 28], leafMid: [184, 62, 32], leafLight: [232, 116, 44], leafGlint: [250, 190, 84],
        pineDeep: [30, 18, 24], pineDark: [58, 30, 32], pineMid: [92, 44, 38], pineLight: [140, 70, 46], pineGlint: [200, 116, 64],
        trunk: [70, 46, 40], trunkLight: [110, 76, 60], trunkDark: [34, 22, 24],
        waterDeep: [150, 30, 20], water: [224, 80, 24], waterShallow: [248, 150, 40], waterLight: [255, 226, 130], shore: [56, 44, 48],
        petalPink: [250, 120, 70], petalGold: [255, 210, 90], petalWhite: [255, 236, 190], firefly: [255, 220, 130], fireflyGlow: [190, 90, 40],
    },
    // 한랭 — 눈밭 · 다진 얼음 길 · 눈 얹힌 침엽수 · 언 연못
    frost: {
        grassA: [200, 220, 236], grassB: [184, 208, 228], grassDark: [150, 180, 210], grassLight: [236, 244, 250], grassShadow: [112, 144, 184],
        tallBase: [96, 140, 168], tallMid: [150, 196, 212], tallTip: [228, 246, 250],
        dirt: [128, 144, 168], dirtLight: [164, 180, 200], dirtDark: [96, 110, 138], dirtEdge: [76, 92, 124],
        leafDeep: [24, 52, 76], leafDark: [48, 92, 116], leafMid: [96, 150, 168], leafLight: [176, 216, 228], leafGlint: [240, 250, 252],
        pineDeep: [14, 40, 60], pineDark: [26, 72, 88], pineMid: [48, 112, 116], pineLight: [140, 196, 204], pineGlint: [236, 248, 250],
        trunk: [104, 80, 72], trunkLight: [148, 122, 108], trunkDark: [58, 42, 46],
        waterDeep: [70, 130, 190], water: [120, 180, 224], waterShallow: [176, 220, 240], waterLight: [236, 248, 252], shore: [150, 170, 196],
        petalPink: [170, 210, 250], petalGold: [220, 240, 250], petalWhite: [250, 252, 255], firefly: [230, 248, 255], fireflyGlow: [130, 180, 220],
    },
    // 창공 — 밝은 풀밭 · 흰 돌길 · 연두 수관 · 하늘빛 물
    sky: {
        grassA: [104, 176, 110], grassB: [92, 164, 108], grassDark: [68, 136, 104], grassLight: [150, 212, 124], grassShadow: [48, 100, 96],
        tallBase: [56, 124, 100], tallMid: [100, 180, 116], tallTip: [190, 236, 140],
        dirt: [196, 190, 172], dirtLight: [228, 224, 206], dirtDark: [150, 146, 136], dirtEdge: [104, 112, 108],
        leafDeep: [24, 72, 70], leafDark: [48, 120, 84], leafMid: [92, 168, 92], leafLight: [160, 214, 104], leafGlint: [220, 244, 150],
        pineDeep: [20, 64, 72], pineDark: [36, 104, 92], pineMid: [68, 148, 108], pineLight: [124, 192, 128], pineGlint: [190, 232, 168],
        trunk: [150, 110, 76], trunkLight: [190, 150, 104], trunkDark: [88, 60, 46],
        waterDeep: [40, 110, 200], water: [70, 156, 232], waterShallow: [124, 200, 244], waterLight: [210, 240, 252], shore: [190, 186, 160],
        petalPink: [250, 160, 200], firefly: [255, 250, 210], fireflyGlow: [170, 200, 150],
    },
    // 비전 — 남보라 이끼 · 연보라 돌길 · 보라 수관 · 빛나는 청록 물
    arcane: {
        grassA: [72, 62, 136], grassB: [62, 54, 122], grassDark: [46, 40, 98], grassLight: [108, 92, 176], grassShadow: [30, 26, 70],
        tallBase: [58, 34, 104], tallMid: [118, 64, 168], tallTip: [208, 140, 236],
        dirt: [136, 124, 160], dirtLight: [176, 164, 196], dirtDark: [98, 88, 124], dirtEdge: [62, 54, 90],
        leafDeep: [30, 16, 62], leafDark: [66, 34, 112], leafMid: [116, 62, 168], leafLight: [176, 108, 220], leafGlint: [230, 180, 250],
        pineDeep: [12, 30, 62], pineDark: [22, 62, 102], pineMid: [36, 106, 140], pineLight: [76, 164, 184], pineGlint: [150, 226, 232],
        trunk: [84, 60, 104], trunkLight: [124, 96, 146], trunkDark: [44, 30, 62],
        waterDeep: [10, 70, 130], water: [20, 140, 190], waterShallow: [60, 208, 224], waterLight: [190, 250, 250], shore: [110, 100, 140],
        petalPink: [240, 130, 230], petalGold: [140, 230, 240], petalWhite: [236, 226, 250], firefly: [190, 250, 255], fireflyGlow: [80, 120, 190],
    },
    // 심연 — 잿빛 보라 땅 · 뼈빛 길 · 검붉은 수관 · 핏빛 물
    abyss: {
        grassA: [70, 54, 84], grassB: [60, 46, 74], grassDark: [44, 34, 58], grassLight: [100, 76, 108], grassShadow: [26, 20, 38],
        tallBase: [70, 22, 40], tallMid: [130, 36, 56], tallTip: [214, 84, 96],
        dirt: [128, 116, 122], dirtLight: [168, 156, 156], dirtDark: [90, 80, 90], dirtEdge: [54, 44, 58],
        leafDeep: [36, 10, 24], leafDark: [78, 20, 36], leafMid: [130, 36, 50], leafLight: [190, 66, 70], leafGlint: [236, 130, 116],
        pineDeep: [16, 10, 26], pineDark: [34, 22, 48], pineMid: [58, 38, 76], pineLight: [96, 66, 112], pineGlint: [150, 110, 160],
        trunk: [62, 44, 54], trunkLight: [100, 76, 84], trunkDark: [30, 20, 28],
        waterDeep: [52, 10, 40], water: [104, 20, 60], waterShallow: [160, 40, 80], waterLight: [236, 120, 140], shore: [70, 60, 72],
        petalPink: [230, 80, 110], petalGold: [200, 170, 210], petalWhite: [220, 210, 226], firefly: [255, 170, 180], fireflyGlow: [150, 50, 80],
    },
    // 폐허 — 마른 풀 · 모래 길 · 바랜 잎 · 탁한 물
    ruin: {
        grassA: [132, 126, 70], grassB: [120, 114, 66], grassDark: [94, 92, 58], grassLight: [172, 160, 84], grassShadow: [62, 62, 46],
        tallBase: [98, 86, 44], tallMid: [162, 140, 62], tallTip: [226, 204, 108],
        dirt: [178, 150, 104], dirtLight: [212, 186, 134], dirtDark: [132, 108, 78], dirtEdge: [88, 76, 58],
        leafDeep: [38, 46, 30], leafDark: [72, 84, 44], leafMid: [116, 122, 56], leafLight: [164, 160, 74], leafGlint: [212, 204, 116],
        pineDeep: [24, 40, 34], pineDark: [44, 68, 48], pineMid: [72, 98, 60], pineLight: [112, 134, 78], pineGlint: [164, 178, 110],
        trunk: [128, 92, 58], trunkLight: [170, 130, 84], trunkDark: [70, 48, 34],
        waterDeep: [30, 70, 96], water: [48, 110, 130], waterShallow: [88, 156, 160], waterLight: [170, 214, 204], shore: [150, 134, 96],
        petalPink: [226, 140, 120], firefly: [255, 232, 160], fireflyGlow: [150, 130, 70],
    },
    // 굴 — 젖은 돌바닥 · 다져진 흙길 · 푸른빛 버섯 · 고인 물(`leaf*`는 버섯 갓, `tall*`은 버섯밭, `pine*`은 종유석)
    cave: {
        grassA: [72, 70, 82], grassB: [62, 60, 73], grassDark: [46, 45, 57], grassLight: [98, 95, 107], grassShadow: [30, 29, 40],
        tallBase: [34, 58, 72], tallMid: [66, 124, 136], tallTip: [148, 214, 204],
        dirt: [142, 104, 70], dirtLight: [180, 138, 94], dirtDark: [104, 74, 52], dirtEdge: [60, 46, 42],
        leafDeep: [24, 38, 58], leafDark: [42, 76, 100], leafMid: [66, 126, 144], leafLight: [118, 188, 190], leafGlint: [190, 236, 222],
        pineDeep: [34, 30, 40], pineDark: [60, 54, 64], pineMid: [94, 84, 92], pineLight: [136, 122, 122], pineGlint: [184, 168, 158],
        trunk: [126, 114, 116], trunkLight: [168, 156, 152], trunkDark: [74, 66, 74],
        waterDeep: [14, 40, 66], water: [24, 70, 98], waterShallow: [52, 116, 140], waterLight: [142, 208, 212], shore: [88, 82, 88],
        petalPink: [186, 150, 220], petalGold: [226, 190, 110], petalWhite: [214, 232, 230], firefly: [190, 246, 232], fireflyGlow: [56, 112, 120],
    },
    // 실내 — 깔린 돌바닥(`grass*`) · 닳은 양탄자 길(`dirt*`) · 벽에 낀 이끼(`leaf*`) · 바닥의 먼지와 잔해(`tall*`) · 검은 물
    hall: {
        grassA: [98, 100, 112], grassB: [86, 88, 101], grassDark: [58, 59, 72], grassLight: [126, 128, 138], grassShadow: [38, 38, 50],
        tallBase: [64, 60, 62], tallMid: [120, 110, 100], tallTip: [186, 172, 148],
        dirt: [134, 70, 62], dirtLight: [168, 98, 78], dirtDark: [98, 48, 50], dirtEdge: [58, 34, 42],
        leafDeep: [34, 40, 44], leafDark: [54, 66, 62], leafMid: [82, 98, 80], leafLight: [116, 132, 100], leafGlint: [162, 174, 134],
        pineDeep: [30, 30, 42], pineDark: [52, 52, 66], pineMid: [82, 82, 96], pineLight: [122, 122, 132], pineGlint: [168, 168, 172],
        trunk: [104, 76, 56], trunkLight: [142, 108, 78], trunkDark: [58, 40, 36],
        waterDeep: [16, 38, 46], water: [30, 66, 72], waterShallow: [58, 104, 102], waterLight: [130, 174, 158], shore: [92, 92, 98],
        petalPink: [206, 132, 104], petalGold: [244, 200, 112], petalWhite: [230, 222, 204], firefly: [255, 222, 150], fireflyGlow: [140, 100, 56],
    },
};

/** `@__PURE__` 표시가 있어야 첫 화면 청크에서 빠진다 — 최상위에서 바로 펼치면 번들러가 부작용으로 보고 진입 청크에 남긴다. */
const mergeBiomePalette = (biome: Exclude<FieldBiome, 'forest'>): FieldRoadPalette => ({ ...FIELD_ROAD_PALETTE, ...BIOME_OVERRIDES[biome] });

export const FIELD_ROAD_PALETTES: Readonly<Record<FieldBiome, FieldRoadPalette>> = {
    forest: FIELD_ROAD_PALETTE,
    water: /* @__PURE__ */ mergeBiomePalette('water'),
    ember: /* @__PURE__ */ mergeBiomePalette('ember'),
    frost: /* @__PURE__ */ mergeBiomePalette('frost'),
    sky: /* @__PURE__ */ mergeBiomePalette('sky'),
    arcane: /* @__PURE__ */ mergeBiomePalette('arcane'),
    abyss: /* @__PURE__ */ mergeBiomePalette('abyss'),
    ruin: /* @__PURE__ */ mergeBiomePalette('ruin'),
    cave: /* @__PURE__ */ mergeBiomePalette('cave'),
    hall: /* @__PURE__ */ mergeBiomePalette('hall'),
};

/** 가라앉히는 색 — 바닥 · 풀 · 길 · 나무 · 물 · 꽃. 상자 · 바위 · 돌기둥 · 에테르 · 외곽선은 그대로 두어 앞으로 나온다. */
const GROUND_KEY = /^(grass|tall|dirt|leaf|pine|trunk|petal|water|shore)/;
const GROUND_TONE = { light: 0.78, grey: 0.18 } as const;

const toneDown = ([r, g, b]: FieldRoadColor): FieldRoadColor => {
    const grey = r * 0.3 + g * 0.59 + b * 0.11;
    const mute = (value: number) => Math.round((value * (1 - GROUND_TONE.grey) + grey * GROUND_TONE.grey) * GROUND_TONE.light);
    return [mute(r), mute(g), mute(b)];
};

const tonedPalettes = new Map<FieldBiome, FieldRoadPalette>();

/** 땅과 나무를 한 단계 가라앉힌 팔레트(2026-12-28 숲 조각, 설계서 L1) — 주인공 · 상자 · 제단 · 위험이 앞으로 나온다. 바이옴마다 한 번만 만든다. */
const getTonedPalette = (biome: FieldBiome): FieldRoadPalette => {
    const cached = tonedPalettes.get(biome);
    if (cached) return cached;
    const base = FIELD_ROAD_PALETTES[biome] ?? FIELD_ROAD_PALETTE;
    const toned = Object.fromEntries((Object.keys(base) as FieldRoadColorKey[]).map((key) => (
        [key, GROUND_KEY.test(key) ? toneDown(base[key]) : base[key]]
    ))) as Record<FieldRoadColorKey, FieldRoadColor>;
    tonedPalettes.set(biome, toned);
    return toned;
};

export const getFieldRoadPalette = (biome: FieldBiome, toned = false): FieldRoadPalette => (
    toned ? getTonedPalette(biome) : FIELD_ROAD_PALETTES[biome] ?? FIELD_ROAD_PALETTE
);
