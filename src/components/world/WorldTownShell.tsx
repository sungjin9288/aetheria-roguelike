import { useCallback, useMemo, useState, type ReactNode } from 'react';
import PixelIcon from '../ui/PixelIcon';
import WorldHud from './WorldHud';
import TownCompanionSheet from './TownCompanionSheet';
import TownDuelSheet from './TownDuelSheet';
import type { PlazaRanker } from '../../utils/plazaRankers';
import TownMealSheet from './TownMealSheet';
import WorldTownActions from './WorldTownActions';
import { useSheetEscape } from './useSheetEscape';
import { useWorldInsets } from './useWorldInsets';
import { buildControlButtons } from '../control/controlButtons';
import TownStoryCard from '../town/TownStoryCard';
import TownWorldView from '../town/TownWorldView';
import { MSG } from '../../data/messages';
import type { TownFacilityId, TownSpotId } from '../../data/townMaps';
import { GS, type GameMode } from '../../reducers/gameStates';
import { getOpenTownStory, isFirstJourneyIntro } from '../../utils/fieldStage';
import { normalizeGraves, type getGravesAtLoc } from '../../utils/graveUtils';
import { getActiveCompanion, getMetCompanions } from '../../systems/companion';
import { getMealMenu, getPackedMeal } from '../../systems/townMeal';
import { getWorldTownContext, getWorldTownSideAction, getWorldTownView, type WorldTownActionId } from '../../utils/worldTownActions';
import type { GameActions } from '../../hooks/actionDeps';
import type { MediumMoment } from '../../utils/momentScale';
import { getProtocolDayKey } from '../../utils/protocolCycle';
import type { PlazaGuestBook } from '../../utils/townVisitors';
import { isTownFacilitySheet } from '../../utils/worldShell';
import type { FullStats, Player } from '../../types/index.js';
import type { LogEntry } from '../../types/session.js';

interface WorldTownShellProps {
    player: Player;
    stats?: FullStats | null;
    grave: Parameters<typeof getGravesAtLoc>[0];
    gameState: GameMode;
    actions: GameActions;
    logs: readonly LogEntry[];
    /** 복원 epoch(`presentationEpoch`) */
    epoch: number | string;
    /** 닫은 이야기 카드 — 마을이 다시 그려져도 닫혀 있게 부모가 든다 */
    dismissedStoryId: string | null;
    onDismissStory: (lastLogId: string) => void;
    onOpenArchive: (tab?: string) => void;
    onOpenMirror?: () => void;
    onOpenCrystalExchange?: () => void;
    onOpenDailyTrial?: () => void;
    /** 갈림길 고르기 · 시설 화면(조작판의 것 그대로) — 마을 위의 시트로 올라온다 */
    sheet: ReactNode;
    banners?: ReactNode;
    /** 마지막에 서 있던 문 앞 — 시설 · 기록을 다녀오면 그 앞에 다시 선다(화면 상태, 부모가 든다) */
    startAt: TownSpotId | null;
    onStandAt: (id: TownSpotId) => void;
    /** 지금 보일 순간(레벨 · 축복 · 유물) — 화면이 주인공에게 다가간다 */
    moment?: MediumMoment | null;
    /** 이야기를 쓰는 중 — 그동안은 비무가 시작되지 않는다(`canBeginDuel`) */
    busy?: boolean;
}

/**
 * 걷는 마을 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.2) — 넓은 지도 화면과 같은 틀(위 표시 · 아래 아이콘) 안에서 마을을 걷는다.
 * 시설의 규칙 · 액션은 마을 조작판의 것 그대로다(`buildControlButtons`). 여기서는 어느 문 앞에 섰는지를 그 단추로 잇기만 한다.
 */
