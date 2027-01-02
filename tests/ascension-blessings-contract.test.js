import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { CLIMB_BLESSINGS, CLIMB_BLESSING_IDS } from '../src/data/climbBlessings.js';
import { BALANCE } from '../src/data/constants.js';
import { DB } from '../src/data/db.js';
import { MSG } from '../src/data/messages.js';
import { AT } from '../src/reducers/actionTypes.js';
import { GS } from '../src/reducers/gameStates.js';
import { gameReducer, INITIAL_STATE } from '../src/reducers/gameReducer.js';
import { getNewClimbBlessings, getUnlockedClimbBlessings } from '../src/systems/climbBlessing.js';
import { resolveCombatActionTurn } from '../src/systems/combatActionTurn.js';
import { resolveCombatItemTurn } from '../src/systems/combatItemTurn.js';
import { createFieldMapState } from '../src/systems/fieldMapWalk.js';
import { drawAltarOffer } from '../src/systems/fieldClimb.js';
import { getSliceCombatView } from '../src/utils/sliceCombatView.js';
import AscensionBlessings from '../src/components/AscensionBlessings.js';
import { renderStatic } from './helpers/render.js';

/**
 * 계승이 여는 축복(2026-12-28, GAME_OVERHAUL_PLAN §4.5 · FOREST_SLICE_SPEC §6 · §12).
 *
 * 계승 1 ~ 4회가 둘씩 연다. 계승하지 않은 플레이어의 제단은 그대로이고, 축복마다 있을 때와 없을 때를 같은 굴림으로 대조한다(설명 = 동작).
 * 판정은 난수를 쓰지 않는다 — 있을 때가 없을 때보다 난수를 더 쓰지 않는다.
 */

const RULES = BALANCE.FOREST_SLICE;
const FOREST = RULES.REGIONS[0];
const POTION = { ...DB.ITEMS.consumables.find((item) => item.type === 'hp'), id: 'potion-1' };
const NEW_IDS = CLIMB_BLESSING_IDS.filter((id) => CLIMB_BLESSINGS[id].rank > 0);

const makePlayer = (extra = {}) => ({
    name: '시험자', job: '모험가', level: 10, hp: 1_000, maxHp: 1_000, mp: 90, maxMp: 100, atk: 58, def: 0, gold: 0, loc: FOREST,
    inv: [], equip: {}, relics: [], status: [], titles: [], stats: { kills: 0 }, meta: {},
    skillLoadout: { selected: 0, cooldowns: {} }, combatFlags: {}, ...extra,
});
const blessed = (player, ...blessings) => ({ ...player, fieldMap: { shape: 'node', loc: player.loc, seq: 1, seed: 7, pos: 0, visited: [0], openedChests: [], blessings } });
const foe = (next, extra = {}, slice = {}) => ({
    name: '늑대', baseName: '늑대', level: 10, hp: 5_000, maxHp: 5_000, atk: 100, def: 0, exp: 10, gold: 10,
    pattern: { guardChance: 0, heavyChance: 0 }, ...extra, slice: { sinceHeavy: 0, next, ...slice },
});
const pack = (next, summons = 3, extra = {}, slice = {}) => foe(next, {
    summons, mechanics: { summon: { name: MSG.SLICE_COMPANION_NAME('늑대'), count: RULES.PACK_SIZE, hitMult: RULES.PACK_HIT_MULT } }, ...extra,
}, { pack: true, ...slice });
const counting = (value = 0.5) => {
    const rng = () => { rng.calls += 1; return value; };
    rng.calls = 0;
    return rng;
};
const turn = (player, enemy, kind, rng = counting()) => ({
    ...resolveCombatActionTurn({ player, enemy, kind, initialPlayer: INITIAL_STATE.player, seed: 1, now: 1, rng }), calls: rng.calls,
});
const drink = (player, enemy, rng = counting()) => ({
    ...resolveCombatItemTurn({ player: { ...player, hp: 500, inv: [POTION] }, enemy, item: POTION, initialPlayer: INITIAL_STATE.player, seed: 1, now: 1, rng }), calls: rng.calls,
});
const lost = (player, result) => player.hp - result.player.hp;
/** 같은 행동을 축복이 있을 때와 없을 때 한 번씩 — 난수를 더 쓰지 않는다(적이 행동을 잃으면 그 행동의 굴림만큼 덜 쓴다). */
const both = (id, player, enemy, kind) => {
    const on = turn(blessed(player, id), enemy, kind);
    const off = turn(blessed(player), enemy, kind);
    assert.ok(on.calls <= off.calls, `${id}: 난수를 더 쓰지 않는다`);
    return { on, off };
};
/** 위력 없는 기술을 고른 나이트 — '몸을 낮춘 채'가 읽는다. */
const withSupport = () => {
    const [job, def] = Object.entries(DB.CLASSES).find(([, one]) => one.skills?.some((skill) => !(skill.mult > 0) && skill.type === 'buff' && skill.mp <= 60));
    const index = def.skills.findIndex((skill) => !(skill.mult > 0) && skill.type === 'buff' && skill.mp <= 60);
    return makePlayer({ job, level: 40, skillLoadout: { selected: index, cooldowns: {} } });
};

