// 2026-12 길 지도의 날씨 · 시간대 빛(원장 §209) — 표시 계약.
// 하늘은 지도 한 장마다 하나이고 지도 씨앗 · 지역의 도메인 난수가 고른다(같은 지도 = 같은 하늘, 다시 불러와도 그대로).
// 게임 난수 · 벽시계를 쓰지 않고, 바이옴마다 그 표에 있는 날씨 · 시간대만 나온다. 장이 있는 지역의 시간대는 하루의 빛
// (`JOURNEY_LIGHT_BY_CHAPTER` — 새벽에 나서 밤에 왕좌에 닿는다)이고, 길 지도와 전투는 같은 하늘이다. 화면은 낮이 아니면 빛 층(노드 아래),
// 맑지 않으면 날씨 층(지도 위, 누를 수 없음)을 그린다 — 실제 그림 · 누르기는 e2e `field-road.spec.ts`가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import {
    FIELD_ROAD_TIMES, FIELD_ROAD_TIME_WEIGHTS, FIELD_ROAD_WEATHERS, FIELD_ROAD_WEATHER_WEIGHTS, JOURNEY_LIGHT_BY_CHAPTER,
} from '../src/data/fieldRoadAtmosphere.ts';
import { FIELD_BIOMES, getFieldBiome } from '../src/systems/fieldBiome.ts';
import { getFieldRoadAtmosphere, getVisibleFieldRoadAtmosphere } from '../src/systems/fieldRoadAtmosphere.ts';
import { CHAPTER_BANDS } from '../src/data/chapters.ts';
import { getChapterOf, getChapterRegions } from '../src/utils/chapters.ts';
import { getCombatStageSetting } from '../src/utils/combatStageSetting.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import FieldRoadView from '../src/components/field/FieldRoadView.tsx';
import { renderStatic } from './helpers/render.ts';

const SEEDS = Array.from({ length: 240 }, (_, i) => 1000 + i * 7919);

const allowed = (table) => Object.entries(table).filter(([, weight]) => weight > 0).map(([key]) => key);

test('하늘: 같은 씨앗 · 지역이면 같은 하늘이고, 게임 난수 · 벽시계를 쓰지 않는다', () => {
    const realRandom = Math.random;
    const realNow = Date.now;
    Math.random = () => { throw new Error('Math.random을 쓰면 안 된다'); };
    Date.now = () => { throw new Error('Date.now를 쓰면 안 된다'); };
    try {
        for (const biome of FIELD_BIOMES) {
            for (const seed of SEEDS.slice(0, 20)) {
                const layout = { seed, loc: '고요한 숲' };
                assert.deepEqual(getFieldRoadAtmosphere(layout, biome, 1), getFieldRoadAtmosphere({ ...layout }, biome, 1));
            }
        }
    } finally {
        Math.random = realRandom;
        Date.now = realNow;
    }
});

test('하늘: 장이 없으면 바이옴마다 그 표의 날씨 · 시간대만 나오고, 표의 모든 칸이 실제로 나온다 — 맑음 · 낮(심연은 밤)이 가장 흔하다', () => {
    for (const biome of FIELD_BIOMES) {
        const weathers = new Map();
        const times = new Map();
        for (const seed of SEEDS) {
            for (const loc of ['가', '나', '다']) {
                const { weather, time } = getFieldRoadAtmosphere({ seed, loc }, biome, null);
                assert.ok(FIELD_ROAD_WEATHERS.includes(weather) && FIELD_ROAD_TIMES.includes(time));
                weathers.set(weather, (weathers.get(weather) ?? 0) + 1);
                times.set(time, (times.get(time) ?? 0) + 1);
            }
        }
        assert.deepEqual([...weathers.keys()].sort(), allowed(FIELD_ROAD_WEATHER_WEIGHTS[biome]).sort(), `${biome} 날씨`);
        assert.deepEqual([...times.keys()].sort(), allowed(FIELD_ROAD_TIME_WEIGHTS[biome]).sort(), `${biome} 시간대`);
        const top = (counts) => [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        if (biome === 'ember') assert.equal(top(weathers), 'embers', '용암 지대는 불티가 가장 흔하다');
        else if (biome === 'frost' || biome === 'arcane' || biome === 'abyss') assert.ok(['clear', 'snow', 'motes', 'mist'].includes(top(weathers)));
        else assert.equal(top(weathers), 'clear', `${biome}는 맑음이 가장 흔하다`);
        if (biome === 'abyss') assert.ok(!times.has('day') && !times.has('dawn'), '심연에는 해가 들지 않는다');
    }
});

test('하늘: 노드 지도 지역 전부에서 하늘을 고를 수 있다(바이옴 · 씨앗)', () => {
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const biome = getFieldBiome(loc, DB.MAPS[loc]);
        const sky = getFieldRoadAtmosphere({ seed: 4242, loc }, biome, getChapterOf(loc));
        assert.ok(FIELD_ROAD_WEATHER_WEIGHTS[biome][sky.weather] > 0, loc);
        assert.ok(FIELD_ROAD_TIME_WEIGHTS[biome][sky.time] > 0, loc);
    }
});

