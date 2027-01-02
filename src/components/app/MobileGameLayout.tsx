import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { getWalkingCompanion } from '../../systems/companionGrowth';
import { motion as Motion } from 'framer-motion';
import { GS } from '../../reducers/gameStates';
import TerminalView from '../TerminalView';
import ControlPanel from '../ControlPanel';
import EnemyStatus from '../combat/EnemyStatus';
import FieldStage from '../field/FieldStage';
import NodeMapView from '../field/NodeMapView';
import FieldAltarOverlay from '../field/FieldAltarOverlay';
import FieldRoadView from '../field/FieldRoadView';
import WorldShell from '../world/WorldShell';
import WorldAbyssShell from '../world/WorldAbyssShell';
import WorldTownShell from '../world/WorldTownShell';
import TownStage from '../town/TownStage';
import { TownFacilitySlotContext } from '../town/townFacilitySlot';
import { useFieldMapControl } from '../field/fieldMapContext';
import { isFieldStageMode, isTownStageMode } from '../../utils/fieldStage';
import { getCombatTimeScale } from '../../utils/playerSettings';
import { getEnemyRank } from '../../utils/enemyRank';
import { useHeldHeight } from '../../hooks/useHeldHeight';
import { useStageGround } from '../../hooks/useStageGround';
import { useStageMeeting } from '../../hooks/useStageMeeting';
import { useStageSheetPreload } from '../../hooks/useStageSheetPreload';
import { getEnemyIntent } from '../../utils/enemyIntent';
import { isSetPieceEnemy } from '../../utils/sliceCombatView';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { usePreloadPostCombatCard, useStageEnterClass } from './stageLayoutHooks';
import type { FullStats, Item, Relic } from '../../types/index.js';
import type { useGameEngine } from '../../hooks/useGameEngine';
import type { useDamageFlash } from '../../hooks/useDamageFlash';
import type { SlashMoment } from '../../hooks/useCombatFeedbackBeats';
import type { CombatStageView } from '../../utils/combatPresentation';
import type { InventoryFilterRequest } from '../../utils/inventoryFilters';
import { getAbyssRoom } from '../../systems/abyssRoom';
import { usesWorldShell, type WorldShellKind } from '../../utils/worldShell';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';
import type { MediumMoment } from '../../utils/momentScale';
import type { TownSpotId } from '../../data/townMaps';

const Dashboard = lazy(() => import('../Dashboard'));

// 모험 기록을 받는 동안의 자리 — 데스크톱 배치(app/desktop/DesktopGameLayout)의 오른쪽 칸도 같은 자리를 쓴다.
export const DashboardFallback = () => (
    <div
        aria-hidden="true"
        className="ae-card is-quiet animate-pulse shrink-0 rounded-ae-lg px-3 py-2.5 min-h-[4.5rem]"
    />
);

/** `useGameEngine`이 반환하는 실제 모양 — type-only import라 훅 모듈이 로드되지 않는다. */
type GameEngine = ReturnType<typeof useGameEngine>;

interface MobileGameLayoutProps {
    engine: GameEngine;
    fullStats: FullStats;
    isPanelFocusState: boolean;
    mobileArchiveDockVisible: boolean;
    handleQuickSlotUse: (item: Item, idx: number) => void;
    damageFlash: boolean;
    healFlash: boolean;
    mobileConsoleMode: string;
    setMobileConsoleMode: (mode: string) => void;
    onOpenMirror: () => void;
    onOpenCrystalExchange: () => void;
    onOpenDailyTrial: () => void;
    /** 싸우는 중이면 살아 있는 적, 처치 순간이면 쓰러진 적 — 있으면 기록 창 자리에 무대를 세운다(2026-11 A1). */
    combatStage?: CombatStageView;
    enemyHitCrit?: boolean;
    damageAmount?: ReturnType<typeof useDamageFlash>['damageAmount'];
    /** 가방을 이 분류로 열어 달라는 마지막 요청(결과 카드 · 원정 정리의 '회복 아이템 확인'). */
    inventoryFilterRequest?: InventoryFilterRequest | null;
    /** 넓은 지도 화면(ONE_WORLD_PLAN) — 길 지도나 걷는 마을이 화면 전체를 쓰고 조작판 · 상태 표시줄 대신 그 위의 표시 · 아이콘을 쓴다(`utils/worldShell.ts`). */
    worldShell?: WorldShellKind | null;
    /** 넓은 지도 화면의 공지 · 시즌 이벤트 띠 */
    worldBanners?: ReactNode;
    /** 넓은 지도 화면의 오늘의 시련 줄 */
    worldTrialHud?: ReactNode;
    /** 넓은 지도 화면에서 방금 주운 것 — 판단할 것이 없는 승리 · 상자(`hooks/useWorldPickup.ts`) */
    worldPickup?: WorldPickupMoment | null;
    /** 지도 위 받침돌로 고르는 유물 제안(`getPedestalRelics`) */
    worldRelics?: Relic[] | null;
    /** 마을 · 심연에서 지금 보일 순간(레벨 · 축복 · 유물) — 길 지도의 순간은 `fieldMap.node.moment`다 */
    worldMoment?: MediumMoment | null;
    /** 방금 걸으며 벤 적(숲 조각) — 지도 위에서 튀었다 사라진다 */
    slash?: SlashMoment | null;
}

