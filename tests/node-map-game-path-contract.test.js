// 2026-12 노드 지도 게임 경로(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §3 · §4 · §6 · §7) — PR 2 계약.
// 새 지도의 모양은 설정(`BALANCE.FIELD_MAP_SHAPE`)이고 2026-12 전환(작업 단위 5)부터 기본이 노드다. 이 파일은 실제 리듀서 · 액션
// 팩토리 경로가 설계대로 도는지와, 세이브에 남은 칸 지도(`shape` 없음)가 끝날 때까지 칸 지도로 걷는지를 잡는다. 시험은 모양을
// `setFieldMapShapeOverride`로 명시해 기본값과 무관하게 돈다. 화면은 node-map-view-contract가, 칸 지도 코드를 지우며 하는 세이브
// 이전(`DATA_VERSION` 5.2)은 정리 PR이 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { createFieldActions } from '../src/hooks/gameActions/fieldActions.ts';
import { getFieldChestReward, isFieldChestMimic } from '../src/systems/fieldChest.ts';
import { getFieldTraitOffer, isFieldTraitChoiceOpen } from '../src/systems/fieldTrait.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import {
    getFieldMapShape,
    getFieldNodeLayout,
    isFieldNodeState,
    setFieldMapShapeOverride,
} from '../src/systems/fieldNodeState.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { getAreaBossName } from '../src/utils/bossGauge.ts';
import { getMapAccess } from '../src/utils/mapAccess.ts';
import { migrateData } from '../src/utils/dataMigration.ts';

const NOW = Date.UTC(2026, 11, 1, 3, 0, 0);
const LOC = BALANCE.FIELD_MAP_REGIONS[0];
const MAP = DB.MAPS[LOC];
const DOOR_LOC = BALANCE.FIELD_MAP_REGIONS.find((loc) => getAreaBossName(DB.MAPS[loc]) && DB.MAPS[loc].level !== 'infinite');
const clone = (value) => structuredClone(value);

/** 모양을 고정한 채로 돌린다 — 끝나면 기본값으로 되돌린다. */
const withShape = (shape, run) => {
    setFieldMapShapeOverride(shape);
    try {
        return run();
    } finally {
        setFieldMapShapeOverride(null);
    }
};
const withNodeShape = (run) => withShape('node', run);
const withGridShape = (run) => withShape('grid', run);

const withThrowingRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('노드 지도 판정은 Math.random을 쓰지 않는다'); };
    try {
        return run();
    } finally {
        Math.random = original;
    }
};

const basePlayer = (loc = LOC, overrides = {}) => {
    const player = {
        ...clone(INITIAL_STATE.player),
        name: '오르는 사람', job: '전사', level: 10, loc, hp: 500, maxHp: 500, mp: 100, maxMp: 100, inv: [],
        ...overrides,
    };
    player.stats = { ...player.stats, firstChestRelic: true, ...(overrides.stats ?? {}) };
    return { ...player, fieldMap: createFieldMapState(player, loc, DB.MAPS[loc]) };
};

const stateOf = (player, extra = {}) => ({ ...clone(INITIAL_STATE), bootStage: 'ready', gameState: GS.IDLE, player, ...extra });
const step = (state, nodeId, extra = {}) => gameReducer(state, { type: AT.FIELD_STEP, payload: { nodeId, now: NOW, ...extra } });
const summit = (state, choice) => gameReducer(state, { type: AT.FIELD_SUMMIT, payload: { seq: state.player.fieldMap.seq, choice, now: NOW } });

/** 지도의 한 노드에 세운다(그 노드로 이어지는 노드에서 걷는 시험용) — 밟은 노드는 입구 · 그 노드. */
const standOn = (state, nodeId) => ({
    ...state,
    player: { ...state.player, fieldMap: { ...state.player.fieldMap, pos: nodeId, visited: [...new Set([0, nodeId])].sort((a, b) => a - b) } },
});