// 하루의 빛 이전에 고른 하늘 — 장이 없으면 시간대 · 날씨가 그대로이고, 장이 있어도 날씨는 그대로다(추첨 순서 · 횟수가 같다)
const SKY_BEFORE_CHAPTERS = {
    forest: 'day/clear day/clear dusk/clear night/clear dusk/rain night/clear day/clear day/clear',
    water: 'day/clear day/clear dusk/clear night/clear dusk/mist night/clear day/clear day/clear',
    ember: 'day/clear day/embers dusk/clear night/clear dusk/embers night/embers day/embers day/clear',
    frost: 'day/clear day/snow dusk/clear night/clear dusk/snow night/clear day/clear day/clear',
    sky: 'day/clear day/clear day/clear dawn/clear dusk/rain night/clear day/clear day/clear',
    arcane: 'day/clear day/motes dusk/clear night/clear dawn/motes night/clear day/clear day/clear',
    abyss: 'dusk/clear dusk/motes dusk/clear night/clear night/mist night/motes dusk/motes dusk/clear',
    ruin: 'day/clear day/clear dusk/clear night/clear dusk/dust night/clear day/clear day/clear',
    // 굴에는 하늘이 없다(2026-12-29)
    cave: Array(8).fill('day/clear').join(' '),
    // 실내는 지붕 아래라 낮빛 그대로이고, 빛 알갱이만 떠돈다(2026-12-30)
    hall: 'day/clear day/clear day/clear day/clear day/motes day/clear day/clear day/clear',
};
const CHAPTERS = CHAPTER_BANDS.map((band) => band.chapter);

test('하루의 빛: 같은 씨앗의 날씨는 장과 무관하게 그대로다 — 장이 없으면 하늘 전체가 이전과 같다', () => {
    for (const biome of FIELD_BIOMES) {
        const spots = SEEDS.slice(0, 8).map((seed) => ({ seed, loc: '고요한 숲' }));
        const before = SKY_BEFORE_CHAPTERS[biome].split(' ');
        assert.deepEqual(spots.map((spot) => Object.values(getFieldRoadAtmosphere(spot, biome, null)).join('/')), before, biome);
        for (const chapter of CHAPTERS) {
            for (const seed of SEEDS) {
                const spot = { seed, loc: '고요한 숲' };
                assert.equal(getFieldRoadAtmosphere(spot, biome, chapter).weather, getFieldRoadAtmosphere(spot, biome, null).weather, `${biome} ${chapter}장 ${seed}`);
            }
        }
    }
});

test('하루의 빛: 장마다 그 장의 시간대만, 표의 모든 칸이 나온다 — 심연은 해가 드는 시간대를 빼고, 남는 것이 없으면 바이옴 표 그대로다', () => {
    assert.deepEqual(Object.keys(JOURNEY_LIGHT_BY_CHAPTER).map(Number), CHAPTERS, '장마다 빛이 있다');
    for (const chapter of CHAPTERS) {
        for (const biome of FIELD_BIOMES) {
            const own = allowed(FIELD_ROAD_TIME_WEIGHTS[biome]);
            const kept = allowed(JOURNEY_LIGHT_BY_CHAPTER[chapter]).filter((time) => own.includes(time));
            const seen = new Set(SEEDS.map((seed) => getFieldRoadAtmosphere({ seed, loc: '가' }, biome, chapter).time));
            assert.deepEqual([...seen].sort(), (kept.length > 0 ? kept : own).sort(), `${chapter}장 ${biome}`);
        }
    }
    // 한 여정은 하루다 — 새벽에 나서 낮을 지나 저물고, 왕좌(8장)는 언제나 밤이며, 9장부터 해가 다시 뜨지 않는다
    const most = (chapter) => Object.entries(JOURNEY_LIGHT_BY_CHAPTER[chapter]).sort((a, b) => b[1] - a[1])[0][0];
    assert.deepEqual(CHAPTERS.map(most), ['dawn', 'day', 'day', 'dusk', 'dusk', 'dusk', 'night', 'night', 'night', 'night', 'night']);
    assert.deepEqual(allowed(JOURNEY_LIGHT_BY_CHAPTER[8]), ['night']);
    CHAPTERS.filter((chapter) => chapter >= 7).forEach((chapter) => allowed(JOURNEY_LIGHT_BY_CHAPTER[chapter]).forEach((time) => assert.ok(time === 'night' || time === 'dusk', `${chapter}장 ${time}`)));
});

