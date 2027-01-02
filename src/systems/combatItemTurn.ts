import { MSG } from '../data/messages';
import type { LootLog } from './CombatEngine.loot';
import { CombatEngine } from './CombatEngine';
import { buildRunSummary } from '../utils/gameUtils';
import { pushBattleRecord, makeBattleRecord } from './DifficultyManager';
import { calculateFullStats } from '../utils/statsCalculator';
import type { FullStats } from '../utils/statsCalculator';
import type { CombatTurnSignals, Item, Monster, Player } from '../types/index.js';
import { createSeededRandom } from '../utils/seededRandom.js';
import { resolveConsumableEffect } from './consumableEffect';
import { tickAfterAction } from './combatTurnTick';
import { endCombatScope } from '../utils/combatScope';
import { applyConsumableBehaviorCombos, getBehaviorComboLabel, isPotionTurnFree } from './relicBehaviorCombos';
import { fellCompanion, getPackCompanions } from './forestSlice';
import { getActiveRelicSynergies } from '../data/relics';
import { countRuleItemUse, getChapterRuleBlockedLog, isRuleItemSealed } from './chapterBossRule';
import { isBracedAction, markSliceAction, settleRout } from './blessingTurn';
import { endGuardStreak, getGuardStreak } from './sliceGuard';
import { settleBrace } from './sliceTurn';
import type { GraveEntry } from '../utils/graveUtils';
import type { RunSummary } from '../reducers/actionTypes';

export { createSeededRandom } from '../utils/seededRandom.js';

export type CombatItemTurnResult = {
    kind: 'continue' | 'victory' | 'defeat' | 'rejected';
    player: Player;
    enemy: Monster | null;
    logs: LootLog[];
    visualEffect: string | null;
    runSummary?: RunSummary;
    graveData?: GraveEntry;
    victoryStats?: FullStats;
    /** 이 차례의 연출 사실(GF-01) — 정산이 `combatFeedback`으로 남긴다. 판정은 읽지 않는다. */
    signals?: CombatTurnSignals;
};

/** 전투 물약술이 동료를 쓰러뜨린 줄 — 쓰러진 동료가 없으면 빈 배열. */
const getPotionFellLogs = (player: Player, before: Monster, after: Monster): LootLog[] => (after === before ? [] : [{
    type: 'event',
    text: MSG.SLICE_BLESSING_FELLS(getBehaviorComboLabel(getActiveRelicSynergies(player.relics || []), 'battle_alchemy'), before.mechanics?.summon?.name ?? '', getPackCompanions(after)),
}]);