const layoutOf = (state) => getFieldNodeLayout(state.player.fieldMap, DB.MAPS[state.player.fieldMap.loc]);
const parentOf = (layout, nodeId) => layout.nodes.find((node) => node.next.includes(nodeId));

/** 지도 씨앗을 바꿔 조건에 맞는 상자 노드를 찾는다(해시라 결정론). */
const findChestSeed = (wantMimic, loc = LOC, level = MAP.level, exits = MAP.exits ?? []) => {
    for (let seed = 1; seed < 5000; seed += 1) {
        const layout = generateFieldNodeMap(loc, seed, level, exits);
        const chest = layout.nodes.find((node) => node.kind === 'chest' && isFieldChestMimic(loc, seed, node.chestId) === wantMimic);
        if (chest) return { seed, chest };
    }
    throw new Error('조건에 맞는 상자가 없다');
};

test('기본값은 노드 지도다(2026-12 전환) — 설정을 바꾸지 않으면 새 지도가 노드 모양이다', () => {
    assert.equal(BALANCE.FIELD_MAP_SHAPE, 'node');
    assert.equal(getFieldMapShape(), 'node');
    const field = basePlayer().fieldMap;
    assert.equal(field.shape, 'node');
    assert.equal(isFieldNodeState(field), true);
});

test('노드 지도는 칸 지도와 같은 순번 · 씨앗으로 입구에서 시작한다 — 위험은 쓰지 않는다', () => {
    const grid = withGridShape(() => basePlayer().fieldMap);
    const node = withNodeShape(() => basePlayer().fieldMap);
    assert.equal(grid.shape, undefined);
    assert.equal(node.shape, 'node');
    assert.equal(node.seq, grid.seq);
    assert.equal(node.seed, grid.seed);
    assert.deepEqual([node.pos, node.visited, node.openedChests, node.danger, node.pending], [0, [0], [], 0, null]);
    assert.equal(getFieldMapShape(), BALANCE.FIELD_MAP_SHAPE, '끝나면 기본값으로 돌아간다');
});

test('세이브에 남은 칸 지도는 끝날 때까지 칸 지도로 걷고, 다음 지역의 새 지도부터 노드다', () => {
    const gridPlayer = withGridShape(() => basePlayer());
    const saved = { player: gridPlayer, gameState: GS.IDLE, enemy: null, grave: null, currentEvent: null, quickSlots: [], pendingRelics: [] };
    const migrated = migrateData(JSON.parse(JSON.stringify(saved)), { now: NOW });
    assert.deepEqual(migrated.player.fieldMap, JSON.parse(JSON.stringify(gridPlayer.fieldMap)), '불러오기가 칸 지도를 바꾸지 않는다');
    const loaded = gameReducer(stateOf(clone(INITIAL_STATE.player)), { type: AT.LOAD_DATA, payload: migrated });
    assert.equal(loaded.player.fieldMap.shape, undefined);
    assert.equal(gameReducer(loaded, { type: AT.FIELD_ENTER }), loaded, '같은 지역에 다시 들어가도 지도를 만들지 않는다');
    const walked = ['up', 'down', 'left', 'right']
        .map((direction) => gameReducer(loaded, { type: AT.FIELD_STEP, payload: { direction, auto: false, now: NOW } }))
        .find((next) => next.player.fieldMap.pos !== loaded.player.fieldMap.pos);
    assert.ok(walked, '칸 지도는 방향으로 걷는다');
    assert.equal(walked.player.fieldMap.shape, undefined);
    assert.equal(gameReducer(loaded, { type: AT.FIELD_STEP, payload: { nodeId: 1, now: NOW } }), loaded, '칸 지도에 노드 걸음은 동일 참조');
    const other = BALANCE.FIELD_MAP_REGIONS.find((loc) => loc !== LOC);
    const moved = { ...loaded, player: { ...loaded.player, loc: other } };
    assert.equal(gameReducer(moved, { type: AT.FIELD_ENTER }).player.fieldMap.shape, 'node');
});

