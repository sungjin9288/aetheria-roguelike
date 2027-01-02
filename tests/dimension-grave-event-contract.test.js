import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE, CONSTANTS } from '../src/data/constants.js';
import { DB } from '../src/data/db.js';
import { EVENT_CHAINS } from '../src/data/eventChains.js';
import { MSG } from '../src/data/messages.js';
import { RELICS } from '../src/data/relics.js';
import { createEventActions } from '../src/hooks/gameActions/eventActions.js';
import { createExploreActions } from '../src/hooks/gameActions/exploreActions.js';
import { makeSharedHelpers } from '../src/hooks/gameActions/_shared.js';
import { AT } from '../src/reducers/actionTypes.js';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.js';
import { GS } from '../src/reducers/gameStates.js';
import { isSignatureItem } from '../src/data/signatureItems.js';
import { getGravePrayerReward } from '../src/systems/gravePrayer.ts';
import { canEquip } from '../src/utils/equipmentValidation.js';
import { getInventoryCapacity } from '../src/utils/inventoryCapacity.js';
import { getJobGearPool, getUsableGearTier } from '../src/utils/wanderingMerchant.js';
import {
    buildDimensionGraveEvent,
    getDimensionGravePrayerHeal,
    markDimensionGraveMet,
    resolveCatalogItemName,
    selectDimensionGraveCandidates,
    toDimensionGraveCandidate,
} from '../src/utils/dimensionGrave.js';
import { calculateFullStats } from '../src/utils/statsCalculator.js';
import { buildPublicGraveDoc, toPublicGraveItems } from '../src/utils/publicGraveDoc.ts';
import { buildGraveData } from '../src/utils/graveUtils.js';
import { makeItem } from '../src/utils/gameUtils.js';
import { applyItemPrefix } from '../src/utils/itemPrefixUtils.ts';
import { startExpedition } from '../src/utils/expeditionLedger.js';
import { QUESTS } from '../src/data/quests.js';
import { getEffectiveMaxHp } from '../src/systems/vitals.js';
import GravePanel from '../src/components/GravePanel.tsx';
import { createElement } from 'react';
import { renderStatic } from './helpers/render.ts';
import { getEventChoicePreview, getEventChoiceStakes } from '../src/utils/eventPresentation.js';

/**
 * 다른 차원의 묘비 — 다른 플레이어의 공개 묘비가 탐험 중 드물게 나타난다(Wave 70 소유자 결정 "이벤트식으로 발생 · 실제 플레이어 묘비만").
 *
 * 2026-12-30 소유자 결정: "싸워서 얻지 말고 기도나 어떠한 모션을 통해서 얻는걸로 하자" · "확률 현저히 낮춰" · "골드 등을 얻을 확률이 제일 높고
 * 재료 소모품까지 한 묶음" · "일반 장비 고급 장비순으로 가야하고 확률을 더 낮춰야지 장비 아이템은". 망령과의 전투는 없고, 기도하면
 * 네 묶음 가운데 하나를 받는다. 추첨은 탐험 수 · 묘비 · 지역의 도메인 난수라 게임 난수를 쓰지 않고 다시 불러와도 같다.
 * 다른 플레이어 묘비가 없으면(오프라인 · 출시 초기 · 오늘 한도 소진) 탐험은 이 기능의 난수를 하나도 쓰지 않는다.
 *
 * 하네스는 실제 `explore()` · 실제 `handleEventChoice` · 실제 리듀서다.
 */

const LOC = '고요한 숲';
const TODAY = new Date().toDateString();
const ALL_CHAINS_DONE = Object.fromEntries(EVENT_CHAINS.map((chain) => [chain.id, chain.steps.length]));
const HARMLESS_RELIC = RELICS.find((relic) => relic.effect === 'gold_mult');
const NOW = 1_700_000_000_000;
const CATALOG_WEAPON = DB.ITEMS.weapons.find((item) => (item.tier || 1) === 2 && typeof item.val === 'number');
const CATALOG_MATERIAL = DB.ITEMS.materials[0];
const DB_GEAR = [...DB.ITEMS.weapons, ...DB.ITEMS.armors];
const ALL_CATALOG = [...DB.ITEMS.consumables, ...DB_GEAR, ...DB.ITEMS.materials];
const ALL_CATALOG_NAMES = new Set(ALL_CATALOG.map((item) => item.name));

const otherGrave = (extra = {}) => ({
    uid: 'other-1',
    playerName: '방랑자',
    level: 23,
    loc: '잊혀진 폐허',
    gold: 0,
    items: [{ ...CATALOG_WEAPON, id: 'forged', val: CATALOG_WEAPON.val * 100 }],
    ...extra,
});

