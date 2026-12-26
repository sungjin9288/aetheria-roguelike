import { useId, useState } from 'react';
import { Footprints, LockKeyhole, Pause, Route } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import { MSG } from '../../data/messages';
import { getFieldAutoButtonText, getFieldAutoLockText } from '../../utils/fieldAuto';
import type { FieldMapControl } from '../../hooks/useFieldMap';

/**
 * 잠긴 자동 탐험 — 자물쇠가 달린 작은 단추(44px)다. 못 쓰는 이유는 누르면 단추 아래 한 줄로 보이고, 보조 기술에는 단추 설명으로 늘 닿는다.
 *   늘 떠 있던 이유 줄과 꺼진 큰 단추는 지도의 높이를 먹었다. 이유 줄은 놓인 격자의 줄을 다 쓴다(도크 · 자동 걷기 줄 공용).
 */
export const FieldAutoLock = ({ control }: { control: FieldMapControl }) => {
    const { auto } = control;
    const reasonId = useId();
    const [open, setOpen] = useState(false);
    if (!auto.lock) return null;
    return (
        <>
            <ActionButton
                data-testid="field-auto-locked"
                aria-label={MSG.FIELD_AUTO_LOCKED_ARIA(getFieldAutoButtonText(auto))}
                aria-describedby={reasonId}
                aria-expanded={open}
                icon={(
                    <span className="relative block">
                        <Footprints size={18} />
                        <LockKeyhole size={12} strokeWidth={2.6} className="ae-auto-lock-mark" />
                    </span>
                )}
                label={null}
                onClick={() => setOpen((value) => !value)}
                className="ae-auto-lock"
            />
            <p
                id={reasonId}
                data-testid="field-auto-lock"
                className={open ? 'order-last col-span-full px-1 aether-type-meta text-ae-ink-2' : 'sr-only'}
            >
                {getFieldAutoLockText(auto.lock, auto.cost)}
            </p>
        </>
    );
};

/**
 * 지도 자동 탐험 단추(설계 §7) — 무료면 '자동 탐험 N/5', 무료를 다 썼으면 다음 한 번의 값('자동 탐험 · 골드 6000'). 클리어하지
 * 않았거나 오늘 횟수를 다 썼거나 값을 낼 수 없으면 작은 자물쇠 단추(`FieldAutoLock`)다. 걷는 동안에는 멈추기 단추가 된다.
 * 오버월드 3단계: 첫 전직 뒤에는 옆에 '자동 걷기'(하루 횟수 없음 — 상자 앞에서 멈춘다)가 함께 선다. 전직 전에 잠겨 있으면
 * 이 줄을 그리지 않고 자물쇠 단추가 도크의 끝 칸에 선다(`ControlPanel` — 쓸 수 없는 단추로 줄을 늘리지 않는다, D14).
 */
const FieldAutoButton = ({ control }: { control: FieldMapControl }) => {
    const { auto, autoWalk } = control;
    if (auto.running) {
        return (
            <ActionButton
                variant="ghost"
                data-testid="field-auto-stop"
                icon={<Pause size={18} />}
                label={MSG.FIELD_AUTO_STOP}
                onClick={control.stopAuto}
                className="w-full"
            />
        );
    }
    if (autoWalk.running) {
        return (
            <ActionButton
                variant="ghost"
                data-testid="field-walk-stop"
                icon={<Pause size={18} />}
                label={MSG.FIELD_WALK_STOP}
                onClick={control.stopAutoWalk}
                className="w-full"
            />
        );
    }
    return (
        <div className={`grid gap-2 ${!autoWalk.unlocked ? '' : auto.lock ? 'grid-cols-[auto_minmax(0,1fr)]' : 'grid-cols-2'}`}>
            {auto.lock ? <FieldAutoLock control={control} /> : (
                <ActionButton
                    data-testid="field-auto-start"
                    icon={<Footprints size={18} />}
                    label={getFieldAutoButtonText(auto)}
                    disabled={!auto.canStart}
                    onClick={control.startAuto}
                    className="w-full"
                />
            )}
            {autoWalk.unlocked && (
                <ActionButton
                    data-testid="field-walk-start"
                    icon={<Route size={18} />}
                    label={MSG.FIELD_WALK_START}
                    disabled={!autoWalk.canStart}
                    onClick={control.startAutoWalk}
                    className="w-full"
                />
            )}
        </div>
    );
};

export default FieldAutoButton;
