import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { CombatEngine } from '../src/systems/CombatEngine.ts';
import { resolveCombatActionTurn } from '../src/systems/combatActionTurn.ts';
import {
    buildFieldMimic,
    getFieldChestReward,
    getFieldMimicHpMult,
    getFieldRegionMaterials,
    grantFieldChestReward,
    isFieldChestMimic,
    isFieldMimicRegion,
    pickFieldMimicGear,
    settleFieldMimicVictory,
} from '../src/systems/fieldChest.ts';
import { createFieldActions } from '../src/hooks/gameActions/fieldActions.ts';
import { canEquip } from '../src/utils/equipmentValidation.ts';
import { MSG } from '../src/data/messages.ts';
import { getFieldAutoAvailability, getFieldAutoButtonText, getFieldAutoLockText } from '../src/utils/fieldAuto.ts';
import { getSellPrice } from '../src/utils/equipmentUtils.ts';
import { findItemByName, makeItem } from '../src/utils/gameUtils.ts';
import { getInventoryCapacity } from '../src/utils/inventoryCapacity.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { planNodeChestRoute } from '../src/systems/fieldNodeWalk.ts';
import { spawnEnemy } from '../src/utils/exploreUtils.ts';
import { getProtocolDayKey } from '../src/utils/protocolCycle.ts';
import { createDomainRandom } from '../src/utils/seededRandom.ts';

// 2026-11 지역 지도 걷기 — 설계 docs/OVERWORLD_WALK_DESIGN_2026-11.md §9 계약 5 ~ 10(리듀서 전이 · 범위 · 미믹 · 자동 탐험).
//   지도는 2026-12부터 노드 지도다(NODE_MAP_RULES) — 걸음은 `AT.FIELD_STEP { nodeId }`이고, 걸음 · 조우 · 꼭대기 마당의 리듀서
//   경로는 node-map-game-path-contract가 잡는다. 이 파일은 세이브 봉투 · 범위 · 미믹 · 상자 보상 · 하루 자동 탐험을 잡는다.

// 초반 구간 지역의 상자는 미믹이 아니다(원장 §202) — 미믹을 다루는 이 파일은 미믹이 나오는 첫 지도 지역에서 걷는다.
const LOC = BALANCE.FIELD_MAP_REGIONS.find((loc) => isFieldMimicRegion(loc));
const MAP = DB.MAPS[LOC];
const NOW = Date.UTC(2026, 10, 13, 3, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const clone = (value) => structuredClone(value);

const basePlayer = (overrides = {}) => {
    const player = {
        ...clone(INITIAL_STATE.player),
        // 새 전투가 없던 게임의 계약이다 — 새 전투(기본 켬)의 계약은 forest-slice-* 시험이 맡는다
        settings: { forestSlice: false },
        name: '걷는 사람',
        job: '전사',
        level: 10,
        loc: LOC,
        hp: 500,
        maxHp: 500,
        mp: 100,
        maxMp: 100,
        inv: [],
        ...overrides,
    };
    // 첫 여정의 첫 상자(유물 고르기 · 미믹 아님)를 이미 받은 계정이다 — 그 계약은 first-chest-relic-contract가 맡는다.
    player.stats = { ...player.stats, firstChestRelic: true };
    return { ...player, fieldMap: overrides.fieldMap === undefined ? createFieldMapState(player, LOC) : overrides.fieldMap };
};

const stateOf = (player, extra = {}) => ({ ...clone(INITIAL_STATE), bootStage: 'ready', gameState: GS.IDLE, player, ...extra });
const layoutOf = (field) => getFieldNodeLayout(field, MAP);
const step = (state, nodeId, extra = {}) => gameReducer(state, { type: AT.FIELD_STEP, payload: { nodeId, auto: false, now: NOW, ...extra } });

/** 상자 노드로 이어지는 아래 층 노드에 세운다 — 그 상자 노드 번호로 걸으면 상자를 연다. */
const belowChest = (field, layout, chest) => {
    const parent = layout.nodes.find((node) => node.next.includes(chest.id));
    if (!parent) throw new Error('상자로 이어지는 노드가 없다');
    return { ...field, pos: parent.id, visited: [...new Set([...field.visited, parent.id])].sort((a, b) => a - b) };
};

/** 미믹 상자가 있는 지도 씨앗을 찾는다(해시라 결정론). `chest`는 상자 노드(`chestId`가 상자 번호). */
const findMimicSeed = () => {
    for (let seed = 1; seed < 20000; seed += 1) {
        const layout = generateFieldNodeMap(LOC, seed, MAP.level, MAP.exits ?? []);
        const chest = layout.nodes.find((node) => node.kind === 'chest' && isFieldChestMimic(LOC, seed, node.chestId));
        if (chest) return { seed, chest };
    }
    throw new Error('미믹 상자가 있는 씨앗이 없다');
};

const withThrowingRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('지도 판정은 Math.random을 쓰지 않는다'); };
    try {
        return run();
    } finally {
        Math.random = original;
    }
};

