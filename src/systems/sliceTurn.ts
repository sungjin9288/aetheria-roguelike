import { BALANCE } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import type { Monster, Player, RelicSynergy, SliceActionKind } from '../types/index.js';
import type { LootLog } from './CombatEngine.loot.js';
import { getClimbBlessingName, hasClimbBlessing } from './climbBlessing.js';
import {
    advanceSliceIntent, fellCompanion, getPackCompanions, holdPackLeader, isSliceCounterDeclared, isSliceHeavyBroken, isSliceMechanicTurn, withCounterProvoked,
} from './forestSlice.js';
import { markEnemyTurn, markSliceAction, settleRout, withLostTurn } from './blessingTurn.js';
import { aidByCompanion } from './companionAid.js';
import { hasMealInFight } from './townMeal.js';
import { TIMED_GUARD_TEXT } from '../data/timedGuardText.js';
import { getTimedGuardMult, type GuardTiming } from './timedGuard.js';
import { TOWN_MEALS } from '../data/townLife.js';
import { gainStagger, hasBranchRule, rewardFelled } from './branchRules.js';
import { armRhythmByGuard, countPlainBeat, getBehaviorComboLabel, getBreakStunTurns, getChargeBreakMult } from './relicBehaviorCombos.js';
import { endGuardStreak, getGuardMpGain, getGuardStreak, getTurnBlock, isGuardRaised, raiseGuard } from './sliceGuard.js';

/**
 * 숲 조각 싸움 한 차례의 정리(2026-12-28, FOREST_SLICE_SPEC §3 ~ §6) — 막기 행동, 내 행동 뒤의 끊기 · 자세 무너뜨리기, 적 차례 뒤의
 * 막기 정산 · 다음 예고. 턴 해석기(`combatActionTurn` · `combatItemTurn`)와 엔진(`enemyAttack`)이 부른다. 숲 조각 싸움이 아니면
 * 부르지 않거나(해석기) 받은 값을 그대로 돌려준다. 실효 최대 기력은 엔진이 계산해 넘긴다.
 */

const RULES = BALANCE.FOREST_SLICE;

export interface GuardActionResult {
    success: true;
    updatedPlayer: Player;
    updatedEnemy: Monster;
    logs: LootLog[];
    isCrit: false;
    isVictory: false;
}

/** 막기 — 빙결 · 기절이면 다른 행동처럼 차례를 잃는다. 실명 · 공포는 막기를 흐트러뜨리지 않는다(난수가 없다). */
export const resolveGuardAction = (player: Player, enemy: Monster, effectiveMaxMp: number, synergies: readonly RelicSynergy[] = [], timing: GuardTiming | null = null): GuardActionResult => {
    const outcome = { success: true, updatedEnemy: enemy, isCrit: false, isVictory: false } as const;
    const status = Array.isArray(player.status) ? player.status : [];
    const blocking = getTurnBlock(player);
    if (blocking) {
        return {
            ...outcome,
            updatedPlayer: endGuardStreak({ ...player, status: status.filter((s) => s !== blocking) }),
            logs: [{ type: 'warning', text: MSG.PLAYER_STATUS_SKIP(blocking) }],
        };
    }
    const streak = getGuardStreak(player);
    const mp = player.mp ?? 0;
    const nextMp = Math.max(mp, Math.min(effectiveMaxMp, mp + getGuardMpGain(streak, effectiveMaxMp)));
    const logs: LootLog[] = [{ type: 'combat', text: streak > 0 ? MSG.SLICE_GUARD_STANCE_REPEAT : MSG.SLICE_GUARD_STANCE(nextMp - mp) }];
    if (timing) logs.push({ type: 'success', text: TIMED_GUARD_TEXT.LOG[timing] });
    const raised = armRhythmByGuard({ ...raiseGuard(player, timing ? getTimedGuardMult(player, timing) : undefined), mp: nextMp }, synergies);
    return { ...outcome, updatedPlayer: raised, logs };
};

/** 반격 자세 앞에서 피해를 줬으면 건드린 것이다 — 그 행동으로 기절했으면 되받아치지 못한다. */
const provokeCounter = (before: Monster, after: Monster, dealt: number): Monster => (
    dealt > 0 && isSliceCounterDeclared(before) && !((after.stunnedTurns ?? 0) > 0) ? withCounterProvoked(after) : after
);

/** 싸움의 첫 행동이 지나갔다고 적는다(축복 '먼저 베기'). */
const openFight = (enemy: Monster): Monster => (
    enemy.slice && !enemy.slice.opened ? { ...enemy, slice: { ...enemy.slice, opened: true } } : enemy
);

