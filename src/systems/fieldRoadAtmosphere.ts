import {
    FIELD_ROAD_TIME_WEIGHTS, FIELD_ROAD_WEATHER_WEIGHTS, type FieldRoadTime, type FieldRoadWeather,
} from '../data/fieldRoadAtmosphere';
import { createDomainRandom } from '../utils/seededRandom';
import type { FieldBiome } from './fieldBiome';

/**
 * 2026-12 길 지도의 날씨 · 시간대 빛. 지도 한 장마다 하나 — 고르기는 지도 씨앗 · 지역의 도메인 난수다(같은 지도 = 같은 하늘,
 * 다시 불러와도 바뀌지 않는다). 게임 난수 · 벽시계를 쓰지 않고 판정 · 세이브에 넣지 않는다 — 화면이 그리는 장면일 뿐이다.
 */

export interface FieldRoadAtmosphere {
    time: FieldRoadTime;
    weather: FieldRoadWeather;
}

const pickWeighted = <T extends string>(table: Readonly<Partial<Record<T, number>>>, roll: number): T => {
    const entries = (Object.entries(table) as Array<[T, number]>).filter(([, weight]) => weight > 0);
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    let mark = roll * total;
    for (const [key, weight] of entries) {
        mark -= weight;
        if (mark < 0) return key;
    }
    return entries[entries.length - 1][0];
};

export const getFieldRoadAtmosphere = (layout: { seed: number; loc: string }, biome: FieldBiome): FieldRoadAtmosphere => {
    const rng = createDomainRandom(layout.seed, layout.loc, 'road', 'atmosphere');
    const time = pickWeighted(FIELD_ROAD_TIME_WEIGHTS[biome], rng());
    const weather = pickWeighted(FIELD_ROAD_WEATHER_WEIGHTS[biome], rng());
    return { time, weather };
};
