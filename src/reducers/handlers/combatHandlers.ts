import { BALANCE } from '../../data/constants';
import type { LootLog } from '../../systems/CombatEngine.loot';
import { GS } from '../gameStates';
import { resolveCombatItemTurn, type CombatItemTurnResult } from '../../systems/combatItemTurn';
import { sanitizeConsumedQuickSlots } from '../../systems/consumableEffect';
import { createSeededRandom } from '../../systems/combatItemTurn';
import { resolveCombatActionTurn, type CombatActionTurnResult } from '../../systems/combatActionTurn';
import { resolveEndgameVictory } from '../../systems/endgameSettlement';
import { appendGrave } from '../../utils/graveUtils.js';
import { trackExpeditionVitals } from '../../utils/expeditionLedger';
import { recordDeathLore } from '../../utils/deathLore';
import { handleVictoryOutcome } from '../../hooks/combatActions/combatVictory';
import { protocolActionMap } from './protocolHandlers';
import { rewardActionMap } from './rewardHandlers';
import type { GameAction, GameState, HandlerMap } from '../gameReducer';
import { addNewTitles, sanitizeQuickSlots } from './helpers';
import { activateDevourBonus } from '../../utils/adventureRelicBonuses';
import { buildCombatFeedback } from './combatFeedback';
import { recordClimbTurn, resolveSlash } from './climbTurn';
import type { CombatTurnSignals, Item, LogEntry, Player, Monster } from '../../types';
import type { FullStats } from '../../utils/statsCalculator.js';

const appendCombatLogs = (
    currentLogs: LogEntry[],
    entries: LootLog[],
    now: number,
    seed: number,
): LogEntry[] => [
    ...currentLogs,
    ...entries.map((entry, index) => ({
        id: `combat-item-${now}-${seed}-${index}`,
        type: entry.type,
        text: entry.text,
    })),
].slice(-BALANCE.LOG_MAX_SIZE);

interface SettleVictoryParams {
    player: Player;
    deadEnemy: Monster;
    /** CombatActionTurnResult/CombatItemTurnResult.victoryStats — 둘 다 FullStats(옵셔널)로 닫혔다. */
    stats: FullStats;
    logs: LootLog[];
    stories: Array<{ type: string; data: Record<string, unknown> }>;
    seed: number;
    now: number;
    nextTurn: number;
    random: () => number;
    /** 차례 해석기가 남긴 연출 사실(GF-01) — 표시 전용 `combatFeedback`으로만 간다. */
    signals?: CombatTurnSignals;
}