/** 축복 '자세 무너뜨리기' — 방어 자세였던 적이 피해를 받았으면 다음 행동을 잃는다(기절과 같은 칸을 쓴다). 받아냄은 `settleSliceAction`이 준다. */
const toppleGuard = (player: Player, before: Monster, after: Monster, dealt: number, logs: LootLog[]): Monster => {
    if (!before.guarding || dealt <= 0 || !hasClimbBlessing(player, before, 'topple')) return after;
    logs.push({ type: 'event', text: MSG.SLICE_BLESSING_TOPPLE(getClimbBlessingName('topple'), after.name) });
    return { ...after, guarding: false, stunnedTurns: Math.max(after.stunnedTurns ?? 0, 1) };
};

/** 축복 '끊는 숨' — 강타를 끊은 기력을 되찾는다(실효 최대 기력까지, 이미 넘친 기력은 줄이지 않는다). */
const applyRefill = (player: Player, effectiveMaxMp: number, logs: LootLog[]): Player => {
    const mp = player.mp ?? 0;
    const gained = Math.max(0, Math.min(effectiveMaxMp - mp, Math.floor(effectiveMaxMp * RULES.REFILL_RATIO)));
    if (gained === 0) return player;
    logs.push({ type: 'event', text: MSG.SLICE_BLESSING_REFILL(getClimbBlessingName('refill'), gained) });
    return { ...player, mp: mp + gained };
};

/** 축복이 동료 하나를 쓰러뜨린다(끊는 숨 · 돌기둥의 몸 · 몸을 낮춘 채) — 동료가 없으면 같은 참조. */
const fellByBlessing = (enemy: Monster, id: 'refill' | 'riposte' | 'brace', logs: LootLog[]): Monster => {
    const felled = fellCompanion(enemy);
    if (felled !== enemy) {
        logs.push({ type: 'event', text: MSG.SLICE_BLESSING_FELLS(getClimbBlessingName(id), enemy.mechanics?.summon?.name ?? '', getPackCompanions(felled)) });
    }
    return felled;
};

/** 한 끼 '훈제 육포' — 예고된 강타를 막아 내면 그 적이 다음 행동을 잃는다. '끊으면'이던 첫 규칙은 예고를 읽지 않고 세게 치는 사람에게도 같은 이득이었다(LIVING_LOOP_SPEC §6). 그 한 끼가 없으면 같은 참조다. */
const tireByJerky = (player: Player, enemy: Monster, guardedHeavy: boolean, logs: LootLog[]): Monster => {
    if (!guardedHeavy || !hasMealInFight(player, enemy, 'jerky')) return enemy;
    logs.push({ type: 'event', text: MSG.SLICE_BLESSING_LOSES_TURN(TOWN_MEALS.jerky.name, enemy.name) });
    return withLostTurn(enemy);
};

/** 축복 '몸을 낮춘 채' — 소모품 · 위력 없는 기술 뒤에 막기 자세를 세우고 동료 하나를 쓰러뜨린다. 이어서 막은 수도 센다. 기력은 되찾지 않는다. */
export const settleBrace = (player: Player, enemy: Monster, synergies: readonly RelicSynergy[] | undefined, logs: LootLog[]): { player: Player; enemy: Monster } => {
    logs.push({ type: 'event', text: MSG.SLICE_BLESSING_BRACE(getClimbBlessingName('brace')) });
    return { player: armRhythmByGuard(raiseGuard(player), synergies), enemy: fellByBlessing(enemy, 'brace', logs) };
};

export interface SliceActionInput {
    player: Player;
    /** 행동 앞의 적 · 뒤의 적. */
    before: Monster;
    after: Monster;
    /** 행동이 준 피해(감싸기로 막힌 몫 포함). */
    dealt: number;
    /** 한 행동 — 강타는 기술의 피해로만 끊긴다. 빙결 · 기절로 잃은 차례면 null이다. */
    kind: SliceActionKind | null;
    /** 받아냄이 실린 행동이었는가(행동 앞의 플레이어). */
    staggered: boolean;
    effectiveMaxHp: number;
    effectiveMaxMp: number;
    /** 켜진 유물 조합 — '끊는 일격'의 문턱이 읽는다. */
    synergies?: readonly RelicSynergy[];
}

export interface SliceActionResult {
    player: Player;
    enemy: Monster;
    logs: LootLog[];
    heavyBroken: boolean;
}

