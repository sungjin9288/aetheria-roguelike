// 2026-12-25 큰 그림 위의 날씨(docs/design/overhaul-2026-12/WORLD_MOOD_PLAN.md §7) — 표시 계약.
// 하늘은 `utils/visibleSky` 하나가 정하고 길 지도 · 전투 · 마을 · 사건 · 사망 · 계승이 함께 읽는다. 걷던 지도가 있으면 그 지도의 씨앗,
// 없는 곳은 탐험 8번마다 바뀐다. 게임 난수 · 벽시계를 쓰지 않는다. 눈 덮인 요새에 모래 먼지가 불거나 물 밑에 비가 오지 않고,
// 길 잃은 여행의 날씨는 어디인지 말하지 않는다. 날씨 층은 장식이고 맑으면 없다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { DB } from '../src/data/db.ts';
import { FIELD_ROAD_WEATHERS, OPEN_SKY_EXPLORES, REGION_WEATHER_WEIGHTS } from '../src/data/fieldRoadAtmosphere.ts';
import { getFieldBiome } from '../src/systems/fieldBiome.ts';
import { getVisibleFieldRoadAtmosphere } from '../src/systems/fieldRoadAtmosphere.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getCombatStageSetting } from '../src/utils/combatStageSetting.ts';
import { getVisibleSky } from '../src/utils/visibleSky.ts';
import { buildRunSummary } from '../src/utils/gameUtils.ts';
import { GS } from '../src/reducers/gameStates.ts';
import AscensionScreen from '../src/components/AscensionScreen.tsx';
import ControlPanel from '../src/components/ControlPanel.tsx';
import EventPanel from '../src/components/EventPanel.tsx';
import FieldStage from '../src/components/field/FieldStage.tsx';
import RunSummaryCard from '../src/components/RunSummaryCard.tsx';
import { DeathBeat } from '../src/components/app/DeathScreen.tsx';
import SceneWeather from '../src/components/ui/SceneWeather.tsx';
import TownStage from '../src/components/town/TownStage.tsx';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const at = (loc, explores = 0, extra = {}) => {
    const base = makePlayerFixture({ loc, fieldMap: null, ...extra });
    return { ...base, stats: { ...base.stats, explores } };
};

const withoutRandom = (run) => () => {
    const random = Math.random;
    const now = Date.now;
    Math.random = () => { throw new Error('Math.random을 쓰면 안 된다'); };
    Date.now = () => { throw new Error('Date.now를 쓰면 안 된다'); };
    try { run(); } finally { Math.random = random; Date.now = now; }
};

/** 이 지역에서 탐험 수를 늘려 가며 만나는 날씨 전부 */
const weathersAt = (loc, extra) => new Set(Array.from({ length: 160 }, (_, i) => getVisibleSky(at(loc, i * OPEN_SKY_EXPLORES, extra)).weather));

/** 이 지역에서 그 날씨가 되는 첫 탐험 수 */
const exploresFor = (loc, match) => {
    for (let i = 0; i < 400; i += 1) if (match(getVisibleSky(at(loc, i * OPEN_SKY_EXPLORES)).weather)) return i * OPEN_SKY_EXPLORES;
    throw new Error(`${loc}에서 그 날씨를 찾지 못했다`);
};

const drawnWeather = (html) => /data-testid="scene-weather"[^>]*data-road-weather="(\w+)"/.exec(html)?.[1] ?? 'clear';

const blind = { challengeModifiers: ['blindMap'] };

test('마을 하늘은 탐험 8번 동안 그대로이고 그 뒤 바뀐다 — 다시 불러와도 같다', withoutRandom(() => {
    for (const loc of Object.keys(DB.MAPS)) {
        const first = getVisibleSky(at(loc, 0));
        for (let explores = 0; explores < OPEN_SKY_EXPLORES; explores += 1) assert.deepEqual(getVisibleSky(at(loc, explores)), first, `${loc} · 탐험 ${explores}`);
        assert.notEqual(getVisibleSky(at(loc, OPEN_SKY_EXPLORES)).seed, first.seed, `${loc}: 다녀오면 다른 하늘을 고른다`);
        // 굴에는 하늘이 없다 — 언제나 맑음이다
        if (getFieldBiome(loc, DB.MAPS[loc]) === 'cave') assert.deepEqual([...weathersAt(loc)], ['clear'], loc);
        else assert.ok(weathersAt(loc).size > 1, `${loc}: 늘 같은 날씨`);
    }
}));

test('걷던 지도가 있으면 그 지도의 하늘이다 — 길 지도 · 전투와 같고 탐험 수와 무관하다', () => {
    const base = at('고요한 숲');
    const fieldMap = createFieldMapState(base, '고요한 숲');
    assert.equal(fieldMap.loc, '고요한 숲');
    const player = { ...base, fieldMap };
    const sky = getVisibleSky(player);
    const road = getVisibleFieldRoadAtmosphere(player, { seed: fieldMap.seed, loc: '고요한 숲' }, getFieldBiome('고요한 숲', DB.MAPS['고요한 숲'], false));
    assert.deepEqual({ time: sky.time, weather: sky.weather }, road);
    const stage = getCombatStageSetting(player);
    assert.deepEqual({ time: stage.time, weather: stage.weather, biome: stage.biome }, { ...road, biome: sky.biome });
    for (const explores of [9, 77, 500]) assert.deepEqual(getVisibleSky({ ...player, stats: { ...player.stats, explores } }), sky);
    // 다른 지역에 남은 지도는 읽지 않는다
    assert.notEqual(getVisibleSky({ ...player, loc: '시작의 마을' }).seed, fieldMap.seed);
});