const MobileGameLayout = ({
    engine, fullStats,
    isPanelFocusState: focusState, mobileArchiveDockVisible,
    handleQuickSlotUse,
    damageFlash, healFlash,
    mobileConsoleMode,
    setMobileConsoleMode,
    onOpenMirror,
    onOpenCrystalExchange,
    onOpenDailyTrial,
    combatStage,
    enemyHitCrit = false,
    damageAmount = null,
    inventoryFilterRequest = null,
    worldShell = null,
    worldBanners = null,
    worldTrialHud = null,
    worldPickup = null,
    worldRelics = null, worldMoment = null,
    slash = null,
}: MobileGameLayoutProps) => {
    const isCombat = engine.gameState === GS.COMBAT;
    // 2026-12 넓은 지도 화면: 마을 시설 · 지도 위 사건은 아래 시트로 연다 — 화면을 통째로 쓰는 집중 화면이 아니다.
    const worldTown = worldShell === 'town';
    const isPanelFocusState = focusState && worldShell === null;
    // 2026-11 디자인 고도화 A1: 전투(와 처치 순간)에는 기록 창 자리의 위쪽이 적 무대이고, 기록은 아래 두세 줄 띠다.
    //   전체 기록을 펼치면 띠가 무대 쪽으로 커진다(무대는 최소 높이까지 줄어든다).
    const stageEnemy = !isPanelFocusState ? combatStage?.enemy ?? null : null;
    // 2026-12 조우 무대: 땅은 걷던 지도의 바이옴 · 하늘 그대로다(길 잃은 여행이면 어디인지 말하지 않는 땅).
    const stageLive = Boolean(stageEnemy && !combatStage?.enemyDefeated);
    const stageSetting = useStageGround({ present: Boolean(stageEnemy), live: stageLive, epoch: engine.presentationEpoch }, engine.player);
    // 처치 순간 조작판의 높이가 달라져도 무대는 그대로다 — 쓰러지는 적과 주인공이 함께 내려앉지 않는다.
    const dockRef = useHeldHeight(stageLive, Boolean(stageEnemy) && !stageLive);
    const combatTimeScale = getCombatTimeScale(engine.player);
    // 만나는 순간 — 적이 없던 무대에 적이 나타난 그 한 번만(복원 · 첫 그림은 아니다).
    const stageMeeting = useStageMeeting({
        live: stageLive,
        heavy: getEnemyRank(stageEnemy) !== 'normal' || isSetPieceEnemy(stageEnemy),
        epoch: engine.presentationEpoch,
        turnKey: engine.combatFeedback?.key ?? null,
        timeScale: combatTimeScale,
    });
    // A4: 적의 다음 행동 · 예상 피해는 무대가 보인다(조작판의 판단 요약 세 칸을 대신한다). 처치 순간에는 없다.
    const stageIntent = stageEnemy && stageLive ? getEnemyIntent(engine.player, stageEnemy) : null;
    // 2026-12 전투 무대 옆 시점(컨셉 D) — 무대 왼쪽의 주인공은 필드 · 길 지도와 같은 정식 초상화다.
    const stageHeroSrc = useMemo(
        () => getAvatarSpriteCandidates(deriveCharacterAppearance(engine.player))[0] ?? null,
        [engine.player],
    );
    useStageSheetPreload(engine.player.loc, stageHeroSrc);
    // A2: 사냥 지역의 대기 화면은 기록 창 자리의 위쪽이 필드 무대(지역 · 주인공 · 방금의 발견)이고, 기록은 아래 띠다.
    const showFieldStage = !isPanelFocusState && !stageEnemy && isFieldStageMode(engine.player, engine.gameState);
    // 2026-11 지역 지도 걷기: 지도 지역의 대기 화면은 무대 대신 지도다(기록 띠는 아래에 그대로).
    const fieldMap = useFieldMapControl();
    const showFieldMap = showFieldStage && Boolean(fieldMap?.active && fieldMap.node);
    // 2026-12 넓은 지도 화면: 지도가 화면 전체를 쓴다 — 아래 조작판 자리는 없고, 이동 화면만 지도 위의 시트로 온다.
    const worldNode = worldShell === 'field' && fieldMap?.active && fieldMap.node?.road ? fieldMap.node : null;
    // 2026-11 마을 무대: 안전지대의 대기 화면도 위쪽이 마을 그림 · 주인공이고, 기록은 아래 띠다(필드 무대와 같은 칸 · 같은 접힘 규칙).
    const showTownStage = !isPanelFocusState && !stageEnemy && !showFieldStage && isTownStageMode(engine.player, engine.gameState);
    const showScene = showFieldStage || showTownStage || worldShell !== null;
    // 2026-12 걷는 마을: 마을 무대 자리에 걸어 다니는 마을이 서고, 시설은 건물이다 — 조작판이 없는 것은 사냥 지역과 같다.
    // 혼돈의 심연은 노드 지도 대신 그 층의 방을 걷는다
    const worldRoom = worldShell === 'abyss' ? getAbyssRoom(engine.player) : null;
    const worldScreen = worldNode !== null || worldTown || worldRoom !== null;
    // 이동(갈림길 고르기) 중의 무대는 보기만 한다 — 걷기 · 출구 · 이야기 카드 단추가 눌리지 않고 초점도 받지 않는다.
    const stageInert = engine.gameState === GS.MOVING;
    const archiveAvailable = !isPanelFocusState && mobileArchiveDockVisible;
    const modeEnterClass = useStageEnterClass(engine.gameState);
    usePreloadPostCombatCard(isCombat);
    // Dashboard.runtime(SystemTabRuntime)이 읽지 않는 mobileArchiveDockVisible도 실어 보낸다 —
    //   변수에 먼저 담아 전달해 object literal 초과 속성 검사(엄격 리터럴 체크)를 피한다.
    const dashboardRuntime = {
        syncStatus: engine.syncStatus,
        gameState: engine.gameState,
        isAiThinking: engine.isAiThinking,
        viewport: 'mobile',
        mobileArchiveDockVisible,
        onOpenMirror,
        onOpenCrystalExchange,
    };
    const showArchiveConsole = archiveAvailable && mobileConsoleMode === 'archive';
    // Wave 19 K2: 게이트는 `openArchive` 액션이 소유한다 — 여기서 직접 dispatch하면
    //   GameRoot의 같은 복제(Wave 17 I1의 "3줄이 두 곳" 모양)가 그대로 남는다.
    const openArchiveConsole = (tab?: string) => {
        // onClick 등에서 이벤트 객체를 그대로 전달하는 것을 방지 (기본값이 event 객체로 덮이면 안 됨)
        const target = typeof tab === 'string' ? tab : 'inventory';
        if (engine.actions.openArchive(target)) setMobileConsoleMode('archive');
    };

    // 대기 · 전투 · 이동의 조작판 — 넓은 지도 화면에서는 이동 화면(갈림길)과 마을 시설만 지도 위의 시트로 쓴다
    const fieldPanel = (
        <ControlPanel
            gameState={engine.gameState}
            player={engine.player}
            enemy={engine.enemy}
            actions={engine.actions}
            setGameState={engine.actions.setGameState}
            onOpenMirror={onOpenMirror}
            onOpenCrystalExchange={onOpenCrystalExchange}
            onOpenDailyTrial={onOpenDailyTrial}
            shopItems={engine.shopItems}
            grave={engine.grave}
            isAiThinking={engine.isAiThinking}
            currentEvent={engine.currentEvent}
            stats={fullStats}
            onOpenArchiveConsole={openArchiveConsole}
            damageFlash={damageFlash}
            healFlash={healFlash}
            damageAmount={isCombat ? damageAmount : null}
        />
    );

    // 2026-12 글 흔적 걷어내기 V3: 닫은 마을 이야기 카드 — 무대가 다시 마운트돼도 그대로 닫혀 있다(표시 상태, 세이브 밖).
    const [dismissedTownStoryId, setDismissedTownStoryId] = useState<string | null>(null);

    // 걷는 마을에서 마지막에 선 문 앞 — 시설 · 기록을 다녀오면 그 앞에 다시 선다(화면 상태, 세이브 밖). 다른 지역에 다녀오면 입구다.
    const [townSpot, setTownSpot] = useState<{ readonly loc: string | undefined; readonly spot: TownSpotId } | null>(null);
    if (townSpot && townSpot.loc !== engine.player.loc) setTownSpot(null);

    // 2026-12 살아 있는 마을: 마을 무대가 연 시설 배지 자리 — 조작판이 그 자리에 시설을 그린다(무대가 없으면 null → 접히는 묶음).
    const [townFacilitySlotElement, setTownFacilitySlotElement] = useState<HTMLElement | null>(null);
    const townFacilitySlot = useMemo(
        () => ({ slot: townFacilitySlotElement, setSlot: setTownFacilitySlotElement }),
        [townFacilitySlotElement],
    );

    return (
        <TownFacilitySlotContext.Provider value={townFacilitySlot}>
        <Motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
            className={`relative z-10 flex min-h-0 min-w-0 flex-1 w-full flex-col ${isPanelFocusState ? 'overflow-hidden gap-1.5' : 'gap-1'} ${damageFlash ? 'ring-2 ring-ae-threat/30 rounded-ae-lg' : ''} ${healFlash ? 'ring-2 ring-ae-good/30 rounded-ae-lg' : ''}`}
        >
            {!isPanelFocusState && (
                showArchiveConsole ? (
                    <Suspense fallback={archiveAvailable ? <DashboardFallback /> : null}>
                        <Dashboard
                            onReturnToLog={() => setMobileConsoleMode('log')}
                            player={engine.player}
                            grave={engine.grave}
                            sideTab={engine.sideTab}
                            setSideTab={engine.actions.setSideTab}
                            actions={engine.actions}
                            stats={fullStats}
                            quickSlots={engine.quickSlots}
                            runtime={dashboardRuntime}
                            inventoryFilterRequest={inventoryFilterRequest}
                            layout={usesWorldShell(engine.player) ? 'hero' : 'sheet'}
                        />
                    </Suspense>
                ) : (
                    // 2026-10-26 iPhone 수용: 마을 시설을 펼치면 조작판이 기록 창 최소 높이(240)와 함께 화면을 51px 넘쳐
                    //   마지막 줄(제작 · 에테르 거울)이 홈 표시줄 위에 걸렸다(402×874, 안전 영역 62/34) — 펼친 동안만 양보한다.
                    //   소유자 결정 2026-10-26 D2: 에테르 교환소가 일곱째 시설이 되어 세 열 격자가 셋째 줄을 얻었다 — 112px로는 375×812 mini에서
                    //   46px 넘쳐 펼친 동안의 양보를 56px로 내렸다(시설을 고르는 동안 기록 창은 두 줄 남는다).
                    //   소유자 결정 2026-10-26 D14: 필드(조작판에 필드 독이 있을 때)에서는 임무 추적 · 신호 줄 · 독 두 줄이 240 최소 높이와 함께
                    //   390×844(안전 영역 47/34)에서 독 둘째 줄(이동 · 지도 · 정찰 · 가방)을 화면 밖으로 밀었다(탐험 뒤 최대 67px 넘침) —
                    //   필드에서는 96px까지 양보한다 — 375×812 mini에서 탐험 뒤 132px로도 28px 넘쳤다(기록 창은 여전히 flex-1이라 남는 높이를 그대로 채운다).
                    // 무대(전투 A1 · 필드 A2)는 같은 칸 안에 조건부로 끼우고, 기록 창은 언제나 같은 자리에 둔다 — 갈래마다 따로 그리던 동안
                    //   전투 ↔ 필드 ↔ 마을 전환마다 TerminalView가 다시 마운트되어 화면 낭독기 차례 알림의 생명 줄 · 기록 펼침 · 스크롤이 초기화됐다
                    //   (e2e overlay-dialog-focus '전투 차례는 … 기록 줄을 더하지 않고 실린다').
                    <div
                        data-testid={worldScreen ? 'world-stage-column' : stageEnemy ? 'combat-stage' : showFieldStage ? 'field-stage-column' : showTownStage ? 'town-stage-column' : undefined}
                        className={worldScreen ? 'ae-world-column flex min-h-0 min-w-0 flex-1 flex-col' : stageEnemy
                            ? 'ae-combat-stage-column order-1 flex min-h-[116px] min-w-0 flex-1 flex-col gap-1.5'
                            : showScene
                                ? `ae-field-stage-column flex min-w-0 flex-1 flex-col gap-1.5 ${showTownStage ? 'is-town min-h-[96px] [&:has(~*_.ae-town-facilities[open])]:min-h-[56px]' : 'min-h-[96px]'}`
                                : `flex min-w-0 flex-1 flex-col ${isCombat ? 'order-1 min-h-[132px]' : 'min-h-[240px] min-[740px]:min-h-[280px] [&:has(~*_.ae-town-facilities[open])]:min-h-[56px] [&:has(~*_.ae-field-dock)]:min-h-[96px]'}`}
                    >
                        {stageEnemy && (
                            <div className="ae-combat-stage-slot flex min-h-[116px] min-w-0 flex-1">
                                <EnemyStatus
                                    enemy={stageEnemy}
                                    enemyHitCrit={enemyHitCrit}
                                    defeated={Boolean(combatStage?.enemyDefeated)}
                                    layout="stage"
                                    scene={stageSetting && {
                                        setting: stageSetting,
                                        meeting: stageMeeting,
                                        feedback: engine.combatFeedback,
                                        epoch: engine.presentationEpoch,
                                        timeScale: combatTimeScale,
                                        playerMaxHp: fullStats?.maxHp ?? engine.player?.maxHp ?? 1,
                                    }}
                                    intent={stageIntent}
                                    hero={stageHeroSrc ? { src: stageHeroSrc, hit: damageFlash, attack: Boolean(combatStage?.heroAttack), companion: getWalkingCompanion(engine.player) } : null}
                                    marks={combatStage?.marks ?? []}
                                    events={combatStage?.slice ?? null}
                                />
                            </div>
                        )}
                        {worldNode && fieldMap ? (
                            <WorldShell
                                player={engine.player}
                                stats={fullStats}
                                grave={engine.grave}
                                gameState={engine.gameState}
                                actions={engine.actions}
                                fieldMap={fieldMap}
                                node={worldNode}
                                epoch={engine.presentationEpoch}
                                onOpenArchive={openArchiveConsole}
                                event={engine.currentEvent}
                                sheet={fieldPanel}
                                banners={worldBanners}
                                trialHud={worldTrialHud}
                                pickup={worldPickup}
                                relics={worldRelics}
                                slash={slash}
                                dispatch={engine.dispatch}
                            />
                        ) : worldRoom ? (
                            <WorldAbyssShell
                                player={engine.player}
                                stats={fullStats}
                                grave={engine.grave}
                                gameState={engine.gameState}
                                actions={engine.actions}
                                room={worldRoom}
                                epoch={engine.presentationEpoch}
                                onOpenArchive={openArchiveConsole}
                                event={engine.currentEvent}
                                sheet={fieldPanel}
                                banners={worldBanners}
                                pickup={worldPickup}
                                moment={worldMoment}
                                relics={worldRelics}
                                dispatch={engine.dispatch}
                            />
                        ) : worldTown ? (
                            <WorldTownShell
                                player={engine.player}
                                stats={fullStats}
                                grave={engine.grave}
                                gameState={engine.gameState}
                                actions={engine.actions}
                                logs={engine.logs}
                                epoch={engine.presentationEpoch}
                                dismissedStoryId={dismissedTownStoryId}
                                onDismissStory={setDismissedTownStoryId}
                                onOpenArchive={openArchiveConsole}
                                onOpenMirror={onOpenMirror}
                                onOpenCrystalExchange={onOpenCrystalExchange}
                                onOpenDailyTrial={onOpenDailyTrial}
                                sheet={fieldPanel}
                                banners={worldBanners}
                                startAt={townSpot?.spot ?? null}
                                moment={worldMoment}
                                busy={engine.isAiThinking}
                                onStandAt={(spot) => setTownSpot({ loc: engine.player.loc, spot })}
                            />
                        ) : showFieldMap && fieldMap?.node ? (
                            <div inert={stageInert} className="ae-field-map-slot flex min-h-0 min-w-0 flex-1">
                                {fieldMap.node.road
                                    ? <FieldRoadView player={engine.player} field={fieldMap.node.field} layout={fieldMap.node.layout} road={fieldMap.node.road} canWalk={fieldMap.canWalk} interrupted={fieldMap.interrupted} choosingRoute={stageInert} seasonActive={fieldMap.node.seasonActive} onNodeTap={fieldMap.node.walkTo} onSummitChoose={fieldMap.node.chooseSummit} target={fieldMap.node.target} tile={fieldMap.node.tile} onDrive={fieldMap.node.drive} onRelease={fieldMap.node.release} stepMs={fieldMap.node.stepMs} moment={fieldMap.node.moment} slash={slash} pickup={worldPickup} />
                                    : <NodeMapView player={engine.player} field={fieldMap.node.field} layout={fieldMap.node.layout} canWalk={fieldMap.canWalk} seasonActive={fieldMap.node.seasonActive} onNodeTap={fieldMap.node.walkTo} onSummitChoose={fieldMap.node.chooseSummit} target={fieldMap.node.target} slash={slash} pickup={worldPickup} />}
                                <FieldAltarOverlay player={engine.player} actions={engine.actions} />
                            </div>
                        ) : showFieldStage ? (
                            <div inert={stageInert} className="ae-field-stage-slot flex min-h-0 min-w-0 flex-1">
                                <FieldStage player={engine.player} logs={engine.logs} />
                            </div>
                        ) : showTownStage && (
                            <div inert={stageInert} className="ae-field-stage-slot is-town flex min-h-0 min-w-0 flex-1">
                                <TownStage player={engine.player} logs={engine.logs} dismissedStoryId={dismissedTownStoryId} onDismissStory={setDismissedTownStoryId} />
                            </div>
                        )}
                        <div className={worldScreen ? `ae-field-log-strip is-world flex min-w-0${focusState ? ' is-facility' : ''}` : stageEnemy ? 'ae-combat-log-strip flex min-w-0' : showFieldMap ? 'ae-field-log-strip is-map flex min-w-0' : showScene ? 'ae-field-log-strip flex min-w-0' : 'flex min-h-0 min-w-0 flex-1'}>
                            <TerminalView
                                logs={engine.logs}
                                gameState={engine.gameState}
                                onCommand={engine.handleCommand}
                                player={engine.player}
                                // 시설 시트가 열린 동안 빠른 칸은 없다 — 집중 화면에서와 같다
                                quickSlots={focusState ? [] : engine.quickSlots}
                                onQuickSlotUse={handleQuickSlotUse}
                                maxHp={fullStats?.maxHp}
                                hideScene={showScene}
                                // 2026-11 화면 B안: 무대(지도 · 필드 · 마을 · 전투) 아래의 기록은 한 줄 소식이다 — 전체 기록은 '지난 소식' 시트.
                                variant={showScene || stageEnemy ? 'ticker' : 'panel'}
                            />
                        </div>
                    </div>
                )
            )}
        {/* Focus state (SHOP/EVENT/etc.): ControlPanel fills all remaining space via flex-1
            on its returned panel (ShopPanel/EventPanel). Normal state: shrink-0 prevents
            action buttons from being pushed off-screen on small phones. */}
            {isPanelFocusState ? (
                <div key="focus-panel" className={`flex min-h-0 min-w-0 flex-1 flex-col ${modeEnterClass}`}>
                    <ControlPanel
                        gameState={engine.gameState}
                        player={engine.player}
                        enemy={engine.enemy}
                        actions={engine.actions}
                        setGameState={engine.actions.setGameState}
                        shopItems={engine.shopItems}
                        grave={engine.grave}
                        isAiThinking={engine.isAiThinking}
                        currentEvent={engine.currentEvent}
                        stats={fullStats}
                        onOpenArchiveConsole={openArchiveConsole}
                    />
                </div>
            ) : !showArchiveConsole && !worldScreen ? (
                // 처치 순간에는 상태가 먼저 대기로 바뀌고 무대는 남는다 — 무대가 보이는 동안 조작판은 언제나 무대 아래다(순서가 빠지면 화면이 뒤집혔다).
                <div key="field-panel" ref={dockRef} className={`ae-mobile-dock ${isCombat || stageEnemy ? 'order-2 flex shrink-0 flex-col justify-end' : 'shrink-0'} ${modeEnterClass}`}>
                    {fieldPanel}
                </div>
            ) : null}
        </Motion.div>
        </TownFacilitySlotContext.Provider>
    );
};

export default MobileGameLayout;