/** 갈래 '숨 고르기' — 방어 자세인 적 앞에서 막았으면 받아냄을 얻는다(막기 자세가 서 있는 것은 이 행동이 막기였을 때뿐이다). */
const readyByGuard = (player: Player, before: Monster, effectiveMaxHp: number, logs: LootLog[]): Player => {
    if (!before.guarding || !isGuardRaised(player) || !hasBranchRule(player, before, 'guard_ready')) return player;
    logs.push({ type: 'event', text: MSG.BRANCH_RULE_STAGGER(MSG.ENHANCE_BRANCH_RULES.guard_ready.name, RULES.STAGGER_MULT) });
    return gainStagger(player, before, effectiveMaxHp, logs);
};

/** 갈래 '무릎 꿇리기' — 받아냄이 실린 일격을 맞은 적은 다음 행동을 잃는다(기절과 같은 칸이라 예고된 강타도 끊긴다). */
const stunByStagger = (player: Player, before: Monster, after: Monster, struck: boolean, logs: LootLog[]): Monster => {
    if (!struck || !hasBranchRule(player, before, 'stagger_stun')) return after;
    logs.push({ type: 'event', text: MSG.BRANCH_RULE_STUN(MSG.ENHANCE_BRANCH_RULES.stagger_stun.name, after.name) });
    return { ...after, stunnedTurns: Math.max(after.stunnedTurns ?? 0, 1) };
};

/** 내 행동 뒤 — 자세 무너뜨리기 · 갈래의 받아냄 → 계승이 여는 축복(세 갈래 손 · 흩어지는 무리) → 반격 자세를 건드림 → 끊기(피해 · 기절) → 끊는 숨. 적이 쓰러지지 않았을 때만 부른다. */
export const settleSliceAction = (input: SliceActionInput): SliceActionResult => {
    const { player, before, after, dealt, kind, staggered, effectiveMaxHp, effectiveMaxMp, synergies = [] } = input;
    const bySkill = kind === 'skill';
    const logs: LootLog[] = [];
    const opened = openFight(after);
    const felled = toppleGuard(player, before, opened, dealt, logs);
    //   셋째 박자 — 막기와 일반 공격은 여기서 한 번만 센다(위력 기술은 엔진이 센다). 강타를 끊은 행동은 아래에서 한 박자를 더 센다.
    const counted = readyByGuard(bySkill ? player : countPlainBeat(player, synergies), before, effectiveMaxHp, logs);
    const striker = felled === opened ? counted : gainStagger(counted, before, effectiveMaxHp, logs);
    const staggerStunned = stunByStagger(player, before, felled, staggered && dealt > 0, logs);
    const marked = markSliceAction(player, before, staggerStunned, kind, dealt, logs);
    const toppled = provokeCounter(before, settleRout(player, getPackCompanions(before), marked, logs), dealt);
    if (!isSliceHeavyBroken(before, toppled, bySkill ? dealt : 0, getChargeBreakMult(synergies))) return { player: striker, enemy: toppled, logs, heavyBroken: false };
    logs.push({ type: 'success', text: MSG.SLICE_HEAVY_BROKEN(toppled.name) });
    const broken: Monster = toppled.slice ? { ...toppled, slice: { ...toppled.slice, broken: true } } : toppled;
    //   조합 '끊는 일격' — 끊긴 차례에 더해 그다음 행동도 잃고(기절은 적 차례마다 하나씩 준다) 동료 하나가 쓰러진다.
    const stun = getBreakStunTurns(synergies);
    const struck: Monster = stun > 0 ? { ...fellCompanion(broken), stunnedTurns: Math.max(broken.stunnedTurns ?? 0, 1 + stun) } : broken;
    if (getPackCompanions(struck) < getPackCompanions(broken)) logs.push({ type: 'event', text: MSG.SLICE_BLESSING_FELLS(getBehaviorComboLabel(synergies, 'break_strike'), broken.mechanics?.summon?.name ?? '', getPackCompanions(struck)) });
    const enemy = aidByCompanion(player, struck, logs);
    const breaker = countPlainBeat(striker, synergies);
    if (!hasClimbBlessing(player, before, 'refill')) return { player: breaker, enemy, logs, heavyBroken: true };
    const refreshed = applyRefill(breaker, effectiveMaxMp, logs);
    const scattered = fellByBlessing(enemy, 'refill', logs);
    return { player: rewardFelled(refreshed, before, scattered === enemy ? 0 : 1, effectiveMaxHp, logs), enemy: scattered, logs, heavyBroken: true };
};

