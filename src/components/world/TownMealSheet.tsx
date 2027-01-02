import { useEffect, useState } from 'react';
import Chip from '../ui/Chip';
import ChoiceCard from '../ui/ChoiceCard';
import PixelIcon from '../ui/PixelIcon';
import { MEAL_PIXEL } from '../ui/pixelIconNames';
import { TOWN_LIFE_TEXT, TOWN_MEALS, type TownMealId } from '../../data/townLife';
import { POST_COMBAT_INPUT_GUARD_MS } from '../../utils/postCombatReveal';

interface TownMealSheetProps {
    menu: readonly TownMealId[];
    /** 들고 떠날 한 끼 — 아직 고르지 않았으면 null */
    packed: TownMealId | null;
    onChoose: (id: TownMealId) => void;
    onClose: () => void;
}

/** 여관의 한 끼(LIVING_LOOP_SPEC §3) — 돌기둥의 축복과 같은 시트다. 카드는 규칙만 말하고 추천이 없다. 고르면 닫힌다. */
const TownMealSheet = ({ menu, packed, onChoose, onClose }: TownMealSheetProps) => {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        const timer = window.setTimeout(() => setReady(true), POST_COMBAT_INPUT_GUARD_MS);
        return () => window.clearTimeout(timer);
    }, []);
    return (
        <section data-testid="town-meal-sheet" aria-label={TOWN_LIFE_TEXT.MEAL_TITLE} className="ae-world-event ae-altar-sheet is-meal">
            <div className="ae-world-speech">
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="min-w-0 flex-1 font-display text-[15px] font-extrabold leading-tight text-ae-ink">{TOWN_LIFE_TEXT.MEAL_TITLE}</h2>
                    <button type="button" data-testid="town-meal-close" aria-label={TOWN_LIFE_TEXT.MEAL_CLOSE_ARIA} onClick={onClose} className="ae-world-speech-close">
                        <PixelIcon name="close" />
                    </button>
                </div>
                <p className="font-readable text-[13px] leading-snug text-ae-ink-2">{TOWN_LIFE_TEXT.MEAL_DESC}</p>
            </div>
            <div role="group" aria-label={TOWN_LIFE_TEXT.MEAL_TITLE} className="ae-altar-cards">
                {menu.map((id) => {
                    const { name, desc } = TOWN_MEALS[id];
                    return (
                        <ChoiceCard
                            key={id}
                            data-testid={`town-meal-${id}`}
                            aria-pressed={packed === id}
                            disabled={!ready}
                            onClick={() => onChoose(id)}
                            toneRgb="var(--aether-gold-rgb)"
                            icon={<span className="ae-choice-card-well"><PixelIcon name={MEAL_PIXEL[id]} /></span>}
                            title={name}
                            effect={desc}
                            lines={packed === id ? <Chip>{TOWN_LIFE_TEXT.MEAL_CHOSEN_TAG}</Chip> : undefined}
                        />
                    );
                })}
            </div>
        </section>
    );
};

export default TownMealSheet;