test('계약 5: 지도 · 처리할 일은 player 안이라 세이브 봉투로 복원된다(조우 · 미믹 처리할 일 포함)', () => {
    const { seed, chest } = findMimicSeed();
    const fresh = basePlayer();
    for (const pending of [{ kind: 'mimic', chestId: chest.chestId }, { kind: 'encounter' }]) {
        const field = { ...belowChest({ ...fresh.fieldMap, seed }, layoutOf({ ...fresh.fieldMap, seed }), chest), openedChests: [chest.chestId], pending };
        const player = basePlayer({ fieldMap: field });
        const loaded = gameReducer(clone(INITIAL_STATE), {
            type: AT.LOAD_DATA,
            payload: { player: clone(player), gameState: GS.IDLE, enemy: null, quickSlots: [] },
        });
        assert.deepEqual(loaded.player.fieldMap, player.fieldMap, `지도는 그대로 돌아온다(${pending.kind})`);
        assert.equal(loaded.gameState, GS.IDLE);
    }
});

test('계약 6: 지도 · 클리어 기록은 여정 범위, 그날 쓴 자동 탐험 횟수는 계정 범위다', () => {
    const autoRuns = { day: getProtocolDayKey(new Date(NOW)), used: 2 };
    const player = basePlayer({
        fieldClearedRegions: [LOC],
        stats: { ...clone(INITIAL_STATE.player.stats), fieldAutoRuns: autoRuns },
        meta: { ...clone(INITIAL_STATE.player.meta), prestigeRank: 0, endgame: { lastEndgameReceiptKey: 'k' } },
    });
    const died = CombatEngine.handleDefeat(clone(player), clone(INITIAL_STATE.player), () => 0.5, () => NOW).updatedPlayer;
    const reset = gameReducer(stateOf(clone(player)), { type: AT.RESET_GAME }).player;
    const ascended = gameReducer(
        stateOf(clone(player), { gameState: GS.ASCENSION }),
        { type: AT.ASCEND, payload: { expectedPrestigeRank: 0, sourceReceiptKey: 'k', seed: 1, challengeModifiers: [] } },
    ).player;
    for (const [label, next] of [['사망', died], ['다시 시작', reset], ['계승', ascended]]) {
        assert.ok(!next.fieldMap, `${label}: 지도가 남지 않는다`);
        assert.deepEqual(next.fieldClearedRegions ?? [], [], `${label}: 클리어 기록이 남지 않는다`);
        assert.deepEqual(next.stats.fieldAutoRuns, autoRuns, `${label}: 그날 쓴 자동 탐험 횟수는 되돌아오지 않는다`);
    }
});

