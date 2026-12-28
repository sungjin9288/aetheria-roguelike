import { Suspense, lazy, useMemo, type Dispatch, type ReactNode } from 'react';
import WorldActions from './WorldActions';
import WorldEventSheet from './WorldEventSheet';
import WorldHud from './WorldHud';
import { useSheetEscape } from './useSheetEscape';
import { useWorldInsets } from './useWorldInsets';
import { buildControlButtons } from '../control/controlButtons';
import AltarSheet from '../field/AltarSheet';
import FieldRoadView from '../field/FieldRoadView';
import { useAltarSheet } from '../field/useAltarSheet';
import { DB } from '../../data/db';
import { GS, type GameMode } from '../../reducers/gameStates';
import { getFieldBiome } from '../../systems/fieldBiome';
import { getFieldTileNode } from '../../systems/fieldTileWalk';
import { getFieldNodeViewModel, type FieldNodeViewModel } from '../../utils/fieldNodeView';
import { isBlindMap } from '../../utils/challengeRules';
import { isTrialPlayer } from '../../utils/trialPlayer';
import { getGravesAtLoc } from '../../utils/graveUtils';
import { getScoutAvailability } from '../../utils/scoutEvents';
import { getWorldEventActor, getWorldFieldSheet } from '../../utils/worldEvent';
import { getWorldFieldActions, isEncounterAhead, type WorldFieldActionId, type WorldFieldActions } from '../../utils/worldContextAction';
import { getPickupText } from '../../utils/worldPickup';
import type { GameAction } from '../../reducers/gameReducer';
import type { GameActions } from '../../hooks/actionDeps';
import type { SlashMoment } from '../../hooks/useCombatFeedbackBeats';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';
import type { FieldMapControl, FieldNodeControl } from '../../hooks/useFieldMap';
import type { GameEvent } from '../../types/session';
import type { FullStats, Player, Relic } from '../../types/index.js';

const WorldRelicSheet = lazy(() => import('./WorldRelicSheet'));

interface WorldShellProps {
    player: Player;
    stats?: FullStats | null;
    grave: Parameters<typeof getGravesAtLoc>[0];
    gameState: GameMode;
    actions: GameActions;
    fieldMap: FieldMapControl;
    /** 지도의 조작(`fieldMap.node`) — 길 지도가 있을 때만 이 틀이 선다(`utils/worldShell.ts`) */
    node: FieldNodeControl;
    /** 복원 epoch(`presentationEpoch`) */
    epoch: number | string;
    /** 모험 기록을 이 탭으로 연다 — 허용 여부는 `openArchive` 액션이 정한다 */
    onOpenArchive: (tab?: string) => void;
    /** 열려 있는 사건 — 지도 위에서 벌어진다(`utils/worldEvent.ts`) */
    event?: GameEvent | null;
    /** 갈림길 고르기 · 행상인의 가게(조작판의 그 화면 그대로) — 그 상태에서만 아래에서 올라온다 */
    sheet: ReactNode;
    /** 공지 · 시즌 이벤트 띠 */
    banners?: ReactNode;
    /** 오늘의 시련의 한 줄(지금 지도 · 행동 수 · 그만두기) — 사건 중에도 남는다 */
    trialHud?: ReactNode;
    /** 방금 지도에서 주운 것(`useWorldPickup`) */
    pickup?: WorldPickupMoment | null;
    /** 방금 오른 레벨 — 주인공 자리에서 빛이 터진다 */
    levelUp?: number | null;
    /** 받침돌로 고르는 유물 제안(`getPedestalRelics`) */
    relics?: Relic[] | null;
    /** 방금 걸으며 벤 적(숲 조각) */
    slash?: SlashMoment | null;
    dispatch: Dispatch<GameAction>;
}

/** 주인공이 지금 노드의 칸에 서 있는가 — 노드 사이를 걷는 중이면 아니다. */
const isStandingAtNode = ({ road, tile, field }: FieldNodeControl): boolean => (
    road !== null && getFieldTileNode(road, tile ?? road.nodeTiles[field.pos]) === field.pos
);

/** 금빛 단추와 지도 묶음에 놓을 원정 행동 — 지금 선 칸에서 고른다. */
const getShellActions = (
    { player, grave, gameState, fieldMap }: Pick<WorldShellProps, 'player' | 'grave' | 'gameState' | 'fieldMap'>,
    view: FieldNodeViewModel,
    atNode: boolean,
    altarWaiting: boolean,
): WorldFieldActions => {
    const idle = gameState === GS.IDLE;
    return getWorldFieldActions({
        hasGrave: getGravesAtLoc(grave, player.loc).length > 0,
        encounterAhead: isEncounterAhead(view.nodes, atNode),
        scout: getScoutAvailability(player, player.loc ? DB.MAPS[player.loc] : null, idle),
        ascensionDeferred: idle && player.ascensionOfferDeferred === true,
        summit: view.summit.open ? { doorBoss: view.summit.door.state === 'open' ? view.summit.door.bossName : null, standing: atNode, guardian: view.summit.guardian } : null,
        altarWaiting,
        // 걸을 수 없는 동안(자동 진행 · 처리할 일)은 세우지 않는다
        busy: !fieldMap.canWalk,
        trial: isTrialPlayer(player),
    });
};

