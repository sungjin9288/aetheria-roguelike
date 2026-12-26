// 2026-12 노드 지도 게임 경로(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §3 · §4 · §6 · §7) — PR 2 계약.
// 사냥 지역의 지도는 노드 지도 하나다(작업 단위 5에서 칸 지도를 지웠다). 이 파일은 실제 리듀서 · 액션 팩토리 경로가 설계대로
// 도는지를 잡는다. 화면은 node-map-view-contract가, 세이브에 남은 칸 지도를 노드 지도로 옮기는 이전(`DATA_VERSION` 5.2)은
// node-map-save-migration이 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { createFieldActions } from '../src/hooks/gameActions/fieldActions.ts';
import { getFieldChestReward, isFieldChestMimic, isFieldMimicRegion } from '../src/systems/fieldChest.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';
import { getFieldTraitOffer, isFieldTraitChoiceOpen } from '../src/systems/fieldTrait.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout, isFieldNodeAutoResumable, planFieldNodeAutoRunStep } from '../src/systems/fieldNodeState.ts';
import { planNodeAutoClimb, planNodeRouteTo } from '../src/systems/fieldNodeWalk.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { getAreaBossName } from '../src/utils/bossGauge.ts';
import { getMapAccess } from '../src/utils/mapAccess.ts';

const NOW = Date.UTC(2026, 11, 1, 3, 0, 0);
const LOC = BALANCE.FIELD_MAP_REGIONS[0];
const MAP = DB.MAPS[LOC];
// 초반 구간 지역의 상자는 미믹이 아니다(원장 §202) — 미믹 사례는 미믹이 나오는 첫 지도 지역에서 잡는다.
const MIMIC_LOC = BALANCE.FIELD_MAP_REGIONS.find((loc) => isFieldMimicRegion(loc));
const MIMIC_MAP = DB.MAPS[MIMIC_LOC];
const DOOR_LOC = BALANCE.FIELD_MAP_REGIONS.find((loc) => getAreaBossName(DB.MAPS[loc]) && DB.MAPS[loc].level !== 'infinite');
const clone = (value) => structuredClone(value);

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
    return { ...player, fieldMap: createFieldMapState(player, loc) };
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

/** 입구 다음 노드부터 그 노드까지 이어진 길 */
const climbTo = (layout, nodeId) => {
    const path = [];
    for (let node = layout.nodes[nodeId]; node && node.id !== layout.entrance; node = parentOf(layout, node.id)) path.unshift(node.id);
    return path;
};

/** 지도 씨앗을 바꿔 조건에 맞는 상자 노드를 찾는다(해시라 결정론). */
const findChestSeed = (wantMimic, loc = LOC, level = MAP.level, exits = MAP.exits ?? [], isMimic = isFieldChestMimic) => {
    for (let seed = 1; seed < 5000; seed += 1) {
        const layout = generateFieldNodeMap(loc, seed, level, exits);
        const chest = layout.nodes.find((node) => node.kind === 'chest' && isMimic(loc, seed, node.chestId) === wantMimic);
        if (chest) return { seed, chest };
    }
    throw new Error('조건에 맞는 상자가 없다');
};

test('새 지도는 언제나 노드 지도다 — 입구에서 시작하고, 같은 플레이어 · 지역이면 같은 씨앗, 다시 만들면 순번 + 1', () => {
    const player = basePlayer();
    const field = player.fieldMap;
    assert.equal(field.shape, 'node');
    assert.deepEqual([field.loc, field.seq, field.pos, field.visited, field.openedChests, field.pending], [LOC, 1, 0, [0], [], null]);
    assert.equal('danger' in field, false, '노드 지도는 위험을 쓰지 않는다');
    assert.equal(createFieldMapState({ ...player, fieldMap: null }, LOC).seed, field.seed, '씨앗은 저장된 값의 해시다');
    const next = createFieldMapState(player, LOC);
    assert.equal(next.shape, 'node');
    assert.equal(next.seq, field.seq + 1);
    assert.notEqual(next.seed, field.seed);
});

test('노드 지도에 맞지 않는 걸음은 동일 참조다 — 방향 걸음 · 노드 번호 없는 걸음', () => {
    const state = stateOf(basePlayer());
    assert.equal(gameReducer(state, { type: AT.FIELD_STEP, payload: { direction: 'up', now: NOW } }), state);
    assert.equal(gameReducer(state, { type: AT.FIELD_STEP, payload: { now: NOW } }), state);
    assert.equal(step(state, '1'), state, '노드 번호는 숫자다');
});

