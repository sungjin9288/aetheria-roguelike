import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.js';
import { DB } from '../src/data/db.js';
import { ENHANCE_BRANCHES, ENHANCE_BRANCH_IDS } from '../src/data/enhanceBranches.js';
import { MSG } from '../src/data/messages.js';
import { RELICS, RELIC_SYNERGIES } from '../src/data/relics.js';
import { INITIAL_STATE } from '../src/reducers/gameReducer.js';
import { resolveCombatActionTurn } from '../src/systems/combatActionTurn.js';
import { resolveCombatItemTurn } from '../src/systems/combatItemTurn.js';
import { getPackCompanions, getSliceBreakDamage } from '../src/systems/forestSlice.js';
import { BEHAVIOR_COMBO_EFFECTS } from '../src/systems/relicBehaviorCombos.js';
import { endCombatScope } from '../src/utils/combatScope.js';
import { getEnemyIntent } from '../src/utils/enemyIntent.js';
import { getEnhanceBranchStages, getEnhanceBranchSummary } from '../src/utils/enhanceBranchView.js';
import { calculateFullStats } from '../src/utils/statsCalculator.js';

/**
 * 빌드가 싸우는 법을 바꾼다(2026-12-28, docs/design/overhaul-2026-12/BUILD_RULES_SPEC.md) — 강화 갈래와 행동 조합이 새 전투에서만 듣는 규칙.
 *
 * 지키는 것: ① 새 전투가 서지 않는 곳은 지금까지의 수치 그대로다 ② 규칙은 문구가 말한 순간에만 듣고 난수를 쓰지 않는다 ③ 무기 규칙은
 * 막거나 헛돌린 사람만 얻는다 — 예고를 읽지 않고 세게만 치는 행동에는 아무것도 주지 않는다(첫 설계가 이것을 어겨 읽는 이득이 사라졌다).
 */

const RULES = BALANCE.FOREST_SLICE;
const REGION = RULES.REGIONS[0];
const NOW = 1_700_000_000_000;
const POTION = { ...DB.ITEMS.consumables[0], id: 'potion' };
const ITEM_TYPE = { weapon: 'weapon', armor: 'armor', offhand: 'shield' };

