// 2026-12 걷는 마을 화면(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.2) — 넓은 지도 화면을 켠 휴대폰에서 시작의 마을은 걸어 다니는 마을이고,
// 시설은 건물이다. 표시만 바꾼다: 마을 조작판의 행동은 문 앞의 금빛 단추나 지도 묶음에 모두 있고, 끄면 지금 화면 그대로다.
// 걷기 · 문 앞 · 말은 tests/town-map-walk.test.js가, 실제 화면의 자리 · 겹침은 e2e가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import ControlPanel from '../src/components/ControlPanel.tsx';
import MobileGameLayout from '../src/components/app/MobileGameLayout.tsx';
import WorldTownActions from '../src/components/world/WorldTownActions.tsx';
import WorldTownMenu from '../src/components/world/WorldTownMenu.tsx';
import { buildControlButtons } from '../src/components/control/controlButtons.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { getRestCost } from '../src/utils/expeditionReturnFlow.ts';
import { getWorldShellKind } from '../src/utils/worldShell.ts';
import { getWorldTownContext, getWorldTownView } from '../src/utils/worldTownActions.ts';
import { makePlayerFixture, renderStatic, sliceElementByTestId } from './helpers/render.ts';

const LOC = '시작의 마을';
const NOW = new Date('2026-12-27T03:00:00Z');
const noop = () => undefined;
const ACTIONS = new Proxy({ leaderboard: [] }, { get: (own, key) => own[key] ?? noop });
const GRAVE = [{ loc: LOC, gold: 10, items: [] }];
const [QUEST] = DB.QUESTS.filter((entry) => entry.goal > 1 && entry.minLv <= 12);

