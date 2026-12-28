import { BALANCE } from '../data/constants.js';
import type { EnhanceBranchRule } from '../data/enhanceBranches.js';
import { MSG } from '../data/messages.js';
import type { Monster, Player } from '../types/index.js';
import { getEquippedBranchRules } from '../utils/enhanceBranch.js';
import type { LootLog } from './CombatEngine.loot.js';
import { armStagger, isGuardRaised } from './sliceGuard.js';
import { isForestSliceActive } from './sliceRegion.js';
import { healWithinMax } from './vitals.js';

/**
 * 강화 갈래의 행동 규칙(2026-12-28, docs/design/overhaul-2026-12/BUILD_RULES_SPEC.md §3) — 새 전투에서만 듣는다.
 *
 * 같은 갈래가 새 전투가 서는 자리에서는 이 규칙이고, 그 밖에서는 지금까지의 수치다(`getEquipEnhanceBranchRatios`). 둘이 한 싸움에서 함께
 * 듣지 않는다 — 수치를 빼는 판정(`isForestSliceActive`)을 여기서도 읽는다. 새 전투가 아니면 모든 함수가 받은 참조를 그대로 돌려준다.
 * 난수를 쓰지 않는다. 장비와 함께 사라진다(영구 능력치가 아니다).
 */

const RULES = BALANCE.FOREST_SLICE;

/** 이 싸움에서 그 규칙이 듣는가 — 새 전투이고, 그 갈래의 장비를 장착했다. */
export const hasBranchRule = (player: Player, enemy: Pick<Monster, 'slice'> | null | undefined, rule: EnhanceBranchRule): boolean => (
    Boolean(enemy?.slice) && isForestSliceActive(player) && getEquippedBranchRules(player.equip).includes(rule)
);

/** 실효 최대 생명까지 되찾는다 — 늘지 않으면 기록하지 않는다. */
const healBy = (player: Player, amount: number, effectiveMaxHp: number, rule: EnhanceBranchRule, logs: LootLog[]): Player => {
    const before = player.hp ?? 0;
    const hp = healWithinMax(before, Math.max(1, Math.floor(amount)), effectiveMaxHp);
    if (hp <= before) return player;
    logs.push({ type: 'heal', text: MSG.BRANCH_RULE_HEAL(MSG.ENHANCE_BRANCH_RULES[rule].name, hp - before) });
    return { ...player, hp };
};

/**
 * 받아냄을 얻는다 — '버텨 낸 숨'이면 생명을 되찾고, '받아 흘리기'면 다음 적 차례 한 번의 피해가 준다. 강타를 막음 · 반격 자세를 헛돌림 ·
 * 자세를 무너뜨림 · 강타를 끊음('몰아 치기')이 모두 이것을 부른다.
 */
export const gainStagger = (player: Player, enemy: Monster, effectiveMaxHp: number, logs: LootLog[]): Player => {
    const armed = armStagger(player);
    const eased = hasBranchRule(player, enemy, 'stagger_ease') ? { ...armed, combatFlags: { ...armed.combatFlags, staggerEase: true } } : armed;
    return hasBranchRule(player, enemy, 'stagger_heal') ? healBy(eased, effectiveMaxHp * RULES.STAGGER_HEAL_RATIO, effectiveMaxHp, 'stagger_heal', logs) : eased;
};

/** 동료 `felled`명을 쓰러뜨린 뒤 — '거두는 손'이면 한 명마다 생명을 되찾는다. */
export const rewardFelled = (player: Player, enemy: Monster, felled: number, effectiveMaxHp: number, logs: LootLog[]): Player => (
    felled > 0 && hasBranchRule(player, enemy, 'fell_heal')
        ? healBy(player, felled * Math.max(1, effectiveMaxHp * RULES.FELL_HEAL_RATIO), effectiveMaxHp, 'fell_heal', logs)
        : player
);

/** 막는 동안 동료가 주는 피해가 없는가('등지기') — 막기 자세를 세운 차례에만 듣는다. */
export const isPackScreened = (player: Player, enemy: Monster): boolean => (
    Boolean(enemy.slice?.pack) && isGuardRaised(player) && hasBranchRule(player, enemy, 'guard_screen')
);

// ── 받아 흘리기 — `staggerEase`는 얻은 뒤, `easeNow`는 그것을 쓰는 적 차례다. 그 차례에 새로 얻은 것은 다음 차례 몫으로 남는다 ──

/** 적 차례가 시작됐다 — 얻어 둔 것을 이 차례에 쓴다. 없으면 같은 참조. */
export const openStaggerEase = (player: Player): Player => {
    if (!player.combatFlags?.staggerEase) return player;
    const { staggerEase: _spent, ...rest } = player.combatFlags;
    return { ...player, combatFlags: { ...rest, easeNow: true } };
};

/** 이 적 차례에 받는 피해의 배율(없으면 1). */
export const getStaggerEaseMult = (player: Player): number => (player.combatFlags?.easeNow ? RULES.STAGGER_EASE_MULT : 1);

/** 적 차례가 끝났다. 없으면 같은 참조. */
export const closeStaggerEase = (player: Player): Player => {
    if (!player.combatFlags?.easeNow) return player;
    const { easeNow: _spent, ...rest } = player.combatFlags;
    return { ...player, combatFlags: rest };
};