const idOf = (rule) => ENHANCE_BRANCH_IDS.find((id) => ENHANCE_BRANCHES[id].rule === rule);
/** 그 규칙의 갈래까지 고른 장비 한 벌 — 앞 단계는 규칙이 없거나 다른 규칙이라 +3 규칙만 볼 때는 +3 장비를 쓴다. */
const gearWith = (rule) => {
    const { kind, level } = ENHANCE_BRANCHES[idOf(rule)];
    const before = BALANCE.ENHANCE_BRANCH_LEVELS.filter((at) => at < level)
        .map((at) => ENHANCE_BRANCH_IDS.find((id) => ENHANCE_BRANCHES[id].kind === kind && ENHANCE_BRANCHES[id].level === at));
    const item = { id: `gear-${rule}`, name: '시험 장비', type: ITEM_TYPE[kind], val: 0, enhance: level };
    return { with: { [kind]: { ...item, enhanceBranches: [...before, idOf(rule)] } }, without: { [kind]: { ...item, enhanceBranches: before } } };
};
const makePlayer = (extra = {}) => ({
    name: '시험자', job: '모험가', level: 10, hp: 1_000, maxHp: 1_000, mp: 60, maxMp: 100, atk: 60, def: 0, gold: 0, loc: REGION,
    inv: [], equip: {}, relics: [], status: [], titles: [], stats: { kills: 0 }, meta: {}, settings: { forestSlice: true },
    skillLoadout: { selected: 0, cooldowns: {} }, combatFlags: {}, ...extra,
});
const foe = (next, extra = {}, slice = {}) => ({
    name: '늑대', baseName: '늑대', level: 10, hp: 10_000, maxHp: 10_000, atk: 100, def: 0, exp: 10, gold: 10,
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
const turn = (player, enemy, kind) => {
    const rng = counting();
    const result = resolveCombatActionTurn({ player, enemy, kind, initialPlayer: INITIAL_STATE.player, seed: 1, now: NOW, rng });
    return { ...result, calls: rng.calls };
};
const drink = (player, enemy) => {
    const rng = counting();
    const result = resolveCombatItemTurn({ player: { ...player, inv: [POTION] }, enemy, item: POTION, initialPlayer: INITIAL_STATE.player, seed: 1, now: NOW, rng });
    return { ...result, calls: rng.calls };
};
const said = (result, name) => result.logs.some((log) => log.text.startsWith(`[${name}]`));
const ready = { guardStagger: true };
/** 규칙이 있는 장비와 없는 장비로 같은 차례를 치른다. */
const both = (rule, extra, enemy, kind) => {
    const gear = gearWith(rule);
    return [gear.with, gear.without].map((equip) => turn(makePlayer({ ...extra, equip }), enemy, kind));
};
const relicsOf = (effect) => RELIC_SYNERGIES.find((synergy) => synergy.bonus.effect === effect).requires.map((name) => ({ ...RELICS.find((relic) => relic.name === name) }));

// ── 표와 문구 ───────────────────────────────────────────────────────────────

test('표: 단계마다 규칙이 서로 다르고, 무기는 두 갈래 모두 · 방어구와 보조 장비는 한 갈래가 규칙이다', () => {
    for (const [kind, want] of Object.entries({ weapon: 2, armor: 1, offhand: 1 })) for (const level of BALANCE.ENHANCE_BRANCH_LEVELS) {
        const rules = ENHANCE_BRANCH_IDS.map((id) => ENHANCE_BRANCHES[id]).filter((one) => one.kind === kind && one.level === level).map((one) => one.rule).filter(Boolean);
        assert.equal(rules.length, want, `${kind} +${level}`);
    }
    const all = ENHANCE_BRANCH_IDS.map((id) => ENHANCE_BRANCHES[id].rule).filter(Boolean);
    assert.equal(new Set(all).size, all.length);
    assert.deepEqual(Object.keys(MSG.ENHANCE_BRANCH_RULES).sort(), [...all].sort(), '문구가 규칙마다 하나다');
    const names = Object.values(MSG.ENHANCE_BRANCH_RULES).map((one) => one.name);
    assert.equal(new Set(names).size, names.length);
    // 문구의 숫자는 상수에서 온 값과 같다.
    assert.ok(MSG.ENHANCE_BRANCH_RULES.stagger_heal.effect.includes(`${RULES.STAGGER_HEAL_RATIO * 100}%`));
    assert.ok(MSG.ENHANCE_BRANCH_RULES.fell_heal.effect.includes(`${RULES.FELL_HEAL_RATIO * 100}%`));
    assert.equal(RULES.STAGGER_EASE_MULT, 0.5);
    for (const { effect } of Object.values(MSG.ENHANCE_BRANCH_RULES)) assert.doesNotMatch(effect, /하세요|좋습니다|추천|유리/);
});

test('새 전투가 서지 않는 곳의 능력치는 지금까지의 수치이고, 서는 곳에서는 규칙이 있는 갈래의 수치만 빠진다', () => {
    const equip = (ids) => Object.fromEntries(Object.entries(ITEM_TYPE).map(([slot, type]) => [slot, {
        id: slot, name: slot, type, val: 100, enhance: 6, enhanceBranches: ids ? ENHANCE_BRANCH_IDS.filter((id) => ENHANCE_BRANCHES[id].kind === slot && ids(ENHANCE_BRANCHES[id])) : [],
    }]));
    const read = (player) => { const stats = calculateFullStats(player); return [stats.atk, stats.def, stats.critChance, stats.maxHp, stats.maxMp, stats.regenRatio ?? null]; };
    const pickers = [(def) => ['atkPct', 'defPct', 'regen'].includes(def.stat), (def) => ['crit', 'hpPct', 'mpPct'].includes(def.stat)];
    for (const pick of pickers) {
        const off = read(makePlayer({ equip: equip(pick), settings: { forestSlice: false } }));
        const bare = read(makePlayer({ equip: equip(null), settings: { forestSlice: false } }));
        assert.notDeepEqual(off, bare);
        for (const loc of ['시작의 마을', '혼돈의 심연']) assert.deepEqual(read(makePlayer({ equip: equip(pick), loc })), off, `${loc}에서는 수치 그대로다`);
        assert.deepEqual(read(makePlayer({ equip: equip(pick), trialRun: { dayKey: 'x' } })), off, '오늘의 시련도 수치다');
        const inside = read(makePlayer({ equip: equip(pick) }));
        assert.deepEqual(inside.slice(0, 3), bare.slice(0, 3), '공격력 · 방어력 · 치명타 갈래는 규칙이 됐다');
        assert.deepEqual(inside.slice(3, 5), off.slice(3, 5), '최대 생명 · 최대 기력 갈래는 수치로 남는다');
    }
});

// ── 갈래 여덟 ───────────────────────────────────────────────────────────────

test('무기 규칙은 읽지 않은 행동에 아무것도 주지 않는다 — 예고 넷 × 일반 공격 · 기술이 갈래 없이와 바이트까지 같다', () => {
    const weaponRules = ENHANCE_BRANCH_IDS.map((id) => ENHANCE_BRANCHES[id]).filter((def) => def.kind === 'weapon').map((def) => def.rule);
    const strip = ({ player, ...rest }) => ({ ...rest, player: { ...player, equip: null } });
    for (const rule of weaponRules) for (const next of ['attack', 'heavy', 'guard', 'counter']) for (const guarding of [false, true]) for (const kind of ['attack', 'skill']) {
        const [on, off] = both(rule, { job: '전사' }, pack(next, 3, { guarding }), kind);
        assert.deepEqual(strip(on), strip(off), `${rule} · ${next}${guarding ? ' · 방어 자세' : ''} · ${kind}`);
    }
});

test('몰아 치기: 받아냄이 실린 일격이 동료 하나를 더 쓰러뜨린다', () => {
    for (const kind of ['attack', 'skill']) {
        const [on, off] = both('stagger_cleave', { job: '전사', combatFlags: ready }, pack('guard'), kind);
        assert.equal(getPackCompanions(off.enemy) - getPackCompanions(on.enemy), 1, kind);
        assert.equal(on.calls, off.calls, '난수를 더 쓰지 않는다');
    }
});

test('빈틈 베기: 반격 자세가 헛돌면 동료 하나가 쓰러지고, 건드리면 아니다', () => {
    const [on, off] = both('whiff_fell', {}, pack('counter', 3, {}, { counters: true }), 'guard');
    assert.deepEqual([getPackCompanions(on.enemy), getPackCompanions(off.enemy)], [2, 3]);
    assert.ok(said(on, MSG.ENHANCE_BRANCH_RULES.whiff_fell.name));
    assert.equal(on.calls, off.calls);
    const [lone] = both('whiff_fell', {}, foe('counter', {}, { counters: true }), 'guard');
    assert.equal(said(lone, MSG.ENHANCE_BRANCH_RULES.whiff_fell.name), false, '동료가 없으면 말하지 않는다');
});

test('무릎 꿇리기: 받아냄이 실린 일격을 맞은 적은 다음 행동을 잃는다 — 예고된 강타도 끊긴다', () => {
    const [on, off] = both('stagger_stun', { combatFlags: ready }, foe('attack'), 'attack');
    assert.equal(on.player.hp, 1_000, '적이 치지 못했다');
    assert.ok(off.player.hp < 1_000);
    const [broken] = both('stagger_stun', { combatFlags: ready }, foe('heavy'), 'attack');
    assert.equal(broken.player.hp, 1_000);
    assert.ok(broken.logs.some((log) => log.text === MSG.SLICE_HEAVY_BROKEN('늑대')));
    const [plain] = both('stagger_stun', {}, foe('attack'), 'attack');
    assert.ok(plain.player.hp < 1_000, '받아냄이 없으면 듣지 않는다');
});

test('숨 고르기: 방어 자세인 적 앞에서 막으면 받아냄을 얻는다', () => {
    const [on, off] = both('guard_ready', {}, foe('attack', { guarding: true }), 'guard');
    assert.deepEqual([Boolean(on.player.combatFlags.guardStagger), Boolean(off.player.combatFlags.guardStagger)], [true, false]);
    const [open] = both('guard_ready', {}, foe('attack'), 'guard');
    assert.equal(Boolean(open.player.combatFlags.guardStagger), false, '방어 자세가 아니면 듣지 않는다');
    const [struck] = both('guard_ready', {}, foe('attack', { guarding: true }), 'attack');
    assert.equal(Boolean(struck.player.combatFlags.guardStagger), false, '막지 않으면 듣지 않는다');
});

test('등지기: 막는 동안 동료의 몫이 없다 — 막지 않으면 그대로이고 예고의 숫자도 같은 값이다', () => {
    const [on, off] = both('guard_screen', {}, pack('guard'), 'guard');
    assert.equal(on.player.hp, 1_000);
    assert.ok(off.player.hp < 1_000);
    assert.equal(on.calls, off.calls);
    const [openOn, openOff] = both('guard_screen', {}, pack('guard'), 'attack');
    assert.equal(openOn.player.hp, openOff.player.hp);
});

test('버텨 낸 숨: 받아냄을 얻을 때마다 실효 최대 생명의 8%까지 되찾는다', () => {
    const [on, off] = both('stagger_heal', { hp: 500 }, foe('heavy'), 'guard');
    assert.equal(on.player.hp - off.player.hp, Math.floor(calculateFullStats(on.player).maxHp * RULES.STAGGER_HEAL_RATIO));
    const [whiff, bare] = both('stagger_heal', { hp: 500 }, foe('counter', {}, { counters: true }), 'guard');
    assert.ok(whiff.player.hp > bare.player.hp, '헛돌림도 받아냄이다');
    const [attackTurn, attackBare] = both('stagger_heal', { hp: 500 }, foe('attack'), 'guard');
    assert.equal(attackTurn.player.hp, attackBare.player.hp, '강타가 아닌 공격을 막은 것은 받아냄이 아니다');
});

test('거두는 손: 쓰러뜨린 동료 하나마다 생명을 되찾고, 가득하면 기록하지 않는다', () => {
    const [on, off] = both('fell_heal', { hp: 500 }, pack('guard'), 'attack');
    assert.equal(on.player.hp - off.player.hp, Math.max(1, Math.floor(calculateFullStats(on.player).maxHp * RULES.FELL_HEAL_RATIO)));
    const [none, bare] = both('fell_heal', { hp: 500 }, foe('attack'), 'attack');
    assert.equal(none.player.hp, bare.player.hp);
});

test('받아 흘리기: 받아냄을 얻은 뒤의 적 차례 한 번만 받는 피해가 절반이다', () => {
    const [on, off] = both('stagger_ease', {}, foe('heavy'), 'guard');
    assert.equal(on.player.hp, off.player.hp, '그 강타를 막은 차례가 아니라 다음 차례다');
    assert.equal(on.player.combatFlags.staggerEase, true);
    const next = foe('attack');
    const second = [on, off].map((one) => turn(one.player, next, 'attack'));
    const taken = second.map((one, index) => [on, off][index].player.hp - one.player.hp);
    assert.equal(taken[0], Math.floor(taken[1] * RULES.STAGGER_EASE_MULT));
    assert.equal(getEnemyIntent(on.player, next).hit, taken[0], '예고의 숫자가 실제 받는 피해다');
    const third = second.map((one) => one.player.hp - turn(one.player, next, 'attack').player.hp);
    assert.equal(third[0], third[1], '한 번뿐이다');
    assert.deepEqual([endCombatScope(on.player).combatFlags?.staggerEase, endCombatScope({ ...on.player, combatFlags: { easeNow: true } }).combatFlags?.easeNow], [undefined, undefined]);
});

// ── 행동 조합 여섯 ──────────────────────────────────────────────────────────

test('조합 문구: 행동 조합 여섯만 새 전투의 몫을 말하고, 새 전투가 아니면 지금까지의 싸움이다', () => {
    const spoken = RELIC_SYNERGIES.filter((synergy) => synergy.sliceDesc).map((synergy) => synergy.bonus.effect);
    assert.deepEqual([...spoken].sort(), [...BEHAVIOR_COMBO_EFFECTS].sort());
    for (const { sliceDesc } of RELIC_SYNERGIES) if (sliceDesc) assert.doesNotMatch(sliceDesc, /하세요|좋습니다|추천|유리/);
});

test('교차 리듬: 막기 바로 다음 일반 공격에도 듣는다', () => {
    const player = makePlayer({ relics: relicsOf('cross_rhythm') });
    const guarded = turn(player, foe('attack'), 'guard');
    const after = turn(guarded.player, foe('attack'), 'attack');
    const plain = turn(player, foe('attack'), 'attack');
    assert.ok(10_000 - after.enemy.hp > (10_000 - plain.enemy.hp) * 1.5);
});

test('셋째 박자: 모든 행동을 세고 끊은 행동은 둘이다 — 둘을 센 기술이 남은 동료를 모두 쓰러뜨린다', () => {
    const base = makePlayer({ job: '전사', relics: relicsOf('third_beat') });
    assert.equal(turn(base, pack('attack'), 'guard').player.combatFlags.beatCount, 1, '막기는 한 박자다');
    assert.equal(turn(base, pack('attack'), 'attack').player.combatFlags.beatCount, 1);
    const broken = turn({ ...base, atk: 900 }, foe('heavy', { hp: 9_000, maxHp: 9_000 }), 'skill');
    assert.equal(broken.signals.slice.heavyBroken, true);
    assert.equal(broken.player.combatFlags.beatCount, 2, '강타를 끊은 기술은 두 박자다');
    const beat = turn({ ...base, combatFlags: { beatCount: 2 } }, pack('guard'), 'skill');
    const plain = turn(base, pack('guard'), 'skill');
    assert.equal(getPackCompanions(beat.enemy), 0);
    assert.ok(getPackCompanions(plain.enemy) > 0);
    assert.equal(beat.calls, plain.calls);
});

test('절멸자: 동료가 감싸도 생명 35% 이하의 우두머리를 마무리한다', () => {
    const relics = relicsOf('finisher');
    assert.equal(turn(makePlayer({ relics }), pack('guard', 3, { hp: 3_000 }), 'attack').kind, 'victory');
    assert.equal(turn(makePlayer(), pack('guard', 3, { hp: 3_000 }), 'attack').kind, 'continue');
    assert.equal(turn(makePlayer({ relics }), pack('guard', 3, { hp: 6_000 }), 'attack').kind, 'continue', '문턱 위에서는 아니다');
});

test('전투 물약술: 소모품이 차례를 쓰지 않고 동료 하나를 쓰러뜨린다 — 준비한 기술을 쓰기 전의 두 번째는 차례를 쓴다', () => {
    const player = makePlayer({ hp: 400, relics: relicsOf('battle_alchemy') });
    const enemy = pack('attack');
    const first = drink(player, enemy);
    assert.equal(first.kind, 'continue');
    assert.ok(first.player.hp > 400);
    assert.equal(first.calls, 0, '적이 행동하지 않아 난수도 없다');
    assert.deepEqual([first.enemy.slice.next, getPackCompanions(first.enemy), first.signals.enemyActed], ['attack', 2, false]);
    const second = drink({ ...first.player, hp: 400 }, first.enemy);
    assert.equal(second.signals.enemyActed, true);
    const plain = drink(makePlayer({ hp: 400 }), enemy);
    assert.equal(plain.signals.enemyActed, true);
    const legacy = drink(player, { ...enemy, slice: undefined });
    assert.equal(legacy.signals.enemyActed, true, '새 전투가 아니면 지금까지처럼 차례를 쓴다');
});

test('끊는 일격: 절반의 피해로 끊고, 끊으면 다음 행동이 사라지고 동료 하나가 쓰러진다', () => {
    const relics = relicsOf('break_strike');
    const need = getSliceBreakDamage(pack('heavy'));
    assert.equal(getEnemyIntent(makePlayer({ relics }), pack('heavy')).breakDamage, Math.ceil(need / 2), '예고가 말하는 피해도 절반이다');
    assert.equal(getEnemyIntent(makePlayer(), pack('heavy')).breakDamage, need);
    const player = makePlayer({ job: '전사', atk: 900, relics });
    const broken = turn(player, pack('heavy', 3, { hp: 9_000, maxHp: 9_000 }), 'skill');
    assert.equal(broken.signals.slice.heavyBroken, true);
    assert.equal(broken.enemy.stunnedTurns, 1, '이 차례가 비고 다음 행동 하나가 남는다');
});

test('공허의 용: 끊겼거나 헛돈 적을 추격하면 남은 동료가 모두 쓰러진다', () => {
    const relics = relicsOf('void_pursuit');
    const whiffed = turn(makePlayer({ relics }), pack('counter', 3, {}, { counters: true }), 'guard');
    assert.equal(whiffed.enemy.pursuitOpen, true);
    assert.equal(getPackCompanions(turn(whiffed.player, whiffed.enemy, 'attack').enemy), 0);
    const plain = turn(makePlayer(), pack('counter', 3, {}, { counters: true }), 'guard');
    assert.equal(getPackCompanions(turn(plain.player, plain.enemy, 'attack').enemy), 2);
});

// ── 화면 ────────────────────────────────────────────────────────────────────

test('강화 화면: 새 전투를 켜면 규칙 이름 · 효과와 그 밖의 수치를 함께 말하고, 끄면 지금까지와 같다', () => {
    const item = { id: 'w', name: '장검', type: 'weapon', val: 20, enhance: 2 };
    const options = (settings) => getEnhanceBranchStages(makePlayer({ equip: { weapon: item }, settings }), item, 'weapon')[0].options;
    const [on, off] = [options({ forestSlice: true }), options({ forestSlice: false })];
    for (const [index, id] of on.map((one) => one.id).entries()) {
        const def = ENHANCE_BRANCHES[id];
        const numeric = MSG.ENHANCE_BRANCH_EFFECT(def.stat, def.value);
        assert.deepEqual([on[index].name, on[index].effect, on[index].elsewhere], [MSG.ENHANCE_BRANCH_RULES[def.rule].name, MSG.ENHANCE_BRANCH_RULES[def.rule].effect, MSG.ENHANCE_BRANCH_ELSEWHERE(numeric)]);
        assert.deepEqual([off[index].name, off[index].effect, off[index].elsewhere], [MSG.ENHANCE_BRANCH_NAMES[def.stat], numeric, undefined]);
    }
    const chosen = { ...item, enhance: 3, enhanceBranches: [on[0].id] };
    assert.ok(getEnhanceBranchSummary(chosen, makePlayer()).includes(on[0].name));
    assert.ok(getEnhanceBranchSummary(chosen, makePlayer({ settings: { forestSlice: false } })).includes(off[0].name));
    assert.equal(getEnhanceBranchSummary(chosen), getEnhanceBranchSummary(chosen, makePlayer({ settings: {} })), '플레이어를 모르면 기본값(켬)이다');
});
