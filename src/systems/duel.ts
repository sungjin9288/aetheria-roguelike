import { BALANCE, CONSTANTS } from '../data/constants.js';
import { DB } from '../data/db.js';
import { DUEL_SPECIES } from '../data/duelText.js';
import { buildClassVitals } from '../hooks/gameActions/_shared.js';
import type { DuelFigure, DuelFoe, DuelLedger, DuelResult } from '../types/duel.js';
import type { ClassSkill, ElementKey, EquipSlots, Item, Monster, Player } from '../types/index.js';
import { getEnemyAttackElement } from '../utils/equipmentPassives.js';
import { canEquip } from '../utils/equipmentValidation.js';
import { isShield, isTwoHandWeapon, isWeapon } from '../utils/equipmentUtils.js';
import { findItemByName, getJobSkills, makeItem } from '../utils/gameUtils.js';
import { createDomainRandom, deriveSeed, type RandomSource } from '../utils/seededRandom.js';
import { calculateFullStats } from '../utils/statsCalculator.js';
import { getUsableGearTier } from '../utils/wanderingMerchant.js';
import { resolveCombatActionTurn } from './combatActionTurn.js';
import { prepareSliceEnemy } from './forestSlice.js';
import { getSkillElement, isDamagingSkill } from './skillPower.js';
import { pickGear, raiseToLevel } from './syntheticPlayer.js';

/**
 * 2026-12-31 비무의 규칙(docs/design/overhaul-2026-12/DUEL_SPEC.md) — 순수 함수. 본편의 보관과 되돌리기는 `reducers/duel.ts`가 한다.
 *
 * 둘 다 같은 높이에 선다: 내 레벨 · 그 직업의 생명, 유물과 영구 능력치 없이. 상대의 레벨 · 계승 단계는 힘에 쓰지 않는다 —
 * 남이 쓴 기록이 힘이 되지 않는다. 게임 난수를 쓰지 않고 날짜 · 상대의 도메인 난수만 쓴다.
 */

const RULES = BALANCE.DUEL;

const clone = <T>(value: T): T => structuredClone(value);

/** 첫 전직 뒤부터 — 모험가는 기술이 없다시피 해 겨룰 것이 없다 */
export const isDuelUnlocked = (player: Pick<Player, 'job'>): boolean => Boolean(player.job) && player.job !== CONSTANTS.DEFAULT_JOB;

// ── 겨루는 사람 ───────────────────────────────────────────────────────────

const pickCommonGear = (job: string, level: number, rng: RandomSource): EquipSlots => {
    const tier = getUsableGearTier(level);
    const weapon = pickGear(job, tier, isWeapon, rng);
    const armor = pickGear(job, tier, (item) => item.type === 'armor', rng);
    return { weapon, armor, offhand: weapon && isTwoHandWeapon(weapon) ? null : pickGear(job, tier, isShield, rng) };
};

/** 남긴 모습의 장비 — 우리 카탈로그에 있고 그 직업이 이 레벨에 쓸 수 있는 것만, 나머지 칸은 보통 장비다 */
const readFigureGear = (figure: DuelFigure, job: string, level: number, rng: RandomSource): EquipSlots => {
    const common = pickCommonGear(job, level, rng);
    const read = (name: string | null, accepts: (item: Item) => boolean): Item | null => {
        const item = name ? findItemByName(name) : null;
        return item && accepts(item) && canEquip(item, { job, level }, {}).ok ? makeItem(item, rng, () => 0) : null;
    };
    const weapon = read(figure.weapon, isWeapon) ?? common.weapon;
    const offhand = weapon && isTwoHandWeapon(weapon) ? null : read(figure.offhand, isShield) ?? common.offhand;
    return { weapon, armor: read(figure.armor, (item) => item.type === 'armor') ?? common.armor, offhand };
};

/** 유물 · 영구 능력치 · 칭호 없이 그 직업 · 그 레벨로 선 사람 */
const buildDuelist = (initialPlayer: Player, job: string, level: number, equip: EquipSlots): Player => {
    const grown = raiseToLevel({ ...clone(initialPlayer), inv: [], relics: [] }, level);
    const vitals = buildClassVitals(level, job, {});
    const ready: Player = { ...grown, job, equip, maxHp: vitals.maxHp, maxMp: vitals.maxMp, metaVitalsSnapshot: vitals.metaVitalsSnapshot };
    const full = calculateFullStats(ready)!;
    return { ...ready, hp: full.maxHp, mp: full.maxMp };
};

