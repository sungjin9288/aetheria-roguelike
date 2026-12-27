import { useMemo, useState, type CSSProperties, type Dispatch } from 'react';
import { RelicOfferCard } from '../RelicChoicePanel';
import { MarkLayer } from '../field/RoadNode';
import RelicIcon from '../icons/RelicIcon';
import ActionButton from '../ui/ActionButton';
import Chip from '../ui/Chip';
import { MSG } from '../../data/messages';
import { useRelicConfirm } from '../../hooks/useRelicConfirm';
import { getRelicOffer } from '../../utils/relicOffer';
import { getRelicDisplayName } from '../../utils/relicPresentation';
import type { GameAction } from '../../reducers/gameReducer';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FullStats, Player, Relic } from '../../types/index.js';

interface WorldRelicSheetProps {
    relics: Relic[];
    player: Player;
    stats?: FullStats | null;
    biome: FieldBiome;
    dispatch: Dispatch<GameAction>;
}

/**
 * 받침돌 유물 선택(2026-12, ONE_WORLD_PLAN §4.3) — 받침돌을 누르면 효과가 보이고, 받으면 나머지가 가라앉는다. 처음에는 추천 유물 앞에 서 있다.
 * 추천 · 조합 · 대가는 유물 화면과 같은 카드 · 같은 판단이다. 칸이 가득 차 바꿔야 할 때는 유물 화면이 뜬다(`utils/worldShell.ts`).
 */
const WorldRelicSheet = ({ relics, player, stats, biome, dispatch }: WorldRelicSheetProps) => {
    const { owned, cards, decision, capacity } = useMemo(() => getRelicOffer(relics, player, stats), [relics, player, stats]);
    const { confirmingId, take, decline } = useRelicConfirm(relics, dispatch);
    const [picked, setPicked] = useState<{ offer: readonly Relic[]; index: number } | null>(null);
    const at = picked?.offer === relics ? picked.index : Math.max(0, decision.recommendedIndex);
    const shown = cards[at] ?? cards[0];

    return (
        <section data-testid="relic-choice-panel" aria-label={MSG.RELIC_CHOICE_TITLE} className="ae-world-event ae-world-relic">
            <div role="group" aria-label={MSG.RELIC_CHOICE_TITLE} className="ae-relic-pedestals">
                {cards.map(({ relic, index, synergy }) => (
                    <button
                        key={relic.id ?? index}
                        type="button"
                        data-testid={`relic-pedestal-${index}`}
                        aria-pressed={index === shown.index}
                        aria-label={MSG.RELIC_PEDESTAL_LABEL(getRelicDisplayName(relic.name))}
                        disabled={confirmingId !== null}
                        onClick={() => setPicked({ offer: relics, index })}
                        className={`ae-relic-pedestal${confirmingId !== null && confirmingId !== relic.id ? ' is-sunk' : ''}`}
                        style={{ '--ae-pedestal-order': index } as CSSProperties}
                    >
                        <span aria-hidden="true" className="ae-relic-pedestal-stone"><MarkLayer layer="pedestal" biome={biome} /></span>
                        <span aria-hidden="true" className="ae-relic-pedestal-medal"><RelicIcon relic={relic} size={44} completesLegendary={synergy.legendaryHint != null} /></span>
                    </button>
                ))}
            </div>
            <div data-testid="relic-choice-decision-strip" className="ae-world-relic-advice font-readable">
                <Chip tone="ether">{MSG.RELIC_CHOICE_RECOMMENDED}</Chip>
                <span className="min-w-0 flex-1">{decision.cells.map(({ value }) => value).join(' · ')}</span>
                <span data-testid="relic-choice-slots" className="shrink-0 tabular-nums"><span className="sr-only">{MSG.RELIC_CHOICE_SLOTS_SR} </span>{owned.length}/{capacity}</span>
            </div>
            <RelicOfferCard
                {...shown}
                recommended={decision.recommendedIndex === shown.index}
                confirming={confirmingId !== null && confirmingId === shown.relic.id}
                onSelect={() => take(shown.relic)}
            />
            <div className="flex gap-2">
                <ActionButton variant="ghost" data-testid="relic-choice-skip" onClick={decline} label={MSG.RELIC_CHOICE_SKIP} className="flex-1" />
                <ActionButton variant="primary" data-testid="relic-choice-take" onClick={() => take(shown.relic)} label={MSG.RELIC_CHOICE_TAKE} className="flex-1" />
            </div>
        </section>
    );
};

export default WorldRelicSheet;
