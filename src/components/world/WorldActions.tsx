import { useCallback, useId, useState } from 'react';
import { Backpack, Footprints, Map as MapIcon, Pause } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import WorldIconButton from './WorldIconButton';
import { WorldActionIcon, WorldAutoMenu, WorldMapMenu } from './WorldMenus';
import { useDismissable } from './useDismissable';
import { MSG } from '../../data/messages';
import type { FieldMapControl } from '../../hooks/useFieldMap';
import type { WorldFieldActionId, WorldFieldActions } from '../../utils/worldContextAction';

type WorldMenuId = 'map' | 'auto';

interface WorldActionsProps {
    control: Pick<FieldMapControl, 'auto' | 'autoWalk' | 'startAuto' | 'startAutoWalk' | 'stopAuto' | 'stopAutoWalk'>;
    actions: WorldFieldActions;
    onAct: (id: WorldFieldActionId) => void;
    onOpenMap: () => void;
    onLeave: () => void;
    onOpenBag: () => void;
    /** 오늘의 시련 — 발자국은 묶음 없이 곧바로 자동 걷기이고, 지도 묶음이 없다 */
    trial?: boolean;
}

/** 자동으로 걷는 동안 발자국 자리는 멈추기 단추다 — 묶음을 거치지 않고 한 번에 멈춘다. */
const StopButton = ({ control }: Pick<WorldActionsProps, 'control'>) => {
    const exploring = control.auto.running;
    const label = exploring ? MSG.FIELD_AUTO_STOP : MSG.FIELD_WALK_STOP;
    return (
        <WorldIconButton
            testId={exploring ? 'field-auto-stop' : 'field-walk-stop'} command="auto" label={label} running
            onClick={exploring ? control.stopAuto : control.stopAutoWalk}
        >
            <Pause size={20} aria-hidden="true" />
        </WorldIconButton>
    );
};

/**
 * 넓은 지도 화면의 아래 행동(2026-12, ONE_WORLD_PLAN §4.1) — 늘 보이는 것은 발자국 · 지도 · 가방 셋이고, 지금 선 자리에서 할 일이 있을 때만
 * 금빛 단추 하나가 그 위에 선다. 나머지 원정 행동은 지도 묶음 안에 있다(`utils/worldContextAction.ts` — 하나도 사라지지 않는다).
 */
const WorldActions = ({ control, actions, onAct, onOpenMap, onLeave, onOpenBag, trial = false }: WorldActionsProps) => {
    const [menu, setMenu] = useState<WorldMenuId | null>(null);
    const close = useCallback(() => setMenu(null), []);
    const areaRef = useDismissable(menu !== null, close);
    const menuId = useId();
    const running = control.auto.running || control.autoWalk.running;
    const toggle = (id: WorldMenuId) => setMenu((current) => (current === id ? null : id));
    const openedBy = (id: WorldMenuId) => ({ openId: menu === id ? menuId : null });
    const act = (id: WorldFieldActionId) => {
        close();
        onAct(id);
    };
    const { context } = actions;

    return (
        <div ref={areaRef} data-testid="world-actions" role="group" aria-label={MSG.FIELD_DOCK_LABEL} className="ae-world-actions">
            {menu === 'map' && <WorldMapMenu id={menuId} onOpenMap={onOpenMap} onLeave={onLeave} actions={actions.menu} onAct={act} />}
            {menu === 'auto' && !running && (
                <WorldAutoMenu id={menuId} control={control} onStart={(start) => { close(); start(); }} />
            )}
            {context && menu === null && (
                <ActionButton
                    variant="primary"
                    data-testid={context.testId}
                    data-world-context={context.id}
                    icon={<WorldActionIcon id={context.id} />}
                    label={context.label}
                    sublabel={context.sublabel ?? undefined}
                    onClick={() => act(context.id)}
                    className="ae-world-context"
                />
            )}
            <div className="ae-world-icons">
                {running ? <StopButton control={control} /> : trial ? (
                    <WorldIconButton testId="field-walk-start" command="auto" label={MSG.FIELD_WALK_START} disabled={!control.autoWalk.canStart} onClick={control.startAutoWalk}>
                        <Footprints size={20} aria-hidden="true" />
                    </WorldIconButton>
                ) : (
                    <WorldIconButton testId="world-auto" command="auto" label={MSG.WORLD_AUTO_ARIA} menu={openedBy('auto')} onClick={() => toggle('auto')}>
                        <Footprints size={20} aria-hidden="true" />
                    </WorldIconButton>
                )}
                {!trial && (
                    <WorldIconButton testId="world-map" command="map" label={MSG.FIELD_ACTION_MAP} menu={openedBy('map')} onClick={() => toggle('map')}>
                        <MapIcon size={20} aria-hidden="true" />
                    </WorldIconButton>
                )}
                <WorldIconButton testId="control-open-bag" command="bag" label={MSG.FIELD_ACTION_BAG} onClick={onOpenBag}>
                    <Backpack size={20} aria-hidden="true" />
                </WorldIconButton>
            </div>
        </div>
    );
};

export default WorldActions;
