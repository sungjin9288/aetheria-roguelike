import { DB } from '../data/db';
import { DUEL_TEXT } from '../data/duelText.js';
import { buildDuelFoe, buildDuelPlayer, hasMetToday, isDuelUnlocked, readDuelLedger, recordDuel } from '../systems/duel';
import type { DuelFoe, DuelOutcome, DuelResult } from '../types';
import { getProtocolDayKey } from '../utils/protocolCycle';
import { AT } from './actionTypes';
import type { ActionOf, ActionType, GameAction } from './actionTypes';
import { isSessionAction, mirrorSession } from './dailyTrial';
import type { GameState, HandlerMap } from './gameReducer';
import { GS } from './gameStates';
import { appendRewardLogs } from './handlers/rewardLog';

/**
 * 2026-12-31 비무의 격리 — 오늘의 시련과 같은 방식이다: 본편을 통째로 보관하고(`slot.main`) 겨루는 두 사람을 그 자리에 세운다.
 * 끝나면 본편에 기록 장부(`stats.duel`) 하나만 더해 되돌린다. 저장 칸이 없다 — 앱을 끄면 본편으로 돌아오고 적지 않는다.
 */
export interface DuelSlot {
    day: string;
    foe: DuelFoe;
    /** 보관한 본편 — 비무 중 세션 전이(동기화 · 순위표 …)만 반영된다 */
    main: GameState;
    turns: number;
    result: DuelResult | null;
}

/** 비무 중에 받는 액션 — 화이트리스트라 새 액션은 자동으로 막힌다. 소모품은 없다(`USE_COMBAT_ITEM` 없음). */
const DUEL_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>([
    AT.RESOLVE_COMBAT_ACTION,
    AT.SET_PLAYER, // 기술 고르기 — 비무에 선 나는 끝나면 버려진다
    AT.SET_VISUAL_EFFECT,
    AT.ADD_LOG,
    AT.UPDATE_LOG,
]);

/** 그 사람에게 비무를 청할 수 있는가 — 안전지대의 대기 상태, 첫 전직 뒤, 같은 사람과는 하루 한 번 */
export const canBeginDuel = (
    state: Pick<GameState, 'player' | 'gameState' | 'dailyTrial' | 'duel' | 'isAiThinking' | 'currentEvent' | 'pendingRelics' | 'postCombatResult' | 'runSummary'>,
    foe: DuelFoe, day: string,
): boolean => (
    !state.dailyTrial && !state.duel
    && state.gameState === GS.IDLE
    && !state.isAiThinking && !state.currentEvent && !state.pendingRelics && !state.postCombatResult && !state.runSummary
    && isDuelUnlocked(state.player)
    && DB.MAPS[state.player.loc ?? '']?.type === 'safe'
    && Object.hasOwn(DB.CLASSES, foe.job)
    && !hasMetToday(readDuelLedger(state.player.stats), day, foe.uid)
);

const beginDuel = (initialState: GameState, state: GameState, { foe, now }: ActionOf<typeof AT.BEGIN_DUEL>['payload']): GameState => {
    if (!Number.isFinite(now)) return state;
    const day = getProtocolDayKey(new Date(now));
    if (!canBeginDuel(state, foe, day)) return state;
    const player = buildDuelPlayer(initialState.player, state.player);
    const started: GameState = {
        ...initialState,
        player,
        enemy: buildDuelFoe(initialState.player, player, foe, { day, counters: state.player.settings?.forestSlice === false ? null : true }),
        gameState: GS.COMBAT,
        combatTurn: state.combatTurn,
        presentationEpoch: state.presentationEpoch + 1,
        logs: appendRewardLogs([], [{ type: 'event', text: DUEL_TEXT.LOG_STARTED(foe.name, foe.job) }], { now, seed: 0 }),
        duel: { day, foe, main: state, turns: 0, result: null },
    };
    return mirrorSession(started, state);
};

/**
 * 승부가 났다 — 기록은 여기서 본편에 바로 적는다(결과 화면에서 앱을 닫아도 화면이 말한 기록이 남는다). 비무에 선 나는 겨루던 모습 그대로다:
 * 승리 정산이 붙인 칭호 · 정수나 사망 처리의 새 여정은 진짜가 아니므로 버린다(알림이 없는 보상을 말한다).
 */
