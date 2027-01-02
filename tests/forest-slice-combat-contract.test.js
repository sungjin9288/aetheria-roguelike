import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { BALANCE } from '../src/data/constants.js';
import { CLIMB_BLESSINGS, CLIMB_BLESSING_IDS } from '../src/data/climbBlessings.js';
import { DB } from '../src/data/db.js';
import { MSG } from '../src/data/messages.js';
import { RELICS, RELIC_SYNERGIES } from '../src/data/relics.js';
import { createCombatActions } from '../src/hooks/useCombatActions.js';
import { AT } from '../src/reducers/actionTypes.js';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.js';
import { GS } from '../src/reducers/gameStates.js';
import { CombatEngine } from '../src/systems/CombatEngine.js';
import { getClimbBlessings, hasClimbBlessing } from '../src/systems/climbBlessing.js';
import { resolveCombatActionTurn } from '../src/systems/combatActionTurn.js';
import { resolveCombatItemTurn } from '../src/systems/combatItemTurn.js';
import {
    canLeadPack, getPackCompanions, getSliceBreakDamage, isForestSliceActive, isSliceHeavyBroken, planNextIntent, prepareSliceEnemy,
} from '../src/systems/forestSlice.js';
import { getGuardMpGain, getGuardMult, guardDamage } from '../src/systems/sliceGuard.js';
import { isOneShotWithMinimumAttack } from '../src/utils/autoExplore.js';
import { endCombatScope } from '../src/utils/combatScope.js';
import { getEnemyIntent } from '../src/utils/enemyIntent.js';
import { getSliceCombatView, getSliceIntentView } from '../src/utils/sliceCombatView.js';
import { estimateEnemyMaxHit } from '../src/utils/enemyThreat.js';
import { createSeededRandom } from '../src/utils/seededRandom.js';
import { calculateFullStats } from '../src/utils/statsCalculator.js';

/**
 * 숲 조각 A단계 — 전투 핵심(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §1 ~ §6).
 *
 * 첫 번째 계약은 "끄면 지금 게임과 같다"이다: `enemy.slice`가 없는 적은 결과 · 난수 소비 · 상태의 모양이 바꾸기 전과 같다. 그다음이
 * 확정 예고(말한 행동을 그대로 한다) · 끊기 · 막기 · 무리(감싸기) · 축복 여섯이다. 축복은 있을 때와 없을 때를 함께 본다.
 * 난수는 모두 주입한다.
 */

const RULES = BALANCE.FOREST_SLICE;
const FOREST = RULES.REGIONS[0];
const NOW = 1_700_000_000_000;

// ── 시험 재료 ───────────────────────────────────────────────────────────────

const makePlayer = (extra = {}) => ({
    name: '시험자', job: '모험가', level: 10, hp: 1_000, maxHp: 1_000, mp: 50, maxMp: 100, atk: 58, def: 0, gold: 0, loc: FOREST,
    inv: [], equip: {}, relics: [], status: [], titles: [], stats: { kills: 0 }, meta: {},
    skillLoadout: { selected: 0, cooldowns: {} }, combatFlags: {}, ...extra,
});
/** 엔진이 읽는 공격력(성향 배율 뒤)이 정확히 `power`인 플레이어. 굴림 0.5에서 일반 공격의 피해가 이 값이다. */
const makePower = (power, extra = {}) => {
    for (let atk = 1; atk <= power; atk += 1) if (calculateFullStats(makePlayer({ ...extra, atk })).atk === power) return makePlayer({ ...extra, atk });
    throw new Error(`공격력 ${power}을 만들 수 없다`);
};
const POTION = { ...DB.ITEMS.consumables[0], id: 'potion' };
const withBlessings = (player, ...blessings) => ({ ...player, fieldMap: { shape: 'node', loc: player.loc, seq: 1, seed: 7, pos: 0, visited: [0], openedChests: [], blessings } });
const makeFoe = (extra = {}) => ({
    name: '늑대', baseName: '늑대', level: 10, hp: 1_000, maxHp: 1_000, atk: 100, def: 0, exp: 10, gold: 10,
    pattern: { guardChance: 0, heavyChance: 0 }, ...extra,
});
/** 예고가 정해진 숲 조각의 적. */
const sliceFoe = (next, extra = {}, slice = {}) => ({ ...makeFoe(extra), slice: { sinceHeavy: 0, next, ...slice } });
/** 동료 `summons`명을 거느린 무리의 우두머리. */
const packFoe = (next, extra = {}, slice = {}) => sliceFoe(next, {
    summons: 2, mechanics: { summon: { name: MSG.SLICE_COMPANION_NAME('늑대'), count: RULES.PACK_SIZE, hitMult: RULES.PACK_HIT_MULT } }, ...extra,
}, { pack: true, ...slice });
/** 소비한 난수 수를 세는 고정 굴림. */
const counting = (value = 0.5) => {
    const rng = () => { rng.calls += 1; return value; };
    rng.calls = 0;
    return rng;
};
const statsOf = (player, extra = {}) => ({ ...calculateFullStats(player), critChance: 0, ...extra });
const turn = (player, enemy, kind, rng = counting()) => resolveCombatActionTurn({ player, enemy, kind, initialPlayer: INITIAL_STATE.player, seed: 1, now: NOW, rng });
const itemTurn = (player, enemy, rng = counting()) => resolveCombatItemTurn({
    player: { ...player, hp: player.hp - 1, inv: [POTION] }, enemy, item: POTION, initialPlayer: INITIAL_STATE.player, seed: 1, now: NOW, rng,
});
const enemyAct = (player, enemy, rng = counting(), extraStats = {}) => CombatEngine.enemyAttack(player, enemy, statsOf(player, extraStats), rng);
const texts = (result) => result.logs.map((log) => log.text);
const relicOf = (effect) => ({ ...RELICS.find((relic) => relic.effect === effect) });
const synergyOf = (effect) => RELIC_SYNERGIES.find((synergy) => synergy.bonus.effect === effect);
/** 적이 실제로 한 행동 — 결과만 보고 가른다(예고를 읽지 않는다). */
const performed = (result) => {
    if (result.updatedEnemy.guarding) return 'guard';
    if (result.isCrit) return 'heavy';
    return result.damage > 0 ? 'attack' : 'none';
};

// ── 1. 끄면 지금 게임과 같다 ────────────────────────────────────────────────

const RELIC_SETS = [[], ['reflect', 'reflect_crit', 'on_hit_freeze', 'entropy_tick', 'execute_bonus']];
const legacyFoes = () => [
    { name: '늑대', baseName: '늑대', hp: 420, maxHp: 420, atk: 46, def: 8, exp: 10, gold: 5, level: 8, pattern: { guardChance: 0.2, heavyChance: 0.35 }, statusOnHit: 'poison' },
    { name: '정예 늑대', baseName: '늑대', hp: 700, maxHp: 700, atk: 52, def: 10, exp: 10, gold: 5, level: 8, isElite: true, pattern: { guardChance: 0.25, heavyChance: 0.3 }, phase2: { name: '격노한 늑대', atkBonus: 0.2, pattern: { guardChance: 0.1, heavyChance: 0.5 }, log: '격노' } },
    { name: '시험 보스', baseName: '시험 보스', hp: 1500, maxHp: 1500, atk: 60, def: 12, exp: 10, gold: 5, level: 8, isBoss: true, pattern: { guardChance: 0.3, heavyChance: 0.3 },
        phase2: { name: '깨어난 보스', atkBonus: 0.1, pattern: { guardChance: 0.2, heavyChance: 0.4 }, log: '각성' },
        mechanics: { summon: { name: '망자', count: 2, hitMult: 0.2 }, charge: { name: '분쇄' }, guardCounter: { mult: 0.6 } } },
];

/** `act`(2026-12-30 기술 연출)는 무대만 읽는 표시용 이름이라 기준에서 뺀다 — 나머지 키 · 숫자 · 난수 수는 그대로여야 한다. */
const signalKeys = (signals) => Object.keys(signals ?? {}).filter((key) => key !== 'act').sort().join();

/** 숲 조각이 아닌 싸움 216판의 숫자 · 난수 수 · 상태의 키 목록을 한 값으로 접는다. */
const digestLegacyFights = () => {
    const rows = [];
    for (const effects of RELIC_SETS) for (const job of ['전사', '어쌔신', '성직자']) for (const foe of legacyFoes()) for (let seed = 1; seed <= 12; seed += 1) {
        let player = {
            ...structuredClone(INITIAL_STATE.player), name: '기준', job, level: 20, hp: 900, maxHp: 900, mp: 400, maxMp: 400, atk: 70, def: 14,
            relics: RELICS.filter((relic) => effects.includes(relic.effect)), loc: FOREST,
            skillLoadout: { selected: seed % 5, cooldowns: {} },
        };
        let enemy = structuredClone(foe);
        for (let round = 0; round < 8 && enemy; round += 1) {
            player = { ...player, inv: [POTION] };
            const base = createSeededRandom(seed * 1000 + round);
            let calls = 0;
            const rng = () => { calls += 1; return base(); };
            const kind = ['attack', 'skill', 'item', 'attack', 'escape', 'skill'][round % 6];
            const common = { player, enemy, initialPlayer: INITIAL_STATE.player, seed, now: NOW, rng };
            const result = kind === 'item'
                ? resolveCombatItemTurn({ ...common, item: POTION })
                : resolveCombatActionTurn({ ...common, kind });
            const after = result.enemy;
            rows.push([
                result.kind, result.player.hp, result.player.mp, after?.hp ?? null, after?.summons ?? null, after?.stunnedTurns ?? null, after?.guarding ?? null, calls,
                Object.keys(after ?? {}).sort().join(), Object.keys(result.player.combatFlags ?? {}).sort().join(), signalKeys(result.signals),
                after ? estimateEnemyMaxHit(result.player, after) : null, after ? getEnemyIntent(result.player, after)?.hit ?? null : null,
            ].join('|'));
            if (['defeat', 'escape', 'victory'].includes(result.kind)) break;
            ({ player, enemy } = result);
        }
    }
    return { rows: rows.length, digest: createHash('sha256').update(rows.join('\n')).digest('hex') };
};

