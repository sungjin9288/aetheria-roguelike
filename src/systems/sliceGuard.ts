import { BALANCE } from '../data/constants.js';
import type { Player, StatusId } from '../types/index.js';

/**
 * 막기의 상태와 배율(2026-12-28 숲 조각, FOREST_SLICE_SPEC §4) — 전투 플래그 셋(`guardMult` · `guardStreak` · `guardStagger`)의 주인이다. 갈래 '받아 흘리기'의 표시 둘도 여기서 함께 지운다.
 *
 * 플래그는 막기를 쓴 싸움에서만 생긴다 — 없는 플레이어에게 이 파일의 함수는 받은 참조를 그대로 돌려준다. 난수를 쓰지 않는다.
 */

type CombatFlags = NonNullable<Player['combatFlags']>;

const RULES = BALANCE.FOREST_SLICE;
const GUARD_FLAG_KEYS = ['guardMult', 'guardStreak', 'guardStagger', 'staggerEase', 'easeNow'] as const satisfies ReadonlyArray<keyof CombatFlags>;

const withoutFlags = (player: Player, keys: ReadonlyArray<keyof CombatFlags>): Player => {
    const flags = player.combatFlags;
    if (!flags || !keys.some((key) => flags[key] !== undefined)) return player;
    const rest: CombatFlags = { ...flags };
    for (const key of keys) delete rest[key];
    return { ...player, combatFlags: rest };
};

/** 이번 차례를 통째로 잃게 하는 상태(빙결 · 기절) — 막기도 다른 행동처럼 잃는다. 없으면 null. */
export const getTurnBlock = (player: Pick<Player, 'status'>): StatusId | null => (
    (Array.isArray(player.status) ? player.status : []).find((status) => status === 'freeze' || status === 'stun') ?? null
);

/** 지금까지 이어서 막은 수 — 마지막 행동이 막기였다면 1 이상이다. */
export const getGuardStreak = (player: Pick<Player, 'combatFlags'>): number => Math.max(0, player.combatFlags?.guardStreak ?? 0);

/** 막기 한 번의 피해 배율 — 이어서 막으면(`streak` ≥ 1) 약해진다. */
export const getGuardMult = (streak: number): number => (streak > 0 ? RULES.GUARD_REPEAT_MULT : RULES.GUARD_MULT);

/** 막기 한 번이 돌려주는 기력(상한 적용 전) — 이어서 막으면 없다. */
export const getGuardMpGain = (streak: number, effectiveMaxMp: number): number => (
    streak > 0 ? 0 : Math.max(RULES.GUARD_MP_MIN, Math.floor(effectiveMaxMp * RULES.GUARD_MP_RATIO))
);

/** 막기 자세를 세운 플레이어 — 이번 적 행동의 피해 배율(맞춰 막았으면 그 배율)과 이어서 막은 수. 기술 뒤 일반 공격(교차 리듬)의 '직전 기술'은 끊긴다. */
export const raiseGuard = (player: Player, mult = getGuardMult(getGuardStreak(player))): Player => {
    const streak = getGuardStreak(player);
    const { afterSkill: _afterSkill, ...flags } = player.combatFlags ?? {};
    return { ...player, combatFlags: { ...flags, guardMult: mult, guardStreak: streak + 1 } };
};

export const isGuardRaised = (player: Pick<Player, 'combatFlags'>): boolean => player.combatFlags?.guardMult !== undefined;

/** 쳐 냈는가(맞춰 막기) — 닿지 않은 공격은 상태이상도 걸지 못한다. */
export const isGuardClean = (player: Pick<Player, 'combatFlags'>): boolean => player.combatFlags?.guardMult === 0;

/** 적 행동의 피해를 막는다 — 막지 않았으면 그대로다. 최소 피해는 1이고, 쳐 냈을 때(배율 0)만 0이다. */
export const guardDamage = (player: Pick<Player, 'combatFlags'>, damage: number): { damage: number; prevented: number } => {
    const mult = player.combatFlags?.guardMult;
    if (mult === undefined || damage <= 0) return { damage, prevented: 0 };
    const guarded = mult === 0 ? 0 : Math.max(1, Math.floor(damage * mult));
    return { damage: guarded, prevented: damage - guarded };
};

/** 적 차례가 끝났다 — 막기 자세는 그 차례 한 번이다. */
export const spendGuard = (player: Player): Player => withoutFlags(player, ['guardMult']);

/** 막기가 아닌 행동을 했다 — 이어서 막은 수가 끊긴다. */
export const endGuardStreak = (player: Player): Player => withoutFlags(player, ['guardStreak']);

/** 받아냄 — 막은 강타 뒤, 다음 피해 행동 한 번이 강해진다. */
export const armStagger = (player: Player): Player => ({ ...player, combatFlags: { ...(player.combatFlags ?? {}), guardStagger: true } });

/** 이번 피해 행동의 받아냄 배율(없으면 1). */
export const getStaggerMult = (flags: CombatFlags | undefined): number => (flags?.guardStagger ? RULES.STAGGER_MULT : 1);

/** 전투가 끝나면 막기의 상태를 모두 지운다(`endCombatScope`). */
export const endGuardScope = (player: Player): Player => withoutFlags(player, GUARD_FLAG_KEYS);
