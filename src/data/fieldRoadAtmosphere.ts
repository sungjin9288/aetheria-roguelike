import type { FieldBiome } from '../systems/fieldBiome';

/**
 * 2026-12 길 지도의 날씨 · 시간대 빛 — 표시만이다(판정 · 난수 · 세이브와 무관). 바이옴마다 나올 수 있는 날씨와 무게,
 * 시간대 무게를 든다. 고르기는 `systems/fieldRoadAtmosphere.ts`가 지도 씨앗의 도메인 난수로 한다(같은 지도 = 같은 하늘).
 */

export type FieldRoadTime = 'dawn' | 'day' | 'dusk' | 'night';
export type FieldRoadWeather = 'clear' | 'mist' | 'rain' | 'snow' | 'embers' | 'ash' | 'leaves' | 'motes' | 'dust';

export const FIELD_ROAD_TIMES: readonly FieldRoadTime[] = ['dawn', 'day', 'dusk', 'night'];
export const FIELD_ROAD_WEATHERS: readonly FieldRoadWeather[] = ['clear', 'mist', 'rain', 'snow', 'embers', 'ash', 'leaves', 'motes', 'dust'];

export type Weighted<T extends string> = Readonly<Partial<Record<T, number>>>;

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
    cave: { clear: 1 }, // 굴에는 하늘이 없다
    hall: { clear: 4, motes: 2 }, // 지붕 아래라 비 · 눈이 없다 — 묵은 마력의 빛 알갱이만 떠돈다
};

/**
 * 바이옴이 말하지 못하는 곳의 날씨(무게) — 안전지대는 모두 폐허 바이옴이라 그대로면 눈 덮인 요새에 모래 먼지가 분다.
 * 심해 회랑은 물 밑이라 비가 오지 않는다. 위치를 가린 회차는 이 표를 읽지 않는다(날씨가 어디인지 말하면 안 된다).
 */
export const REGION_WEATHER_WEIGHTS: Readonly<Record<string, Weighted<FieldRoadWeather>>> = {
    '시작의 마을': { clear: 4, mist: 2, rain: 2, leaves: 2 },
    '여행자의 쉼터': { clear: 4, mist: 2, rain: 2, leaves: 1 },
    '사막 오아시스': { clear: 5, dust: 4 },
    '북부 요새': { clear: 3, snow: 5, mist: 1 },
    '허공의 섬': { clear: 4, motes: 4, mist: 2 },
    '황금 왕국': { clear: 5, rain: 2, mist: 2 },
    '심해 회랑': { clear: 5, mist: 3 },
};

/** 지도가 없는 곳(마을 · 혼돈의 심연 · 황금 왕국)의 하늘은 이만큼 탐험할 때마다 바뀐다 — 마을에 머무는 동안은 그대로이고, 다녀오면 대개 다른 하늘이다. */
export const OPEN_SKY_EXPLORES = 8;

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
    cave: { day: 1 }, // 시간대 빛을 얹지 않는다 — 어둠은 횃불이 정한다
    hall: { day: 1 }, // 지붕 아래라 하루의 빛이 닿지 않는다
};

/**
 * 2026-12-25 하루의 빛(docs/design/overhaul-2026-12/WORLD_MOOD_PLAN.md §3-A) — 한 여정은 하루다. 달밤의 마을에서 새벽에 나서고(1장), 낮을 지나(2 · 3장),
 * 저물고(4 ~ 6장), 가장 깊은 밤에 왕좌에 닿는다(7 · 8장). 9장부터는 해가 다시 뜨지 않는다. 장이 있는 지역은 바이옴 표 대신 이 표의 시간대다 —
 * 장이 없는 곳 · 위치를 가린 회차는 바이옴 표 그대로다(`systems/fieldRoadAtmosphere.ts`가 고른다).
 */
export const JOURNEY_LIGHT_BY_CHAPTER: Readonly<Partial<Record<number, Weighted<FieldRoadTime>>>> = {
    1: { dawn: 7, day: 3 },
    2: { day: 7, dawn: 3 },
    3: { day: 8, dusk: 2 },
    4: { dusk: 6, day: 4 },
    5: { dusk: 8, day: 2 },
    6: { dusk: 7, night: 3 },
    7: { night: 7, dusk: 3 },
    8: { night: 1 },
    9: { night: 8, dusk: 2 },
    10: { night: 8, dusk: 2 },
    11: { night: 1 },
};
