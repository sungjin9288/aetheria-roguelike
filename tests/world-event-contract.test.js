// 2026-12 지도 위 사건(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.3) — 넓은 지도 화면에서는 사건이 열려도 지도를 끄지 않는다. 배우가 주인공 옆에
// 서고 말풍선과 선택지만 아래에 뜬다. 표시만 바꾼다: 선택지 · 미리보기 · 거부 이유는 사건 화면(`EventPanel`)과 글자까지 같다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import EventPanel from '../src/components/EventPanel.tsx';
import WorldEventSheet from '../src/components/world/WorldEventSheet.tsx';
import WorldShell from '../src/components/world/WorldShell.tsx';
import RoadEventActor from '../src/components/field/RoadEventActor.tsx';
import { FALLBACK_EVENT_POOL } from '../src/data/aiEventPools.ts';
import { BOUNDED_ENCOUNTERS } from '../src/data/boundedEncounters.ts';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { EVENT_PEOPLE, EVENT_PROPS } from '../src/data/eventActors.ts';
import { MSG } from '../src/data/messages.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { openFieldRoad } from '../src/systems/fieldRoadExits.ts';
import { getWalkableFieldTiles } from '../src/systems/fieldTileWalk.ts';
import { buildEventPackage } from '../src/utils/aiEventUtils.ts';
import { buildBoundedEncounterEvent } from '../src/utils/boundedEncounterEvent.ts';
import { buildCampfireEvent } from '../src/utils/campfireEvent.ts';
import { buildMerchantEvent, buildMerchantStock, startMerchantVisit } from '../src/utils/wanderingMerchant.ts';
import { buildFieldRoadTilemap, getSolidRoadTiles } from '../src/utils/fieldRoadScene.ts';
import { getSpriteSheet } from '../src/utils/spriteArt.ts';
import { getEventActorTile, getWorldEventActor, getWorldFieldSheet } from '../src/utils/worldEvent.ts';
import { getWorldShellKind } from '../src/utils/worldShell.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const LOC = '고요한 숲';
const noop = () => undefined;
const ACTIONS = new Proxy({}, { get: () => noop });
const makePlayer = (overrides = {}) => {
    const player = makePlayerFixture({ name: '걷는 사람', loc: LOC, level: 12, hp: 80, maxHp: 120, gold: 500, settings: { worldShell: true }, ...overrides });
    return { ...player, fieldMap: createFieldMapState(player, player.loc) };
};
const PLAYER = makePlayer();
const PLAIN = {
    title: '오래된 우물', desc: '우물 밑에서 빛이 어른거린다.', choices: ['내려가 본다', '물을 마신다', '그냥 지나간다'],
    outcomes: [{ choiceIndex: 0, gold: 40, log: '' }, { choiceIndex: 1, hp: 12, log: '' }, { choiceIndex: 2, log: '' }],
};
const STOCK = buildMerchantStock(PLAYER, LOC);
const EVENTS = {
    사건: PLAIN,
    모닥불: buildCampfireEvent({ maxHp: 120, maxMp: 40 }),
    행상인: buildMerchantEvent(STOCK),
    '거부된 선택': { ...PLAIN, choiceFeedback: { choiceIndex: 0, text: '골드가 모자랍니다' } },
    '선택지 없음': { ...PLAIN, choices: [], outcomes: [] },
};
const STORIES = EVENT_CHAINS.flatMap((chain) => chain.steps.filter((step) => step.event).map((step) => ({ ...step.event, _chainId: chain.id, _chainStep: step.step })));