test('끈 게임: enemy.slice가 없는 싸움은 바꾸기 전과 숫자 · 난수 수 · 상태의 키가 같다', () => {
    // 23bdb911(숲 조각 이전)에서 같은 함수로 얻은 값이다. 전투 식을 일부러 바꾸는 PR만 다시 고정한다 — 숲 조각을 고치다 붉어지면 결함이다.
    assert.deepEqual(digestLegacyFights(), { rows: 1104, digest: '20e15454274df3a114c24b10062ffcff0e62364ba9e3aa917280c75dfda6527a' });
});

test('끈 게임: 지도에 축복이 있어도 enemy.slice가 없으면 결과와 난수 수가 같고 새 상태가 생기지 않는다', () => {
    for (const kind of ['attack', 'skill']) {
        for (const roll of [0.05, 0.5, 0.95]) {
            const plain = withBlessings(makePlayer({ hp: 400, combatFlags: { comboCount: 0 } }));
            const blessed = withBlessings(plain, ...CLIMB_BLESSING_IDS);
            const foe = makeFoe({ guarding: true, summons: 2, isBoss: true, mechanics: { summon: { name: '망자', count: 2, hitMult: 0.2 } }, pattern: { guardChance: 0.2, heavyChance: 0.3 } });
            const [rngA, rngB] = [counting(roll), counting(roll)];
            const a = turn(plain, foe, kind, rngA);
            const b = turn(blessed, foe, kind, rngB);
            assert.equal(rngA.calls, rngB.calls);
            assert.equal(a.kind, 'continue');
            assert.deepEqual({ ...b, player: { ...b.player, fieldMap: undefined } }, { ...a, player: { ...a.player, fieldMap: undefined } });
            // 엔진이 돌려주는 모양도 그대로다(증빙 스크립트가 결과를 통째로 해시한다).
            const direct = kind === 'attack' ? CombatEngine.attack(plain, foe, statsOf(plain), counting(roll)) : CombatEngine.performSkill(plain, foe, statsOf(plain), { name: '강타', mp: 10, mult: 1.5 }, counting(roll));
            assert.equal('damageDealt' in direct, false);
            assert.equal('slice' in a.enemy, false);
            assert.equal('slice' in a.signals, false);
            assert.deepEqual(Object.keys(a.player.combatFlags).filter((key) => key.startsWith('guard')), []);
        }
    }
});

// ── 2. 켜지는 자리 · 찍기 ───────────────────────────────────────────────────

test('켜짐은 설정이 false가 아님 ∧ 규칙이 서는 사냥 지역 ∧ 오늘의 시련이 아님 하나다', () => {
    const on = makePlayer({ settings: { forestSlice: true } });
    assert.equal(isForestSliceActive(on), true);
    // 값이 없는 이전 세이브 · 새 캐릭터는 켬이고, 플레이어가 끈 경우만 끔이다(2026-12-29 소유자 결정, LIVING_LOOP_SPEC §1)
    for (const settings of [undefined, {}]) assert.equal(isForestSliceActive(makePlayer({ settings })), true, JSON.stringify(settings));
    assert.equal(isForestSliceActive(makePlayer({ settings: { forestSlice: false } })), false);
    for (const loc of RULES.REGIONS) assert.equal(isForestSliceActive({ ...on, loc }), true, loc);
    for (const loc of ['시작의 마을', '황금 왕국', '혼돈의 심연', undefined]) assert.equal(isForestSliceActive({ ...on, loc }), false, String(loc));
    assert.deepEqual([...RULES.REGIONS], [...BALANCE.FIELD_MAP_REGIONS], '지도를 걷는 사냥 지역 전부다(지역마다 쟀다 — FOREST_SLICE_SPEC §11)');
    assert.equal(isForestSliceActive({ ...on, trialRun: { dayKey: '2026-12-28' } }), false);
    assert.equal(isForestSliceActive(null), false);
});

test('찍기: 같은 씨앗이면 같은 첫 예고이고, 씨앗이 다르면 세 예고가 모두 나온다 — 생명 · 공격력은 그대로다', () => {
    const wolf = Object.freeze(makeFoe({ pattern: { guardChance: 0.3, heavyChance: 0.3 } }));
    const seen = new Set();
    for (let seed = 0; seed < 60; seed += 1) {
        const stamped = prepareSliceEnemy(wolf, { seed });
        assert.deepEqual(prepareSliceEnemy(wolf, { seed }), stamped);
        assert.deepEqual([stamped.hp, stamped.maxHp, stamped.atk, stamped.def], [wolf.hp, wolf.maxHp, wolf.atk, wolf.def]);
        assert.equal(stamped.summons, undefined);
        seen.add(stamped.slice.next);
    }
    assert.deepEqual([...seen].sort(), ['attack', 'guard', 'heavy']);
});

test('찍기: 무리는 일반 적에게만 붙는다(정예 · 보스 · 페이즈가 있는 적은 동료 없이 예고만)', () => {
    const pack = prepareSliceEnemy(makeFoe(), { seed: 3, pack: true });
    assert.equal(getPackCompanions(pack), RULES.PACK_SIZE);
    assert.deepEqual(pack.mechanics.summon, { name: '늑대 동료', count: 3, hitMult: 0.25 });
    for (const extra of [{ isElite: true }, { isBoss: true }, { phase2: { name: '격노', log: '' } }, { phase3: { name: '끝', log: '' } }]) {
        const foe = makeFoe(extra);
        assert.equal(canLeadPack(foe), false);
        const stamped = prepareSliceEnemy(foe, { seed: 3, pack: true });
        assert.equal(getPackCompanions(stamped), 0);
        assert.equal(stamped.mechanics, undefined);
        assert.ok(stamped.slice.next);
    }
});

// ── 3. 확정 예고 ────────────────────────────────────────────────────────────

test('예고 추첨: 그 적의 pattern 확률 그대로이고, 강타 · 방어 자세는 연속하지 않으며 세 번째에는 강타다', () => {
    const plan = (roll, slice, pattern = { guardChance: 0.2, heavyChance: 0.3 }) => planNextIntent({ ...makeFoe({ pattern }), slice: { next: 'attack', sinceHeavy: 0, ...slice } }, roll);
    assert.deepEqual([plan(0, {}), plan(0.19, {}), plan(0.2, {}), plan(0.49, {}), plan(0.5, {}), plan(0.99, {})], ['guard', 'guard', 'heavy', 'heavy', 'attack', 'attack']);
    assert.equal(plan(0.3, { last: 'heavy' }), 'attack');
    assert.equal(plan(0.1, { last: 'guard', sinceHeavy: 1 }), 'attack');
    assert.equal(plan(0.3, { last: 'guard', sinceHeavy: 1 }), 'heavy');
    assert.equal(plan(0.99, { last: 'attack', sinceHeavy: 2 }), 'heavy');
    // 도발은 다음 예고부터 강타를 고르게 한다(연속 금지는 그대로).
    assert.equal(planNextIntent({ ...makeFoe({ tauntTurns: 2 }), slice: { next: 'attack', sinceHeavy: 0 } }, 0.99), 'heavy');
    assert.equal(planNextIntent({ ...makeFoe({ tauntTurns: 2 }), slice: { next: 'heavy', last: 'heavy', sinceHeavy: 0 } }, 0.99), 'attack');
});

test('적은 예고한 행동을 그대로 한다 — 씨앗 60 × 30차례 × 패턴 5종, 규칙 셋도 실제 행동 줄에서 성립한다', () => {
    const patterns = [[0, 0], [0.05, 0.35], [0.45, 0.45], [0, 1], [1, 0]];
    let actions = 0;
    for (const [guardChance, heavyChance] of patterns) for (let seed = 0; seed < 60; seed += 1) {
        const rng = createSeededRandom(seed);
        const player = makePlayer({ hp: 100_000, maxHp: 100_000 });
        let foe = prepareSliceEnemy(makeFoe({ pattern: { guardChance, heavyChance } }), { seed });
        const done = [];
        for (let i = 0; i < 30; i += 1) {
            const declared = foe.slice.next;
            const intent = getEnemyIntent(player, foe);
            const result = enemyAct(player, foe, rng);
            assert.equal(performed(result), declared, `예고 ${declared}`);
            assert.equal(intent.kind, declared);
            assert.equal(intent.hit, declared === 'guard' ? null : result.damage, '예고의 숫자 = 실제 피해');
            done.push(declared);
            foe = result.updatedEnemy;
            actions += 1;
        }
        for (let i = 1; i < done.length; i += 1) {
            assert.equal(done[i] !== 'attack' && done[i] === done[i - 1], false, `연속 ${done[i]}`);
            if (i >= 2) assert.ok(done.slice(i - 2, i + 1).includes('heavy'), `세 행동 안에 강타 없음 ${done.slice(i - 2, i + 1)}`);
        }
    }
    assert.equal(actions, 5 * 60 * 30);
});

