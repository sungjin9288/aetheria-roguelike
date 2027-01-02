import { useState, type Dispatch } from 'react';
import PixelIcon from './ui/PixelIcon';
import { AT } from '../reducers/actionTypes';
import type { GameAction } from '../reducers/gameReducer';
import { RARITY_CLASSES } from '../data/constants';
import { MSG } from '../data/messages';
import { getRelicOffer } from '../utils/relicOffer';
import type { getRelicSynergyScore } from '../utils/relicSynergyHint';
import { formatRelicText, getRelicDisplayName } from '../utils/relicPresentation';
import { getRelicVisual } from '../utils/relicVisuals';
import RelicIcon from './icons/RelicIcon';
import ActionButton from './ui/ActionButton';
import ChoiceCard, { ChoiceCardLine } from './ui/ChoiceCard';
import Chip from './ui/Chip';
import { useOverlayDialog } from '../hooks/useOverlayDialog';
import { useRelicConfirm } from '../hooks/useRelicConfirm';
import type { FullStats, Player, Relic } from '../types/index.js';

interface RelicChoicePanelProps {
    pendingRelics?: Relic[] | null;
    dispatch: Dispatch<GameAction>;
    player?: Player | null;
    stats?: FullStats | null;
}

/**
 * 등급 칩의 바탕 — 등급 토큰만 고른다(글자색은 RARITY_CLASSES). 2026-10 에테르 유리(감사 VD-07): 전설은 산호색이고
 *   위험 · 장미색 표현을 쓰지 않는다.
 */
const RARITY_CHIP_WASH: Readonly<Record<string, string>> = Object.freeze({
    common: 'bg-ae-rarity-common/10',
    uncommon: 'bg-ae-rarity-uncommon/10',
    rare: 'bg-ae-rarity-rare/12',
    epic: 'bg-ae-rarity-epic/12',
    legendary: 'bg-ae-rarity-legendary/14',
});

/** 칸 표시 상한 — 표시만 줄인다(보유 수 · 상한 숫자는 그대로 보인다). */
const MAX_SLOT_PIPS = 8;

interface RelicOfferCardProps {
    relic: Relic;
    index: number;
    synergy: ReturnType<typeof getRelicSynergyScore>;
    recommended: boolean;
    /** 고른 뒤 받기까지의 짧은 빛 */
    confirming: boolean;
    /** 바꿔 받을 유물로 고른 카드(칸이 가득 찼을 때) */
    replaceTarget?: boolean;
    dimmed?: boolean;
    pressed?: boolean;
    onSelect: () => void;
}

/** 유물 카드 한 장 — 이 화면과 지도 위 받침돌 선택(`world/WorldRelicSheet`)이 같은 카드를 쓴다. */
export const RelicOfferCard = ({
    relic, index, synergy, recommended, confirming, replaceTarget = false, dimmed = false, pressed, onSelect,
}: RelicOfferCardProps) => {
    const hasSynergy = synergy.score > 0;
    const isLegendaryComplete = synergy.legendaryHint != null;
    const completesPair = synergy.completesPair ?? null;
    const hasNearLegendary = synergy.nearLegendary != null;
    const startsCombo = synergy.startsCombo ?? null;
    const rarity = relic.rarity ?? 'common';
    const emphasis = confirming ? 'confirming' : replaceTarget ? 'target' : recommended ? 'recommended' : null;
    const synergyLine = isLegendaryComplete ? (
        <ChoiceCardLine icon={<PixelIcon name="sparkle" />} className="text-ae-rarity-legendary">
            {MSG.RELIC_SYNERGY_COMPLETE_LINE(synergy.legendaryHint!)}
        </ChoiceCardLine>
    ) : completesPair ? (
        <ChoiceCardLine data-testid={`relic-choice-${index}-pair`} icon={<PixelIcon name="link" />} className="text-ae-good">
            {MSG.RELIC_SYNERGY_COMPLETE_LINE(completesPair)}
        </ChoiceCardLine>
    ) : hasNearLegendary ? (
        <ChoiceCardLine icon={<PixelIcon name="link" />} className="text-ae-gold-text">
            {MSG.RELIC_NEAR_LEGENDARY_LINE(synergy.nearLegendary!)}
        </ChoiceCardLine>
    ) : startsCombo ? (
        <ChoiceCardLine data-testid={`relic-choice-${index}-start`} icon={<PixelIcon name="link" />} className="text-ae-ether-hi">
            {MSG.RELIC_COMBO_START_LINE(startsCombo)}
        </ChoiceCardLine>
    ) : hasSynergy ? (
        <ChoiceCardLine icon={<PixelIcon name="link" className="text-ae-ether" />}>
            {MSG.RELIC_EFFECT_PAIR_LINE(synergy.synergies.map(getRelicDisplayName).join(' · '))}
        </ChoiceCardLine>
    ) : null;
    return (
        <ChoiceCard
            data-testid={`relic-choice-${index}`}
            data-relic-recommended={recommended ? 'true' : 'false'}
            data-relic-confirming={confirming ? 'true' : undefined}
            data-relic-replace-target={replaceTarget ? 'true' : undefined}
            onClick={onSelect}
            aria-label={MSG.RELIC_CHOICE_CARD_LABEL(getRelicDisplayName(relic.name))}
            aria-pressed={pressed}
            stackOnDesktop
            toneRgb={getRelicVisual(relic, isLegendaryComplete).tone}
            emphasis={emphasis}
            dimmed={dimmed}
            icon={<RelicIcon relic={relic} size={56} completesLegendary={isLegendaryComplete} />}
            head={(
                <>
                    {recommended && (
                        <Chip tone="ether" icon={<PixelIcon name="star" />}>
                            {MSG.RELIC_CHOICE_RECOMMENDED}
                        </Chip>
                    )}
                    <span className={`ae-chip ${RARITY_CLASSES[rarity] || ''} ${RARITY_CHIP_WASH[rarity] || ''}`}>
                        {MSG.RARITY_LABEL[rarity] || rarity}
                    </span>
                    {isLegendaryComplete && (
                        <span className="ae-chip bg-ae-rarity-legendary/14 text-ae-rarity-legendary">
                            {MSG.RELIC_LEGENDARY_COMBO_BADGE}
                        </span>
                    )}
                    {!isLegendaryComplete && completesPair && <Chip tone="good">{MSG.RELIC_PAIR_COMPLETE_BADGE}</Chip>}
                    {!isLegendaryComplete && !completesPair && hasSynergy && <Chip>{synergy.label}</Chip>}
                </>
            )}
            title={getRelicDisplayName(relic.name)}
            titleClassName={RARITY_CLASSES[rarity] || 'text-ae-ink'}
            effect={formatRelicText(relic.desc)}
            lines={synergyLine}
            cost={(synergy.drawbacks?.length ?? 0) > 0
                ? MSG.RELIC_SYNERGY_DRAWBACK_LINE(synergy.drawbacks!.join(' · '))
                : null}
            costTestId={`relic-choice-${index}-drawback`}
        />
    );
};