test('여는 때: 사냥 지역의 사건 · 준비 중 · 행상인의 가게는 지도 위에서, 이야기 단계는 전면 삽화로 연다', () => {
    const base = { player: PLAYER, hasRoad: true, covered: false };
    for (const [name, event] of Object.entries(EVENTS)) assert.equal(getWorldShellKind({ ...base, gameState: GS.EVENT, event }), 'field', name);
    assert.equal(getWorldShellKind({ ...base, gameState: GS.EVENT_PENDING, event: null }), 'field');
    assert.ok(STORIES.length >= 27, `이야기 장면 ${STORIES.length}개`);
    for (const event of STORIES) assert.equal(getWorldShellKind({ ...base, gameState: GS.EVENT, event }), null, `${event._chainId} ${event._chainStep}`);
    assert.equal(getWorldShellKind({ ...base, gameState: GS.EVENT, event: null }), null);

    const visiting = startMerchantVisit(PLAYER, LOC, STOCK);
    assert.equal(getWorldShellKind({ ...base, player: visiting, gameState: GS.SHOP }), 'field');
    assert.equal(getWorldShellKind({ ...base, gameState: GS.SHOP }), null, '행상인이 아니면 지금 화면이다');
    // 설정을 껐거나 데스크톱이면 지금 화면 그대로다
    for (const change of [{ player: { ...PLAYER, settings: { worldShell: false } } }, { hasRoad: false }, { covered: true }]) {
        assert.equal(getWorldShellKind({ ...base, gameState: GS.EVENT, event: PLAIN, ...change }), null);
    }
    // 대기 · 이동 · 전투에는 사건 시트가 없다
    for (const gameState of [GS.IDLE, GS.MOVING, GS.COMBAT, GS.DEAD]) assert.equal(getWorldFieldSheet(visiting, gameState, PLAIN), null, gameState);
});

const choicesOf = (html) => [...html.matchAll(/<button[^>]*data-testid="(event-(?:choice-\d|dismiss))"[^>]*>.*?<\/button>/gsu)].map(([markup]) => markup);

test('같은 사건이면 선택지 · 미리보기 · 거부 이유가 사건 화면과 글자까지 같고, 제목 · 상황 글 · 떠나기도 있다', () => {
    for (const [name, event] of Object.entries(EVENTS)) {
        const player = { ...PLAYER, challengeModifiers: ['poorStart'] };
        const sheet = renderStatic(createElement(WorldEventSheet, { player, event, actions: ACTIONS }));
        const panel = renderStatic(createElement(EventPanel, { currentEvent: event, actions: ACTIONS, location: LOC, activeBuff: player.tempBuff, challengeModifiers: player.challengeModifiers }));
        const choices = choicesOf(sheet);
        assert.equal(choices.length, Math.max(1, event.choices.length), name);
        assert.deepEqual(choices, choicesOf(panel), name);
        assert.match(sheet, /data-testid="event-close"/, name);
        assert.match(sheet, /<h2[^>]*>[^<]+<\/h2>/, name);
        assert.doesNotMatch(sheet, /event-scene-art/, `${name}: 삽화가 지도를 덮지 않는다`);
    }
    const refused = renderStatic(createElement(WorldEventSheet, { player: PLAYER, event: EVENTS['거부된 선택'], actions: ACTIONS }));
    assert.ok(refused.includes('골드가 모자랍니다'));
    assert.ok(renderStatic(createElement(WorldEventSheet, { player: PLAYER, event: null, actions: ACTIONS })).includes(MSG.AI_EVENT_PREPARING));
});

const renderShell = (player, gameState, event, tile = null) => {
    const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[LOC]);
    const node = {
        field: player.fieldMap, layout, road: openFieldRoad(generateFieldRoad(layout), layout), tile, target: null, seasonActive: false, stepMs: 180,
        walkTo: noop, chooseSummit: noop, drive: noop, release: noop,
    };
    const fieldMap = {
        active: true, canWalk: false, interrupted: true, node, startAuto: noop, stopAuto: noop, startAutoWalk: noop, stopAutoWalk: noop,
        auto: { resumable: false, left: 5, total: 5, cost: null, lock: null, running: false, canStart: false }, autoWalk: { unlocked: false, running: false, canStart: false },
    };
    return renderStatic(createElement(WorldShell, { player, stats: null, grave: null, gameState, actions: ACTIONS, fieldMap, node, epoch: 0, onOpenArchive: noop, event, sheet: '가게 화면' }));
};