test('지도 모양과 맞지 않는 걸음은 동일 참조다(노드 지도에 방향 · 칸 지도에 노드)', () => {
    const nodeState = withNodeShape(() => stateOf(basePlayer()));
    assert.equal(gameReducer(nodeState, { type: AT.FIELD_STEP, payload: { direction: 'up', now: NOW } }), nodeState);
    const gridState = withGridShape(() => stateOf(basePlayer()));
    assert.equal(step(gridState, 1), gridState);
});

test('걸음은 이어진 바로 위 층 노드로만 — 되돌아가기 · 건너뛰기 · 처리할 일이 남은 걸음은 동일 참조, 난수 없음', () => {
    withNodeShape(() => withThrowingRandom(() => {
        const state = stateOf(basePlayer());
        const layout = layoutOf(state);
        const linked = layout.nodes[0].next[0];
        const skipped = layout.nodes.find((node) => node.row === 2).id;
        assert.equal(step(state, skipped), state, '두 층 위는 갈 수 없다');
        assert.equal(step(state, 0), state, '제자리');
        const moved = step(state, linked);
        assert.notEqual(moved, state);
        assert.equal(moved.player.fieldMap.pos, linked);
        assert.ok(moved.player.fieldMap.visited.includes(linked));
        if (layout.nodes[linked].kind !== 'encounter') assert.equal(step(moved, 0), moved, '되돌아가기 없음');
        const blocked = { ...moved, player: { ...moved.player, fieldMap: { ...moved.player.fieldMap, pending: { kind: 'encounter' } } } };
        const next = layout.nodes[linked].next[0];
        assert.equal(step(blocked, next), blocked, '처리할 일이 남으면 걷지 않는다');
    }));
});

test('조우 노드는 처리할 일 encounter를 남기고, 넘기면 탐험 한 번이다(조우 n번 = 탐험 n번)', async () => {
    const result = withNodeShape(() => {
        const state = stateOf(basePlayer());
        const layout = layoutOf(state);
        const encounter = layout.nodes.find((node) => node.kind === 'encounter');
        const parent = parentOf(layout, encounter.id);
        return step(standOn(state, parent.id), encounter.id);
    });
    assert.deepEqual(result.player.fieldMap.pending, { kind: 'encounter' });
    let explores = 0;
    let dispatched = result;
    const deps = {
        player: result.player, gameState: result.gameState, dispatch: (action) => { dispatched = gameReducer(dispatched, action); },
        addLog: () => {}, getFullStats: () => ({}), rng: () => 0.5,
    };
    await createFieldActions(deps, { explore: () => { explores += 1; }, move: () => assert.fail('출구가 아니다') }).processFieldPending();
    assert.equal(explores, 1);
    assert.equal(dispatched.player.fieldMap.pending, null);
});

test('상자 노드는 칸 지도와 같은 상자 전이다 — 같은 보상 해시, 미믹은 처리할 일, 자동 탐험이면 보통 상자', () => {
    withNodeShape(() => {
        const plain = findChestSeed(false);
        const base = stateOf(basePlayer());
        const state = { ...base, player: { ...base.player, fieldMap: { ...base.player.fieldMap, seed: plain.seed } } };
        const layout = layoutOf(state);
        const opened = step(standOn(state, parentOf(layout, plain.chest.id).id), plain.chest.id);
        const reward = getFieldChestReward(LOC, MAP, plain.seed, plain.chest.chestId, false, 'plain');
        assert.deepEqual(opened.player.fieldMap.openedChests, [plain.chest.chestId]);
        assert.equal(opened.player.gold - state.player.gold, reward.gold, '보상 해시는 지도 모양을 읽지 않는다');
        assert.ok(opened.logs.some((log) => log.type === 'success'));

        const mimic = findChestSeed(true);
        const mimicState = { ...base, player: { ...base.player, fieldMap: { ...base.player.fieldMap, seed: mimic.seed } } };
        const mimicLayout = layoutOf(mimicState);
        const from = standOn(mimicState, parentOf(mimicLayout, mimic.chest.id).id);
        const woke = step(from, mimic.chest.id);
        assert.deepEqual(woke.player.fieldMap.pending, { kind: 'mimic', chestId: mimic.chest.chestId });
        const autoOpened = step(from, mimic.chest.id, { auto: true });
        assert.equal(autoOpened.player.fieldMap.pending, null, '자동 탐험에서는 미믹이 없다');
    });
});