/** 비무에 서는 나 — 본편에서 가져오는 것은 이름 · 모습 · 설정 · 자리와 내 직업 · 장비 · 고른 기술이다 */
export const buildDuelPlayer = (initialPlayer: Player, owner: Player): Player => {
    const { weapon = null, armor = null, offhand = null } = owner.equip ?? {};
    const duelist = buildDuelist(initialPlayer, owner.job ?? CONSTANTS.DEFAULT_JOB, owner.level ?? 1, clone({ weapon, armor, offhand }));
    return {
        ...duelist,
        name: owner.name,
        gender: owner.gender,
        settings: clone(owner.settings ?? initialPlayer.settings),
        loc: owner.loc,
        skillChoices: clone(owner.skillChoices ?? {}),
        skillLoadout: { selected: owner.skillLoadout?.selected ?? 0, cooldowns: {} },
    };
};

// ── 상대 ─────────────────────────────────────────────────────────────────

const hasStrength = (job: string, ...traits: string[]): boolean => (
    (DB.CLASSES[job]?.traits?.strengths ?? []).some((trait) => traits.includes(trait))
);

/** 직업의 강점이 버릇을 정한다 — 버티는 직업은 막고, 화력의 직업은 세게 친다 */
export const getDuelPattern = (job: string): { guardChance: number; heavyChance: number } => ({
    guardChance: RULES.GUARD_BASE + (hasStrength(job, 'guard', 'toughness') ? RULES.STYLE_STEP : 0),
    heavyChance: RULES.HEAVY_BASE + (hasStrength(job, 'firepower', 'crit') ? RULES.STYLE_STEP : 0),
});

/** 모아서 치는 한 수 — 남긴 모습의 기술, 없으면 그 직업의 위력 기술 중 하나 */
export const getDuelSkill = (foe: DuelFoe, rng: RandomSource): ClassSkill | null => {
    const skills = (DB.CLASSES[foe.job]?.skills ?? []).filter((skill) => !skill.passive && isDamagingSkill(skill));
    return skills.find((skill) => skill.name === foe.figure?.skill) ?? skills[Math.floor(rng() * skills.length)] ?? null;
};

/**
 * 그 사람이 가장 센 기술을 되는 대로 쓸 때의 차례당 피해 — 피해 식을 다시 쓰지 않고 실제 엔진을 돌려 잰다(기력 · 대기 · 치명타 포함).
 * 때리지도 막지도 않는 상대에게 `PROBE_TURNS`차례를 `PROBE_ROUNDS`번 치고, 상대의 생명은 차례마다 되돌린다. 씨앗이 고정이라 언제나 같은 값이다.
 */
const measurePower = (duelist: Player, foeDef: number, foeHp: number): { mean: number; peak: number } => {
    const skills = getJobSkills(duelist);
    const best = skills.reduce((at, skill, index) => ((skill.mult ?? 0) > (skills[at]?.mult ?? 0) ? index : at), 0);
    const dummy: Monster = {
        name: DUEL_SPECIES, baseName: DUEL_SPECIES, isBoss: false, level: duelist.level, hp: foeHp, maxHp: foeHp,
        atk: 0, def: foeDef, exp: 0, gold: 0, pattern: { guardChance: 0, heavyChance: 0 },
    };
    let dealt = 0;
    let peak = 0;
    for (let round = 0; round < RULES.PROBE_ROUNDS; round += 1) {
        let player: Player = { ...duelist, skillLoadout: { selected: best, cooldowns: {} } };
        let enemy = dummy;
        for (let turn = 0; turn < RULES.PROBE_TURNS; turn += 1) {
            const act = (kind: 'skill' | 'attack') => resolveCombatActionTurn({
                player, enemy, kind, initialPlayer: duelist, seed: deriveSeed(0, 'duel-power', round, turn), now: 0,
            });
            const skill = act('skill');
            const result = skill.kind === 'rejected' ? act('attack') : skill;
            const blow = result.kind === 'victory' ? foeHp : foeHp - (result.enemy?.hp ?? foeHp);
            dealt += blow;
            peak = Math.max(peak, blow);
            if (result.kind !== 'continue' || !result.enemy) break;
            player = { ...result.player, hp: duelist.hp };
            enemy = { ...result.enemy, hp: foeHp };
        }
    }
    return { mean: Math.max(1, dealt / (RULES.PROBE_ROUNDS * RULES.PROBE_TURNS)), peak };
};

/**
 * `turns`차례에 쓰러질 생명 — 지속 피해는 상대의 최대 생명에 비례하므로 화력은 `고정 + 비율 × 생명`이다. 두 생명에서 재어 나누고,
 * 비율이 큰 직업의 상대가 끝없이 커지지 않게 묶는다. 가장 큰 한 차례로도 `PEAK_TURNS`번은 버틴다 — 궁극기 한 번에 끝나지 않게 한다.
 */
const getHpForTurns = (duelist: Player, foeDef: number, turns: number): number => {
    const near = duelist.maxHp! * RULES.PROBE_HP_MULT;
    const low = measurePower(duelist, foeDef, near);
    const slope = Math.max(0, (measurePower(duelist, foeDef, near * 2).mean - low.mean) / near);
    const flat = Math.max(1, low.mean - slope * near);
    return Math.max(turns * flat / Math.max(0.5, 1 - turns * slope), low.peak * RULES.PEAK_TURNS);
};

