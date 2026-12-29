import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { MSG } from '../src/data/messages.ts';
import { RELICS } from '../src/data/relics.ts';
import { createEventActions } from '../src/hooks/gameActions/eventActions.ts';
import { createExploreActions } from '../src/hooks/gameActions/exploreActions.ts';
import { createFieldActions } from '../src/hooks/gameActions/fieldActions.ts';
import { makeSharedHelpers } from '../src/hooks/gameActions/_shared.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { FIELD_BIOMES, getFieldBiome } from '../src/systems/fieldBiome.ts';
import { isFieldDoorOpen } from '../src/systems/fieldDoor.ts';
import { createFieldMapState, isFieldMapRegion } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { planFieldSweep } from '../src/systems/fieldNodeWalk.ts';
import { buildAreaBossChallengeCard } from '../src/utils/bossChallengeCard.ts';
import { getAreaBossName, getBossGaugeValue, isAreaBossChallengeable, markBossGaugeEvaded } from '../src/utils/bossGauge.ts';
import { getFieldAutoHeldText, getFieldWalkStopText, isFieldAutoHold, isFieldAutoWalkUnlocked } from '../src/utils/fieldAuto.ts';
import { calculateFullStats } from '../src/utils/statsCalculator.ts';

/**
 * 2026-11 오버월드 3단계(설계 docs/OVERWORLD_WALK_DESIGN_2026-11.md §11 · 소유자 결정 2026-11-16) — 모든 사냥 지역의 지도 ·
 * 바이옴 8종 · 보스 문 · 자동 걷기. 2026-12 노드 지도 전환으로 문은 칸이 아니라 꼭대기 마당의 고르기(`AT.FIELD_SUMMIT` door)이고,
 * 자동 걷기는 노드 지도의 자동 오르기다 — 오르는 길 · 상자 앞 멈춤은 field-node-map-core가 지킨다. 여기서는 3단계가 더한 규칙
 * (바이옴 · 문이 열리는 조건 · 문 카드 = 탐험 카드 · 물러남 · 지도 지역의 탐험 · 하루 자동 탐험과 문 · 자동 걷기 자격과 문구)을
 * 실제 모듈로 잰다.
 */

const FIELD_REGIONS = Object.entries(DB.MAPS).filter(([loc, map]) => isFieldMapRegion(loc, map)).map(([loc]) => loc);
const DOOR_LOC = '신성한 호수';
const DOOR_MAP = DB.MAPS[DOOR_LOC];
const ALL_CHAINS_DONE = Object.fromEntries(EVENT_CHAINS.map((chain) => [chain.id, chain.steps.length]));
const HARMLESS_RELIC = RELICS.find((relic) => relic.effect === 'gold_mult');
const HIGH = () => 0.99;
const NOW = 1;

const withThrowingRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('3단계 판정은 Math.random을 쓰지 않는다'); };
    try {
        return run();
    } finally {
        Math.random = original;
    }
};

const doorPlayer = (statsExtra = {}, overrides = {}) => {
    const player = {
        ...structuredClone(INITIAL_STATE.player),
        // 새 전투가 없던 게임의 계약이다 — 새 전투(기본 켬)의 계약은 forest-slice-* 시험이 맡는다
        settings: { forestSlice: false },
        name: '문지기', job: '나이트', level: 14, hp: 5_000, maxHp: 5_000, mp: 300, maxMp: 300, loc: DOOR_LOC,
        relics: [structuredClone(HARMLESS_RELIC)],
        eventChainProgress: { ...ALL_CHAINS_DONE },
        stats: {
            ...structuredClone(INITIAL_STATE.player.stats),
            visitedMaps: ['시작의 마을', DOOR_LOC],
            bossGauge: { [DOOR_LOC]: 1 },
            exploresByLocation: { [DOOR_LOC]: 10 },
            firstChestRelic: true,
            ...statsExtra,
        },
        ...overrides,
    };
    return { ...player, fieldMap: createFieldMapState(player, DOOR_LOC) };
};

const stateOf = (player, extra = {}) => ({
    ...structuredClone(INITIAL_STATE), bootStage: 'ready', logs: [], gameState: GS.IDLE, player, ...extra,
});

