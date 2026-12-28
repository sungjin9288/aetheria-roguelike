import { BALANCE } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import type { Monster, Player } from '../types/index.js';
import type { LootLog } from './CombatEngine.loot.js';
import { getClimbBlessingName, hasClimbBlessing } from './climbBlessing.js';
import {
    advanceSliceIntent, fellCompanion, getPackCompanions, holdPackLeader, isSliceCounterDeclared, isSliceHeavyBroken, isSliceMechanicTurn, withCounterProvoked,
} from './forestSlice.js';
import { armStagger, endGuardStreak, getGuardMpGain, getGuardStreak, getTurnBlock, raiseGuard } from './sliceGuard.js';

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
export const resolveGuardAction = (player: Player, enemy: Monster, effectiveMaxMp: number): GuardActionResult => {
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
    return {
        ...outcome,
        updatedPlayer: { ...raiseGuard(player), mp: nextMp },
        logs: [{ type: 'combat', text: streak > 0 ? MSG.SLICE_GUARD_STANCE_REPEAT : MSG.SLICE_GUARD_STANCE(nextMp - mp) }],
    };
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

/** 축복이 동료 하나를 쓰러뜨린다(끊는 숨 · 돌기둥의 몸) — 동료가 없으면 같은 참조. */
const fellByBlessing = (enemy: Monster, id: 'refill' | 'riposte', logs: LootLog[]): Monster => {
    const felled = fellCompanion(enemy);
    if (felled !== enemy) {
        logs.push({ type: 'event', text: MSG.SLICE_BLESSING_FELLS(getClimbBlessingName(id), enemy.mechanics?.summon?.name ?? '', getPackCompanions(felled)) });
    }
    return felled;
};

export interface SliceActionInput {
    player: Player;
    /** 행동 앞의 적 · 뒤의 적. */
    before: Monster;
    after: Monster;
    /** 행동이 준 피해(감싸기로 막힌 몫 포함). */
    dealt: number;
    /** 기술을 썼는가 — 강타는 기술의 피해로만 끊긴다. */
    bySkill: boolean;
    effectiveMaxMp: number;
}

export interface SliceActionResult {
    player: Player;
    enemy: Monster;
    logs: LootLog[];
    heavyBroken: boolean;
}

/** 내 행동 뒤 — 자세 무너뜨리기 → 반격 자세를 건드림 → 끊기(피해 · 기절) → 끊는 숨. 적이 쓰러지지 않았을 때만 부른다. */
export const settleSliceAction = ({ player, before, after, dealt, bySkill, effectiveMaxMp }: SliceActionInput): SliceActionResult => {
    const logs: LootLog[] = [];
    const opened = openFight(after);
    const felled = toppleGuard(player, before, opened, dealt, logs);
    const striker = felled === opened ? player : armStagger(player);
    const toppled = provokeCounter(before, felled, dealt);
    if (!isSliceHeavyBroken(before, toppled, bySkill ? dealt : 0)) return { player: striker, enemy: toppled, logs, heavyBroken: false };
    logs.push({ type: 'success', text: MSG.SLICE_HEAVY_BROKEN(toppled.name) });
    const enemy: Monster = toppled.slice ? { ...toppled, slice: { ...toppled.slice, broken: true } } : toppled;
    if (!hasClimbBlessing(player, before, 'refill')) return { player: striker, enemy, logs, heavyBroken: true };
    const refreshed = applyRefill(striker, effectiveMaxMp, logs);
    return { player: refreshed, enemy: fellByBlessing(enemy, 'refill', logs), logs, heavyBroken: true };
};

/** 적이 행동하지 않은 차례 — 그 차례에만 듣는 표시(건드린 반격 자세 · 벼랑 끝의 빈틈)를 지운다. 예고한 행동은 남는다. */
const dropTurnMarks = (enemy: Monster): Monster => {
    if (!enemy.slice?.provoked && !enemy.slice?.exposed) return enemy;
    const { provoked: _provoked, exposed: _exposed, ...slice } = enemy.slice;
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
 * `acting`은 이번 행동을 이미 센 적이다. 다음 예고의 추첨은 그 전투 행동의 난수(`random`) 한 번이다.
 */
export const finishSliceEnemyTurn = (
    { player, acting, enemy, prevented, random }: { player: Player; acting: Monster; enemy: Monster; prevented: number; random: () => number },
): { enemy: Monster; logs: LootLog[] } => {
    const logs: LootLog[] = [];
    const struck = applyRiposte(player, enemy, prevented, logs);
    if ((struck.hp ?? 0) <= 0) return { enemy: struck, logs };
    return { enemy: isSliceMechanicTurn(acting) ? dropTurnMarks(openFight(struck)) : advanceSliceIntent(struck, random()), logs };
};