const LOC = BALANCE.FIELD_MAP_REGIONS[0];

const makePlayer = (journeyIndex, loc = LOC, extra = {}) => {
    const player = {
        ...structuredClone(INITIAL_STATE.player),
        name: '하늘 보는 사람', job: '전사', level: 3, loc, hp: 300, maxHp: 300, mp: 60, maxMp: 60, inv: [], ...extra,
    };
    player.stats = { ...player.stats, firstChestRelic: true, explores: journeyIndex };
    return { ...player, fieldMap: createFieldMapState(player, loc) };
};

const renderRoad = (player) => {
    const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc]);
    const html = renderStatic(createElement(FieldRoadView, {
        player, field: player.fieldMap, layout, road: generateFieldRoad(layout), canWalk: true, seasonActive: false, onNodeTap: () => undefined,
    }));
    return { html, sky: getFieldRoadAtmosphere(layout, getFieldBiome(LOC, DB.MAPS[LOC]), getChapterOf(LOC)) };
};

test('길 지도 화면: 섹션이 그 지도의 하늘을 싣고, 낮이 아니면 빛 층 · 맑지 않으면 날씨 층을 그린다(둘 다 장식)', () => {
    const seen = { light: [false, false], weather: [false, false] };
    for (let i = 0; i < 40; i += 1) {
        const { html, sky } = renderRoad(makePlayer(i * 13));
        assert.match(html, new RegExp(`data-road-time="${sky.time}"`));
        assert.match(html, new RegExp(`data-road-weather="${sky.weather}"`));
        const hasLight = html.includes('data-testid="field-road-light"');
        const hasWeather = html.includes('data-testid="field-road-weather"');
        assert.equal(hasLight, sky.time !== 'day', `빛 층 — ${sky.time}`);
        assert.equal(hasWeather, sky.weather !== 'clear', `날씨 층 — ${sky.weather}`);
        if (hasLight) assert.match(html, /<div class="ae-road-light" aria-hidden="true"/);
        if (hasWeather) assert.match(html, /<div class="ae-road-weather" aria-hidden="true"/);
        seen.light[hasLight ? 1 : 0] = true;
        seen.weather[hasWeather ? 1 : 0] = true;
    }
    assert.deepEqual(seen, { light: [true, true], weather: [true, true] }, '표본이 네 경우를 모두 지났다');
});

test('하루의 빛: 길 지도와 전투는 같은 하늘이다 — 장마다 한 지역의 실제 화면, 위치를 가린 회차까지', () => {
    const skyOf = (html) => [html.match(/data-road-time="(\w+)"/)[1], html.match(/data-road-weather="(\w+)"/)[1]];
    for (const [chapter, regions] of Object.entries(getChapterRegions(DB.MAPS))) {
        const loc = regions.find((name) => BALANCE.FIELD_MAP_REGIONS.includes(name));
        assert.ok(loc, `${chapter}장의 지도 지역`);
        for (const challengeModifiers of [[], ['blindMap']]) {
            const player = makePlayer(Number(chapter) * 17, loc, { challengeModifiers });
            const { time, weather } = getCombatStageSetting(player);
            assert.deepEqual(skyOf(renderRoad(player).html), [time, weather], `${loc} ${challengeModifiers}`);
        }
    }
});

test('하루의 빛: 길 잃은 여행의 하늘은 어느 장인지 말하지 않는다 — 가린 땅(폐허)의 표 그대로다', () => {
    const throne = getChapterRegions(DB.MAPS)[8][0];
    const times = (player) => new Set(SEEDS.map((seed) => getVisibleFieldRoadAtmosphere(player, { seed, loc: throne }, 'ruin').time));
    assert.deepEqual([...times({ challengeModifiers: [] })], ['night'], '왕좌 앞은 언제나 밤이다');
    assert.deepEqual([...times({ challengeModifiers: ['blindMap'] })].sort(), allowed(FIELD_ROAD_TIME_WEIGHTS.ruin).sort());
});
