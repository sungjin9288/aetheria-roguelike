import test from 'node:test';
import assert from 'node:assert/strict';

import {
    SLICE_POLICIES, comparePaired, decideTurn, dominates, median, readScreen, runSlice, summarizeRuns,
} from '../scripts/naturalPlay/slice.mjs';
import { collectSnapshots } from '../scripts/naturalPlay/snapshots.mjs';
import { MSG } from '../src/data/messages.js';
import { BALANCE } from '../src/data/constants.js';
import { INITIAL_STATE } from '../src/reducers/gameReducer.js';

/**
 * 숲 조각 C단계 — 측정 도구(2026-12-28, FOREST_SLICE_SPEC §8 · §10).
 *
 * 통과 · 탈락을 가르는 수치가 모두 `scripts/naturalPlay/slice.mjs`에서 나온다. 여기서는 짧은 판만 돌려 세 가지를 지킨다: 같은 씨앗이면 같은
 * 결과다 · 정책은 화면이 보이는 것만으로 고른다(씨앗 · 확률표 · 예고의 앞뒤를 보지 않는다) · 전역을 되돌린다.
 */

const RULES = BALANCE.FOREST_SLICE;
const SHORT = { seed: 7, climbs: 2 };

const forbidRandom = (run) => {
    const real = Math.random;
    Math.random = () => { throw new Error('난수를 썼다'); };
    try {
        return run();
    } finally {
        Math.random = real;
    }
};

/** Lv1 모험가와 숲의 적 하나 — `slice`에 예고를 적는다. */
const screenState = ({ player = {}, enemy = {}, slice = {} } = {}) => ({
    player: { ...structuredClone(INITIAL_STATE.player), name: '화면', loc: RULES.REGIONS[0], hp: 150, maxHp: 150, mp: 50, maxMp: 50, atk: 14, inv: [], ...player },
    enemy: {
        name: '늑대', baseName: '늑대', level: 1, hp: 100, maxHp: 100, atk: 20, def: 0, exp: 5, gold: 5, pattern: { guardChance: 0.1, heavyChance: 0.3 },
        ...enemy, slice: { sinceHeavy: 0, next: 'attack', ...slice },
    },
});
const pack = (summons) => ({ summons, mechanics: { summon: { name: MSG.SLICE_COMPANION_NAME('늑대'), count: RULES.PACK_SIZE, hitMult: RULES.PACK_HIT_MULT } } });
const decide = (policy, input) => decideTurn(policy, readScreen(screenState(input)));

test('같은 씨앗 · 같은 정책은 같은 결과다', async () => {
    for (const policy of SLICE_POLICIES) {
        const first = await runSlice({ ...SHORT, policy });
        assert.deepEqual(await runSlice({ ...SHORT, policy }), first, policy);
        assert.equal(first.climbs, SHORT.climbs);
        assert.equal(first.completed + first.deaths, SHORT.climbs);
        assert.equal(first.fightTurns.length, first.fights);
        assert.ok(first.fights > 0 && first.stuck === 0, policy);
    }
    assert.notDeepEqual((await runSlice({ ...SHORT, seed: 8 })).fightTurns, (await runSlice(SHORT)).fightTurns);
});

test('짝 비교의 전제 — 걷는 길 · 만나는 무리 · 제단은 전투 정책과 무관하다', async () => {
    const runs = [];
    for (const policy of SLICE_POLICIES) runs.push(await runSlice({ seed: 11, climbs: 3, policy, level: 10, job: '전사' }));
    for (const run of runs) {
        assert.equal(run.deaths, 0, `${run.policy}: 모두 끝까지 오른다`);
        assert.deepEqual([run.steps, run.altars, run.blessings, run.packs, run.fights], [runs[0].steps, runs[0].altars, runs[0].blessings, runs[0].packs, runs[0].fights], run.policy);
    }
});

test('시작 자리 — 레벨 · 직업 · 축복 고정이 실제로 적용되고 모르는 값은 던진다', async () => {
    for (const [level, job] of [[1, '모험가'], [5, '전사'], [10, '전사']]) {
        const run = await runSlice({ seed: 3, climbs: 1, level, job });
        assert.ok(run.endLevel >= level && run.job === job, `Lv${level} ${job}`);
    }
    const [none, forced] = [await runSlice({ ...SHORT, blessing: 'none' }), await runSlice({ ...SHORT, blessing: 'refill' })];
    assert.equal(none.blessings, 0);
    assert.equal(forced.blessings, SHORT.climbs, '등반마다 그 축복 하나다');
    for (const bad of [{ policy: '모름' }, { blessing: '모름' }, { job: '모름' }]) await assert.rejects(runSlice({ ...SHORT, ...bad }), /unknown/);
});