const settleVictory = (
    state: GameState,
    {
        player,
        deadEnemy,
        stats,
        logs,
        stories,
        seed,
        now,
        nextTurn,
        random,
        signals,
    }: SettleVictoryParams,
): GameState => {
    const receiptKey = `${nextTurn}:${now}:${seed}`;
    if (state.player.meta?.endgame?.lastEndgameReceiptKey === receiptKey) return state;
    let logIndex = 0;
    let draft: GameState = {
        ...state,
        player,
        enemy: null,
        gameState: GS.IDLE,
        logs: appendCombatLogs(state.logs, logs, now, seed),
        visualEffect: null,
        combatTurn: nextTurn,
        combatReceipt: null,
        // GF-02: 처치 순간은 화면이 그린다 — 쓰러진 적의 모습과 마지막 일격의 사실을 남긴다(판정과 무관).
        combatFeedback: state.enemy
            ? buildCombatFeedback({
                key: receiptKey,
                kind: 'victory',
                playerBefore: state.player,
                enemyBefore: state.enemy,
                playerHpAfter: player.hp ?? 0,
                enemyAfter: null,
                signals,
                turnLogs: logs,
                playerAfter: player,
            })
            : null,
        syncStatus: 'syncing',
    };
    const storyEvents = [...stories];
    const appendLog = (type: string, text: string) => {
        draft = {
            ...draft,
            logs: [
                ...draft.logs,
                { id: `combat-${now}-${seed}-${logIndex++}`, type, text },
            ].slice(-BALANCE.LOG_MAX_SIZE),
        };
    };
    const dispatch = (nestedAction: GameAction) => {
        if (nestedAction.type === 'SET_PLAYER') {
            const patch = typeof nestedAction.payload === 'function'
                ? nestedAction.payload(draft.player)
                : nestedAction.payload;
            const nextPlayer = trackExpeditionVitals({ ...draft.player, ...patch });
            draft = {
                ...draft,
                player: nextPlayer,
                quickSlots: sanitizeQuickSlots(draft.quickSlots, nextPlayer.inv),
                syncStatus: 'syncing',
            };
            return;
        }
        if (nestedAction.type === 'SET_ENEMY') {
            // entityActionMap.SET_ENEMY와 같은 규약 — payload는 값 또는 (enemy) => enemy.
            const nextEnemy = typeof nestedAction.payload === 'function'
                ? nestedAction.payload(draft.enemy)
                : nestedAction.payload;
            draft = { ...draft, enemy: nextEnemy, syncStatus: 'syncing' };
            return;
        }
        if (nestedAction.type === 'SET_GAME_STATE') {
            draft = { ...draft, gameState: nestedAction.payload, syncStatus: 'syncing' };
            return;
        }
        if (nestedAction.type === 'SET_VISUAL_EFFECT') {
            draft = { ...draft, visualEffect: nestedAction.payload };
            return;
        }
        if (nestedAction.type === 'SET_PENDING_RELICS') {
            draft = { ...draft, pendingRelics: nestedAction.payload };
            return;
        }
        if (nestedAction.type === 'SET_POST_COMBAT_RESULT') {
            draft = { ...draft, postCombatResult: nestedAction.payload };
            return;
        }
        if (nestedAction.type === 'UPDATE_DAILY_PROTOCOL') {
            draft = protocolActionMap.UPDATE_DAILY_PROTOCOL(draft, nestedAction);
            return;
        }
        if (nestedAction.type === 'UPDATE_WEEKLY_PROTOCOL') {
            draft = protocolActionMap.UPDATE_WEEKLY_PROTOCOL(draft, nestedAction);
            return;
        }
        if (nestedAction.type === 'ADD_SEASON_XP') {
            draft = rewardActionMap.ADD_SEASON_XP(draft, nestedAction);
        }
    };
    const emitUnlockedTitles = (candidate: Player) => {
        const titleLogs: Array<{ type: string; text: string }> = [];
        const titled = addNewTitles(candidate, titleLogs);
        if (titled === candidate) return;
        draft = {
            ...draft,
            player: { ...draft.player, titles: titled.titles, activeTitle: titled.activeTitle },
        };
        titleLogs.forEach((entry) => appendLog(entry.type, entry.text));
    };

    const victoryOutcome = handleVictoryOutcome({
        playerAfterCombat: player,
        deadEnemy,
        stats,
        dispatch,
        addLog: appendLog,
        addStoryLog: (type: string, data: Record<string, unknown>) => storyEvents.push({ type, data }),
        emitUnlockedTitles,
        liveConfig: state.liveConfig,
        rng: random,
        now: () => now,
    });

    // Codex dc308c2: 마왕/진 보스/진엔딩 정산은 reducer 안에서 단일 전이로 끝낸다
    //   (승리 후처리의 dispatch가 아니라 여기서 gameState/enemy를 확정).
    const endgameResult = resolveEndgameVictory({
        player: draft.player,
        deadEnemy,
        receiptKey,
        rng: random,
        now,
    });
    if (endgameResult.outcome !== 'none' && endgameResult.outcome !== 'replay') {
        const endgamePlayer = trackExpeditionVitals(endgameResult.gameState === GS.COMBAT
            ? activateDevourBonus(endgameResult.player)
            : endgameResult.player);
        draft = {
            ...draft,
            player: endgamePlayer,
            enemy: endgameResult.enemy,
            gameState: endgameResult.gameState,
            quickSlots: sanitizeQuickSlots(draft.quickSlots, endgamePlayer.inv),
            syncStatus: 'syncing',
        };
        endgameResult.logs.forEach((entry) => appendLog(entry.type, entry.text));
    }

    // 2026-09 D3: 전투 결과 카드 게이트 — 승리 후처리(combatVictory)가 넣은 결과 카드는
    //   "플레이어의 다음 판단이 대기 중이 아닐 때"만 남긴다. 트랜잭션이 끝난 실제 상태로
    //   판단하므로 combatVictory 내부 dispatch 순서(심연 층 유물은 카드보다 먼저, 정예의
    //   흔적 유물은 카드보다 나중)와 무관하게 한 곳에서 결정된다. 엔드게임 정산 뒤에 두어야
    //   승천/진엔딩/진보스 전이(gameState 변경)도 같은 규칙으로 걸린다.
    //   - pendingRelics: 유물 3(4)선택(z-50 전체 화면)이 카드(z-40)를 덮으므로 카드는 내린다.
    //   - gameState !== idle: 승천(마왕 격파) / 진엔딩 / 진보스 재교전 화면을 카드가 가리지 않는다.
    if (draft.postCombatResult && (draft.pendingRelics || draft.gameState !== GS.IDLE)) {
        draft = { ...draft, postCombatResult: null };
    }

    return {
        ...draft,
        combatReceipt: {
            key: receiptKey,
            kind: 'victory',
            stories: storyEvents,
            lootSettlement: victoryOutcome.lootSettlement,
        },
    };
};