test('계약 7: 걷기 · 상자 · 미믹 판정은 게임 난수를 쓰지 않고 탐험 수 · 기세를 바꾸지 않는다', () => {
    const player = basePlayer();
    const layout = layoutOf(player.fieldMap);
    const state = stateOf(player);
    let current = state;
    withThrowingRandom(() => {
        // 상자가 가장 많은 길을 손으로 오른다 — 조우 · 미믹은 처리할 일만 지운다(그 처리는 explore() · 전투 시작의 몫이다).
        for (const nodeId of planNodeChestRoute(layout, layout.entrance)) {
            const next = step(current, nodeId);
            assert.notEqual(next, current, `노드 ${nodeId}로 걷는다`);
            const pending = next.player.fieldMap.pending;
            current = pending ? gameReducer(next, { type: AT.FIELD_CLEAR_PENDING, payload: { kind: pending.kind } }) : next;
        }
    });
    assert.equal(current.player.fieldMap.pos, layout.summit);
    assert.equal(current.player.fieldMap.openedChests.length, layout.targets.chests, '길의 상자를 모두 열었다');
    assert.equal(current.player.stats.explores, state.player.stats.explores, '걷기는 탐험 수를 세지 않는다(조우 = explore()가 센다)');
    assert.deepEqual(current.player.stats.difficultyNotice, state.player.stats.difficultyNotice);
    // 같은 지도 · 상자는 언제나 같은 미믹 여부 · 보상이다(다시 불러와 바꿀 수 없다).
    for (const chest of layout.nodes.filter((node) => node.kind === 'chest')) {
        assert.equal(isFieldChestMimic(LOC, player.fieldMap.seed, chest.chestId), isFieldChestMimic(LOC, player.fieldMap.seed, chest.chestId));
        assert.deepEqual(
            getFieldChestReward(LOC, MAP, player.fieldMap.seed, chest.chestId),
            getFieldChestReward(LOC, MAP, player.fieldMap.seed, chest.chestId),
        );
    }
});

test('계약 7: 미믹 비율은 상자의 약 2%다(해시 분포 — 고위험 고보상이라 드물다)', () => {
    let mimics = 0;
    const samples = 20000;
    for (let index = 0; index < samples; index += 1) {
        if (isFieldChestMimic(LOC, index * 7919 + 3, index % 7)) mimics += 1;
    }
    const rate = mimics / samples;
    assert.ok(Math.abs(rate - BALANCE.FIELD_MIMIC_CHANCE) < 0.005, `미믹 비율 ${rate}`);
});

test('계약 8: 손으로 연 미믹 상자는 미믹 처리할 일, 자동 탐험이 연 같은 상자는 보통 상자다', () => {
    const { seed, chest } = findMimicSeed();
    const fresh = basePlayer();
    const field = { ...fresh.fieldMap, seed };
    const player = basePlayer({ fieldMap: belowChest(field, layoutOf(field), chest) });

    const manual = step(stateOf(player), chest.id);
    assert.deepEqual(manual.player.fieldMap.pending, { kind: 'mimic', chestId: chest.chestId });
    assert.ok(manual.player.fieldMap.openedChests.includes(chest.chestId), '미믹 상자도 연 상자다(다시 만나지 않는다)');
    assert.equal(manual.player.gold, player.gold, '미믹 상자는 열 때 보상을 주지 않는다');

    const auto = step(stateOf(player), chest.id, { auto: true });
    assert.equal(auto.player.fieldMap.pending, null, '자동 탐험에는 미믹이 없다');
    assert.ok(auto.player.fieldMap.openedChests.includes(chest.chestId));
    assert.ok(auto.player.gold > player.gold, '보통 상자 보상을 받는다');

    const cleared = gameReducer(manual, { type: AT.FIELD_CLEAR_PENDING, payload: { kind: 'mimic' } });
    assert.equal(cleared.player.fieldMap.pending, null);
    const wrongKind = gameReducer(manual, { type: AT.FIELD_CLEAR_PENDING, payload: { kind: 'encounter' } });
    assert.equal(wrongKind, manual, '다른 종류는 지우지 않는다(동일 참조)');
});

test('대기 상태가 아니거나 지도 지역이 아니면 걷지 않는다(동일 참조)', () => {
    // 처리할 일이 남은 걸음 · 되돌아가기 · 층 건너뛰기는 node-map-game-path-contract가 잡는다.
    const player = basePlayer();
    const first = layoutOf(player.fieldMap).nodes[0].next[0];
    assert.notEqual(step(stateOf(player), first), stateOf(player), '대기 상태에서는 걷는다');
    for (const gameState of [GS.COMBAT, GS.EVENT, GS.SHOP]) {
        const busy = stateOf(player, { gameState });
        assert.equal(step(busy, first), busy, gameState);
    }
    const choosing = stateOf(player, { pendingRelics: [{ id: 'r' }] });
    assert.equal(step(choosing, first), choosing, '유물을 고르는 동안');
    const elsewhere = stateOf({ ...player, loc: CONSTANTS.START_LOCATION });
    assert.equal(step(elsewhere, first), elsewhere, '지도 지역이 아니다');
    const stale = stateOf({ ...player, fieldMap: { ...player.fieldMap, loc: BALANCE.FIELD_MAP_REGIONS[1] } });
    assert.equal(step(stale, first), stale, '다른 지역의 지도');
    const noNode = stateOf(player);
    assert.equal(gameReducer(noNode, { type: AT.FIELD_STEP, payload: { now: NOW } }), noNode, '노드 번호가 없는 걸음');
});

