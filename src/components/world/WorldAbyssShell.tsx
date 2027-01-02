import { Suspense, lazy, useCallback, useId, useMemo, useState, type Dispatch, type ReactNode } from 'react';
import PixelIcon from '../ui/PixelIcon';
import ActionButton from '../ui/ActionButton';
import AutoExploreToggle from '../control/AutoExploreToggle';
import { useAutoExploreControl } from '../control/autoExploreContext';
import { buildControlButtons } from '../control/controlButtons';
import TownWorldView from '../town/TownWorldView';
import WorldEventSheet from './WorldEventSheet';
import WorldHud from './WorldHud';
import WorldIconButton from './WorldIconButton';
import { WorldMapMenu } from './WorldMenus';
import { useDismissable } from './useDismissable';
import { useSheetEscape } from './useSheetEscape';
import { useWorldInsets } from './useWorldInsets';
import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';
import type { GameActions } from '../../hooks/actionDeps';
import type { GameAction } from '../../reducers/actionTypes';
import { GS, type GameMode } from '../../reducers/gameStates';
import { getAbyssFloor } from '../../systems/abyssRoom';
import { isBlindMap } from '../../utils/challengeRules';
import type { TownWorld } from '../../systems/townWalk';
import { getGravesAtLoc } from '../../utils/graveUtils';
import { getScoutAvailability } from '../../utils/scoutEvents';
import type { MediumMoment } from '../../utils/momentScale';
import { getPickupText } from '../../utils/worldPickup';
import { getWorldFieldActions, type WorldFieldActionId } from '../../utils/worldContextAction';
import { getWorldFieldSheet } from '../../utils/worldEvent';
import type { GameEvent } from '../../types/session';
import type { FullStats, Player, Relic } from '../../types/index.js';

const WorldRelicSheet = lazy(() => import('./WorldRelicSheet'));

interface WorldAbyssShellProps {
    player: Player;
    stats?: FullStats | null;
    grave: Parameters<typeof getGravesAtLoc>[0];
    gameState: GameMode;
    actions: GameActions;
    /** 이 층의 방(`systems/abyssRoom.ts`) */
    room: TownWorld;
    epoch: number | string;
    onOpenArchive: (tab?: string) => void;
    event?: GameEvent | null;
    /** 갈림길 고르기(조작판의 그 화면 그대로) */
    sheet: ReactNode;
    banners?: ReactNode;
    pickup?: WorldPickupMoment | null;
    /** 지금 보일 순간(레벨 · 축복 · 유물) — 화면이 주인공에게 다가간다 */
    moment?: MediumMoment | null;
    relics?: Relic[] | null;
    dispatch: Dispatch<GameAction>;
}

type AbyssMenuId = 'map' | 'auto';
const NO_FACILITIES = {};

/**
 * 혼돈의 심연 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.9) — 층마다 계단이 있는 방 하나를 걷는다. 계단을 밟거나 금빛 단추를 누르면 지금까지의
 * 탐험 그대로다(`actions.explore`). 층을 넘기면 다음 방의 입구에 선다. 판정 · 난수 · 층 번호는 바꾸지 않고, 정찰 · 묘비 · 계승 · 연속 탐험은 묶음 안에 있다.
 */