test('걸음은 밟은 노드이거나 밟은 가장 높은 층 + 1 이하의 노드로 — 층 건너뛰기 · 제자리 · 처리할 일이 남은 걸음은 동일 참조, 난수 없음', () => {
    withThrowingRandom(() => {
        const state = stateOf(basePlayer());
        const layout = layoutOf(state);
        const rowOf = (id) => layout.nodes[id].row;
        const linked = layout.nodes[0].next[0];
        const twoUp = layout.nodes.filter((node) => node.row === 2);
        for (const node of twoUp) assert.equal(step(state, node.id), state, `두 층 위(${node.id})는 갈 수 없다`);
        assert.equal(step(state, 0), state, '제자리');
        const moved = step(state, linked);
        assert.notEqual(moved, state);
        assert.equal(moved.player.fieldMap.pos, linked);
        assert.ok(moved.player.fieldMap.visited.includes(linked));
        const blocked = { ...moved, player: { ...moved.player, fieldMap: { ...moved.player.fieldMap, pending: { kind: 'encounter' } } } };
        const next = layout.nodes[linked].next[0];
        assert.equal(step(blocked, next), blocked, '처리할 일이 남으면 걷지 않는다');

        // 두 층까지 오른 뒤 입구로 돌아와도 밟은 층 + 1까지는 어느 갈래든 간다(2026-12-26 "길은 모두 걷는다")
        const climbed = { ...state, player: { ...state.player, fieldMap: { ...state.player.fieldMap, pos: 0, visited: [0, linked, next] } } };
        for (const node of layout.nodes.filter(({ id }) => id !== 0)) {
            const result = step(climbed, node.id);
            if (rowOf(node.id) <= 3) assert.equal(result.player.fieldMap.pos, node.id, `${rowOf(node.id)}층 노드 ${node.id}`);
            else assert.equal(result, climbed, `${rowOf(node.id)}층 노드 ${node.id}는 아직이다`);
        }
        assert.equal(step(climbed, layout.nodes.length + 3), climbed, '없는 노드');
    });
});

test('이미 밟은 노드는 자리만 바뀐다 — 조우 · 상자 · 클리어 · 보상 · 기록이 다시 일어나지 않고, 마당은 다시 고를 수 있다', () => {
    withThrowingRandom(() => {
        const state = stateOf(basePlayer());
        const layout = layoutOf(state);
        const all = layout.nodes.map((node) => node.id);
        const chestIds = layout.nodes.filter((node) => node.kind === 'chest').map((node) => node.chestId);
        for (const trial of [false, true]) {
            const player = {
                ...state.player,
                ...(trial ? { trialRun: { dayKey: '2026-12-26', map: 1 } } : {}),
                fieldClearedRegions: [LOC],
                fieldMap: { ...state.player.fieldMap, pos: layout.summit, visited: all, openedChests: chestIds },
            };
            const walked = { ...state, player };
            let revisited = 0;
            for (const node of layout.nodes.filter(({ id }) => id !== layout.summit)) {
                const result = step(walked, node.id);
                assert.deepEqual(result.player, { ...player, fieldMap: { ...player.fieldMap, pos: node.id } }, `${node.kind} ${node.id}(시련 ${trial})`);
                assert.equal(result.logs, walked.logs, '기록이 늘지 않는다');
                assert.equal(result.pendingRelics, walked.pendingRelics);
                // 다시 마당으로 — 고르기가 다시 받아들여진다
                const summit = step(result, layout.summit);
                assert.deepEqual(summit.player, player, '마당을 다시 밟았다');
                revisited += 1;
            }
            assert.equal(revisited, layout.nodes.length - 1);
        }
    });
});

