import { useCallback, useId, useState } from 'react';
import { Backpack, Map as MapIcon } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import WorldIconButton from './WorldIconButton';
import WorldTownMenu, { WorldErrandIcon } from './WorldTownMenu';
import { useDismissable } from './useDismissable';
import { MSG } from '../../data/messages';
import { isWorldTownErrand, type WorldTownAction, type WorldTownActionId, type WorldTownView } from '../../utils/worldTownActions';
import type { ControlButton } from '../control/types';

interface WorldTownActionsProps {
    view: WorldTownView;
    /** 지금 선 자리의 금빛 단추 — 없으면 null */
    context: WorldTownAction | null;
    /** 조작판의 시설 단추 — 그림 · 비활성을 그대로 쓴다 */
    facilityButtons: readonly ControlButton[];
    onAct: (id: WorldTownActionId) => void;
    onOpenMap: () => void;
    onOpenBag: () => void;
}

/**
 * 걷는 마을의 아래 행동(2026-12, ONE_WORLD_PLAN §4.2) — 늘 보이는 것은 지도 · 가방 둘이고, 문 앞에 섰을 때만 금빛 단추 하나가 선다.
 * 지도 묶음은 걷지 않고 시설을 바로 여는 줄과 나머지 마을 행동이다(`utils/worldTownActions.ts` — 하나도 사라지지 않는다).
 */
const WorldTownActions = ({ view, context, facilityButtons, onAct, onOpenMap, onOpenBag }: WorldTownActionsProps) => {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const areaRef = useDismissable(open, close);
    const menuId = useId();
    const act = (id: WorldTownActionId) => {
        close();
        onAct(id);
    };
    const buttonOf = (id: WorldTownActionId) => facilityButtons.find(({ key }) => key === id);
    const FacilityIcon = context ? buttonOf(context.id)?.icon : undefined;

    return (
        <div ref={areaRef} data-testid="world-actions" role="group" aria-label={MSG.WORLD_TOWN_ACTIONS_ARIA} className="ae-world-actions">
            {open && (
                <WorldTownMenu
                    id={menuId}
                    facilities={view.facilities.flatMap(({ id }) => { const button = buttonOf(id); return button ? [{ ...button, onClick: () => act(id) }] : []; })}
                    errands={view.errands}
                    onOpenMap={onOpenMap}
                    onAct={act}
                />
            )}
            {context && !open && (
                <ActionButton
                    variant="primary"
                    data-testid={context.testId}
                    data-world-context={context.id}
                    icon={FacilityIcon ? <FacilityIcon size={18} /> : isWorldTownErrand(context.id) && <WorldErrandIcon id={context.id} />}
                    label={context.label}
                    sublabel={context.sublabel ?? undefined}
                    onClick={() => act(context.id)}
                    className="ae-world-context"
                />
            )}
            <div className="ae-world-icons">
                <WorldIconButton testId="world-map" command="map" label={MSG.WORLD_TOWN_MAP_ARIA} menu={{ openId: open ? menuId : null }} onClick={() => setOpen((current) => !current)}>
                    <MapIcon size={20} aria-hidden="true" />
                </WorldIconButton>
                <WorldIconButton testId="control-open-bag" command="bag" label={MSG.FIELD_ACTION_BAG} onClick={onOpenBag}>
                    <Backpack size={20} aria-hidden="true" />
                </WorldIconButton>
            </div>
        </div>
    );
};

export default WorldTownActions;