/** 던전에서 원정 중 — 실제 `startExpedition`으로 연 원정에서 한 번 탐험한 뒤(선택 이벤트를 받을 수 있는 상태). */
const baseState = (statsExtra = {}, playerExtra = {}) => {
    const player = startExpedition({
        ...structuredClone(INITIAL_STATE.player),
        name: '용사', job: '전사', level: 10, hp: 400, maxHp: 1_000, atk: 50, loc: LOC,
        // 새 전투가 없던 게임의 계약이다 — 새 전투(기본 켬)의 계약은 forest-slice-* 시험이 맡는다
        settings: { forestSlice: false },
        relics: [structuredClone(HARMLESS_RELIC)],
        eventChainProgress: { ...ALL_CHAINS_DONE },
        stats: {
            ...structuredClone(INITIAL_STATE.player.stats),
            visitedMaps: ['시작의 마을', LOC],
            explores: 5,
        },
    }, LOC, NOW, QUESTS);
    return {
        ...structuredClone(INITIAL_STATE),
        bootStage: 'ready',
        logs: [],
        gameState: GS.IDLE,
        player: {
            ...player,
            stats: { ...player.stats, explores: 6, exploreState: { sinceNarrativeEvent: 3 }, ...statsExtra },
            ...playerExtra,
        },
    };
};

/** 호출 수를 세는 난수 — 값은 차례대로, 다 쓰면 마지막 값을 반복한다. */
const sequence = (...values) => {
    const rng = () => {
        rng.calls += 1;
        return values[Math.min(rng.calls - 1, values.length - 1)];
    };
    rng.calls = 0;
    return rng;
};

const harness = (state) => {
    let current = state;
    const dispatch = (action) => { current = gameReducer(current, action); };
    const addLog = (type, text) => dispatch({ type: AT.ADD_LOG, payload: { type, text } });
    return { get: () => current, dispatch, addLog };
};

const explore = async (state, rng, extraDeps = {}) => {
    const h = harness(state);
    const deps = {
        player: state.player,
        gameState: state.gameState,
        uid: 'me',
        dispatch: h.dispatch,
        addLog: h.addLog,
        addStoryLog: () => {},
        getFullStats: () => calculateFullStats(h.get().player),
        rng,
        ...extraDeps,
    };
    await createExploreActions(deps, makeSharedHelpers({ player: state.player, dispatch: h.dispatch, addLog: h.addLog })).explore();
    return h.get();
};

const choose = (state, choiceIndex, rng = () => 0.5) => {
    const h = harness(state);
    createEventActions({
        player: state.player,
        currentEvent: state.currentEvent,
        dispatch: h.dispatch,
        addLog: h.addLog,
        addStoryLog: () => {},
        getFullStats: () => calculateFullStats(h.get().player),
        rng,
    }, { emitUnlockedTitles: () => {} }).handleEventChoice(choiceIndex);
    return h.get();
};

/** 모닥불(0.9 — 비껴감) → 묘비(0.001 — 발생) → 후보 0번 → 유품 0번. */
const OPEN = () => sequence(0.9, 0.001, 0, 0);
const openGrave = (pool = [otherGrave()], state = baseState()) => explore(state, OPEN(), { getDimensionGraves: () => pool });

// ── 묘비 문서 → 후보: 남이 쓴 데이터는 그대로 믿지 않는다 ─────────────────────

test('후보: 유품은 카탈로그 이름만 남는다 — 위조된 수치 · 접두어 · 모르는 이름', () => {
    assert.ok(CATALOG_WEAPON && CATALOG_MATERIAL, '전제: 카탈로그 장비 · 재료');
    assert.equal(resolveCatalogItemName({ ...CATALOG_WEAPON, val: 999_999 }), CATALOG_WEAPON.name);
    assert.equal(resolveCatalogItemName({ ...CATALOG_MATERIAL }), CATALOG_MATERIAL.name);
    assert.equal(resolveCatalogItemName({ name: '존재하지 않는 검', type: 'weapon', val: 1 }), null);
    assert.equal(resolveCatalogItemName({ name: '존재하지 않는 재료', type: 'mat' }), null, '장비가 아닌 위조 이름');
    assert.equal(resolveCatalogItemName(null), null);

    const candidate = toDimensionGraveCandidate(otherGrave({
        items: [
            { ...CATALOG_WEAPON, val: 1e9 },
            { name: '존재하지 않는 검', type: 'weapon', val: 1e9 },
            { ...CATALOG_WEAPON, id: 'dup' },
        ],
    }));
    assert.deepEqual(candidate.itemNames, [CATALOG_WEAPON.name], '모르는 이름은 빠지고 같은 이름은 한 번');
    assert.equal(toDimensionGraveCandidate(otherGrave({ items: [{ name: '존재하지 않는 검', type: 'weapon' }] })), null, '유품이 없는 묘비는 후보가 아니다');
    assert.equal(toDimensionGraveCandidate(otherGrave({ uid: '' })), null, 'uid 없는 문서');
});

