import { Binoculars, DoorOpen, Footprints, Ghost, Landmark, Map as MapIcon, RotateCcw, Route, Sparkles, Swords, type LucideIcon } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import { MSG } from '../../data/messages';
import { getFieldAutoButtonText, getFieldAutoLockText } from '../../utils/fieldAuto';
import type { FieldMapControl } from '../../hooks/useFieldMap';
import type { WorldFieldAction, WorldFieldActionId } from '../../utils/worldContextAction';

const ACTION_ICON: Readonly<Record<WorldFieldActionId, LucideIcon>> = {
    altar: Landmark, door: DoorOpen, guardian: Swords, grave: Ghost, scout: Binoculars, ascension: Sparkles, reclimb: RotateCcw,
};

/** 원정 행동의 그림 — 금빛 단추와 지도 묶음이 같은 것을 쓴다. */
export const WorldActionIcon = ({ id }: { id: WorldFieldActionId }) => {
    const Icon = ACTION_ICON[id];
    return <Icon size={18} />;
};

interface WorldMapMenuProps {
    id: string;
    /** 기록의 지도 탭을 연다 */
    onOpenMap: () => void;
    /** 이웃 지역을 고르러 간다(갈림길) */
    onLeave: () => void;
    /** 금빛 단추가 맡지 않은 행동 — 할 수 없는 것은 이유와 함께 꺼져 있다 */
    actions: readonly WorldFieldAction[];
    onAct: (id: WorldFieldActionId) => void;
}

/** 지도 아이콘을 누르면 열리는 묶음 — 지도 보기 · 떠나기와, 지금 금빛 단추가 아닌 원정 행동. */
export const WorldMapMenu = ({ id, onOpenMap, onLeave, actions, onAct }: WorldMapMenuProps) => (
    <div id={id} role="group" aria-label={MSG.WORLD_MAP_MENU_ARIA} data-testid="world-map-menu" className="ae-card ae-world-menu">
        <ActionButton data-testid="control-map-open" icon={<MapIcon size={18} />} label={MSG.WORLD_MAP_VIEW} onClick={onOpenMap} />
        <ActionButton data-testid="control-move" icon={<Route size={18} />} label={MSG.WORLD_LEAVE} onClick={onLeave} />
        {actions.map((action) => (
            <ActionButton
                key={action.id}
                data-testid={action.testId}
                icon={<WorldActionIcon id={action.id} />}
                label={action.label}
                sublabel={action.blockedText ?? action.sublabel ?? undefined}
                disabled={action.blockedText !== null}
                onClick={() => onAct(action.id)}
            />
        ))}
    </div>
);

interface WorldAutoMenuProps {
    id: string;
    control: Pick<FieldMapControl, 'auto' | 'autoWalk' | 'startAuto' | 'startAutoWalk'>;
    onStart: (start: () => void) => void;
}

/** 발자국 아이콘을 누르면 열리는 묶음 — 자동 탐험(하루 횟수 · 값)과 자동 걷기. 잠겼으면 이유를 그대로 보인다. */
export const WorldAutoMenu = ({ id, control, onStart }: WorldAutoMenuProps) => {
    const { auto, autoWalk } = control;
    return (
        <div id={id} role="group" aria-label={MSG.WORLD_AUTO_ARIA} data-testid="world-auto-menu" className="ae-card ae-world-menu">
            {auto.lock ? (
                <p data-testid="field-auto-lock" className="px-1 aether-type-meta font-readable text-ae-ink-2">{getFieldAutoLockText(auto.lock, auto.cost)}</p>
            ) : (
                <ActionButton
                    data-testid="field-auto-start"
                    icon={<Footprints size={18} />}
                    label={getFieldAutoButtonText(auto)}
                    disabled={!auto.canStart}
                    onClick={() => onStart(control.startAuto)}
                />
            )}
            {autoWalk.unlocked && (
                <ActionButton
                    data-testid="field-walk-start"
                    icon={<Route size={18} />}
                    label={MSG.FIELD_WALK_START}
                    disabled={!autoWalk.canStart}
                    onClick={() => onStart(control.startAutoWalk)}
                />
            )}
        </div>
    );
};