test('계약 9: 자동 탐험은 클리어한 지역에서만, 하루 무료 5 + 골드 1 + 크리스탈 3, 같은 지도의 이어 가기는 횟수 · 값을 쓰지 않는다', () => {
    const start = (state, now = NOW) => gameReducer(state, { type: AT.FIELD_AUTO_START, payload: { now } });
    // 꼭대기 마당에 닿은 자동 탐험 지도는 끝났다 — 다시 켜면 새 지도 · 횟수다.
    const finish = (s) => ({ ...s, player: { ...s.player, fieldMap: { ...s.player.fieldMap, pos: layoutOf(s.player.fieldMap).summit } } });
    const uncleared = stateOf(basePlayer());
    assert.equal(start(uncleared), uncleared, '클리어하지 않은 지역은 거부한다');

    const level = 10;
    const goldCost = level * BALANCE.FIELD_AUTO_EXTRA_GOLD_PER_LEVEL;
    const crystalCosts = BALANCE.FIELD_AUTO_EXTRA_CRYSTAL_COSTS;
    const crystalTotal = crystalCosts.reduce((sum, cost) => sum + cost, 0);
    let state = stateOf(basePlayer({ level, fieldClearedRegions: [LOC], gold: goldCost + 7, premiumCurrency: crystalTotal + 3 }));
    const firstSeq = state.player.fieldMap.seq;
    state = start(state);
    assert.equal(state.player.fieldMap.autoRun, true);
    assert.equal(state.player.fieldMap.seq, firstSeq + 1, '새 지도에서 시작한다');
    assert.equal(state.player.stats.fieldAutoRuns.used, 1);

    const resumed = start(state);
    assert.equal(resumed, state, '꼭대기 마당에 닿지 않은 자동 탐험 지도에서는 다시 켜도 횟수를 쓰지 않는다');

    for (let used = 2; used <= BALANCE.FIELD_AUTO_RUNS_PER_DAY; used += 1) {
        state = start(finish(state));
        assert.equal(state.player.stats.fieldAutoRuns.used, used);
    }
    assert.equal(state.player.gold, goldCost + 7, '무료 횟수는 값을 내지 않는다');
    assert.equal(state.player.premiumCurrency, crystalTotal + 3);

    // 무료를 다 쓰면 골드 한 번 — 낼 수 없으면 거부한다.
    const broke = finish({ ...state, player: { ...state.player, gold: goldCost - 1 } });
    assert.equal(start(broke), broke, '골드가 모자라면 거부한다(동일 참조)');
    state = start(finish(state));
    assert.equal(state.player.gold, 7, '골드 한 번은 레벨 × 200');
    assert.equal(state.player.premiumCurrency, crystalTotal + 3);
    assert.equal(state.player.stats.fieldAutoRuns.used, BALANCE.FIELD_AUTO_RUNS_PER_DAY + 1);
    assert.equal(start(state), state, '값을 내고 시작한 지도의 이어 가기도 다시 내지 않는다');

    // 그 뒤 크리스탈이 점점 비싸진다.
    let crystals = crystalTotal + 3;
    for (const cost of crystalCosts) {
        const short = finish({ ...state, player: { ...state.player, premiumCurrency: cost - 1 } });
        assert.equal(start(short), short, `크리스탈 ${cost}이 모자라면 거부한다`);
        state = start(finish(state));
        crystals -= cost;
        assert.equal(state.player.premiumCurrency, crystals, `크리스탈 ${cost}`);
        assert.equal(state.player.gold, 7, '크리스탈 차례에는 골드를 쓰지 않는다');
    }
    const exhausted = finish({ ...state, player: { ...state.player, gold: 999999, premiumCurrency: 9999 } });
    assert.equal(start(exhausted), exhausted, '무료 + 골드 + 크리스탈을 다 쓰면 그날은 거부한다');
    assert.equal(exhausted.player.stats.fieldAutoRuns.used, BALANCE.FIELD_AUTO_RUNS_PER_DAY + BALANCE.FIELD_AUTO_EXTRA_GOLD_RUNS + crystalCosts.length);

    const nextDay = start(exhausted, NOW + DAY);
    assert.equal(nextDay.player.stats.fieldAutoRuns.used, 1, '다음 날 다시 무료부터');
    assert.equal(nextDay.player.gold, 999999, '다음 날 첫 번은 무료');
    assert.equal(nextDay.player.stats.fieldAutoRuns.day, getProtocolDayKey(new Date(NOW + DAY)));
});