test('지역 측정 — 실제 캐릭터를 그 지역에 세우고, 같은 입력이면 같은 결과이며 받은 캐릭터를 바꾸지 않는다', async () => {
    const [snapshot] = await collectSnapshots({ seed: 2, path: 'knight', levels: [10] });
    assert.deepEqual([snapshot.level, snapshot.path, snapshot.player.level >= 10], [10, 'knight', true]);
    const before = structuredClone(snapshot.player);
    const input = { seed: 5, climbs: 1, region: '고대 하수도', player: snapshot.player, level: snapshot.level };
    const run = await runSlice(input);
    assert.deepEqual(await runSlice(input), run);
    assert.deepEqual(snapshot.player, before);
    assert.equal('player' in run, false, '결과에 캐릭터를 싣지 않는다');
    assert.ok(run.fights > 0 && run.endLevel >= 10 && run.region === '고대 하수도');
    await assert.rejects(runSlice({ ...input, region: '혼돈의 심연' }), /unknown region/);
    await assert.rejects(runSlice({ ...input, growth: true }), /unknown growth/);
});

test('반격 자세 — read는 끝낼 수 없으면 때리지 않고, strongest는 그대로 친다', () => {
    const input = { slice: { next: 'counter' }, enemy: { hp: 400, maxHp: 400 } };
    assert.deepEqual(decide('read', input), { kind: 'guard' });
    assert.deepEqual(decide('guard_always_on_heavy', input), { kind: 'guard' });
    assert.notEqual(decide('strongest', input).kind, 'guard');
    assert.notEqual(decide('read', { ...input, enemy: { hp: 1, maxHp: 400 } }).kind, 'guard', '쓰러뜨리면 되받지 못한다');
});

test('돌린 뒤 전역 Math.random · Date를 되돌린다 — 던졌을 때도', async () => {
    const realRandom = Math.random;
    const RealDate = Date;
    await runSlice({ seed: 3, climbs: 1 });
    // 모험가에서 곧바로 될 수 없는 직업은 전역을 바꾼 뒤에 던진다.
    await assert.rejects(runSlice({ seed: 3, climbs: 1, job: '팔라딘' }), /전직하지 못했다/);
    assert.equal(Math.random, realRandom);
    assert.equal(Date, RealDate);
});

test('정책은 화면만 본다 — 난수를 쓰지 않고, 화면이 말하지 않는 값이 바뀌어도 같은 화면 · 같은 결정이다', () => {
    const shown = [
        { slice: { next: 'attack' } }, { slice: { next: 'heavy' } }, { slice: { next: 'guard' } },
        { slice: { next: 'heavy', pack: true }, enemy: pack(2) }, { slice: { next: 'attack', pack: true }, enemy: pack(3), player: { hp: 20 } },
    ];
    for (const input of shown) {
        const screen = forbidRandom(() => readScreen(screenState(input)));
        const hidden = readScreen(screenState({
            ...input, enemy: { ...input.enemy, pattern: { guardChance: 0.9, heavyChance: 0.05 } }, slice: { ...input.slice, sinceHeavy: 2, last: 'guard' },
        }));
        assert.deepEqual(hidden, screen, '확률표 · 예고의 앞뒤는 화면에 없다');
        for (const policy of SLICE_POLICIES) {
            // 화면 값을 JSON으로 옮긴 것만으로 같은 결정이 나온다 — 상태 · 엔진을 다시 읽지 않는다.
            const decided = forbidRandom(() => decideTurn(policy, JSON.parse(JSON.stringify(screen))));
            assert.deepEqual(decided, decideTurn(policy, screen), policy);
        }
    }
    const keys = Object.keys(readScreen(screenState())).sort();
    assert.deepEqual(keys, [
        'actions', 'blessed', 'companions', 'foeHp', 'foeMaxHp', 'freePotion', 'freeTurn', 'guardReady', 'guardedLast', 'guardian', 'guarding', 'hp', 'intent', 'maxHp', 'maxMp', 'mp', 'potions', 'staggerReady',
    ], '화면에 새 값을 실으면 플레이어에게 보이는 값인지 먼저 확인할 것');
});

