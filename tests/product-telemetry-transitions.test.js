import assert from 'node:assert/strict';
import test from 'node:test';

import { createProductEventCoordinator } from '../src/platform/productEventCoordinator.ts';
import {
    collectProductTelemetryTransitions,
    createProductTelemetrySnapshot,
} from '../src/hooks/useProductTelemetry.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { gameReducer, INITIAL_STATE } from '../src/reducers/gameReducer.ts';

const baseState = {
    bootStage: 'data',
    gameState: 'idle',
    enemy: null,
    currentEvent: null,
    combatTurn: 0,
    combatReceipt: null,
    player: {
        name: '',
        job: '모험가',
        level: 1,
        loc: '시작의 마을',
        stats: { kills: 0, bossKills: 0 },
        activeExpedition: null,
        lastExpeditionSummary: null,
    },
};

const snapshot = (patch = {}) => createProductTelemetrySnapshot({
    ...baseState,
    ...patch,
    player: { ...baseState.player, ...(patch.player || {}) },
});

test('accepted state transitions emit the ordered first-session funnel without PII payloads', () => {
    const ready = snapshot({ bootStage: 'ready' });
    const created = snapshot({ bootStage: 'ready', player: { name: '비공개 닉네임', job: '전사' } });
    const mission = snapshot({
        bootStage: 'ready', gameState: 'quest_board',
        player: { name: '비공개 닉네임', job: '전사' },
    });
    const moved = snapshot({
        bootStage: 'ready',
        player: {
            name: '비공개 닉네임', job: '전사', loc: '고요한 숲',
            activeExpedition: { id: 'exp-1', startedAt: 100, explores: 0 },
        },
    });
    const explored = snapshot({
        bootStage: 'ready', gameState: 'event', currentEvent: { id: 'private-event' },
        player: {
            name: '비공개 닉네임', job: '전사', loc: '고요한 숲',
            activeExpedition: { id: 'exp-1', startedAt: 100, explores: 1 },
        },
    });

    const emissions = [
        ...collectProductTelemetryTransitions(snapshot(), ready),
        ...collectProductTelemetryTransitions(ready, created),
        ...collectProductTelemetryTransitions(created, mission),
        ...collectProductTelemetryTransitions(mission, moved),
        ...collectProductTelemetryTransitions(moved, explored),
    ];
    assert.deepEqual(emissions.map(({ name, fields }) => [name, fields.outcome]), [
        ['boot', 'ready'],
        ['character_created', 'success'],
        ['mission_open', 'success'],
        ['first_action', 'mission_open'],
        ['move', 'success'],
        ['first_action', 'move'],
        ['explore', 'event'],
        ['first_action', 'explore'],
    ]);
    assert.equal(JSON.stringify(emissions).includes('비공개 닉네임'), false);
    assert.equal(JSON.stringify(emissions).includes('private-event'), false);
    assert.equal(JSON.stringify(emissions).includes('고요한 숲'), false);
});

test('combat and safe return use accepted receipt authority and reducer replay emits nothing', () => {
    const expeditionPlayer = {
        name: 'player', job: '전사',
        activeExpedition: { id: 'exp-2', startedAt: 200, explores: 1 },
    };
    const idle = snapshot({
        bootStage: 'ready',
        player: expeditionPlayer,
    });
    const combat = snapshot({
        bootStage: 'ready', gameState: 'combat', combatTurn: 0,
        enemy: { id: 'secret-enemy', isBoss: true },
        player: expeditionPlayer,
    });
    const victory = snapshot({
        bootStage: 'ready', gameState: 'idle',
        combatReceipt: { key: 'receipt-1', kind: 'victory' },
        player: { ...expeditionPlayer, stats: { kills: 1, bossKills: 1 } },
    });
    const returned = snapshot({
        bootStage: 'ready', gameState: 'idle',
        combatReceipt: { key: 'receipt-1', kind: 'victory' },
        player: {
            ...expeditionPlayer,
            stats: { kills: 1, bossKills: 1 },
            activeExpedition: null,
            lastExpeditionSummary: { id: 'exp-2', returnReason: 'safe_return' },
        },
    });

    assert.deepEqual(collectProductTelemetryTransitions(idle, combat).map((entry) => [entry.name, entry.fields.outcome]), [
        ['combat_start', 'boss'],
    ]);
    assert.deepEqual(collectProductTelemetryTransitions(combat, victory).map((entry) => [entry.name, entry.fields.outcome]), [
        ['combat_end', 'victory'],
    ]);
    assert.deepEqual(collectProductTelemetryTransitions(victory, returned).map((entry) => [entry.name, entry.fields.outcome]), [
        ['safe_expedition_return', 'success'],
    ]);
    assert.deepEqual(collectProductTelemetryTransitions(returned, returned), []);
});

