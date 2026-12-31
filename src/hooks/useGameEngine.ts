import { useReducer, useMemo, useCallback, useEffect, useRef } from 'react';
import { ADMIN_UIDS } from '../data/constants';
import { AI_SERVICE } from '../services/aiService';
import { parseCommand } from '../utils/commandParser';
import { gameReducer, INITIAL_STATE, type GameState } from '../reducers/gameReducer';
import type {
    AddLog,
    AddStoryLog,
    CombatActionDeps,
    EngineStableActions,
    GameActionDeps,
    GameActions,
    GetFullStats,
} from './actionDeps';
import type { Player } from '../types';
import { AT } from '../reducers/actionTypes';
import type { GameMode } from '../reducers/gameStates';
import { calculateFullStats } from '../utils/statsCalculator';
import { getRunBuildProfile } from '../utils/runProfileUtils';
import { acknowledgeMilestoneStoryBeat, type MilestoneStoryBeatId } from '../utils/milestoneStory';
import { getQuestCompletionStory } from '../utils/storyJournal';

import { useFirebaseSync } from './useFirebaseSync';
import { useDailyTrial } from './useDailyTrial';
import { gateDailyTrialActions } from './dailyTrialActions';
import { getMainGameState } from '../reducers/dailyTrial';
import { useDimensionGravePool } from './useDimensionGravePool';
import { getDimensionGravePool } from '../platform/dimensionGravePool';
import { useProductTelemetry } from './useProductTelemetry';
import { createGameActions } from './useGameActions';
import { createCombatActions } from './useCombatActions';
import { createInventoryActions } from './useInventoryActions';
import { getAutoExploreHpSetting } from '../utils/autoExplore';

export const consumeCombatReceiptStories = (
    receipt: GameState['combatReceipt'],
    consumedKey: string | null,
) => {
    if (!receipt || consumedKey === receipt.key) {
        const stories: NonNullable<GameState['combatReceipt']>['stories'] = [];
        return { consumedKey, stories };
    }
    return { consumedKey: receipt.key, stories: receipt.stories };
};

export const allocateStoryLogId = (sequence: { current: number }, now = Date.now()) =>
    `story-${now}-${++sequence.current}`;

/**
 * 내러티브 placeholder 로그 id의 단조 증가 시퀀스.
 *
 * 2026-09 N2: 예전엔 `useRef(0)`였다. addStoryLog가 그 ref를 클로저로 잡는 바람에
 * react-hooks/refs가 `actions` useMemo 안의 팩토리 호출 3건을 전부 "렌더 중 ref 접근"
 * 으로 표시했다(실제로는 호출 시점에만 읽으므로 오탐). 이 시퀀스는 오직 id 유일성만
 * 담당하고 렌더에 쓰이지 않으므로 모듈 스코프로 올린다 — 엔진은 세션당 1개
 * (GameRoot)이고, 리마운트 후에도 카운터가 이어져 유일성은 오히려 더 강해진다.
 */
const storyLogSequence = { current: 0 };

