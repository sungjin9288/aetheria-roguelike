/**
 * 비무의 대결 측정(docs/design/overhaul-2026-12/DUEL_SPEC.md §6) — 실제 리듀서로 직업 × 레벨 × 상대 직업을 겨룬다.
 * 실행: node --import tsx scripts/naturalPlay/duels.mjs [판 수=3] [레벨,레벨]
 */
import { AT } from '../../src/reducers/actionTypes.ts';
import { gameReducer, INITIAL_STATE } from '../../src/reducers/gameReducer.ts';
import { GS } from '../../src/reducers/gameStates.ts';
import { CLASSES } from '../../src/data/classes.ts';
import { getJobSkills } from '../../src/utils/gameUtils.ts';
import { getUsableGearTier } from '../../src/utils/wanderingMerchant.ts';
import { isDamagingSkill } from '../../src/systems/skillPower.ts';
import { pickGear } from '../../src/systems/syntheticPlayer.ts';
import { isShield, isTwoHandWeapon, isWeapon } from '../../src/utils/equipmentUtils.ts';
import { createDomainRandom, deriveSeed } from '../../src/utils/seededRandom.ts';

const ROUNDS = Number(process.argv[2] ?? 3);
const LEVELS = process.argv[3] ? process.argv[3].split(',').map(Number) : [5, 15, 30, 48];
const JOBS = Object.keys(CLASSES).filter((job) => job !== '모험가');
const NOW = Date.parse('2026-12-31T12:00:00+09:00');

const gear = (job, level, seed) => {
    const rng = createDomainRandom(seed, 'mine', job);
    const tier = getUsableGearTier(level);
    const weapon = pickGear(job, tier, isWeapon, rng);
    return { weapon, armor: pickGear(job, tier, (item) => item.type === 'armor', rng), offhand: weapon && isTwoHandWeapon(weapon) ? null : pickGear(job, tier, isShield, rng) };
};
/** 세게만: 가장 센 기술을 쓸 수 있으면 쓰고 아니면 공격. 읽기: 큰 한 방이 오면 막고, 반격 자세면 막는다 */
const choose = (state, policy) => {
    const { player, enemy } = state;
    const next = enemy.slice?.next;
    if (policy === 'read' && (enemy.chargeArmed || next === 'heavy' || next === 'counter')) return 'guard';
    const skill = getJobSkills(player)[player.skillLoadout.selected];
    const ready = skill && isDamagingSkill(skill) && player.mp >= (skill.mp ?? 0) && !(player.skillLoadout.cooldowns?.[skill.name] > 0);
    return ready ? 'skill' : 'attack';
};
const play = (job, foeJob, level, seed, policy) => {
    const player = { ...INITIAL_STATE.player, name: '나', job, level, loc: '시작의 마을', equip: gear(job, level, seed) };
    const skills = getJobSkills(player);
    const best = skills.reduce((at, s, i) => ((s.mult ?? 0) > (skills[at]?.mult ?? 0) ? i : at), 0);
    let state = { ...INITIAL_STATE, gameState: GS.IDLE, player: { ...player, skillLoadout: { selected: best, cooldowns: {} } } };
    state = gameReducer(state, { type: AT.BEGIN_DUEL, payload: { foe: { uid: `f${seed}`, name: '상대', job: foeJob }, now: NOW } });
    if (!state.duel) throw new Error(`시작하지 못함: ${job} ${level}`);
    for (let i = 0; i < 80 && !state.duel.result; i += 1) {
        const before = state;
        const act = (kind) => gameReducer(state, { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind, expectedTurn: state.combatTurn, seed: deriveSeed(seed, 'turn', i, job, foeJob, level), now: NOW } });
        state = act(choose(state, policy));
        if (state === before || state.combatReceipt?.kind === 'rejected') state = act('attack');
    }
    return { won: state.duel.result?.outcome === 'won', turns: state.duel.turns, done: Boolean(state.duel.result) };
};
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const pct = (xs, q) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * q)];
for (const level of LEVELS) {
    for (const policy of ['strong', 'read']) {
        const byJob = JOBS.filter((job) => (CLASSES[job].reqLv ?? 1) <= level).map((job) => {
            const runs = JOBS.filter((other) => (CLASSES[other].reqLv ?? 1) <= level)
                .flatMap((other) => Array.from({ length: ROUNDS }, (_, seed) => play(job, other, level, seed + 1, policy)));
            return { job, runs };
        });
        const all = byJob.flatMap(({ runs }) => runs);
        const rate = (runs) => Math.round(100 * runs.filter((r) => r.won).length / runs.length);
        const turns = all.map((r) => r.turns);
        console.log(`Lv${level} ${policy.padEnd(6)} 승률 ${rate(all)}% · 차례 중앙 ${median(turns)} (10% ${pct(turns, 0.1)} ~ 90% ${pct(turns, 0.9)}) · 2차례 이하 ${all.filter((r) => r.turns <= 2).length}/${all.length} · 미결 ${all.filter((r) => !r.done).length}`);
        console.log(`   ${byJob.map(({ job, runs }) => `${job} ${rate(runs)}/${median(runs.map((r) => r.turns))}`).join(' · ')}`);
    }
}