test('예고는 회피 장비 · 도발이 바꾸지 않는다 — 방어 자세 차례에는 회피를 굴리지 않고, 도발은 다음 예고부터다', () => {
    const cloaked = makePlayer({ equip: { armor: { name: '암영 망토', type: 'armor', val: 0, evasion: 1 } } });
    assert.equal(performed(enemyAct(cloaked, sliceFoe('guard'))), 'guard');
    const evaded = enemyAct(cloaked, sliceFoe('attack', { guarding: true }));
    assert.equal(evaded.damage, 0, '공격은 회피한다');
    assert.equal(evaded.updatedEnemy.guarding, false, '회피당한 공격도 한 행동이다 — 서 있던 방어 자세가 풀린다');
    assert.equal(enemyAct(cloaked, sliceFoe('attack', { guarding: true, stunnedTurns: 1 })).updatedEnemy.guarding, true, '기절하면 행동하지 않아 자세가 남는다');
    const taunted = enemyAct(makePlayer(), sliceFoe('attack', { tauntTurns: 3 }));
    assert.equal(performed(taunted), 'attack');
    assert.equal(taunted.updatedEnemy.slice.next, 'heavy');
});

test('기절은 예고된 행동을 잃게 하고, 잃은 강타 뒤에 강타가 다시 오지 않는다', () => {
    const result = enemyAct(makePlayer(), sliceFoe('heavy', { stunnedTurns: 1, pattern: { guardChance: 0, heavyChance: 1 } }));
    assert.equal(result.damage, 0);
    assert.equal(result.updatedEnemy.slice.last, 'heavy');
    assert.equal(result.updatedEnemy.slice.next, 'attack');
});

test('보스의 충전 · 브레스는 예고보다 먼저이고 예고는 그대로 남는다', () => {
    const player = makePlayer({ hp: 100_000, maxHp: 100_000 });
    const boss = sliceFoe('guard', { isBoss: true, mechanics: { charge: { name: '분쇄' } } });
    assert.equal(getEnemyIntent(player, boss).kind, 'charging');
    const charging = enemyAct(player, boss);
    assert.equal(charging.updatedEnemy.chargeArmed, true);
    assert.equal(charging.updatedEnemy.slice.next, 'guard');
    assert.equal(getEnemyIntent(player, charging.updatedEnemy).kind, 'charge');
    const release = enemyAct(player, charging.updatedEnemy);
    assert.ok(release.damage > 0, '충전 강타는 방어 자세 예고에 막히지 않는다');
    assert.equal(release.updatedEnemy.slice.next, 'guard');
    assert.equal(performed(enemyAct(player, release.updatedEnemy)), 'guard', '기믹이 끝나면 미뤄 둔 예고를 한다');
    const cloaked = { ...player, equip: { armor: { name: '암영 망토', type: 'armor', val: 0, evasion: 1 } } };
    assert.equal(enemyAct(cloaked, charging.updatedEnemy).damage, 0, '충전 강타는 지금처럼 회피할 수 있다 — 미뤄 둔 방어 자세 예고가 바꾸지 않는다');

    const breather = sliceFoe('guard', { isBoss: true, actionCount: 2, mechanics: { breath: { every: 3, mult: 2 } } });
    assert.equal(getEnemyIntent(player, breather).kind, 'breath');
    const breath = enemyAct(player, breather);
    assert.ok(breath.damage > 0);
    assert.equal(breath.updatedEnemy.slice.next, 'guard');
});

test('예고의 숫자: 동료 몫까지 실제 엔진 값이고, 강타에는 끊는 피해가 붙으며 확률 문구가 없다', () => {
    const player = makePlayer();
    const pack = getEnemyIntent(player, packFoe('attack'));
    const alone = getEnemyIntent(player, sliceFoe('attack'));
    assert.equal(alone.hit, 100);
    assert.equal(pack.hit, 100 + 2 * 25);
    assert.equal(pack.hit, enemyAct(player, packFoe('attack')).damage);
    assert.equal('breakDamage' in pack, false);

    const heavy = getEnemyIntent(player, packFoe('heavy', { hp: 400 }));
    assert.equal(heavy.hit, 100 * BALANCE.ENEMY_HEAVY_HIT_MULT + 50);
    assert.equal(heavy.breakDamage, 180, '남은 생명이 아니라 최대 생명의 18%다');
    assert.match(heavy.label, /기술 한 번에 피해 180/);

    assert.equal(getEnemyIntent(player, sliceFoe('guard')).hit, null);
    assert.equal(getEnemyIntent(player, packFoe('guard')).hit, 50, '방어 자세여도 동료는 친다');
    for (const next of ['attack', 'heavy', 'guard']) assert.doesNotMatch(getEnemyIntent(player, packFoe(next, { pattern: { guardChance: 0.5, heavyChance: 0.45 } })).label, /%/);
    assert.equal(getEnemyIntent(player, sliceFoe('heavy', { stunnedTurns: 1 })).kind, 'stunned');
    assert.equal(getEnemyIntent(player, sliceFoe('heavy', { stunnedTurns: 1 })).hit, null, '혼자 기절하면 맞을 것이 없다');
    // 가장 센 한 방은 지금 예고와 무관하게 강타다.
    assert.equal(estimateEnemyMaxHit(player, packFoe('guard')), 190);
});

// ── 4. 끊기 ─────────────────────────────────────────────────────────────────

test('끊기: 기술 한 번의 피해가 최대 생명의 18% 이상일 때만이고 쌓이지 않는다 — 일반 공격은 아무리 세도 끊지 못한다', () => {
    const foe = sliceFoe('heavy', { hp: 900, maxHp: 1_000 });
    const need = getSliceBreakDamage(foe);
    assert.equal(need, 180);
    assert.equal(isSliceHeavyBroken(foe, foe, need - 1), false);
    assert.equal(isSliceHeavyBroken(foe, foe, need), true);
    for (const next of ['attack', 'guard']) assert.equal(isSliceHeavyBroken(sliceFoe(next), foe, 9_999), false);
    assert.equal(getSliceBreakDamage(makeFoe()), null);

    // 엔진의 공격 한 번: 굴림 0.5 = 분산 없음 · 치명타 없음 → 피해 = 공격력.
    //   끊는 피해가 그 기술의 피해와 같은 적(exact)과 하나 더 많은 적(tough)을 최대 생명으로 만든다.
    const hero = makePlayer();
    const { dealt } = turn(hero, sliceFoe('attack'), 'skill').signals.slice;
    const [exact, tough] = [dealt, dealt + 1].map((damage) => sliceFoe('heavy', { maxHp: Math.floor(damage / RULES.BREAK_RATIO), hp: dealt * 3 }));
    assert.deepEqual([exact, tough].map(getSliceBreakDamage), [dealt, dealt + 1]);
    const weak = turn(hero, tough, 'skill');
    assert.equal(weak.signals.slice.dealt, dealt);
    assert.equal(weak.signals.slice.heavyBroken, false);
    assert.equal(weak.signals.enemyHeavy, true);
    const again = turn(hero, { ...tough, hp: dealt * 2 }, 'skill');
    assert.equal(again.signals.slice.heavyBroken, false, '앞 행동의 피해는 쌓이지 않는다');

    const blow = turn(makePower(600), foe, 'attack');
    assert.deepEqual([blow.signals.slice.dealt, blow.signals.slice.heavyBroken, blow.signals.enemyHeavy], [600, false, true], '일반 공격');

    const strong = turn(hero, exact, 'skill');
    assert.equal(strong.signals.slice.heavyBroken, true);
    assert.equal(strong.signals.enemyHeavy, false);
    assert.equal(strong.player.hp, 1_000, '끊긴 차례에는 피해가 없다');
    assert.ok(texts(strong).includes(MSG.SLICE_HEAVY_BROKEN('늑대')));
    assert.equal(strong.enemy.slice.broken, undefined);
    assert.equal(strong.enemy.slice.last, 'heavy');
    assert.notEqual(strong.enemy.slice.next, 'heavy');
});

test('끊기: 기절도 강타를 끊고, 끊긴 차례에도 동료는 친다', () => {
    const player = makePlayer({ job: '전사', atk: 10, mp: 100, skillLoadout: { selected: 6, cooldowns: {} } }); // 파쇄 강타(기절)
    const stunned = turn(player, sliceFoe('heavy'), 'skill');
    assert.ok(stunned.signals.slice.dealt < 180);
    assert.equal(stunned.signals.slice.heavyBroken, true);
    assert.equal(stunned.player.hp, 1_000);

    const pack = turn(makePlayer({ atk: 400 }), packFoe('heavy'), 'skill');
    assert.equal(pack.signals.slice.heavyBroken, true);
    assert.equal(pack.player.hp, 1_000 - 25, '쓰러진 하나를 뺀 동료 하나가 친다');
});