test('첫 상자 유물(B4)은 노드 지도에서도 같은 상자 전이다 — 미믹이 될 상자도 보통 상자 + 유물 제안 · 장부, 다음 미믹은 깨어난다', () => {
    withNodeShape(() => {
        const mimic = findChestSeed(true);
        const fresh = basePlayer(LOC, { stats: { firstChestRelic: false, deaths: 0, relicCount: 0 } });
        const base = stateOf({ ...fresh, relics: [], fieldMap: { ...fresh.fieldMap, seed: mimic.seed } });
        const from = standOn(base, parentOf(layoutOf(base), mimic.chest.id).id);
        const opened = withThrowingRandom(() => step(from, mimic.chest.id));
        assert.equal(opened.player.fieldMap.pending, null, '계정 첫 상자는 미믹이 아니다');
        assert.ok(Array.isArray(opened.pendingRelics) && opened.pendingRelics.length > 0, '유물 제안이 열린다');
        assert.equal(opened.player.stats.firstChestRelic, true, '장부를 같은 전이가 남긴다');
        const again = step({ ...from, player: { ...from.player, stats: { ...from.player.stats, firstChestRelic: true } } }, mimic.chest.id);
        assert.deepEqual(again.player.fieldMap.pending, { kind: 'mimic', chestId: mimic.chest.chestId }, '장부가 있으면 같은 상자가 미믹이다');
    });
});

test('지도 성격(B2)은 노드 지도의 입구에서 고르고, 고른 성격이 노드 종류를 정한다 — 한 걸음 뒤에는 닫힌다', () => {
    withNodeShape(() => {
        const state = stateOf({ ...basePlayer(), fieldClearedRegions: [LOC] });
        const field = state.player.fieldMap;
        assert.equal(isFieldTraitChoiceOpen(state.player), true);
        const trait = getFieldTraitOffer(state.player, field, MAP).find((card) => card !== 'plain');
        assert.ok(trait, '보통 지도가 아닌 카드가 있다');
        const chosen = gameReducer(state, { type: AT.FIELD_CHOOSE_TRAIT, payload: { seq: field.seq, trait, now: NOW } });
        assert.equal(chosen.player.fieldMap.trait, trait);
        assert.equal(chosen.player.fieldMap.shape, 'node');
        assert.deepEqual(layoutOf(chosen).nodes, generateFieldNodeMap(LOC, field.seed, MAP.level, MAP.exits ?? [], trait).nodes);
        const first = layoutOf(state).nodes.find((node) => node.row === 1);
        const walked = step(state, first.id);
        assert.notEqual(walked, state);
        assert.equal(isFieldTraitChoiceOpen(walked.player), false, '걸으면 보통 지도로 닫힌다');
        assert.equal(gameReducer(walked, { type: AT.FIELD_CHOOSE_TRAIT, payload: { seq: field.seq, trait, now: NOW } }), walked);
    });
});

