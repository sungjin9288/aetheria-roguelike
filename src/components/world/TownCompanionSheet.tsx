import { useEffect, useState } from 'react';
import Chip from '../ui/Chip';
import ChoiceCard from '../ui/ChoiceCard';
import ActionButton from '../ui/ActionButton';
import PixelIcon from '../ui/PixelIcon';
import MonsterIcon from '../icons/MonsterIcon';
import { COMPANION_TEXT } from '../../data/companions';
import { GROWTH_TEXT, RUSTLE_TEXT } from '../../data/companionLife';
import { getCompanionCall, getCompanionClimbs, getCompanionLook } from '../../systems/companionGrowth';
import { getTintClass } from '../../systems/rustlingGrass';
import type { Player } from '../../types';
import { getCompanionElement, getCompanionWork } from '../../systems/companion';
import { POST_COMBAT_INPUT_GUARD_MS } from '../../utils/postCombatReveal';

interface TownCompanionSheetProps {
    player: Player;
    /** 이번 여정에 데려온 종(데려온 순서) */
    met: readonly string[];
    active: string | null;
    onChoose: (name: string | null) => void;
    onClose: () => void;
}

const getWorkText = (name: string): string => {
    const work = getCompanionWork(name);
    return work ? COMPANION_TEXT.WORK[work] : COMPANION_TEXT.AID_RULE(getCompanionElement(name) ?? '');
};

/** 광장의 길동무 고르기(COMPANION_LOOP_SPEC §4) — 여관의 한 끼와 같은 시트다. 카드는 하는 일만 말하고 추천이 없다. 고르면 닫힌다. */
const TownCompanionSheet = ({ player, met, active, onChoose, onClose }: TownCompanionSheetProps) => {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        const timer = window.setTimeout(() => setReady(true), POST_COMBAT_INPUT_GUARD_MS);
        return () => window.clearTimeout(timer);
    }, []);
    // 함께 걷는 하나가 맨 위이고, 나머지는 최근에 데려온 순서다 — 광장에 선 순서와 같다
    const listed = [...met].reverse().sort((a, b) => Number(b === active) - Number(a === active));
    return (
        <section data-testid="town-companion-sheet" aria-label={COMPANION_TEXT.TITLE} className="ae-world-event ae-altar-sheet is-meal">
            <div className="ae-world-speech">
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="min-w-0 flex-1 font-display text-[15px] font-extrabold leading-tight text-ae-ink">{COMPANION_TEXT.TITLE}</h2>
                    <button type="button" data-testid="town-companion-close" aria-label={COMPANION_TEXT.SHEET_CLOSE_ARIA} onClick={onClose} className="ae-world-speech-close">
                        <PixelIcon name="close" />
                    </button>
                </div>
                <p className="font-readable text-[13px] leading-snug text-ae-ink-2">{COMPANION_TEXT.SHEET_DESC}</p>
            </div>
            <div role="group" aria-label={COMPANION_TEXT.TITLE} className="ae-altar-cards">
                {listed.map((name) => {
                    const [climbs, look] = [getCompanionClimbs(player, name), getCompanionLook(player, name)];
                    return (
                        <ChoiceCard
                            key={name}
                            data-testid="town-companion-card"
                            data-companion={name}
                            aria-pressed={active === name}
                            disabled={!ready}
                            onClick={() => (active === name ? onClose() : onChoose(name))}
                            toneRgb="var(--aether-gold-rgb)"
                            icon={<span className={`ae-choice-card-well${look.tinted ? ` ${getTintClass(name)}` : ''}`}><MonsterIcon name={name} discovered isBoss={false} size={40} /></span>}
                            title={getCompanionCall(player, name)}
                            effect={getWorkText(name)}
                            lines={(active === name || climbs > 0 || look.tinted) && (
                                <>
                                    {active === name && <Chip>{COMPANION_TEXT.WALKING}</Chip>}
                                    {climbs > 0 && <Chip>{GROWTH_TEXT.CLIMBS(climbs)}</Chip>}
                                    {look.tinted && <Chip>{RUSTLE_TEXT.TINTED}</Chip>}
                                </>
                            )}
                        />
                    );
                })}
            </div>
            {active && <ActionButton variant="ghost" data-testid="town-companion-stay" disabled={!ready} label={COMPANION_TEXT.STAY_HERE} onClick={() => onChoose(null)} />}
        </section>
    );
};

export default TownCompanionSheet;