/**
 * H2 (Wave 3 감사): 승리가 아닌 전투 전이(계속 / 사망 / 도주)의 공통 정산.
 *
 * RESOLVE_COMBAT_ACTION과 USE_COMBAT_ITEM이 같은 20줄을 각각 들고 있었다. 두 곳의 차이는
 * 도주 분기(소모품 턴은 'escape'를 만들지 않는다), combatReceipt.stories, 그리고 소모품 턴만
 * 갖는 quick slot 소비 정산(consumedItem)뿐이므로 그 셋만 호출부가 넘긴다 —
 * 나머지 필드는 한 곳에서 계산한다.
 */
const settleNonVictory = (
    state: GameState,
    {
        result,
        stories,
        seed,
        now,
        nextTurn,
        consumedItem,
    }: {
        result: CombatActionTurnResult | CombatItemTurnResult;
        stories: Array<{ type: string; data: Record<string, unknown> }>;
        seed: number;
        now: number;
        nextTurn: number;
        // 소모품 턴에서만 전달된다. 전달되면 "이번에 소비한 아이템" 기준으로 quick slot을 정산한다.
        consumedItem?: Item;
    },
): GameState => {
    const logs = [...result.logs];
    const receiptKey = `${nextTurn}:${now}:${seed}`;
    // Codex: 비승리 전이에서도 원정 생명 원장(trackExpeditionVitals)을 갱신한다.
    const player = trackExpeditionVitals(result.kind === 'defeat'
        ? addNewTitles(result.player, logs)
        : result.player);
    // 2026-11 B6 돌기둥의 증언: 패배 한 번에 증언 한 줄 — 장부를 쓰는 곳은 여기 하나다. 쓰러진 자리 · 적은 패배 전 상태에서 읽고,
    //   장부는 새 여정 player(`pickPermanentPlayerState`가 운반한 계정 장부)에 남긴다. 기록 줄 · 난수를 쓰지 않는다.
    const deathLore = result.kind === 'defeat'
        ? recordDeathLore(player.stats?.deathLore, state.player.loc, state.enemy, player.stats?.deaths ?? 0)
        : null;
    const settledPlayer = deathLore
        ? { ...player, stats: { ...player.stats, deathLore: deathLore.ledger } }
        : player;

    return {
        ...state,
        player: settledPlayer,
        enemy: result.enemy,
        gameState: result.kind === 'defeat'
            ? GS.DEAD
            : result.kind === 'escape' || result.kind === 'joined'
                ? GS.IDLE
                : state.gameState,
        grave: result.kind === 'defeat'
            ? appendGrave(state.grave, result.graveData)
            : state.grave,
        // CombatActionTurnResult/CombatItemTurnResult.runSummary가 RunSummary(옵셔널)로 닫혔다 —
        // kind === 'defeat' 분기는 늘 채워 반환한다(두 systems 전이 모두 defeat에서 buildRunSummary 호출).
        runSummary: result.kind === 'defeat' ? { ...result.runSummary!, deathLore: deathLore?.view ?? null } : state.runSummary,
        logs: appendCombatLogs(state.logs, logs, now, seed),
        quickSlots: consumedItem
            ? sanitizeConsumedQuickSlots(state.quickSlots, consumedItem, player.inv || [])
            : sanitizeQuickSlots(state.quickSlots, player.inv),
        visualEffect: result.visualEffect,
        combatTurn: nextTurn,
        combatReceipt: {
            key: receiptKey,
            kind: result.kind,
            stories,
        },
        // GF-01 · 06: 이 차례의 사실(내 치명타 · 적 강타 · 주고받은 피해)을 연출에 넘긴다. 쓰러진 차례의 플레이어는
        //   이미 다시 세워진 모습이라 생명 변화는 0까지로 적는다.
        combatFeedback: state.enemy
            ? buildCombatFeedback({
                key: receiptKey,
                kind: result.kind,
                playerBefore: state.player,
                enemyBefore: state.enemy,
                playerHpAfter: result.kind === 'defeat' ? 0 : player.hp ?? 0,
                enemyAfter: result.enemy,
                signals: result.signals,
                turnLogs: logs,
                playerAfter: result.kind === 'defeat' ? null : player,
            })
            : null,
        syncStatus: 'syncing',
    };
};