/**
 * RelicChoicePanel — 유물 3지선다 선택 오버레이
 * `pendingRelics` 가 null 이 아닐 때 ControlPanel 위에 표시됨
 *
 * 2026-10 에테르 유리: 막(`.ae-scrim`) 위의 시트(`.ae-sheet`) — 휴대폰에서는 아래에 붙고 넓은 화면에서는 가운데다.
 *   카드는 유리 표면(`.ae-card`), 추천 카드는 에테르 림, 유물 그림은 육각 메달이다. 카드를 누르면 받는다(확정 단추 없음 — UX-11).
 */
const RelicChoicePanel = ({ pendingRelics, dispatch, player, stats }: RelicChoicePanelProps) => {
    const { confirmingId, take, decline } = useRelicConfirm(pendingRelics, dispatch);
    // 2026-09 Wave 27 N2 (D3): 보유 상한에서 제안이 여러 개면 먼저 하나를 고른 뒤 교체 대상을 고른다.
    const [selectedReplacementId, setSelectedReplacementId] = useState<string | null>(null);
    // 감사 A11Y-01: 고르거나 넘겨야 닫히는 선택이라 Escape로 닫지 않는다.
    const dialog = useOverlayDialog({ label: MSG.RELIC_CHOICE_TITLE });
    if (!pendingRelics || pendingRelics.length === 0) return null;

    const { owned: ownedRelics, cards: relicCards, decision: relicDecision, capacity: relicCapacity } = getRelicOffer(pendingRelics, player, stats);
    // 2026-09 Wave 27 N2 (D3): 상한에서는 추가(ADD_RELIC)가 거부되므로 "보유 유물 하나와 교체"를
    //   준다 — 체인 완주 보상 · 심연 마일스톤 선택지가 상한에서 열려도 보상이 사라지지 않는다.
    //   상한 미만의 화면과 동작은 그대로다.
    const isAtCapacity = ownedRelics.length >= relicCapacity;
    const replacementRelic = !isAtCapacity
        ? null
        : pendingRelics.length === 1
            ? pendingRelics[0]
            : pendingRelics.find((relic) => relic.id === selectedReplacementId) || null;
    const slotPips = Array.from(
        { length: Math.min(Math.max(relicCapacity, ownedRelics.length), MAX_SLOT_PIPS) },
        (_, slot) => slot < ownedRelics.length,
    );

    const handleSelect = (relic: Relic) => {
        if (confirmingId) return;
        if (isAtCapacity) {
            setSelectedReplacementId(relic.id ?? null);
            return;
        }
        take(relic);
    };

    const handleReplace = (released: Relic) => {
        if (!replacementRelic?.id || !released.id) return;
        dispatch({
            type: AT.REPLACE_RELIC,
            payload: { relicId: replacementRelic.id, replaceRelicId: released.id },
        });
    };

    return (
        <div {...dialog} className="fixed inset-0 z-50 flex items-end justify-center px-2 pt-[max(var(--aether-safe-area-top),0.5rem)] pb-[max(var(--aether-safe-area-bottom),0.5rem)] sm:items-center sm:px-4">
            <div className="ae-scrim" aria-hidden="true" />
            <div
                data-testid="relic-choice-panel"
                className="ae-sheet relative mx-auto flex max-h-[calc(100dvh-1rem)] w-full max-w-xl flex-col overflow-hidden px-3.5 pb-3.5 pt-4 sm:px-5 sm:pb-5 lg:max-w-3xl"
            >
                <div className="mb-3 flex shrink-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                        <div className="ae-eyebrow">{MSG.RELIC_CHOICE_EYEBROW}</div>
                        <h2 className="mt-1 aether-type-heading text-ae-ink">
                            {MSG.RELIC_CHOICE_TITLE}
                        </h2>
                    </div>
                    <div data-testid="relic-choice-slots" className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
                        <div className="flex items-center gap-1.5" aria-hidden="true">
                            {slotPips.map((filled, slot) => (
                                <span key={slot} className={`ae-relic-slot-pip${filled ? ' is-filled' : ''}`} />
                            ))}
                        </div>
                        <div className="aether-type-meta font-semibold tabular-nums text-ae-ink-2">
                            <span className="sr-only">{MSG.RELIC_CHOICE_SLOTS_SR} </span>
                            {ownedRelics.length}/{relicCapacity}
                        </div>
                    </div>
                </div>

                <div
                    data-testid="relic-choice-decision-strip"
                    data-relic-tone={relicDecision.tone}
                    role="group"
                    aria-label="유물 선택 추천 요약"
                    className="ae-well ae-relic-decision mb-3 grid shrink-0 grid-cols-3"
                >
                    {relicDecision.cells.map((cell) => (
                        <div key={cell.label} className="ae-relic-decision-cell min-w-0 px-3 py-2.5">
                            <div className="ae-relic-decision-label aether-type-label font-bold">
                                {cell.label}
                            </div>
                            <div className="mt-0.5 aether-type-body font-bold text-ae-ink">
                                {cell.value}
                            </div>
                        </div>
                    ))}
                </div>

                <div data-testid="relic-choice-options" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {isAtCapacity && (
                        <div
                            data-testid="relic-choice-capacity-notice"
                            className="ae-well mb-2 px-3 py-2.5 aether-type-meta font-semibold text-ae-gold-text"
                        >
                            {MSG.RELIC_CHOICE_CAPACITY_FULL(ownedRelics.length, relicCapacity)}
                        </div>
                    )}
                    <div className="grid gap-2 lg:grid-cols-3">
                        {relicCards.map((card) => {
                            const isReplaceTarget = replacementRelic != null && replacementRelic.id === card.relic.id;
                            const isConfirming = confirmingId !== null && confirmingId === card.relic.id;
                            return (
                                <RelicOfferCard
                                    key={card.relic.id}
                                    {...card}
                                    recommended={relicDecision.recommendedIndex === card.index}
                                    confirming={isConfirming}
                                    replaceTarget={isReplaceTarget}
                                    dimmed={confirmingId !== null && !isConfirming}
                                    pressed={isAtCapacity && pendingRelics.length > 1 ? isReplaceTarget : undefined}
                                    onSelect={() => handleSelect(card.relic)}
                                />
                            );
                        })}
                    </div>
                    {replacementRelic && (
                        <div data-testid="relic-replace-options" className="mt-3 space-y-2">
                            <div className="px-1 aether-type-meta font-bold text-ae-gold-text">
                                {MSG.RELIC_REPLACE_PROMPT(getRelicDisplayName(replacementRelic.name))}
                            </div>
                            {ownedRelics.map((owned, index) => (
                                <button
                                    key={owned.id ?? index}
                                    type="button"
                                    data-testid={`relic-replace-${index}`}
                                    onClick={() => handleReplace(owned)}
                                    aria-label={MSG.RELIC_REPLACE_OPTION_LABEL(
                                        getRelicDisplayName(owned.name),
                                        getRelicDisplayName(replacementRelic.name),
                                    )}
                                    className="ae-well ae-relic-replace grid min-h-[56px] w-full grid-cols-[40px_minmax(0,1fr)] items-center gap-2.5 px-2.5 py-2 text-left"
                                >
                                    <RelicIcon relic={owned} size={40} />
                                    <span className="block min-w-0">
                                        <span className="block aether-type-body font-bold text-ae-ink">
                                            {getRelicDisplayName(owned.name)}
                                        </span>
                                        <span className="mt-0.5 block aether-type-meta text-ae-ink-2">
                                            {formatRelicText(owned.desc)}
                                        </span>
                                    </span>
                                </button>
                            ))}
                            {pendingRelics.length > 1 && (
                                <ActionButton
                                    variant="ghost"
                                    data-testid="relic-replace-back"
                                    onClick={() => setSelectedReplacementId(null)}
                                    label={MSG.RELIC_REPLACE_BACK}
                                    className="w-full"
                                />
                            )}
                        </div>
                    )}
                </div>

                <div className="mt-3 shrink-0">
                    <ActionButton
                        variant="ghost"
                        data-testid="relic-choice-skip"
                        onClick={decline}
                        label={MSG.RELIC_CHOICE_SKIP}
                        className="w-full"
                    />
                </div>
            </div>
        </div>
    );
};

export default RelicChoicePanel;