// ── 여는 법 ─────────────────────────────────────────────────────────────────

test('계승 1 ~ 4회가 둘씩 열고, 그 뒤와 계승하지 않은 플레이어에게는 새로 열리는 것이 없다', () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((rank) => getNewClimbBlessings(rank).length), [0, 2, 2, 2, 2, 0, 0]);
    assert.deepEqual([0, 1, 2, 3, 4, 9].map((rank) => getUnlockedClimbBlessings(rank).length), [6, 8, 10, 12, 14, 14]);
    assert.deepEqual(getUnlockedClimbBlessings(undefined), getUnlockedClimbBlessings(0));
    // 앞 여섯의 순서가 계승하지 않은 플레이어의 제단을 정한다.
    assert.deepEqual(CLIMB_BLESSING_IDS.slice(0, 6), ['sweep', 'refill', 'double_edge', 'riposte', 'first_move', 'topple']);
    assert.equal(new Set(CLIMB_BLESSING_IDS.map((id) => CLIMB_BLESSINGS[id].name)).size, CLIMB_BLESSING_IDS.length);
});

test('제단: 계승하지 않았으면 처음 여섯에서만 나오고, 단계가 오르면 새 축복이 실제로 섞여 나온다', () => {
    const offers = (rank) => Array.from({ length: 200 }, (_value, seed) => drawAltarOffer({ loc: FOREST, seed }, 2, [], rank));
    const first = getUnlockedClimbBlessings(0);
    assert.ok(offers(0).every((offer) => offer.length === 3 && offer.every((id) => first.includes(id))));
    assert.deepEqual(offers(0)[17], drawAltarOffer({ loc: FOREST, seed: 17 }, 2, []), '단계를 넘기지 않은 부름과 같다');
    for (const rank of [1, 2, 3, 4]) {
        const seen = new Set(offers(rank).flat());
        assert.deepEqual([...seen].sort(), getUnlockedClimbBlessings(rank).sort(), `${rank}단계의 제단에는 그때까지 열린 것이 모두 나온다`);
    }
});

// ── 축복 여덟 — 있을 때와 없을 때 ───────────────────────────────────────────

test('흩어지는 무리: 동료가 하나만 남으면 그 하나가 달아나고 우두머리가 다음 행동을 잃는다', () => {
    const { on, off } = both('rout', makePlayer(), pack('heavy', 2), 'attack');
    assert.deepEqual([on.enemy.summons, off.enemy.summons], [0, 1]);
    assert.equal(lost(makePlayer(), on), 0, '달아난 동료도, 행동을 잃은 우두머리도 때리지 않는다');
    assert.ok(lost(makePlayer(), off) > 100);
    assert.equal(on.signals.slice.heavyBroken, true, '예고된 강타도 끊긴다');
    const early = both('rout', makePlayer(), pack('attack', 3), 'attack');
    assert.equal(early.on.enemy.summons, 2);
    assert.equal(lost(makePlayer(), early.on), lost(makePlayer(), early.off), '둘이 남았으면 아무 일도 없다');
    const single = both('rout', makePlayer(), foe('attack'), 'attack');
    assert.equal(lost(makePlayer(), single.on), lost(makePlayer(), single.off), '무리가 아니면 듣지 않는다');
});