test('후보: 이름 · 레벨 · 지역은 정리해서 보인다', () => {
    const long = toDimensionGraveCandidate(otherGrave({ playerName: '가'.repeat(40), level: 500, loc: '없는 지역' }));
    assert.equal(Array.from(long.playerName).length, BALANCE.DIMENSION_GRAVE_NAME_MAX);
    assert.equal(long.level, CONSTANTS.MAX_LEVEL);
    assert.equal(long.place, null, '모르는 지역은 보이지 않는다');
    const blank = toDimensionGraveCandidate(otherGrave({ playerName: '   ', level: 'abc' }));
    assert.equal(blank.playerName, MSG.DIMENSION_GRAVE_UNKNOWN_NAME);
    assert.equal(blank.level, 1);
    assert.equal(toDimensionGraveCandidate(otherGrave()).place, '잊혀진 폐허');
});

test('후보 선택: 내 묘비 · 오늘 만난 묘비 · 중복을 빼고, 오늘 한도를 다 쓰면 없다 — 날짜가 바뀌면 다시 나온다', () => {
    const pool = [otherGrave(), otherGrave({ uid: 'me' }), otherGrave(), otherGrave({ uid: 'other-2' })];
    const player = baseState().player;
    assert.deepEqual(selectDimensionGraveCandidates(pool, player, 'me', TODAY).map((c) => c.uid), ['other-1', 'other-2']);

    const metOne = { ...player, stats: markDimensionGraveMet(player.stats, 'other-1', TODAY) };
    assert.deepEqual(selectDimensionGraveCandidates(pool, metOne, 'me', TODAY).map((c) => c.uid), ['other-2']);
    assert.equal(metOne.stats.dailyInvadeCount, 1);
    assert.deepEqual(markDimensionGraveMet(metOne.stats, 'other-1', TODAY), metOne.stats, '같은 묘비는 두 번 세지 않는다');

    const full = { ...player, stats: { ...player.stats, lastInvadeDate: TODAY, dailyInvadeCount: BALANCE.DAILY_INVADE_LIMIT, invadedGraveUids: [] } };
    assert.deepEqual(selectDimensionGraveCandidates(pool, full, 'me', TODAY), [], '오늘 한도');
    assert.equal(selectDimensionGraveCandidates(pool, full, 'me', 'Mon Jan 01 2001').length, 2, '다른 날이면 다시 나온다');
    assert.deepEqual(selectDimensionGraveCandidates([], player, 'me', TODAY), []);
    assert.deepEqual(selectDimensionGraveCandidates(undefined, player, 'me', TODAY), []);
});

// ── 탐험: 풀이 비면 난수를 쓰지 않는다 ─────────────────────────────────────────

test('풀이 없거나 비었거나 내 묘비뿐이면 탐험은 이 기능의 난수를 쓰지 않는다 — 결과 · 난수 호출 수가 기능 없는 탐험과 같다', async () => {
    const run = async (extraDeps) => {
        const rng = sequence(0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.6, 0.4, 0.1, 0.95);
        const state = await explore(baseState(), rng, extraDeps);
        return { calls: rng.calls, gameState: state.gameState, enemy: state.enemy?.name ?? null, player: state.player, logs: state.logs.map((l) => l.text) };
    };
    const without = await run({});
    for (const extraDeps of [
        { getDimensionGraves: () => [] },
        { getDimensionGraves: () => [otherGrave({ uid: 'me' })] },
        { getDimensionGraves: () => [otherGrave({ items: [] })] },
    ]) {
        assert.deepEqual(await run(extraDeps), without);
    }
});

test('풀이 없을 때의 탐험은 이 기능 이전 코드와 같다 — 난수 호출 수 · 결과를 기능 이전(953c261c)에서 잰 값으로 고정', async () => {
    // 같은 시나리오를 기능 이전 작업 트리(main 953c261c = Wave 69)와 이 코드에서 돌려 같은 값을 얻었다(원장 §72).
    //   위 테스트는 "풀 없음 = 빈 풀"을 비교하므로 두 경우에 같은 난수를 더 쓰는 결함을 못 본다 — 이 고정값이 그것을 잡는다.
    //   탐험 경로가 다른 이유로 바뀌면 이 값을 그 변경의 근거와 함께 다시 잰다.
    //   Wave 71(접두어 겹침 제외, 원장 §74): 고요한 숲의 적은 "거대 거대 사슴벌레"(생명 158)였다 — 같은 난수 10회로 이제
    //   "광폭한 거대 사슴벌레"(137)다. 난수 호출 수와 결과(전투)는 그대로다(풀만 좁히고 롤 수는 같다).
    const cases = [
        { loc: '고요한 숲', values: [0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.6, 0.4, 0.1, 0.95], expected: { calls: 10, gameState: GS.COMBAT, enemyName: '광폭한 거대 사슴벌레', enemyMaxHp: 137 } },
        { loc: '서쪽 평원', values: [0.95, 0.9, 0.85, 0.1, 0.5, 0.5, 0.5], expected: { calls: 6, gameState: GS.IDLE, enemyName: null, enemyMaxHp: null } },
    ];
    for (const { loc, values, expected } of cases) {
        const state = baseState({}, {});
        const moved = startExpedition({ ...state.player, activeExpedition: null, loc, stats: { ...state.player.stats, explores: 5, visitedMaps: ['시작의 마을', loc] } }, loc, NOW, QUESTS);
        const start = { ...state, player: { ...moved, stats: { ...moved.stats, explores: 6, exploreState: { sinceNarrativeEvent: 3 } } } };
        for (const extraDeps of [{}, { getDimensionGraves: () => [] }]) {
            const rng = sequence(...values);
            const after = await explore(start, rng, extraDeps);
            assert.deepEqual(
                { calls: rng.calls, gameState: after.gameState, enemyName: after.enemy?.name ?? null, enemyMaxHp: after.enemy?.maxHp ?? null },
                expected,
                `${loc} ${Object.keys(extraDeps).join(',') || 'no-pool'}`,
            );
        }
    }
});

