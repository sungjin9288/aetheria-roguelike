import { BALANCE } from '../data/constants.js';
import { MARK } from '../data/combatMarks';
import { MSG } from '../data/messages.js';
import { CLASSES } from '../data/classes.js';
import type { FullStats, Monster, Player, Relic, RelicDotScope, RelicSynergy, StatusId } from '../types/index.js';
import { getRelicDotMult } from './CombatEngine.actions.js';
import type { LootLog } from './CombatEngine.loot.js';
import { ENEMY_ACTION_LOG_TYPE, ENEMY_HEAVY_LOG_TYPE } from '../data/logBadge.js';
import { getEnemyDebuffAtkLabel, getEnemyDebuffAtkMult, getPlayerStatusStacks, getStatusStackMult, isEnemyBlindActive, isEnemyTauntActive } from './CombatEngine.status.js';
import { getEnemyAttackElement, getEquipmentResistMult } from '../utils/equipmentPassives.js';
import { getChapterBossRule, isRuleEvasionSealed, isRuleResistPierced } from './chapterBossRule.js';
import {
    getActiveHeavyStatus, getChargeBreakRemaining, getChargeReleaseMult, getLongFightEnrageBonus, getPhase2Threshold, getPhase3Threshold, getPhaseStatuses,
    isBreathAction, isBreathNext, isChargeBrokenByDamage, isChargeTurn, isChargeTurnNext, isResistPierced,
} from './bossMechanics.js';
import { getBehaviorCombo, getBehaviorComboLabel, getBreakStunTurns, getChargeBreakMult, getCrossGuard, spendCrossGuard } from './relicBehaviorCombos.js';
import { fellCompanion, getPackCompanions, getSliceTakenMult, getCompanionHit, getSliceAct, getSliceActPattern, getSliceTelegraph, holdPackLeader } from './forestSlice.js';
import { getClimbBlessingName } from './climbBlessing.js';
import { guardDamage, isGuardClean, isGuardRaised, spendGuard } from './sliceGuard.js';
import { closeStaggerEase, gainStagger, getStaggerEaseMult, hasBranchRule, isPackScreened, openStaggerEase, rewardFelled } from './branchRules.js';
import { finishSliceEnemyTurn } from './sliceTurn.js';

interface EnemyAttackResult {
    updatedPlayer: Player;
    updatedEnemy: Monster;
    damage: number;
    isDead: boolean;
    isEnemyDead?: boolean;
    isCrit?: boolean;
    logs: LootLog[];
    /** 숲 조각 막기 — 막아서 줄인 피해 · 강타를 막아 냈는가. 막지 않은 차례에는 없다. */
    guardPrevented?: number;
    guardedHeavy?: boolean;
    /** 숲 조각 반격 자세 — 건드리지 않아 헛돌았다 · 되받아쳤다. 다른 차례에는 없다. */
    counterWhiffed?: boolean;
    countered?: boolean;
    /** 숲 조각 — 적이 행동을 잃은 차례(끊김 · 헛돎 · 기절)다. */
    idled?: boolean;
}

interface EscapeResult {
    success: boolean;
    damage?: number;
    logs: LootLog[];
}

interface EnemyTelegraph {
    type: string;
    label: string;
    color: string;
}

/**
 * 이 mixin의 메서드가 `this`로 교차호출하는 CombatEngine 멤버.
 * CombatEngine.status/.relics 패턴과 동일 — 실제로 호출하는 2개만 최소 인터페이스로 선언한다.
 */
interface EnemyAIMixinContext {
    /** 충전 차례가 다음 행동(강타)의 예상 피해를 실제 엔진으로 굴린다(H5). */
    enemyAttack(player: Player, enemy: Monster, stats: FullStats, rng?: () => number): EnemyAttackResult;
    enemyAction(player: Player, enemy: Monster, stats: FullStats, random: () => number): EnemyAttackResult;
    tickEnemyStatus(enemy: Monster, logs: LootLog[], curseAmpMult: number, synergyDotMult: number, relicDotMults?: Partial<Record<RelicDotScope, number>>): { updatedEnemy: Monster; logs: LootLog[] };
    applyFatalProtection(
        player: Player,
        relics: Relic[],
        incomingDamage: number,
        logs: LootLog[],
        activeSynergies?: RelicSynergy[],
    ): { updatedPlayer: Player; isDead: boolean };
}

/** 이 mixin이 CombatEngine에 spread하는 메서드 시그니처. */
interface EnemyAIMixin {
    enemyAttack(player: Player, enemy: Monster, stats: FullStats, rng?: () => number): EnemyAttackResult;
    /** 적 행동 1번(행동 수는 이미 센 적을 받는다) — 소환 하수인의 공격은 `enemyAttack`이 그 뒤에 붙인다. */
    enemyAction(player: Player, enemy: Monster, stats: FullStats, random: () => number): EnemyAttackResult;
    /** 방어 자세 중에 맞은 보스의 반격(Wave 59, `mechanics.guardCounter`). 반격이 없으면 null. */
    resolveGuardCounter(player: Player, enemy: Monster, stats: FullStats): EnemyAttackResult | null;
    attemptEscape(enemy: Monster, stats: FullStats, rng?: () => number): EscapeResult;
    /** `breakMult` — 끊는 일격 조합의 충전 끊기 배율(2026-11 H4, 생략하면 1). 끊기까지 남은 피해 예고가 읽는다. */
    predictEnemyNextAction(enemy: Monster, breakMult?: number): EnemyTelegraph | null;
}

/** 숲 조각(2026-12-28) 적 차례의 마무리 — 막은 피해 기록 · 막기 축복 · 다음 예고. 숲 조각 싸움이 아니거나 쓰러졌으면 그대로다. */
const finishSliceTurn = (result: EnemyAttackResult, acting: Monster, stats: FullStats, random: () => number): EnemyAttackResult => {
    if (!acting.slice || result.isDead || result.isEnemyDead) return result;
    const prevented = result.guardPrevented ?? 0;
    const struckHard = Boolean((result.isCrit && !result.guardedHeavy) || result.countered);
    const settled = finishSliceEnemyTurn({ player: result.updatedPlayer, acting, enemy: result.updatedEnemy, prevented, effectiveMaxHp: stats.maxHp, random, idled: result.idled, struckHard, guardedHeavy: result.guardedHeavy });
    const blocked = prevented > 0 ? [{ type: 'success', text: MSG.SLICE_GUARD_BLOCKED(result.damage + prevented, result.damage) }] : [];
    return {
        ...result,
        updatedPlayer: closeStaggerEase(settled.player),
        updatedEnemy: settled.enemy,
        isEnemyDead: (settled.enemy.hp ?? 0) <= 0,
        logs: [...result.logs, ...blocked, ...settled.logs],
    };
};

/** 모은 강타 상태를 지운 적(H5) — 강타를 냈거나 끊겼다. */
const clearCharge = (enemy: Monster): Monster => {
    const { chargeArmed: _armed, chargeHpMark: _mark, ...rest } = enemy;
    return rest;
};

/** 적 공격 피해(방어 전 → 방어 뒤) — 최소 피해는 방어 전 피해의 ENEMY_MIN_DMG_RATIO(방어력으로 완전히 막지 못한다). */
const enemyHitAfterDefense = (raw: number, def: number) => {
    const minDmg = Math.max(1, Math.floor(raw * BALANCE.ENEMY_MIN_DMG_RATIO));
    return Math.max(minDmg, Math.floor(raw - def));
};

/**
 * 받는 피해 보정 — 원소 저항 장비(Wave 57) → 저주(Wave 59부터 중첩) → 조합의 대가(Wave 50) 순서. 적 공격 · 보스 반격 · 소환 공격이
 * 같은 순서를 쓴다. 저항 무력화 페이즈(`isResistPierced`)에서는 원소 저항이 통하지 않는다. 난수를 쓰지 않는다.
 */