test('물 흐르듯: 바로 앞과 다른 행동을 한 차례에만 동료가 피해를 주지 못한다', () => {
    const run = (player, kinds) => kinds.reduce(({ enemy, taken }, kind) => {
        const result = turn(player, { ...enemy, hp: 5_000, summons: 3 }, kind);
        return { enemy: { ...result.enemy, slice: { ...result.enemy.slice, next: 'attack' } }, taken: [...taken, lost(player, result)] };
    }, { enemy: pack('attack'), taken: [] }).taken;
    const player = makePlayer();
    const [first, repeated, changed] = run(blessed(player, 'flow'), ['attack', 'attack', 'guard']);
    const [plainFirst, plainRepeated, plainChanged] = run(blessed(player), ['attack', 'attack', 'guard']);
    assert.deepEqual([first, repeated], [plainFirst, plainRepeated], '첫 행동과 같은 행동에는 듣지 않는다');
    assert.ok(changed > 0 && changed < plainChanged, '우두머리의 피해는 남고 동료의 몫만 사라진다');
    // 막기 단추의 미리보기도 같은 값을 말한다.
    const enemy = pack('attack', 3, {}, { lastKind: 'attack' });
    const preview = getSliceCombatView(blessed(player, 'flow'), enemy).guard;
    assert.ok(preview.text.endsWith(`→ ${lost(player, turn(blessed(player, 'flow'), enemy, 'guard'))}`), preview.text);
});

test('맞받아치기: 공격을 예고한 적을 일반 공격으로 치면 그 차례에 받는 피해가 30% 준다', () => {
    const { on, off } = both('parry', makePlayer(), pack('attack', 3), 'attack');
    const ratio = lost(makePlayer(), on) / lost(makePlayer(), off);
    assert.ok(Math.abs(ratio - RULES.PARRY_TAKEN_MULT) < 0.03, `받은 피해의 비 ${ratio}`);
    assert.match(CLIMB_BLESSINGS.parry.desc, new RegExp(`${Math.round((1 - RULES.PARRY_TAKEN_MULT) * 100)}% 준다`));
    for (const [next, kind] of [['heavy', 'attack'], ['attack', 'guard']]) {
        const other = both('parry', makePlayer(), foe(next), kind);
        assert.equal(lost(makePlayer(), other.on), lost(makePlayer(), other.off), `${next} 앞의 ${kind}에는 듣지 않는다`);
    }
});

test('몸을 낮춘 채: 소모품과 위력 없는 기술이 막은 것이 되고 동료 하나가 쓰러진다 — 기력은 되찾지 않는다', () => {
    const player = withSupport();
    const { on, off } = both('brace', player, pack('heavy', 3), 'skill');
    assert.ok(lost(player, on) < lost(player, off) * 0.5);
    assert.deepEqual([on.enemy.summons, off.enemy.summons], [2, 3]);
    assert.equal(on.player.mp, off.player.mp);
    assert.equal(on.player.combatFlags.guardStagger, true, '강타를 막은 것이라 받아냄도 얻는다');
    assert.equal(on.signals.slice.heavyGuarded, true);

    const drunk = drink(blessed(makePlayer(), 'brace'), pack('heavy', 3));
    const plain = drink(blessed(makePlayer()), pack('heavy', 3));
    assert.equal(drunk.calls, plain.calls);
    assert.ok(drunk.player.hp > plain.player.hp);
    assert.deepEqual([drunk.enemy.summons, plain.enemy.summons], [2, 3]);
    // 위력 있는 기술 · 일반 공격은 막기가 아니다.
    const strike = both('brace', makePlayer(), pack('attack', 3), 'attack');
    assert.equal(lost(makePlayer(), strike.on), lost(makePlayer(), strike.off));
});

test('몸을 낮춘 채: 이어서 쓰면 이어서 막은 것과 같이 약해지고, 빙결로 잃은 차례는 막은 것이 아니다', () => {
    const player = blessed(makePlayer(), 'brace');
    const once = drink(player, foe('attack'));
    const again = drink({ ...player, combatFlags: { guardStreak: 1 } }, foe('attack'));
    assert.ok(again.player.hp < once.player.hp, '두 번째부터 덜 막는다');
    const frozen = withSupport();
    const { on, off } = both('brace', { ...frozen, status: ['freeze'] }, foe('attack'), 'skill');
    assert.equal(lost(frozen, on), lost(frozen, off));
});