test('끊기: 보스의 충전 끊기 규칙(15%)과 예고된 강타의 끊기는 섞이지 않는다', () => {
    const armed = sliceFoe('heavy', { isBoss: true, hp: 1_000, chargeArmed: true, chargeHpMark: 1_000, actionCount: 1, mechanics: { charge: { name: '분쇄' } } });
    assert.equal(getSliceBreakDamage(armed), null, '화면이 말하는 것은 충전 강타다');
    const result = turn(makePower(150), armed, 'attack');
    assert.ok(texts(result).includes(MSG.BOSS_CHARGE_BROKEN('늑대', '분쇄')));
    assert.equal(result.signals.slice.heavyBroken, false);
    assert.equal(result.enemy.slice.next, 'heavy', '미뤄 둔 예고는 남는다');
});

// ── 5. 막기 ─────────────────────────────────────────────────────────────────

test('막기: 이번 적 행동(동료 포함)의 피해가 ×0.3이고 기력을 돌려받으며 난수를 쓰지 않는다', () => {
    const open = enemyAct(makePlayer(), packFoe('attack'));
    assert.equal(open.damage, 150);
    const rng = counting();
    const guarded = turn(makePlayer(), packFoe('attack'), 'guard', rng);
    assert.equal(1_000 - guarded.player.hp, Math.floor(100 * RULES.GUARD_MULT) + Math.floor(50 * RULES.GUARD_MULT));
    assert.equal(guarded.player.mp, 50 + 100 * RULES.GUARD_MP_RATIO, '실효 최대 기력 100의 비율');
    assert.equal(RULES.GUARD_MP_RATIO, 0.2);
    assert.equal(guarded.player.combatFlags.guardMult, undefined, '자세는 그 차례 한 번이다');
    assert.equal(guarded.enemy.hp, 1_000);
    assert.equal(getPackCompanions(guarded.enemy), 2);
    const alone = counting();
    enemyAct(makePlayer(), packFoe('attack'), alone);
    assert.equal(rng.calls, alone.calls, '막기 몫의 난수는 0이다');

    assert.equal(getGuardMpGain(0, 12), RULES.GUARD_MP_MIN);
    assert.equal(turn(makePlayer({ mp: 98 }), sliceFoe('attack'), 'guard').player.mp, 100, '실효 최대를 넘지 않는다');
    assert.deepEqual(guardDamage(makePlayer(), 77), { damage: 77, prevented: 0 });
});

test('막기: 지속 피해는 줄지 않는다', () => {
    const poisoned = makePlayer({ status: ['poison'], statusTurns: { poison: 3 } });
    const tick = Math.max(1, Math.floor(1_000 * BALANCE.STATUS_DOT_RATIO));
    assert.equal(1_000 - turn(poisoned, sliceFoe('attack'), 'guard').player.hp, tick + 30);
});

test('막기: 이어서 막으면 두 번째부터 ×0.6이고 기력을 돌려받지 못한다 — 다른 행동이 끊는다', () => {
    const first = turn(makePlayer(), sliceFoe('attack'), 'guard');
    const second = turn(first.player, { ...sliceFoe('attack') }, 'guard');
    assert.equal(first.player.hp - second.player.hp, Math.floor(100 * RULES.GUARD_REPEAT_MULT));
    assert.equal(second.player.mp, first.player.mp);
    const third = turn(second.player, sliceFoe('attack'), 'guard');
    assert.equal(second.player.hp - third.player.hp, 60);
    for (const [label, act] of [['공격', (p) => turn(p, sliceFoe('attack'), 'attack')], ['기술', (p) => turn(p, sliceFoe('attack'), 'skill')], ['소모품', (p) => itemTurn(p, sliceFoe('attack'))], ['실패한 도주', (p) => turn(p, sliceFoe('attack'), 'escape', counting(0))]]) {
        const between = act(first.player);
        assert.equal(between.player.combatFlags.guardStreak, undefined, label);
        const fresh = turn(between.player, sliceFoe('attack'), 'guard');
        assert.equal(between.player.hp - fresh.player.hp, 30, label);
    }
    assert.deepEqual([getGuardMult(0), getGuardMult(1), getGuardMult(5)], [0.3, 0.6, 0.6]);
});

test('받아냄: 강타를 막았을 때만 다음 피해 행동 한 번이 ×1.75다', () => {
    assert.equal(RULES.STAGGER_MULT, 1.75);
    for (const next of ['attack', 'guard']) {
        const result = turn(makePlayer(), packFoe(next), 'guard');
        assert.equal(result.player.combatFlags.guardStagger, undefined, `${next}을 막아서는 얻지 못한다`);
        assert.equal(result.signals.slice.heavyGuarded, false);
    }
    const unguarded = turn(makePlayer(), sliceFoe('heavy'), 'attack');
    assert.equal(unguarded.player.combatFlags.guardStagger, undefined);
    const cloaked = makePlayer({ equip: { armor: { name: '암영 망토', type: 'armor', val: 0, evasion: 1 } } });
    assert.equal(turn(cloaked, sliceFoe('heavy'), 'guard').player.combatFlags.guardStagger, undefined, '피한 강타는 막은 것이 아니다');

    const held = turn(makePlayer(), sliceFoe('heavy'), 'guard');
    assert.equal(1_000 - held.player.hp, Math.floor(140 * RULES.GUARD_MULT));
    assert.equal(held.signals.slice.heavyGuarded, true);
    assert.equal(held.player.combatFlags.guardStagger, true);

    const strike = turn(held.player, sliceFoe('guard'), 'attack');
    assert.equal(strike.signals.slice.dealt, 60 * RULES.STAGGER_MULT);
    assert.equal(turn(strike.player, sliceFoe('guard'), 'attack').signals.slice.dealt, 60, '한 번뿐이다');
    const plainSkill = turn(makePlayer(), sliceFoe('guard'), 'skill').signals.slice.dealt;
    const skill = turn(held.player, sliceFoe('guard'), 'skill');
    assert.equal(skill.signals.slice.dealt, Math.floor(plainSkill * RULES.STAGGER_MULT));
    assert.equal(Boolean(skill.player.combatFlags.guardStagger), false);
    // 피해를 주지 않는 행동은 받아냄을 쓰지 않는다.
    const support = turn({ ...held.player, skillLoadout: { selected: 1, cooldowns: {} } }, sliceFoe('guard'), 'skill');
    assert.equal(support.player.combatFlags.guardStagger, true);
    assert.equal(itemTurn(held.player, sliceFoe('guard')).player.combatFlags.guardStagger, true);
});

test('막기: 빙결이면 차례를 잃는다(다른 행동과 같다)', () => {
    const result = turn(makePlayer({ status: ['freeze'] }), sliceFoe('heavy'), 'guard');
    assert.equal(1_000 - result.player.hp, 140);
    assert.deepEqual(result.player.status, []);
    assert.equal(result.player.mp, 50);
    assert.equal(result.player.combatFlags.guardStagger, undefined);
    // 단추도 줄어든다고 말하지 않는다 — 기절도 같다. 막을 수 있으면 말한다.
    for (const status of [['freeze'], ['stun']]) {
        for (const next of ['heavy', 'guard']) assert.deepEqual(getSliceCombatView(makePlayer({ status }), sliceFoe(next)).guard, { text: null, aria: null });
    }
    assert.equal(getSliceCombatView(makePlayer(), sliceFoe('heavy')).guard.text, MSG.SLICE_GUARD_PREVIEW(140, Math.floor(140 * RULES.GUARD_MULT)));
});

test('예고 · 막기의 숫자: 적은 내 행동 끝의 틱 뒤에 친다 — 이번에 끝나는 방어 강화 · 저주는 그 타격에 듣지 않는다', () => {
    const lossOf = (player, foe, kind) => 1_000 - turn(player, foe, kind).player.hp;
    const cases = {
        '방어 강화': (turns) => makePlayer({ def: 30, tempBuff: { atk: 0, def: 1, turn: turns, name: '시험 강화' } }),
        저주: (turns) => makePlayer({ def: 30, status: ['curse'], statusTurns: { curse: turns } }),
    };
    for (const [label, build] of Object.entries(cases)) {
        const hits = [1, 2].map((turns) => {
            const player = build(turns);
            for (const next of ['attack', 'heavy']) assert.equal(getEnemyIntent(player, sliceFoe(next)).hit, lossOf(player, sliceFoe(next), 'attack'), `${label} ${turns}턴 · ${next}`);
            for (const foe of [sliceFoe('attack'), sliceFoe('heavy'), packFoe('attack'), packFoe('guard')]) {
                const shown = getSliceCombatView(player, foe).guard.text;
                assert.equal(shown, MSG.SLICE_GUARD_PREVIEW(getEnemyIntent(player, foe).hit, lossOf(player, foe, 'guard')), `${label} ${turns}턴 · 막기 · ${foe.slice.next}`);
            }
            return getEnemyIntent(player, sliceFoe('attack')).hit;
        });
        assert.notEqual(hits[0], hits[1], `${label}: 남은 한 턴과 두 턴의 숫자가 달라야 이 시험이 뜻이 있다`);
    }
});