/**
 * 비무 상대. 생명은 "내 직업이 같은 레벨의 보통 장비로 쓰러뜨리는 차례 수"로 정한다 — 등급이 오르면 화력이 생명보다 훨씬 빨리 커져,
 * 능력치를 그대로 옮기면 두 차례 안에 끝난다. 직업의 차이는 비율(생명 · 화력)로 남긴다.
 */
export const buildDuelFoe = (
    initialPlayer: Player, me: Player, foe: DuelFoe, { day, counters }: { day: string; counters: boolean | null },
): Monster => {
    const level = me.level ?? 1;
    const rng = createDomainRandom(0, 'duel', day, foe.uid);
    const equip = foe.figure ? readFigureGear(foe.figure, foe.job, level, rng) : pickCommonGear(foe.job, level, rng);
    const other = buildDuelist(initialPlayer, foe.job, level, equip);
    const theirs = calculateFullStats(other)!;
    const commonMe = buildDuelist(initialPlayer, me.job!, level, pickCommonGear(me.job!, level, createDomainRandom(0, 'duel-common', me.job!)));
    const common = calculateFullStats(commonMe)!;
    // 견줄 자: 같은 레벨 · 내 직업의 보통 장비. 내 장비가 이보다 좋으면 그만큼 빨리 끝나고, 상대가 더 단단하면 그만큼 오래 간다.
    const sturdiness = Math.sqrt(theirs.maxHp / common.maxHp);
    const probeHp = common.maxHp * RULES.PROBE_HP_MULT;
    const might = Math.sqrt(measurePower(other, common.def, probeHp).mean / measurePower(commonMe, common.def, probeHp).mean);
    const hp = Math.round(getHpForTurns(commonMe, theirs.def, RULES.TURNS) * sturdiness);
    const blow = common.maxHp / RULES.FOE_TURNS * might;
    const skill = getDuelSkill(foe, rng);
    const element = skill ? getSkillElement(skill, theirs) as ElementKey | undefined : undefined;
    const enemy: Monster = {
        name: foe.name,
        baseName: DUEL_SPECIES,
        duelJob: foe.job,
        isBoss: false,
        level,
        hp,
        maxHp: hp,
        atk: Math.round(common.def + blow),
        def: theirs.def,
        exp: 0,
        gold: 0,
        pattern: getDuelPattern(foe.job),
        ...(getEnemyAttackElement({ resistance: element }) ? { resistance: element } : {}),
        mechanics: {
            ...(skill?.name ? { charge: { name: skill.name, every: RULES.CHARGE_EVERY } } : {}),
            ...(hasStrength(foe.job, 'sustain') ? { guardHeal: RULES.HEAL_PER_GUARD } : {}),
        },
    };
    return counters === null ? enemy : prepareSliceEnemy(enemy, { seed: deriveSeed(0, 'duel-intent', day, foe.uid), counters });
};

// ── 기록 ─────────────────────────────────────────────────────────────────

const toCount = (value: unknown): number => {
    const n = Math.trunc(Number(value));
    return Number.isFinite(n) && n > 0 ? n : 0;
};

export const readDuelLedger = (stats: Player['stats'] | null | undefined): DuelLedger => {
    const saved = stats?.duel;
    return {
        wins: toCount(saved?.wins),
        losses: toCount(saved?.losses),
        streak: toCount(saved?.streak),
        best: toCount(saved?.best),
        day: typeof saved?.day === 'string' ? saved.day : '',
        met: Array.isArray(saved?.met) ? saved.met.filter((uid) => typeof uid === 'string') : [],
    };
};

/** 만난 사람의 열쇠 — 내 세이브에 남의 계정 식별자를 남기지 않는다(처리방침에 없는 항목이다) */
const toMetKey = (uid: string): string => deriveSeed(0, 'duel-met', uid).toString(36);

/** 오늘 이미 겨룬 사람인가 */
export const hasMetToday = (ledger: DuelLedger, day: string, uid: string): boolean => ledger.day === day && ledger.met.includes(toMetKey(uid));

/** 물러난 판도 진 것으로 적는다 */
export const recordDuel = (ledger: DuelLedger, day: string, uid: string, result: DuelResult): DuelLedger => {
    const won = result.outcome === 'won';
    const streak = won ? ledger.streak + 1 : 0;
    return {
        wins: ledger.wins + (won ? 1 : 0),
        losses: ledger.losses + (won ? 0 : 1),
        streak,
        best: Math.max(ledger.best, streak),
        day,
        met: [...(ledger.day === day ? ledger.met.filter((id) => id !== toMetKey(uid)) : []), toMetKey(uid)],
    };
};