const harness = (state) => {
    let current = state;
    const dispatch = (action) => { current = gameReducer(current, action); };
    const addLog = (type, text) => dispatch({ type: AT.ADD_LOG, payload: { type, text } });
    return { get: () => current, dispatch, addLog };
};

const depsOf = (state, h, rng = HIGH) => ({
    player: state.player,
    gameState: state.gameState,
    currentEvent: state.currentEvent,
    uid: 'test-user',
    dispatch: h.dispatch,
    addLog: h.addLog,
    addStoryLog: () => {},
    getFullStats: () => calculateFullStats(h.get().player),
    rng,
});

const processPending = async (state) => {
    const h = harness(state);
    const deps = depsOf(state, h);
    await createFieldActions(deps, { explore: () => undefined, move: () => undefined }).processFieldPending();
    return h.get();
};

const choose = (state, index) => {
    const h = harness(state);
    createEventActions(depsOf(state, h), { emitUnlockedTitles: () => {} }).handleEventChoice(index);
    return h.get();
};

const explore = async (state) => {
    const h = harness(state);
    const deps = depsOf(state, h);
    await createExploreActions(deps, makeSharedHelpers({ player: state.player, dispatch: h.dispatch, addLog: h.addLog })).explore();
    return h.get();
};

const layoutOf = (player) => getFieldNodeLayout(player.fieldMap, DB.MAPS[player.fieldMap.loc]);

/** 꼭대기 마당에 세운다(밟은 노드는 입구 · 마당). */
const atSummit = (player) => {
    const { summit } = layoutOf(player);
    return { ...player, fieldMap: { ...player.fieldMap, pos: summit, visited: [0, summit] } };
};

const chooseDoor = (state) => gameReducer(state, {
    type: AT.FIELD_SUMMIT, payload: { seq: state.player.fieldMap.seq, choice: { kind: 'door' }, now: NOW },
});

// ── 지역 · 바이옴 ─────────────────────────────────────────────────────────────

test('바이옴: 지도 지역마다 8종 중 하나이고 8종 모두 쓰인다 — 길 잃은 여행은 폐허, 첫 숲은 2단계 그대로 숲', () => {
    const used = new Set();
    for (const loc of FIELD_REGIONS) {
        const biome = getFieldBiome(loc, DB.MAPS[loc]);
        assert.ok(FIELD_BIOMES.includes(biome), `${loc}: ${biome}`);
        used.add(biome);
        assert.equal(getFieldBiome(loc, DB.MAPS[loc], true), 'ruin', `${loc}: 길 잃은 여행이면 중립`);
    }
    assert.deepEqual([...used].sort(), [...FIELD_BIOMES].sort(), '바이옴 9종이 모두 어느 지역에 쓰인다');
    assert.equal(getFieldBiome('고요한 숲', DB.MAPS['고요한 숲']), 'forest');
});

// ── 보스 문 ──────────────────────────────────────────────────────────────────

test('문은 구역 보스에 도전할 수 있고 게이지가 찼을 때만 열린다 — 회피 기록은 문을 숨기지 않는다', () => {
    const player = doorPlayer();
    assert.equal(isAreaBossChallengeable(DOOR_MAP, player), true);
    assert.equal(isFieldDoorOpen(player, DOOR_LOC, DOOR_MAP), true);
    const notFull = doorPlayer({ bossGauge: { [DOOR_LOC]: 0.6 } });
    assert.equal(isFieldDoorOpen(notFull, DOOR_LOC, DOOR_MAP), false, '게이지가 차지 않았다');
    const defeated = doorPlayer({ areaBossDefeated: { [DOOR_MAP.boss]: true } });
    assert.equal(isAreaBossChallengeable(DOOR_MAP, defeated), false);
    assert.equal(isFieldDoorOpen(defeated, DOOR_LOC, DOOR_MAP), false, '이미 잡은 구역 보스(임무가 부르지 않음)');
    const evaded = { ...player, stats: markBossGaugeEvaded(player, DOOR_LOC) };
    assert.equal(isFieldDoorOpen(evaded, DOOR_LOC, DOOR_MAP), true, '회피 기록(탐험 카드의 억제)은 문을 숨기지 않는다');
    const noBoss = FIELD_REGIONS.find((loc) => !getAreaBossName(DB.MAPS[loc]));
    if (noBoss) assert.equal(isFieldDoorOpen({ ...player, loc: noBoss }, noBoss, DB.MAPS[noBoss]), false, `${noBoss}: 구역 보스 없음`);
});