test('오늘 한도를 다 썼거나 · 안전지대이거나 · 선택 이벤트 간격이 안 찼으면 묘비가 나오지 않고 난수도 쓰지 않는다', async () => {
    const pool = [otherGrave()];
    const cases = [
        baseState({ lastInvadeDate: TODAY, dailyInvadeCount: BALANCE.DAILY_INVADE_LIMIT, invadedGraveUids: [] }),
        baseState({ exploreState: { sinceNarrativeEvent: 0 } }),
    ];
    for (const state of cases) {
        const withPool = sequence(0.9, 0.001, 0.5, 0.5, 0.5, 0.5);
        const withoutPool = sequence(0.9, 0.001, 0.5, 0.5, 0.5, 0.5);
        const a = await explore(state, withPool, { getDimensionGraves: () => pool });
        const b = await explore(state, withoutPool, {});
        assert.notEqual(a.currentEvent?.isDimensionGrave, true);
        assert.equal(withPool.calls, withoutPool.calls);
        assert.deepEqual(a.player, b.player);
    }
    const town = await explore(baseState({}, { loc: CONSTANTS.START_LOCATION }), sequence(0.001), { getDimensionGraves: () => pool });
    assert.notEqual(town.currentEvent?.isDimensionGrave, true, '안전지대');
});

test('후보가 있고 난수가 확률 안이면 이벤트가 열린다 — 탐험 1회로 정산 · 오늘 만난 묘비로 기록', async () => {
    const before = baseState();
    const opened = await openGrave();
    assert.equal(opened.gameState, GS.EVENT);
    assert.equal(opened.currentEvent.isDimensionGrave, true);
    assert.deepEqual(opened.currentEvent.dimensionGrave, {
        uid: 'other-1', playerName: '방랑자', level: 23, place: '잊혀진 폐허', itemName: CATALOG_WEAPON.name,
    });
    assert.deepEqual(opened.currentEvent.choices, [MSG.DIMENSION_GRAVE_CHOICE_PRAY, MSG.DIMENSION_GRAVE_CHOICE_LEAVE]);
    assert.ok(opened.currentEvent.desc.includes('방랑자'));
    assert.equal(opened.player.stats.explores, before.player.stats.explores + 1, '탐험은 한 번');
    assert.equal(opened.player.stats.lastInvadeDate, TODAY);
    assert.equal(opened.player.stats.dailyInvadeCount, 1);
    assert.deepEqual(opened.player.stats.invadedGraveUids, ['other-1']);

    const missed = await explore(before, sequence(0.9, BALANCE.DIMENSION_GRAVE_EVENT_CHANCE, 0.99, 0.99, 0.99), { getDimensionGraves: () => [otherGrave()] });
    assert.notEqual(missed.currentEvent?.isDimensionGrave, true, '확률 밖이면 다른 탐험 결과로 이어진다');
});

// ── 기도 ───────────────────────────────────────────────────────────────────

const PRAY = 0;
const LEAVE = 1;
const TIERS = ['gold', 'supplies', 'gear', 'fineGear'];
const CHANCES = BALANCE.DIMENSION_GRAVE_PRAYER_CHANCES;
const refOf = (extra = {}) => ({ uid: 'other-1', playerName: '방랑자', level: 23, place: '잊혀진 폐허', itemName: CATALOG_MATERIAL.name, ...extra });
const playerAt = (level, job = '전사', extra = {}) => baseState({}, { level, job, ...extra }).player;
/** 그 묶음이 나오는 첫 묘비 — 추첨은 묘비 uid의 해시라 uid만 바꿔 찾는다 */
const refWithTier = (player, tier, extra = {}) => {
    for (let i = 0; i < 5_000; i += 1) {
        const ref = refOf({ uid: `grave-${i}`, ...extra });
        if (getGravePrayerReward(player, ref).tier === tier) return ref;
    }
    throw new Error(`${tier} 묶음이 나오는 묘비가 없다`);
};
const eventState = (player, ref) => ({ ...baseState(), player, gameState: GS.EVENT, currentEvent: buildDimensionGraveEvent(ref) });
const gained = (before, after) => {
    const had = new Set((before.inv || []).map((item) => item.id));
    return (after.inv || []).filter((item) => !had.has(item.id));
};
const isGear = (item) => ['weapon', 'armor', 'shield'].includes(item.type);