test('지역의 날씨 — 안전지대는 모두 자기 표를 가지고, 눈 요새 · 사막 · 물 밑에 어울리지 않는 날씨가 없다', () => {
    for (const [loc, table] of Object.entries(REGION_WEATHER_WEIGHTS)) {
        assert.ok(DB.MAPS[loc], `없는 지역: ${loc}`);
        for (const [weather, weight] of Object.entries(table)) {
            assert.ok(FIELD_ROAD_WEATHERS.includes(weather) && weight > 0, `${loc} · ${weather}`);
        }
        assert.deepEqual([...weathersAt(loc)].sort(), Object.keys(table).sort(), `${loc}: 표의 날씨가 모두, 그것만 나온다`);
    }
    for (const [loc, map] of Object.entries(DB.MAPS)) {
        if (map.type === 'safe') assert.ok(REGION_WEATHER_WEIGHTS[loc], `${loc}: 안전지대는 폐허 바이옴이라 자기 표가 있어야 한다`);
    }
    assert.ok(!weathersAt('심해 회랑').has('rain'), '물 밑에는 비가 오지 않는다');
    assert.ok(weathersAt('북부 요새').has('snow') && !weathersAt('북부 요새').has('dust'));
    assert.ok(!weathersAt('사막 오아시스').has('rain') && !weathersAt('사막 오아시스').has('snow'));
});

test('길 잃은 여행의 날씨는 지역 표를 읽지 않는다 — 어디서나 같은 표다', () => {
    const everywhere = Object.keys(DB.MAPS).map((loc) => [...weathersAt(loc, blind)].sort().join(' '));
    assert.equal(new Set(everywhere).size, 1, [...new Set(everywhere)].join(' / '));
    assert.ok(weathersAt('북부 요새').has('snow') && !everywhere[0].includes('snow'));
});

test('날씨 층은 장식이다 — 맑거나 모르면 없고, 있으면 화면 낭독기가 읽지 않는다', () => {
    for (const weather of ['clear', null, undefined]) assert.equal(renderStatic(createElement(SceneWeather, { weather })), '');
    for (const weather of FIELD_ROAD_WEATHERS.filter((entry) => entry !== 'clear')) {
        const html = renderStatic(createElement(SceneWeather, { weather }));
        assert.match(html, /^<div aria-hidden="true"/);
        assert.equal(drawnWeather(html), weather);
        assert.equal(html.replace(/<[^>]*>/g, ''), '', '글이 없다');
    }
});

test('마을 · 계승 · 사망 화면은 그 플레이어의 하늘을 그린다 — 맑으면 층이 없다', () => {
    for (const match of [(weather) => weather === 'clear', (weather) => weather !== 'clear']) {
        const town = at('시작의 마을', exploresFor('시작의 마을', match));
        assert.equal(drawnWeather(renderStatic(createElement(TownStage, { player: town }))), getVisibleSky(town).weather);
        const throne = at('마왕성', exploresFor('마왕성', match));
        assert.equal(drawnWeather(renderStatic(createElement(AscensionScreen, { player: throne, actions: {} }))), getVisibleSky(throne).weather);
        const summary = buildRunSummary(throne);
        assert.equal(summary.weather, getVisibleSky(throne).weather, '사망 기록은 쓰러진 자리의 하늘을 남긴다');
        assert.equal(drawnWeather(renderStatic(createElement(RunSummaryCard, { runSummary: summary, onRestart: () => {} }))), summary.weather);
    }
});

test('사건 삽화는 받은 날씨를 그린다 — 그림이 없는 사건에는 층도 없다', () => {
    const event = { desc: '낡은 돌기둥이 서 있다.', choices: ['살핀다', '지나친다'] };
    const draw = (location, weather) => renderStatic(createElement(EventPanel, { currentEvent: event, actions: { handleEventChoice: () => {} }, location, weather }));
    assert.equal(drawnWeather(draw('고요한 숲', 'rain')), 'rain');
    assert.equal(drawnWeather(draw('고요한 숲', 'clear')), 'clear');
    assert.equal(drawnWeather(draw('???', 'rain')), 'clear', '가린 위치면 그림도 날씨도 없다');
});

test('사건 · 심연 · 사망 순간의 실제 배선 — 조작판이 여는 사건 화면은 그 플레이어의 하늘을 넘긴다', async () => {
    const actions = new Proxy({}, { get: () => () => {} });
    const event = { desc: '낡은 돌기둥이 서 있다.', choices: ['살핀다', '지나친다'] };
    for (const match of [(weather) => weather === 'clear', (weather) => weather !== 'clear']) {
        const forest = at('고요한 숲', exploresFor('고요한 숲', match));
        const panel = renderStatic(createElement(ControlPanel, {
            gameState: GS.EVENT, player: forest, enemy: null, actions, setGameState: () => {}, shopItems: [], grave: null,
            isAiThinking: false, currentEvent: event, stats: null, onOpenArchiveConsole: () => {},
        }));
        assert.ok(panel.includes('살핀다'));
        assert.equal(drawnWeather(panel), getVisibleSky(forest).weather);
        const abyss = at('혼돈의 심연', exploresFor('혼돈의 심연', match));
        assert.equal(drawnWeather(renderStatic(createElement(FieldStage, { player: abyss, logs: [] }))), getVisibleSky(abyss).weather);
    }
    const beat = createElement(DeathBeat, { killerName: '고블린', location: '수정 동굴', heroJob: '전사', killerSpecies: '고블린', weather: 'rain', onDone: () => {} });
    renderStatic(beat); // 무대 청크를 받기 시작한다(lazy)
    await import('../src/components/moments/MomentStage.tsx');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(drawnWeather(renderStatic(beat)), 'rain');
});
