import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { gameReducer, INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { DAILY_TRIAL_STORAGE_KEY, loadDailyTrialSave } from '../src/platform/dailyTrialStorage.ts';
import { migrateData } from '../src/utils/dataMigration.ts';
import { migrateGridFieldMap } from '../src/utils/fieldMapMigration.ts';

/**
 * `DATA_VERSION` 5.2 — 2026-12 칸 지도 정리(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §8 · 정할 사항 10 (a)).
 * 세이브에 남은 칸 지도(`shape` 없음)는 같은 지역 · 순번 · 씨앗의 노드 지도 입구로 바뀐다. 처리할 일 · 자동 탐험 · 성격 ·
 * 시련 계획은 남고, 칸 번호(`pos` · `visited` · `danger`)와 칸 지도에서 연 상자 번호는 버린다(미믹이 기다리던 상자만 열린 상자로 남는다).
 * 본편 세이브(`migrateData`)와 오늘의 시련 세이브(`loadDailyTrialSave`)가 같은 경로다.
 */

const LOC = BALANCE.FIELD_MAP_REGIONS[0];

/** 2026-11 칸 지도 세이브의 `fieldMap` 모양(5.1까지 저장되던 값) */
const gridField = (patch = {}) => ({
    loc: LOC,
    seq: 3,
    seed: 123456789,
    pos: 57,
    visited: [12, 13, 57],
    danger: 4.5,
    openedChests: [0, 2],
    pending: null,
    ...patch,
});

const migrateField = (fieldMap) => migrateData({ version: 5.1, player: { name: '칸 지도', loc: LOC, fieldMap } }).player.fieldMap;

test('칸 지도 세이브는 같은 지역 · 순번 · 씨앗의 노드 지도 입구가 된다 — 칸 번호 · 위험 · 연 상자는 버린다', () => {
    const field = migrateField(gridField({ trait: 'chest', autoRun: false }));
    assert.deepEqual(field, {
        shape: 'node', loc: LOC, seq: 3, seed: 123456789, pos: 0, visited: [0], openedChests: [], pending: null, autoRun: false, trait: 'chest',
    });
    assert.equal('danger' in field, false);
    const layout = getFieldNodeLayout(field, DB.MAPS[LOC]);
    assert.equal(layout.entrance, field.pos, '입구에 선다');
});

test('미믹이 기다리던 칸 지도 — 처리할 일은 남고 그 상자 번호는 열린 상자다(같은 미믹을 두 번 만나지 않는다)', () => {
    const field = migrateField(gridField({ pending: { kind: 'mimic', chestId: 2 } }));
    assert.deepEqual(field.pending, { kind: 'mimic', chestId: 2 });
    assert.deepEqual(field.openedChests, [2]);
    assert.equal(field.seed, 123456789, '미믹 처리는 (씨앗, 지역, 상자 번호)만 읽는다 — 씨앗이 그대로다');
});

test('조우 · 문 · 출구 처리할 일과 자동 탐험 · 시련 계획은 그대로 넘어간다', () => {
    for (const pending of [{ kind: 'encounter' }, { kind: 'door' }, { kind: 'exit', to: '서쪽 평원' }]) {
        assert.deepEqual(migrateField(gridField({ pending })).pending, pending);
    }
    const auto = migrateField(gridField({ autoRun: true }));
    assert.equal(auto.autoRun, true, '자동 탐험 횟수를 두 번 쓰지 않는다');
    const plan = { exits: ['daily-trial-next'], level: 70 };
    assert.deepEqual(migrateField(gridField({ plan })).plan, plan);
});

test('읽을 수 없는 처리할 일 · 성격은 버리고, 읽을 수 없는 지도는 null, 없는 지도는 없는 그대로다', () => {
    const broken = migrateField(gridField({ pending: { kind: 'mimic', chestId: -1 }, trait: 'lava' }));
    assert.equal(broken.pending, null);
    assert.equal('trait' in broken, false);
    assert.equal(migrateField({ seq: 1 }), null, '지역이 없는 지도');
    assert.equal(migrateField('grid'), null);
    assert.equal(migrateGridFieldMap(undefined), undefined);
    assert.equal(migrateGridFieldMap(null), null);
    const absent = migrateData({ version: 5.1, player: { name: '지도 없음' } });
    assert.equal('fieldMap' in absent.player, false);
});

test('이전은 멱등이다 — 노드 지도는 그대로 통과하고, 두 번 돌려도 같다', () => {
    const once = migrateData({ version: 5.1, player: { name: '두 번', loc: LOC, fieldMap: gridField({ pending: { kind: 'mimic', chestId: 0 } }) } });
    const twice = migrateData(structuredClone(once));
    assert.deepEqual(twice.player.fieldMap, once.player.fieldMap);
    const node = once.player.fieldMap;
    assert.equal(migrateGridFieldMap(node), node, '이미 노드 지도면 같은 값');
});

test('이전한 세이브를 불러오면 노드 지도로 그대로 오른다 — 입구 위 노드로 한 걸음', () => {
    const migrated = migrateData({ version: 5.1, player: { name: '오르기', loc: LOC, level: 5, fieldMap: gridField() } });
    const loaded = gameReducer(INITIAL_STATE, {
        type: AT.LOAD_DATA,
        payload: { player: migrated.player, gameState: GS.IDLE, enemy: null, grave: null, currentEvent: null, quickSlots: migrated.quickSlots },
    });
    const field = loaded.player.fieldMap;
    assert.equal(field.shape, 'node');
    const layout = getFieldNodeLayout(field, DB.MAPS[LOC]);
    const target = layout.nodes[layout.entrance].next[0];
    const stepped = gameReducer(loaded, { type: AT.FIELD_STEP, payload: { nodeId: target, now: 0 } });
    assert.equal(stepped.player.fieldMap.pos, target);
    assert.equal(CONSTANTS.DATA_VERSION, 5.2);
});

test('오늘의 시련 세이브도 같은 이전을 거친다 — 칸 지도로 멈춘 시련은 노드 지도 입구에서 잇는다', () => {
    const dayKey = '2026-12-01';
    const stored = new Map([[DAILY_TRIAL_STORAGE_KEY, JSON.stringify({
        dayKey,
        actions: 4,
        result: null,
        state: {
            version: 5.1,
            gameState: GS.IDLE,
            player: { name: '시련', loc: LOC, trialRun: { dayKey, map: 2 }, fieldMap: gridField({ plan: { exits: ['daily-trial-next'], level: 70 } }) },
        },
    })]]);
    const storage = { getItem: (key) => stored.get(key) ?? null, setItem: () => {}, removeItem: () => {} };
    const save = loadDailyTrialSave(dayKey, storage);
    assert.ok(save, '시련 세이브를 읽는다');
    assert.deepEqual(save.state.player.fieldMap, {
        shape: 'node', loc: LOC, seq: 3, seed: 123456789, pos: 0, visited: [0], openedChests: [], pending: null, autoRun: false,
        plan: { exits: ['daily-trial-next'], level: 70 },
    });
});