test('계약 9: 자동 탐험 단추 · 잠금 문구는 리듀서와 같은 값을 읽는다', () => {
    const level = 12;
    const make = (used, extra = {}) => basePlayer({
        level,
        fieldClearedRegions: [LOC],
        stats: { ...clone(INITIAL_STATE.player.stats), fieldAutoRuns: { day: getProtocolDayKey(new Date(NOW)), used } },
        ...extra,
    });
    const free = BALANCE.FIELD_AUTO_RUNS_PER_DAY;
    const view = (player) => getFieldAutoAvailability(player, LOC, null, null, NOW);
    assert.equal(getFieldAutoButtonText(view(make(0))), MSG.FIELD_AUTO_BUTTON(free, free));
    const goldView = view(make(free, { gold: 0 }));
    assert.deepEqual(goldView.cost, { currency: 'gold', amount: level * BALANCE.FIELD_AUTO_EXTRA_GOLD_PER_LEVEL });
    assert.equal(goldView.lock, 'no_gold');
    assert.equal(getFieldAutoButtonText(goldView), MSG.FIELD_AUTO_BUTTON_GOLD(level * BALANCE.FIELD_AUTO_EXTRA_GOLD_PER_LEVEL));
    assert.equal(getFieldAutoLockText(goldView.lock, goldView.cost), MSG.FIELD_AUTO_LOCKED_NO_GOLD(level * BALANCE.FIELD_AUTO_EXTRA_GOLD_PER_LEVEL));
    const crystalView = view(make(free + 1, { premiumCurrency: 100 }));
    assert.deepEqual(crystalView.cost, { currency: 'crystal', amount: BALANCE.FIELD_AUTO_EXTRA_CRYSTAL_COSTS[0] });
    assert.equal(crystalView.lock, null);
    const done = view(make(free + 1 + BALANCE.FIELD_AUTO_EXTRA_CRYSTAL_COSTS.length, { gold: 1e9, premiumCurrency: 1e9 }));
    assert.equal(done.lock, 'no_runs');
    assert.equal(done.cost, null);
});

test('상자 소모품은 같은 이름이 이미 가방에 있으면 판매가 골드로 바뀌고, 없으면 그대로 들어온다(원장 §175)', () => {
    const reward = { gold: 40, items: ['하급 체력 물약', '하급 마나 물약'] };
    const potion = findItemByName('하급 체력 물약');
    const rng = createDomainRandom(1, LOC, 1, 'chest-item');
    const owned = basePlayer({ gold: 0, inv: [makeItem(potion, rng, () => NOW)] });
    const grant = grantFieldChestReward(owned, reward, createDomainRandom(1, LOC, 1, 'chest-item'), NOW);
    assert.deepEqual(grant.converted, ['하급 체력 물약']);
    assert.deepEqual(grant.admitted, ['하급 마나 물약']);
    assert.equal(grant.gold, 40 + getSellPrice(potion));
    assert.equal(grant.player.gold, 40 + getSellPrice(potion));
    assert.equal(grant.player.inv.length, 2, '가진 물약은 하나 그대로, 마나 물약 하나만 더해진다');
    assert.ok(MSG.FIELD_CHEST_OPENED(grant.gold, grant.admitted, grant.converted).includes('하급 체력 물약(골드로 바꿈)'));

    const empty = basePlayer({ gold: 0, inv: [] });
    const fresh = grantFieldChestReward(empty, reward, createDomainRandom(1, LOC, 1, 'chest-item'), NOW);
    assert.deepEqual(fresh.converted, []);
    assert.deepEqual(fresh.admitted, reward.items);
    assert.equal(fresh.gold, 40);

    // 가방이 가득 차도 이미 가진 소모품은 두고 오지 않고 골드가 된다. 재료는 바꾸지 않는다.
    const material = getFieldRegionMaterials(MAP)[0];
    const capacity = getInventoryCapacity(owned);
    const full = basePlayer({ gold: 0, inv: Array.from({ length: capacity }, () => makeItem(potion, rng, () => NOW)) });
    const fullGrant = grantFieldChestReward(full, { gold: 0, items: ['하급 체력 물약', material] }, createDomainRandom(1, LOC, 1, 'chest-item'), NOW);
    assert.deepEqual(fullGrant.converted, ['하급 체력 물약']);
    assert.deepEqual(fullGrant.dropped, [material]);
    assert.equal(fullGrant.player.inv.length, capacity);
});