const makePlayer = (overrides = {}) => makePlayerFixture({
    name: '걷는 사람', loc: LOC, level: 12, hp: 80, maxHp: 120, mp: 30, maxMp: 40, gold: 4321, settings: { worldShell: true }, ...overrides,
});
const viewOf = (player, { grave = null, gameState = GS.IDLE } = {}) => getWorldTownView({ player, stats: null, grave, gameState, now: NOW });
const buttonIds = (html) => new Set([...html.matchAll(/<button[^>]*data-testid="([^"]+)"/gu)].map((match) => match[1]));
const FACILITY_BUTTONS = buildControlButtons({ actions: ACTIONS, setGameState: noop, onOpenMirror: noop, onOpenCrystalExchange: noop, onOpenDailyTrial: noop, onOpenArchiveConsole: noop, showGraveRecovery: true }).safeZoneButtons;

const renderLayout = (player, gameState, props = {}, logs = []) => renderStatic(createElement(MobileGameLayout, {
    engine: {
        gameState, player, uid: 'u', grave: null, sideTab: 'inventory', actions: ACTIONS, quickSlots: [], syncStatus: 'idle', presentationEpoch: 0,
        isAiThinking: false, logs, handleCommand: noop, enemy: null, shopItems: [], currentEvent: null,
    },
    fullStats: null, isPanelFocusState: false, mobileArchiveDockVisible: false, handleQuickSlotUse: noop, damageFlash: false, healFlash: false,
    mobileConsoleMode: 'log', setMobileConsoleMode: noop, onOpenMirror: noop, onOpenCrystalExchange: noop, onOpenDailyTrial: noop, ...props,
}));

/** 마을 화면에서 닿는 단추 전부 — 처음 화면과, 지도 묶음을 연 화면 */
const reachableIds = (player, options = {}) => {
    const view = viewOf(player, options);
    const facilities = view.facilities.map(({ id }) => FACILITY_BUTTONS.find(({ key }) => key === id));
    const menu = renderStatic(createElement(WorldTownMenu, { id: 'm', facilities, errands: view.errands, onOpenMap: noop, onAct: noop }));
    return new Set([...buttonIds(menu), ...buttonIds(renderLayout(player, GS.IDLE, { worldShell: 'town' }))]);
};

test('서는 때: 켠 플레이어가 휴대폰에서 안전지대를 보는 대기 · 이동 · 시설 상태뿐이다 — 게임 모드 · 지역 전수', () => {
    const player = makePlayer();
    const base = { player, gameState: GS.IDLE, hasRoad: false, covered: false };
    const facilities = [GS.SHOP, GS.QUEST_BOARD, GS.JOB_CHANGE, GS.CRAFTING];
    for (const gameState of Object.values(GS)) {
        assert.equal(getWorldShellKind({ ...base, gameState }), [GS.IDLE, GS.MOVING, ...facilities].includes(gameState) ? 'town' : null, gameState);
        // 떠돌이 행상인의 상점은 사냥 지역에서 열린다 — 시설 시트가 아니다
        if (facilities.includes(gameState)) assert.equal(getWorldShellKind({ ...base, hasRoad: true, gameState, player: { ...player, loc: '고요한 숲' } }), null, gameState);
    }
    // 안전지대는 모두 걸어 다니는 마을이다
    const walked = Object.keys(DB.MAPS).filter((loc) => getWorldShellKind({ ...base, player: { ...player, loc } }) === 'town');
    assert.deepEqual(walked, Object.keys(DB.MAPS).filter((loc) => DB.MAPS[loc].type === 'safe'));
    const off = [
        ['꺼짐', { player: { ...player, settings: { worldShell: false } } }], ['덮임', { covered: true }],
        ['플레이어 없음', { player: null }],
    ];
    for (const [name, change] of off) assert.equal(getWorldShellKind({ ...base, ...change }), null, name);
});

test('마을 조작판의 단추는 걷는 마을에서도 모두 닿는다', () => {
    const summary = { destination: '고요한 숲', battles: 3, explores: 5, expGained: 40 };
    const cases = [
        ['첫 여정', makePlayer({ level: 1, hp: 120, mp: 40 }), {}],
        ['지친 여정', makePlayer({ hp: 10 }), {}],
        ['보상을 받을 임무', makePlayer({ quests: [{ id: QUEST.id, progress: QUEST.goal }] }), {}],
        ['진행 중인 임무', makePlayer({ quests: [{ id: QUEST.id, progress: 0 }] }), {}],
        ['묘비 · 미룬 계승 · 지난 원정', makePlayer({ ascensionOfferDeferred: true, lastExpeditionSummary: summary }), { grave: GRAVE }],
        ['전직 뒤', makePlayer({ job: '전사' }), {}],
    ];
    // 같은 곳을 여는 이름 다른 단추 — 가방 정리는 가방 아이콘, '모험 기록'은 초상
    const same = { 'control-town-open-inventory': 'control-open-bag', 'mobile-console-open-archive': 'world-hud-portrait' };
    const seen = new Set();
    for (const [name, player, options] of cases) {
        const panel = renderStatic(createElement(ControlPanel, {
            gameState: GS.IDLE, player, enemy: null, actions: ACTIONS, setGameState: noop, shopItems: [], grave: options.grave ?? null, isAiThinking: false, currentEvent: null,
            stats: null, onOpenArchiveConsole: noop, onOpenMirror: noop, onOpenCrystalExchange: noop, onOpenDailyTrial: noop,
        }));
        const needed = [...buttonIds(panel)].map((id) => same[id] ?? id);
        assert.ok(needed.includes('control-move') && needed.includes('control-market'), `${name}: 조작판이 비면 이 계약은 공허하다`);
        needed.forEach((id) => seen.add(id));
        const reachable = reachableIds(player, options);
        assert.deepEqual(needed.filter((id) => !reachable.has(id)), [], name);
    }
    for (const id of ['control-recover', 'control-reopen-ascension', 'control-last-expedition', 'control-claim-quest-reward', 'control-expedition-start', 'control-daily-trial']) {
        assert.ok(seen.has(id), `${id}: 이 단추가 뜨는 상태를 실제로 돌았다`);
    }
});

test('금빛 단추: 문 앞에서는 그 시설, 받을 보상이 있는 게시판은 보상, 남쪽 길 끝은 떠나기다', () => {
    const player = makePlayer({ job: '전사' });
    const view = viewOf(player);
    assert.equal(getWorldTownContext(view, null), null, '아무 데도 아니면 없다');
    for (const { id, testId } of view.facilities) {
        const context = getWorldTownContext(view, id);
        assert.deepEqual([context.id, context.testId], [id, testId]);
    }
    assert.equal(view.facilities.length, 8);
    assert.equal(getWorldTownContext(view, 'leave').testId, 'control-move');
    assert.equal(getWorldTownContext(view, 'story'), null, '기다리는 이야기가 없으면 돌문은 말만 한다');
    assert.equal(getWorldTownContext(view, 'rest').sublabel, MSG.WORLD_TOWN_REST_COST(getRestCost(player)));

    const claimable = viewOf(makePlayer({ quests: [{ id: QUEST.id, progress: QUEST.goal }] }));
    assert.equal(getWorldTownContext(claimable, 'quests').id, 'claim');
    assert.equal(claimable.claimQuestId, QUEST.id);
    assert.equal(claimable.facilityStates.quests.badge, 1);

    const lost = viewOf(makePlayer({ ascensionOfferDeferred: true }), { grave: GRAVE });
    assert.equal(getWorldTownContext(lost, null).id, 'grave');
    assert.equal(getWorldTownContext(lost, 'market').id, 'market', '문 앞에서는 그 시설이 먼저다');
    assert.equal(getWorldTownContext(viewOf(makePlayer({ ascensionOfferDeferred: true })), null).id, 'ascension');
});

test('첫 전직 전에는 시련이 없고, 나머지 시설은 늘 열린다', () => {
    const before = viewOf(makePlayer({ job: '모험가', level: 1 }));
    assert.equal(before.facilityStates.trial, undefined);
    assert.equal(before.facilities.length, 7);
    for (const [id, state] of Object.entries(before.facilityStates)) assert.equal(state.available, true, id);
});

test('금빛 단추는 하나이고 그 시설의 그림 · 둘째 줄을 든다', () => {
    const view = viewOf(makePlayer());
    const render = (near) => renderStatic(createElement(WorldTownActions, {
        view, context: getWorldTownContext(view, near), facilityButtons: FACILITY_BUTTONS, onAct: noop, onOpenMap: noop, onOpenBag: noop,
    }));
    assert.doesNotMatch(render(null), /data-variant="primary"/);
    for (const near of [...view.facilities.map(({ id }) => id), 'leave']) {
        const html = render(near);
        assert.equal([...html.matchAll(/data-variant="primary"/gu)].length, 1, near);
        assert.match(html.match(new RegExp(`<button[^>]*data-world-context="${near}".*?</button>`, 'su'))[0], /<svg/, `${near}: 그림`);
    }
});

test('화면: 늘 보이는 단추는 둘이고, 조작판 · 상태 표시줄 없이 마을이 화면 전체에 선다', () => {
    const html = renderLayout(makePlayer(), GS.IDLE, { worldShell: 'town' });
    assert.match(html, /data-testid="world-shell" data-world-mode="town"/);
    assert.match(html, /data-testid="town-world"/);
    assert.equal([...html.matchAll(/data-world-command="/gu)].length, 2);
    assert.ok([...html.matchAll(/data-variant="primary"/gu)].length <= 1);
    assert.doesNotMatch(html, /data-testid="town-stage"|data-testid="control-town-quick-actions"|data-testid="field-map-chests"/);
    assert.match(html, /data-testid="log-sheet-open"/, "'지난 소식' 단추");
});

test('이야기 카드는 마을 무대와 같은 카드이고, 이동 중에는 갈림길 카드가 아래 시트로 온다', () => {
    const story = [{ id: 's1', type: 'story', text: '숲에서 오래된 지팡이를 보았다는 말이 있다.' }];
    const shell = sliceElementByTestId(renderLayout(makePlayer(), GS.IDLE, { worldShell: 'town' }, story), 'town-story-card');
    assert.equal(shell, sliceElementByTestId(renderLayout(makePlayer(), GS.IDLE, {}, story), 'town-story-card'));
    assert.ok(shell.includes(story[0].text));

    const moving = renderLayout(makePlayer(), GS.MOVING, { worldShell: 'town' });
    assert.match(moving, /data-testid="world-shell" data-world-mode="route"/);
    assert.match(sliceElementByTestId(moving, 'world-route-sheet'), /ae-route-board/);
    assert.match(moving, /<section[^>]*data-testid="town-world"[^>]*inert=""/);
    assert.doesNotMatch(moving, /data-world-command="/);
});

test('시설: 마을이 뒤에 남은 채 같은 화면이 시트로 열리고, 금빛 단추 · 빠른 칸 · 목표 줄은 비킨다', () => {
    const player = makePlayer({ quests: [{ id: QUEST.id, progress: 0 }] });
    const panels = [[GS.SHOP, 'shop-panel'], [GS.QUEST_BOARD, 'quest-board-panel'], [GS.JOB_CHANGE, 'job-change-panel'], [GS.CRAFTING, 'crafting-panel']];
    const potion = { id: 'p1', name: '하급 체력 물약', type: 'hp', val: 50 };
    for (const [gameState, panelId] of panels) {
        const props = { worldShell: 'town', isPanelFocusState: true };
        const html = renderLayout(player, gameState, props);
        assert.match(html, /data-testid="world-shell" data-world-mode="facility"/);
        assert.match(html, /<section[^>]*data-testid="town-world"[^>]*inert=""/, `${panelId}: 마을은 보기만 한다`);
        const sheet = sliceElementByTestId(html, 'world-facility-sheet');
        const before = sliceElementByTestId(renderLayout(player, gameState, { isPanelFocusState: true }), panelId);
        assert.ok(before.length > 200, `${panelId}: 비교할 화면이 비면 이 계약은 공허하다`);
        assert.equal(sliceElementByTestId(sheet, panelId), before, `${panelId}: 시설 화면은 그대로다`);
        assert.equal([...html.matchAll(new RegExp(`data-testid="${panelId}"`, 'gu'))].length, 1, `${panelId}: 두 번 그리지 않는다`);
        assert.doesNotMatch(html, /data-world-command="|data-world-context="|data-testid="world-goal"/);
        assert.ok(html.includes('data-testid="world-hud-gold"'), '골드는 남는다');
    }
    const withSlots = (gameState, isPanelFocusState) => renderStatic(createElement(MobileGameLayout, {
        engine: {
            gameState, player: { ...player, inv: [potion] }, uid: 'u', grave: null, sideTab: 'inventory', actions: ACTIONS, quickSlots: [potion, null, null], syncStatus: 'idle',
            presentationEpoch: 0, isAiThinking: false, logs: [], handleCommand: noop, enemy: null, shopItems: [], currentEvent: null,
        },
        fullStats: null, isPanelFocusState, mobileArchiveDockVisible: false, handleQuickSlotUse: noop, damageFlash: false, healFlash: false,
        mobileConsoleMode: 'log', setMobileConsoleMode: noop, onOpenMirror: noop, onOpenCrystalExchange: noop, onOpenDailyTrial: noop, worldShell: 'town',
    }));
    assert.match(withSlots(GS.IDLE, false), /data-testid="quick-slot-0"/);
    assert.doesNotMatch(withSlots(GS.SHOP, true), /data-testid="quick-slot-0"/);
});

test('끄면 지금 마을 화면과 글자 하나 다르지 않다', () => {
    const player = makePlayer({ settings: { worldShell: false } });
    for (const gameState of [GS.IDLE, GS.MOVING]) {
        const off = renderLayout(player, gameState);
        assert.equal(renderLayout(player, gameState, { worldShell: null }), off);
        assert.doesNotMatch(off, /world-|is-world|ae-world/, gameState);
        assert.match(off, /data-testid="town-stage"/);
    }
});
