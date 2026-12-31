import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { CalendarClock, Megaphone, Sparkles } from 'lucide-react';
import { GS } from '../../reducers/gameStates';
import { useLegendaryDropDetector } from '../../hooks/useLegendaryDropDetector';
import { useCombatFeedbackBeats } from '../../hooks/useCombatFeedbackBeats';
import { useLevelUpCelebration } from '../../hooks/useLevelUpCelebration';
import { usePresentationHaptic } from '../../hooks/useHapticFeedback';
import { getCombatTimeScale, isCombatSpeedFast, isHapticsEnabled } from '../../utils/playerSettings';
import { getVisibleLocationName } from '../../utils/challengeRules';
import { getPedestalRelics, getWorldShellKind, usesWorldShell } from '../../utils/worldShell';
import { getPickupText } from '../../utils/worldPickup';
import { usePrayerBeat } from '../../hooks/usePrayerBeat';
import { useTimedGuard } from '../../hooks/useTimedGuard';
import { TimedGuardContext } from '../combat/timedGuardContext';
import { useWorldPickup } from '../../hooks/useWorldPickup';
import { useMediumMoment } from '../../hooks/useMediumMoment';
import { getClimbKey } from '../../utils/momentScale';
import { getCombatBeatTiming, getCombatStageView, getPresentedVisualEffect } from '../../utils/combatPresentation';
import { checkTitles, getTitleLabel } from '../../utils/gameUtils';
import { getVisibleExpeditionSummary, getVisibleRegionTheme } from '../../utils/challengeRules';
import { buildReturnBriefing } from '../../utils/returnBriefing';
import { getDailyMissionSummary } from '../../utils/protocolCycle';
import { getExpeditionReturnAction } from '../../utils/expeditionReturnFlow';
import { getPendingMilestoneStoryBeat, type MilestoneStoryBeat } from '../../utils/milestoneStory';
import { getNextChapterPick } from '../../utils/chapterPick';
import { isFieldTraitChoiceOpen } from '../../systems/fieldTrait';
import { DB } from '../../data/db';
import { AT } from '../../reducers/actionTypes';
import { MSG } from '../../data/messages';
import type { ExpeditionSummary, FullStats, Item, Player } from '../../types/index.js';
import type { useGameEngine } from '../../hooks/useGameEngine';
import type { useDamageFlash } from '../../hooks/useDamageFlash';
import MainLayout from '../MainLayout';
import StatusBar from '../StatusBar';
import DamageNumber from '../DamageNumber';
import LevelUpBanner from '../LevelUpBanner';
import CritPulse from '../CritPulse';
import PhaseBanner from '../PhaseBanner';
import MomentBanners from '../MomentBanners';
import { useClassChangeReadyLevel } from '../../hooks/useClassChangeReadyLevel';
import { isLevelUpClassChangeReady } from '../../utils/classChangeReadiness';
import { getPostCombatExploreAction } from '../../utils/postCombatContinue';
import LegendaryDropOverlay from '../LegendaryDropOverlay';
import MobileGameLayout from './MobileGameLayout';
import DesktopGameLayout from './desktop/DesktopGameLayout';
import DesktopWorldFrame from './desktop/DesktopWorldFrame';
import { useDesktopLayout } from '../../hooks/useDesktopLayout';
import ActionButton from '../ui/ActionButton';
import ExpeditionDebriefCard from '../ExpeditionDebriefCard';
import { getExpeditionChapterRecaps } from '../../utils/chapterRecap';
import { usePlatformBackHandler } from '../../platform/platformBackRegistry';
import { MAIN_CONTENT_ID } from '../../platform/modalFocus';
import { useReturnSupplyRewardedAd } from '../../hooks/useReturnSupplyRewardedAd';
import { useAutoExplore } from '../../hooks/useAutoExplore';
import { AutoExploreContext } from '../control/autoExploreContext';
import { useFieldMap } from '../../hooks/useFieldMap';
import { FieldMapContext } from '../field/fieldMapContext';
import DailyTrialHud from '../trial/DailyTrialHud';
import DailyTrialLeaveDialog from '../trial/DailyTrialLeaveDialog';
import type { InventoryFilterId, InventoryFilterRequest } from '../../utils/inventoryFilters';

const RelicChoicePanel = lazy(() => import('../RelicChoicePanel'));
const AscensionScreen  = lazy(() => import('../AscensionScreen'));
const TrueEndingScreen = lazy(() => import('../TrueEndingScreen'));
const PostCombatCard   = lazy(() => import('../PostCombatCard'));
const PremiumShop      = lazy(() => import('../PremiumShop'));
const MirrorPanel      = lazy(() => import('../MirrorPanel'));
const ReturnBriefingCard = lazy(() => import('../ReturnBriefingCard'));
const MilestoneStoryCard = lazy(() => import('../MilestoneStoryCard'));
const ChapterPickPanel = lazy(() => import('../ChapterPickPanel'));
const FieldTraitPanel = lazy(() => import('../field/FieldTraitPanel'));
const DailyTrialSheet = lazy(() => import('../trial/DailyTrialSheet'));
const DuelResult = lazy(() => import('../world/DuelResult'));
const DailyTrialResult = lazy(() => import('../trial/DailyTrialResult'));

/**
 * liveConfig.seasonEvent.endsAt(`types/session.ts`)는 Firestore Timestamp | 문자열 | 숫자가
 * 섞여 온다(`unknown`) — 표시 시점에만 Date로 정규화한다. 파싱 실패 시 null(호출부가
 * "지금"으로 fallback해 이전의 `new Date(weirdValue)` → NaN → "D-NaN" 표시보다 안전하다).
 */
const toSeasonEventEndDate = (value: unknown): Date | null => {
    if (value instanceof Date) return value;
    if (typeof value === 'string' || typeof value === 'number') return new Date(value);
    if (value && typeof value === 'object' && 'toDate' in value) {
        const toDate = (value as { toDate?: () => Date }).toDate;
        if (typeof toDate === 'function') return toDate();
    }
    return null;
};

