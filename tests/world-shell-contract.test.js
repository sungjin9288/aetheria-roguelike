// 2026-12 넓은 지도 화면(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.1 · §6, 1단계 화면 틀) — 사냥 지역의 길 지도가 화면 전체를 쓰고
// 상태 표시줄 · 조작판 대신 작은 표시와 아이콘 몇 개만 그 위에 뜬다. 표시만 바꾼다: 설정을 켜지 않으면 화면이 그대로이고, 켜도 원정 조작판의
// 행동은 하나도 사라지지 않는다. 자리 · 크기 · 겹침은 e2e(world-shell.spec.ts)가 실제 화면으로 잰다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import ControlPanel from '../src/components/ControlPanel.tsx';
import MobileGameLayout from '../src/components/app/MobileGameLayout.tsx';
import { FieldMapContext } from '../src/components/field/fieldMapContext.ts';
import WorldActions from '../src/components/world/WorldActions.tsx';
import { WorldAutoMenu, WorldMapMenu } from '../src/components/world/WorldMenus.tsx';
import WorldShell from '../src/components/world/WorldShell.tsx';
import SystemTab from '../src/components/tabs/SystemTab.tsx';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { RELICS } from '../src/data/relics.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { planNodeChestRoute } from '../src/systems/fieldNodeWalk.ts';
import { FIELD_ROAD_NODE_HALF_PX, FIELD_ROAD_OVERLAY_GAP_PX, generateFieldRoad, getFieldRoadFocusY } from '../src/systems/fieldRoad.ts';
import { openFieldRoad } from '../src/systems/fieldRoadExits.ts';
import { TALL_PROP_KINDS, buildFieldRoadTilemap } from '../src/utils/fieldRoadScene.ts';
import { getFieldAutoLockText } from '../src/utils/fieldAuto.ts';
import { isWorldShellEnabled } from '../src/utils/playerSettings.ts';
import { getScoutAvailability } from '../src/utils/scoutEvents.ts';
import { getWorldFieldActions, isEncounterAhead } from '../src/utils/worldContextAction.ts';
import { WORLD_SKIRT_BOTTOM_ROWS, WORLD_SKIRT_TOP_ROWS, extendRoadTilemap, getWorldRoadMaxTop } from '../src/utils/worldRoadScene.ts';
import { getWorldShellKind } from '../src/utils/worldShell.ts';
import { makePlayerFixture, renderStatic, sliceElementByTestId } from './helpers/render.ts';

const LOC = '고요한 숲';
const noop = () => undefined;
const ACTIONS = new Proxy({}, { get: () => noop });

const makePlayer = (overrides = {}) => {
    const player = makePlayerFixture({ name: '걷는 사람', loc: LOC, level: 12, hp: 80, maxHp: 120, mp: 30, maxMp: 40, gold: 4321, ...overrides });
    player.stats = { ...player.stats, firstChestRelic: true, ...(overrides.stats ?? {}) };
    return { ...player, fieldMap: overrides.fieldMap ?? createFieldMapState(player, player.loc) };
};

const AUTO_READY = { resumable: false, left: 5, total: 5, cost: null, lock: null, running: false, canStart: true };

const makeControl = (player, overrides = {}) => {
    const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc]);
    return {
        active: true, canWalk: true, interrupted: false,
        auto: { ...AUTO_READY, lock: 'uncleared', canStart: false },
        autoWalk: { unlocked: false, running: false, canStart: false },
        startAuto: noop, stopAuto: noop, startAutoWalk: noop, stopAutoWalk: noop,
        ...overrides,
        node: {
            field: player.fieldMap, layout, road: openFieldRoad(generateFieldRoad(layout), layout), tile: null, target: null, seasonActive: false, stepMs: 180,
            walkTo: noop, chooseSummit: noop, drive: noop, release: noop, ...(overrides.node ?? {}),
        },
    };
};

const renderShell = (player, { control = makeControl(player), gameState = GS.IDLE, grave = null, sheet = null, event = null } = {}) => renderStatic(createElement(WorldShell, {
    player, stats: null, grave, gameState, actions: ACTIONS, fieldMap: control, node: control.node, epoch: 0, onOpenArchive: noop, sheet, event,
}));