test('되돌아간 뒤 자동 걷기 · 자동 탐험 · 노드 단추를 켜도 막히거나 맴돌지 않는다 — 언제나 위로 오르고, 마당에 닿았던 지도는 자동 탐험을 이어 가지 않는다', () => {
    withThrowingRandom(() => {
        let stoppedAtChest = 0;
        for (let seed = 1; seed <= 40; seed += 1) {
            const base = stateOf(basePlayer());
            const field = { ...base.player.fieldMap, seed };
            const layout = getFieldNodeLayout(field, MAP);
            const chest = layout.nodes.find((node) => node.kind === 'chest');
            // 열린 상자까지 올랐다가 입구로 돌아왔다
            const visited = [layout.entrance, ...climbTo(layout, chest.id)];
            for (const from of visited) {
                let pos = from;
                for (let i = 0; pos !== layout.summit; i += 1) {
                    assert.ok(i <= layout.rows + 1, `씨앗 ${seed}: 자동 걷기가 맴돈다`);
                    const plan = planNodeAutoClimb(layout, pos, visited);
                    if (plan.kind === 'stop') {
                        assert.equal(plan.reason, 'chest');
                        const ahead = layout.nodes[pos].next.filter((id) => layout.nodes[id].kind === 'chest' && !visited.includes(id));
                        assert.ok(ahead.length > 0, '이미 연 상자 앞에서는 멈추지 않는다');
                        stoppedAtChest += 1;
                        break;
                    }
                    assert.ok(layout.nodes[pos].next.includes(plan.nodeId));
                    pos = plan.nodeId;
                }
                const route = planNodeRouteTo(layout, from, layout.summit, visited);
                if (from !== chest.id && layout.nodes[from].next.includes(chest.id) && layout.nodes[from].next.length === 1) assert.deepEqual(route, { kind: 'step', nodeId: chest.id });
                assert.notEqual(route.reason, 'unreachable');
            }
            // 상자를 다 연 지도에서는 어디서 켜도 마당까지 오른다
            const everything = layout.nodes.map((node) => node.id);
            for (const from of everything.filter((id) => id !== layout.summit)) {
                for (const plan of [(pos) => planNodeAutoClimb(layout, pos, everything), (pos) => planNodeRouteTo(layout, pos, layout.summit, everything)]) {
                    let pos = from;
                    for (let i = 0; i <= layout.rows + 1 && pos !== layout.summit; i += 1) pos = plan(pos).nodeId ?? pos;
                    assert.equal(pos, layout.summit, `씨앗 ${seed}: ${from}에서 마당에 닿지 못했다`);
                }
            }
            const running = { ...field, autoRun: true, pos: layout.entrance, visited };
            assert.equal(isFieldNodeAutoResumable(running, layout), true);
            assert.notEqual(planFieldNodeAutoRunStep(running, layout), null);
            assert.equal(isFieldNodeAutoResumable({ ...running, visited: [...visited, layout.summit] }, layout), false, '마당에 닿았던 지도');
        }
        assert.ok(stoppedAtChest > 0);
    });
});