const applyIncomingDamageMods = (
    damage: number,
    enemy: Monster,
    player: Player,
    stats: FullStats,
    logs: LootLog[],
    { elemental = true, quiet = false }: { elemental?: boolean; quiet?: boolean } = {},
) => {
    let out = damage;
    if (elemental) {
        // 2026-10 Wave 57: 원소 저항 장비 — 적 공격의 원소는 적 자신의 원소다(소유자 결정). 그 원소를 막는 장비가 있으면
        //   받는 피해 × BALANCE.EQUIP_ELEMENT_RESIST_MULT(50% 감소). 이전에는 장비 설명("불에 강한", "모든 원소를 저항")만 있었다.
        const attackElement = getEnemyAttackElement(enemy);
        const elementResistMult = isResistPierced(enemy) || isRuleResistPierced(enemy) ? 1 : getEquipmentResistMult(stats.elementResists, attackElement);
        if (attackElement && elementResistMult < 1) {
            const before = out;
            out = Math.max(1, Math.floor(out * elementResistMult));
            logs.push({ type: 'success', mark: MARK.heroResist, text: MSG.EQUIP_ELEMENT_RESIST_PROC(attackElement, Math.round((1 - elementResistMult) * 100), before, out) });
        }
    }

    // cycle 108: 플레이어 curse 상태이상 — 받는 피해 증폭 (BALANCE.CURSE_PLAYER_DMG_TAKEN_MULT).
    //   2026-10 Wave 59: 보스 "저주 중첩" — 중첩마다 증폭분이 STATUS_STACK_BONUS만큼 커진다(1중첩은 이전과 같은 +30%).
    const curseStacks = getPlayerStatusStacks(player, 'curse');
    if (curseStacks > 0) {
        const ampMult = 1 + ((BALANCE.CURSE_PLAYER_DMG_TAKEN_MULT || 1.3) - 1) * getStatusStackMult(curseStacks);
        const before = out;
        out = Math.floor(out * ampMult);
        if (!quiet) logs.push({ type: 'warning', text: MSG.PLAYER_CURSE_DMG_AMP(Math.round((ampMult - 1) * 100), before, out) });
    }

    // 2026-09 Wave 50: 조합의 대가 — 받는 피해 증가(statsCalculator가 활성 조합에서 모은 배율). 난수를 쓰지 않는다.
    const synergyDamageTakenMult = stats.damageTakenMult ?? 1;
    if (synergyDamageTakenMult !== 1) out = Math.max(1, Math.floor(out * synergyDamageTakenMult));
    // 숲 조각 축복 '벼랑 끝'의 대가 — 한 번 더 친 바로 뒤의 적 차례(동료의 몫 포함).
    const sliceTakenMult = getSliceTakenMult(enemy);
    if (sliceTakenMult !== 1) out = Math.max(1, Math.floor(out * sliceTakenMult));
    // 2026-11 H4 교차 리듬: 기술 바로 다음 일반 공격이 세운 받는 피해 감소 — 그 적 행동 한 번(`enemyAttack`이 지운다).
    const crossGuard = getCrossGuard(player);
    if (crossGuard > 0) out = Math.max(1, Math.floor(out * (1 - crossGuard)));
    // 갈래 '받아 흘리기' — 받아냄을 얻은 뒤의 적 차례 한 번(동료의 몫 포함).
    const easeMult = getStaggerEaseMult(player);
    if (easeMult !== 1) out = Math.max(1, Math.floor(out * easeMult));
    return out;
};

/**
 * 보스가 플레이어에게 상태를 건다(Wave 59) — 페이즈 전환 · 2페이즈 강타 · 브레스가 같은 규칙을 쓴다.
 *  - 저항 유물(`resistChance` > 0)이 있을 때만 난수 1번으로 저항을 판정한다. 이전 페이즈 경로는 유물이 없어도 난수를 썼고,
 *    이미 걸린 상태에서도 저항 로그를 따로 굴렸다.
 *  - `maxStacks`가 없으면 걸려 있지 않을 때만 건다. 있으면 쌓는다 — 빙결은 냉기를 쌓아 그 수에 닿을 때 얼고,
 *    지속 피해 · 저주는 중첩이 올라가며 지속 턴이 처음으로 돌아간다.
 */
const applyBossStatus = (
    player: Player,
    status: StatusId,
    logs: LootLog[],
    appliedText: (label: string) => string,
    { resistChance, maxStacks, random, rulePierce = false }: { resistChance: number; maxStacks?: number; random: () => number; rulePierce?: boolean },
): Player => {
    const label = MSG.DOT_LABELS[status] || status;
    const list: StatusId[] = Array.isArray(player.status) ? player.status : [];
    const present = list.includes(status);
    const stackable = typeof maxStacks === 'number' && maxStacks > 1;
    if (present && (!stackable || status === 'freeze')) return player;
    // 2026-11 B5 '빙하의 숨'(`rulePierce`): 저항 판정 난수는 그대로 쓰고 결과만 버린다(규칙 유무와 난수 소비가 같다).
    if (resistChance > 0 && random() < resistChance && !rulePierce) {
        logs.push({ type: 'success', mark: MARK.heroResist, text: MSG.ANCIENT_SEAL_RESIST });
        return player;
    }
    const statusTurns = { ...(player.statusTurns || {}), [status]: BALANCE.PLAYER_STATUS_DURATION_TURNS };
    if (stackable && status === 'freeze') {
        const frost = (player.combatFlags?.frostStacks ?? 0) + 1;
        if (frost < maxStacks!) {
            logs.push({ type: 'warning', text: MSG.PLAYER_FROST_BUILDUP(frost, maxStacks!) });
            return { ...player, combatFlags: { ...(player.combatFlags || {}), frostStacks: frost } };
        }
        logs.push({ type: 'warning', text: MSG.PLAYER_FROZEN_BY_FROST });
        return { ...player, status: [...list, status], statusTurns, combatFlags: { ...(player.combatFlags || {}), frostStacks: 0 } };
    }
    if (!present) {
        logs.push({ type: 'warning', text: appliedText(label) });
        const next: Player = { ...player, status: [...list, status], statusTurns };
        if (player.statusStacks?.[status] !== undefined) {
            const { [status]: _stale, ...rest } = player.statusStacks;
            next.statusStacks = rest;
        }
        return next;
    }
    const current = getPlayerStatusStacks(player, status);
    const stacks = Math.min(maxStacks!, current + 1);
    // 최대 중첩이면 지속 턴만 처음으로 돌린다(세지지 않으니 알리지 않는다).
    if (stacks > current) logs.push({ type: 'warning', text: MSG.PLAYER_STATUS_STACKED(label, stacks) });
    return { ...player, statusTurns, statusStacks: { ...(player.statusStacks || {}), [status]: stacks } };
};

/**
 * CombatEngine 적 행동/예측 메서드 (enemyAttack / attemptEscape / predictEnemyNextAction)
 * — mixin으로 CombatEngine에 spread. CombatEngine.ts 분리(행동 보존).
 * this 교차호출(tickEnemyStatus / applyFatalProtection)은 위 EnemyAIMixinContext로 명시하고,
 * 실제 바인딩은 CombatEngine.ts가 이 mixin을 spread하는 시점에 이뤄진다(ThisType 마커).
 */