test('막기는 숲 조각 싸움에서만 받는다 — 밖에서는 적이 행동하지 않고 상태 · 난수가 그대로다', () => {
    const [player, foe, rng] = [makePlayer(), makeFoe(), counting()];
    const result = turn(player, foe, 'guard', rng);
    assert.equal(result.kind, 'rejected');
    assert.equal(result.player, player);
    assert.equal(result.enemy, foe);
    assert.equal(rng.calls, 0);
    assert.deepEqual(texts(result), [MSG.SLICE_GUARD_REJECTED]);

    const state = { ...INITIAL_STATE, gameState: GS.COMBAT, combatTurn: 4, player: { ...INITIAL_STATE.player, ...player }, enemy: foe };
    const action = { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind: 'guard', expectedTurn: 4, seed: 9, now: NOW } };
    const next = gameReducer(state, action);
    assert.equal(next.enemy, foe);
    assert.equal(next.player.hp, player.hp);
    assert.equal(next.player.mp, player.mp);
    assert.equal(next.combatFeedback.kind, 'rejected');
});

test('막기: 액션 팩토리 → 리듀서 경로로 한 차례가 끝나고 같은 차례를 두 번 받지 않는다', () => {
    let state = { ...INITIAL_STATE, gameState: GS.COMBAT, combatTurn: 2, player: { ...INITIAL_STATE.player, ...makePlayer() }, enemy: sliceFoe('heavy') };
    const sent = [];
    const claimed = new Set();
    const actions = createCombatActions({
        ...state, dispatch: (action) => { sent.push(action); state = gameReducer(state, action); }, addLog: () => {}, addStoryLog: () => {}, getFullStats: () => null,
        clearPendingCombat: () => {}, schedulePendingCombat: () => {}, claimCombatAction: (key) => (claimed.has(key) ? false : Boolean(claimed.add(key))),
    });
    actions.combat('guard');
    actions.combat('guard');
    const guards = sent.filter((action) => action.type === AT.RESOLVE_COMBAT_ACTION);
    assert.equal(guards.length, 1);
    assert.equal(guards[0].payload.kind, 'guard');
    assert.equal(state.combatTurn, 3);
    assert.equal(state.player.combatFlags.guardStagger, true);
    assert.deepEqual(state.combatFeedback.slice, { dealt: 0, felled: 0, heavyBroken: false, heavyGuarded: true, counterWhiffed: false, countered: false });
    assert.equal(gameReducer(state, guards[0]), state, '지난 차례의 막기는 무시한다');
});

test('막기의 상태는 전투가 끝나면 비워진다', () => {
    const player = makePlayer({ combatFlags: { comboCount: 1, guardMult: 0.3, guardStreak: 2, guardStagger: true } });
    assert.deepEqual(endCombatScope(player).combatFlags, { comboCount: 1 });
    const clean = makePlayer({ combatFlags: { comboCount: 1 } });
    assert.equal(endCombatScope(clean), clean);
    const fled = turn(player, sliceFoe('attack'), 'escape', counting(0.99));
    assert.equal(fled.kind, 'escape');
    assert.deepEqual(fled.player.combatFlags, { comboCount: 1 });
});

// ── 6. 무리 ─────────────────────────────────────────────────────────────────

test('무리: 피해를 준 행동 하나에 동료 하나, 여러 번 치는 기술은 친 수만큼 쓰러진다', () => {
    const single = turn(makePlayer(), packFoe('attack'), 'attack');
    assert.equal(getPackCompanions(single.enemy), 1);
    assert.equal(single.signals.slice.felled, 1);
    assert.equal(1_000 - single.player.hp, 100 + 25, '남은 동료 하나만 함께 친다');
    const assassin = makePlayer({ job: '어쌔신', mp: 100, skillLoadout: { selected: 4, cooldowns: {} } }); // 이중 자상(hits 2)
    const double = turn(assassin, packFoe('attack'), 'skill');
    assert.equal(getPackCompanions(double.enemy), 0);
    assert.equal(double.signals.slice.felled, 2);
    // 피해를 주지 못한 행동(실명으로 빗나감 · 강화 기술)은 동료를 쓰러뜨리지 않는다.
    assert.equal(getPackCompanions(turn(makePlayer({ status: ['blind'] }), packFoe('guard'), 'attack', counting(0)).enemy), 2);
    assert.equal(getPackCompanions(turn(makePlayer({ skillLoadout: { selected: 1, cooldowns: {} } }), packFoe('guard'), 'skill').enemy), 2);
});

test('동료의 타격: 방어력을 뺀 우두머리 일반 공격의 비율이고 예고 · 끊김 · 기절과 무관하며, 화면의 숫자가 그 값이다', () => {
    const only = (foe) => ({ ...foe, summons: 0 });
    // 손으로 센 값: 공격력 100 · 방어력 60이면 우두머리 40, 그 1/4은 10이다(이전 식은 25 − 60 → 최소 피해였다).
    for (const [def, each] of [[0, 25], [60, 10], [78, 6], [5_000, 3]]) assert.equal(enemyAct(makePlayer(), packFoe('guard'), counting(), { def }).damage, 2 * each);
    for (const def of [0, 30, 60, 90, 5_000]) {
        const hero = makePlayer({ def });
        const real = statsOf(hero).def; // 성향 배율이 붙은 실제 방어력
        const leader = Math.max(100 * BALANCE.ENEMY_MIN_DMG_RATIO, 100 - real);
        const hit = Math.max(1, Math.round(leader * RULES.PACK_HIT_MULT));
        for (const next of ['attack', 'heavy', 'guard']) {
            const foe = packFoe(next);
            assert.equal(enemyAct(hero, foe).damage - enemyAct(hero, only(foe)).damage, 2 * hit, `방어력 ${def} · ${next}`);
            assert.equal(getEnemyIntent(hero, foe).hit, enemyAct(hero, foe).damage, `화면의 숫자 ${def} · ${next}`);
        }
        const stunned = packFoe('heavy', { stunnedTurns: 1 });
        const broken = packFoe('heavy', {}, { broken: true });
        for (const [label, idle] of [['우두머리가 기절해도 친다', stunned], ['두 차례 기절', { ...stunned, stunnedTurns: 2 }], ['강타가 끊겨도 친다', broken]]) {
            assert.equal(enemyAct(hero, idle).damage, 2 * hit, label);
            assert.equal(getEnemyIntent(hero, idle).hit, 2 * hit, `화면의 숫자 · ${label}`);
            const after = Math.floor(2 * hit * RULES.GUARD_MULT);
            assert.equal(getSliceCombatView(hero, idle).guard.text, MSG.SLICE_GUARD_PREVIEW(2 * hit, after), label);
            assert.equal(1_000 - turn(hero, idle, 'guard').player.hp, after, `막은 뒤 · ${label}`);
        }
        // 막기는 동료의 합에 한 번만 듣는다.
        const guarded = turn(hero, packFoe('guard'), 'guard');
        assert.equal(1_000 - guarded.player.hp, Math.floor(2 * hit * RULES.GUARD_MULT));
    }
    // 최소 피해는 1이다.
    assert.equal(enemyAct(makePlayer({ def: 60 }), packFoe('guard', { atk: 2 })).damage, 2);
});

test('동료의 타격은 숲 조각의 무리만이다 — 보스 하수인은 공격력 × 비율에서 방어력을 뺀다', () => {
    const boss = (extra = {}) => makeFoe({ isBoss: true, summons: 2, pattern: { guardChance: 1, heavyChance: 0 }, mechanics: { summon: { name: '망자', count: 2, hitMult: 0.25 } }, ...extra });
    for (const [def, each] of [[0, 25], [10, 15], [60, 2]]) {
        assert.equal(Math.max(Math.floor(25 * BALANCE.ENEMY_MIN_DMG_RATIO), 25 - def, 1), each);
        assert.equal(enemyAct(makePlayer({ def }), boss()).damage, 2 * each, `방어력 ${def}`);
        // 숲에서 만난 보스(예고는 있지만 무리는 아니다)의 하수인도 보스 식이다.
        assert.equal(enemyAct(makePlayer({ def }), boss({ slice: { sinceHeavy: 0, next: 'guard' } })).damage, 2 * each, `예고가 있는 보스 · 방어력 ${def}`);
    }
});