test('확률: 골드 > 재료 · 소모품 > 일반 장비 > 고급 장비이고 합이 1이다 — 만나는 일은 1% 아래, 하루 두 번까지', () => {
    assert.deepEqual(Object.keys(CHANCES), TIERS);
    assert.ok(Math.abs(TIERS.reduce((sum, tier) => sum + CHANCES[tier], 0) - 1) < 1e-9);
    assert.ok(CHANCES.gold > 0.5, '골드가 절반을 넘는다');
    for (let i = 1; i < TIERS.length; i += 1) assert.ok(CHANCES[TIERS[i]] < CHANCES[TIERS[i - 1]], `${TIERS[i]} < ${TIERS[i - 1]}`);
    assert.ok(CHANCES.gear + CHANCES.fineGear <= 0.05, '장비는 스무 번에 한 번 이하');
    assert.ok(BALANCE.DIMENSION_GRAVE_EVENT_CHANCE < 0.01);
    assert.equal(BALANCE.DAILY_INVADE_LIMIT, 2);
});

test('추첨: 실제로 나오는 비율이 선언한 확률이다', () => {
    const player = playerAt(30);
    const counts = Object.fromEntries(TIERS.map((tier) => [tier, 0]));
    const runs = 20_000;
    for (let i = 0; i < runs; i += 1) counts[getGravePrayerReward(player, refOf({ uid: `u${i}` })).tier] += 1;
    for (const tier of TIERS) {
        const p = CHANCES[tier];
        const sigma = Math.sqrt((p * (1 - p)) / runs);
        assert.ok(Math.abs(counts[tier] / runs - p) < 5 * sigma, `${tier}: ${counts[tier] / runs}`);
    }
});

test('기도: 싸움 없이 묶음마다 약속한 것을 받고 대기로 돌아온다 — 생명도 조금 회복한다', () => {
    const player = playerAt(30);
    for (const tier of TIERS) {
        const state = eventState(player, refWithTier(player, tier));
        const after = choose(state, PRAY);
        assert.equal(after.gameState, GS.IDLE, tier);
        assert.equal(after.currentEvent, null, tier);
        assert.equal(after.enemy, null, `${tier}: 적이 없다`);
        const items = gained(player, after.player);
        const gold = after.player.gold - player.gold;
        if (tier === 'gold') {
            assert.ok(gold > 0 && items.length === 0);
        } else {
            assert.equal(gold, 0, tier);
            assert.equal(items.length, tier === 'supplies' ? 2 : 1, tier);
            assert.equal(items.every(isGear), tier !== 'supplies', tier);
        }
        assert.equal(after.player.hp, player.hp + getDimensionGravePrayerHeal(player), `${tier}: 회복`);
        assert.equal(after.player.stats.gravePrayers, 1);
        assert.ok(after.logs.some((log) => log.text.includes('방랑자')), `${tier}: 누구의 묘비였는지 남는다`);
        for (const item of items) assert.ok(after.logs.some((log) => log.text.includes(item.name)), `${tier}: ${item.name}`);
    }
});

test('장비: 지금 착용할 수 있는 것만이고, 고급은 일반보다 높은 등급이다', () => {
    let seen = 0;
    for (const [level, job] of [[1, '모험가'], [12, '전사'], [30, '나이트'], [30, '성직자'], [48, '아크메이지'], [80, '버서커']]) {
        const player = playerAt(level, job);
        const usable = getUsableGearTier(level);
        for (const [tier, expected] of [['gear', Math.max(1, usable - 1)], ['fineGear', usable]]) {
            for (let i = 0; i < 600; i += 1) {
                const reward = getGravePrayerReward(player, refOf({ uid: `gear-${i}` }));
                if (reward.tier !== tier) continue;
                const item = DB_GEAR.find((entry) => entry.name === reward.items[0]);
                assert.ok(item, `${job} Lv${level} ${tier}: 카탈로그 장비`);
                assert.equal(canEquip(item, player, {}).ok, true, `${job} Lv${level}: ${item.name}`);
                assert.equal(item.tier || 1, expected, `${job} Lv${level} ${tier}`);
                seen += 1;
            }
        }
    }
    assert.ok(seen > 60, `본 장비 ${seen}개`);
});