test('화면: 사건이 열려도 지도와 주인공이 남고, 배우가 옆에 서며, 걷기 · 명령 단추는 쉰다', () => {
    const html = renderShell(PLAYER, GS.EVENT, PLAIN);
    assert.match(html, /data-testid="world-shell" data-world-mode="event"/);
    assert.match(html, /<div inert=""[^>]*class="ae-world-map"/);
    assert.match(html, /data-testid="field-road-hero"/);
    assert.match(html, /data-testid="world-event-actor" data-actor="stone"/);
    assert.match(html, /data-testid="event-panel"/);
    assert.doesNotMatch(html, /data-world-command=|data-variant="primary"/);

    const visiting = startMerchantVisit(PLAYER, LOC, STOCK);
    const shop = renderShell(visiting, GS.SHOP, null);
    assert.match(shop, /data-world-mode="shop"/);
    assert.match(shop, /data-testid="world-facility-sheet"[^>]*>가게 화면/);
    assert.match(shop, /data-actor="merchant"/, '거래하는 동안 행상인이 서 있다');
    assert.doesNotMatch(renderShell(PLAYER, GS.IDLE, null), /world-event-actor|event-panel/);
});

test('배우: 무엇이 나타났는지는 사건의 표시만 읽고, 지도 안의 옆 칸에 선다', () => {
    const actors = Object.fromEntries(Object.entries(EVENTS).map(([name, event]) => [name, getWorldEventActor(event, PLAYER)]));
    assert.deepEqual(actors, { 사건: 'stone', 모닥불: 'campfire', 행상인: 'merchant', '거부된 선택': 'stone', '선택지 없음': 'stone' });
    assert.equal(getWorldEventActor({ ...PLAIN, isDimensionGrave: true }, PLAYER), 'gravestone');
    assert.equal(getWorldEventActor({ ...PLAIN, isScout: true }, PLAYER), null);
    assert.equal(getWorldEventActor({ ...PLAIN, isBossGaugeChallenge: true }, PLAYER), null);
    assert.equal(getWorldEventActor(null, PLAYER), null);
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const field = createFieldMapState(makePlayerFixture({ loc }), loc);
        const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
        const road = openFieldRoad(generateFieldRoad(layout), layout);
        for (const tile of getWalkableFieldTiles(road)) {
            const at = getEventActorTile(road, tile);
            assert.equal(Math.abs(at - tile), 1, loc);
            assert.equal(Math.floor(at / road.width), Math.floor(tile / road.width), `${loc}: 같은 줄이다`);
        }
    }
});

const ACTOR_IDS = [...EVENT_PEOPLE, ...EVENT_PROPS];

test('배우: 저작 사건은 글이 말하는 사람 · 물건이 서고, 사건 봉투에는 싣지 않으며, 그려 둔 그림은 모두 쓰인다', () => {
    const used = new Set(['merchant', 'gravestone']);
    const authored = Object.entries(FALLBACK_EVENT_POOL).flatMap(([pool, entries]) => entries.map((entry) => ({ pool, entry })));
    for (const { pool, entry } of authored) {
        // 탐험이 여는 모양 그대로다 — 봉투를 싸는 동안 글이 바뀌면 배우를 찾지 못한다
        const event = buildEventPackage(entry, { location: LOC, source: 'fallback' });
        assert.ok(event, `${pool}: ${entry.desc}`);
        assert.equal('actor' in event, false, '표시만이다 — 세이브되는 사건에 싣지 않는다');
        assert.equal(getWorldEventActor(event, PLAYER), entry.actor ?? 'stone', `${pool}: ${entry.desc}`);
        if (entry.actor) used.add(entry.actor);
    }
    for (const encounter of BOUNDED_ENCOUNTERS) {
        assert.equal(getWorldEventActor(buildBoundedEncounterEvent(encounter, 1), PLAYER), encounter.actor ?? 'stone', encounter.id);
        if (encounter.actor) used.add(encounter.actor);
    }
    assert.deepEqual(ACTOR_IDS.filter((id) => !used.has(id)), [], '어느 사건에도 서지 않는 그림');
    assert.deepEqual([...used].filter((id) => !ACTOR_IDS.includes(id)), [], '그림이 없는 배우');
    assert.equal(getWorldEventActor({ ...PLAIN, desc: '모델이 새로 쓴 사건입니다. 낡은 상자가 있습니다.' }, PLAYER), 'stone', '글의 낱말로 짐작하지 않는다');
});