export const enemyAIMethods: EnemyAIMixin & ThisType<EnemyAIMixinContext> = {
    enemyAttack(player, enemy, stats, rng) {
        const random = typeof rng === 'function' ? rng : Math.random;
        // 2026-10 Wave 59: 이번 행동을 센다 — 브레스 주기 · 장기전이 읽는다(기절 · 방어 턴도 행동이다).
        const actingEnemy: Monster = { ...enemy, actionCount: (enemy.actionCount ?? 0) + 1 };
        //   갈래 '받아 흘리기'도 이 적 차례 한 번이다(`finishSliceTurn`이 닫는다).
        const acted = this.enemyAction(openStaggerEase(player), actingEnemy, stats, random);
        // 2026-11 H4: 교차 리듬의 받는 피해 감소는 이 적 행동 한 번(하수인 공격 포함)이 쓴다 — 지운 플레이어를 돌려준다.
        //   숲 조각의 막기 자세도 같은 범위다(`spendGuard` — 막지 않았으면 같은 참조).
        const result: EnemyAttackResult = { ...acted, updatedPlayer: spendGuard(spendCrossGuard(acted.updatedPlayer)) };

        // 소환된 하수인(망자)이 함께 친다 — 이번 행동 전에 있던 수만큼(이번 행동에 깨어난 하수인은 다음 행동부터).
        const summons = Math.max(0, enemy.summons ?? 0);
        const summon = result.updatedEnemy.mechanics?.summon;
        if (!summon || summons === 0 || result.isDead || result.isEnemyDead) return finishSliceTurn(result, actingEnemy, stats, random);
        const logs = [...result.logs];
        const leaderAtk = result.updatedEnemy.atk ?? 0;
        // 숲 조각의 무리만 다르게 센다 — 보스 하수인은 공격력 × 비율에서 방어력을 뺀다(그대로).
        const perHit = enemy.slice?.pack
            ? getCompanionHit(enemyHitAfterDefense(leaderAtk, stats.def), summon.hitMult)
            : enemyHitAfterDefense(leaderAtk * summon.hitMult, stats.def);
        const incoming = applyIncomingDamageMods(perHit * summons, result.updatedEnemy, acted.updatedPlayer, stats, logs, { elemental: false, quiet: true });
        // 축복 '물 흐르듯' — 바로 앞과 다른 행동을 한 차례에는 동료가 닿지 못한다(막은 피해로 세지 않는다).
        if (enemy.slice?.flowing) {
            logs.push({ type: 'event', text: MSG.SLICE_BLESSING_FLOW(getClimbBlessingName('flow'), summon.name) });
            return finishSliceTurn({ ...result, logs }, actingEnemy, stats, random);
        }
        // 갈래 '등지기' — 막는 동안 동료의 몫은 모두 막은 피해가 된다.
        if (isPackScreened(acted.updatedPlayer, enemy)) {
            logs.push({ type: 'success', text: MSG.BRANCH_RULE_SCREEN(MSG.ENHANCE_BRANCH_RULES.guard_screen.name, summon.name) });
            return finishSliceTurn({ ...result, logs, guardPrevented: (result.guardPrevented ?? 0) + incoming }, actingEnemy, stats, random);
        }
        const guarded = guardDamage(acted.updatedPlayer, incoming);
        const total = guarded.damage;
        const protectedResult = this.applyFatalProtection(result.updatedPlayer, stats.relics || [], total, logs, stats.activeSynergies || []);
        logs.push({ type: ENEMY_ACTION_LOG_TYPE, text: MSG.ENEMY_SUMMON_HIT(summon.name, summons, total) });
        return finishSliceTurn({
            ...result,
            updatedPlayer: protectedResult.updatedPlayer,
            damage: result.damage + total,
            isDead: protectedResult.isDead,
            logs,
            ...(guarded.prevented > 0 ? { guardPrevented: (result.guardPrevented ?? 0) + guarded.prevented } : {}),
        }, actingEnemy, stats, random);
    },

    resolveGuardCounter(player, enemy, stats) {
        const counter = enemy.mechanics?.guardCounter;
        if (!counter || (enemy.hp ?? 0) <= 0) return null;
        const logs: LootLog[] = [];
        const raw = (enemy.atk ?? 0) * counter.mult * getEnemyDebuffAtkMult(enemy) * (1 + getLongFightEnrageBonus(enemy));
        const damage = applyIncomingDamageMods(enemyHitAfterDefense(raw, stats.def), enemy, player, stats, logs);
        const protectedResult = this.applyFatalProtection(player, stats.relics || [], damage, logs, stats.activeSynergies || []);
        logs.push({ type: ENEMY_HEAVY_LOG_TYPE, text: MSG.ENEMY_GUARD_COUNTER_HIT(enemy.name, damage) });
        return {
            updatedPlayer: protectedResult.updatedPlayer,
            updatedEnemy: enemy,
            damage,
            isDead: protectedResult.isDead,
            isCrit: true,
            logs,
        };
    },

    enemyAction(player, enemy, stats, random) {
        let updatedEnemy: Monster = { ...enemy };
        let updatedPlayer: Player = { ...player };
        const logs: LootLog[] = [];
        // relics 선언을 함수 상단으로 (Phase 전환 블록에서 use-before-declaration 방지).
        const relics = stats.relics || [];

        // ── 적 상태이상 틱 처리 (#5) ──────────────────────────────────────
        // curse_amp 패시브: 무당/시간술사 직업 보너스
        const curseAmpPassive = CLASSES[player.job as string]?.skills?.find((s) => s.passive && s.effect === 'curse_amp');
        const curseAmpMult = curseAmpPassive ? (curseAmpPassive.val || 1) : 1;
        // 2026-11 H4: 지속 피해를 키우던 조합(죽음의 예언자 dotMult)은 셋째 박자(행동 조합)가 됐다 — 조합 배율은 1이다
        //   (`tickEnemyStatus`의 인자는 그대로 둔다).
        const activeSynergies = stats.activeSynergies || [];
        const synergyDotMult = 1;
        // 2026-09 Wave 44: 약화(실명 · 공포 · 저주 · 도발)는 틱 전 상태로 이번 행동에 적용한다 — "N턴"은
        //   영향받는 적 행동 N번이다. 틱 뒤 상태로 읽던 동안 "3턴" 공포는 공격 2번, "2턴" 연막탄은 1번만 줄였다
        //   (기절은 이미 N번 — 행동 판정에서 줄인다).
        const debuffAtkMult = getEnemyDebuffAtkMult(enemy);
        const debuffAtkLabel = getEnemyDebuffAtkLabel(enemy);
        // 2026-11 H5 충전 강타: 끊김은 이번 행동의 지속 피해 틱 전 상태로 잰다(충전 뒤 플레이어 · 반사가 준 피해만 센다).
        const chargeTurn = isChargeTurn(enemy);
        //   2026-11 H4 끊는 일격: 준 피해를 그 배율로 센다(조합이 없으면 1).
        const chargeBroken = isChargeBrokenByDamage(enemy, getChargeBreakMult(stats.activeSynergies));
        const tauntActive = isEnemyTauntActive(enemy);
        const blindActive = isEnemyBlindActive(enemy);
        // 2026-10 Wave 56: 지속 피해 유물은 틱에도 붙는다(대상별 — 죽음의 낙인은 독 · 화상만).
        const relicDotMults = {
            burn: getRelicDotMult(relics, 'burn'), poison: getRelicDotMult(relics, 'poison'),
            bleed: getRelicDotMult(relics, 'bleed'), curse: getRelicDotMult(relics, 'curse'),
        };
        const enemyTickResult = this.tickEnemyStatus(updatedEnemy, [], curseAmpMult, synergyDotMult, relicDotMults);
        // 숲 조각의 감싸기(동료가 남은 우두머리는 1 아래로 내려가지 않는다)는 적 생명이 깎이는 곳마다 건다 — 지속 피해 · 반사 · 거울 · 반격.
        updatedEnemy = holdPackLeader(enemyTickResult.updatedEnemy);
        enemyTickResult.logs.forEach((l) => logs.push(l));
        // DoT로 인해 이미 사망한 경우
        if ((updatedEnemy.hp ?? 0) <= 0) {
            return { updatedPlayer, updatedEnemy, damage: 0, isDead: false, isEnemyDead: true, logs };
        }

        // 숲 조각(2026-12-28): 이번 차례에 할 일은 예고가 이미 정했다(`null`이면 지금까지의 판정 — 숲 조각 싸움이 아니거나 보스 기믹 차례).
        //   공격하지 않는 차례(방어 자세 · 끊김 · 기절)에는 장비 회피를 굴리지 않는다 — 예고한 행동을 회피가 바꾸지 않는다.
        const sliceAct = getSliceAct(enemy);
        const sliceStunned = sliceAct !== null && (updatedEnemy.stunnedTurns || 0) > 0;
        const sliceIdle = sliceAct === 'guard' || sliceAct === 'broken' || sliceAct === 'whiffed' || sliceStunned;
        //   방어 자세가 아닌 예고는 서 있던 자세를 푼다 — 회피당한 공격도 그 행동을 한 것이다. 기절이면 행동하지 않아 그대로다.
        if (sliceAct && sliceAct !== 'guard' && !sliceStunned) updatedEnemy = { ...updatedEnemy, guarding: false };

        // cycle 226: 장비 evasion roll — 2 armors(암영 망토 / 공허의 전투 외투)의 evasion 필드가
        //   desc_stat에 '회피+N%'를 표시하지만 dispatch path 0건이던 silent dead config fix.
        //   stealth(skill) 후순위로 평가 — 은신은 명시적 발동, evasion은 passive armor 효과.
        //   cycle 222-225 silent dead config 시리즈 마지막 합류.
        //   2026-10 Wave 53: 은신은 적의 방어 자세 판정 뒤에서 실제 공격만 막는다 — 은신 중에는 여기서 장비 회피를
        //   굴리지 않고 은신 판정 뒤로 넘긴다(은신 우선 순서 유지). 은신이 아닐 때의 난수 순서는 그대로다.
        const armorEvasion = updatedPlayer.equip?.armor?.evasion || 0;
        // 2026-10 Wave 56: 그림자 망토의 첫 공격 회피도 은신처럼 방어 자세 판정 뒤에서 확정 회피한다 — 그 앞의 장비 회피는 굴리지 않는다.
        const cloakPending = Boolean(updatedPlayer.combatFlags?.cloakEvadePending)
            && relics.some((relic) => relic.effect === 'first_turn_evade');
        const stealthActive = (updatedPlayer.combatFlags?.stealthHits ?? 0) > 0 || Boolean(updatedPlayer.nextHitEvaded) || cloakPending;
        // 2026-11 B5: 장 보스 규칙 '폭풍의 눈' — 장비 회피 · 그림자 망토 · 은신이 피하지 못한다. 회피 판정 난수는 그대로 쓰고
        //   결과만 버린다(규칙 유무와 난수 소비가 같다). 은신 · 망토의 남은 횟수도 그대로 쓴다.
        const evasionSealed = isRuleEvasionSealed(updatedEnemy);
        const evadeSealedLog = () => ({ type: 'info', text: MSG.CHAPTER_RULE_EVADE_SEALED(getChapterBossRule(updatedEnemy)?.name ?? '') });
        // 충전 차례 · 끊긴 강타는 공격이 아니라 장비 회피를 굴리지 않는다(H5).
        if (!stealthActive && !chargeTurn && !chargeBroken && !sliceIdle && armorEvasion > 0 && random() < armorEvasion) {
            if (!evasionSealed) {
                return {
                    updatedPlayer, updatedEnemy, damage: 0, isDead: false,
                    logs: [...logs, { type: 'success', mark: MARK.heroEvade, text: MSG.ARMOR_EVADE_PROC(enemy.name) }]
                };
            }
            logs.push(evadeSealedLog());
        }

        // ── Phase 전환 체크 (보스 + 엘리트 통합) ───────────────────
        // 2026-10 Wave 59: 문턱은 데이터 값 그대로이고(2페이즈 기본 50% — 이전에는 적 행동마다 40~60%를 새로 뽑았다),
        //   2페이즈를 먼저 · 3페이즈를 뒤에 적용한다 — 한 행동에 두 문턱을 함께 넘으면 3페이즈의 이름 · 패턴이 남는다(이전에는
        //   3페이즈를 먼저 적용한 뒤 2페이즈가 덮어써 "종말의 마왕"이 "분노한 마왕"의 강타 확률로 싸웠다).
        if (updatedEnemy.isBoss || updatedEnemy.isElite) {
            const hpRatio = (updatedEnemy.hp ?? 0) / Math.max(1, updatedEnemy.maxHp || (updatedEnemy.hp ?? 1));
            const relicResist = relics.find((r) => r.effect === 'status_resist')?.val || 0;
            const applyPhaseStatuses = (phase: NonNullable<Monster['phase2']>, phaseNo: number) => {
                getPhaseStatuses(phase).forEach((status) => {
                    updatedPlayer = applyBossStatus(
                        updatedPlayer,
                        status,
                        logs,
                        (label) => MSG.ENEMY_PHASE_STATUS_APPLIED(phaseNo, label),
                        { resistChance: phase.pierceResist ? 0 : relicResist, random, rulePierce: isRuleResistPierced(updatedEnemy) },
                    );
                });
            };

            if (updatedEnemy.phase2 && !updatedEnemy.phase2Triggered
                && hpRatio <= getPhase2Threshold(updatedEnemy, BALANCE.BOSS_PHASE2_THRESHOLD)) {
                const p2 = updatedEnemy.phase2;
                updatedEnemy = {
                    ...updatedEnemy,
                    name: p2.name,
                    atk: Math.floor((updatedEnemy.atk ?? 0) * (1 + (p2.atkBonus ?? 0))),
                    pattern: { ...(updatedEnemy.pattern || { guardChance: 0.2, heavyChance: 0.2 }), ...p2.pattern },
                    phase2Triggered: true,
                };
                logs.push({ type: 'warning', text: `⚡ ${p2.log}` });
                // Wave 59 "망자 소환" — 2페이즈 전환 때 깨어나 다음 행동부터 함께 친다.
                const summon = updatedEnemy.mechanics?.summon;
                if (summon) {
                    updatedEnemy = { ...updatedEnemy, summons: summon.count };
                    logs.push({ type: 'critical', text: MSG.ENEMY_SUMMON(updatedEnemy.name, summon.name, summon.count) });
                }
                applyPhaseStatuses(p2, 2);
            }

            // Phase 3 (원시의 신 등 3페이즈 보스, 기본 문턱 25%)
            if (updatedEnemy.phase3 && !updatedEnemy.phase3Triggered && hpRatio <= getPhase3Threshold(updatedEnemy)) {
                const p3 = updatedEnemy.phase3;
                updatedEnemy = {
                    ...updatedEnemy,
                    name: p3.name,
                    atk: Math.floor((updatedEnemy.atk ?? 0) * (1 + (p3.atkBonus ?? 0))),
                    // cycle 228: 8 phase3 bosses(종말의 마왕 / 절대 공허 등)의 defBonus 10-40을
                    //   적용. 기존엔 atkBonus만 적용되어 phase3 'last stand' 강화 의도 미반영.
                    //   silent dead config 시리즈 7번째.
                    def: ((updatedEnemy.def ?? 0) as number) + ((p3.defBonus ?? 0) as number),
                    pattern: { ...(updatedEnemy.pattern || { guardChance: 0.2, heavyChance: 0.2 }), ...p3.pattern },
                    phase3Triggered: true,
                };
                logs.push({ type: 'critical', text: `💀 ${p3.log}` });
                applyPhaseStatuses(p3, 3);
            }
        }

        const charge = updatedEnemy.mechanics?.charge;
        // H4 추격의 창은 기절로 넘긴 행동 하나 뒤까지다 — 실제로 행동하는 차례가 지운다.
        if (updatedEnemy.pursuitOpen && !((updatedEnemy.stunnedTurns || 0) > 0)) {
            const { pursuitOpen: _closed, ...awake } = updatedEnemy;
            updatedEnemy = awake;
        }
        if ((updatedEnemy.stunnedTurns || 0) > 0) {
            updatedEnemy.stunnedTurns! -= 1;
            // H4 공허의 용(추격): 기절로 넘긴 행동 다음의 내 피해 행동이 추격이다 — 1턴 기절은 이 차례에 다 쓰여서
            //   `stunnedTurns`만 보면 기절 기술 → 큰 기술 순서가 한 번도 추격이 되지 않았다(자연 플레이 측정).
            if (getBehaviorCombo(stats.activeSynergies, 'void_pursuit')?.pursuitCrit) updatedEnemy.pursuitOpen = true;
            // H5: 모은 강타는 기절로 끊긴다 — 기절 차례가 그 강타 차례를 쓴다.
            const stunBreak = Boolean(charge && updatedEnemy.chargeArmed);
            if (stunBreak) updatedEnemy = clearCharge(updatedEnemy);
            return {
                updatedPlayer,
                updatedEnemy,
                damage: 0,
                isDead: false,
                logs: [
                    ...logs,
                    ...(stunBreak && charge ? [{ type: 'success', mark: MARK.chargeBreak, text: MSG.BOSS_CHARGE_BROKEN(updatedEnemy.name, charge.name) }] : []),
                    { type: ENEMY_ACTION_LOG_TYPE, text: MSG.COMBAT_ENEMY_STUNNED(enemy.name) },
                ],
                ...(enemy.slice ? { idled: true } : {}),
            };
        }

        // H5: 충전과 강타 사이에 끊는 피해를 받았으면 강타가 사라진다 — 이 행동은 그것으로 끝난다(행동 판정 난수는 한 번 쓴다).
        if (charge && chargeBroken) {
            random();
            // H4 끊는 일격: 끊긴 보스는 다음 행동도 기절한다.
            const breakStun = getBreakStunTurns(stats.activeSynergies);
            const broken = clearCharge(updatedEnemy);
            return {
                updatedPlayer,
                updatedEnemy: breakStun > 0 ? { ...broken, stunnedTurns: Math.max(broken.stunnedTurns ?? 0, breakStun) } : broken,
                damage: 0,
                isDead: false,
                logs: [
                    ...logs,
                    { type: 'success', mark: MARK.chargeBreak, text: MSG.BOSS_CHARGE_BROKEN(updatedEnemy.name, charge.name) },
                    ...(breakStun > 0 ? [{ type: 'event', mark: MARK.heroRelic, text: MSG.BEHAVIOR_COMBO_BREAK_STUN(getBehaviorComboLabel(stats.activeSynergies, 'break_strike'), updatedEnemy.name) }] : []),
                ],
                ...(enemy.slice ? { idled: true } : {}),
            };
        }

        // H5: 충전 차례 — 공격하지 않고 힘을 모은다. 다음 행동(강타)의 예상 피해는 실제 엔진을 고정 굴림으로 부른 값이다.
        if (charge && chargeTurn) {
            random();
            const armed: Monster = { ...updatedEnemy, guarding: false, chargeArmed: true, chargeHpMark: updatedEnemy.hp ?? 0 };
            //   이번 차례의 막기 자세는 다음 행동을 막지 않는다(막지 않았으면 같은 참조).
            const probe = this.enemyAttack(spendGuard(closeStaggerEase(updatedPlayer)), armed, stats, () => BALANCE.ENEMY_THREAT_PROBE_ROLL);
            const hit = Math.max(0, Math.floor(Number(probe.damage) || 0));
            const pct = Math.ceil((hit / Math.max(1, stats.maxHp || updatedPlayer.maxHp || 1)) * 100);
            return {
                updatedPlayer,
                updatedEnemy: armed,
                damage: 0,
                isDead: false,
                logs: [...logs, { type: 'warning', text: MSG.BOSS_CHARGE_START(updatedEnemy.name, charge.name, hit, pct) }],
            };
        }

        // 숲 조각: 끊긴 강타의 차례는 빈다(끊을 때 이미 알렸다).
        //   조합 '공허의 용' — 끊겼거나 헛돈 차례 다음의 내 피해 행동도 추격이다(기절로 넘긴 차례와 같은 표시).
        const openPursuit = (foe: Monster): Monster => (getBehaviorCombo(stats.activeSynergies, 'void_pursuit')?.pursuitCrit ? { ...foe, pursuitOpen: true } : foe);
        if (sliceAct === 'broken') return { updatedPlayer, updatedEnemy: openPursuit(updatedEnemy), damage: 0, isDead: false, idled: true, logs };
        // 숲 조각: 건드리지 않은 반격 자세는 헛돌고 적이 흐트러진다 — 강타를 받아 냈을 때와 같은 받아냄이다.
        if (sliceAct === 'whiffed') {
            logs.push({ type: 'success', text: MSG.SLICE_COUNTER_WHIFFED(updatedEnemy.name, BALANCE.FOREST_SLICE.STAGGER_MULT) });
            //   갈래 '빈틈 베기' — 헛돌 때마다 동료 하나가 쓰러진다.
            const slipped = hasBranchRule(updatedPlayer, enemy, 'whiff_fell') ? fellCompanion(updatedEnemy) : updatedEnemy;
            if (slipped !== updatedEnemy) logs.push({ type: 'event', text: MSG.BRANCH_RULE_FELL(MSG.ENHANCE_BRANCH_RULES.whiff_fell.name, updatedEnemy.mechanics?.summon?.name ?? '', getPackCompanions(slipped)) });
            const rewarded = rewardFelled(updatedPlayer, enemy, slipped === updatedEnemy ? 0 : 1, stats.maxHp, logs);
            return {
                updatedPlayer: gainStagger(rewarded, enemy, stats.maxHp, logs), updatedEnemy: openPursuit(slipped), damage: 0, isDead: false,
                counterWhiffed: true, idled: true, logs,
            };
        }
        const countering = sliceAct === 'counter';

        // taunt: 적이 반드시 강타만 사용 (#5) — 숲 조각에서는 이미 예고한 행동을 바꾸지 않고 다음 예고부터 듣는다(`planNextIntent`).
        const effectivePattern = sliceAct ? getSliceActPattern(sliceAct) : tauntActive
            ? { guardChance: 0, heavyChance: 1.0 }
            : (updatedEnemy.pattern || { guardChance: 0.2, heavyChance: 0.2 });

        const pattern = effectivePattern;
        const mechanics = updatedEnemy.mechanics;
        // 2026-10 Wave 59 "브레스" — `every`번째 행동은 방어 판정 없이 브레스다(행동 판정 난수는 그대로 1번 쓴다).
        const breathTurn = isBreathAction(updatedEnemy);
        // 2026-11 H5: 모은 강타 차례 — 브레스처럼 방어 판정이 없다. 회피 · 은신 · 실명으로 빗나가도 모은 힘은 쓴 것이다.
        const releaseTurn = Boolean(charge && updatedEnemy.chargeArmed);
        if (releaseTurn) updatedEnemy = clearCharge(updatedEnemy);
        const roll = random();
        if (!breathTurn && !releaseTurn && roll < pattern.guardChance) {
            let guardEnemy: Monster = { ...updatedEnemy, guarding: true };
            const guardLogs: LootLog[] = [...logs, {
                type: ENEMY_ACTION_LOG_TYPE,
                // Wave 59 "강한 카운터" — 반격하는 보스는 방어 자세가 곧 반격 자세다(지금 공격하면 반격당한다).
                text: mechanics?.guardCounter
                    ? MSG.ENEMY_GUARD_COUNTER_STANCE(updatedEnemy.name)
                    : MSG.COMBAT_ENEMY_GUARD(updatedEnemy.name),
            }];
            // Wave 59 "회복 압박" — 방어 자세마다 최대 생명의 guardHeal만큼 회복한다.
            const healRatio = mechanics?.guardHeal ?? 0;
            const maxHp = guardEnemy.maxHp || guardEnemy.hp || 0;
            if (healRatio > 0 && (guardEnemy.hp ?? 0) < maxHp) {
                const before = guardEnemy.hp ?? 0;
                const healed = Math.min(maxHp, before + Math.max(1, Math.floor(maxHp * healRatio)));
                guardEnemy = { ...guardEnemy, hp: healed };
                guardLogs.push({ type: ENEMY_ACTION_LOG_TYPE, mark: MARK.enemyHeal, text: MSG.ENEMY_GUARD_HEAL(guardEnemy.name, healed - before) });
            }
            return {
                updatedPlayer,
                updatedEnemy: guardEnemy,
                damage: 0,
                isDead: false,
                logs: guardLogs,
            };
        }

        // ── 그림자 망토 (Wave 56) — 이번 전투의 첫 실제 공격을 반드시 피한다. 은신보다 먼저 쓴다(은신 횟수를 아낀다).
        if (cloakPending) {
            updatedPlayer = { ...updatedPlayer, combatFlags: { ...(updatedPlayer.combatFlags || {}), cloakEvadePending: false } };
            if (evasionSealed) logs.push(evadeSealedLog());
        }
        if (cloakPending && !evasionSealed) {
            return {
                updatedPlayer, updatedEnemy, damage: 0, isDead: false,
                logs: [...logs, { type: 'success', mark: MARK.heroEvade, text: MSG.CLOAK_EVADE_PROC(enemy.name) }]
            };
        }

        // ── 은신 회피 (Wave 53) ─────────────────────────────────────────────
        // "적 공격 N번"은 실제 공격만 센다 — 기절 · 방어 자세 턴은 은신을 쓰지 않는다(이전에는 그 턴에도 회피가
        //   소진됐다). 첫 공격은 반드시 피하고, 그 뒤는 `stealthChance` 확률이다(1이면 난수를 쓰지 않는다).
        const playerFlags = updatedPlayer.combatFlags || {};
        //   B5: 망토가 막힌 공격은 은신을 함께 쓰지 않는다(규칙이 없으면 망토가 이 공격을 받았다).
        if (!cloakPending && (playerFlags.stealthHits ?? 0) > 0) {
            const chance = playerFlags.stealthChance ?? 1;
            const evaded = playerFlags.stealthFirstPending !== false || chance >= 1 || random() < chance;
            updatedPlayer = {
                ...updatedPlayer,
                combatFlags: { ...playerFlags, stealthHits: (playerFlags.stealthHits ?? 0) - 1, stealthFirstPending: false },
            };
            if (evaded && !evasionSealed) {
                return {
                    updatedPlayer, updatedEnemy, damage: 0, isDead: false,
                    logs: [...logs, { type: 'success', mark: MARK.heroEvade, text: MSG.STEALTH_EVADE_PROC(enemy.name) }]
                };
            }
            if (evaded) {
                logs.push(evadeSealedLog());
            } else {
                logs.push({ type: 'warning', text: MSG.STEALTH_EVADE_MISS(enemy.name) });
                // 은신이 들킨 공격에도 장비 회피는 그대로 기회가 있다(은신 → 장비 순서).
                if (armorEvasion > 0 && random() < armorEvasion) {
                    if (!evasionSealed) {
                        return {
                            updatedPlayer, updatedEnemy, damage: 0, isDead: false,
                            logs: [...logs, { type: 'success', mark: MARK.heroEvade, text: MSG.ARMOR_EVADE_PROC(enemy.name) }]
                        };
                    }
                    logs.push(evadeSealedLog());
                }
            }
        } else if (!cloakPending && updatedPlayer.nextHitEvaded) {
            // 이전 저장(Wave 53 전)의 1회 회피 표시 — 새로 세우는 곳은 없다.
            updatedPlayer = { ...updatedPlayer, nextHitEvaded: false };
            if (evasionSealed) {
                logs.push(evadeSealedLog());
            } else {
                return {
                    updatedPlayer, updatedEnemy, damage: 0, isDead: false,
                    logs: [...logs, { type: 'success', mark: MARK.heroEvade, text: MSG.STEALTH_EVADE_PROC(enemy.name) }]
                };
            }
        }

        // 2026-10 Wave 55: 실명은 명중률 하락이다 — 이번 공격이 BLIND_ENEMY_MISS_CHANCE 확률로 빗나간다(틱 전 상태로 판정).
        //   이전에는 공격력 ×0.65였다(기대 피해는 같다). 방어 자세 · 은신 판정 뒤라 실제 공격에만 굴린다.
        if (blindActive && random() < BALANCE.BLIND_ENEMY_MISS_CHANCE) {
            return {
                updatedPlayer, updatedEnemy, damage: 0, isDead: false,
                logs: [...logs, { type: 'success', mark: MARK.heroEvade, text: MSG.ENEMY_BLIND_MISS(enemy.name) }]
            };
        }

        const heavy = breathTurn || releaseTurn || roll < pattern.guardChance + pattern.heavyChance;
        // 충전 강타(브레스가 아닌 강타)는 두 행동 몫이라 배율이 기대 배율 × 2이고 방어력도 두 번 받는다(`getChargeReleaseMult`).
        const chargeRelease = releaseTurn && !breathTurn;
        let mult = breathTurn ? (mechanics?.breath?.mult ?? BALANCE.ENEMY_HEAVY_HIT_MULT)
            : chargeRelease ? getChargeReleaseMult(pattern)
                : countering ? BALANCE.FOREST_SLICE.COUNTER_MULT
                    : heavy ? BALANCE.ENEMY_HEAVY_HIT_MULT : 1;
        const critBlockRelic = relics.find((relic) => relic.effect === 'crit_block');
        if (heavy && critBlockRelic && random() < critBlockRelic.val) {
            mult = 1;
            logs.push({ type: 'event', mark: MARK.heroResist, text: MSG.CRIT_BLOCK_PROC });
        }
        const heavyResolved = heavy && mult > 1;

        // 유물: 가시 갑옷 (reflect) — 피격 시 적에게 반사
        const reflectRelic = relics.find((r) => r.effect === 'reflect');
        // cycle 156: 시너지 'absolute_reflect' — 반사율 50%, 스턴 25% 확률. effect-name primary + bonus.reflect fallback.
        const absoluteReflectSyn = activeSynergies.find((s) =>
            s.bonus.effect === 'absolute_reflect' || s.bonus.reflect);
        const reflectMult = absoluteReflectSyn ? (absoluteReflectSyn.bonus.reflect || 0.3) : (reflectRelic ? reflectRelic.val : 0);
        const reflectDmg = (reflectRelic || absoluteReflectSyn) ? Math.floor(stats.def * reflectMult) : 0;
        const enemyHpAfterReflect = reflectDmg > 0 ? Math.max(0, (updatedEnemy.hp ?? 0) - reflectDmg) : (updatedEnemy.hp ?? 0);
        if (reflectDmg > 0) {
            updatedEnemy = holdPackLeader({ ...updatedEnemy, hp: enemyHpAfterReflect });
            logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.REFLECT_DAMAGE_PROC(reflectDmg) });
            // 스턴 확률
            if (absoluteReflectSyn && random() < (absoluteReflectSyn.bonus.stunOnReflect || 0)) {
                updatedEnemy = { ...updatedEnemy, stunnedTurns: Math.max(updatedEnemy.stunnedTurns ?? 0, 1) };
                logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.ABSOLUTE_REFLECT_STUN_PROC });
            }
        }

        // blind / fear / curse에 의한 적 공격력 감소 (#5) — 이번 행동 시작 때 걸려 있던 약화 중 가장 강한 것.
        const enemyAtkMult = debuffAtkMult;
        // 2026-10 Wave 59 "장기전은 손해" — afterActions번째 행동 뒤로 행동마다 공격력이 오른다(시작할 때와 상한에 닿을 때 알린다).
        const enrageBonus = getLongFightEnrageBonus(updatedEnemy);
        if (enrageBonus > 0) {
            const previousBonus = getLongFightEnrageBonus({ ...updatedEnemy, actionCount: (updatedEnemy.actionCount ?? 1) - 1 });
            const enrageMax = mechanics?.longFightEnrage?.max ?? enrageBonus;
            if (previousBonus === 0 || (enrageBonus >= enrageMax && previousBonus < enrageMax)) {
                logs.push({ type: 'warning', text: MSG.ENEMY_LONG_FIGHT_ENRAGE(updatedEnemy.name, Math.round(enrageBonus * 100)) });
            }
        }
        const rawEnemyAtk = (updatedEnemy.atk ?? 0) * mult * enemyAtkMult * (1 + enrageBonus);
        // 최소 피해량: 원래 공격력의 10% (DEF 스택으로 완전 무효화 방지, 고DEF 빌드 보상)
        let enemyDmg = enemyHitAfterDefense(rawEnemyAtk, chargeRelease ? stats.def * 2 : stats.def);
        if (enemyAtkMult < 1 && debuffAtkLabel) {
            logs.push({ type: 'info', text: MSG.ENEMY_ATK_REDUCED_STATUS(MSG.DOT_LABELS[debuffAtkLabel], updatedEnemy.name) });
        }

        // 원소 저항 장비 → 저주 → 조합의 대가(Wave 59에 보스 반격 · 소환 공격과 같은 함수로 묶었다 — 순서 · 로그는 그대로).
        enemyDmg = applyIncomingDamageMods(enemyDmg, updatedEnemy, updatedPlayer, stats, logs);

        // cycle 162: 'titan' 유물 (타이탄의 허리띠) — val.critReduce 0.5 받는 치명타 피해 감소.
        //   cycle 149에서 hp 보너스만 적용했고 critReduce는 별도 사이클로 미뤘던 잔존.
        //   heavyResolved (heavy attack — boss/enemy의 강타) 상황을 enemy crit으로 해석.
        if (heavyResolved) {
            const titanRelic = relics.find((r) => r.effect === 'titan');
            const reduce = titanRelic?.val?.critReduce || 0;
            if (reduce > 0) {
                const before = enemyDmg;
                enemyDmg = Math.max(1, Math.floor(enemyDmg * (1 - reduce)));
                const pct = Math.round(reduce * 100);
                logs.push({ type: 'success', mark: MARK.heroResist, text: MSG.TITAN_CRIT_REDUCE_PROC(pct, before, enemyDmg) });
            }
        }

        // 숲 조각의 막기 — 다른 보정을 모두 마친 한 방을 줄인다. 뒤의 거울 반사 · 치명상 판정은 실제로 받은 피해를 읽는다.
        const guarded = guardDamage(updatedPlayer, enemyDmg);
        enemyDmg = guarded.damage;

        // 2026-09 N3: `pattern.statusEffect` + `pattern.statusChance` 분기 제거 — MONSTERS의
        //   pattern 187개 중 두 키를 정의한 것이 0개라 한 번도 실행되지 않았다(조건이
        //   `updatedEnemy.pattern?.statusEffect`에서 단락되어 random()도 소비하지 않았으므로
        //   시드 스트림에도 영향 없음). 일반 적의 상태이상 부여는 아래 statusOnHit 경로가
        //   유일한 살아 있는 구현이다.

        // 2026-10 Wave 56: 운명의 거울 "받은 피해의 30%를 적에게" — 이전에는 읽는 곳이 없었다(치명타 확률만 동작).
        //   절대 반사 조합(거울 + 가시 갑옷)의 "반사 피해 50%"는 두 반사 모두의 비율이다. 난수를 쓰지 않는다.
        const mirrorRelic = relics.find((r) => r.effect === 'reflect_crit');
        if (mirrorRelic && enemyDmg > 0 && (updatedEnemy.hp ?? 0) > 0) {
            const mirrorRatio = absoluteReflectSyn ? (absoluteReflectSyn.bonus.reflect || mirrorRelic.val.reflect) : mirrorRelic.val.reflect;
            const mirrorDmg = Math.floor(enemyDmg * mirrorRatio);
            if (mirrorDmg > 0) {
                updatedEnemy = holdPackLeader({ ...updatedEnemy, hp: Math.max(0, (updatedEnemy.hp ?? 0) - mirrorDmg) });
                logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.MIRROR_REFLECT_PROC(mirrorDmg) });
            }
        }

        const protectedResult = this.applyFatalProtection(updatedPlayer, relics, enemyDmg, logs, activeSynergies);
        // 받아냄 — 몸에 닿은 강타를 막았을 때만이다(피한 강타 · 빗나간 강타는 막은 것이 아니다).
        const guardedHeavy = heavy && !protectedResult.isDead && isGuardRaised(updatedPlayer);
        if (guardedHeavy) {
            logs.push({ type: 'success', text: MSG.SLICE_GUARD_HEAVY(BALANCE.FOREST_SLICE.STAGGER_MULT) });
            protectedResult.updatedPlayer = gainStagger(protectedResult.updatedPlayer, enemy, stats.maxHp, logs);
        }

        // cycle 227: monster.statusOnHit dispatch — 27 monsters define statusOnHit (poison/curse/
        //   burn/freeze) but no handler. Heavy hit + 미보유 시 status 부여 (cycle 106 phase
        //   pattern과 정합). 일반 hit은 영향 없음 (모든 hit마다 적용은 너무 강함).
        //   status_resist relic 확률로 저항.
        const enemyStatusOnHit = updatedEnemy.statusOnHit;
        if (heavyResolved && enemyStatusOnHit && !protectedResult.isDead && !isGuardClean(updatedPlayer)) {
            const resistRelic = relics.find((r) => r.effect === 'status_resist');
            const resistChance = resistRelic ? (resistRelic.val || 0) : 0;
            const currentStatus: StatusId[] = Array.isArray(protectedResult.updatedPlayer.status) ? protectedResult.updatedPlayer.status : [];
            // statusOnHit: string(Monster 실측은 StatusId 부분집합 — monsters.ts 27종은 poison/
            //   curse/burn/freeze만 정의하지만 필드 자체는 도메인을 좁히지 않는다).
            const hitStatus = enemyStatusOnHit as StatusId;
            // A1 (2026-09 감사 G1) 밸런스 가드: spawnEnemy가 statusOnHit을 전파하기 전에는
            //   이 분기가 런타임에서 한 번도 실행되지 않았다(=프로파일 필드가 사장). 전파를
            //   복구하면서 "강타 적중 = 100% 상태이상"이 되면 초반 정예 조우가 과도해진다
            //   (측정: Lv1 정예 거미떼 500회 시뮬에서 시작 물약 2개 소진 13/500 → 73/500).
            //   H1(Wave 3) 이후 플레이어 status는 BALANCE.PLAYER_STATUS_DURATION_TURNS 턴 뒤
            //   tickCombatState에서 해제되므로 누적 부담이 유한하다. 그래도 강타마다 100%는
            //   과하므로 BALANCE.MONSTER_STATUS_ON_HIT_CHANCE로 발동 확률을 게이팅한다.
            //   저항 유물(status_resist)은 발동 이후 단계 그대로.
            if (!currentStatus.includes(hitStatus) && random() < BALANCE.MONSTER_STATUS_ON_HIT_CHANCE) {
                if (random() >= resistChance || isRuleResistPierced(updatedEnemy)) {
                    const statusLabels = MSG.DOT_LABELS;
                    protectedResult.updatedPlayer = {
                        ...protectedResult.updatedPlayer,
                        status: [...currentStatus, hitStatus],
                    };
                    logs.push({
                        type: 'warning',
                        text: MSG.ENEMY_HEAVY_STATUS_ON_HIT(updatedEnemy.name, (statusLabels as Record<string, string>)[enemyStatusOnHit] || enemyStatusOnHit),
                    });
                } else {
                    logs.push({ type: 'success', mark: MARK.heroResist, text: MSG.ANCIENT_SEAL_RESIST });
                }
            }
        }

        // 2026-10 Wave 59: 보스의 2페이즈 강타가 거는 상태("누적 · 연속 기절 · 제어")와 브레스의 상태.
        const pierced = isResistPierced(updatedEnemy);
        const relicResistChance = pierced ? 0 : (relics.find((r) => r.effect === 'status_resist')?.val || 0);
        const heavyStatus = getActiveHeavyStatus(updatedEnemy);
        if (heavyResolved && heavyStatus && !protectedResult.isDead
            && (heavyStatus.chance >= 1 || random() < heavyStatus.chance)) {
            protectedResult.updatedPlayer = applyBossStatus(
                protectedResult.updatedPlayer,
                heavyStatus.status,
                logs,
                (label) => MSG.ENEMY_HEAVY_STATUS_ON_HIT(updatedEnemy.name, label),
                { resistChance: relicResistChance, maxStacks: heavyStatus.maxStacks, random, rulePierce: isRuleResistPierced(updatedEnemy) },
            );
        }
        const breathStatus = breathTurn ? mechanics?.breath?.status : undefined;
        if (breathStatus && !protectedResult.isDead) {
            protectedResult.updatedPlayer = applyBossStatus(
                protectedResult.updatedPlayer,
                breathStatus,
                logs,
                (label) => MSG.ENEMY_HEAVY_STATUS_ON_HIT(updatedEnemy.name, label),
                { resistChance: relicResistChance, random, rulePierce: isRuleResistPierced(updatedEnemy) },
            );
        }

        // cycle 172: 'counter' (반격 자세) 스킬 — 피격 시 buff.counterChance 확률로 적에게 반격 추가타.
        //   tempBuff에 counterChance 필드가 있고 turn > 0이며 player가 살아있고 적도 살아있을 때만.
        let finalEnemy: Monster = { ...updatedEnemy, guarding: false };
        const playerBuff = protectedResult.updatedPlayer.tempBuff;
        if ((playerBuff?.counterChance ?? 0) > 0 && (playerBuff?.turn ?? 0) > 0
            && !protectedResult.isDead
            && (finalEnemy.hp ?? 0) > 0
            && random() < (playerBuff?.counterChance ?? 0)) {
            const counterDmg = Math.max(1, Math.floor(stats.atk));
            finalEnemy = holdPackLeader({ ...finalEnemy, hp: Math.max(0, (finalEnemy.hp ?? 0) - counterDmg) });
            // playerBuff는 위 조건(counterChance > 0)이 참일 때만 여기 도달 — 실존 보장.
            logs.push({ type: 'event', text: MSG.PLAYER_COUNTER_PROC(String(playerBuff!.name), finalEnemy.name, counterDmg) });
        }

        return {
            updatedPlayer: protectedResult.updatedPlayer,
            updatedEnemy: finalEnemy,
            damage: enemyDmg,
            isDead: protectedResult.isDead,
            isEnemyDead: !protectedResult.isDead && (finalEnemy.hp ?? 0) <= 0,
            isCrit: heavyResolved,
            ...(guarded.prevented > 0 ? { guardPrevented: guarded.prevented } : {}),
            ...(guardedHeavy ? { guardedHeavy } : {}),
            ...(countering ? { countered: true } : {}),
            logs: [...logs, {
                type: heavyResolved || breathTurn || chargeRelease || countering ? ENEMY_HEAVY_LOG_TYPE : ENEMY_ACTION_LOG_TYPE,
                text: breathTurn
                    ? MSG.ENEMY_BREATH_HIT(updatedEnemy.name, enemyDmg)
                    : chargeRelease && charge
                        ? MSG.BOSS_CHARGE_RELEASE_HIT(updatedEnemy.name, charge.name, enemyDmg)
                    : countering
                        ? MSG.SLICE_COUNTER_HIT(updatedEnemy.name, enemyDmg)
                    : heavyResolved
                        ? MSG.COMBAT_ENEMY_HEAVY_HIT(updatedEnemy.name, enemyDmg, random)
                        : MSG.COMBAT_ENEMY_HIT(updatedEnemy.name, enemyDmg, random)
            }]
        };
    },

    attemptEscape(enemy: Monster, stats: FullStats, rng?: () => number) {
        const random = typeof rng === 'function' ? rng : Math.random;
        // 2026-10 Wave 87 (소유자 결정 (c)): 토벌 의뢰 우두머리는 쫓지 않는다 — 도주는 언제나 성공하고 기척은 남는다(다시 맞설 수 있다).
        //   난수는 다른 적과 같이 한 번 쓴다(전투 시드 스트림을 밀지 않는다).
        const roll = random();
        if (enemy.huntChampion) {
            return { success: true, logs: [{ type: 'info', text: MSG.ESCAPE_SUCCESS }, { type: 'event', text: MSG.HUNT_CHAMPION_ESCAPE }] };
        }
        // 2026-12-28 숲 조각의 꼭대기 지킴이도 뒤쫓지 않는다(FOREST_SLICE_SPEC §6-3) — 굴림은 위와 같이 한 번 쓴다.
        if (enemy.climbGuardian) {
            return { success: true, logs: [{ type: 'info', text: MSG.ESCAPE_SUCCESS }, { type: 'event', text: MSG.SLICE_GUARDIAN_ESCAPE }] };
        }
        // 2026-12-31 소유자 결정: 미믹도 뒤쫓지 않는다 — 상자는 비고(`getFieldMimicFleeLogs`가 그 줄을 남긴다) 굴림은 위와 같이 한 번 쓴다.
        if (enemy.fieldMimic) {
            return { success: true, logs: [{ type: 'info', text: MSG.ESCAPE_SUCCESS }] };
        }
        const success = roll > BALANCE.ESCAPE_CHANCE;
        if (success) {
            return { success: true, logs: [{ type: 'info', text: MSG.ESCAPE_SUCCESS }] };
        }

        // Wave 50: 도주 실패 피해도 적에게 받는 피해다 — 조합의 대가(받는 피해 증가)를 같이 받는다.
        //   Wave 57: 같은 이유로 원소 저항 장비도 적용한다.
        const resistMult = isResistPierced(enemy) || isRuleResistPierced(enemy) ? 1 : getEquipmentResistMult(stats.elementResists, getEnemyAttackElement(enemy));
        const enemyDmg = Math.max(1, Math.floor(Math.max(1, (enemy.atk ?? 0) - stats.def) * (stats.damageTakenMult ?? 1) * resistMult));
        return {
            success: false,
            damage: enemyDmg,
            logs: [
                { type: 'error', text: MSG.ESCAPE_FAIL },
                { type: ENEMY_ACTION_LOG_TYPE, text: MSG.ESCAPE_FAIL_DMG(enemy.name, enemyDmg) }
            ]
        };
    },

    /**
     * 적의 다음 행동을 예측하여 텔레그래프 메시지를 반환합니다.
     * CombatPanel에서 UI 경고 표시에 사용.
     */
    predictEnemyNextAction(enemy: Monster, breakMult = 1) {
        if (!enemy || (enemy.hp ?? 0) <= 0) return null;
        if ((enemy.stunnedTurns || 0) > 0) return { type: 'stunned', label: MSG.ENEMY_TELEGRAPH_STUNNED, color: 'blue' };

        // 2026-11 H5: 모은 강타가 다음 행동이다 — 이미 끊는 피해를 받았으면 그 행동은 사라진다(행동 판정과 같은 식). 페이즈 임박보다 앞선다.
        const charge = enemy.mechanics?.charge;
        if (charge && enemy.chargeArmed) {
            return isChargeBrokenByDamage(enemy, breakMult)
                ? { type: 'charge_broken', label: MSG.ENEMY_TELEGRAPH_CHARGE_BROKEN(charge.name), color: 'blue' }
                : {
                    type: 'charge',
                    // 끊기까지 남은 피해 — 규칙 정보와 정확한 숫자만이다(권하지 않는다, Wave 88).
                    label: MSG.ENEMY_TELEGRAPH_CHARGE(charge.name, getChargeBreakRemaining(enemy, breakMult)),
                    color: 'red',
                };
        }

        // 보스 페이즈 전환 임박 — 문턱 + 10% 안이면 알린다. 다음 행동이 두 문턱을 함께 넘으면(또는 이미 2페이즈면) 3페이즈를 알린다
        //   (Wave 59: 이전에는 3페이즈 문턱에서도 2페이즈 값을 보였는데 다음 행동은 3페이즈 값으로 굴렀다).
        const hpRatio = (enemy.hp ?? 0) / Math.max(1, enemy.maxHp || (enemy.hp ?? 1));
        const phase2Pending = Boolean(enemy.phase2 && !enemy.phase2Triggered);
        const phase3Pending = Boolean(enemy.phase3 && !enemy.phase3Triggered);
        const phase3Threshold = getPhase3Threshold(enemy);
        if (enemy.isBoss && phase3Pending && hpRatio <= phase3Threshold + 0.1 && (!phase2Pending || hpRatio <= phase3Threshold)) {
            return { type: 'phase3_imminent', label: MSG.ENEMY_TELEGRAPH_PHASE3_IMMINENT(enemy.phase3?.name), color: 'purple' };
        }
        if (enemy.isBoss && phase2Pending && hpRatio <= getPhase2Threshold(enemy, BALANCE.BOSS_PHASE2_THRESHOLD) + 0.1) {
            return { type: 'phase2_imminent', label: MSG.ENEMY_TELEGRAPH_PHASE2_IMMINENT(enemy.phase2?.name), color: 'purple' };
        }

        // H5: 다음 행동이 충전 차례면 공격하지 않는다는 것을 알린다.
        if (charge && isChargeTurnNext(enemy)) return { type: 'charge_start', label: MSG.ENEMY_TELEGRAPH_CHARGE_START(charge.name), color: 'orange' };

        // Wave 59: 다음 행동이 브레스면 브레스를 알린다(행동 판정과 같은 `isBreathNext`).
        if (isBreathNext(enemy)) return { type: 'breath', label: MSG.ENEMY_TELEGRAPH_BREATH, color: 'red' };

        // 숲 조각: 다음 행동은 이미 정해져 있다 — 확률 대신 그 행동을 말한다(행동 판정과 같은 `enemy.slice`).
        const declared = getSliceTelegraph(enemy, breakMult);
        if (declared) return declared;

        const pattern = isEnemyTauntActive(enemy)
            ? { guardChance: 0, heavyChance: 1.0 }
            : (enemy.pattern || { guardChance: 0.2, heavyChance: 0.2 });

        // 알릴 만한 행동(방어 ≥30% · 맹공 ≥25%) 가운데 확률이 높은 쪽을 예측한다 — 같으면 맹공.
        // slice 20: heavy 텔레그래프 라벨 '강타' → '맹공' — 플레이어 시작 스킬
        //   '강타'와 같은 화면에서 명칭이 충돌해 적 의도를 내 스킬 확률로 오독하던 문제.
        //   적 heavy hit 로그("맹렬하게 공격합니다")와 용어 통일.
        // 2026-10 Wave 59: 이전에는 방어(≥30%)를 맹공(25~40%)보다 먼저 봐서 방어 32% · 맹공 35%인 스핑크스가 "방어 가능 (32%)"였다.
        const guardPct = Math.round(pattern.guardChance * 100);
        const heavyPct = Math.round(pattern.heavyChance * 100);
        const guardLabel = pattern.guardChance >= 0.5 ? MSG.ENEMY_TELEGRAPH_GUARD_HIGH(guardPct)
            : pattern.guardChance >= 0.3 ? MSG.ENEMY_TELEGRAPH_GUARD_MED(guardPct) : null;
        const heavyTelegraph = pattern.heavyChance >= 0.4 ? { label: MSG.ENEMY_TELEGRAPH_HEAVY_HIGH(heavyPct), color: 'red' }
            : pattern.heavyChance >= 0.25 ? { label: MSG.ENEMY_TELEGRAPH_HEAVY_MED(heavyPct), color: 'orange' } : null;
        if (heavyTelegraph && (!guardLabel || pattern.heavyChance >= pattern.guardChance)) {
            return { type: 'heavy', label: heavyTelegraph.label, color: heavyTelegraph.color };
        }
        if (guardLabel) return { type: 'guard', label: guardLabel, color: 'blue' };
        return { type: 'normal', label: MSG.ENEMY_TELEGRAPH_NORMAL, color: 'gray' };
    },
};