test('세 갈래 손: 공격 · 기술 · 막기를 모두 쓴 순간 적이 행동을 잃고 동료 하나가 쓰러진다', () => {
    const used = { usedKinds: ['attack', 'skill'] };
    const { on, off } = both('three_ways', makePlayer(), pack('attack', 3, {}, used), 'guard');
    assert.deepEqual([on.enemy.summons, off.enemy.summons], [2, 3]);
    assert.ok(lost(makePlayer(), on) < lost(makePlayer(), off), '우두머리의 몫이 없다');
    assert.deepEqual(on.enemy.slice.usedKinds, [], '다시 처음부터 센다');
    const second = turn(blessed(makePlayer(), 'three_ways'), foe('attack'), 'attack');
    assert.deepEqual(second.enemy.slice.usedKinds, ['attack']);
    assert.equal(turn(blessed(makePlayer()), foe('attack'), 'attack').enemy.slice.usedKinds, undefined, '없으면 세지 않는다');
});

test('거듭 베기: 일반 공격을 이어서 하면 두 번째부터 동료를 하나 더 쓰러뜨린다', () => {
    const player = blessed(makePlayer(), 'onslaught');
    const first = turn(player, pack('attack', 3), 'attack');
    assert.equal(first.enemy.summons, 2);
    assert.equal(turn(player, { ...first.enemy, hp: 5_000 }, 'attack').enemy.summons, 0);
    const guarded = turn(player, pack('attack', 3, {}, { lastKind: 'guard' }), 'attack');
    assert.equal(guarded.enemy.summons, 2, '사이에 다른 행동이 끼면 처음부터다');
    assert.equal(both('onslaught', makePlayer(), pack('attack', 3, {}, { lastKind: 'attack' }), 'attack').off.enemy.summons, 2);
});

test('빈틈 찌르기: 적이 행동을 잃은 바로 다음 피해 행동이 30% 세지고 남은 동료를 모두 쓰러뜨린다', () => {
    const player = blessed(makePlayer(), 'opening');
    const idle = turn(player, pack('attack', 3, { stunnedTurns: 1 }), 'attack').enemy;
    assert.equal(idle.slice.idled, true);
    const enemy = { ...idle, hp: 5_000, summons: 3 };
    const { on, off } = both('opening', makePlayer(), enemy, 'attack');
    assert.deepEqual([on.enemy.summons, off.enemy.summons], [0, 2]);
    assert.ok(Math.abs((5_000 - on.enemy.hp) / (5_000 - off.enemy.hp) - RULES.SWEEP_MULT) < 0.02);
    assert.match(CLIMB_BLESSINGS.opening.desc, new RegExp(`${Math.round((RULES.SWEEP_MULT - 1) * 100)}% 세지고`));
    assert.equal(on.enemy.slice.idled, undefined, '그 한 번으로 끝난다');
    // 동료가 때렸어도 우두머리가 행동을 잃은 차례다. 막기로 한 차례를 보내면 빈틈은 닫힌다.
    assert.equal(turn(player, enemy, 'guard').enemy.slice.idled, undefined);
});

// ── 싸움을 넘어 가는 것 ─────────────────────────────────────────────────────

const inForest = (blessings, over = {}) => {
    const base = { ...INITIAL_STATE.player, ...makePlayer({ atk: 9_000 }), settings: { forestSlice: true } };
    const player = { ...base, fieldMap: { ...createFieldMapState(base, FOREST), blessings }, ...over };
    return { ...INITIAL_STATE, bootStage: 'ready', gameState: GS.COMBAT, player };
};
const act = (state, kind) => gameReducer(state, { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind, expectedTurn: state.combatTurn || 0, seed: 5, now: 1 } });
const appear = (state) => gameReducer({ ...state, gameState: GS.COMBAT }, { type: AT.SET_ENEMY, payload: { ...foe('attack'), slice: undefined } });

