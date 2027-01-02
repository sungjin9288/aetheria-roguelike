import TownFacilityBadges from '../town/TownFacilityBadges';
import ActionButton from '../ui/ActionButton';
import PixelIcon from '../ui/PixelIcon';
import { TOWN_ERRAND_PIXEL } from '../ui/pixelIconNames';
import { MSG } from '../../data/messages';
import type { WorldTownAction, WorldTownActionId, WorldTownErrandId } from '../../utils/worldTownActions';
import type { ControlButton } from '../control/types';

/** 시설이 아닌 마을 행동의 그림 — 금빛 단추와 묶음이 같이 쓴다 */
export const WorldErrandIcon = ({ id }: { id: WorldTownErrandId }) => <PixelIcon name={TOWN_ERRAND_PIXEL[id]} />;

interface WorldTownMenuProps {
    id: string;
    /** 열린 시설 — 조작판의 단추 그대로다. 걷지 않고 바로 연다 */
    facilities: readonly ControlButton[];
    errands: readonly WorldTownAction<WorldTownErrandId>[];
    onOpenMap: () => void;
    onAct: (id: WorldTownActionId) => void;
}

/** 걷는 마을의 지도 묶음 — 시설 바로 가기 한 묶음과 지도 보기, 나머지 마을 행동이다. */
const WorldTownMenu = ({ id, facilities, errands, onOpenMap, onAct }: WorldTownMenuProps) => (
    <div id={id} role="group" aria-label={MSG.WORLD_MAP_MENU_ARIA} data-testid="world-map-menu" className="ae-card ae-world-menu">
        <div role="group" aria-label={MSG.WORLD_TOWN_SHORTCUTS} data-testid="world-town-shortcuts" className="ae-world-shortcuts">
            <TownFacilityBadges buttons={[...facilities]} />
        </div>
        <ActionButton data-testid="control-map-open" icon={<PixelIcon name="map" />} label={MSG.WORLD_MAP_VIEW} onClick={onOpenMap} />
        {errands.map(({ id: errand, testId, label }) => (
            <ActionButton key={errand} data-testid={testId} icon={<WorldErrandIcon id={errand} />} label={label} onClick={() => onAct(errand)} />
        ))}
    </div>
);

export default WorldTownMenu;