test('유품: 뽑힌 묶음에 맞고 쓸 수 있으면 그 유품을 준다 — 못 쓰는 유품은 쓸 수 있는 것으로 바뀐다', () => {
    const player = playerAt(30);
    const lower = DB_GEAR.find((item) => (item.tier || 1) === 1 && canEquip(item, player, {}).ok);
    const top = getJobGearPool(player.job, getUsableGearTier(30))[0];
    const tooHigh = DB_GEAR.find((item) => item.tier === 6 && !isSignatureItem(item));
    const usableSignature = DB_GEAR.find((item) => isSignatureItem(item) && canEquip(item, playerAt(80), {}).ok);
    assert.ok(lower && top && tooHigh && usableSignature, '전제');

    const rewardFor = (who, tier, itemName) => getGravePrayerReward(who, refWithTier(who, tier, { itemName }));
    assert.deepEqual(rewardFor(player, 'gear', lower.name), { tier: 'gear', gold: 0, items: [lower.name], relic: lower.name });
    assert.deepEqual(rewardFor(player, 'fineGear', top.name).items, [top.name]);
    assert.notEqual(rewardFor(player, 'gear', top.name).items[0], top.name, '높은 등급의 유품은 일반 장비 묶음에서 나오지 않는다');
    for (const tier of ['gear', 'fineGear']) {
        const swapped = rewardFor(player, tier, tooHigh.name);
        assert.notEqual(swapped.items[0], tooHigh.name);
        assert.equal(swapped.relic, null);
    }
    const strong = playerAt(80);
    assert.deepEqual(rewardFor(strong, 'fineGear', usableSignature.name).items, [usableSignature.name], '전설 각인은 고급 장비다');
    assert.notEqual(rewardFor(strong, 'gear', usableSignature.name).items[0], usableSignature.name);

    const supplies = rewardFor(player, 'supplies', CATALOG_MATERIAL.name);
    assert.ok(supplies.items.includes(CATALOG_MATERIAL.name));
    assert.equal(supplies.relic, CATALOG_MATERIAL.name);
    assert.deepEqual(rewardFor(player, 'gold', lower.name), { tier: 'gold', gold: rewardFor(player, 'gold', lower.name).gold, items: [], relic: null });
});

test('받는 아이템은 카탈로그 수치다 — 묘비 문서에 적힌 수치는 들어오지 않는다', async () => {
    const opened = await openGrave();
    const player = { ...opened.player, level: 30 };
    const ref = refWithTier(player, 'gear', { itemName: DB_GEAR.find((item) => (item.tier || 1) === 1 && canEquip(item, player, {}).ok).name });
    const [item] = gained(player, choose(eventState(player, ref), PRAY).player);
    assert.equal(item.name, ref.itemName);
    assert.equal(item.val, DB_GEAR.find((entry) => entry.name === item.name).val);
});

test('묶음은 어느 사냥 지역 · 심연에서도 빈손이 아니다', () => {
    for (const [loc, map] of Object.entries(DB.MAPS)) {
        if (map.type === 'safe') continue;
        const player = playerAt(30, '전사', { loc });
        for (const tier of TIERS) {
            const reward = getGravePrayerReward(player, refWithTier(player, tier, { itemName: '없는 유품' }));
            assert.ok(reward.gold > 0 || reward.items.length > 0, `${loc} ${tier}`);
            for (const name of reward.items) assert.ok(ALL_CATALOG_NAMES.has(name), `${loc} ${tier}: ${name}`);
        }
    }
});

test('한 번만: 연달아 눌러도 · 묘비 이벤트가 아니어도 두 번 받지 않는다', () => {
    const player = playerAt(30);
    const state = eventState(player, refWithTier(player, 'gold'));
    const pray = { type: AT.PRAY_DIMENSION_GRAVE, payload: { now: NOW } };
    const once = gameReducer(state, pray);
    assert.notEqual(once, state);
    assert.equal(gameReducer(once, pray), once, '닫힌 뒤에는 동일 참조');
    for (const other of [
        { ...state, gameState: GS.COMBAT },
        { ...state, currentEvent: { title: '다른 사건', desc: '', choices: ['가', '나'], outcomes: [] } },
        { ...state, currentEvent: null },
    ]) assert.equal(gameReducer(other, pray), other);
});

test('다시 불러와도 같은 것을 받고, 기도 · 지나침은 게임 난수를 쓰지 않는다', () => {
    const player = playerAt(30);
    for (const tier of TIERS) {
        const state = eventState(player, refWithTier(player, tier));
        const rng = sequence(0.5);
        const first = choose(state, PRAY, rng);
        const again = choose(JSON.parse(JSON.stringify(state)), PRAY, sequence(0.99));
        assert.equal(rng.calls, 0, `${tier}: 게임 난수`);
        assert.equal(again.player.gold, first.player.gold);
        assert.deepEqual(gained(player, again.player).map((item) => item.name), gained(player, first.player).map((item) => item.name));
    }
});

test('가방이 가득 차도 받은 것은 들어온다', () => {
    const base = playerAt(30);
    const player = { ...base, inv: Array.from({ length: getInventoryCapacity(base) }, (_, i) => ({ ...CATALOG_MATERIAL, id: `full-${i}` })) };
    const after = choose(eventState(player, refWithTier(player, 'fineGear')), PRAY);
    assert.equal(after.player.inv.length, player.inv.length + 1);
});

