import { useEffect, useState } from 'react';
import { Droplets, ShieldAlert, Swords, Unlink, Wind, X, Zap, type LucideIcon } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import ChoiceCard from '../ui/ChoiceCard';
import { CLIMB_BLESSINGS, type ClimbBlessingId } from '../../data/climbBlessings';
import { MSG } from '../../data/messages';
import { POST_COMBAT_INPUT_GUARD_MS } from '../../utils/postCombatReveal';

const BLESSING_ICON: Readonly<Record<ClimbBlessingId, LucideIcon>> = {
    sweep: Wind, refill: Droplets, double_edge: Swords, riposte: ShieldAlert, first_move: Zap, topple: Unlink,
};

interface AltarSheetProps {
    offer: readonly ClimbBlessingId[];
    /** 고른 축복, 지나치면 null */
    onChoose: (id: ClimbBlessingId | null) => void;
    onClose: () => void;
}

/**
 * 돌기둥의 축복(숲 조각, FOREST_SLICE_SPEC §6-1) — 세계를 남긴 채 아래에서 올라오는 시트. 세 장은 같은 무게이고 처음 골라 둔 것도 추천도 없다
 * (금빛 주 행동이 없다). 걷던 손가락이 카드를 누르지 않게 잠깐은 받지 않는다. 닫아도 고르기는 남는다(`useAltarSheet`).
 */
const AltarSheet = ({ offer, onChoose, onClose }: AltarSheetProps) => {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        const timer = window.setTimeout(() => setReady(true), POST_COMBAT_INPUT_GUARD_MS);
        return () => window.clearTimeout(timer);
    }, []);
    return (
        <section data-testid="altar-sheet" aria-label={MSG.SLICE_ALTAR_TITLE} className="ae-world-event ae-altar-sheet">
            <div className="ae-world-speech">
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="min-w-0 flex-1 font-display text-[15px] font-extrabold leading-tight text-ae-ink">{MSG.SLICE_ALTAR_TITLE}</h2>
                    <button type="button" data-testid="altar-close" aria-label={MSG.SLICE_ALTAR_CLOSE_ARIA} onClick={onClose} className="ae-world-speech-close">
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>
                <p aria-live="polite" className="font-readable text-[13px] leading-snug text-ae-ink-2">{MSG.SLICE_ALTAR_DESC}</p>
            </div>
            <div role="group" aria-label={MSG.SLICE_ALTAR_TITLE} className="ae-altar-cards">
                {offer.map((id) => {
                    const Icon = BLESSING_ICON[id];
                    const { name, desc } = CLIMB_BLESSINGS[id];
                    return (
                        <ChoiceCard
                            key={id}
                            data-testid={`altar-blessing-${id}`}
                            disabled={!ready}
                            onClick={() => onChoose(id)}
                            toneRgb="var(--aether-ether-rgb)"
                            icon={<span className="ae-choice-card-well"><Icon size={20} strokeWidth={2} /></span>}
                            title={name}
                            effect={desc}
                        />
                    );
                })}
            </div>
            <ActionButton variant="glass" data-testid="altar-pass" disabled={!ready} onClick={() => onChoose(null)} label={MSG.SLICE_ALTAR_PASS} className="ae-altar-pass" />
        </section>
    );
};

export default AltarSheet;