test('계약 10: 미믹 생명은 지역 레벨에 비례하고(6 + 1.2 × 레벨, 최대 ×36) 공격력 · 경험 · 골드는 정예 배율이며 정예 목격 칭호를 남기지 않는다', () => {
    const player = basePlayer();
    const ref = { loc: LOC, seed: 42, chestId: 1 };
    const levelOf = (map) => (Array.isArray(map.level) ? map.level[0] : map.level);
    const late = Object.keys(DB.MAPS).find((name) => {
        const map = DB.MAPS[name];
        return map.type !== 'safe' && typeof levelOf(map) === 'number' && levelOf(map) > BALANCE.EARLY_ELITE_LEVEL_CAP + 25;
    });
    // 초반 구간 지역은 새 미믹이 없지만(§202) 이전 세이브에 기다리던 미믹은 그 배율로 만든다 — 개체 규칙은 그대로다.
    const cases = [[BALANCE.FIELD_MAP_REGIONS[0], BALANCE.FIELD_MIMIC_EARLY_ATK_MULT], [late, BALANCE.FIELD_MIMIC_ATK_MULT]];
    // 비례 · 상한: 레벨이 오르면 두꺼워지고 상한에서 멈춘다. 초반 구간도 정예보다 훨씬 두껍다(한 방에 끝나지 않는다).
    assert.equal(getFieldMimicHpMult(1), BALANCE.FIELD_MIMIC_HP_MULT_BASE + BALANCE.FIELD_MIMIC_HP_MULT_PER_LEVEL);
    assert.ok(getFieldMimicHpMult(20) > getFieldMimicHpMult(5));
    assert.equal(getFieldMimicHpMult(60), BALANCE.FIELD_MIMIC_HP_MULT_MAX);
    assert.ok(getFieldMimicHpMult(1) > BALANCE.FIELD_MIMIC_ATK_MULT * 2);
    for (const [loc, atkMult] of cases) {
        const mapData = DB.MAPS[loc];
        const mimic = buildFieldMimic(player, mapData, { ...ref, loc });
        assert.ok(mimic, loc);
        // 바탕 개체 — buildFieldMimic과 같은 상자 도메인 난수로 만든 그 지역 '미믹'
        const base = spawnEnemy(mapData, player, [], { addLog: () => undefined }, {
            storyMonster: '미믹',
            rng: createDomainRandom(ref.seed, loc, ref.chestId, 'mimic-spawn'),
        }).mStats;
        assert.ok(base, loc);
        const hpMult = getFieldMimicHpMult(levelOf(mapData));
        assert.equal(mimic.maxHp, Math.floor(base.maxHp * hpMult), `${loc}: 생명 ×${hpMult}`);
        assert.equal(mimic.atk, Math.floor(base.atk * atkMult), `${loc}: 공격력 ×${atkMult}`);
        assert.equal(mimic.exp, Math.floor(base.exp * atkMult), `${loc}: 경험은 정예 배율`);
        assert.equal(mimic.gold, Math.floor(base.gold * atkMult), `${loc}: 골드는 정예 배율`);
        assert.ok(!mimic.isElite, `${loc}: 정예 목격 칭호를 남기지 않는다`);
        assert.ok(mimic.phase2, `${loc}: 정예처럼 격노한다`);
        assert.deepEqual(mimic.fieldMimic, { ...ref, loc });
        assert.deepEqual(buildFieldMimic(player, mapData, { ...ref, loc }), mimic, '같은 상자는 같은 미믹이다');
    }
});