const resolveExpeditionJob = (player: Player, summary: ExpeditionSummary | null) => {
    if (summary?.job) return summary.job;
    if (!summary?.id) return null;

    return Object.entries(player.classJourney?.byJob || {}).find(([, record]) => (
        record.expeditionIds.includes(summary.id)
    ))?.[0] || null;
};

const ReturnBriefingGate = ({
    player,
    maxHp,
    onOpenGoals,
}: {
    player: Player;
    maxHp?: number;
    onOpenGoals: () => void;
}) => {
    const [briefing, setBriefing] = useState(() => buildReturnBriefing(player, Date.now(), maxHp));

    if (!briefing) return null;

    return (
        <Suspense fallback={null}>
            <ReturnBriefingCard
                briefing={briefing}
                onClose={() => setBriefing(null)}
                onOpenGoals={() => {
                    setBriefing(null);
                    onOpenGoals();
                }}
            />
        </Suspense>
    );
};

/** `useGameEngine`이 반환하는 실제 모양 — type-only import라 훅 모듈이 로드되지 않는다. */
type GameEngine = ReturnType<typeof useGameEngine>;
/** `useDamageFlash`가 반환하는 데미지/회복 피드백 상태. */
type DamageFlashState = ReturnType<typeof useDamageFlash>;

interface GameRootProps {
    engine: GameEngine;
    fullStats: FullStats;
    isPanelFocusState: boolean;
    mobileArchiveDockVisible: boolean;
    premiumShopOpen: boolean;
    setPremiumShopOpen: (open: boolean) => void;
    mirrorPanelOpen: boolean;
    setMirrorPanelOpen: (open: boolean) => void;
    handleQuickSlotUse: (item: Item, idx: number) => void;
    damageFlash: DamageFlashState['damageFlash'];
    healFlash: DamageFlashState['healFlash'];
    damageAmount: DamageFlashState['damageAmount'];
}