/** 적이 행동하지 않은 차례 — 그 차례에만 듣는 표시(건드린 반격 자세 · 벼랑 끝의 빈틈 · 물 흐르듯 · 맞받아치기)를 지운다. 예고한 행동은 남는다. */
const dropTurnMarks = (enemy: Monster): Monster => {
    if (!enemy.slice?.provoked && !enemy.slice?.exposed && !enemy.slice?.flowing && !enemy.slice?.parried) return enemy;
    const { provoked: _provoked, exposed: _exposed, flowing: _flowing, parried: _parried, ...slice } = enemy.slice;
    return { ...enemy, slice };
};

/**
 * 축복 '먼저 베기' — 싸움의 첫 행동이 피해 기술이라(`byStrikeSkill`) 적이 행동하지 않는가(`before`는 행동 앞의 적). 참이면 적 차례 대신 이
 * 결과를 쓴다: 예고는 그대로 남는다. 아무 행동이나 되던 동안 이 축복이 나머지를 지배했다(명세 §10).
 */
export const skipFirstEnemyTurn = (player: Player, before: Monster, after: Monster, byStrikeSkill: boolean): { player: Player; enemy: Monster; logs: LootLog[] } | null => {
    if (!byStrikeSkill || !before.slice || before.slice.opened || !hasClimbBlessing(player, before, 'first_move')) return null;
    return {
        player,
        enemy: dropTurnMarks(openFight(after)),
        logs: [{ type: 'event', text: MSG.SLICE_BLESSING_FIRST_MOVE(getClimbBlessingName('first_move'), after.name) }],
    };
};

/** 축복 '돌기둥의 몸' — 막아서 줄인 피해를 우두머리에게 돌려주고(동료가 남아 있으면 쓰러지지 않는다), 이어서 막은 것이 아니면 동료 하나를 쓰러뜨린다. */
const applyRiposte = (player: Player, enemy: Monster, prevented: number, logs: LootLog[]): Monster => {
    const returned = Math.floor(prevented * RULES.RIPOSTE_RATIO);
    if ((enemy.hp ?? 0) <= 0 || !hasClimbBlessing(player, enemy, 'riposte')) return enemy;
    if (returned > 0) logs.push({ type: 'event', text: MSG.SLICE_BLESSING_RIPOSTE(getClimbBlessingName('riposte'), enemy.name, returned) });
    const struck = returned > 0 ? holdPackLeader({ ...enemy, hp: Math.max(0, (enemy.hp ?? 0) - returned) }) : enemy;
    return getGuardStreak(player) === 1 ? fellByBlessing(struck, 'riposte', logs) : struck;
};

/**
 * 적 차례 뒤 — 막은 피해를 돌려주고(돌기둥의 몸), 살아 있으면 예고를 쓰고 다음 예고를 정한다. 보스 기믹 차례였으면 예고는 남는다.
 * `acting`은 이번 행동을 이미 센 적이다. 다음 예고의 추첨은 그 전투 행동의 난수(`random`) 한 번이다. `idled`는 적이 행동을 잃은 차례였는가,
 * `struckHard`는 막지 않은 강타 · 되받아치기를 맞았는가(계승이 여는 축복이 읽는다), `guardedHeavy`는 강타를 막아 냈는가다(훈제 육포).
 */
export const finishSliceEnemyTurn = (
    { player, acting, enemy, prevented, effectiveMaxHp, random, idled = false, struckHard = false, guardedHeavy = false }: {
        player: Player; acting: Monster; enemy: Monster; prevented: number; effectiveMaxHp: number; random: () => number; idled?: boolean; struckHard?: boolean; guardedHeavy?: boolean;
    },
): { player: Player; enemy: Monster; logs: LootLog[] } => {
    const logs: LootLog[] = [];
    const struck = applyRiposte(player, enemy, prevented, logs);
    const rewarded = rewardFelled(player, acting, getPackCompanions(enemy) - getPackCompanions(struck), effectiveMaxHp, logs);
    if ((struck.hp ?? 0) <= 0) return { player: rewarded, enemy: struck, logs };
    const advanced = isSliceMechanicTurn(acting) ? dropTurnMarks(openFight(struck)) : advanceSliceIntent(struck, random());
    const alone = tireByJerky(player, settleRout(player, getPackCompanions(acting), advanced, logs), guardedHeavy, logs);
    return { player: rewarded, enemy: markEnemyTurn(player, alone, { idled, struckHard }), logs };
};