/**
 * 넓은 지도 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md 1단계) — 길 지도가 화면 전체를 쓰고 그 위에 표시 · 아이콘 몇 개만 뜬다.
 * 판정은 새로 만들지 않는다: 걷기는 `FieldRoadView` · `useFieldMap`, 행동은 원정 조작판과 같은 단추 서술(`buildControlButtons`)과 액션이다.
 * '지난 소식' 단추 · 빠른 칸 · 거부 줄은 기록 띠(TerminalView)의 것이고 CSS(`.is-world`)가 지도 위의 자리에 놓는다.
 */
const WorldShell = ({
    player, stats, grave, gameState, actions, fieldMap, node, epoch, onOpenArchive, event = null, sheet, banners, trialHud = null, pickup = null, levelUp = null, relics = null, slash = null, dispatch,
}: WorldShellProps) => {
    const { topRef, bottomRef, insets } = useWorldInsets();
    const choosingRoute = gameState === GS.MOVING;
    const view = useMemo(
        () => getFieldNodeViewModel(player, node.field, node.layout, { canWalk: fieldMap.canWalk, seasonActive: node.seasonActive }),
        [player, node.field, node.layout, node.seasonActive, fieldMap.canWalk],
    );
    const fieldSheet = getWorldFieldSheet(player, gameState, event);
    // 숲 조각의 제단 — 고르기는 아래 시트이고, 닫아 두면 금빛 단추가 다시 연다(고르기 전에는 걷지 못한다)
    const altar = useAltarSheet(player);
    const altarOpen = altar.open && !choosingRoute && fieldSheet === null && relics === null;
    const covered = choosingRoute || fieldSheet !== null || relics !== null || altarOpen;
    // 사건 · 유물은 고르는 것이 먼저라 Escape로 덮지 않는다
    useSheetEscape(choosingRoute || (fieldSheet !== null && fieldSheet !== 'event'), () => actions.setGameState(GS.IDLE));
    useSheetEscape(altarOpen, altar.close);
    const actor = useMemo(() => (fieldSheet ? getWorldEventActor(fieldSheet === 'event' ? event : null, player) : null), [fieldSheet, event, player]);
    const atNode = isStandingAtNode(node);
    const shellActions = getShellActions({ player, grave, gameState, fieldMap }, view, atNode, altar.offer !== null);
    const { moveButton, bagButton, auxiliaryButtons } = buildControlButtons({
        actions, setGameState: actions.setGameState, onOpenArchiveConsole: onOpenArchive, showGraveRecovery: true,
    });
    const runAction = (id: WorldFieldActionId) => {
        switch (id) {
            case 'door': case 'reclimb': case 'guardian': node.chooseSummit({ kind: id }); return;
            case 'altar': altar.reopen(); return;
            case 'grave': auxiliaryButtons.find((button) => button.key === 'grave')?.onClick(); return;
            case 'scout': actions.scout(); return;
            case 'ascension': actions.reopenAscension();
        }
    };
    if (!node.road) return null;

    return (
        <div data-testid="world-shell" data-world-mode={relics ? 'relic' : choosingRoute ? 'route' : altarOpen ? 'altar' : fieldSheet ?? 'walk'} className="ae-world-shell">
            <div inert={covered} className="ae-world-map">
                <FieldRoadView
                    player={player} field={node.field} layout={node.layout} road={node.road}
                    canWalk={fieldMap.canWalk} interrupted={fieldMap.interrupted} choosingRoute={covered} seasonActive={node.seasonActive}
                    onNodeTap={node.walkTo} onSummitChoose={node.chooseSummit} target={node.target} tile={node.tile}
                    onDrive={node.drive} onRelease={node.release} stepMs={node.stepMs} insets={insets} pickup={pickup} levelUp={levelUp} actor={actor} slash={slash}
                />
            </div>
            <p role="status" data-testid="world-pickup-status" className="sr-only">{pickup && getPickupText(pickup)}</p>
            <div ref={topRef} className="ae-world-top">
                <WorldHud player={player} stats={stats} view={view} summitOpen={view.summit.open && atNode} compact={covered && !choosingRoute} epoch={epoch} onOpenArchive={() => onOpenArchive('equipment')} />
                {trialHud && <div className="ae-world-banners">{trialHud}</div>}
                {banners && (!covered || choosingRoute) && <div className="ae-world-banners">{banners}</div>}
            </div>
            <div ref={bottomRef} data-testid="world-bottom" className={`ae-world-bottom${covered ? ' is-route' : ''}`}>
                {relics ? (
                    <Suspense fallback={null}>
                        <WorldRelicSheet relics={relics} player={player} stats={stats} biome={getFieldBiome(player.loc ?? '', DB.MAPS[player.loc ?? ''], isBlindMap(player))} dispatch={dispatch} />
                    </Suspense>
                ) : fieldSheet === 'event' ? (
                    <WorldEventSheet player={player} event={gameState === GS.EVENT ? event : null} actions={actions} />
                ) : altarOpen && altar.offer ? (
                    <AltarSheet offer={altar.offer} onChoose={(id) => actions.fieldChooseBlessing(id)} onClose={altar.close} />
                ) : covered ? (
                    <div data-testid={choosingRoute ? 'world-route-sheet' : 'world-facility-sheet'} className={`ae-world-sheet${choosingRoute ? '' : ' is-facility'}`}>{sheet}</div>
                ) : (
                    <WorldActions
                        control={fieldMap}
                        actions={shellActions}
                        onAct={runAction}
                        onOpenMap={() => onOpenArchive('map')}
                        onLeave={moveButton.onClick}
                        onOpenBag={bagButton.onClick}
                        trial={isTrialPlayer(player)}
                    />
                )}
            </div>
        </div>
    );
};

export default WorldShell;