test('꼭대기 마당에서 문을 고르면 처리할 일이 남고(탐험 수 · 위치 그대로), 닫혀 있으면 고를 수 없다 — 난수 없음', () => {
    const player = atSummit(doorPlayer());
    const state = stateOf(player);
    const chosen = withThrowingRandom(() => chooseDoor(state));
    assert.deepEqual(chosen.player.fieldMap.pending, { kind: 'door' });
    assert.equal(chosen.player.fieldMap.pos, player.fieldMap.pos, '문은 걸음이 아니다');
    assert.equal(chosen.player.stats.explores, player.stats.explores);

    const closed = stateOf({ ...player, stats: { ...player.stats, bossGauge: { [DOOR_LOC]: 0.5 } } });
    assert.equal(chooseDoor(closed), closed, '닫힌 문은 동일 참조');
    const notSummit = stateOf(doorPlayer());
    assert.equal(chooseDoor(notSummit), notSummit, '마당이 아니면 문이 없다');
});

test('문의 처리할 일은 탐험의 카드와 같은 카드를 열고, 도전은 같은 구역 보스 전투다', async () => {
    const player = atSummit(doorPlayer());
    const chosen = chooseDoor(stateOf(player));
    const opened = await processPending(chosen);
    assert.equal(opened.gameState, GS.EVENT);
    assert.equal(opened.player.fieldMap.pending, null, '처리할 일은 지운 뒤 넘긴다');
    const expected = buildAreaBossChallengeCard(chosen.player, DOOR_MAP, { door: true });
    assert.deepEqual(opened.currentEvent, expected);
    assert.equal(opened.currentEvent.isBossGaugeChallenge, true);
    assert.equal(opened.currentEvent.bossName, DOOR_MAP.boss);
    // 문 카드와 탐험 카드는 물러남 문구만 다르다(위협 · 보스 · 도전 선택지 같다).
    const exploreCard = buildAreaBossChallengeCard(chosen.player, DOOR_MAP);
    assert.equal(opened.currentEvent.desc, exploreCard.desc);
    assert.deepEqual(opened.currentEvent.choices[0], exploreCard.choices[0]);
    assert.equal(opened.player.stats.explores, player.stats.explores, '문은 탐험이 아니다');

    const fought = choose(opened, 0);
    assert.equal(fought.gameState, GS.COMBAT);
    assert.equal(fought.enemy?.isBoss, true);
    assert.equal(fought.enemy?.baseName, DOOR_MAP.boss, '카드의 보스와 같은 구역 보스');
    assert.equal(getBossGaugeValue(fought.player, DOOR_LOC), 0, '도전하면 게이지가 비워진다(문이 닫힌다)');
});

test('문 앞에서 물러나면 지도로 돌아간다 — 게이지 · 문 그대로, 회피 기록 · 이어지는 탐험 롤 없음, 난수 없음', async () => {
    const player = atSummit(doorPlayer());
    const opened = await processPending(chooseDoor(stateOf(player)));
    const avoided = withThrowingRandom(() => choose(opened, 1));
    assert.equal(avoided.gameState, GS.IDLE);
    assert.equal(avoided.currentEvent, null);
    assert.equal(avoided.enemy, null);
    assert.equal(getBossGaugeValue(avoided.player, DOOR_LOC), 1);
    assert.equal(avoided.player.stats.bossGaugeEvadedAt?.[DOOR_LOC], undefined, '회피 기록을 남기지 않는다');
    assert.ok(avoided.logs.some((log) => log.text === MSG.FIELD_DOOR_AVOID_LOG));
    assert.equal(isFieldDoorOpen(avoided.player, DOOR_LOC, DOOR_MAP), true, '문은 남는다');
    assert.equal(avoided.player.fieldMap.pos, layoutOf(player).summit, '마당에 그대로 선다');
    assert.deepEqual(chooseDoor(avoided).player.fieldMap.pending, { kind: 'door' }, '다시 문을 고를 수 있다');
});

