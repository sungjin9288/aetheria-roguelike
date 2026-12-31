import { MSG } from '../data/messages';
import type { LootLog } from './CombatEngine.loot';
import { CombatEngine } from './CombatEngine';
import { buildRunSummary, getJobSkills } from '../utils/gameUtils';
import { pushBattleRecord, makeBattleRecord } from './DifficultyManager';
import { calculateFullStats, type FullStats } from '../utils/statsCalculator';
import { endDevourBonus } from '../utils/adventureRelicBonuses';
import { endCombatScope } from '../utils/combatScope';
import { createSeededRandom } from './combatItemTurn';
import { tickAfterAction } from './combatTurnTick';
import type { CombatTurnSignals, Monster, Player, SliceTurnEvents } from '../types/index.js';
import type { GraveEntry } from '../utils/graveUtils.js';
import { recordThreatEscape } from '../utils/judgmentLedger';
import { getChapterRuleBlockedLog, isRuleEscapeSealed } from './chapterBossRule';
import { resolveReach } from './companionReach';
import { getPackCompanions } from './forestSlice';
import { isBracedAction } from './blessingTurn';
import { isDamagingSkill } from './skillPower';
import { endGuardStreak, getStaggerMult, getTurnBlock } from './sliceGuard';
import { acceptGuardTiming, type GuardTiming } from './timedGuard';
import { resolveGuardAction, settleBrace, settleSliceAction, skipFirstEnemyTurn } from './sliceTurn';

export type CombatActionKind = 'attack' | 'skill' | 'escape' | 'guard' | 'reach';

/**
 * 지역 지도 미믹에게서 달아나면 그 상자는 이미 연 것으로 남아 보상이 없다(설계 §6) — 일반 도주 줄 뒤에 그 사실을 한 줄 더 남긴다.
 * 미믹 표식(`fieldMimic`)은 `buildFieldMimic`이 단다.
 */
const getFieldMimicFleeLogs = (enemy: Monster | null | undefined): LootLog[] =>
    enemy && (enemy as { fieldMimic?: unknown }).fieldMimic ? [{ type: 'warning', text: MSG.FIELD_MIMIC_FLED }] : [];

/**
 * 이 전이가 실제로 반환하는 `attack`/`performSkill`(CombatEngine.actions.ts) 결과 병합형.
 * `attack`은 `success`/`forceEscape` 필드가 없고, `performSkill`의 거부 분기(쿨다운/MP 부족/
 * 스킬 없음)는 `updatedPlayer`/`updatedEnemy`/`isCrit`/`isVictory`가 없다 — 두 생산자를
 * 하나의 로컬 변수로 받는 이 파일만의 병합 형태라 optional로 넓힌다(실제 값은 분기마다
 * 항상 채워짐 — `!`는 그 실제 보장을 표현).
 */
interface CombatActionOutcome {
    success?: boolean;
    forceEscape?: boolean;
    updatedPlayer?: Player;
    updatedEnemy?: Monster;
    logs?: LootLog[];
    isCrit?: boolean;
    isVictory?: boolean;
    /** 숲 조각 싸움만 — 이 행동이 준 피해(감싸기로 막힌 몫 포함). */
    damageDealt?: number;
}

/** 숲 조각 싸움이면 이 차례의 사실을 신호에 싣는다 — 아니면 빈 조각이다(신호의 모양이 지금까지와 같다). */
const sliceSignals = (
    before: Monster,
    after: Monster | undefined,
    outcome: CombatActionOutcome,
    { heavyBroken = false, heavyGuarded = false, counterWhiffed = false, countered = false, timing }: Partial<Omit<SliceTurnEvents, 'dealt' | 'felled'>> = {},
): Pick<CombatTurnSignals, 'slice'> => (before.slice ? {
    slice: {
        dealt: outcome.damageDealt ?? 0,
        felled: getPackCompanions(before) - getPackCompanions(after ?? before),
        heavyBroken,
        heavyGuarded,
        counterWhiffed,
        countered,
        ...(timing ? { timing } : {}),
    },
} : {});