test('감싸기: 동료가 남으면 우두머리는 1에서 버티고, 같은 행동이 모두 쓰러뜨리면 함께 쓰러진다', () => {
    const held = turn(makePower(5_000), packFoe('guard'), 'attack');
    assert.equal(held.kind, 'continue');
    assert.equal(held.enemy.hp, 1);
    assert.equal(held.signals.slice.dealt, 5_000, '준 피해는 막히지 않은 값이다');
    assert.ok(texts(held).includes(MSG.SLICE_LEADER_HELD('늑대')));
    const finish = turn(makePlayer({ atk: 5_000 }), packFoe('guard', { summons: 1 }), 'attack');
    assert.equal(finish.kind, 'victory');
    assert.equal(finish.signals.slice.felled, 1);
    const assassin = makePlayer({ job: '어쌔신', atk: 5_000, mp: 100, skillLoadout: { selected: 4, cooldowns: {} } });
    assert.equal(turn(assassin, packFoe('guard'), 'skill').kind, 'victory', '두 번 치는 기술은 둘 다 쓰러뜨린다');
    const oneHit = { ...assassin, skillLoadout: { selected: 6, cooldowns: {} } }; // 처형 판결(한 번)
    const heldBySkill = turn(oneHit, packFoe('guard'), 'skill');
    assert.equal(heldBySkill.kind, 'continue');
    assert.equal(heldBySkill.enemy.hp, 1);
    // 기록 줄이 말하는 남은 생명도 1이다(0이라고 쓰고 살아 있지 않다).
    for (const result of [held, heldBySkill]) assert.ok(texts(result).some((text) => /\b1\/1000/.test(text)), texts(result).join(' | '));
    // 연속 탐험의 "한 번에 이긴다" 판정도 같은 엔진이라 감싸기를 안다.
    assert.deepEqual([packFoe('guard'), sliceFoe('guard')].map((foe) => isOneShotWithMinimumAttack(makePower(5_000), foe)), [false, true]);
    // 보스가 부른 하수인은 감싸지 않는다(숲 조각 싸움이어도).
    const boss = sliceFoe('guard', { isBoss: true, summons: 2, mechanics: { summon: { name: '망자', count: 2, hitMult: 0.2 } } });
    assert.equal(turn(makePlayer({ atk: 5_000 }), boss, 'attack').kind, 'victory');
});

test('감싸기는 우두머리의 생명이 깎이는 곳마다 듣는다 — 같은 원인이 동료가 없으면 쓰러뜨린다', () => {
    const entropy = { ...relicOf('entropy_tick'), val: { damage: 0.9, interval: 1 } };
    const sources = {
        '지속 피해': { foe: { hp: 1, dots: ['poison', 'burn'] }, run: (p, f) => enemyAct(p, f) },
        '저주': { foe: { hp: 1, cursed: true, cursedTurns: 3 }, run: (p, f) => enemyAct(p, f) },
        '가시 갑옷 반사': { foe: { hp: 5 }, player: { def: 90, relics: [relicOf('reflect')] }, run: (p, f) => enemyAct(p, f) },
        '운명의 거울 반사': { foe: { hp: 5 }, player: { relics: [relicOf('reflect_crit')] }, run: (p, f) => enemyAct(p, f) },
        '반격 자세': { foe: { hp: 5 }, player: { tempBuff: { atk: 0, def: 0, turn: 3, name: '반격 자세', counterChance: 1 } }, run: (p, f) => enemyAct(p, f) },
        '돌려준 피해(축복)': { foe: { hp: 5 }, bless: ['riposte'], run: (p, f) => turn(p, f, 'guard') }, // 돌기둥의 몸은 막은 뒤 동료 하나도 쓰러뜨린다
        '엔트로피 유물': { foe: { hp: 300 }, player: { atk: 1, relics: [entropy] }, run: (p, f) => turn(p, f, 'attack') },
        '소모품 차례의 지속 피해': { foe: { hp: 1, dots: ['poison'] }, run: (p, f) => itemTurn(p, f) },
        '소모품 차례의 반사': { foe: { hp: 5 }, player: { def: 90, relics: [relicOf('reflect')] }, run: (p, f) => itemTurn(p, f) },
        '신성 피해': {
            foe: { hp: 5, name: '해골 병사', baseName: Object.keys(DB.MONSTERS).find((name) => DB.MONSTERS[name].family === 'undead') },
            player: { job: '성직자', mp: 100, skillLoadout: { selected: 5, cooldowns: {} } }, run: (p, f) => turn(p, f, 'skill'),
        },
    };
    for (const [label, { foe, player = {}, bless = [], run }] of Object.entries(sources)) {
        const hero = withBlessings(makePlayer(player), ...bless);
        const companions = ['신성 피해', '엔트로피 유물', '돌려준 피해(축복)'].includes(label) ? 2 : 1;
        const held = run(hero, packFoe('attack', { ...foe, summons: companions }));
        const after = held.updatedEnemy ?? held.enemy;
        assert.equal(after?.hp, 1, `${label}: 1에서 버틴다`);
        // 내 행동이 준 피해(엔트로피 유물의 공격 · 신성 피해)와 돌기둥의 몸만 동료를 하나 쓰러뜨린다. 지속 피해 · 반사는 아니다.
        assert.equal(getPackCompanions(after), 1, `${label}: 남은 동료`);
        assert.notEqual(held.kind, 'victory', label);
        assert.notEqual(held.isEnemyDead, true, label);
        const alone = run(hero, packFoe('attack', { ...foe, summons: 0 }));
        assert.ok(alone.isEnemyDead === true || alone.kind === 'victory', `${label}: 동료가 없으면 쓰러진다`);
    }
});

test('막힌 처치는 처치가 아니다 — 처치 수 · 보상이 없다(절멸자의 마무리만 감싸기를 뚫는다)', () => {
    const player = makePlayer({ atk: 10 });
    const stats = statsOf(player, { activeSynergies: [synergyOf('finisher')] });
    const finisherLine = MSG.BEHAVIOR_COMBO_FINISHER_KILL(synergyOf('finisher').label, '늑대');
    const held = CombatEngine.attack(player, packFoe('guard', { hp: 5 }), statsOf(player), counting());
    assert.deepEqual([held.isVictory, held.updatedEnemy.hp], [false, 1]);
    const finished = CombatEngine.attack(player, packFoe('guard', { hp: 300 }), stats, counting());
    assert.equal(finished.isVictory, true);
    assert.ok(texts(finished).includes(finisherLine));

    const state = { ...INITIAL_STATE, gameState: GS.COMBAT, combatTurn: 0, player: { ...INITIAL_STATE.player, ...makePlayer({ atk: 5_000 }) }, enemy: packFoe('guard') };
    const next = gameReducer(state, { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind: 'attack', expectedTurn: 0, seed: 5, now: NOW } });
    assert.equal(next.gameState, GS.COMBAT);
    assert.equal(next.enemy.hp, 1);
    assert.deepEqual([next.player.gold, next.player.stats.kills, next.player.exp], [state.player.gold, state.player.stats.kills, state.player.exp]);
    assert.equal(next.postCombatResult ?? null, null);
});

// ── 반격 자세(§11) — 때리면 되받고, 때리지 않으면 헛돈다 ────────────────────

test('반격 자세: 피해를 주면 일반 공격의 두 배로 되받고, 막기 · 소모품 · 보조 기술이면 헛돌아 받아냄이 된다', () => {
    const hero = makePlayer({ job: '전사' });
    const normal = turn(hero, sliceFoe('attack'), 'attack');
    const struck = turn(hero, sliceFoe('counter'), 'attack');
    const lost = (result) => hero.hp - result.player.hp;
    assert.equal(lost(struck), lost(normal) * RULES.COUNTER_MULT, '방어력 0이라 배율 그대로다');
    assert.deepEqual([struck.signals.slice.countered, struck.signals.slice.counterWhiffed, struck.signals.enemyHeavy], [true, false, true]);
    assert.ok(texts(struck).includes(MSG.SLICE_COUNTER_HIT('늑대', lost(struck))));
    assert.notEqual(struck.player.combatFlags.guardStagger, true);
    const support = { ...hero, skillLoadout: { selected: 1, cooldowns: {} } };
    for (const [label, result, before] of [
        ['막기', turn(hero, sliceFoe('counter'), 'guard'), hero.hp],
        ['보조 기술', turn(support, sliceFoe('counter'), 'skill'), hero.hp],
        ['소모품', itemTurn(hero, sliceFoe('counter')), hero.hp - 1],
    ]) {
        assert.ok(result.player.hp >= before, `${label}: 맞지 않는다`);
        assert.equal(result.player.combatFlags.guardStagger, true, `${label}: 다음 피해 행동이 세진다`);
        assert.ok(texts(result).includes(MSG.SLICE_COUNTER_WHIFFED('늑대', RULES.STAGGER_MULT)), label);
        assert.notEqual(result.enemy.slice.next, 'counter', `${label}: 이어서 서지 않는다`);
        assert.equal(result.enemy.slice.provoked, undefined);
    }
});

test('반격 자세: 쓰러뜨리거나 기절시키면 되받지 못하고, 동료는 그래도 친다', () => {
    assert.equal(turn(makePlayer({ atk: 5_000 }), sliceFoe('counter'), 'attack').kind, 'victory');
    const stunner = makePlayer({ job: '전사', atk: 10, mp: 60, skillLoadout: { selected: 6, cooldowns: {} } });
    const stunned = turn(stunner, sliceFoe('counter'), 'skill');
    assert.deepEqual([stunned.player.hp, stunned.signals.slice.countered, stunned.signals.slice.counterWhiffed], [1_000, false, false]);
    const waited = turn(makePlayer(), packFoe('counter'), 'guard');
    assert.equal(1_000 - waited.player.hp, Math.floor(2 * 25 * RULES.GUARD_MULT), '동료 둘의 몫만, 막은 만큼 줄어든다');
});