test('오늘의 시련의 노드 지도에도 미믹이 없다 — 미믹이 될 상자가 보통 상자로 열린다', () => {
    withNodeShape(() => {
        const main = stateOf(basePlayer(CONSTANTS.START_LOCATION, { job: '전사', level: 17 }), { uid: 'owner-uid' });
        const trial = gameReducer(main, { type: AT.BEGIN_DAILY_TRIAL, payload: { now: NOW, saved: null } });
        const { loc, plan } = trial.player.fieldMap;
        const mimic = findChestSeed(true, loc, plan.level, plan.exits);
        const seeded = { ...trial, player: { ...trial.player, fieldMap: { ...trial.player.fieldMap, seed: mimic.seed } } };
        const layout = layoutOf(seeded);
        const chest = layout.nodes.find((node) => node.kind === 'chest' && node.chestId === mimic.chest.chestId);
        const opened = step(standOn(seeded, parentOf(layout, chest.id).id), chest.id);
        assert.deepEqual(opened.player.fieldMap.openedChests, [mimic.chest.chestId]);
        assert.equal(opened.player.fieldMap.pending, null);
    });
});

test('꼭대기 마당에 처음 닿으면 클리어한다 — 다시 닿아도 한 번', () => {
    withNodeShape(() => {
        const state = stateOf(basePlayer());
        const layout = layoutOf(state);
        const top = parentOf(layout, layout.summit);
        const arrived = step(standOn(state, top.id), layout.summit);
        assert.equal(arrived.player.fieldMap.pos, layout.summit);
        assert.deepEqual(arrived.player.fieldClearedRegions, [LOC]);
        assert.ok(arrived.logs.some((log) => log.text === MSG.FIELD_CLEARED(LOC)));
        const again = step(standOn({ ...state, player: { ...state.player, fieldClearedRegions: [LOC] } }, top.id), layout.summit);
        assert.deepEqual(again.player.fieldClearedRegions, [LOC]);
    });
});

test('꼭대기 마당: 출구는 처리할 일 exit, 들어갈 수 없는 출구는 거절 기록, 마당이 아니면 동일 참조', () => {
    withNodeShape(() => {
        const state = stateOf(basePlayer());
        const layout = layoutOf(state);
        assert.equal(summit(state, { kind: 'exit', to: layout.exits[0] }), state, '마당이 아니다');
        const atTop = standOn(state, layout.summit);
        const open = layout.exits.find((to) => !getMapAccess(DB.MAPS, LOC, to, 10, false).reason);
        const left = summit(atTop, { kind: 'exit', to: open });
        assert.deepEqual(left.player.fieldMap.pending, { kind: 'exit', to: open });
        assert.equal(summit(atTop, { kind: 'exit', to: '없는 곳' }), atTop, '마당의 출구가 아니다');
        const stale = gameReducer(atTop, { type: AT.FIELD_SUMMIT, payload: { seq: atTop.player.fieldMap.seq + 1, choice: { kind: 'reclimb' }, now: NOW } });
        assert.equal(stale, atTop, '화면이 본 지도가 아니다');

        const lowLevel = standOn(stateOf(basePlayer(LOC, { level: 1 })), layout.summit);
        const gated = layout.exits.find((to) => getMapAccess(DB.MAPS, LOC, to, 1, false).reason === 'level');
        if (gated) {
            const refused = summit(lowLevel, { kind: 'exit', to: gated });
            assert.equal(refused.player.fieldMap.pending, null);
            assert.equal(refused.logs.at(-1).type, 'error');
        }
    });
});

test('꼭대기 마당: 다시 오르기는 같은 지역의 새 노드 지도(순번 + 1, 입구) — 처리할 일이 남으면 동일 참조', () => {
    withNodeShape(() => {
        const state = stateOf(basePlayer());
        const atTop = standOn(state, layoutOf(state).summit);
        const again = summit(atTop, { kind: 'reclimb' });
        const field = again.player.fieldMap;
        assert.equal(field.shape, 'node');
        assert.equal(field.loc, LOC);
        assert.equal(field.seq, atTop.player.fieldMap.seq + 1);
        assert.notEqual(field.seed, atTop.player.fieldMap.seed);
        assert.deepEqual([field.pos, field.visited, field.openedChests], [0, [0], []]);
        const busy = { ...atTop, player: { ...atTop.player, fieldMap: { ...atTop.player.fieldMap, pending: { kind: 'encounter' } } } };
        assert.equal(summit(busy, { kind: 'reclimb' }), busy);
    });
});