export type CombatActionTurnResult = {
    kind: 'continue' | 'victory' | 'defeat' | 'escape' | 'joined' | 'rejected';
    player: Player;
    enemy: Monster | null;
    logs: LootLog[];
    visualEffect: string | null;
    victoryStats?: FullStats;
    deadEnemy?: Monster;
    graveData?: GraveEntry;
    runSummary?: ReturnType<typeof buildRunSummary>;
    stories: Array<{ type: string; data: Record<string, unknown> }>;
    /** 이 차례의 연출 사실(GF-01) — 정산이 `combatFeedback`으로 남긴다. 판정은 읽지 않는다. */
    signals?: CombatTurnSignals;
};

const selectedSkill = (player: Player, random: () => number) => {
    const skills = getJobSkills(player);
    if (skills.length === 0) return { skill: null, log: null, shuffled: false };
    const selected = Number.isInteger(player.skillLoadout?.selected)
        ? player.skillLoadout!.selected as number
        : 0;
    const index = ((selected % skills.length) + skills.length) % skills.length;
    if (player.challengeModifiers?.includes('randomSkills')) {
        // 2026-10 Wave 62 (원장 §61.4 C15): "다른 기술이 무작위로 발동" — 고른 기술을 뺀 나머지에서 뽑는다(기술이 하나뿐이면 그 기술).
        //   전체에서 고르게 뽑던 동안 고른 기술이 그대로 나갈 수 있었다. 난수는 예전처럼 한 번 쓴다.
        const others = skills.filter((_, skillIndex) => skillIndex !== index);
        const pool = others.length > 0 ? others : skills;
        const skill = pool[Math.floor(random() * pool.length)];
        return { skill, log: { type: 'warn', text: MSG.COMBAT_CHAOS_SKILL(skill.name ?? '') }, shuffled: true };
    }
    return { skill: skills[index], log: null, shuffled: false };
};

const resolveDefeat = (
    player: Player,
    initialPlayer: Player,
    location: string,
    logs: LootLog[],
    random: () => number,
    now: number,
    killer: Monster | null,
): CombatActionTurnResult => {
    // 2026-10 Wave 57: 빌린 유물은 기록(런 요약의 유물 수)에도 남기지 않는다.
    const deadPlayer = { ...endCombatScope(player), killStreak: 0 };
    const defeatResult = CombatEngine.handleDefeat(deadPlayer, initialPlayer, random, () => now);
    const recordedPlayer = {
        ...defeatResult.updatedPlayer,
        stats: pushBattleRecord(
            defeatResult.updatedPlayer.stats,
            makeBattleRecord('death', 0),
        ),
    };
    return {
        kind: 'defeat',
        player: recordedPlayer,
        enemy: null,
        logs: [...logs, ...defeatResult.logs],
        visualEffect: null,
        graveData: defeatResult.graveData,
        runSummary: buildRunSummary(deadPlayer, location, { enemy: killer }),
        stories: [
            { type: 'death', data: { loc: location } },
            { type: 'ruinRecap', data: { name: deadPlayer.name, level: deadPlayer.level } },
        ],
    };
};

/** 손 내밀기가 적의 차례 없이 끝난 자리 — 때가 아니었거나, 받아들여 싸움이 끝났다(쓰러뜨린 것이 아니라 보상도 전투 기록도 없다). */
const settleReach = (kind: 'rejected' | 'joined', player: Player, enemy: Monster, logs: LootLog[]): CombatActionTurnResult => ({
    kind,
    player: kind === 'joined' ? endCombatScope(endDevourBonus(player)) : player,
    enemy: kind === 'joined' ? null : enemy,
    logs,
    visualEffect: null,
    stories: [],
});