const WorldAbyssShell = ({
    player, stats, grave, gameState, actions, room, epoch, onOpenArchive, event = null, sheet, banners, pickup = null, moment = null, relics = null, dispatch,
}: WorldAbyssShellProps) => {
    const { topRef, bottomRef, insets } = useWorldInsets();
    const [menu, setMenu] = useState<AbyssMenuId | null>(null);
    const close = useCallback(() => setMenu(null), []);
    const areaRef = useDismissable(menu !== null, close);
    const menuId = useId();
    const auto = useAutoExploreControl();
    const floor = getAbyssFloor(player);
    // 길 잃은 여행이면 몇 층인지도 말하지 않는다
    const shownFloor = isBlindMap(player) ? undefined : floor;
    const idle = gameState === GS.IDLE;
    const choosingRoute = gameState === GS.MOVING;
    const fieldSheet = getWorldFieldSheet(player, gameState, event);
    const covered = choosingRoute || fieldSheet !== null || relics !== null;
    const running = auto?.running === true;
    useSheetEscape(choosingRoute || (fieldSheet !== null && fieldSheet !== 'event'), () => actions.setGameState(GS.IDLE));
    const { menu: more } = useMemo(() => getWorldFieldActions({
        hasGrave: getGravesAtLoc(grave, player.loc).length > 0,
        encounterAhead: false,
        scout: getScoutAvailability(player, player.loc ? DB.MAPS[player.loc] : null, idle),
        ascensionDeferred: idle && player.ascensionOfferDeferred === true,
        summit: null,
        // 금빛 단추는 언제나 계단이다 — 나머지는 모두 묶음에 둔다
        busy: true,
    }), [player, grave, idle]);
    const { exploreButton, moveButton, bagButton, auxiliaryButtons } = buildControlButtons({
        actions, setGameState: actions.setGameState, onOpenArchiveConsole: onOpenArchive, showGraveRecovery: true,
    });
    const descend = () => { if (idle && !running) exploreButton.onClick(); };
    const act = (id: WorldFieldActionId) => {
        close();
        if (id === 'grave') auxiliaryButtons.find((button) => button.key === 'grave')?.onClick();
        else if (id === 'scout') actions.scout();
        else if (id === 'ascension') actions.reopenAscension();
    };
    const toggle = (id: AbyssMenuId) => setMenu((current) => (current === id ? null : id));
    const openedBy = (id: AbyssMenuId) => ({ openId: menu === id ? menuId : null });

    return (
        <div data-testid="world-shell" data-world-mode={relics ? 'relic' : choosingRoute ? 'route' : fieldSheet ?? 'abyss'} data-abyss-floor={floor} className="ae-world-shell">
            <div className="ae-world-map">
                <TownWorldView
                    key={floor} player={player} world={room} inert={covered || running} insets={insets} facilityStates={NO_FACILITIES}
                    onFacility={() => undefined} onLeave={descend} pickup={pickup} moment={moment}
                />
            </div>
            <p role="status" data-testid="world-pickup-status" className="sr-only">{pickup && getPickupText(pickup)}</p>
            <div ref={topRef} className="ae-world-top">
                <WorldHud player={player} stats={stats} floor={shownFloor} compact={covered && !choosingRoute} epoch={epoch} onOpenArchive={() => onOpenArchive('equipment')} />
                {banners && !covered && <div className="ae-world-banners">{banners}</div>}
            </div>
            <div ref={bottomRef} data-testid="world-bottom" className={`ae-world-bottom${covered ? ' is-route' : ''}`}>
                {relics ? (
                    <Suspense fallback={null}><WorldRelicSheet relics={relics} player={player} stats={stats} biome={room.map.biome} dispatch={dispatch} /></Suspense>
                ) : fieldSheet === 'event' ? (
                    <WorldEventSheet player={player} event={gameState === GS.EVENT ? event : null} actions={actions} />
                ) : covered ? (
                    <div data-testid={choosingRoute ? 'world-route-sheet' : 'world-facility-sheet'} className={`ae-world-sheet${choosingRoute ? '' : ' is-facility'}`}>{sheet}</div>
                ) : (
                    <div ref={areaRef} data-testid="world-actions" role="group" aria-label={MSG.FIELD_DOCK_LABEL} className="ae-world-actions">
                        {menu === 'map' && <WorldMapMenu id={menuId} onOpenMap={() => onOpenArchive('map')} onLeave={moveButton.onClick} actions={more} onAct={act} />}
                        {menu === 'auto' && !running && auto && (
                            <div id={menuId} role="group" aria-label={MSG.WORLD_AUTO_ARIA} data-testid="world-auto-menu" className="ae-card ae-world-menu"><AutoExploreToggle control={auto} /></div>
                        )}
                        {menu === null && !running && (
                            <ActionButton
                                variant="primary" data-testid="control-explore" data-world-context="explore" icon={<PixelIcon name="stairs" />}
                                label={exploreButton.label} sublabel={shownFloor === undefined ? undefined : MSG.WORLD_ABYSS_FLOOR(shownFloor)} disabled={!idle} onClick={descend} className="ae-world-context"
                            />
                        )}
                        <div className="ae-world-icons">
                            {auto?.unlocked && (running ? (
                                <WorldIconButton testId="auto-explore-stop" command="auto" label={MSG.AUTO_EXPLORE_STOP_BUTTON} running onClick={auto.stop}><PixelIcon name="pause" scale={2} /></WorldIconButton>
                            ) : (
                                <WorldIconButton testId="world-auto" command="auto" label={MSG.WORLD_AUTO_ARIA} menu={openedBy('auto')} onClick={() => toggle('auto')}><PixelIcon name="steps" scale={2} /></WorldIconButton>
                            ))}
                            <WorldIconButton testId="world-map" command="map" label={MSG.FIELD_ACTION_MAP} menu={openedBy('map')} onClick={() => toggle('map')}><PixelIcon name="map" scale={2} /></WorldIconButton>
                            <WorldIconButton testId="control-open-bag" command="bag" label={MSG.FIELD_ACTION_BAG} onClick={bagButton.onClick}><PixelIcon name="bag" scale={2} /></WorldIconButton>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default WorldAbyssShell;
