import assert from 'node:assert/strict';
import test from 'node:test';

import { BALANCE } from '../src/data/constants.js';
import { DB } from '../src/data/db.js';
import { INITIAL_STATE } from '../src/reducers/gameReducer.js';
import { resolveCombatActionTurn } from '../src/systems/combatActionTurn.js';
import { stampSliceEnemy } from '../src/systems/fieldClimb.js';
import { prepareSliceEnemy } from '../src/systems/forestSlice.js';
import { getTimedGuardLead, judgeGuardTiming } from '../src/systems/timedGuard.js';
import { createSeededRandom } from '../src/utils/seededRandom.js';

/** 맞춰 막기의 계약(docs/design/overhaul-2026-12/TIMED_GUARD_SPEC.md) — 맞춘 손만 이득이고, 맞추지 않은 게임은 그대로다. */

const RULES = BALANCE.TIMED_GUARD;
const NOW = Date.parse('2026-12-31T12:00:00+09:00');
const makePlayer = (patch = {}) => ({
    ...INITIAL_STATE.player, name: '나', job: '모험가', level: 5, hp: 300, maxHp: 300, mp: 10, maxMp: 60, loc: '고요한 숲', status: [], ...patch,
});
const makeEnemy = (next = 'heavy', { timed = true, ...patch } = {}) => {
    const enemy = prepareSliceEnemy({
        name: '숲의 늑대', baseName: '숲의 늑대', level: 3, hp: 900, maxHp: 900, atk: 90, def: 2, exp: 1, gold: 1, pattern: { guardChance: 0.2, heavyChance: 0.2 }, ...patch,
    }, { seed: 7, pack: true });
    return { ...enemy, slice: { ...enemy.slice, next, ...(timed ? { timed: true } : {}) } };
};
/** 막기 한 번 — 쓴 난수의 수를 함께 센다 */
const guard = (player, enemy, timing) => {
    const random = createSeededRandom(11);
    let draws = 0;
    const result = resolveCombatActionTurn({
        player, enemy, kind: 'guard', initialPlayer: INITIAL_STATE.player, seed: 11, now: NOW, rng: () => { draws += 1; return random(); }, ...(timing === undefined ? {} : { timing }),
    });
    return { ...result, draws, lost: player.hp - result.player.hp };
};

test('판정의 경계 — 쳐 냄 · 비껴 냄 · 보통 막기, 일찍과 늦게가 같다', () => {
    for (const sign of [-1, 1]) {
        assert.equal(judgeGuardTiming(sign * RULES.CLEAN_MS), 'clean');
        assert.equal(judgeGuardTiming(sign * (RULES.CLEAN_MS + 1)), 'slip');
        assert.equal(judgeGuardTiming(sign * RULES.SLIP_MS), 'slip');
        assert.equal(judgeGuardTiming(sign * (RULES.SLIP_MS + 1)), null);
    }
    assert.ok(RULES.LEAD_MS.attack - RULES.SLIP_MS > 300, '막기를 두 번 이어 누른 손가락이 저절로 맞지 않는다');
});

for (const next of ['attack', 'heavy']) {
    test(`${next}: 쳐 내면 동료의 몫까지 0이고, 비껴 내면 보통 막기의 절반이다`, () => {
        const plain = guard(makePlayer(), makeEnemy(next));
        const slip = guard(makePlayer(), makeEnemy(next), 'slip');
        const clean = guard(makePlayer(), makeEnemy(next), 'clean');
        assert.ok(plain.lost > 4);
        assert.ok(Math.abs(slip.lost - plain.lost * RULES.SLIP_RATIO) <= 2, `${slip.lost} / ${plain.lost}`);
        assert.equal(clean.lost, 0);
        for (const timed of [slip, clean]) {
            assert.equal(timed.player.mp, plain.player.mp, '되찾는 기력은 같다');
            assert.equal(Boolean(timed.player.combatFlags.guardStagger), next === 'heavy', '받아냄은 강타를 막았을 때만이다');
        }
        assert.deepEqual([slip.signals.slice.timing, clean.signals.slice.timing, 'timing' in plain.signals.slice], ['slip', 'clean', false]);
    });
}

test('이어서 막으면 한 단계 약하다 — 끝없이 쳐 낼 수 없다', () => {
    const player = makePlayer({ combatFlags: { guardStreak: 1 } });
    const [plain, slip, clean] = [undefined, 'slip', 'clean'].map((timing) => guard(player, makeEnemy('heavy'), timing).lost);
    assert.ok(clean > 0 && clean < slip && slip < plain, `${clean} < ${slip} < ${plain}`);
});

test('고리가 뜨지 않는 차례의 값은 버린다 — 결과와 쓴 난수가 보통 막기와 같다', () => {
    const cases = [
        [makePlayer(), makeEnemy('heavy', { timed: false })],
        [makePlayer(), makeEnemy('guard')],
        [makePlayer(), makeEnemy('counter')],
        [makePlayer(), { ...makeEnemy('heavy'), stunnedTurns: 1 }],
        [makePlayer({ status: ['freeze'] }), makeEnemy('heavy')],
    ];
    for (const [player, enemy] of cases) {
        assert.equal(getTimedGuardLead(player, enemy), null);
        assert.deepEqual(guard(player, enemy, 'clean'), guard(player, enemy));
    }
    assert.deepEqual(guard(makePlayer(), makeEnemy('heavy'), '아무 값'), guard(makePlayer(), makeEnemy('heavy')));
    assert.ok(getTimedGuardLead(makePlayer(), makeEnemy('heavy')) > getTimedGuardLead(makePlayer(), makeEnemy('attack')));
});

test('쳐 낸 강타는 상태이상을 걸지 못한다', () => {
    const enemy = makeEnemy('heavy', { statusOnHit: 'poison' });
    for (let seed = 1; seed <= 40; seed += 1) {
        const run = (timing) => resolveCombatActionTurn({ player: makePlayer(), enemy, kind: 'guard', initialPlayer: INITIAL_STATE.player, seed, now: NOW, ...(timing ? { timing } : {}) });
        assert.deepEqual(run('clean').player.status, []);
        if (run().player.status.includes('poison')) return;
    }
    assert.fail('보통 막기에서 상태이상이 걸리는 씨앗이 없다 — 시험이 공허하다');
});

test('표시는 고요한 숲의 새 전투에만 찍는다 — 설정을 끄면 없다', () => {
    const spawn = (loc, settings) => stampSliceEnemy(makePlayer({ loc, settings }), { name: '늑대', baseName: '늑대', hp: 10, maxHp: 10, atk: 5, def: 1 });
    assert.equal(spawn('고요한 숲').slice.timed, true);
    assert.equal('timed' in spawn('고요한 숲', { timedGuard: false }).slice, false);
    assert.equal(spawn('고요한 숲', { forestSlice: false }).slice, undefined);
    for (const loc of BALANCE.FOREST_SLICE.REGIONS.filter((name) => name !== '고요한 숲')) assert.equal('timed' in spawn(loc).slice, false, loc);
    for (const loc of RULES.REGIONS) assert.ok(DB.MAPS[loc] && BALANCE.FOREST_SLICE.REGIONS.includes(loc));
});