const WorldTownShell = ({
    player, stats, grave, gameState, actions, logs, epoch, dismissedStoryId, onDismissStory, onOpenArchive, onOpenMirror, onOpenCrystalExchange,
    onOpenDailyTrial, sheet, banners, startAt, onStandAt, moment = null, busy = false,
}: WorldTownShellProps) => {
    const { topRef, bottomRef, insets } = useWorldInsets();
    const choosingRoute = gameState === GS.MOVING;
    const facilityOpen = isTownFacilitySheet(gameState);
    // 여관의 한 끼 — 마을 위의 시트다. 갈림길 · 시설이 열리면 그것이 먼저다
    const [mealAsked, setMealAsked] = useState(false);
    const closeMeal = useCallback(() => setMealAsked(false), []);
    const mealOpen = mealAsked && !choosingRoute && !facilityOpen;
    // 광장의 길동무 고르기 — 한 끼와 같은 시트다
    const [companionAsked, setCompanionAsked] = useState(false);
    const closeCompanion = useCallback(() => setCompanionAsked(false), []);
    const companionOpen = companionAsked && !mealOpen && !choosingRoute && !facilityOpen;
    const [besideCompanion, setBesideCompanion] = useState<string | null>(null);
    // 광장의 플레이어에게 비무 청하기 — 시트가 열리면 지도가 멈춰 곁의 사람을 잊으므로(`inert`) 청한 사람을 따로 든다
    const [besideRanker, setBesideRanker] = useState<PlazaRanker | null>(null);
    const [rival, setRival] = useState<PlazaRanker | null>(null);
    const closeDuel = useCallback(() => setRival(null), []);
    const duelOpen = rival !== null && !mealOpen && !companionOpen && !choosingRoute && !facilityOpen;
    const covered = choosingRoute || facilityOpen || mealOpen || companionOpen || duelOpen;
    const mode = choosingRoute ? 'route' : facilityOpen ? 'facility' : mealOpen ? 'meal' : companionOpen ? 'companion' : duelOpen ? 'duel' : 'town';
    useSheetEscape(choosingRoute || facilityOpen, () => actions.setGameState(GS.IDLE));
    useSheetEscape(mealOpen, closeMeal);
    useSheetEscape(companionOpen, closeCompanion);
    useSheetEscape(duelOpen, closeDuel);
    // 바로 가기는 걷지 않고 그 문 앞에 선다 — 마을을 그 자리에서 다시 세운다(그림은 한 번 칠한 것을 쓴다)
    const [arrivals, setArrivals] = useState(0);
    // 여관에 들어갔다 나온다(§4.8) — 쉴 때마다 밤이 한 번 지나간다(표시만)
    const [nights, setNights] = useState(0);
    const [near, setNear] = useState<TownSpotId | null>(null);
    const view = useMemo(
        () => getWorldTownView({ player, stats, grave, gameState, now: new Date() }),
        [player, stats, grave, gameState],
    );
    // 광장의 다른 플레이어 — 켤 때 읽어 둔 순위표만 쓴다. 읽지 못했으면 떠돌이만 선다
    const { leaderboard } = actions;
    const uid = actions.getUid?.() ?? null;
    const day = getProtocolDayKey(new Date());
    const guestBook = useMemo<PlazaGuestBook>(() => ({ entries: leaderboard ?? [], uid, day }), [leaderboard, uid, day]);
    const { safeZoneButtons, moveButton, bagButton } = buildControlButtons({
        actions, setGameState: actions.setGameState, onOpenMirror, onOpenCrystalExchange, onOpenDailyTrial, onOpenArchiveConsole: onOpenArchive, showGraveRecovery: false,
    });
    const story = getOpenTownStory(logs, dismissedStoryId);

    const openFacility = (id: TownFacilityId) => {
        onStandAt(id);
        if (id === 'rest' && view.facilityStates.rest?.available) setNights((count) => count + 1);
        safeZoneButtons.find(({ key }) => key === id)?.onClick();
    };
    // 휴식은 골드가 든다 — 걷다가 여관을 누른 것만으로 쓰지 않는다. 문 앞에 서면 값을 적은 금빛 단추가 뜬다
    const visitFacility = (id: TownFacilityId) => {
        if (id !== 'rest') openFacility(id);
    };
    const runAction = (id: WorldTownActionId) => {
        switch (id) {
            case 'claim':
                if (view.claimQuestId !== null) actions.completeQuest(view.claimQuestId);
                return;
            case 'depart':
                if (view.departTo) actions.move(view.departTo);
                return;
            case 'leave': moveButton.onClick(); return;
            case 'explore': actions.explore(); return;
            case 'grave': actions.lootGrave(); return;
            case 'ascension': actions.reopenAscension(); return;
            case 'meal': setMealAsked(true); return;
            case 'companion': setCompanionAsked(true); return;
            case 'duel': setRival(besideRanker); return;
            case 'debrief': actions.openExpeditionDebrief(); return;
            default:
                if (near !== id) setArrivals((count) => count + 1);
                openFacility(id);
        }
    };
    const standAt = (id: TownSpotId | null) => {
        setNear(id);
        if (id) onStandAt(id);
    };

    return (
        <div data-testid="world-shell" data-world-mode={mode} className="ae-world-shell">
            <div className="ae-world-map">
                <TownWorldView
                    key={arrivals}
                    player={player} inert={covered} insets={insets} startAt={startAt} facilityStates={view.facilityStates}
                    onFacility={visitFacility} onLeave={moveButton.onClick} onNearChange={standAt} onMeetCompanion={setBesideCompanion} onMeetRanker={setBesideRanker} moment={moment} guestBook={guestBook} graveLoc={normalizeGraves(grave)[0]?.loc ?? null}
                />
            </div>
            {nights > 0 && <div key={nights} aria-hidden="true" data-testid="world-night" className="ae-world-night"><PixelIcon name="moon" scale={2} /></div>}
            <div ref={topRef} className="ae-world-top">
                <WorldHud player={player} stats={stats} epoch={epoch} compact={facilityOpen} onOpenArchive={() => onOpenArchive('equipment')} />
                {banners && !facilityOpen && <div className="ae-world-banners">{banners}</div>}
            </div>
            <div ref={bottomRef} data-testid="world-bottom" className={`ae-world-bottom${covered ? ' is-route' : ' is-town'}`}>
                {mealOpen ? (
                    <TownMealSheet
                        menu={getMealMenu(player)} packed={getPackedMeal(player)} onClose={closeMeal}
                        onChoose={(id) => { actions.chooseTownMeal(id); closeMeal(); }}
                    />
                ) : companionOpen ? (
                    <TownCompanionSheet
                        player={player} met={getMetCompanions(player)} active={getActiveCompanion(player)} onClose={closeCompanion}
                        onChoose={(name) => { actions.chooseCompanion(name); closeCompanion(); }}
                    />
                ) : duelOpen ? (
                    <TownDuelSheet
                        player={player} ranker={rival} day={day} onClose={closeDuel} busy={busy}
                        onStart={() => actions.beginDuel({ uid: rival.uid, name: rival.name, job: rival.job })}
                    />
                ) : covered ? (
                    <div key={gameState} data-testid={choosingRoute ? 'world-route-sheet' : 'world-facility-sheet'} className={`ae-world-sheet${facilityOpen ? ' is-facility' : ''}`}>{sheet}</div>
                ) : (
                    <>
                        {story.length > 0 ? <TownStoryCard player={player} lines={story} onDismiss={onDismissStory} /> : isFirstJourneyIntro(player, gameState) && (
                            <p data-testid="world-town-hint" className="ae-world-hint font-readable">
                                <strong className="block text-ae-gold-text">{MSG.FIRST_JOURNEY_TITLE}</strong>
                                {MSG.WORLD_TOWN_HINT}
                            </p>
                        )}
                        <WorldTownActions
                            view={view}
                            context={getWorldTownContext(view, near)}
                            side={getWorldTownSideAction(view, near, besideCompanion !== null, besideRanker !== null)}
                            facilityButtons={safeZoneButtons}
                            onAct={runAction}
                            onOpenMap={() => onOpenArchive('map')}
                            onOpenBag={bagButton.onClick}
                        />
                    </>
                )}
            </div>
        </div>
    );
};

export default WorldTownShell;