test('조우 노드는 처리할 일 encounter를 남기고, 넘기면 탐험 한 번이다(조우 n번 = 탐험 n번)', async () => {
    const state = stateOf(basePlayer());
    const layout = layoutOf(state);
    const encounter = layout.nodes.find((node) => node.kind === 'encounter');
    const result = step(standOn(state, parentOf(layout, encounter.id).id), encounter.id);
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

test('상자 노드는 상자 전이다 — 보상은 상자 해시 그대로, 미믹은 처리할 일, 자동 탐험이면 보통 상자', () => {
    const plain = findChestSeed(false);
    const base = stateOf(basePlayer());
    const state = { ...base, player: { ...base.player, fieldMap: { ...base.player.fieldMap, seed: plain.seed } } };
    const layout = layoutOf(state);
    const opened = step(standOn(state, parentOf(layout, plain.chest.id).id), plain.chest.id);
    const reward = getFieldChestReward(LOC, MAP, plain.seed, plain.chest.chestId, false, 'plain');
    assert.deepEqual(opened.player.fieldMap.openedChests, [plain.chest.chestId]);
    assert.equal(opened.player.gold - state.player.gold, reward.gold, '보상은 상자 해시(getFieldChestReward) 그대로다');
    assert.ok(opened.logs.some((log) => log.type === 'success'));

    const mimic = findChestSeed(true, MIMIC_LOC, MIMIC_MAP.level, MIMIC_MAP.exits ?? []);
    const mimicBase = stateOf(basePlayer(MIMIC_LOC));
    const mimicState = { ...mimicBase, player: { ...mimicBase.player, fieldMap: { ...mimicBase.player.fieldMap, seed: mimic.seed } } };
    const mimicLayout = layoutOf(mimicState);
    const from = standOn(mimicState, parentOf(mimicLayout, mimic.chest.id).id);
    const woke = step(from, mimic.chest.id);
    assert.deepEqual(woke.player.fieldMap.pending, { kind: 'mimic', chestId: mimic.chest.chestId });
    const autoOpened = step(from, mimic.chest.id, { auto: true });
    assert.equal(autoOpened.player.fieldMap.pending, null, '자동 탐험에서는 미믹이 없다');
});

test('첫 상자 유물(B4)은 상자 전이가 함께 남긴다 — 미믹이 될 상자도 보통 상자 + 유물 제안 · 장부, 다음 미믹은 깨어난다', () => {
    const mimic = findChestSeed(true, MIMIC_LOC, MIMIC_MAP.level, MIMIC_MAP.exits ?? []);
    const fresh = basePlayer(MIMIC_LOC, { stats: { firstChestRelic: false, deaths: 0, relicCount: 0 } });
    const base = stateOf({ ...fresh, relics: [], fieldMap: { ...fresh.fieldMap, seed: mimic.seed } });
    const from = standOn(base, parentOf(layoutOf(base), mimic.chest.id).id);
    const opened = withThrowingRandom(() => step(from, mimic.chest.id));
    assert.equal(opened.player.fieldMap.pending, null, '계정 첫 상자는 미믹이 아니다');
    assert.ok(Array.isArray(opened.pendingRelics) && opened.pendingRelics.length > 0, '유물 제안이 열린다');
    assert.equal(opened.player.stats.firstChestRelic, true, '장부를 같은 전이가 남긴다');
    const again = step({ ...from, player: { ...from.player, stats: { ...from.player.stats, firstChestRelic: true } } }, mimic.chest.id);
    assert.deepEqual(again.player.fieldMap.pending, { kind: 'mimic', chestId: mimic.chest.chestId }, '장부가 있으면 같은 상자가 미믹이다');
});

test('지도 성격(B2)은 노드 지도의 입구에서 고르고, 고른 성격이 노드 종류를 정한다 — 한 걸음 뒤에는 닫힌다', () => {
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

test('오늘의 시련의 노드 지도에도 미믹이 없다 — 미믹이 될 상자가 보통 상자로 열린다', () => {
    const main = stateOf(basePlayer(CONSTANTS.START_LOCATION, { job: '전사', level: 17 }), { uid: 'owner-uid' });
    const trial = gameReducer(main, { type: AT.BEGIN_DAILY_TRIAL, payload: { now: NOW, saved: null } });
    const { loc, plan } = trial.player.fieldMap;
    // 시련 지역은 초반 구간일 수 있다 — 지역 규칙과 무관하게 상자 해시만으로 미믹이 될 상자를 고른다.
    const hashMimic = (at, seed, chestId) => deriveSeed(seed, at, chestId, 'mimic') / 4294967296 < BALANCE.FIELD_MIMIC_CHANCE;
    const mimic = findChestSeed(true, loc, plan.level, plan.exits, hashMimic);
    const seeded = { ...trial, player: { ...trial.player, fieldMap: { ...trial.player.fieldMap, seed: mimic.seed } } };
    const layout = layoutOf(seeded);
    const chest = layout.nodes.find((node) => node.kind === 'chest' && node.chestId === mimic.chest.chestId);
    const opened = step(standOn(seeded, parentOf(layout, chest.id).id), chest.id);
    assert.deepEqual(opened.player.fieldMap.openedChests, [mimic.chest.chestId]);
    assert.equal(opened.player.fieldMap.pending, null);
});

test('꼭대기 마당에 처음 닿으면 클리어한다 — 다시 닿아도 한 번', () => {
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

test('꼭대기 마당: 출구는 처리할 일 exit, 들어갈 수 없는 출구는 거절 기록, 마당이 아니면 동일 참조', () => {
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

test('꼭대기 마당: 다시 오르기는 같은 지역의 새 노드 지도(순번 + 1, 입구) — 처리할 일이 남으면 동일 참조', () => {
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

test('꼭대기 마당: 보스 문은 열렸을 때만 처리할 일 door이고, 넘기면 탐험과 같은 도전 카드다', () => {
    assert.ok(DOOR_LOC, '구역 보스가 있는 지도 지역');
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

test('하루 자동 탐험: 같은 전이가 값을 내고, 마당에 닿기 전에는 같은 지도에서 다시 켜도 횟수를 쓰지 않는다', () => {
    const cleared = basePlayer(LOC, {});
    const state = stateOf({ ...cleared, fieldClearedRegions: [LOC] });
    const started = gameReducer(state, { type: AT.FIELD_AUTO_START, payload: { now: NOW } });
    assert.equal(started.player.fieldMap.shape, 'node');
    assert.equal(started.player.fieldMap.autoRun, true);
    assert.equal(started.player.stats.fieldAutoRuns.used, 1);
    assert.equal(gameReducer(started, { type: AT.FIELD_AUTO_START, payload: { now: NOW } }), started, '이어 가기는 전이가 아니다');
});

test('오늘의 시련: 세 장 모두 노드 지도 — 오솔길도 조우이고, 마당의 출구가 다음 지도이며 다시 오르기는 없다', () => {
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