const renderLayout = (player, gameState, props = {}) => renderStatic(createElement(
    FieldMapContext.Provider,
    { value: makeControl(player) },
    createElement(MobileGameLayout, {
        engine: {
            gameState, player, uid: 'u', grave: null, sideTab: 'inventory', actions: ACTIONS, quickSlots: [], syncStatus: 'idle', presentationEpoch: 0,
            isAiThinking: false, logs: [], handleCommand: noop, enemy: null, shopItems: [], currentEvent: null,
        },
        fullStats: null, isPanelFocusState: false, mobileArchiveDockVisible: false, handleQuickSlotUse: noop, damageFlash: false, healFlash: false,
        mobileConsoleMode: 'log', setMobileConsoleMode: noop, onOpenMirror: noop, onOpenCrystalExchange: noop, onOpenDailyTrial: noop, ...props,
    }),
));

/** 렌더된 단추의 이름표(`data-testid`) 전부 */
const buttonIds = (html) => new Set([...html.matchAll(/<button[^>]*data-testid="([^"]+)"/gu)].map((match) => match[1]));

test('설정: 기본은 켬이고 끈 경우(false)만 끔이다', () => {
    assert.equal(isWorldShellEnabled(null), true);
    assert.equal(isWorldShellEnabled(makePlayerFixture()), true);
    for (const value of [undefined, true, null, 1, 'true']) assert.equal(isWorldShellEnabled({ settings: { worldShell: value } }), true, String(value));
    assert.equal(isWorldShellEnabled({ settings: { worldShell: false } }), false);

    const actions = { leaderboard: [], isAdmin: () => false, setWorldShellEnabled: noop };
    const runtime = { viewport: 'mobile', gameState: 'idle', syncStatus: 'synced', isAiThinking: false };
    for (const worldShell of [undefined, true, false]) {
        const html = renderStatic(createElement(SystemTab, { player: makePlayerFixture({ name: '걷는 사람', settings: { worldShell } }), actions, stats: null, runtime }));
        const pressed = (side) => html.match(new RegExp(`<button[^>]*data-testid="world-shell-settings-${side}"[^>]*>`))[0].includes('aria-pressed="true"');
        assert.deepEqual([pressed('on'), pressed('off')], worldShell === false ? [false, true] : [true, false]);
    }
});

test('서는 때: 켠 플레이어가 휴대폰에서 길 지도를 보는 대기 · 이동 상태뿐이다 — 게임 모드 전수', () => {
    const player = makePlayerFixture({ loc: LOC, settings: { worldShell: true } });
    const base = { player, gameState: GS.IDLE, hasRoad: true, covered: false };
    for (const gameState of Object.values(GS)) {
        // 사건 · 행상인의 가게는 tests/world-event-contract.test.js가 잡는다 — 사건 없이 그 모드뿐이면 지도 위에 열 것이 없다
        assert.equal(getWorldShellKind({ ...base, gameState }), [GS.IDLE, GS.MOVING, GS.EVENT_PENDING].includes(gameState) ? 'field' : null, gameState);
    }
    const off = [
        ['꺼짐', { player: { ...player, settings: { worldShell: false } } }], ['길 지도 없음', { hasRoad: false }], ['덮임', { covered: true }],
        ['플레이어 없음', { player: null }],
    ];
    for (const [name, change] of off) assert.equal(getWorldShellKind({ ...base, ...change }), null, name);
    // 오늘의 시련도 같은 틀이다 — 무엇이 남는지는 tests/daily-trial-surface-contract.test.js가 잡는다
    assert.equal(getWorldShellKind({ ...base, player: { ...player, trialRun: { map: 1 } } }), 'field');
});

test('오늘의 시련의 상황 단추는 마지막 지도의 문뿐이다 — 정찰 · 묘비 · 계승 · 다시 오르기는 묶음에도 없다', () => {
    const scout = { available: true, isFree: true, cost: 0, remainingFree: 2, reason: null };
    const all = { hasGrave: true, encounterAhead: true, scout, ascensionDeferred: true, busy: false, trial: true };
    assert.deepEqual(getWorldFieldActions({ ...all, summit: null }), { context: null, menu: [] });
    assert.deepEqual(getWorldFieldActions({ ...all, summit: { doorBoss: null, standing: true } }), { context: null, menu: [] });
    for (const standing of [true, false]) {
        const { context, menu } = getWorldFieldActions({ ...all, summit: { doorBoss: '마왕', standing } });
        assert.deepEqual([context?.id, menu], ['door', []], '마당에서 내려와 있어도 문은 단추로 남는다');
    }
    assert.equal(getWorldFieldActions({ ...all, summit: { doorBoss: '마왕', standing: true }, busy: true }).context, null);
});

test('상황 단추: 묘비 → 눈앞의 조우를 살피는 정찰 → 계승 순서로 하나이고, 할 일이 없거나 바쁘면 없다', () => {
    const scout = { available: true, isFree: true, cost: 0, remainingFree: 2, reason: null };
    const idle = { hasGrave: false, encounterAhead: false, scout, ascensionDeferred: false, summit: null, busy: false };
    const pick = (change) => getWorldFieldActions({ ...idle, ...change }).context?.id ?? null;
    assert.equal(pick({}), null);
    assert.equal(pick({ encounterAhead: true }), 'scout');
    assert.equal(pick({ encounterAhead: true, scout: { ...scout, available: false, reason: '골드가 모자랍니다' } }), null, '할 수 없는 정찰은 금빛이 아니다');
    assert.equal(pick({ ascensionDeferred: true }), 'ascension');
    assert.equal(pick({ ascensionDeferred: true, encounterAhead: true }), 'scout');
    assert.equal(pick({ hasGrave: true, ascensionDeferred: true, encounterAhead: true }), 'grave');
    assert.equal(pick({ hasGrave: true, encounterAhead: true, busy: true }), null);
    // 꼭대기 마당 — 열린 돌문 앞이면 문이 먼저이고, 마당에서 걸어 내려오면 묶음으로 간다. 다시 오르기는 언제나 묶음이다
    const summit = { doorBoss: '용암 거인', standing: true };
    assert.equal(pick({ summit, hasGrave: true }), 'door');
    assert.equal(pick({ summit: { ...summit, standing: false }, hasGrave: true }), 'grave');
    assert.equal(pick({ summit: { ...summit, doorBoss: null } }), null);

    // 앞의 노드가 조우로 보이고, 노드에 서 있을 때만
    const next = (kind) => [{ state: 'next', kind }, { state: 'ahead', kind: 'encounter' }];
    assert.equal(isEncounterAhead(next('encounter'), true), true);
    assert.equal(isEncounterAhead(next('encounter'), false), false, '노드 사이를 걷는 중');
    for (const kind of ['fog', 'chest', 'path', 'summit']) assert.equal(isEncounterAhead(next(kind), true), false, kind);
});

test('상황 단추: 어느 조합에서도 행동이 사라지지 않는다 — 금빛 단추 아니면 지도 묶음, 두 번 나오지도 않는다', () => {
    const flags = [false, true];
    let checked = 0;
    const summits = [null, { doorBoss: null, standing: true }, { doorBoss: '용암 거인', standing: true }, { doorBoss: '용암 거인', standing: false }];
    for (const summit of summits) for (const hasGrave of flags) for (const encounterAhead of flags) for (const ascensionDeferred of flags) for (const busy of flags) for (const available of flags) {
        const scout = { available, isFree: false, cost: 120, remainingFree: 0, reason: available ? null : '골드가 모자랍니다' };
        const { context, menu } = getWorldFieldActions({ hasGrave, encounterAhead, scout, ascensionDeferred, summit, busy });
        const ids = [...(context ? [context.id] : []), ...menu.map((action) => action.id)];
        const expected = ['scout', ...(hasGrave ? ['grave'] : []), ...(ascensionDeferred ? ['ascension'] : []), ...(summit ? ['reclimb'] : []), ...(summit?.doorBoss ? ['door'] : [])];
        assert.deepEqual([...ids].sort(), [...expected].sort());
        const scoutAction = [context, ...menu].find((action) => action?.id === 'scout');
        assert.equal(scoutAction.blockedText, scout.reason);
        assert.equal(scoutAction.sublabel, MSG.SCOUT_ACTION_COST_LABEL(120));
        checked += 1;
    }
    assert.equal(checked, 128);
});

test('원정 조작판의 단추는 넓은 지도 화면에서도 모두 닿는다 — 자동 진행 · 묘비 · 미룬 계승까지', () => {
    const grave = [{ loc: LOC, gold: 10, items: [] }];
    const cases = [
        ['첫 여정', makePlayer(), {}],
        ['자동 탐험 · 자동 걷기 준비', makePlayer(), { auto: AUTO_READY, autoWalk: { unlocked: true, running: false, canStart: true } }],
        ['자동 탐험 중', makePlayer(), { canWalk: false, auto: { ...AUTO_READY, running: true }, autoWalk: { unlocked: true, running: false, canStart: false } }],
        ['자동 걷기 중', makePlayer(), { canWalk: false, auto: AUTO_READY, autoWalk: { unlocked: true, running: true, canStart: false } }],
        ['계승을 미룬 여정', makePlayer({ ascensionOfferDeferred: true }), {}],
    ];
    for (const [name, player, change] of cases) {
        const control = makeControl(player, change);
        const panel = renderStatic(createElement(FieldMapContext.Provider, { value: control }, createElement(ControlPanel, {
            gameState: GS.IDLE, player, enemy: null, actions: ACTIONS, setGameState: noop, shopItems: [], grave, isAiThinking: false, currentEvent: null,
            stats: null, onOpenArchiveConsole: noop,
        })));
        const needed = buttonIds(panel);
        // 잠긴 자동 탐험의 자물쇠 단추는 이유를 펴는 단추다 — 넓은 지도 화면의 묶음은 이유를 바로 보인다
        needed.delete('field-auto-locked');
        assert.ok(needed.has('control-move') && needed.has('control-scout') && needed.has('control-recover'), `${name}: 조작판이 비면 이 계약은 공허하다`);

        const shell = renderShell(player, { control, grave });
        const fieldActions = getWorldFieldActions({
            hasGrave: true, encounterAhead: false, scout: getScoutAvailability(player, DB.MAPS[LOC], true), ascensionDeferred: player.ascensionOfferDeferred === true, summit: null, busy: !control.canWalk,
        });
        const map = renderStatic(createElement(WorldMapMenu, { id: 'm', onOpenMap: noop, onLeave: noop, actions: fieldActions.menu, onAct: noop }));
        const auto = control.auto.running || control.autoWalk.running ? '' : renderStatic(createElement(WorldAutoMenu, { id: 'a', control, onStart: noop }));
        const reachable = new Set([...buttonIds(shell), ...buttonIds(map), ...buttonIds(auto)]);
        assert.deepEqual([...needed].filter((id) => !reachable.has(id)), [], name);
        if (control.auto.lock) assert.ok(auto.includes(getFieldAutoLockText(control.auto.lock, control.auto.cost)), '잠긴 이유');
    }
});

test('지도 묶음: 할 수 없는 행동은 이유와 함께 꺼져 있고, 정찰은 값을 말한다', () => {
    const blocked = getWorldFieldActions({
        hasGrave: false, encounterAhead: true, ascensionDeferred: false, summit: null, busy: false,
        scout: { available: false, isFree: false, cost: 120, remainingFree: 0, reason: MSG.SCOUT_GOLD_INSUFFICIENT(120) },
    });
    const html = renderStatic(createElement(WorldMapMenu, { id: 'm', onOpenMap: noop, onLeave: noop, actions: blocked.menu, onAct: noop }));
    assert.match(html, /<button[^>]*disabled=""[^>]*data-testid="control-scout"|<button[^>]*data-testid="control-scout"[^>]*disabled=""/);
    assert.ok(html.includes(MSG.SCOUT_GOLD_INSUFFICIENT(120)));
    const free = getWorldFieldActions({
        hasGrave: false, encounterAhead: false, ascensionDeferred: false, summit: null, busy: false, scout: { available: true, isFree: true, cost: 0, remainingFree: 2, reason: null },
    });
    assert.ok(renderStatic(createElement(WorldMapMenu, { id: 'm', onOpenMap: noop, onLeave: noop, actions: free.menu, onAct: noop })).includes(MSG.SCOUT_ACTION_FREE_LABEL(2)));
});

test('화면: 늘 보이는 명령 단추는 셋이고 금빛 단추는 많아야 하나다', () => {
    const player = makePlayer();
    for (const [name, html] of [
        ['대기', renderShell(player)],
        ['묘비', renderShell(player, { grave: [{ loc: LOC, gold: 10, items: [] }] })],
        ['자동 걷기', renderShell(player, { control: makeControl(player, { canWalk: false, autoWalk: { unlocked: true, running: true, canStart: false } }) })],
    ]) {
        assert.equal([...html.matchAll(/data-world-command="/gu)].length, 3, name);
        assert.ok([...html.matchAll(/data-variant="primary"/gu)].length <= 1, name);
        assert.doesNotMatch(html, /data-testid="control-field-actions"/, name);
    }
    assert.match(renderShell(player, { grave: [{ loc: LOC, gold: 10, items: [] }] }), /<button[^>]*data-world-context="grave"[^>]*data-variant="primary"/);
    const idleActions = renderStatic(createElement(WorldActions, {
        control: makeControl(player), actions: { context: null, menu: [] }, onAct: noop, onOpenMap: noop, onLeave: noop, onOpenBag: noop,
    }));
    assert.doesNotMatch(idleActions, /data-variant="primary"/, '할 일이 없으면 금빛 단추도 없다');
});

test('위 표시: 초상이 기록의 입구이고, 막대의 수치는 접혀 있어도 낭독기가 읽는다', () => {
    const player = makePlayer({ status: ['poison', 'curse'], killStreak: 4 });
    const html = renderShell(player);
    assert.match(html, new RegExp(`data-testid="world-hud-portrait"[^>]*aria-label="${MSG.STATUS_AVATAR_ARCHIVE_ARIA}"`));
    assert.equal(sliceElementByTestId(html, 'world-hud-level'), '12');
    assert.equal(sliceElementByTestId(html, 'status-location'), LOC);
    assert.equal(sliceElementByTestId(html, 'world-hud-gold'), '4321');
    for (const [kind, label, text] of [['life', MSG.SHELL_LIFE, '80/120'], ['will', MSG.SHELL_WILL, '30/40'], ['exp', MSG.WORLD_EXP, `0/${player.nextExp}`]]) {
        const tag = html.match(new RegExp(`<div[^>]*data-testid="world-vital-${kind}"[^>]*>`))?.[0] ?? '';
        assert.ok(tag.includes('role="meter"') && tag.includes(`aria-label="${label}"`) && tag.includes(`aria-valuetext="${text}"`), tag);
    }
    assert.match(html, /data-testid="world-vitals" data-open="false"/);
    assert.doesNotMatch(html, /data-testid="world-vitals-numbers"/, '수치는 누르거나 바뀔 때만 뜬다');

    const ailments = html.match(/<span[^>]*data-testid="status-debuff-chip"[^>]*>/)?.[0] ?? '';
    assert.ok(ailments.includes(MSG.STATUS_LABELS.poison) && ailments.includes(MSG.STATUS_LABELS.curse), ailments);
    assert.equal([...sliceElementByTestId(html, 'status-debuff-chip').matchAll(/<img /gu)].length, 2);
    assert.ok(sliceElementByTestId(html, 'world-kill-streak').includes(MSG.SHELL_KILL_STREAK(4)));
    assert.match(sliceElementByTestId(html, 'field-map-chests'), /0\/\d/);

    const blind = renderShell(makePlayer({ challengeModifiers: ['blindMap'] }));
    assert.ok(!sliceElementByTestId(blind, 'world-shell').includes(LOC), '길 잃은 여행이면 지역 이름이 어디에도 없다');
});

test('위 표시: 지금 목표는 원정 임무 카드와 같은 글이고, 다 한 임무는 보상 대기를 말한다', () => {
    const [quest] = DB.QUESTS.filter((entry) => entry.goal > 1 && entry.minLv <= 12);
    const withQuest = (progress) => makePlayer({ quests: [{ id: quest.id, progress }] });
    const active = sliceElementByTestId(renderShell(withQuest(1)), 'world-goal');
    assert.ok(active.includes(quest.title) && active.includes(`1/${quest.goal}`), active);
    const done = renderShell(withQuest(quest.goal));
    assert.match(done, /data-testid="world-goal" data-tracker-kind="claimable"/);
    assert.doesNotMatch(renderShell(makePlayer({ quests: [] })), /data-testid="world-goal"/);
});

test('꼭대기: 카드 대신 걸어 나가는 길의 이름표가 서고, 열린 돌문은 금빛 단추 하나다 — 마당의 고르기가 하나도 빠지지 않는다', () => {
    // 구역 보스가 있는 지역 — 들어갈 수 없는 이웃도 있다
    const loc = '용암 지대';
    const base = makePlayer({ loc, level: 36 });
    const layout = getFieldNodeLayout(base.fieldMap, DB.MAPS[loc]);
    const route = planNodeChestRoute(layout, layout.entrance);
    const player = { ...base, fieldMap: { ...base.fieldMap, pos: layout.summit, visited: [layout.entrance, ...route].sort((a, b) => a - b) } };
    const exitTags = (html) => [...html.matchAll(/<button[^>]*data-testid="field-summit-exit"[^>]*>/gu)].map(([tag]) => tag);
    // 새 전투(기본 켬)에서는 기다리는 지킴이가 묘비보다 먼저다 — 끈 플레이어는 묘비다
    for (const [gauge, forestSlice, first] of [[0, false, /data-testid="control-recover"/], [0, true, /data-testid="field-summit-guardian"/], [1, false, /data-testid="field-summit-door"/], [1, true, /data-testid="field-summit-door"/]]) {
        const at = { ...player, settings: { forestSlice }, stats: { ...player.stats, bossGauge: { [loc]: gauge } } };
        const html = renderShell(at, { grave: [{ loc, gold: 10, items: [] }] });
        assert.doesNotMatch(html, /data-testid="field-summit-card"|data-testid="field-door-chip"/);
        assert.match(html, /data-testid="field-summit-hint"/);
        assert.equal(html.includes('data-testid="field-road-door-glow"'), gauge === 1, '열린 돌문만 빛난다');
        const primary = [...html.matchAll(/<button[^>]*data-variant="primary"[^>]*>/gu)].map(([tag]) => tag);
        assert.equal(primary.length, 1);
        assert.match(primary[0], first);
        const exits = exitTags(html);
        assert.deepEqual(exits.map((tag) => /data-exit-to="([^"]+)"/.exec(tag)[1]), layout.exits);
        for (const tag of exits) assert.doesNotMatch(tag, /disabled=""/, '막힌 길도 걸어가 까닭을 들을 수 있다');
        for (const tag of exits.filter((entry) => entry.includes('data-exit-blocked'))) assert.match(tag, /aria-label="[^"]+ — [^"]+"/);
    }
    // 마당에 오르기 전에는 이름만 보인다
    for (const tag of exitTags(renderShell(base))) assert.match(tag, /disabled=""/);
});

test('이동할 곳을 고르는 동안: 지도는 보기만 하고 갈림길 카드가 아래 시트로 온다', () => {
    const player = makePlayer({ settings: { worldShell: true } });
    const html = renderLayout(player, GS.MOVING, { worldShell: 'field' });
    assert.match(html, /data-testid="world-shell" data-world-mode="route"/);
    assert.match(html, /<div inert=""[^>]*class="ae-world-map"/);
    const sheet = sliceElementByTestId(html, 'world-route-sheet');
    assert.match(sheet, /ae-route-board/);
    assert.doesNotMatch(html, /data-world-command="/);
});

test('유물을 고르는 동안: 지도는 보기만 하고 명령 단추가 없다 — 걷던 화면이 뒤에 남는다', () => {
    const html = renderLayout(makePlayer({ settings: { worldShell: true } }), GS.IDLE, { worldShell: 'field', worldRelics: RELICS.slice(0, 3) });
    assert.match(html, /data-testid="world-shell" data-world-mode="relic"/);
    assert.match(html, /<div inert=""[^>]*class="ae-world-map"/);
    assert.match(html, /data-testid="field-road-hero"/);
    assert.doesNotMatch(html, /data-world-command="|data-testid="world-route-sheet"/);
});

test('배치: 켜면 지도가 틀째로 서고 조작판이 없으며 기록 띠는 남는다 — 끄면 지금 화면과 글자 하나 다르지 않다', () => {
    const player = makePlayer({ settings: { worldShell: true } });
    const on = renderLayout(player, GS.IDLE, { worldShell: 'field' });
    assert.match(on, /data-testid="world-shell"/);
    assert.match(on, /data-testid="log-sheet-open"/, "'지난 소식' 단추");
    assert.doesNotMatch(on, /data-testid="control-field-actions"/);
    assert.match(on, /class="ae-field-map ae-road-map[^"]*is-world/);

    const before = makePlayer({ fieldMap: player.fieldMap });
    for (const gameState of [GS.IDLE, GS.MOVING]) {
        const off = renderLayout({ ...before, settings: { worldShell: false } }, gameState);
        assert.equal(renderLayout({ ...before, settings: { worldShell: false } }, gameState, { worldShell: null }), off);
        assert.doesNotMatch(off, /world-|is-world|ae-world/, gameState);
        assert.match(off, /class="ae-field-map ae-road-map[^"]*rounded-ae-lg/);
    }
});

test('바깥 땅: 지도 칸은 그대로 옮겨지고, 들어오는 길은 끝까지 이어지며, 길 아래에는 키 큰 나무가 서지 않는다 — 지도 지역 전부', () => {
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const field = createFieldMapState(makePlayerFixture({ loc }), loc);
        const tilemap = buildFieldRoadTilemap(generateFieldRoad(getFieldNodeLayout(field, DB.MAPS[loc])));
        const before = structuredClone(tilemap);
        const wide = extendRoadTilemap(tilemap);
        const { width } = tilemap;
        const shift = WORLD_SKIRT_TOP_ROWS * width;
        assert.deepEqual(tilemap, before, `${loc}: 원래 지도를 고치지 않는다`);
        assert.equal(extendRoadTilemap(tilemap), wide, '같은 지도면 같은 객체(바닥 층 캐시의 열쇠)');
        assert.equal(wide.height, tilemap.height + WORLD_SKIRT_TOP_ROWS + WORLD_SKIRT_BOTTOM_ROWS);
        assert.deepEqual(wide.ground.slice(shift, shift + tilemap.ground.length), tilemap.ground);
        assert.deepEqual(wide.nodeCells, tilemap.nodeCells.map((cell) => cell + shift));

        const entries = tilemap.ground.slice(-width).flatMap((kind, col) => (kind === 'grass' ? [] : [col]));
        assert.ok(entries.length > 0, `${loc}: 들어오는 길`);
        for (const col of entries) for (let row = tilemap.height + WORLD_SKIRT_TOP_ROWS; row < wide.height; row += 1) assert.equal(wide.ground[row * width + col], 'path');

        for (const prop of wide.props.filter((entry) => entry.row < WORLD_SKIRT_TOP_ROWS || entry.row >= WORLD_SKIRT_TOP_ROWS + tilemap.height)) {
            const cell = prop.row * width + prop.col;
            assert.equal(wide.ground[cell], 'grass', `${loc}: 길 위에는 아무것도 서지 않는다`);
            if (TALL_PROP_KINDS.includes(prop.kind) && prop.row > 0) assert.equal(wide.ground[cell - width], 'grass', `${loc}: ${prop.kind}`);
        }
    }
});

test('초점: 입구에서 꼭대기까지 어디에 서든 주인공은 위 표시 아래 · 아래 단추(시트) 위에 있다', () => {
    const field = createFieldMapState(makePlayerFixture({ loc: LOC }), LOC);
    const road = generateFieldRoad(getFieldNodeLayout(field, DB.MAPS[LOC]));
    const tilePx = 48;
    const topInset = 120;
    // [화면 높이, 아래를 덮는 높이, 갈 곳을 비추는 중인가] — 아이콘 줄 · 갈림길 시트(60dvh 상한)
    const screens = [667, 844, 932].flatMap((viewHeight) => [[viewHeight, 132, true], [viewHeight, 156, true], [viewHeight, Math.min(viewHeight * 0.6, 480), false]]);
    for (const [viewHeight, covered, walking] of screens) {
        const bottomInset = covered + FIELD_ROAD_OVERLAY_GAP_PX;
        const maxTop = getWorldRoadMaxTop({ mapRows: road.height, tilePx, viewHeight, clearance: bottomInset + FIELD_ROAD_NODE_HALF_PX });
        for (const tile of new Set(road.nodeTiles)) {
            const y = (WORLD_SKIRT_TOP_ROWS + road.height - 1 - Math.floor(tile / road.width) + 0.5) * tilePx;
            const riseY = walking ? BALANCE.FIELD_ROAD_ROW_STRIDE * tilePx : 0;
            const top = Math.min(maxTop, getFieldRoadFocusY({ viewHeight, heroY: y, riseY, ratio: 0.62, topInset, bottomInset }));
            const screenY = y - top;
            const label = `높이 ${viewHeight} · 덮음 ${covered} · 칸 ${tile} → ${screenY}`;
            assert.ok(screenY - FIELD_ROAD_NODE_HALF_PX >= topInset, `위 표시 아래: ${label}`);
            assert.ok(screenY + FIELD_ROAD_NODE_HALF_PX <= viewHeight - covered, `아래 단추 위: ${label}`);
        }
        // 굴릴 수 있는 끝이 그림의 끝을 넘지 않는다
        assert.ok(maxTop + viewHeight <= (WORLD_SKIRT_TOP_ROWS + road.height + WORLD_SKIRT_BOTTOM_ROWS) * tilePx);
    }
});
