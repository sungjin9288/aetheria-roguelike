// 2026-12 길 지도의 날씨 · 시간대 빛(원장 §209) — 표시 계약.
// 하늘은 지도 한 장마다 하나이고 지도 씨앗 · 지역의 도메인 난수가 고른다(같은 지도 = 같은 하늘, 다시 불러와도 그대로).
// 게임 난수 · 벽시계를 쓰지 않고, 바이옴마다 그 표에 있는 날씨 · 시간대만 나온다. 화면은 낮이 아니면 빛 층(노드 아래),
// 맑지 않으면 날씨 층(지도 위, 누를 수 없음)을 그린다 — 실제 그림 · 누르기는 e2e `field-road.spec.ts`가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import {
    FIELD_ROAD_TIMES, FIELD_ROAD_TIME_WEIGHTS, FIELD_ROAD_WEATHERS, FIELD_ROAD_WEATHER_WEIGHTS,
} from '../src/data/fieldRoadAtmosphere.ts';
import { FIELD_BIOMES, getFieldBiome } from '../src/systems/fieldBiome.ts';
import { getFieldRoadAtmosphere } from '../src/systems/fieldRoadAtmosphere.ts';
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
                assert.deepEqual(getFieldRoadAtmosphere(layout, biome), getFieldRoadAtmosphere({ ...layout }, biome));
            }
        }
    } finally {
        Math.random = realRandom;
        Date.now = realNow;
    }
});

test('하늘: 바이옴마다 그 표의 날씨 · 시간대만 나오고, 표의 모든 칸이 실제로 나온다 — 맑음 · 낮(심연은 밤)이 가장 흔하다', () => {
    for (const biome of FIELD_BIOMES) {
        const weathers = new Map();
        const times = new Map();
        for (const seed of SEEDS) {
            for (const loc of ['가', '나', '다']) {
                const { weather, time } = getFieldRoadAtmosphere({ seed, loc }, biome);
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
        const sky = getFieldRoadAtmosphere({ seed: 4242, loc }, biome);
        assert.ok(FIELD_ROAD_WEATHER_WEIGHTS[biome][sky.weather] > 0, loc);
        assert.ok(FIELD_ROAD_TIME_WEIGHTS[biome][sky.time] > 0, loc);
    }
});

const LOC = BALANCE.FIELD_MAP_REGIONS[0];

const makePlayer = (journeyIndex) => {
    const player = {
        ...structuredClone(INITIAL_STATE.player),
        name: '하늘 보는 사람', job: '전사', level: 3, loc: LOC, hp: 300, maxHp: 300, mp: 60, maxMp: 60, inv: [],
    };
    player.stats = { ...player.stats, firstChestRelic: true, explores: journeyIndex };
    return { ...player, fieldMap: createFieldMapState(player, LOC) };
};

const renderRoad = (player) => {
    const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc]);
    const html = renderStatic(createElement(FieldRoadView, {
        player, field: player.fieldMap, layout, road: generateFieldRoad(layout), canWalk: true, seasonActive: false, onNodeTap: () => undefined,
    }));
    return { html, sky: getFieldRoadAtmosphere(layout, getFieldBiome(LOC, DB.MAPS[LOC])) };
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