test('계약 10: 미믹 승리 보상은 골드 5배 · 지역 재료 · 강화 재료 2개 · 착용할 수 있는 이 직업 장비이고 전투 난수와 무관하다', () => {
    const player = basePlayer({ gold: 0 });
    const ref = { loc: LOC, seed: 4242, chestId: 2 };
    const plain = getFieldChestReward(LOC, MAP, ref.seed, ref.chestId);
    const mimicReward = getFieldChestReward(LOC, MAP, ref.seed, ref.chestId, true);
    assert.equal(mimicReward.gold, plain.gold * BALANCE.FIELD_MIMIC_GOLD_MULT);
    assert.equal(plain.guaranteed, undefined, '보통 상자에는 확정 보상이 없다');
    assert.deepEqual(mimicReward.guaranteed, Array(BALANCE.FIELD_MIMIC_ENHANCE_MATERIALS).fill(CONSTANTS.ENHANCE_MATERIAL_NAME));
    assert.ok(mimicReward.items.some((name) => getFieldRegionMaterials(MAP).includes(name)), '지역 재료 확정');

    const gear = pickFieldMimicGear(player, MAP, ref);
    assert.ok(gear, '장비 하나를 고른다');
    const gearItem = findItemByName(gear);
    assert.ok(['weapon', 'armor', 'shield'].includes(gearItem.type) || gearItem.tier, gear);
    assert.equal(canEquip(gearItem, player, {}).ok, true, `${gear}: 지금 착용할 수 있다`);

    const settled = settleFieldMimicVictory(player, { fieldMimic: ref }, NOW);
    assert.equal(settled.player.gold, mimicReward.gold);
    const names = settled.player.inv.map((item) => item.name);
    assert.equal(names.filter((name) => name === CONSTANTS.ENHANCE_MATERIAL_NAME).length, BALANCE.FIELD_MIMIC_ENHANCE_MATERIALS);
    assert.ok(names.includes(gear), '장비가 가방에 들어온다');
    assert.equal(names.length, mimicReward.items.length + BALANCE.FIELD_MIMIC_ENHANCE_MATERIALS + 1);
    assert.deepEqual(
        settleFieldMimicVictory(player, { fieldMimic: ref }, NOW).player.inv.map((item) => item.name),
        names,
        '같은 상자 · 같은 직업은 같은 보상이다',
    );
    assert.equal(settleFieldMimicVictory(player, null, NOW).player, player, '미믹이 아니면 그대로다');
});

test('계약 10: 미믹의 확정 보상(강화 재료 · 장비)은 가방이 가득 차도 들어오고, 보통 상자 내용은 미믹 규칙과 무관하다', () => {
    const material = getFieldRegionMaterials(MAP)[0];
    const filler = findItemByName(material);
    const capacity = getInventoryCapacity(basePlayer());
    const inv = Array.from({ length: capacity }, (_, index) => makeItem(filler, createDomainRandom(9, LOC, index, 'fill'), () => NOW));
    const full = basePlayer({ gold: 0, inv });
    const ref = { loc: LOC, seed: 4242, chestId: 2 };
    const settled = settleFieldMimicVictory(full, { fieldMimic: ref }, NOW);
    const added = settled.player.inv.slice(capacity).map((item) => item.name);
    assert.equal(added.filter((name) => name === CONSTANTS.ENHANCE_MATERIAL_NAME).length, BALANCE.FIELD_MIMIC_ENHANCE_MATERIALS);
    assert.ok(added.includes(pickFieldMimicGear(full, MAP, ref)), '장비는 가방 상한을 넘어 들어온다');

    // 보통 상자의 추첨 순서는 그대로다 — 같은 시드의 보통 상자와 미믹 상자의 지역 재료 · 소모품 고르기가 같다.
    for (let chestId = 0; chestId < 6; chestId += 1) {
        const plain = getFieldChestReward(LOC, MAP, 777, chestId);
        const mimic = getFieldChestReward(LOC, MAP, 777, chestId, true);
        assert.equal(mimic.items[0], plain.items[0], '같은 소모품');
    }
});