const GameRoot = ({
    engine, fullStats,
    isPanelFocusState, mobileArchiveDockVisible,
    premiumShopOpen, setPremiumShopOpen,
    mirrorPanelOpen, setMirrorPanelOpen,
    handleQuickSlotUse,
    damageFlash, healFlash, damageAmount,
}: GameRootProps) => {
    const [mobileConsoleMode, setMobileConsoleMode] = useState(
        import.meta.env.VITE_DEVICE_QA_SCENARIO === 'system-settings'
        || import.meta.env.VITE_DEVICE_QA_SCENARIO === 'progression-acceptance'
            ? 'archive'
            : 'log',
    );
    // 2026-11 오늘의 시련: 입구 시트와 나가기 확인은 화면 상태다. 시련을 걷는 동안 본편의 화면(이야기 · 장 선택 …)은 뜨지 않는다.
    const { dailyTrial, dailyTrialControls } = engine;
    const [dailyTrialSheetOpen, setDailyTrialSheetOpen] = useState(false);
    const [dailyTrialLeaveOpen, setDailyTrialLeaveOpen] = useState(false);
    const trialWalking = Boolean(dailyTrial && !dailyTrial.result);
    const showDailyTrialSheet = dailyTrialSheetOpen && !dailyTrial && engine.gameState === GS.IDLE;
    const showDailyTrialLeave = dailyTrialLeaveOpen && trialWalking;
    const expeditionSummary = engine.player?.lastExpeditionSummary || null;
    const expeditionJob = resolveExpeditionJob(engine.player, expeditionSummary);
    const showExpeditionDebrief = Boolean(
        expeditionSummary && (engine.expeditionDebriefOpen || !expeditionSummary.reviewedAt),
    );
    const expeditionReturnAction = expeditionSummary
        ? getExpeditionReturnAction(engine.player, expeditionSummary, fullStats)
        : null;
    const returnSupplyReward = useReturnSupplyRewardedAd({
        summary: expeditionSummary,
        debriefOpen: showExpeditionDebrief,
        player: engine.player,
        dispatch: engine.dispatch,
        flushLocalSave: engine.flushLocalSave,
    });
    const debriefStoryBeat = showExpeditionDebrief
        ? getPendingMilestoneStoryBeat(engine.player, ['first_safe_return', 'first_area_boss'])
        : null;
    const standaloneStoryBeat = !showExpeditionDebrief
        ? getPendingMilestoneStoryBeat(engine.player)
        : null;
    const showStandaloneStory = Boolean(
        standaloneStoryBeat
        && !dailyTrial
        && engine.gameState === GS.IDLE
        && !engine.pendingRelics
        && !engine.postCombatResult,
    );
    // 2026-11 H3 장 경계 3택: 장에 들어선 뒤 처음 대기 상태가 되면 뜬다. 원정 정리 · 이야기 카드 · 유물 제안 · 전투 결과가 먼저다
    //   (리듀서도 대기 상태 · 열린 유물 제안이 없을 때만 받는다 — 같은 조건).
    const showChapterPick = Boolean(
        engine.bootStage === 'ready'
        && !dailyTrial
        && engine.gameState === GS.IDLE
        && !engine.pendingRelics
        && !engine.postCombatResult
        && !showExpeditionDebrief
        && !showStandaloneStory
        && getNextChapterPick(engine.player) != null,
    );
    // 2026-11 지도 갈래: 클리어한 지역의 새 지도 입구에서 뜬다. 원정 정리 · 이야기 카드 · 장의 선물 · 유물 제안 · 전투 결과가 먼저다
    //   (리듀서도 걸을 수 있는 상태에서만 받는다).
    const showFieldTrait = Boolean(
        engine.bootStage === 'ready'
        && engine.gameState === GS.IDLE
        && !engine.pendingRelics
        && !engine.postCombatResult
        && !engine.currentEvent
        && !showExpeditionDebrief
        && !showStandaloneStory
        && !showChapterPick
        && isFieldTraitChoiceOpen(engine.player),
    );
    const readabilityMode = engine.player?.settings?.readabilityMode === 'high' ? 'high' : 'standard';
    // slice 21: 지역별 ambient 팔레트 — 위치 기반 accent/wash CSS 변수.
    // 2026-10 Wave 62 (원장 §61.2 A10): 길 잃은 여행이면 지역 색을 고정한다(지역 색이 곧 위치 단서다).
    const regionTheme = getVisibleRegionTheme(engine.player, DB.MAPS?.[engine.player?.loc ?? '']);
    // 2026-10-26 소유자 결정 D33: 도감 · 시즌 경험 · 기록 줄은 리듀서의 획득 전이가 남기고, 이 화면은 그 획득 목록만 읽는다.
    // GF-13: presentationEpoch — 복원 전의 대기열은 그리지 않는다.
    const { currentDrop: legendaryDrop, dismissDrop: dismissLegendaryDrop } = useLegendaryDropDetector(engine.legendaryAcquisitions, engine.presentationEpoch);
    // 2026-10-26 소유자 결정 D3: 전설 획득 화면이 새 전설로 뜨는 순간 진동한다(설정의 '진동'이 꺼져 있으면 울리지 않는다).
    usePresentationHaptic('legendary', legendaryDrop, isHapticsEnabled(engine.player));

    // cycle 62: 신규 칭호(wanderer / pathfinder / cartographer / legend_seeker /
    // legend_chronicler 등)가 추가된 이후 기존 save를 로드하면, 이미 조건을 만족
    // 했더라도 다음 인벤토리 액션이 발생할 때까지 칭호가 부여되지 않는다.
    // bootStage === 'ready' 진입 시점에 1회 확인해 retroactive 부여를 처리.
    const titleCheckedRef = useRef(false);
    useEffect(() => {
        if (titleCheckedRef.current) return;
        if (engine.bootStage !== 'ready' || !engine.player) return;
        titleCheckedRef.current = true;
        const newTitles = checkTitles(engine.player);
        if (newTitles.length > 0) {
            engine.dispatch({ type: AT.UNLOCK_TITLES, payload: newTitles });
            newTitles.forEach((id: string) => engine.addLog?.('system', MSG.TITLE_UNLOCKED(getTitleLabel(id))));
        }
    // 의도적으로 entire engine 대신 사용 path만 의존 — 다른 engine 필드 변화로
    // 재실행되면 retroactive title 부여가 매 변화마다 다시 시도되어 비효율.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [engine.bootStage, engine.player, engine.dispatch, engine.addLog]);

    // slice 29: 레벨업 셀러브레이션 — player.level 증가 감지 시 배너 노출 후 ~1.8s 자동 해제.
    //   GF-13: 복원(presentationEpoch)으로 바뀐 레벨은 축하하지 않는다(useLevelUpCelebration).
    const levelUpBanner = useLevelUpCelebration(engine.player?.level, engine.presentationEpoch);

    // 게임 필 감사 GF-01 · 02 · 06 · 11: 전투 연출은 리듀서의 차례 기록(combatFeedback)을 읽는다 — 기록 꼬리로 추측하지 않는다.
    //   내 치명타 = 금빛, 적 강타 = 붉은빛 + 흔들림(내 타격 뒤 박자), 처치 = 쓰러진 적을 잠깐 그린 뒤 결과 카드.
    //   2026-11 A5: 설정 '전투 속도'가 빠르게면 박자 · 비네트 · CSS 연출(`data-combat-speed`) · 결과 카드 공개가 절반 시간이다.
    const combatTimeScale = getCombatTimeScale(engine.player);
    const beats = useCombatFeedbackBeats(engine.combatFeedback, engine.presentationEpoch, combatTimeScale);
    const pulseMs = getCombatBeatTiming(false, combatTimeScale).pulseMs; // 비네트 길이는 모션 감소와 무관하다
    const combatStage = getCombatStageView(engine.gameState === GS.COMBAT ? engine.enemy : null, beats.defeatedEnemy, beats.marks, beats.heroAttack, beats.slice);
    const visualEffect = getPresentedVisualEffect(engine.visualEffect, beats.shake);

    // slice 33: 보스 페이즈 전환 배너 — enemy.phase2Triggered/phase3Triggered
    //   false→true 플립 감지 시 {n, name} 노출 후 ~2s 해제. enemy 소멸 시 baseline 리셋.
    const [phaseBanner, setPhaseBanner] = useState<{ n: number; name: string } | null>(null);
    const prevPhaseRef = useRef<{ p2: boolean; p3: boolean }>({ p2: false, p3: false });
    useEffect(() => {
        const e = engine.enemy;
        if (!e) {
            prevPhaseRef.current = { p2: false, p3: false };
            return;
        }
        const p2 = !!e.phase2Triggered;
        const p3 = !!e.phase3Triggered;
        const prev = prevPhaseRef.current;
        let banner: { n: number; name: string } | null = null;
        if (p3 && !prev.p3) banner = { n: 3, name: e.name || '' };
        else if (p2 && !prev.p2) banner = { n: 2, name: e.name || '' };
        prevPhaseRef.current = { p2, p3 };
        if (banner) setPhaseBanner(banner);
    }, [engine.enemy]);

    useEffect(() => {
        if (!phaseBanner) return undefined;
        const timer = window.setTimeout(() => setPhaseBanner(null), 2000);
        return () => window.clearTimeout(timer);
    }, [phaseBanner]);

    // Wave 19 K2: 아카이브 진입 게이트는 `openArchive` 액션이 소유한다(§8-3/Wave 17 I1과
    //   같은 모양) — 여기서 두 dispatch를 직접 부르면 UI에만 있는 가드가 되어 버린다.
    //   콘솔 모드 전환도 액션이 수락했을 때만 한다(거부됐는데 화면이 바뀌면 안 된다).
    const handleOpenArchiveTab = useCallback((tab: string): boolean => {
        const accepted = engine.actions.openArchive(tab);
        if (accepted) setMobileConsoleMode('archive');
        return accepted;
    }, [engine.actions]);
    // 2026-11 화면 점검: '회복 아이템 확인'은 가방을 그 분류로 연다 — 요청마다 새 번호라 같은 분류도 다시 적용된다.
    const [inventoryFilterRequest, setInventoryFilterRequest] = useState<InventoryFilterRequest | null>(null);
    const handleOpenInventory = useCallback((filter: InventoryFilterId = 'all') => {
        if (handleOpenArchiveTab('inventory')) {
            setInventoryFilterRequest((prev) => ({ filter, nonce: (prev?.nonce ?? 0) + 1 }));
        }
    }, [handleOpenArchiveTab]);
    // 요청은 그 한 번의 열기에만 쓴다 — 기록을 닫거나 다른 탭으로 가면 비워서, 손으로 다시 연 가방은 '전체'부터다.
    const filterRequestScope = `${mobileConsoleMode}|${engine.sideTab}`;
    const [lastFilterRequestScope, setLastFilterRequestScope] = useState(filterRequestScope);
    if (filterRequestScope !== lastFilterRequestScope) {
        setLastFilterRequestScope(filterRequestScope);
        if (mobileConsoleMode !== 'archive' || engine.sideTab !== 'inventory') setInventoryFilterRequest(null);
    }
    const handleOpenEquipment = useCallback(() => {
        handleOpenArchiveTab('equipment');
    }, [handleOpenArchiveTab]);
    const closeMobileArchive = useCallback(() => setMobileConsoleMode('log'), []);
    // 2026-10 데스크톱 배치(VD-04 · UX-12): 1024px 이상은 세 칸 — 모험 기록이 늘 열린 오른쪽 열이라 '뒤로'가 닫을 콘솔이 없다.
    const isDesktopWindow = useDesktopLayout();
    // 2026-12 넓은 지도 화면(ONE_WORLD_PLAN §4.10): 데스크톱에서도 휴대폰과 같은 세계 화면을 창의 왼쪽 전부로 그리고, 영웅 화면이 오른쪽에 늘 서 있다.
    const worldOnDesktop = isDesktopWindow && usesWorldShell(engine.player);
    const isDesktopLayout = isDesktopWindow && !worldOnDesktop;
    const archiveCovers = mobileConsoleMode === 'archive' && !isDesktopWindow;
    usePlatformBackHandler(archiveCovers, closeMobileArchive, 30);

    const acknowledgeStoryBeat = (storyBeat: MilestoneStoryBeat | null) => {
        if (storyBeat?.id) engine.actions.acknowledgeMilestoneStoryBeat?.(storyBeat.id);
    };

    const closeExpeditionDebrief = () => {
        acknowledgeStoryBeat(debriefStoryBeat);
        engine.actions.closeExpeditionDebrief?.();
    };

    const runExpeditionReturnAction = () => {
        if (!expeditionReturnAction) return;

        switch (expeditionReturnAction.kind) {
            case 'claim_quest':
                if (expeditionReturnAction.questId != null) engine.actions.completeQuest?.(expeditionReturnAction.questId);
                break;
            case 'rest':
                engine.actions.rest?.();
                break;
            case 'open_equipment':
                handleOpenArchiveTab('equipment');
                break;
            case 'open_inventory':
                handleOpenInventory(expeditionReturnAction.inventoryFilter);
                break;
            case 'open_shop':
                // Wave 17 I1: 상점 진입은 액션이 소유한다(가드 포함) — UI와 터미널이
                //   같은 경로를 쓰게 해서 한쪽에만 가드가 있는 상태를 없앤다.
                engine.actions.openShop?.();
                break;
            case 'open_crafting':
                engine.actions.setGameState?.(GS.CRAFTING);
                break;
            case 'open_quest_board':
                engine.actions.setGameState?.(GS.QUEST_BOARD);
                break;
            default:
                return;
        }

        closeExpeditionDebrief();
    };

    // 2026-11 H1 연속 탐험: 판단을 기다리는 화면(원정 정리 · 이야기 카드 · 장 선택 · 거울 · 교환소 · 휴대폰 기록 창)이 덮으면 멈춘다.
    //   처치 박자(결과 카드를 띄우기 전) 동안은 다음 걸음을 미룬다. 토글은 화면 상태다 — 세이브 봉투 밖.
    const autoExploreBlocked = showExpeditionDebrief || showStandaloneStory || showChapterPick || showFieldTrait || mirrorPanelOpen || premiumShopOpen
        || showDailyTrialSheet || showDailyTrialLeave
        || archiveCovers;
    // 2026-11 지역 지도 걷기(docs/OVERWORLD_WALK_DESIGN_2026-11.md): 지도 지역의 조우는 걷기에서 나온다 — 처리할 일(조우 · 출구 · 미믹)과
    //   지도 자동 탐험을 이 훅이 넘긴다. 연속 탐험(H1)은 지도 지역에서 쉰다(걷지 않고 탐험하면 지도를 건너뛴다).
    // 묘비 앞에서 기도하는 동안 자동 걷기는 기다린다
    const praying = usePrayerBeat(engine.player, engine.presentationEpoch, combatTimeScale);
    const fieldMap = useFieldMap({
        state: {
            gameState: engine.gameState,
            player: engine.player,
            enemy: engine.enemy,
            currentEvent: engine.currentEvent,
            pendingRelics: engine.pendingRelics,
            postCombatResult: engine.postCombatResult,
            isAiThinking: engine.isAiThinking,
        },
        seasonActive: Boolean(engine.liveConfig?.seasonEvent?.active),
        actions: {
            fieldEnter: engine.actions.fieldEnter,
            fieldStepNode: engine.actions.fieldStepNode,
            fieldOpenCache: engine.actions.fieldOpenCache,
            fieldTurnSluice: engine.actions.fieldTurnSluice,
            fieldSummit: engine.actions.fieldSummit,
            fieldStartAuto: engine.actions.fieldStartAuto,
            processFieldPending: engine.actions.processFieldPending,
            combat: engine.actions.combat,
            clearPostCombat: engine.actions.clearPostCombat,
        },
        walkOut: usesWorldShell(engine.player),
        addLog: engine.addLog,
        blocked: autoExploreBlocked,
        paused: combatStage.holdResultCards || praying,
        timeScale: combatTimeScale,
        epoch: engine.presentationEpoch,
    });

    const autoExplore = useAutoExplore({
        state: {
            gameState: engine.gameState,
            player: engine.player,
            enemy: engine.enemy,
            currentEvent: engine.currentEvent,
            pendingRelics: engine.pendingRelics,
            postCombatResult: engine.postCombatResult,
            isAiThinking: engine.isAiThinking,
        },
        actions: {
            explore: engine.actions.explore,
            combat: engine.actions.combat,
            clearPostCombat: engine.actions.clearPostCombat,
        },
        addLog: engine.addLog,
        blocked: autoExploreBlocked || fieldMap.active,
        paused: combatStage.holdResultCards,
        timeScale: combatTimeScale,
    });

    const visiblePhaseBanner = engine.enemy && phaseBanner
        && engine.enemy.name === phaseBanner.name
        && ((phaseBanner.n === 2 && engine.enemy.phase2Triggered)
            || (phaseBanner.n === 3 && engine.enemy.phase3Triggered))
        ? phaseBanner
        : null;
    // 2026-10 (감사 CL-05): 레벨업으로 전직이 새로 열린 레벨 — 레벨 상승 띠가 부제 '전직할 수 있습니다'를 단다.
    const classChangeReadyLevel = useClassChangeReadyLevel(engine.player?.level, engine.player?.job, engine.presentationEpoch);

    const seasonEvent = engine.liveConfig?.seasonEvent ?? null;
    const seasonEventEndDate = seasonEvent?.endsAt ? toSeasonEventEndDate(seasonEvent.endsAt) : null;
    const seasonEventDaysLeft = seasonEventEndDate
        ? Math.max(0, Math.ceil((seasonEventEndDate.getTime() - new Date().getTime()) / 86400000))
        : null;
    const seasonGoldBonus = Math.round(((seasonEvent?.goldMultiplier ?? 1) - 1) * 100);
    const seasonExpBonus = Math.round(((seasonEvent?.xpMultiplier ?? 1) - 1) * 100);

    // 2026-12 넓은 지도 화면(ONE_WORLD_PLAN, 설정 — 기본 켬): 길 지도 · 걷는 마을이 보이는 동안 그것이 화면 전체를 쓰고 상태 표시줄 · 조작판은 지도 위의 표시 · 아이콘이 된다.
    const worldShell = getWorldShellKind({
        player: engine.player,
        gameState: engine.gameState,
        event: engine.currentEvent,
        hasRoad: Boolean(fieldMap.active && fieldMap.node?.road),
        covered: combatStage.enemy != null || (mobileArchiveDockVisible && archiveCovers),
    });
    // 판단할 것이 없는 승리는 결과 카드 없이 지도에서 줍는다(ONE_WORLD_PLAN §4.4) — 결과를 바로 치우므로 곧장 다시 걷는다.
    // 숲 조각에서 걸으며 벤 싸움은 넓은 지도 화면을 껐어도 카드가 걸음을 멈추지 않는다.
    const wideMap = worldShell === 'field' || worldShell === 'abyss';
    const worldPickup = useWorldPickup({
        active: wideMap || Boolean(fieldMap.active && engine.combatFeedback?.slash),
        chests: wideMap,
        prayers: wideMap || fieldMap.active,
        player: engine.player,
        result: engine.postCombatResult,
        held: combatStage.holdResultCards,
        waiting: beats.slash !== null || praying,
        epoch: engine.presentationEpoch,
        timeScale: combatTimeScale,
        onTaken: engine.actions.clearPostCombat,
    });

    // 맞춰 막기(TIMED_GUARD_SPEC) — 막기 단추가 고리를 열고 무대가 그린다. 끝나면 막기를 한 번 보낸다
    const timedGuard = useTimedGuard({
        player: engine.player,
        enemy: engine.enemy,
        live: engine.gameState === GS.COMBAT,
        onGuard: (timing) => engine.actions.combat('guard', timing),
    });

    // 영웅 화면(§4.7) — 위쪽 무대가 상태 표시줄을 대신한다
    const heroScreen = usesWorldShell(engine.player) && mobileArchiveDockVisible && archiveCovers;
    // 전투 무대도 화면 가장자리까지 땅이다(§4.4) — 이름 · 레벨 한 줄은 무대 위에 뜬다
    const worldCombat = usesWorldShell(engine.player) && combatStage.enemy != null && !isPanelFocusState && !heroScreen;
    // 유물 제안은 지도 위 받침돌로 고른다(§4.3) — 처치 순간이 끝난 뒤에
    const pedestalRelics = combatStage.holdResultCards ? null : getPedestalRelics(worldShell, engine.player, engine.pendingRelics);

    // 마을 · 심연의 레벨 · 유물 순간 — 노드 지도가 없는 걷는 땅이다(길 지도의 순간은 `useFieldMap`이 맡는다). 시트 · 결과 카드가 걷힌 뒤에 보인다
    const worldMoment = useMediumMoment({
        player: engine.player,
        epoch: engine.presentationEpoch,
        climbKey: engine.player && !fieldMap.active ? getClimbKey(engine.player) : null,
        clear: (worldShell === 'town' || worldShell === 'abyss') && engine.gameState === GS.IDLE && engine.postCombatResult == null
            && !engine.pendingRelics && !combatStage.holdResultCards && !autoExploreBlocked,
    });

    // 상태 카드는 한 번만 만든다 — 모바일은 화면 위 표시줄, 데스크톱은 왼쪽 열의 카드(placement)로 같은 부품을 그린다.
    const statusBar = (
        <StatusBar
            player={engine.player}
            stats={fullStats}
            enemy={combatStage.enemy}
            enemyDefeated={combatStage.enemyDefeated}
            // slice 30 → GF-01: 이번 차례 내 타격이 치명타면 적 피해 숫자를 금빛으로 강조한다
            //   (enemy.hp 변화와 같은 dispatch의 차례 기록이라 정합 — 적 강타에는 붙지 않는다).
            enemyHitCrit={beats.hitCrit}
            enemyEvents={combatStage.slice ?? null}
            onCrystalClick={(engine.player?.premiumCurrency || 0) > 0 ? () => setPremiumShopOpen(true) : null}
            onOpenEquipment={engine.gameState === GS.COMBAT ? null : handleOpenEquipment}
            placement={isDesktopLayout ? 'column' : 'bar'}
            // 2026-11 A1: 휴대폰 전투에서는 가운데 무대가 적을 그린다(MobileGameLayout).
            enemyPlacement={isDesktopLayout ? 'inline' : 'external'}
            // 2026-11 A2: 골드 · 경험이 늘어난 순간 값 옆에 +N — 복원으로 바뀐 값은 띄우지 않는다.
            presentationEpoch={engine.presentationEpoch}
        />
    );

    const liveBanners = (
        <>
            {/* cycle 266: liveConfig.announcement 배너 — admin이 SystemTab에서 설정한 공지를
                플레이어에게 표시. 빈 문자열 / 미정의 시 미표시 (silence over noise). */}
            {engine.liveConfig?.announcement && (
                <div
                    data-testid="live-config-announcement"
                    className="ae-well flex items-start gap-2 rounded-ae-md px-3 py-2 text-[12px] leading-snug text-ae-ink"
                >
                    <Megaphone size={14} aria-hidden="true" className="mt-[2px] shrink-0 text-ae-ether-hi" />
                    <span className="sr-only">{MSG.SHELL_ANNOUNCEMENT_LABEL}</span>
                    <span className="min-w-0">{engine.liveConfig.announcement}</span>
                </div>
            )}

            {/* 시즌 이벤트 배너 */}
            {seasonEvent?.active && (
                <div data-testid="season-event-banner" className="ae-well flex flex-wrap items-center justify-between gap-2 rounded-ae-md px-3 py-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <Sparkles size={14} aria-hidden="true" className="shrink-0 text-ae-gold" />
                        <span className="min-w-0 text-[12px] font-semibold text-ae-gold-text">
                            {MSG.SHELL_SEASON_EVENT_ACTIVE(seasonEvent.name || MSG.SHELL_SEASON_EVENT_FALLBACK_NAME)}
                        </span>
                        {seasonEventDaysLeft != null && (
                            <span className="ae-chip">
                                <CalendarClock size={12} aria-hidden="true" className="ae-chip-icon" />
                                {MSG.SHELL_SEASON_EVENT_DAYS_LEFT(seasonEventDaysLeft)}
                            </span>
                        )}
                        {seasonGoldBonus > 0 && <span className="ae-chip ae-chip-gold tabular-nums">{MSG.SEASON_EVENT_GOLD_BONUS(seasonGoldBonus)}</span>}
                        {seasonExpBonus > 0 && <span className="ae-chip ae-chip-ether tabular-nums">{MSG.SEASON_EVENT_EXP_BONUS(seasonExpBonus)}</span>}
                    </div>
                    {seasonEvent.bonusMap && (
                        <ActionButton
                            variant="glass"
                            className="shrink-0"
                            label={MSG.SHELL_SEASON_EVENT_MOVE(seasonEvent.bonusMap)}
                            onClick={() => { if (seasonEvent.bonusMap) engine.actions.move(seasonEvent.bonusMap); }}
                        />
                    )}
                </div>
            )}
        </>
    );

    const dailyTrialHud = trialWalking && dailyTrial && (
        <DailyTrialHud
            map={engine.player.trialRun?.map ?? 1}
            actions={dailyTrial.actions}
            onLeave={() => setDailyTrialLeaveOpen(true)}
        />
    );

    const premiumShop = premiumShopOpen && (
        <Suspense fallback={null}>
            <PremiumShop
                player={engine.player}
                onClose={() => setPremiumShopOpen(false)}
                onExpandInventory={() => { engine.actions.expandInventory?.(); }}
                onPurchaseSynthProtect={() => { engine.actions.purchaseSynthProtect?.(); }}
                onPurchaseRevive={() => { engine.actions.purchaseRevive?.(); }}
                onPurchaseTitle={(id) => { engine.actions.purchaseCosmeticTitle?.(id); }}
            />
        </Suspense>
    );

    return (
    <MotionConfig reducedMotion="user">
      <AutoExploreContext.Provider value={autoExplore}>
      <FieldMapContext.Provider value={fieldMap}>
      <TimedGuardContext.Provider value={timedGuard}>
        <MainLayout visualEffect={visualEffect} readabilityMode={readabilityMode} regionTheme={regionTheme} combatSpeedFast={isCombatSpeedFast(engine.player)} bleed={worldOnDesktop || worldShell !== null || heroScreen || worldCombat}>
            {/* VD-14: 바탕은 MainLayout 한 곳(앱 바탕 · 지역 빛 · 비네트)이 그린다 — 여기서 같은 빛 번짐을 다시 깔지 않는다. */}
            <main id={MAIN_CONTENT_ID} tabIndex={-1} className={`relative z-10 flex min-h-0 min-w-0 flex-1 flex-col gap-1.5 focus-visible:outline-none ${worldCombat ? 'ae-world-combat' : ''}${worldCombat && dailyTrialHud ? ' has-trial-hud' : ''}`.trim()}>
                {isDesktopLayout ? (
                    <>
                        <DesktopGameLayout
                            engine={engine}
                            fullStats={fullStats}
                            damageAmount={damageAmount}
                            isPanelFocusState={isPanelFocusState}
                            mobileArchiveDockVisible={mobileArchiveDockVisible}
                            handleQuickSlotUse={handleQuickSlotUse}
                            damageFlash={damageFlash}
                            healFlash={healFlash}
                            statusBar={statusBar}
                            banners={<>{liveBanners}{dailyTrialHud}</>}
                            mobileConsoleMode={mobileConsoleMode}
                            setMobileConsoleMode={setMobileConsoleMode}
                            onOpenMirror={() => setMirrorPanelOpen(true)}
                            onOpenCrystalExchange={() => setPremiumShopOpen(true)}
                            onOpenDailyTrial={() => setDailyTrialSheetOpen(true)}
                            inventoryFilterRequest={inventoryFilterRequest}
                            slash={beats.slash}
                            pickup={worldPickup.moment}
                        />
                        {premiumShop}
                    </>
                ) : (
                    <DesktopWorldFrame
                        active={worldOnDesktop}
                        bleed={worldShell !== null || worldCombat}
                        engine={engine}
                        fullStats={fullStats}
                        archiveAvailable={!isPanelFocusState && mobileArchiveDockVisible}
                        mobileConsoleMode={mobileConsoleMode}
                        setMobileConsoleMode={setMobileConsoleMode}
                        inventoryFilterRequest={inventoryFilterRequest}
                    >
                        {!worldShell && !heroScreen && statusBar}
                        {!worldShell && !heroScreen && liveBanners}
                        {/* 걷는 동안의 시련 줄은 지도 위 표시 아래에 선다 — 영웅 화면은 닫으면 돌아온다 */}
                        {!worldShell && !heroScreen && dailyTrialHud}
                        {premiumShop}
                        <MobileGameLayout
                            engine={engine}
                            fullStats={fullStats}
                            combatStage={combatStage}
                            enemyHitCrit={beats.hitCrit}
                            damageAmount={damageAmount}
                            isPanelFocusState={isPanelFocusState}
                            mobileArchiveDockVisible={mobileArchiveDockVisible}
                            handleQuickSlotUse={handleQuickSlotUse}
                            damageFlash={damageFlash}
                            healFlash={healFlash}
                            mobileConsoleMode={archiveCovers ? 'archive' : 'log'}
                            setMobileConsoleMode={setMobileConsoleMode}
                            onOpenMirror={() => setMirrorPanelOpen(true)}
                            onOpenCrystalExchange={() => setPremiumShopOpen(true)}
                            onOpenDailyTrial={() => setDailyTrialSheetOpen(true)}
                            inventoryFilterRequest={inventoryFilterRequest}
                            worldShell={worldShell}
                            worldBanners={liveBanners}
                            worldTrialHud={dailyTrialHud}
                            worldPickup={worldPickup.moment}
                            worldRelics={pedestalRelics}
                            worldMoment={worldMoment}
                            slash={beats.slash}
                        />
                    </DesktopWorldFrame>
                )}
            </main>

            {/* Floating overlays */}
            {/* 넓은 지도 화면은 자기 알림 줄이 주운 것을 읽는다 — 틀 안의 지도에서 걸으며 벤 싸움 · 묘비 앞의 기도는 여기가 읽는다. */}
            {!wideMap && fieldMap.active && (
                <p role="status" data-testid="slash-pickup-status" className="sr-only">{worldPickup.moment && getPickupText(worldPickup.moment)}</p>
            )}
            {/* 2026-10 (감사 GF-08 · GF-09): 보스 · 우두머리 등장과 유물 획득 순간 — 레벨 상승 띠가 떠 있으면 그 아래. */}
            <MomentBanners
                enemy={engine.gameState === GS.COMBAT ? engine.enemy : null}
                relics={engine.player?.relics}
                presentationEpoch={engine.presentationEpoch}
                belowLevelUp={levelUpBanner != null}
                player={engine.player}
                belowHud={worldShell !== null}
                timeScale={combatTimeScale}
                overStage={!isDesktopLayout && engine.gameState === GS.IDLE && engine.postCombatResult == null && !engine.pendingRelics && !autoExploreBlocked}
                suppressStageItems={engine.postCombatResult != null || worldPickup.moment != null || engine.gameState === GS.SHOP || engine.gameState === GS.COMBAT}
            />
            {/* 2026-11 A1: 싸우는 동안 내 피해 · 회복 숫자는 조작판의 내 생명 막대 옆에서 뜬다(CombatVitalsStrip) — 화면 가운데에는 적 무대가 있다. */}
            {damageAmount && engine.gameState !== GS.COMBAT && <DamageNumber amount={damageAmount} claimed={beats.slash !== null} />}
            <LevelUpBanner level={levelUpBanner} classChangeReady={isLevelUpClassChangeReady(levelUpBanner, classChangeReadyLevel)} belowHud={worldShell !== null} />
            <CritPulse active={beats.critPulse} durationMs={pulseMs} />
            <CritPulse active={beats.heavyPulse} tone="heavy" durationMs={pulseMs} />
            {/* GF-02: 처치 순간에는 손가락 아래가 이미 대기 화면(탐험 · 휴식 · 출발)이다 — 공격을 연타한 손이 그 단추를
                누르지 않게 그 짧은 박자 동안 화면 입력을 받아 낸다(결과 카드 · 유물 선택은 박자 뒤에 연다). */}
            {combatStage.holdResultCards && (
                <div data-testid="kill-beat-input-guard" aria-hidden="true" className="fixed inset-0 z-[45]" />
            )}
            {/* GF-11: 화면 낭독기에 이번 차례 요약 — 새 차례마다 바꿔 끼워 같은 문장도 다시 읽는다. */}
            <div data-testid="combat-announcer" role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {beats.announcement && <span key={beats.announcementKey ?? undefined}>{beats.announcement}</span>}
            </div>
            <PhaseBanner phase={visiblePhaseBanner} />

            {/* GF-02: 처치 순간이 끝난 뒤에 고를 것 · 결과 카드를 띄운다. */}
            {engine.pendingRelics && !combatStage.holdResultCards && !pedestalRelics && (
                <Suspense fallback={null}>
                    <RelicChoicePanel
                        pendingRelics={engine.pendingRelics}
                        dispatch={engine.dispatch}
                        player={engine.player}
                        stats={fullStats}
                    />
                </Suspense>
            )}

            {engine.postCombatResult && !combatStage.holdResultCards && !worldPickup.takesResult && (
                <Suspense fallback={null}>
                    <PostCombatCard
                        result={engine.postCombatResult}
                        onClose={() => engine.actions.clearPostCombat?.()}
                        onOpenInventory={handleOpenInventory}
                        onExplore={getPostCombatExploreAction(engine.gameState, engine.player, engine.actions.explore)}
                        timeScale={combatTimeScale}
                    />
                </Suspense>
            )}

            {showExpeditionDebrief && expeditionSummary && expeditionReturnAction && (
                <Suspense fallback={null}>
                    <ExpeditionDebriefCard
                        summary={getVisibleExpeditionSummary(engine.player, expeditionSummary)}
                        recommendation={expeditionReturnAction}
                        journeyJob={expeditionJob}
                        journey={expeditionJob ? engine.player.classJourney?.byJob[expeditionJob] : undefined}
                        storyBeat={debriefStoryBeat}
                        onClose={closeExpeditionDebrief}
                        onPrimaryAction={runExpeditionReturnAction}
                        returnSupplyReward={returnSupplyReward}
                        daily={getDailyMissionSummary(engine.player, new Date())}
                        chapterRecaps={getExpeditionChapterRecaps(engine.player, expeditionSummary.id)}
                    />
                </Suspense>
            )}

            {showStandaloneStory && standaloneStoryBeat && !combatStage.holdResultCards && (
                <Suspense fallback={null}>
                    <MilestoneStoryCard
                        story={standaloneStoryBeat}
                        location={getVisibleLocationName(engine.player, engine.player.loc)}
                        onClose={() => acknowledgeStoryBeat(standaloneStoryBeat)}
                    />
                </Suspense>
            )}

            {showChapterPick && !combatStage.holdResultCards && (
                <Suspense fallback={null}>
                    <ChapterPickPanel player={engine.player} dispatch={engine.dispatch} />
                </Suspense>
            )}

            {showFieldTrait && !combatStage.holdResultCards && (
                <Suspense fallback={null}>
                    <FieldTraitPanel player={engine.player} onChoose={engine.actions.fieldChooseTrait} />
                </Suspense>
            )}

            {engine.bootStage === 'ready' && engine.player && !showExpeditionDebrief && !showStandaloneStory && !showChapterPick && !showFieldTrait && (
                <ReturnBriefingGate
                    player={engine.player}
                    maxHp={fullStats?.maxHp}
                    onOpenGoals={() => handleOpenArchiveTab('quest')}
                />
            )}

            {engine.gameState === GS.ASCENSION && (
                <Suspense fallback={null}>
                    <AscensionScreen
                        player={engine.player}
                        actions={engine.actions}
                        onOpenMirror={() => setMirrorPanelOpen(true)}
                    />
                </Suspense>
            )}

            {engine.gameState === GS.TRUE_ENDING && (
                <Suspense fallback={null}>
                    <TrueEndingScreen
                        player={engine.player}
                        actions={engine.actions}
                    />
                </Suspense>
            )}

            {showDailyTrialSheet && (
                <Suspense fallback={null}>
                    <DailyTrialSheet player={engine.player} controls={dailyTrialControls} onClose={() => setDailyTrialSheetOpen(false)} />
                </Suspense>
            )}

            {showDailyTrialLeave && (
                <DailyTrialLeaveDialog
                    onStay={() => setDailyTrialLeaveOpen(false)}
                    onLeave={() => {
                        setDailyTrialLeaveOpen(false);
                        dailyTrialControls.abandon();
                    }}
                />
            )}

            {dailyTrial?.result && engine.gameState === GS.TRIAL_RESULT && (
                <Suspense fallback={null}>
                    <DailyTrialResult slot={dailyTrial} onReturn={dailyTrialControls.end} />
                </Suspense>
            )}

            {engine.duel?.result && engine.gameState === GS.TRIAL_RESULT && !combatStage.holdResultCards && (
                <Suspense fallback={null}>
                    <DuelResult slot={engine.duel} onReturn={engine.actions.endDuel} />
                </Suspense>
            )}

            <LegendaryDropOverlay item={legendaryDrop} onDismiss={dismissLegendaryDrop} timeScale={combatTimeScale} />

            {/* 에테르 거울은 승천 화면(z-200) 위에서도 열려야 하므로 오버레이 중 가장 마지막에 그린다. */}
            {mirrorPanelOpen && (
                <Suspense fallback={null}>
                    <MirrorPanel
                        player={engine.player}
                        onClose={() => setMirrorPanelOpen(false)}
                        onPurchase={(nodeId) => { engine.actions.purchaseMirrorNode?.(nodeId); }}
                    />
                </Suspense>
            )}
        </MainLayout>
      </TimedGuardContext.Provider>
      </FieldMapContext.Provider>
      </AutoExploreContext.Provider>
    </MotionConfig>
    );
};

export default GameRoot;