test('강타 앞의 네 정책 — read는 끝내기 → 끊기 → 막기, guard_always는 끊지 않고, strongest는 막지 않는다', () => {
    const heavy = { slice: { next: 'heavy' } };
    const screen = readScreen(screenState(heavy));
    const [attack, skill] = screen.actions;
    assert.equal(attack.breakPower, 0, '일반 공격은 끊지 못한다');
    assert.ok(skill.min >= screen.intent.breakDamage, `기술 ${skill.min} · 끊기 ${screen.intent.breakDamage}`);
    assert.equal(decide('read', heavy).kind, 'skill');
    assert.equal(decide('guard_always_on_heavy', heavy).kind, 'guard');
    assert.equal(decide('strongest', heavy).kind, 'skill');

    // 최소 피해가 모자라면(기대 피해는 닿아도) 끊기에 걸지 않고 막는다.
    const edge = { ...screen, intent: { ...screen.intent, breakDamage: skill.min + 1 } };
    assert.ok(skill.expected > skill.min);
    assert.equal(decideTurn('read', edge).kind, 'guard');
    // 기력이 없으면 막는다.
    assert.equal(decide('read', { ...heavy, player: { mp: 0 } }).kind, 'guard');
    assert.equal(decide('strongest', { ...heavy, player: { mp: 0 } }).kind, 'attack');
    // 한 번에 끝낼 수 있으면 끝낸다 — 동료가 감싸면 끝낼 수 없다.
    for (const policy of ['read', 'guard_always_on_heavy']) assert.equal(decide(policy, { ...heavy, enemy: { hp: 3 } }).kind, 'attack', policy);
    assert.equal(decide('guard_always_on_heavy', { slice: { next: 'heavy', pack: true }, enemy: { hp: 3, ...pack(2) } }).kind, 'guard');
});

test('turtle은 막기와 공격을 번갈아 하고, 생존 규칙(물약 · 물러나기)은 네 정책이 같다', () => {
    assert.equal(decide('turtle', {}).kind, 'guard');
    assert.notEqual(decide('turtle', { player: { combatFlags: { guardStreak: 1 } } }).kind, 'guard');
    const potion = { id: 'p', name: '하급 체력 물약', type: 'hp', val: 50 };
    for (const policy of SLICE_POLICIES) {
        assert.deepEqual(decide(policy, { player: { hp: 30, inv: [potion] } }), { kind: 'item', id: potion.name }, policy);
        assert.equal(decide(policy, { player: { hp: 20 }, enemy: { climbGuardian: true } }).kind, 'escape', policy);
    }
});

test('요약 — 짝 차이 · z · 중앙값 · 지배 판정', () => {
    const run = (seed, lossPct, turns, completed) => ({
        seed, lossPct, turns, completed, fights: 1, climbs: 1, deaths: 1 - completed, endLevel: 1, fightTurns: [turns], fightLoss: [lossPct],
        guardian: { won: 0, fled: 0, lost: 0, skipped: 0 }, packs: 0, elites: 0, slashes: 0, altars: 0, blessings: 0, steps: 0,
        heavies: 0, heavyHits: 0, breaks: 0, guards: 0, heavyGuards: 0, wastedGuards: 0, items: 0,
        kinds: {
            pack: { fights: 1, lossPct, companionPct: lossPct / 4, turns }, single: { fights: 0, lossPct: 0, companionPct: 0, turns: 0 },
            guardian: { fights: 0, lossPct: 0, companionPct: 0, turns: 0 },
        },
    });
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const base = seeds.map((seed) => run(seed, 20 + seed, 5, 1));
    const better = seeds.map((seed) => run(seed, 10 + seed + (seed % 2), 5, 1));
    const slower = seeds.map((seed) => run(seed, 10 + seed + (seed % 2), 6 + (seed % 2), 1));
    assert.deepEqual([median([3, 1, 2]), median([4, 1, 2, 3]), median([])], [2, 2.5, null]);
    const paired = comparePaired(better, base, 'lossPerFight');
    assert.deepEqual([paired.n, paired.diff], [8, -9.5]);
    assert.ok(paired.z < -2);
    assert.equal(dominates(better, base), true);
    assert.equal(dominates(base, better), false);
    assert.equal(dominates(slower, base), false, '한 값이라도 유의하게 나쁘면 지배가 아니다');
    assert.equal(dominates(base, base), false, '같으면 지배가 아니다');
    assert.deepEqual(summarizeRuns(base).kinds.pack, { fights: 8, lossPerFight: 24.5, turnsMean: 5, companionShare: 0.25 });
    assert.deepEqual([summarizeRuns(base).lossPerFight, summarizeRuns(base).turnsMedian, summarizeRuns(base).completed], [24.5, 5, 1]);
});
