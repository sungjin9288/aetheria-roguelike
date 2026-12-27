// 2026-12 혼돈의 심연의 방(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.9) — 심연에는 노드 지도가 없어 층마다 계단이 있는 방을 걷는다. 방은 층 번호가 고를 뿐
// 탐험 · 난수 · 층 진행은 그대로다. 실제 화면(걸어 내려가기 · 전투 무대 · 겹침)은 e2e `world-abyss.spec.ts`가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import MobileGameLayout from '../src/components/app/MobileGameLayout.tsx';
import { ABYSS_BOSS_ROOM, ABYSS_ROOMS } from '../src/data/abyssRooms.ts';
import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { MSG } from '../src/data/messages.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { getAbyssFloor, getAbyssRoom } from '../src/systems/abyssRoom.ts';
import { getFieldTilePath } from '../src/systems/fieldTileWalk.ts';
import { getTownSpotAt } from '../src/systems/townWalk.ts';
import { getPedestalRelics, getWorldShellKind } from '../src/utils/worldShell.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const noop = () => undefined;
const ACTIONS = new Proxy({}, { get: () => noop });
const diver = (abyssFloor = 0, overrides = {}) => makePlayerFixture({
    name: '내려가는 사람', loc: CONSTANTS.ABYSS_MAP_NAME, level: 60, hp: 80, maxHp: 120, gold: 9, settings: { worldShell: true }, stats: { abyssFloor }, ...overrides,
});

const renderAbyss = (player) => renderStatic(createElement(MobileGameLayout, {
    engine: {
        gameState: GS.IDLE, player, uid: 'u', grave: null, sideTab: 'inventory', actions: ACTIONS, quickSlots: [], syncStatus: 'idle', presentationEpoch: 0,
        isAiThinking: false, logs: [], handleCommand: noop, enemy: null, shopItems: [], currentEvent: null, dispatch: noop,
    },
    fullStats: null, isPanelFocusState: false, mobileArchiveDockVisible: false, handleQuickSlotUse: noop, damageFlash: false, healFlash: false,
    mobileConsoleMode: 'log', setMobileConsoleMode: noop, onOpenMirror: noop, onOpenCrystalExchange: noop, onOpenDailyTrial: noop, worldShell: 'abyss',
}));

test('방마다: 줄 길이가 같고, 입구에서 계단까지 걸어갈 수 있으며 3초를 넘지 않고, 계단 바로 아래가 계단 앞이다', () => {
    for (const [index, map] of [...ABYSS_ROOMS, ABYSS_BOSS_ROOM].entries()) {
        assert.equal(new Set(map.rows.map((row) => row.length)).size, 1, `방 ${index}`);
        const floor = index < ABYSS_ROOMS.length ? [1, 2, 3, 4, 5, 6].find((value) => getAbyssRoom(diver(value - 1)).map === map) : BALANCE.ABYSS_BOSS_FLOORS[0];
        const room = getAbyssRoom(diver(floor - 1));
        assert.equal(room.map, map, `방 ${index}`);
        assert.equal(getTownSpotAt(room, room.exit), 'leave');
        assert.equal(map.rows[map.exit[1] - 1][map.exit[0]], 'D', `방 ${index} 계단`);
        const path = getFieldTilePath(room.road, room.entrance, room.exit);
        assert.ok(path.length > 0 && path.length * BALANCE.FIELD_ROAD_STEP_MS <= 3000, `방 ${index} ${path.length}칸`);
    }
});

test('층: 지금 싸우는 층(돌파 + 1)이 방을 고르고, 이웃한 층은 다른 방이며, 보스 층은 모두 넓은 방이다 — 난수를 쓰지 않는다', () => {
    const original = Math.random;
    Math.random = () => { throw new Error('게임 난수를 쓰지 않는다'); };
    try {
        for (let floor = 1; floor <= 120; floor += 1) {
            const player = diver(floor - 1);
            assert.equal(getAbyssFloor(player), floor);
            const { map } = getAbyssRoom(player);
            assert.equal(map === ABYSS_BOSS_ROOM, BALANCE.ABYSS_BOSS_FLOORS.includes(floor), `${floor}층`);
            assert.notEqual(getAbyssRoom(diver(floor)).map, map, `${floor}층 → ${floor + 1}층`);
        }
    } finally { Math.random = original; }
});

test('서는 때: 켠 플레이어의 심연에서만이다 — 다른 지역 · 전투 중에는 없다', () => {
    const base = { player: diver(), gameState: GS.IDLE, hasRoad: false, covered: false };
    assert.equal(getWorldShellKind(base), 'abyss');
    assert.equal(getWorldShellKind({ ...base, gameState: GS.MOVING }), 'abyss');
    assert.equal(getWorldShellKind({ ...base, gameState: GS.EVENT_PENDING }), 'abyss');
    for (const other of [
        { covered: true }, { gameState: GS.COMBAT }, { player: diver(0, { settings: { worldShell: false } }) }, { player: diver(0, { loc: '고요한 숲' }) },
    ]) assert.equal(getWorldShellKind({ ...base, ...other }), null, JSON.stringify(Object.keys(other)));
    const offer = [{ id: 'x', name: '유물' }];
    assert.equal(getPedestalRelics('abyss', diver(), offer), offer);
});

test('길 잃은 여행: 어느 층이든 같은 방이고, 심연의 색 · 이름 · 층을 말하지 않는다', () => {
    const blind = (floor) => diver(floor - 1, { challengeModifiers: ['blindMap'] });
    const rooms = new Set([1, 2, 7, BALANCE.ABYSS_BOSS_FLOORS[0]].map((floor) => getAbyssRoom(blind(floor))));
    assert.equal(rooms.size, 1);
    const [{ map }] = rooms;
    assert.notEqual(map.biome, 'abyss');
    assert.equal(getWorldShellKind({ player: blind(7), gameState: GS.IDLE, hasRoad: false, covered: false }), 'abyss');
    const html = renderAbyss(blind(7));
    assert.ok(!html.includes(CONSTANTS.ABYSS_MAP_NAME));
    assert.ok(!html.includes(MSG.WORLD_ABYSS_FLOOR(7)));
    assert.ok(html.includes(MSG.BLIND_MAP_LOCATION));
});

test('행동: 탐험은 층을 적은 금빛 단추 하나이고, 지도 · 가방이 함께 있다', () => {
    const html = renderAbyss(diver(6));
    assert.match(html, /data-abyss-floor="7"/u);
    assert.equal((html.match(/data-variant="primary"/gu) ?? []).length, 1);
    assert.match(html, /data-testid="control-explore"/u);
    assert.ok(html.includes(MSG.WORLD_ABYSS_FLOOR(7)));
    for (const id of ['world-map', 'control-open-bag', 'world-hud']) assert.match(html, new RegExp(`data-testid="${id}"`, 'u'), id);
});