export const resolveCombatActionTurn = ({
    player,
    enemy,
    kind,
    initialPlayer,
    seed,
    now,
    rng,
    timing,
}: {
    player: Player;
    enemy: Monster;
    kind: CombatActionKind;
    initialPlayer: Player;
    seed: number;
    now: number;
    rng?: () => number;
    /** 맞춰 막기 — 화면이 잰 정도. 고리가 뜨지 않는 차례의 값은 버린다(`acceptGuardTiming`) */
    timing?: GuardTiming;
}): CombatActionTurnResult => {
    const random = rng || createSeededRandom(seed);
    // calculateFullStats(player)는 `!player`일 때만 null을 반환한다 — 이 전이는 항상
    // 실제 Player를 받으므로 non-null(W8-Z4: outcome/enemyAI 타이핑으로 CombatEngine의
    // 실제 반환 타입이 드러나면서 이 호출부의 느슨한 any 전파가 끝났다).
    const stats = calculateFullStats(player)!;

    // 2026-11 B5: 장 보스 규칙 '마왕의 영역' — 도주를 굴리지 않고 거부한다(차례 · 적 행동 없음, 난수 없음).
    if (kind === 'escape' && isRuleEscapeSealed(enemy)) {
        return {
            kind: 'rejected',
            player,
            enemy,
            logs: [{ type: 'warning', text: getChapterRuleBlockedLog(enemy) ?? MSG.ESCAPE_FAIL }],
            visualEffect: null,
            stories: [],
        };
    }
    // 숲 조각: 막기는 그 규칙을 따르는 싸움에서만 받는다 — 그 밖에서는 적이 행동하지 않고 돌려보낸다(난수 없음).
    if (kind === 'guard' && !enemy.slice) {
        return {
            kind: 'rejected',
            player,
            enemy,
            logs: [{ type: 'warning', text: MSG.SLICE_GUARD_REJECTED }],
            visualEffect: null,
            stories: [],
        };
    }
    if (kind === 'escape') {
        const escapeResult = CombatEngine.attemptEscape(enemy, stats, random);
        if (escapeResult.success) {
            const hpRatio = (player.hp || 0) / Math.max(1, player.maxHp || 1);
            return {
                kind: 'escape',
                player: recordThreatEscape({
                    ...endCombatScope(endDevourBonus(player)),
                    stats: {
                        ...pushBattleRecord(player.stats, makeBattleRecord('escape', hpRatio)),
                        escapes: (player.stats?.escapes || 0) + 1,
                    },
                }, enemy),
                enemy: null,
                logs: [...escapeResult.logs, ...getFieldMimicFleeLogs(enemy)],
                visualEffect: null,
                stories: [],
            };
        }

        const protectionLogs: LootLog[] = [];
        const protectedResult = CombatEngine.applyFatalProtection(
            player,
            stats?.relics || [],
            escapeResult.damage || 0,
            protectionLogs,
        );
        const logs = [...escapeResult.logs, ...protectionLogs];
        if (protectedResult.isDead) {
            return resolveDefeat(
                protectedResult.updatedPlayer,
                initialPlayer,
                player.loc || MSG.LOCATION_UNKNOWN_FALLBACK,
                logs,
                random,
                now,
                enemy,
            );
        }
        return {
            kind: 'continue',
            player: endGuardStreak(protectedResult.updatedPlayer),
            enemy,
            logs,
            visualEffect: null,
            stories: [],
        };
    }

    //   손 내밀기 — 때가 아니면 돌려보내고(난수 없음), 받아들이면 싸움이 끝난다. 뿌리치면 아래로 내려가 적이 행동한다.
    const reached = kind === 'reach' ? resolveReach(player, enemy, random) : null;
    if (reached && reached.kind !== 'refused') return settleReach(reached.kind, reached.player, enemy, reached.logs);

    let actionResult: CombatActionOutcome;
    const logs: LootLog[] = [];
    const lostTurn = getTurnBlock(player) !== null;
    let guardTiming: GuardTiming | null = null;
    let ignoredGuard = false;
    //   축복 '몸을 낮춘 채' — 실제로 나간 위력 없는 기술이면 막은 것으로 친다.
    let braced = false;
    //   무대가 그릴 이번 행동 — 표시만 읽는다(기절로 잃은 차례 · 불발은 그리지 않는다).
    let act: CombatTurnSignals['act'] = lostTurn || kind === 'reach' ? undefined : { kind: kind === 'guard' ? 'guard' : 'attack' };
    if (kind === 'skill') {
        const selected = selectedSkill(player, random);
        ignoredGuard = Boolean(selected.skill && 'ignoreGuard' in selected.skill && selected.skill.ignoreGuard);
        braced = Boolean(selected.skill) && !isDamagingSkill(selected.skill) && !lostTurn && isBracedAction(player, enemy);
        act = lostTurn ? undefined : { kind: 'skill', skill: selected.skill };
        if (selected.log) logs.push(selected.log);
        actionResult = CombatEngine.performSkill(player, enemy, stats, selected.skill, random);
        if (!actionResult.success && selected.shuffled) {
            // 2026-10 Wave 62 (원장 §61.4 C15): 뒤섞인 기술이 쓸 수 없는 기술(기력 부족 · 재사용 대기)을 뽑아도 차례는 지나간다 —
            //   기력은 쓰지 않고 적은 평소처럼 행동한다. 거부하던 동안 다음 입력이 새 씨앗으로 다시 뽑아 비용 없는 다시 굴리기였다.
            braced = false;
            act = undefined;
            actionResult = {
                success: true,
                updatedPlayer: player,
                updatedEnemy: enemy,
                logs: [
                    ...(actionResult.logs || []),
                    { type: 'warn', text: MSG.COMBAT_CHAOS_SKILL_FIZZLE(selected.skill?.name ?? '') },
                ],
                isCrit: false,
                isVictory: false,
            };
        }
        if (!actionResult.success) {
            return {
                kind: 'rejected',
                player,
                enemy,
                logs: [...logs, ...(actionResult.logs || [])],
                visualEffect: null,
                stories: [],
            };
        }
    } else if (reached) {
        actionResult = { success: true, updatedPlayer: reached.player, updatedEnemy: enemy, logs: reached.logs, isCrit: false, isVictory: false };
    } else if (kind === 'guard') {
        guardTiming = acceptGuardTiming(player, enemy, timing);
        actionResult = resolveGuardAction(player, enemy, CombatEngine.getEffectiveMaxMp(player, stats.relics || []), stats.activeSynergies, guardTiming);
    } else {
        actionResult = CombatEngine.attack(player, enemy, stats, random);
    }
    logs.push(...(actionResult.logs || []));

    if (actionResult.forceEscape) {
        const escapedPlayer = endCombatScope(endDevourBonus(actionResult.updatedPlayer!));
        const hpRatio = (escapedPlayer.hp || 0) / Math.max(1, escapedPlayer.maxHp || 1);
        return {
            kind: 'escape',
            player: recordThreatEscape({
                ...escapedPlayer,
                stats: {
                    ...pushBattleRecord(escapedPlayer.stats, makeBattleRecord('escape', hpRatio)),
                    escapes: (escapedPlayer.stats?.escapes || 0) + 1,
                },
            }, enemy),
            enemy: null,
            logs: [...logs, ...getFieldMimicFleeLogs(enemy)],
            visualEffect: null,
            stories: [],
        };
    }

    const playerCrit = Boolean(actionResult.isCrit);
    if (actionResult.isVictory) {
        return {
            kind: 'victory',
            player: actionResult.updatedPlayer!,
            enemy: null,
            logs,
            visualEffect: null,
            victoryStats: stats,
            deadEnemy: enemy,
            stories: [],
            signals: {
                act, playerCrit, enemyHeavy: false, enemyActed: false, enemyHpAfter: actionResult.updatedEnemy?.hp ?? 0, enemyHpAfterAction: actionResult.updatedEnemy?.hp ?? 0,
                ...sliceSignals(enemy, actionResult.updatedEnemy, actionResult),
            },
        };
    }

    // 2026-10 Wave 59: 보스의 반응 — 내 피해 행동은 소환된 망자 하나를 쓰러뜨리고(네크론 "망자 소환"), 방어 자세 중에 맞은
    //   보스는 반격한다(아이스 드래곤 "강한 카운터" — 방어 무시 기술에는 반격하지 않는다). 피해를 못 준 행동(기절 · 빗나감)은 둘 다 없다.
    let playerAfterAction = kind === 'guard' ? actionResult.updatedPlayer! : braced ? actionResult.updatedPlayer! : endGuardStreak(actionResult.updatedPlayer!);
    let enemyAfterAction = actionResult.updatedEnemy!;
    if (braced) ({ player: playerAfterAction, enemy: enemyAfterAction } = settleBrace(playerAfterAction, enemyAfterAction, stats.activeSynergies, logs));
    // 숲 조각: 끊기 · 자세 무너뜨리기를 정산한다. 무리의 동료는 행동이 이미 쓰러뜨렸다(친 수만큼) — 아래 하수인 규칙은 보스 몫이다.
    let heavyBroken = false;
    if (enemy.slice && kind !== 'reach') {
        const settled = settleSliceAction({
            player: playerAfterAction,
            before: enemy,
            after: enemyAfterAction,
            dealt: actionResult.damageDealt ?? 0,
            kind: lostTurn ? null : kind,
            staggered: getStaggerMult(player.combatFlags) > 1,
            effectiveMaxHp: stats.maxHp || playerAfterAction.maxHp || 1,
            effectiveMaxMp: CombatEngine.getEffectiveMaxMp(playerAfterAction, stats.relics || []),
            synergies: stats.activeSynergies,
        });
        ({ player: playerAfterAction, enemy: enemyAfterAction, heavyBroken } = settled);
        logs.push(...settled.logs);
    }
    const enemyDamaged = (enemyAfterAction.hp ?? 0) < (enemy.hp ?? 0);
    const summonsLeft = enemyAfterAction.summons ?? 0;
    if (enemyDamaged && summonsLeft > 0 && !enemy.slice?.pack) {
        enemyAfterAction = { ...enemyAfterAction, summons: summonsLeft - 1 };
        logs.push({ type: 'success', text: MSG.ENEMY_SUMMON_SLAIN(enemyAfterAction.mechanics?.summon?.name ?? '', summonsLeft - 1) });
    }
    if (enemy.guarding && enemyDamaged && !ignoredGuard) {
        const counter = CombatEngine.resolveGuardCounter(playerAfterAction, enemyAfterAction, calculateFullStats(playerAfterAction)!);
        if (counter) {
            logs.push(...counter.logs);
            playerAfterAction = counter.updatedPlayer;
            if (counter.isDead) {
                const defeated = resolveDefeat(
                    playerAfterAction,
                    initialPlayer,
                    player.loc || MSG.LOCATION_UNKNOWN_FALLBACK,
                    logs,
                    random,
                    now,
                    enemyAfterAction,
                );
                return {
                    ...defeated,
                    signals: { act, playerCrit, enemyHeavy: false, enemyActed: true, enemyHpAfter: enemyAfterAction.hp ?? 0, enemyHpAfterAction: enemyAfterAction.hp ?? 0 },
                };
            }
        }
    }

    if (playerAfterAction.extraTurnGranted) {
        return {
            kind: 'continue',
            player: { ...playerAfterAction, extraTurnGranted: false },
            enemy: enemyAfterAction,
            logs,
            visualEffect: null,
            stories: [],
            signals: {
                act, playerCrit, enemyHeavy: false, enemyActed: false, enemyHpAfter: enemyAfterAction.hp ?? 0, enemyHpAfterAction: enemyAfterAction.hp ?? 0,
                ...sliceSignals(enemy, enemyAfterAction, actionResult, { heavyBroken }),
            },
        };
    }

    const turnTick = tickAfterAction(player, playerAfterAction);
    // 숲 조각 축복 '먼저 베기' — 싸움의 첫 행동이 피해 기술이면 적의 차례가 없다. 행동 끝의 틱(재사용 대기 · 상태이상)은 그대로 돈다.
    const skipped = skipFirstEnemyTurn(turnTick.updatedPlayer, enemy, enemyAfterAction, kind === 'skill' && (actionResult.damageDealt ?? 0) > 0);
    if (skipped) {
        return {
            kind: 'continue',
            player: skipped.player,
            enemy: skipped.enemy,
            logs: [...logs, ...turnTick.logs, ...skipped.logs],
            visualEffect: null,
            stories: [],
            signals: {
                act, playerCrit, enemyHeavy: false, enemyActed: false, enemyHpAfter: enemyAfterAction.hp ?? 0, enemyHpAfterAction: enemyAfterAction.hp ?? 0,
                ...sliceSignals(enemy, enemyAfterAction, actionResult, { heavyBroken }),
            },
        };
    }
    const playerForEnemyTurn = turnTick.updatedPlayer;
    const counterStats = calculateFullStats(playerForEnemyTurn)!;
    const counterResult = CombatEngine.enemyAttack(
        playerForEnemyTurn,
        enemyAfterAction,
        counterStats,
        random,
    );
    const stories = !enemyAfterAction.phase2Triggered
        && counterResult.updatedEnemy?.phase2Triggered
        ? [{ type: 'bossPhase2', data: { bossName: counterResult.updatedEnemy.name } }]
        : [];
    const turnLogs = [...logs, ...turnTick.logs, ...counterResult.logs];
    const signals: CombatTurnSignals = {
        act,
        playerCrit,
        enemyHeavy: Boolean(counterResult.isCrit || counterResult.countered),
        enemyActed: true,
        enemyHpAfter: counterResult.updatedEnemy?.hp ?? 0,
        enemyHpAfterAction: enemyAfterAction.hp ?? 0,
        ...sliceSignals(enemy, enemyAfterAction, actionResult, {
            heavyBroken, heavyGuarded: Boolean(counterResult.guardedHeavy),
            counterWhiffed: Boolean(counterResult.counterWhiffed), countered: Boolean(counterResult.countered), ...(guardTiming ? { timing: guardTiming } : {}),
        }),
    };

    if (counterResult.isEnemyDead) {
        return {
            kind: 'victory',
            player: counterResult.updatedPlayer,
            enemy: null,
            logs: [
                ...turnLogs,
                { type: 'success', text: counterResult.damage > 0
                    ? MSG.COMBAT_COUNTER_KILL(String(enemyAfterAction.name))
                    : MSG.COMBAT_DOT_KILL(String(enemyAfterAction.name)) },
            ],
            visualEffect: null,
            victoryStats: counterStats,
            deadEnemy: enemyAfterAction,
            stories,
            signals,
        };
    }

    if (counterResult.isDead) {
        const defeated = resolveDefeat(
            counterResult.updatedPlayer,
            initialPlayer,
            playerForEnemyTurn.loc || MSG.LOCATION_UNKNOWN_FALLBACK,
            turnLogs,
            random,
            now,
            counterResult.updatedEnemy ?? enemyAfterAction,
        );
        return { ...defeated, stories: [...stories, ...defeated.stories], signals };
    }

    return {
        kind: 'continue',
        player: counterResult.updatedPlayer,
        enemy: counterResult.updatedEnemy,
        logs: turnLogs,
        visualEffect: counterResult.isCrit ? 'shake' : null,
        stories,
        signals,
    };
};