test('반격 자세: 예고의 숫자는 때릴 때 받는 피해이고 막기 미리보기는 0이다 — 가장 센 한 방에도 든다', () => {
    const hero = makePlayer();
    const intent = getEnemyIntent(hero, sliceFoe('counter'));
    assert.deepEqual([intent.kind, intent.status], ['counter', null]);
    assert.equal(intent.hit, 1_000 - turn(hero, sliceFoe('counter'), 'attack').player.hp);
    const view = getSliceIntentView(sliceFoe('counter'), intent);
    assert.deepEqual([view.kind, view.name, view.ifStruck, view.breakDamage], ['counter', MSG.SLICE_INTENT_NAME.counter, true, null]);
    assert.match(view.aria, /피해를 주면 받을 피해/);
    assert.equal(getSliceCombatView(hero, sliceFoe('counter')).guard.text, MSG.SLICE_GUARD_PREVIEW(intent.hit, 0));
    const pack = getSliceCombatView(hero, packFoe('counter')).guard.text;
    assert.equal(pack, MSG.SLICE_GUARD_PREVIEW(getEnemyIntent(hero, packFoe('counter')).hit, Math.floor(50 * RULES.GUARD_MULT)));
    assert.ok(estimateEnemyMaxHit(hero, sliceFoe('attack', {}, { counters: true })) > estimateEnemyMaxHit(hero, sliceFoe('attack')));
});

test('반격 자세는 표시(`counters`)가 있는 적만 예고하고 이어지지 않으며, 추첨 수를 늘리지 않는다', () => {
    const draw = (counters, roll, last) => planNextIntent({ ...makeFoe({ pattern: { guardChance: 0.1, heavyChance: 0.2 } }), slice: { sinceHeavy: 0, next: 'attack', last, ...(counters ? { counters: true } : {}) } }, roll);
    for (let roll = 0; roll < 1; roll += 0.01) {
        const [plain, mixed] = [draw(false, roll), draw(true, roll)];
        assert.equal(mixed, plain === 'attack' && roll >= 1 - RULES.COUNTER_CHANCE ? 'counter' : plain, roll.toFixed(2));
        assert.notEqual(draw(true, roll, 'counter'), 'counter');
    }
    const calls = [false, true].map((counters) => { const rng = counting(0.99); turn(makePlayer(), sliceFoe('attack', {}, counters ? { counters } : {}), 'attack', rng); return rng.calls; });
    assert.equal(calls[0], calls[1], '난수 소비가 같다');
});

test('먼저 베기로 적이 행동하지 않은 차례는 건드린 반격 자세를 기억하지 않는다', () => {
    const blessed = withBlessings(makePlayer({ job: '전사', atk: 10, mp: 100 }), 'first_move');
    const first = turn(blessed, sliceFoe('counter', { hp: 100_000, maxHp: 100_000 }), 'skill');
    assert.deepEqual([first.player.hp, first.enemy.slice.next, first.enemy.slice.provoked], [1_000, 'counter', undefined]);
    assert.equal(turn(first.player, first.enemy, 'guard').signals.slice.counterWhiffed, true);
});

// ── 7. 축복 여섯 — 있을 때와 없을 때 ────────────────────────────────────────

test('축복은 지금 걷는 지도의 것만 센다', () => {
    const player = withBlessings(makePlayer(), 'sweep', 'sweep', '모르는 축복', 'refill');
    assert.deepEqual(getClimbBlessings(player), ['sweep', 'refill']);
    assert.deepEqual(getClimbBlessings({ ...player, loc: '서쪽 평원' }), []);
    assert.deepEqual(getClimbBlessings(makePlayer()), []);
    assert.equal(hasClimbBlessing(player, sliceFoe('attack'), 'sweep'), true);
    assert.equal(hasClimbBlessing(player, makeFoe(), 'sweep'), false);
    // 처음부터 있는 여섯 — 계승이 여는 여덟은 `ascension-blessings-contract.test.js`가 본다.
    assert.equal(CLIMB_BLESSING_IDS.filter((id) => CLIMB_BLESSINGS[id].rank === 0).length, 6);
    // 문구가 말하는 "40%" · "2배" · "동료 셋" · "30%"는 이 값이다.
    assert.equal(RULES.RIPOSTE_RATIO, 1);
    assert.match(CLIMB_BLESSINGS.double_edge.desc, new RegExp(`생명이 ${Math.round(RULES.DOUBLE_EDGE_HP_RATIO * 100)}% 아래면`));
    assert.match(CLIMB_BLESSINGS.double_edge.desc, new RegExp(`받는 피해는 ${RULES.DOUBLE_EDGE_TAKEN_MULT}배다`));
    assert.ok(RULES.PACK_SIZE === 3 && CLIMB_BLESSINGS.double_edge.desc.startsWith('동료 셋에 둘러싸였거나'));
    assert.match(CLIMB_BLESSINGS.sweep.desc, new RegExp(`${Math.round((RULES.SWEEP_MULT - 1) * 100)}% 세지고`));
    assert.match(CLIMB_BLESSINGS.refill.desc, new RegExp(`기력의 ${RULES.REFILL_RATIO * 100}%`));
});

test('되받아 쓸기: 막은 바로 다음 피해 행동이 ×1.3이고 남은 동료를 모두 쓰러뜨린다', () => {
    const run = (base, between = (p) => p) => {
        const guarded = turn(base, packFoe('attack'), 'guard').player;
        return turn(between(guarded), packFoe('guard', { summons: 2 }), 'attack').signals.slice.felled;
    };
    const blessed = withBlessings(makePlayer(), 'sweep');
    assert.equal(run(blessed), 2);
    assert.equal(run(makePlayer()), 1);
    assert.equal(run(blessed, (p) => turn(p, packFoe('guard'), 'attack').player), 1, '바로 다음이 아니면 하나다');
    assert.equal(turn(blessed, packFoe('guard'), 'attack').signals.slice.felled, 1, '막지 않았으면 하나다');
    // 피해는 혼자인 적에게도 세진다 — 일반 공격 · 기술 모두, 막은 바로 다음 한 번이다.
    const dealt = (base, kind) => turn(turn(base, sliceFoe('attack'), 'guard').player, sliceFoe('guard'), kind).signals.slice.dealt;
    for (const kind of ['attack', 'skill']) {
        const plain = dealt(makePlayer(), kind);
        assert.ok(Math.abs(dealt(blessed, kind) - plain * RULES.SWEEP_MULT) <= 1, kind);
        assert.equal(turn(blessed, sliceFoe('guard'), kind).signals.slice.dealt, plain, `${kind}: 막지 않았으면 그대로다`);
    }
});

test('끊는 숨: 강타를 끊으면 최대 기력의 30%를 되찾는다(기술의 피해 · 기절), 다른 예고를 세게 쳐도 차지 않는다', () => {
    const hero = makePlayer({ atk: 400 });
    const blessed = withBlessings(hero, 'refill');
    const back = Math.floor(CombatEngine.getEffectiveMaxMp(hero, []) * RULES.REFILL_RATIO);
    const kept = turn(hero, sliceFoe('heavy'), 'skill').player.mp;
    const refilled = turn(blessed, sliceFoe('heavy'), 'skill');
    assert.equal(refilled.player.mp, kept + back);
    assert.ok(texts(refilled).includes(MSG.SLICE_BLESSING_REFILL(CLIMB_BLESSINGS.refill.name, back)));
    assert.equal(turn(blessed, sliceFoe('attack'), 'skill').player.mp, kept);
    assert.equal(turn(blessed, sliceFoe('heavy'), 'attack').player.mp, 50, '일반 공격은 끊지 못한다');
    // 실효 최대를 넘지 않는다.
    const full = CombatEngine.getEffectiveMaxMp(blessed, []);
    assert.equal(turn({ ...blessed, mp: full }, sliceFoe('heavy'), 'skill').player.mp, full);
    const stunner = withBlessings(makePlayer({ job: '전사', atk: 10, mp: 60, skillLoadout: { selected: 6, cooldowns: {} } }), 'refill');
    const spent = turn({ ...stunner, fieldMap: undefined }, sliceFoe('heavy'), 'skill').player.mp;
    assert.equal(turn(stunner, sliceFoe('heavy'), 'skill').player.mp, spent + Math.floor(CombatEngine.getEffectiveMaxMp(stunner, []) * RULES.REFILL_RATIO));
});