test('회복은 모자란 만큼까지이고, 가득 차 있으면 회복을 말하지 않는다', () => {
    const base = playerAt(30);
    const max = getEffectiveMaxHp(base);
    for (const [missing, healed] of [[3, 3], [0, 0]]) {
        const player = { ...base, hp: max - missing };
        const after = choose(eventState(player, refWithTier(player, 'gold')), PRAY);
        assert.equal(after.player.hp, max);
        const line = after.logs.find((log) => log.text.includes('방랑자')).text;
        assert.equal(line.includes(MSG.DIMENSION_GRAVE_PRAY_HEAL(3)), healed > 0, line);
    }
});

test('지나침: 아무 일도 없다', async () => {
    const opened = await openGrave();
    const left = choose(opened, LEAVE);
    assert.equal(left.gameState, GS.IDLE);
    assert.equal(left.currentEvent, null);
    assert.deepEqual(left.player, opened.player);
    assert.ok(left.logs.some((log) => log.text === MSG.DIMENSION_GRAVE_LEAVE_LOG));
});

test('이벤트 모양은 저장 봉투를 넘고, 침공이 있던 때의 저장도 기도로 끝난다', async () => {
    const opened = await openGrave();
    const restored = JSON.parse(JSON.stringify(opened));
    assert.deepEqual(buildDimensionGraveEvent(restored.currentEvent.dimensionGrave), restored.currentEvent);
    const old = {
        ...restored,
        currentEvent: { ...restored.currentEvent, choices: ['침공', '기도', '지나친다'], outcomes: ['invade', 'pray', 'leave'].map((graveEffect, choiceIndex) => ({ choiceIndex, graveEffect })) },
    };
    for (const index of [0, 1]) {
        const after = choose(old, index);
        assert.equal(after.gameState, GS.IDLE);
        assert.equal(after.player.stats.gravePrayers, 1);
    }
    assert.equal(choose(old, 2).player.stats.gravePrayers, undefined);
});

// ── 무덤 탭: 공개 목록 침공 화면은 없다 ─────────────────────────────────────────

test('무덤 탭은 내 유해만 보인다 — 공개 목록 · 침공 버튼이 없다', () => {
    const html = renderStatic(createElement(GravePanel, { player: baseState().player, grave: null, actions: {} }));
    assert.ok(html.includes('grave-mine-view'));
    for (const absent of ['grave-view-public', 'grave-public-view', '다른 모험가', '유해 침입', '성공 확률']) {
        assert.ok(!html.includes(absent), absent);
    }
});

test('선택지 미리보기는 실제 확률과 회복량을 말한다 — 유품을 약속하지 않는다', async () => {
    const opened = await openGrave();
    const pray = getEventChoicePreview(opened.currentEvent, PRAY);
    const percent = (tier) => Math.round(CHANCES[tier] * 100);
    assert.equal(pray.text, MSG.DIMENSION_GRAVE_PREVIEW_PRAY(
        percent('gold'), percent('supplies'), percent('gear'), percent('fineGear'), Math.round(BALANCE.DIMENSION_GRAVE_PRAYER_HEAL_RATIO * 100),
    ));
    assert.equal(pray.tone, 'reward');
    for (const text of [pray.text, opened.currentEvent.desc]) assert.ok(!text.includes(CATALOG_WEAPON.name), text);
    assert.equal(getEventChoicePreview(opened.currentEvent, LEAVE).text, MSG.DIMENSION_GRAVE_PREVIEW_LEAVE);
    assert.deepEqual(getEventChoiceStakes(opened.currentEvent, PRAY), [], '전투가 걸리지 않는다');
});

// ── 업로드 문서(최종 통합 수용 — 업로드 · 조회 왕복) ───────────────────────────────
// Wave 70이 켠 사망 시 공개 묘비 업로드는 그 전까지 프로덕션에서 꺼져 있었다(`publicGraveInvasion: false`). 읽는 쪽은 문서의
// 아이템을 카탈로그 이름으로만 쓰므로 업로드도 그것만 올린다 — 아래는 "읽는 쪽이 쓸 것을 업로드가 잃지 않는다"와 "Firestore에
// 실을 수 없는 값이 업로드에 들어갈 수 없다"를 실제 아이템으로 고정한다. rules · 쿼리 왕복은 `firestore-rules-semantics`가 맡는다.

const realItemsForUpload = () => ALL_CATALOG.flatMap((template) => {
    const plain = makeItem(template, () => 0.5, () => NOW);
    const prefixed = applyItemPrefix(makeItem(template, () => 0.5, () => NOW), () => 0);
    return [plain, { ...plain, enhance: 5, enhanceLevel: 5 }, ...(prefixed?.prefixed ? [prefixed] : [])];
});