test('꼭대기 마당: 보스 문은 열렸을 때만 처리할 일 door이고, 넘기면 탐험과 같은 도전 카드다', () => {
    assert.ok(DOOR_LOC, '구역 보스가 있는 지도 지역');
    withNodeShape(() => {
        const opened = basePlayer(DOOR_LOC, {
            level: 14, stats: { visitedMaps: [CONSTANTS.START_LOCATION, DOOR_LOC], bossGauge: { [DOOR_LOC]: 1 } },
        });
        const state = standOn(stateOf(opened), layoutOf(stateOf(opened)).summit);
        const closed = { ...state, player: { ...state.player, stats: { ...state.player.stats, bossGauge: { [DOOR_LOC]: 0.4 } } } };
        assert.equal(summit(closed, { kind: 'door' }), closed, '닫힌 문');
        const door = summit(state, { kind: 'door' });
        assert.deepEqual(door.player.fieldMap.pending, { kind: 'door' });

        let current = door;
        const deps = {
            get player() { return current.player; }, gameState: current.gameState,
            dispatch: (action) => { current = gameReducer(current, action); }, addLog: () => {}, getFullStats: () => ({}), rng: () => 0.5,
        };
        createFieldActions({ ...deps, player: door.player, gameState: door.gameState }, { explore: () => {}, move: () => {} }).processFieldPending();
        assert.equal(current.gameState, GS.EVENT);
        assert.equal(current.currentEvent?.isBossGaugeChallenge, true);
    });
});

test('하루 자동 탐험: 노드 지도도 같은 전이가 값을 내고, 마당에 닿기 전에는 같은 지도에서 다시 켜도 횟수를 쓰지 않는다', () => {
    withNodeShape(() => {
        const cleared = basePlayer(LOC, {});
        const state = stateOf({ ...cleared, fieldClearedRegions: [LOC] });
        const started = gameReducer(state, { type: AT.FIELD_AUTO_START, payload: { now: NOW } });
        assert.equal(started.player.fieldMap.shape, 'node');
        assert.equal(started.player.fieldMap.autoRun, true);
        assert.equal(started.player.stats.fieldAutoRuns.used, 1);
        assert.equal(gameReducer(started, { type: AT.FIELD_AUTO_START, payload: { now: NOW } }), started, '이어 가기는 전이가 아니다');
    });
});

test('오늘의 시련: 노드 모양이면 세 장 모두 노드 지도 — 오솔길도 조우이고, 마당의 출구가 다음 지도이며 다시 오르기는 없다', () => {
    withNodeShape(() => {
        const main = stateOf(basePlayer(CONSTANTS.START_LOCATION, { job: '전사', level: 17 }), { uid: 'owner-uid' });
        const trial = gameReducer(main, { type: AT.BEGIN_DAILY_TRIAL, payload: { now: NOW, saved: null } });
        assert.ok(trial.dailyTrial, '시련이 시작됐다');
        const field = trial.player.fieldMap;
        assert.equal(field.shape, 'node');
        assert.equal(trial.player.trialRun.map, 1);
        const layout = layoutOf(trial);
        const path = layout.nodes.find((node) => node.kind === 'path');
        if (path) {
            const met = step(standOn(trial, parentOf(layout, path.id).id), path.id);
            assert.deepEqual(met.player.fieldMap.pending, { kind: 'encounter' }, '시련의 오솔길은 조우다');
        }
        const top = standOn(trial, layout.summit);
        assert.equal(summit(top, { kind: 'reclimb' }), top, '시련에는 다시 오르기가 없다');
        const next = summit(top, { kind: 'exit', to: layout.exits[0] });
        assert.equal(next.player.trialRun.map, 2);
        assert.equal(next.player.fieldMap.shape, 'node');
        assert.equal(next.player.fieldMap.seq, 2);
    });
});