test('끊는 숨 · 돌기둥의 몸: 끊거나 막아 낸 기세로 동료 하나가 함께 쓰러진다', () => {
    const breaker = withBlessings(makePlayer({ atk: 400 }), 'refill');
    const broke = turn(breaker, packFoe('heavy', { summons: 3 }), 'skill');
    assert.deepEqual([broke.enemy.summons, broke.signals.slice.felled], [1, 2], '친 하나 + 끊은 기세 하나');
    assert.ok(texts(broke).includes(MSG.SLICE_BLESSING_FELLS(CLIMB_BLESSINGS.refill.name, MSG.SLICE_COMPANION_NAME('늑대'), 1)));
    assert.equal(turn(breaker, packFoe('attack', { summons: 3 }), 'skill').enemy.summons, 2, '끊지 않았으면 친 하나뿐이다');
    const wall = withBlessings(makePlayer(), 'riposte');
    const first = turn(wall, packFoe('attack', { summons: 3 }), 'guard');
    assert.equal(first.enemy.summons, 2);
    assert.equal(turn(first.player, first.enemy, 'guard').enemy.summons, 2, '이어서 막으면 쓰러지지 않는다');
    assert.equal(turn(makePlayer(), packFoe('attack', { summons: 3 }), 'guard').enemy.summons, 3);
    // 반격 자세를 헛돌린 막기도 막기다 — 동료의 몫만 줄여도 하나가 쓰러진다.
    assert.equal(turn(wall, packFoe('counter', { summons: 3 }), 'guard').enemy.summons, 2);
});

test('벼랑 끝: 동료 셋에 둘러싸여도 한 번 더 치고, 그 바로 뒤 적 차례에만 받는 피해가 2배다', () => {
    const blessed = withBlessings(makePlayer(), 'double_edge');
    const surrounded = packFoe('attack', { summons: 3 });
    const [plain, twice] = [turn(makePlayer(), surrounded, 'skill'), turn(blessed, surrounded, 'skill')];
    assert.deepEqual([plain.signals.slice.felled, twice.signals.slice.felled], [1, 2]);
    // 남은 동료 수가 다르므로 같은 적에게 같은 차례를 견준다 — 표시가 있을 때와 없을 때.
    const strike = (slice) => enemyAct(blessed, packFoe('attack', { summons: 1 }, slice)).damage;
    assert.equal(strike({ exposed: true }), strike({}) * RULES.DOUBLE_EDGE_TAKEN_MULT);
    assert.equal(twice.enemy.slice.exposed, undefined, '그 차례 한 번이다');
    assert.equal(turn(blessed, packFoe('attack', { summons: 2 }), 'skill').signals.slice.felled, 1, '둘이면 아니다');
    assert.equal(turn(blessed, surrounded, 'attack').signals.slice.felled, 1, '일반 공격은 그대로다');
});

test('벼랑 끝: 생명이 40% 아래면 피해 기술이 한 번 더 치고 기력은 한 번만 쓴다', () => {
    const cast = (player, foe = packFoe('guard')) => turn(player, foe, 'skill');
    const edge = statsOf(makePlayer()).maxHp * RULES.DOUBLE_EDGE_HP_RATIO;
    const low = makePlayer({ hp: Math.ceil(edge) - 1 });
    const blessed = withBlessings(low, 'double_edge');
    const [plain, twice] = [cast(low), cast(blessed)];
    assert.equal(twice.signals.slice.dealt, plain.signals.slice.dealt * 2);
    assert.equal(twice.signals.slice.felled, 2, '한 번 더 친 만큼 동료도 쓰러진다');
    assert.equal(plain.signals.slice.felled, 1);
    assert.equal(twice.player.mp, plain.player.mp);
    assert.equal(cast(withBlessings(makePlayer({ hp: Math.ceil(edge) }), 'double_edge')).signals.slice.felled, 1, '40%면 아직 아니다');
    assert.equal(turn(blessed, packFoe('guard'), 'attack').signals.slice.felled, 1, '일반 공격은 그대로다');
    const support = turn({ ...blessed, skillLoadout: { selected: 1, cooldowns: {} } }, packFoe('guard'), 'skill');
    assert.equal(support.signals.slice.dealt, 0);
});

test('돌기둥의 몸: 막아서 줄인 피해(동료 몫 포함)를 그대로 돌려준다', () => {
    const prevented = (100 - 30) + (50 - 15);
    const blessed = withBlessings(makePlayer(), 'riposte');
    assert.equal(turn(blessed, packFoe('attack'), 'guard').enemy.hp, 1_000 - prevented);
    assert.equal(turn(makePlayer(), packFoe('attack'), 'guard').enemy.hp, 1_000);
    assert.equal(enemyAct(blessed, packFoe('attack')).updatedEnemy.hp, 1_000, '막지 않으면 돌려줄 것이 없다');
    const kill = turn(blessed, sliceFoe('attack', { hp: 30 }), 'guard');
    assert.equal(kill.kind, 'victory');
});

test('먼저 베기: 싸움의 첫 행동이 피해 기술일 때만 적이 행동하지 않고 예고는 그대로 남는다', () => {
    const big = { hp: 100_000, maxHp: 100_000 };
    const blessed = withBlessings(makePlayer({ job: '전사', atk: 10, mp: 100 }), 'first_move');
    const support = { ...blessed, skillLoadout: { selected: 1, cooldowns: {} } };
    const first = turn(blessed, sliceFoe('heavy', big), 'skill');
    assert.equal(first.player.hp, 1_000, '피해 없음');
    assert.equal(first.enemy.slice.next, 'heavy');
    assert.equal(first.enemy.slice.opened, true);
    assert.equal(first.enemy.actionCount, undefined);
    assert.ok(turn(first.player, first.enemy, 'skill').player.hp < 1_000, '두 번째 기술 뒤에는 적이 행동한다');
    assert.ok(turn({ ...blessed, fieldMap: undefined }, sliceFoe('heavy', big), 'skill').player.hp < 1_000, '축복이 없으면 바로 맞는다');

    const others = {
        '일반 공격': (p, f) => turn(p, f, 'attack'), 막기: (p, f) => turn(p, f, 'guard'), 소모품: (p, f) => itemTurn(p, f),
        '실패한 도주': (p, f) => turn(p, f, 'escape', counting(0)), '위력 없는 기술': (_p, f) => turn(support, f, 'skill'),
    };
    for (const [label, act] of Object.entries(others)) {
        const result = act(blessed, sliceFoe('heavy', big));
        assert.ok(result.player.hp < 999, `${label}: 적이 행동한다`);
        // 실패한 도주는 예고를 쓰지 않아 싸움의 첫 행동으로도 세지 않는다(§3).
        assert.equal(result.enemy.slice.opened, label === '실패한 도주' ? undefined : true, label);
    }
    const broken = turn({ ...blessed, atk: 400 }, sliceFoe('heavy', { hp: 1_500, maxHp: 1_500 }), 'skill');
    assert.equal(broken.enemy.slice.broken, true);
    assert.equal(getEnemyIntent(broken.player, broken.enemy).kind, 'broken');
    assert.equal(getEnemyIntent(broken.player, broken.enemy).hit, null);
});

test('자세 무너뜨리기: 방어 자세인 적에게 피해를 주면 다음 행동을 잃고, 다음 피해 행동이 받아냄처럼 세진다', () => {
    const guarding = (next) => sliceFoe(next, { guarding: true }, { last: 'guard', sinceHeavy: 1 });
    const blessed = withBlessings(makePlayer(), 'topple');
    const toppled = turn(blessed, guarding('attack'), 'attack');
    assert.equal(toppled.player.hp, 1_000);
    assert.equal(toppled.enemy.guarding, false);
    assert.equal(toppled.player.combatFlags.guardStagger, true);
    const plain = turn(makePlayer(), guarding('attack'), 'attack');
    assert.equal(plain.player.hp, 900);
    assert.equal(plain.player.combatFlags.guardStagger, undefined);
    const untouched = turn(blessed, sliceFoe('attack'), 'attack');
    assert.equal(untouched.player.hp, 900, '방어 자세가 아니면 그대로다');
    assert.equal(untouched.player.combatFlags.guardStagger, undefined);
    const next = turn(toppled.player, sliceFoe('attack'), 'attack');
    assert.equal(next.signals.slice.dealt, Math.floor(untouched.signals.slice.dealt * RULES.STAGGER_MULT));
    assert.equal(turn(next.player, sliceFoe('attack'), 'attack').signals.slice.dealt, untouched.signals.slice.dealt, '한 번뿐이다');
    const heavy = turn(withBlessings(makePlayer(), 'topple', 'refill'), guarding('heavy'), 'attack');
    assert.equal(heavy.signals.slice.heavyBroken, true, '예고된 강타를 기절로 끊은 것이다(일반 공격이어도)');
    assert.equal(heavy.player.mp, 50 + Math.floor(CombatEngine.getEffectiveMaxMp(makePlayer(), []) * RULES.REFILL_RATIO));
    assert.equal(heavy.player.combatFlags.guardStagger, true);
});

test('싸움의 상태는 세이브를 지난다 — 예고 · 동료 · 축복이 JSON 왕복 뒤 같다', () => {
    const player = withBlessings({ ...structuredClone(INITIAL_STATE.player), ...makePlayer() }, 'sweep');
    const enemy = packFoe('heavy', {}, { last: 'attack', sinceHeavy: 1, opened: true });
    const loaded = gameReducer(INITIAL_STATE, { type: AT.LOAD_DATA, payload: JSON.parse(JSON.stringify({ player, enemy, gameState: GS.COMBAT })) });
    assert.equal(loaded.gameState, GS.COMBAT);
    assert.deepEqual(loaded.enemy.slice, enemy.slice);
    assert.equal(getPackCompanions(loaded.enemy), 2);
    assert.deepEqual(getClimbBlessings(loaded.player), ['sweep']);
});