test('coordinator dedupes StrictMode and repeated receipt emissions while preserving first action once', () => {
    const tracked = [];
    const coordinator = createProductEventCoordinator({
        track: (name, fields) => tracked.push([name, fields.outcome]),
    });
    const emissions = [
        { receipt: 'boot', name: 'boot', fields: { job: 'unknown', level: 1, outcome: 'ready' } },
        { receipt: 'boot', name: 'boot', fields: { job: 'unknown', level: 1, outcome: 'ready' } },
        { receipt: 'first-action', name: 'first_action', fields: { job: '전사', level: 1, outcome: 'move' } },
        { receipt: 'first-action', name: 'first_action', fields: { job: '전사', level: 1, outcome: 'explore' } },
    ];

    coordinator.trackAll(emissions);
    assert.deepEqual(tracked, [['boot', 'ready'], ['first_action', 'move']]);
});

// ── 복원은 행동이 아니다 ──
// 2026-12: 세이브를 불러온 렌더의 차이(이름 · 위치 · 탐험 수 · 원정 결산 · 전투)를 행동으로 세던 동안 앱을 켤 때마다
//   캐릭터 생성 · 이동 · 첫 행동 · 안전 귀환이 남았고, 세션당 한 번인 첫 행동 자리를 그 가짜 기록이 차지했다.
//   스냅샷을 손으로 만들지 않고 실제 `LOAD_DATA` 전이를 지난다.
const SAVED_PLAYER = {
    ...INITIAL_STATE.player,
    name: '비공개 닉네임',
    loc: '고요한 숲',
    activeExpedition: { id: 'exp-saved', startedAt: 100, explores: 3 },
    lastExpeditionSummary: { id: 'exp-before', returnReason: 'safe_return' },
};

const load = (state, payload = {}) => gameReducer(state, {
    type: AT.LOAD_DATA,
    payload: { player: SAVED_PLAYER, gameState: 'idle', ...payload },
});

const transitions = (previous, current) => collectProductTelemetryTransitions(
    createProductTelemetrySnapshot(previous),
    createProductTelemetrySnapshot(current),
).map(({ name, fields }) => [name, fields.outcome]);

test('restoring a save at boot reports only the boot', () => {
    const restored = load(INITIAL_STATE);
    assert.equal(restored.player.name, SAVED_PLAYER.name);
    assert.equal(restored.player.loc, '고요한 숲');
    assert.deepEqual(transitions(INITIAL_STATE, restored), [['boot', 'ready']]);

    const enemy = { name: '슬라임', baseName: '슬라임', hp: 10, maxHp: 10, atk: 1 };
    const midCombat = load(INITIAL_STATE, { gameState: 'combat', enemy });
    assert.equal(midCombat.gameState, 'combat');
    assert.deepEqual(transitions(INITIAL_STATE, midCombat), [['boot', 'ready']]);
});

test('replacing the save after boot reports nothing, even out of a fight', () => {
    const enemy = { name: '슬라임', baseName: '슬라임', hp: 10, maxHp: 10, atk: 1 };
    const fighting = {
        ...load(INITIAL_STATE, { player: { ...SAVED_PLAYER, loc: '시작의 마을' }, gameState: 'combat', enemy }),
        combatReceipt: { key: 'receipt-old', kind: 'victory' },
    };
    const replaced = load(fighting);
    assert.notEqual(replaced.player.loc, fighting.player.loc);
    assert.deepEqual(transitions(fighting, replaced), []);
});

test('the first real action after a restore still takes the first_action slot', () => {
    const tracked = [];
    const coordinator = createProductEventCoordinator({
        track: (name, fields) => tracked.push([name, fields.outcome]),
    });
    const restored = load(INITIAL_STATE);
    const explored = gameReducer(restored, {
        type: AT.SET_PLAYER,
        payload: (player) => ({
            ...player,
            activeExpedition: { ...player.activeExpedition, explores: player.activeExpedition.explores + 1 },
        }),
    });
    for (const [previous, current] of [[INITIAL_STATE, restored], [restored, explored]]) {
        coordinator.trackAll(collectProductTelemetryTransitions(
            createProductTelemetrySnapshot(previous),
            createProductTelemetrySnapshot(current),
        ));
    }
    assert.deepEqual(tracked, [
        ['boot', 'ready'],
        ['explore', 'nothing'],
        ['first_action', 'explore'],
    ]);
});

test('a new player without a saved character is still counted when the character is made', () => {
    const empty = load(INITIAL_STATE, { player: INITIAL_STATE.player });
    assert.deepEqual(transitions(INITIAL_STATE, empty), [['boot', 'ready']]);
    const created = gameReducer(empty, {
        type: AT.SET_PLAYER,
        payload: (player) => ({ ...player, name: '비공개 닉네임' }),
    });
    assert.deepEqual(transitions(empty, created), [['character_created', 'success']]);
});