test('이어지는 기세: 막지 않은 강타를 맞지 않고 이기면 다음 싸움을 받아냄을 얻은 채 시작한다', () => {
    const won = act({ ...inForest(['momentum']), enemy: foe('attack', { hp: 10 }) }, 'attack');
    assert.equal(won.enemy, null);
    assert.deepEqual(won.player.fieldMap.carry, { momentum: true });
    const next = appear(won);
    assert.equal(next.player.combatFlags.guardStagger, true);
    assert.equal(next.player.fieldMap.carry, undefined, '한 번 쓰고 지운다');

    const scarred = act({ ...inForest(['momentum']), enemy: foe('attack', { hp: 10 }, { scarred: true }) }, 'attack');
    assert.equal(scarred.player.fieldMap.carry, undefined);
    assert.equal(act({ ...inForest([]), enemy: foe('attack', { hp: 10 }) }, 'attack').player.fieldMap.carry, undefined);
    // 막지 않은 강타를 맞으면 그 싸움에 자국이 남고, 막으면 남지 않는다.
    const player = blessed(makePlayer(), 'momentum');
    assert.equal(turn(player, foe('heavy'), 'attack').enemy.slice.scarred, true);
    assert.equal(turn(player, foe('heavy'), 'guard').enemy.slice.scarred, undefined);
});

test('세 갈래 손: 쓴 것은 다음 싸움으로 이어지고, 지도를 떠나면 남지 않는다', () => {
    const won = act({ ...inForest(['three_ways']), enemy: foe('attack', { hp: 10 }, { usedKinds: ['guard'] }) }, 'attack');
    assert.deepEqual(won.player.fieldMap.carry, { usedKinds: ['guard', 'attack'] });
    const next = appear(won);
    assert.deepEqual(next.enemy.slice.usedKinds, ['guard', 'attack']);
    assert.equal(next.player.fieldMap.carry, undefined);
    const elsewhere = { ...won, player: { ...won.player, loc: RULES.REGIONS[1] } };
    assert.equal(appear(elsewhere).enemy.slice.usedKinds, undefined);
});

test('그 축복이 없는 싸움에는 표시가 하나도 생기지 않는다', () => {
    const keys = ['lastKind', 'flowing', 'parried', 'usedKinds', 'idled', 'scarred'];
    for (const next of ['attack', 'heavy', 'guard', 'counter']) for (const kind of ['attack', 'guard']) {
        const { enemy } = turn(blessed(makePlayer()), pack(next, 3), kind);
        assert.deepEqual(keys.filter((key) => key in enemy.slice), [], `${next} · ${kind}`);
    }
});

// ── 화면 ────────────────────────────────────────────────────────────────────

test('계승 화면: 새 전투를 켰을 때 이번 계승이 여는 둘만 이름과 하는 일로 보인다', () => {
    const render = (forestSlice, nextRank) => renderStatic(createElement(AscensionBlessings, { player: { settings: { forestSlice } }, nextRank, testIdPrefix: 'ascension' }));
    const html = render(true, 2);
    for (const id of getNewClimbBlessings(2)) assert.ok(html.includes(CLIMB_BLESSINGS[id].name) && html.includes(CLIMB_BLESSINGS[id].desc), id);
    for (const id of NEW_IDS.filter((one) => CLIMB_BLESSINGS[one].rank !== 2)) assert.ok(!html.includes(CLIMB_BLESSINGS[id].name), `${id}: 다른 단계의 것은 말하지 않는다`);
    assert.equal(render(false, 2), '');
    assert.equal(render(true, 5), '');
});

test('새 여정의 기록: 새 전투를 켰을 때만 열린 축복을 한 줄로 말한다', () => {
    const ascend = (forestSlice) => gameReducer({
        ...INITIAL_STATE, bootStage: 'ready', gameState: GS.ASCENSION,
        player: { ...INITIAL_STATE.player, name: '시험자', level: 48, settings: { forestSlice }, meta: { ...INITIAL_STATE.player.meta, prestigeRank: 0 } },
    }, { type: AT.ASCEND, payload: { challengeModifiers: [], seed: 1, expectedPrestigeRank: 0, sourceReceiptKey: null } });
    const opened = MSG.CLIMB_BLESSINGS_OPENED(getNewClimbBlessings(1).map((id) => CLIMB_BLESSINGS[id].name));
    const on = ascend(true);
    assert.equal(on.player.meta.prestigeRank, 1);
    assert.equal(on.logs.filter(({ text }) => text === opened).length, 1);
    assert.equal(ascend(false).logs.filter(({ text }) => text === opened).length, 0);
});