export const resolveCombatItemTurn = ({
    player,
    enemy,
    item,
    initialPlayer,
    seed,
    now,
    rng,
}: {
    player: Player;
    enemy: Monster;
    item: Item;
    initialPlayer: Player;
    seed: number;
    now: number;
    rng?: () => number;
}): CombatItemTurnResult => {
    const random = rng || createSeededRandom(seed);
    // 2026-11 B5: 장 보스 규칙 '꺼지지 않는 불' — 한도만큼 쓴 뒤의 소모품은 쓰지 않고 거부한다(소모 · 차례 · 난수 없음).
    if (isRuleItemSealed(enemy)) {
        return {
            kind: 'rejected',
            player,
            enemy,
            logs: [{ type: 'warning', text: getChapterRuleBlockedLog(enemy) ?? '' }],
            visualEffect: null,
        };
    }
    const consumed = resolveConsumableEffect({ player, item });
    if (!consumed.ok) {
        return {
            kind: 'rejected',
            player,
            enemy,
            logs: [],
            visualEffect: null,
        };
    }
    // 2026-11 H4 행동 조합: 소모품은 교차 리듬의 '직전 기술'을 끊고, 전투 물약술이면 다음 기술 한 번을 준비한다.
    //   숲 조각: 소모품은 이어서 막은 수를 끊는다(막지 않았으면 같은 참조).
    const combo = applyConsumableBehaviorCombos(endGuardStreak(consumed.player));
    //   새 전투의 전투 물약술 — 이 소모품은 차례를 쓰지 않고(턴도 흐르지 않고 적의 예고도 그대로다) 동료 하나를 쓰러뜨린다.
    if (enemy.slice && isPotionTurnFree(player)) {
        const scattered = fellCompanion(enemy);
        const aloneLogs: LootLog[] = [];
        const alone = settleRout(player, getPackCompanions(enemy), markSliceAction(player, enemy, scattered, 'item', 0), aloneLogs);
        return {
            kind: 'continue',
            player: combo.player,
            enemy: countRuleItemUse(alone),
            logs: [consumed.log, ...combo.logs, ...getPotionFellLogs(player, enemy, scattered), ...aloneLogs],
            visualEffect: null,
            signals: { playerCrit: false, enemyHeavy: false, enemyActed: false, enemyHpAfter: enemy.hp ?? 0, enemyHpAfterAction: enemy.hp ?? 0 },
        };
    }
    //   축복 '몸을 낮춘 채' — 소모품을 쓴 차례도 막은 것으로 친다(이어서 막은 수를 이어서 센다).
    const braceLogs: LootLog[] = [];
    const settled = isBracedAction(player, enemy)
        ? settleBrace({ ...combo.player, combatFlags: { ...combo.player.combatFlags, guardStreak: getGuardStreak(player) } }, enemy, getActiveRelicSynergies(player.relics || []), braceLogs)
        : { player: combo.player, enemy };
    const marked = settleRout(player, getPackCompanions(enemy), markSliceAction(player, enemy, countRuleItemUse(settled.enemy), 'item', 0), braceLogs);
    const turnTick = tickAfterAction(player, settled.player);
    const playerForEnemyTurn = turnTick.updatedPlayer;
    // W8-Z4: enemyAttack(CombatEngine.enemyAI.ts)이 any 타입에서 벗어나 stats로 FullStats(non-null)를
    //   요구하게 됐다 — calculateFullStats(player)는 `!player`일 때만 null이라 이 경로는 항상 non-null.
    const counterStats = calculateFullStats(playerForEnemyTurn)!;
    const counterResult = CombatEngine.enemyAttack(playerForEnemyTurn, marked, counterStats, random);
    const logs = [consumed.log, ...combo.logs, ...braceLogs, ...turnTick.logs, ...counterResult.logs];
    const signals: CombatTurnSignals = {
        playerCrit: false,
        enemyHeavy: Boolean(counterResult.isCrit),
        enemyActed: true,
        enemyHpAfter: counterResult.updatedEnemy?.hp ?? 0,
        enemyHpAfterAction: enemy.hp ?? 0,
        // 새 전투 — 소모품을 쓴 차례에도 반격 자세가 헛돌고, 막은 것으로 쳤으면 강타를 받아 낸다.
        ...(enemy.slice ? {
            slice: {
                dealt: 0, felled: getPackCompanions(enemy) - getPackCompanions(marked), heavyBroken: false, heavyGuarded: Boolean(counterResult.guardedHeavy),
                counterWhiffed: Boolean(counterResult.counterWhiffed), countered: Boolean(counterResult.countered),
            },
        } : {}),
    };

    if (counterResult.isEnemyDead) {
        return {
            kind: 'victory',
            player: counterResult.updatedPlayer,
            enemy: null,
            logs: [...logs, { type: 'success', text: counterResult.damage > 0
                ? MSG.COMBAT_COUNTER_KILL(enemy.name || MSG.ENEMY_NAME_FALLBACK)
                : MSG.COMBAT_DOT_KILL(enemy.name || MSG.ENEMY_NAME_FALLBACK) }],
            visualEffect: null,
            victoryStats: counterStats,
            signals,
        };
    }

    if (counterResult.isDead) {
        // 2026-10 Wave 57: 빌린 유물은 기록(런 요약의 유물 수)에도 남기지 않는다.
        const deadPlayer = { ...endCombatScope(counterResult.updatedPlayer), killStreak: 0 };
        const defeatResult = CombatEngine.handleDefeat(deadPlayer, initialPlayer, random, () => now);
        return {
            kind: 'defeat',
            player: {
                ...defeatResult.updatedPlayer,
                stats: pushBattleRecord(
                    defeatResult.updatedPlayer.stats,
                    makeBattleRecord('death', 0),
                ),
            },
            enemy: null,
            logs: [...logs, ...defeatResult.logs],
            visualEffect: null,
            runSummary: buildRunSummary(deadPlayer, playerForEnemyTurn.loc, { enemy: counterResult.updatedEnemy ?? enemy }),
            graveData: defeatResult.graveData,
            signals,
        };
    }

    return {
        kind: 'continue',
        player: counterResult.updatedPlayer,
        enemy: counterResult.updatedEnemy,
        logs,
        visualEffect: counterResult.isCrit ? 'shake' : null,
        signals,
    };
};