/** 전투 한 차례의 전이 — 수동 입력 · 자동 진행 · 걸으며 베기가 모두 이것을 부른다. */
const makeCombatTurnMap = (initialPlayer: Player) => ({
    RESOLVE_COMBAT_ACTION: (state, action): GameState => {
        if (state.gameState !== GS.COMBAT || !state.enemy) return state;
        const kind = action.payload?.kind;
        // W11-C2(B1): `expectedTurn`은 USE_COMBAT_ITEM과 **같은 강도**로 검사한다.
        //   예전에는 `Number(payload?.expectedTurn)`로 강제변환해 turn 0에서 `null`/`''`/`'0'`/
        //   `[]`/`false`가 턴을 claim할 수 있었다(정산은 여전히 1회였지만 두 전이의 방어선이
        //   달랐다). 생산자는 모두 `ResolveCombatActionPayload['expectedTurn']`(number)를 넘긴다.
        const expectedTurn = action.payload?.expectedTurn;
        const seed = Number(action.payload?.seed);
        const now = Number(action.payload?.now);
        if (!['attack', 'skill', 'escape', 'guard', 'reach'].includes(kind)) return state;
        if (typeof expectedTurn !== 'number' || !Number.isFinite(expectedTurn)) return state;
        if (expectedTurn !== (state.combatTurn || 0)) return state;
        if (!Number.isFinite(seed) || !Number.isFinite(now)) return state;

        const random = createSeededRandom(seed);
        const result = resolveCombatActionTurn({
            player: state.player,
            enemy: state.enemy,
            kind,
            initialPlayer,
            seed,
            now,
            rng: random,
            timing: action.payload?.timing,
        });
        const nextTurn = (state.combatTurn || 0) + 1;
        if (result.kind === 'victory') {
            const settled = settleVictory(state, {
                player: result.player,
                deadEnemy: result.deadEnemy || state.enemy,
                // W8-Z4: CombatActionTurnResult.victoryStats가 FullStats(옵셔널)로 닫혔다 —
                //   kind === 'victory' 분기는 늘 채워 반환한다(resolveCombatActionTurn 계약).
                stats: result.victoryStats!,
                logs: result.logs,
                stories: result.stories,
                seed,
                now,
                nextTurn,
                random,
                signals: result.signals,
            });
            return settled;
        }

        return settleNonVictory(state, {
            result,
            stories: result.stories,
            seed,
            now,
            nextTurn,
        });
    },
    USE_COMBAT_ITEM: (state, action): GameState => {
        if (state.gameState !== GS.COMBAT || !state.enemy) return state;

        const payload = action.payload;
        const itemId = typeof payload?.itemId === 'string' ? payload.itemId : '';
        const seed = Number(payload?.seed);
        const now = Number(payload?.now);
        const expectedTurn = payload?.expectedTurn;
        if (typeof expectedTurn !== 'number' || !Number.isFinite(expectedTurn)) return state;
        if (expectedTurn !== state.combatTurn) return state;
        if (!itemId || !Number.isFinite(seed) || !Number.isFinite(now)) return state;

        const item = (state.player.inv || []).find((entry) => entry.id === itemId);
        if (!item) return state;

        const random = createSeededRandom(seed);
        const result = resolveCombatItemTurn({
            player: state.player,
            enemy: state.enemy,
            item,
            initialPlayer,
            seed,
            now,
            rng: random,
        });
        const nextTurn = (state.combatTurn || 0) + 1;
        // 2026-11 B5: 장 보스 규칙이 막은 소모품은 기록 줄을 남긴다(RESOLVE_COMBAT_ACTION의 거부와 같은 정산 — 소모 · 적 행동 없음).
        if (result.kind === 'rejected') {
            return result.logs.length > 0
                ? settleNonVictory(state, { result, stories: [], seed, now, nextTurn })
                : state;
        }
        const logs = [...result.logs];
        if (result.kind === 'victory') {
            const settled = settleVictory(state, {
                player: result.player,
                deadEnemy: state.enemy,
                // CombatItemTurnResult.victoryStats가 FullStats(옵셔널)로 닫혔다 — kind === 'victory'
                // 분기는 늘 채워 반환한다(resolveCombatItemTurn 계약, RESOLVE_COMBAT_ACTION의
                // victoryStats! 처리와 동일 패턴).
                stats: result.victoryStats!,
                logs,
                stories: [],
                seed,
                now,
                nextTurn,
                random,
                signals: result.signals,
            });
            return {
                ...settled,
                quickSlots: sanitizeConsumedQuickSlots(state.quickSlots, item, settled.player.inv || []),
            };
        }
        // 소모품 턴은 'escape'를 만들지 않고, 사망 이야기는 턴 시작 시점의 player로 남긴다.
        return settleNonVictory(state, {
            result,
            stories: result.kind === 'defeat'
                ? [
                    { type: 'death', data: { loc: state.player.loc } },
                    { type: 'ruinRecap', data: { name: state.player.name, level: state.player.level } },
                ]
                : [],
            seed,
            now,
            nextTurn,
            consumedItem: item,
        });
    },
} satisfies HandlerMap);

/** 전투 전이 — 숲 조각 싸움의 차례는 등반 기록에 적힌다(다른 싸움은 받은 결과 그대로다). */
export const makeCombatActionMap = (initialPlayer: Player) => {
    const turns = makeCombatTurnMap(initialPlayer);
    return {
        RESOLVE_COMBAT_ACTION: (state, action): GameState => recordClimbTurn(state, turns.RESOLVE_COMBAT_ACTION(state, action), action.payload.kind),
        USE_COMBAT_ITEM: (state, action): GameState => recordClimbTurn(state, turns.USE_COMBAT_ITEM(state, action), 'item'),
        FIELD_SLASH: (state, action): GameState => resolveSlash(state, action, turns.RESOLVE_COMBAT_ACTION),
    } satisfies HandlerMap;
};