export const useGameEngine = () => {
    const [state, dispatch] = useReducer(gameReducer, INITIAL_STATE);
    // 2026-11 오늘의 시련: 저장 · 업로드 · 텔레메트리는 언제나 본편을 읽는다(시련 중이면 보관한 본편).
    const mainState = getMainGameState(state);
    const inDailyTrial = state.dailyTrial !== null;
    const inDuel = state.duel !== null;
    useProductTelemetry(mainState);
    // 시각효과 해제 타이머 핸들만 담는다 — 전투 턴 해석은 reducer 소유(CLAUDE.md §8-1).
    const combatPendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const combatItemLocksRef = useRef<Set<string>>(new Set());
    const combatActionLocksRef = useRef<Set<string>>(new Set());
    const clearPendingCombat = useCallback(() => {
        if (combatPendingRef.current) clearTimeout(combatPendingRef.current);
        combatPendingRef.current = null;
    }, []);
    const schedulePendingCombat = useCallback((callback: () => void, delay: number) => {
        combatPendingRef.current = setTimeout(() => {
            combatPendingRef.current = null;
            callback();
        }, delay);
    }, []);
    const claimCombatItem = useCallback((itemId: string) => {
        if (combatItemLocksRef.current.has(itemId)) return false;
        combatItemLocksRef.current.add(itemId);
        return true;
    }, []);
    const claimCombatAction = useCallback((key: string) => {
        if (combatActionLocksRef.current.has(key)) return false;
        combatActionLocksRef.current.add(key);
        return true;
    }, []);
    const {
        player,
        gameState,
        logs,
        enemy,
        grave,
        shopItems,
        isAiThinking,
        currentEvent,
        visualEffect,
        syncStatus,
        uid,
        bootStage,
        presentationEpoch,
        liveConfig,
        leaderboard,
        sideTab,
        quickSlots,
        postCombatResult,
        pendingRelics,
        runSummary,
        expeditionDebriefOpen,
        questClaimReceipt,
        economyReceipt,
        combatTurn,
        combatReceipt,
        combatFeedback,
        legendaryAcquisitions,
        dailyTrial,
        duel,
    } = state;

    // --- Firebase Sync ---
    const { flushLocalSave: flushMainSave } = useFirebaseSync(mainState, dispatch);
    const { controls: dailyTrialControls, flushTrialSave } = useDailyTrial(state, dispatch, flushMainSave);
    // 시련 중에는 시련 칸만 저장한다(백그라운드 · 앱 닫기).
    const flushLocalSave = useCallback(async () => {
        if (!inDailyTrial) return flushMainSave();
        flushTrialSave();
        return null;
    }, [inDailyTrial, flushMainSave, flushTrialSave]);
    // Wave 70: 다른 차원의 묘비 — 온라인 세션만 최근 공개 묘비를 읽는다(탐험 액션이 getDimensionGraves로 읽는다).
    useDimensionGravePool(inDailyTrial ? null : uid);

    useEffect(() => {
        combatItemLocksRef.current.clear();
        combatActionLocksRef.current.clear();
    }, [player.inv, gameState, enemy, combatTurn]);

    useEffect(() => () => clearPendingCombat(), [clearPendingCombat]);

    // --- Shared Helpers ---
    const addLog: AddLog = useCallback(
        (type: string, text: string) => dispatch({ type: AT.ADD_LOG, payload: { type, text, id: `${Date.now()}_${Math.random()}` } }),
        []
    );

    // player는 INITIAL_STATE부터 항상 존재하므로(calculateFullStats의 null은 JS 호출부용
    //   방어 분기) 파생 스탯은 non-null로 좁혀 내보낸다 — 소비처 전부가 `.maxHp`를 직접 읽는다.
    const getFullStats: GetFullStats = useCallback(
        (targetPlayer: Player = player) => calculateFullStats(targetPlayer ?? player)!,
        [player]
    );

    const addStoryLog: AddStoryLog = useCallback(
        async (type: string, data: Record<string, unknown>) => {
            // 오늘의 시련은 서사 호출(AI)이 없다.
            if (inDailyTrial || inDuel) return;
            dispatch({ type: AT.SET_AI_THINKING, payload: true });
            const tempId = allocateStoryLogId(storyLogSequence);
            dispatch({ type: AT.ADD_LOG, payload: { type: 'loading', text: '...', id: tempId } });
            try {
                const fullStats = getFullStats();
                const buildProfile = getRunBuildProfile(player, fullStats);

                const narrative = await AI_SERVICE.generateStory(type, {
                    ...data,
                    history: player.history,
                    location: player.loc,
                    playerSnapshot: {
                        name: player.name,
                        job: player.job,
                        level: player.level,
                        hp: player.hp,
                        maxHp: player.maxHp,
                        mp: player.mp,
                        maxMp: player.maxMp,
                        title: player.activeTitle || null,
                        relicCount: (player.relics || []).length,
                        buildProfile: buildProfile.tags.map((tag) => tag.name).slice(0, 4)
                    }
                }, uid);

                dispatch({ type: AT.UPDATE_LOG, payload: { id: tempId, log: { id: tempId, type: 'story', text: narrative } } });
            } finally {
                dispatch({ type: AT.SET_AI_THINKING, payload: false });
            }
        },
        [player, uid, getFullStats, inDailyTrial, inDuel]
    );

    const narratedQuestClaimRef = useRef<string | null>(null);
    useEffect(() => {
        if (!questClaimReceipt || narratedQuestClaimRef.current === questClaimReceipt.key) return;
        narratedQuestClaimRef.current = questClaimReceipt.key;
        const story = getQuestCompletionStory(questClaimReceipt.questId);
        if (story) addLog('story', story);
        else void addStoryLog('questComplete', { questTitle: questClaimReceipt.title });
    }, [addLog, addStoryLog, questClaimReceipt]);

    const narratedCombatReceiptRef = useRef<string | null>(null);
    useEffect(() => {
        const consumption = consumeCombatReceiptStories(
            combatReceipt,
            narratedCombatReceiptRef.current,
        );
        narratedCombatReceiptRef.current = consumption.consumedKey;
        consumption.stories.forEach((story) => {
            void addStoryLog(story.type, story.data);
        });
    }, [addStoryLog, combatReceipt]);

    // --- Stable action group ---
    // 2026-09 N2: player가 바뀔 때마다 새로 만들 이유가 없는 액션(순수 dispatch 래퍼)을
    //   분리한다. 아래 배열에 `player`가 들어가면 분리의 의미가 사라지므로
    //   tests/game-engine-actions-memo.test.js가 정적으로 막는다.
    const stableActions = useMemo(
        () => ({
            // UI State setters
            setSideTab: (val: string) => dispatch({ type: AT.SET_SIDE_TAB, payload: val }),
            setGameState: (val: GameMode) => dispatch({ type: AT.SET_GAME_STATE, payload: val }),
            setShopItems: (val: GameState['shopItems']) => dispatch({ type: AT.SET_SHOP_ITEMS, payload: val }),
            acknowledgeMilestoneStoryBeat: (id: MilestoneStoryBeatId) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => acknowledgeMilestoneStoryBeat(currentPlayer, id),
            }),
            openExpeditionDebrief: () => dispatch({ type: AT.SET_EXPEDITION_DEBRIEF_OPEN, payload: true }),
            // cycle 406: setAiThinking 제거 — actions.setAiThinking 호출 0건이라 dead.
            //   AT.SET_AI_THINKING reducer handler는 보존 (다른 dispatch path 의존).
            setActiveTitle: (val: string | null) => dispatch({ type: AT.SET_ACTIVE_TITLE, payload: val }),
            setReadabilityMode: (val: string) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: {
                        ...(currentPlayer.settings || {}),
                        readabilityMode: val === 'high' ? 'high' : 'standard',
                    },
                }),
            }),
            setEquipmentDetailMode: (val: string) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: {
                        ...(currentPlayer.settings || {}),
                        equipmentDetailMode: ['summary', 'full'].includes(val) ? val : 'auto',
                    },
                }),
            }),
            // 2026-10-26 소유자 결정 D3 · D23: 진동 · 한 글자 단축키 켬/끔(기본 켬, settings의 선택 필드).
            setHapticsEnabled: (val: boolean) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: { ...(currentPlayer.settings || {}), hapticsEnabled: val === true },
                }),
            }),
            setKeyboardShortcutsEnabled: (val: boolean) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: { ...(currentPlayer.settings || {}), keyboardShortcutsEnabled: val === true },
                }),
            }),
            // 길 지도 켬/끔(2026-12, 기본 켬 — 표시만). 저장 키는 시제품 이름 그대로다.
            setFieldRoadEnabled: (val: boolean) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: { ...(currentPlayer.settings || {}), fieldRoadPrototype: val === true },
                }),
            }),
            // 넓은 지도 화면 켬/끔(2026-12, 기본 켬 — 표시만).
            setWorldShellEnabled: (val: boolean) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: { ...(currentPlayer.settings || {}), worldShell: val === true },
                }),
            }),
            // 새 전투 켬/끔(2026-12-28, 2026-12-29부터 기본 켬) — 이미 만난 적과 만든 지도는 바꾸지 않는다.
            setForestSliceEnabled: (val: boolean) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: { ...(currentPlayer.settings || {}), forestSlice: val === true },
                }),
            }),
            // 맞춰 막기 켬/끔(2026-12-31, 기본 켬) — 이미 만난 적은 바꾸지 않는다.
            setTimedGuardEnabled: (val: boolean) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: { ...(currentPlayer.settings || {}), timedGuard: val === true },
                }),
            }),
            // 2026-11 디자인 고도화 A5: 전투 연출 속도(보통 · 빠르게) — 판정은 같다.
            setCombatSpeed: (val: string) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: { ...(currentPlayer.settings || {}), combatSpeed: val === 'fast' ? 'fast' : 'normal' },
                }),
            }),
            // 2026-11 H1: 연속 탐험의 생명 멈춤 문턱 — 고를 수 있는 값(`BALANCE.AUTO_EXPLORE_HP_STOP_OPTIONS`)만 남긴다.
            setAutoExploreHpStop: (val: number) => dispatch({
                type: AT.SET_PLAYER,
                payload: (currentPlayer: Player) => ({
                    settings: {
                        ...(currentPlayer.settings || {}),
                        autoExploreHpStop: getAutoExploreHpSetting({ settings: { autoExploreHpStop: val } }),
                    },
                }),
            }),
            // 2026-10 통합 감사(town-nav UX-09): 선택 없이 떠나면 지나친 이벤트를 기록에 남긴다 — 전이는 리듀서가 소유한다.
            dismissEvent: () => dispatch({ type: AT.LEAVE_EVENT }),

            // Feature Actions
            setQuickSlot: (index: number, item: GameState['quickSlots'][number]) => dispatch({ type: AT.SET_QUICK_SLOT, payload: { index, item } }),
            clearPostCombat: () => dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null }),
            clearEconomyReceipt: () => dispatch({ type: AT.CLEAR_ECONOMY_RECEIPT }),

            getUid: () => uid,
            isAdmin: () => ADMIN_UIDS.includes(uid ?? ''),
        } satisfies EngineStableActions),
        [uid]
    );

    // --- Compose Actions from Extracted Hooks ---
    const actions = useMemo(
        () => {
            const deps: GameActionDeps = {
                player,
                gameState,
                uid,
                grave,
                currentEvent,
                isAiThinking,
                enemy,
                liveConfig,
                dispatch,
                addLog,
                addStoryLog,
                getFullStats,
                getDimensionGraves: getDimensionGravePool,
            };
            const combatDeps: CombatActionDeps = {
                ...deps,
                clearPendingCombat,
                schedulePendingCombat,
                claimCombatItem,
                claimCombatAction,
                combatTurn,
            };
            const gameActions = createGameActions(deps);
            const combatActions = createCombatActions(combatDeps);
            const inventoryActions = createInventoryActions(deps);

            return {
                ...gameActions,
                ...combatActions,
                ...inventoryActions,
                ...stableActions,

                // player 의존 — 열려 있던 요약의 id를 읽어 그 요약만 '확인함'으로 닫는다.
                closeExpeditionDebrief: () => {
                    const summaryId = player.lastExpeditionSummary?.id;
                    if (summaryId) {
                        dispatch({
                            type: AT.SET_PLAYER,
                            payload: (currentPlayer: Player) => currentPlayer.lastExpeditionSummary?.id === summaryId
                                ? {
                                    lastExpeditionSummary: {
                                        ...currentPlayer.lastExpeditionSummary,
                                        reviewedAt: currentPlayer.lastExpeditionSummary.reviewedAt || Date.now(),
                                    },
                                }
                                : {},
                        });
                    }
                    dispatch({ type: AT.SET_EXPEDITION_DEBRIEF_OPEN, payload: false });
                },

                economyReceipt,
                liveConfig,
                leaderboard,
                getFullStats,
                dispatch,
            } satisfies GameActions;
        },
        [player, gameState, enemy, isAiThinking, uid, liveConfig, grave, currentEvent, addLog, addStoryLog, getFullStats, leaderboard, economyReceipt, clearPendingCombat, schedulePendingCombat, claimCombatItem, claimCombatAction, combatTurn, stableActions]
    );

    // 오늘의 시련: 마을 · 이동 · 임무 · 상점 · 장기 성장의 입력은 막힌다(표는 `dailyTrialActions`).
    const playableActions = useMemo(
        () => (inDailyTrial ? gateDailyTrialActions(actions, addLog) : actions),
        [actions, addLog, inDailyTrial]
    );

    const handleCommand = useCallback((text: string) => {
        const result = parseCommand(text, gameState, player, playableActions);
        if (typeof result === 'string') addLog('system', result);
    }, [gameState, player, playableActions, addLog]);

    return {
        player,
        gameState,
        logs,
        enemy,
        // H5(a): 세션 uid는 state.uid에만 있다(player.uid는 어디에서도 쓰이지 않는다).
        //   공개 묘비 목록에서 "내 묘비 제외"를 실제로 판정하려면 화면까지 내려가야 한다.
        uid,
        actions: playableActions,
        getFullStats,
        sideTab,
        grave,
        shopItems,
        isAiThinking,
        currentEvent,
        visualEffect,
        syncStatus,
        // cycle 307: leaderboard top-level 반환 제거 — engine.leaderboard 접근 0건.
        //   SystemTab은 actions.leaderboard 경로로만 사용 (line 147 actions 객체 내).
        liveConfig,
        bootStage,
        presentationEpoch,
        // 게임 필 감사 GF-01: 마지막 전투 차례의 연출 기록(표시 전용).
        combatFeedback,
        // 2026-10-26 소유자 결정 D33: 최근 전설 각인 획득 — 전설 획득 화면의 대기열 원천(표시 전용).
        legendaryAcquisitions,
        handleCommand,
        // Feature additions
        quickSlots,
        postCombatResult,
        pendingRelics,
        runSummary,
        expeditionDebriefOpen,
        dispatch,
        addLog,
        flushLocalSave,
        // 2026-11 오늘의 시련: 지금 판(없으면 null)과 시작 · 포기 · 끝
        dailyTrial,
        dailyTrialControls,
        duel,
    };
};