test('지도 지역의 탐험(조우)은 카드를 띄우지 않는다 — 게이지가 차 있어도 다음 분기로 간다', async () => {
    const player = doorPlayer();
    const after = await explore(stateOf(player));
    assert.notEqual(after.currentEvent?.isBossGaugeChallenge, true);
    assert.equal(after.player.stats.explores, player.stats.explores + 1);
});

test('하루 자동 탐험의 걸음은 문을 고르지 않는다 — 문이 열려 있어도 마당에서 멈추고 처리할 일이 없다', () => {
    const start = stateOf({ ...doorPlayer(), fieldClearedRegions: [DOOR_LOC] });
    let state = gameReducer(start, { type: AT.FIELD_AUTO_START, payload: { now: NOW } });
    assert.equal(state.player.fieldMap.autoRun, true);
    const layout = layoutOf(state.player);
    for (let guard = 0; guard < layout.nodes.length; guard += 1) {
        const nodeId = planFieldSweep(layout, state.player.fieldMap);
        if (nodeId === null) break;
        state = gameReducer(state, { type: AT.FIELD_STEP, payload: { nodeId, auto: true, now: NOW } });
        assert.notDeepEqual(state.player.fieldMap.pending, { kind: 'door' }, '자동 탐험은 문을 고르지 않는다');
        // 조우 · 미믹은 이 시험의 관심 밖 — 처리할 일을 지우고 계속 오른다.
        if (state.player.fieldMap.pending) state = { ...state, player: { ...state.player, fieldMap: { ...state.player.fieldMap, pending: null } } };
    }
    assert.equal(state.player.fieldMap.pos, layout.summit, '자동 탐험은 마당까지 오른다');
    assert.equal(state.player.fieldMap.pending, null);
    assert.equal(isFieldDoorOpen(state.player, DOOR_LOC, DOOR_MAP), true, '문은 열린 채 사람의 고르기를 기다린다');
});

// ── 자동 걷기 ─────────────────────────────────────────────────────────────────
// 지도 전체를 도는 순서(`planFieldSweep`)는 field-node-map-core가, 기다림 · 지도 위의 싸움은 wild-walk-contract가 지킨다.

test('자동 걷기: 첫 전직 뒤에만 쓰고, 멈춤 문구는 이유만 말하고 행동을 권하지 않는다', () => {
    assert.equal(isFieldAutoWalkUnlocked({ job: '모험가' }), false);
    assert.equal(isFieldAutoWalkUnlocked({ job: '전사' }), true);
    const player = doorPlayer();
    for (const reason of ['stuck', 'summit']) {
        assert.equal(getFieldWalkStopText(reason, player), MSG.FIELD_WALK_STOPPED(MSG.FIELD_WALK_STOP_REASON[reason]));
    }
    assert.equal(getFieldWalkStopText('manual', player), MSG.FIELD_WALK_STOPPED_MANUAL);
    assert.equal(getFieldWalkStopText('bag_full', player), MSG.FIELD_WALK_STOPPED(MSG.FIELD_AUTO_STOP_REASON.bag_full));
    // 고르거나 싸울 차례는 기다리고, 돌볼 것이 생기면 꺼진다
    for (const reason of ['boss', 'elite', 'champion', 'not_one_shot', 'status']) {
        assert.equal(isFieldAutoHold(reason), true, reason);
        assert.equal(getFieldAutoHeldText(reason), MSG.FIELD_AUTO_HELD(MSG.FIELD_AUTO_HELD_REASON[reason]));
    }
    for (const reason of ['mode', 'event', 'relic_choice', 'decision_card']) assert.equal(isFieldAutoHold(reason), true, reason);
    for (const reason of ['hp_low', 'mp_low', 'bag_full', 'defeat', 'safe_zone', 'locked']) assert.equal(isFieldAutoHold(reason), false, reason);
    assert.ok(BALANCE.FIELD_AUTO_WALK_STEP_MS > 0);
});