test('업로드 문서: 유품은 카탈로그 이름 · 종류 문자열뿐이고, 읽는 쪽이 아이템 하나하나에서 얻는 이름을 그대로 얻는다', () => {
    const items = realItemsForUpload();
    assert.ok(items.length > ALL_CATALOG.length * 2, '전제: 접두어 · 강화 사본까지');
    let compared = 0;
    for (const item of items) {
        const uploaded = toPublicGraveItems([item]);
        for (const entry of uploaded) {
            assert.deepEqual(Object.keys(entry).sort(), ['name', 'type'], `${item.name}: 이름 · 종류만`);
            assert.equal(typeof entry.name, 'string');
            assert.equal(typeof entry.type, 'string');
        }
        const direct = toDimensionGraveCandidate({ uid: 'u', items: [item] })?.itemNames ?? [];
        const viaUpload = toDimensionGraveCandidate({ uid: 'u', items: uploaded })?.itemNames ?? [];
        assert.deepEqual(viaUpload, direct, `${item.name}: 업로드를 거쳐도 읽는 쪽 결과가 같다`);
        compared += 1;
    }
    assert.equal(compared, items.length);
});

test('업로드 문서: Firestore에 실을 수 없는 값(undefined · 중첩 배열 · 위조 수치)은 유품에 남지 않는다', () => {
    const weapon = makeItem(CATALOG_WEAPON, () => 0.5, () => NOW);
    const uploaded = toPublicGraveItems([
        { ...weapon, enhance: undefined, grid: [[1, 2]], val: 1e9 },
        { name: '존재하지 않는 검', type: 'weapon', val: 1e9 },
    ]);
    assert.deepEqual(uploaded, [{ name: CATALOG_WEAPON.name, type: CATALOG_WEAPON.type }]);
    const isPlain = (value) => value === null || ['string', 'number', 'boolean'].includes(typeof value)
        || (Array.isArray(value) ? value.every((v) => !Array.isArray(v) && isPlain(v)) : (typeof value === 'object' && Object.values(value).every(isPlain)));
    const doc = buildPublicGraveDoc(
        { ...INITIAL_STATE.player, name: '', loc: '', level: 0, atk: undefined },
        [{ loc: LOC, gold: 10, items: [{ ...weapon, enhance: undefined }] }],
        'uid-1',
    );
    assert.ok(isPlain(doc), '문서 전체가 문자열 · 숫자 · 평범한 객체뿐이다');
    assert.equal(doc.playerName, MSG.DIMENSION_GRAVE_UNKNOWN_NAME, '이름이 비면 rules의 1~20자를 만족하는 이름');
    assert.ok(Array.from(doc.playerName).length <= 20);
    assert.equal(doc.loc, MSG.DIMENSION_GRAVE_UNKNOWN_PLACE);
    assert.equal(doc.level, 1);
    assert.equal(doc.guardPower, 0);
    assert.equal(doc.uid, 'uid-1');
});

test('업로드 문서: 아는 유품만 상한까지 담는다 — 모르는 아이템이 칸을 먹지 않는다', () => {
    const known = DB.ITEMS.materials.slice(0, BALANCE.DIMENSION_GRAVE_UPLOAD_ITEM_LIMIT + 2).map((item) => makeItem(item, () => 0.5, () => NOW));
    const unknown = { name: '존재하지 않는 재료', type: 'mat' };
    const uploaded = toPublicGraveItems([unknown, unknown, ...known]);
    assert.equal(uploaded.length, BALANCE.DIMENSION_GRAVE_UPLOAD_ITEM_LIMIT);
    assert.deepEqual(uploaded.map((entry) => entry.name), known.slice(0, BALANCE.DIMENSION_GRAVE_UPLOAD_ITEM_LIMIT).map((item) => item.name));
    assert.ok(BALANCE.DIMENSION_GRAVE_UPLOAD_ITEM_LIMIT <= 5, 'rules의 items 상한(5) 안쪽');
});

test('업로드 문서: 골드는 공개 상한에서 멈추고 회수용 로컬 묘비는 그대로다 — 실제 사망 묘비(buildGraveData)에서', () => {
    const dying = { ...structuredClone(INITIAL_STATE.player), name: '용사', level: 30, loc: LOC, gold: 40_000_000, inv: [makeItem(CATALOG_WEAPON, () => 0.5, () => NOW)] };
    const localGrave = buildGraveData(dying, () => 0.1, () => NOW);
    const before = structuredClone(localGrave);
    const doc = buildPublicGraveDoc(dying, [localGrave], 'uid-1');
    assert.equal(doc.gold, CONSTANTS.MAX_PUBLIC_GRAVE_GOLD);
    assert.deepEqual(localGrave, before, '로컬 묘비는 변하지 않는다');
    assert.ok(localGrave.gold > CONSTANTS.MAX_PUBLIC_GRAVE_GOLD, '전제: 로컬 골드가 공개 상한을 넘는다');
    assert.deepEqual(doc.items, [{ name: CATALOG_WEAPON.name, type: CATALOG_WEAPON.type }]);
    assert.deepEqual(toDimensionGraveCandidate(doc).itemNames, [CATALOG_WEAPON.name], '올린 문서가 그대로 후보가 된다');
});
