import type { Monster, Player, RelicSynergy } from '../types/index.js';
import { hasBranchRule } from './branchRules.js';
import { hasClimbBlessing } from './climbBlessing.js';
import { getBehaviorCombo, getThirdBeat, isPursuitCrit } from './relicBehaviorCombos.js';

/**
 * 피해 행동 한 번이 동료를 더 쓰러뜨리는 수(2026-12-28, BUILD_RULES_SPEC §3 · §4) — 강화 갈래 · 유물 조합 · 축복 '거듭 베기'가 새 전투의 무리에 하는 일이다.
 *
 * 새 전투에서는 피해의 크기보다 "몇 번 만에 무리를 걷어 내느냐"가 받는 피해를 정한다(측정 §6). 그래서 규칙은 모두 언제 치면 더 쓰러지는지를
 * 말한다. 행동 앞의 상태만 읽고 난수를 쓰지 않는다. 새 전투가 아니면 0이다.
 */
interface CleaveContext {
    synergies: readonly RelicSynergy[] | undefined;
    /** 이 행동이 받아냄을 쓰는가. */
    stagger: boolean;
    /** 위력 있는 기술인가 — 조합 '셋째 박자'가 읽는다. */
    bySkill?: boolean;
    /** 일반 공격인가 — 축복 '거듭 베기'가 읽는다. */
    byAttack?: boolean;
}

/** 남은 동료 모두 — `getPackStrike`가 남은 수까지만 센다. */
const ALL = Number.POSITIVE_INFINITY;

export const getExtraFells = (player: Player, enemy: Monster, { synergies, stagger, bySkill = false, byAttack = false }: CleaveContext): number => {
    if (!enemy.slice?.pack) return 0;
    if (isPursuitCrit(synergies, enemy)) return ALL;
    const beat = bySkill && getBehaviorCombo(synergies, 'third_beat') ? getThirdBeat(synergies, player.combatFlags, true) : null;
    if (beat?.ready) return ALL;
    const repeated = byAttack && enemy.slice.lastKind === 'attack' && hasClimbBlessing(player, enemy, 'onslaught') ? 1 : 0;
    return repeated + (stagger && hasBranchRule(player, enemy, 'stagger_cleave') ? 1 : 0);
};