test('화면: 배우는 자기 칸의 그림이고, 물건은 숨 쉬지 않으며, 앞길을 막으면 물러선다', () => {
    const render = (props) => renderStatic(createElement(RoadEventActor, { biome: 'forest', style: {}, ...props }));
    for (const [ids, kind, name] of [[EVENT_PEOPLE, 'actor', 'people'], [EVENT_PROPS, 'prop', 'objects']]) {
        const { src, cell, frames } = getSpriteSheet(kind, name);
        assert.equal(ids.length, frames, `${name}: 칸마다 이름이 있다`);
        ids.forEach((id, index) => {
            const html = render({ actor: id });
            assert.ok(html.includes(src), id);
            assert.match(html, new RegExp(`--ae-walk-row:${index === 0 ? '-?0' : -index * cell[0]}px;--ae-walk-cell:0px`), id);
            assert.equal(html.includes('is-prop'), kind === 'prop', id);
        });
    }
    assert.match(render({ actor: 'chest', ahead: true }), /class="ae-road-actor is-ahead"/);
    assert.doesNotMatch(render({ actor: 'chest' }), /is-ahead/);
    for (const mark of ['campfire', 'stone']) assert.match(render({ actor: mark }), /<canvas/, mark);
});

test('배우는 나무 · 바위 · 물 위에 서지 않는다 — 옆이 막혔으면 앞길을 막아서고, 그마저 없을 때만 겹친다', () => {
    let blocked = 0;
    let total = 0;
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const layout = getFieldNodeLayout(createFieldMapState(makePlayerFixture({ loc }), loc), DB.MAPS[loc]);
        const road = openFieldRoad(generateFieldRoad(layout), layout);
        const solid = getSolidRoadTiles(road, buildFieldRoadTilemap(road));
        const walkable = getWalkableFieldTiles(road);
        assert.ok([...walkable].filter((tile) => solid.has(tile)).length <= 1, `${loc}: 걷는 칸에 선 것은 마당의 돌문뿐이다`);
        for (const tile of walkable) {
            total += 1;
            const at = getEventActorTile(road, tile, solid);
            assert.ok([1, road.width].includes(Math.abs(at - tile)), `${loc}: 바로 옆이나 바로 앞이다`);
            if (!solid.has(at)) continue;
            blocked += 1;
            const near = [tile % road.width > 0 ? tile - 1 : null, (tile % road.width) + 1 < road.width ? tile + 1 : null, walkable.has(tile + road.width) ? tile + road.width : null];
            assert.deepEqual(near.filter((side) => side !== null && !solid.has(side)), [], `${loc}: 빈 칸이 있는데 겹쳤다`);
        }
    }
    assert.ok(blocked / total < 0.02, `겹친 자리 ${blocked}/${total}`);

    // 화면도 그 자리에 그린다 — 막힌 것을 모르면 다른 칸에 설 자리로 잰다
    const layout = getFieldNodeLayout(PLAYER.fieldMap, DB.MAPS[LOC]);
    const road = openFieldRoad(generateFieldRoad(layout), layout);
    const solid = getSolidRoadTiles(road, buildFieldRoadTilemap(road));
    const tile = [...getWalkableFieldTiles(road)].find((from) => getEventActorTile(road, from) !== getEventActorTile(road, from, solid));
    const at = getEventActorTile(road, tile, solid);
    const [, left, top] = renderShell(PLAYER, GS.EVENT, PLAIN, tile).match(/data-testid="world-event-actor"[^>]*style="left:([\d.]+)%;top:([\d.]+)%/);
    assert.equal(Math.floor((Number(left) / 100) * road.width), at % road.width);
    assert.equal(road.height - 1 - Math.floor((Number(top) / 100) * road.height), Math.floor(at / road.width));
});
