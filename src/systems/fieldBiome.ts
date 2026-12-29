import { BALANCE } from '../data/constants';
import { getRegionTheme } from '../utils/regionTheme';
import type { GameMap } from '../types/map';

/**
 * 2026-11 오버월드 3단계 — 지역 지도의 바이옴(타일 무늬 · 색). 소유자 결정 2026-11-16 "바이옴 8종을 숲처럼 코드로 그린다".
 * 바이옴은 지역 색 테마(`utils/regionTheme` — 이름 키워드 + 종류)에서 도출한다 — 데이터 필드를 더하지 않는다.
 * 테마 9종 중 사막(피라미드 · 고대 보물고 — 둘 다 옛 구조물)은 폐허 바이옴으로 묶는다. 길 잃은 여행이면 화면이 테마를
 * 숨기므로(`getVisibleRegionTheme`) 바이옴도 가장 중립적인 폐허로 그린다. 판정 · 난수와 무관한 표시 도출이다.
 */

export type FieldBiome = 'forest' | 'water' | 'ember' | 'frost' | 'sky' | 'arcane' | 'abyss' | 'ruin' | 'cave' | 'hall';

export const FIELD_BIOMES: readonly FieldBiome[] = ['forest', 'water', 'ember', 'frost', 'sky', 'arcane', 'abyss', 'ruin', 'cave', 'hall'];

/** 노드 지도의 바이옴 배경 그림(public/assets/node-map, 원본 · 생성은 scripts/node_map_biomes.py). 길 · 노드는 화면이 겹쳐 그린다. */
export const FIELD_BIOME_ART: Readonly<Record<FieldBiome, string>> = {
    forest: '/assets/node-map/forest.webp',
    water: '/assets/node-map/water.webp',
    ember: '/assets/node-map/ember.webp',
    frost: '/assets/node-map/frost.webp',
    sky: '/assets/node-map/sky.webp',
    arcane: '/assets/node-map/arcane.webp',
    abyss: '/assets/node-map/abyss.webp',
    ruin: '/assets/node-map/ruin.webp',
    // 굴 · 실내의 배경 그림은 따로 없다 — 길 지도를 끈 플레이어만 보고, 이 지역이 지금까지 쓰던 폐허다
    cave: '/assets/node-map/ruin.webp',
    hall: '/assets/node-map/ruin.webp',
};

const THEME_TO_BIOME: Readonly<Record<string, FieldBiome>> = {
    forest: 'forest',
    water: 'water',
    ember: 'ember',
    frost: 'frost',
    storm: 'sky',
    arcane: 'arcane',
    abyss: 'abyss',
    ruin: 'ruin',
    desert: 'ruin',
    haven: 'ruin',
};

export const getFieldBiome = (loc: string | null | undefined, mapData: GameMap | null | undefined, hidden = false): FieldBiome => {
    if (hidden) return 'ruin';
    // 하늘이 없는 굴(LIVING_LOOP_SPEC §2)은 지역 색 테마로 가를 수 없어 이름으로 적는다. 길 지도는 여기서 어둡다(`systems/caveTorch.ts`)
    if (loc && BALANCE.FIELD_CAVE.REGIONS.includes(loc)) return 'cave';
    // 지붕 있는 곳(LAND_RULES_SPEC §5)도 이름으로 적는다 — 돌바닥 · 벽이고 하늘이 없다
    if (loc && BALANCE.FIELD_HALL.REGIONS.includes(loc)) return 'hall';
    return THEME_TO_BIOME[getRegionTheme(loc, mapData).key] ?? 'ruin';
};
