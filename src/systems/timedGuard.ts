import { BALANCE } from '../data/constants.js';
import type { Monster, Player } from '../types/index.js';
import { isSliceAttackDeclared, isSliceHeavyDeclared } from './forestSlice.js';
import { getGuardMult, getGuardStreak, getTurnBlock } from './sliceGuard.js';

/**
 * 맞춰 막기(2026-12-31, docs/design/overhaul-2026-12/TIMED_GUARD_SPEC.md) — 예고된 공격에 맞춰 누른 막기의 판정. 순수 함수이고 난수를 쓰지 않는다.
 *
 * 고리가 도는 것은 화면의 일이고(`hooks/useTimedGuard.ts`), 여기는 언제 열리는지 · 얼마나 맞췄는지 · 얼마나 막는지만 정한다. 열리는 싸움인지는
 * 적 인스턴스의 `slice.timed`(나타날 때 찍는다)가 말한다 — 지역 · 설정을 다시 읽지 말 것.
 */

/** 비껴 냄 · 쳐 냄 — 보통 막기는 null이다 */
export type GuardTiming = 'slip' | 'clean';

const RULES = BALANCE.TIMED_GUARD;

/** 이번 막기에 고리가 뜨는가 — 뜨면 닫힐 때까지의 시간(ms), 아니면 null. 치지 않는 차례와 내가 움직이지 못하는 차례에는 맞출 것이 없다. */
export const getTimedGuardLead = (player: Pick<Player, 'status'>, enemy: Monster | null | undefined): number | null => {
    if (!enemy?.slice?.timed || getTurnBlock(player) !== null) return null;
    if (isSliceHeavyDeclared(enemy)) return RULES.LEAD_MS.heavy;
    return isSliceAttackDeclared(enemy) ? RULES.LEAD_MS.attack : null;
};

/** 고리가 닫힌 순간과의 차이(ms, 일찍 누르면 음수) → 맞춘 정도. 폭 밖이면 보통 막기(null)다. */
export const judgeGuardTiming = (offsetMs: number): GuardTiming | null => {
    const gap = Math.abs(offsetMs);
    if (gap <= RULES.CLEAN_MS) return 'clean';
    return gap <= RULES.SLIP_MS ? 'slip' : null;
};

/** 리듀서가 받은 `timing`을 다시 본다 — 고리가 뜨지 않는 차례의 값은 버린다. */
export const acceptGuardTiming = (player: Pick<Player, 'status'>, enemy: Monster, timing: unknown): GuardTiming | null => (
    (timing === 'slip' || timing === 'clean') && getTimedGuardLead(player, enemy) !== null ? timing : null
);

/** 맞춘 막기의 피해 배율 — 이어서 막으면 한 단계 약해진다(쳐 냄 → 비껴 냄만큼, 비껴 냄 → 이어서 막기의 절반). */
export const getTimedGuardMult = (player: Pick<Player, 'combatFlags'>, timing: GuardTiming): number => {
    const streak = getGuardStreak(player);
    if (timing === 'slip') return getGuardMult(streak) * RULES.SLIP_RATIO;
    return streak > 0 ? getGuardMult(0) * RULES.SLIP_RATIO : 0;
};
