import type { FieldBiome } from '../systems/fieldBiome';

/**
 * 2026-12 길 지도의 날씨 · 시간대 빛 — 표시만이다(판정 · 난수 · 세이브와 무관). 바이옴마다 나올 수 있는 날씨와 무게,
 * 시간대 무게를 든다. 고르기는 `systems/fieldRoadAtmosphere.ts`가 지도 씨앗의 도메인 난수로 한다(같은 지도 = 같은 하늘).
 */

export type FieldRoadTime = 'dawn' | 'day' | 'dusk' | 'night';
export type FieldRoadWeather = 'clear' | 'mist' | 'rain' | 'snow' | 'embers' | 'ash' | 'leaves' | 'motes' | 'dust';

export const FIELD_ROAD_TIMES: readonly FieldRoadTime[] = ['dawn', 'day', 'dusk', 'night'];
export const FIELD_ROAD_WEATHERS: readonly FieldRoadWeather[] = ['clear', 'mist', 'rain', 'snow', 'embers', 'ash', 'leaves', 'motes', 'dust'];

type Weighted<T extends string> = Readonly<Partial<Record<T, number>>>;

/** 바이옴마다 나올 수 있는 날씨(무게). 맑음이 가장 흔하다 — 날씨는 가끔 만나는 장면이어야 눈에 남는다. */
export const FIELD_ROAD_WEATHER_WEIGHTS: Readonly<Record<FieldBiome, Weighted<FieldRoadWeather>>> = {
    forest: { clear: 5, mist: 2, rain: 2, leaves: 2 },
    water: { clear: 5, mist: 3, rain: 2 },
    ember: { clear: 3, embers: 4, ash: 2 },
    frost: { clear: 4, snow: 4, mist: 1 },
    sky: { clear: 5, rain: 2, mist: 2 },
    arcane: { clear: 4, motes: 4, mist: 1 },
    abyss: { clear: 3, motes: 3, mist: 3 },
    ruin: { clear: 5, dust: 3, mist: 1 },
};

/** 시간대 무게 — 낮이 가장 흔하다. 깊은 곳(심연)은 해가 들지 않는다. */
export const FIELD_ROAD_TIME_WEIGHTS: Readonly<Record<FieldBiome, Weighted<FieldRoadTime>>> = {
    forest: { day: 4, dusk: 2, dawn: 2, night: 2 },
    water: { day: 4, dusk: 2, dawn: 2, night: 2 },
    ember: { day: 4, dusk: 2, dawn: 1, night: 3 },
    frost: { day: 4, dusk: 2, dawn: 2, night: 2 },
    sky: { day: 5, dusk: 2, dawn: 2, night: 1 },
    arcane: { day: 3, dusk: 2, dawn: 1, night: 4 },
    abyss: { dusk: 1, night: 1 },
    ruin: { day: 4, dusk: 2, dawn: 2, night: 2 },
};