const finish = (fought: GameState, after: GameState, slot: DuelSlot, outcome: DuelOutcome): GameState => {
    const { main, day, foe, turns } = slot;
    const result: DuelResult = { outcome, turns };
    const { stats } = main.player;
    return {
        ...after,
        player: { ...fought.player, hp: outcome === 'lost' ? 0 : after.player.hp, mp: outcome === 'lost' ? fought.player.mp : after.player.mp },
        logs: fought.logs,
        syncStatus: fought.syncStatus,
        gameState: GS.TRIAL_RESULT,
        postCombatResult: null,
        pendingRelics: null,
        currentEvent: null,
        grave: null,
        runSummary: null,
        expeditionDebriefOpen: false,
        visualEffect: null,
        duel: { ...slot, result, main: { ...main, player: { ...main.player, stats: { ...stats, duel: recordDuel(readDuelLedger(stats), day, foe.uid, result) } } } },
    };
};

const endDuel = (state: GameState, slot: DuelSlot, now: number): GameState => {
    const { main, result, foe } = slot;
    if (!result) return state;
    return {
        ...main,
        combatReceipt: null,
        combatFeedback: null,
        isAiThinking: false,
        visualEffect: null,
        combatTurn: Math.max(main.combatTurn, state.combatTurn),
        presentationEpoch: Math.max(main.presentationEpoch, state.presentationEpoch) + 1,
        syncStatus: 'syncing',
        logs: appendRewardLogs(main.logs, [{ type: 'system', text: DUEL_TEXT.LOG_RETURNED(foe.name, result.outcome) }], { now, seed: main.logs.length }),
    };
};

export const reduceDuel = (
    state: GameState, slot: DuelSlot, action: GameAction, reduceMain: (state: GameState, action: GameAction) => GameState,
): GameState => {
    if (isSessionAction(action.type)) {
        const main = reduceMain(slot.main, action);
        return main === slot.main ? state : mirrorSession({ ...state, duel: { ...slot, main } }, main);
    }
    if (action.type === AT.END_DUEL) return endDuel(state, slot, action.payload.now);
    if (slot.result || !DUEL_ACTIONS.has(action.type)) return state;
    // 물러나기에는 확률이 없다 — 청한 사람이 그만두면 그 자리에서 끝난다.
    if (action.type === AT.RESOLVE_COMBAT_ACTION && action.payload.kind === 'escape') {
        return action.payload.expectedTurn === state.combatTurn ? finish(state, state, slot, 'left') : state;
    }
    const reduced = reduceMain(state, action);
    if (reduced === state) return state;
    const receipt = reduced.combatReceipt?.stories.length ? { ...reduced.combatReceipt, stories: [] } : reduced.combatReceipt;
    // 거부된 기술(기력 부족 · 재사용 대기)은 주고받은 차례가 아니다
    const acted = action.type === AT.RESOLVE_COMBAT_ACTION && reduced.combatTurn > state.combatTurn && receipt?.kind !== 'rejected';
    const fought: DuelSlot = { ...slot, turns: slot.turns + (acted ? 1 : 0) };
    const next: GameState = { ...reduced, syncStatus: state.syncStatus, combatReceipt: receipt, duel: fought };
    if (action.type !== AT.RESOLVE_COMBAT_ACTION) return next;
    if (receipt?.kind === 'victory') return finish(state, next, fought, 'won');
    if (receipt?.kind === 'defeat') return finish(state, { ...next, enemy: state.enemy }, fought, 'lost');
    // 그 밖에 싸움이 끝나는 길(반드시 달아나는 기술)도 비무를 떠난 것이다 — 결과 없이 싸움만 사라지면 돌아갈 단추가 없다.
    return next.gameState === GS.COMBAT ? next : finish(state, { ...next, enemy: state.enemy }, fought, 'left');
};

export const makeDuelActionMap = (initialState: GameState) => ({
    BEGIN_DUEL: (state, action) => beginDuel(initialState, state, action.payload),
    // 본편에는 끝낼 비무가 없다 — 비무 중의 전이는 `reduceDuel`이 소유한다.
    END_DUEL: (state) => state,
} satisfies HandlerMap);