test('계약 10: 미믹이 나타날 때의 위협 줄은 미믹 자신의 이름이고 정예라 부르지 않는다', async () => {
    const player = basePlayer();
    const sample = MSG.FIELD_MIMIC_THREAT(120, 500, 24, 5);
    assert.match(sample, /미믹/);
    assert.doesNotMatch(sample, /정예/);
    const logs = [];
    const dispatched = [];
    const { seed, chest } = findMimicSeed();
    const deps = {
        player: { ...player, fieldMap: { ...player.fieldMap, pending: { kind: 'mimic', chestId: chest.chestId }, seed } },
        gameState: GS.IDLE,
        dispatch: (action) => dispatched.push(action),
        addLog: (type, text) => logs.push({ type, text }),
        getFullStats: () => ({}),
        rng: () => 0.5,
    };
    const actions = createFieldActions(deps, { explore: () => undefined, move: () => undefined });
    await actions.processFieldPending();
    const texts = logs.map((log) => log.text);
    assert.ok(texts.some((text) => text.startsWith('🩸 미믹의 가장 센 한 방')), texts.join(' / '));
    assert.equal(texts.some((text) => text.includes('정예의 가장 센 한 방')), false);
});

test('계약 11: 미믹에게서 달아나면 상자가 비었다는 줄을 남긴다 — 다른 적의 도주에는 없다(설계 §6, 통합 수용 8차)', () => {
    const player = basePlayer();
    const mimic = buildFieldMimic(player, MAP, { loc: LOC, seed: 42, chestId: 1 });
    assert.ok(mimic);
    const plain = { ...mimic };
    delete plain.fieldMimic;
    const fled = (enemy) => {
        for (let seed = 1; seed < 400; seed += 1) {
            const result = resolveCombatActionTurn({ player, enemy, kind: 'escape', seed, now: NOW });
            if (result.kind === 'escape') return result;
        }
        throw new Error('400개 씨앗 안에서 도주가 한 번도 성공하지 않았다');
    };
    const mimicTexts = fled(mimic).logs.map((log) => log.text);
    assert.ok(mimicTexts.includes(MSG.FIELD_MIMIC_FLED), mimicTexts.join(' / '));
    assert.equal(fled(plain).logs.some((log) => log.text === MSG.FIELD_MIMIC_FLED), false);
});

test('계약 11b: 미믹에게서의 도주는 언제나 성공하고 난수는 다른 적처럼 한 번 쓴다(2026-12-31 소유자 결정)', () => {
    const player = basePlayer();
    const mimic = buildFieldMimic(player, MAP, { loc: LOC, seed: 42, chestId: 1 });
    assert.ok(mimic);
    const plain = { ...mimic };
    delete plain.fieldMimic;
    const flee = (enemy) => {
        let calls = 0;
        // 0은 보통 적이면 언제나 실패하는 굴림이다.
        const result = CombatEngine.attemptEscape(enemy, { def: 0 }, () => { calls += 1; return 0; });
        return { result, calls };
    };
    assert.deepEqual([flee(mimic).result.success, flee(mimic).calls], [true, 1]);
    assert.deepEqual([flee(plain).result.success, flee(plain).calls], [false, 1], '보통 적의 도주는 그대로다');

    // 실제 전이: 실패하는 굴림이 섞인 씨앗 전부에서 벗어나고, 생명 · 골드 · 가방은 그대로다.
    let plainFailures = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
        if (resolveCombatActionTurn({ player, enemy: plain, kind: 'escape', seed, now: NOW }).kind !== 'escape') plainFailures += 1;
        const away = resolveCombatActionTurn({ player, enemy: mimic, kind: 'escape', seed, now: NOW });
        assert.equal(away.kind, 'escape', `씨앗 ${seed}`);
        assert.equal(away.enemy, null);
        assert.deepEqual([away.player.hp, away.player.gold, away.player.inv.length], [player.hp, player.gold, player.inv.length], '상자 보상이 없다');
    }
    assert.ok(plainFailures > 0, '같은 씨앗에서 보통 적은 실패하기도 한다');
});
