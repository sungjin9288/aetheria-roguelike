import {
    FIELD_ROAD_TIME_WEIGHTS, FIELD_ROAD_WEATHER_WEIGHTS, JOURNEY_LIGHT_BY_CHAPTER, REGION_WEATHER_WEIGHTS, type FieldRoadTime, type FieldRoadWeather, type Weighted,
} from '../data/fieldRoadAtmosphere';
import { isBlindMap, type ChallengeHolder } from '../utils/challengeRules';
import { getChapterOf } from '../utils/chapters';
import { createDomainRandom } from '../utils/seededRandom';
import type { FieldBiome } from './fieldBiome';

/**
 * 2026-12 길 지도의 날씨 · 시간대 빛. 지도 한 장마다 하나 — 고르기는 지도 씨앗 · 지역의 도메인 난수다(같은 지도 = 같은 하늘,
 * 다시 불러와도 바뀌지 않는다). 시간대는 그 지역의 장을 따른다(하루의 빛, `JOURNEY_LIGHT_BY_CHAPTER`). 게임 난수 · 벽시계를 쓰지 않고 판정 · 세이브에 넣지 않는다 — 화면이 그리는 장면일 뿐이다.
 */

export interface FieldRoadAtmosphere {
    time: FieldRoadTime;
    weather: FieldRoadWeather;
}

/** 하늘을 고르는 자리 — 지도 씨앗과 지역 */
export interface FieldRoadSkySpot {
    seed: number;
    loc: string;
}

const pickWeighted = <T extends string>(table: Weighted<T>, roll: number): T => {
    const entries = (Object.entries(table) as Array<[T, number]>).filter(([, weight]) => weight > 0);
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    let mark = roll * total;
    for (const [key, weight] of entries) {
        mark -= weight;
        if (mark < 0) return key;
    }
    return entries[entries.length - 1][0];
};

/**
 * 이 장의 시간대 무게(하루의 빛) — 그 바이옴에 있는 시간대만 남긴다(해가 들지 않는 심연은 새벽 · 낮이 빠진다).
 * 장이 없거나 남는 시간대가 없으면 바이옴 표 그대로다.
 */
const getTimeWeights = (biome: FieldBiome, chapter: number | null): Weighted<FieldRoadTime> => {
    const biomeWeights = FIELD_ROAD_TIME_WEIGHTS[biome];
    const journey = chapter === null ? undefined : JOURNEY_LIGHT_BY_CHAPTER[chapter];
    if (!journey) return biomeWeights;
    const kept = (Object.entries(journey) as Array<[FieldRoadTime, number]>).filter(([time]) => (biomeWeights[time] ?? 0) > 0);
    return kept.length > 0 ? Object.fromEntries(kept) : biomeWeights;
};

/**
 * 추첨은 언제나 두 번(시간대 → 날씨)이다 — 장이 시간대 표를 바꿔도 같은 씨앗의 날씨는 그대로다.
 * `place`는 날씨 표를 따로 가진 지역의 이름이다(`REGION_WEATHER_WEIGHTS`) — 위치를 가린 회차는 null을 넘긴다.
 */
export const getFieldRoadAtmosphere = (
    layout: FieldRoadSkySpot, biome: FieldBiome, chapter: number | null, place: string | null = layout.loc,
): FieldRoadAtmosphere => {
    const rng = createDomainRandom(layout.seed, layout.loc, 'road', 'atmosphere');
    const time = pickWeighted(getTimeWeights(biome, chapter), rng());
    const weather = pickWeighted((place ? REGION_WEATHER_WEIGHTS[place] : undefined) ?? FIELD_ROAD_WEATHER_WEIGHTS[biome], rng());
    return { time, weather };
};

/**
 * 이 플레이어가 보는 하늘 — 길 지도와 전투 무대가 함께 부른다. 어느 장의 빛인지는 여기 한 곳이 정한다(두 화면의 하늘이 갈라지지 않게).
 * 길 잃은 여행이면 장도 지역 이름도 넘기지 않는다 — 하늘이 어디쯤인지 말하면 가린 위치가 샌다.
 */
export const getVisibleFieldRoadAtmosphere = (player: ChallengeHolder, layout: FieldRoadSkySpot, biome: FieldBiome): FieldRoadAtmosphere => (
    isBlindMap(player) ? getFieldRoadAtmosphere(layout, biome, null, null) : getFieldRoadAtmosphere(layout, biome, getChapterOf(layout.loc))
);
