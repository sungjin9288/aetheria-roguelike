import {
    Backpack, BookOpen, ChevronsUp, CircleHelp, Coins, Droplet, Gem, Gift, Heart, HeartPulse, ShieldAlert, Skull, Sparkles, Swords, TrendingUp,
    type LucideIcon,
} from 'lucide-react';
import Chip, { type ChipTone } from '../ui/Chip';
import ChoiceCard, { ChoiceCardLine } from '../ui/ChoiceCard';
import { MSG } from '../../data/messages';
import {
    formatEventText, getEventChoicePreview, getEventChoiceStakes, getEventPreviewPieces,
    type EventChoicePreview, type EventChoiceTone, type EventStake,
} from '../../utils/eventPresentation';
import type { GameActions } from '../../hooks/actionDeps';
import type { GameEvent } from '../../types/session.js';
import type { Player } from '../../types/index.js';

/** 결과의 색은 토큰 하나씩 — 보상 금 · 회복 초록 · 위험 장밋빛 · 이야기 보라 · 미상 잉크. 카드 아이콘 · 계열 빛 · 결과 칩이 같이 읽는다. */
const TONE_STYLE: Readonly<Record<EventChoiceTone, { icon: LucideIcon; className: string; toneRgb: string; chip: ChipTone }>> = {
    reward: { icon: Gift, className: 'text-ae-gold-text', toneRgb: 'var(--aether-gold-rgb)', chip: 'gold' },
    recovery: { icon: HeartPulse, className: 'text-ae-good', toneRgb: 'var(--aether-good-rgb)', chip: 'good' },
    danger: { icon: ShieldAlert, className: 'text-ae-threat', toneRgb: 'var(--aether-threat-rgb)', chip: 'threat' },
    story: { icon: BookOpen, className: 'text-ae-exp', toneRgb: 'var(--aether-exp-rgb)', chip: 'ether' },
    unknown: { icon: CircleHelp, className: 'text-ae-ink-2', toneRgb: 'var(--aether-ink-3-rgb)', chip: 'neutral' },
};

const STAKE_ICON: Readonly<Record<EventStake, LucideIcon>> = {
    combat: Swords, hp: Heart, mp: Droplet, gold: Coins, exp: Sparkles, item: Backpack, relic: Gem, buff: ChevronsUp, stat: TrendingUp, status: Skull,
};

interface EventChoiceCardProps {
    index: number;
    title: string;
    preview: EventChoicePreview;
    /** 걸린 것(전투 · 생명 · 골드 …) — 방향 · 크기는 말하지 않는다. */
    stakes: EventStake[];
    /** 리듀서가 이 선택을 거부한 뒤 열어 둔 이유 — 언제나 온전한 한 줄로 보인다(이 화면에는 기록 창이 없다). */
    refused: boolean;
    onChoose: () => void;
}

/**
 * 선택지 카드 = 결과 아이콘 + 제목 + 보상 · 대가 칩(2026-12 화면 정리 C). '선택 N' · '예상 결과' 이름표는 화면에 없고 카드의
 * 읽기 이름이 말한다. 짧은 결과는 칩, 문장(거부 이유 · 결과를 숨기는 도박 · 한정 조우의 대가)은 잘리지 않는 한 줄이다.
 */
const EventChoiceCard = ({ index, title, preview, stakes, refused, onChoose }: EventChoiceCardProps) => {
    const style = TONE_STYLE[preview.tone];
    const PreviewIcon = style.icon;
    const pieces = refused ? null : getEventPreviewPieces(preview);
    const previewTestId = `event-choice-preview-${index}`;
    // 결과 글이 이미 말한 자원은 칩으로 되풀이하지 않는다.
    const stakeChips = stakes.filter((stake) => !preview.text.includes(MSG.EVENT_STAKE_LABELS[stake]));
    return (
        <ChoiceCard
            data-testid={`event-choice-${index}`}
            aria-label={MSG.EVENT_CHOICE_ARIA(index + 1, title, preview.text, stakes.map((stake) => MSG.EVENT_STAKE_LABELS[stake]))}
            onClick={(event) => {
                event.currentTarget.blur();
                onChoose();
            }}
            toneRgb={style.toneRgb}
            icon={<span className="ae-choice-card-well"><PreviewIcon size={20} strokeWidth={2} /></span>}
            title={title}
            lines={(
                <>
                    {!pieces && <ChoiceCardLine data-testid={previewTestId} className={style.className}>{preview.text}</ChoiceCardLine>}
                    {(pieces || stakeChips.length > 0) && (
                        <span className="ae-choice-chips">
                            {pieces && (
                                <span data-testid={previewTestId} className="ae-choice-chip-group">
                                    {pieces.map((piece, pieceIndex) => (
                                        <Chip key={`${pieceIndex}:${piece.text}`} tone={TONE_STYLE[piece.tone].chip}>
                                            {pieceIndex > 0 && <span className="sr-only"> · </span>}
                                            {piece.text}
                                        </Chip>
                                    ))}
                                </span>
                            )}
                            {stakeChips.length > 0 && (
                                <span data-testid={`event-choice-stakes-${index}`} className="ae-choice-chip-group">
                                    {stakeChips.map((stake) => {
                                        const StakeIcon = STAKE_ICON[stake];
                                        return <Chip key={stake} icon={<StakeIcon size={12} />}>{MSG.EVENT_STAKE_LABELS[stake]}</Chip>;
                                    })}
                                </span>
                            )}
                        </span>
                    )}
                </>
            )}
        />
    );
};

interface EventChoicesProps {
    currentEvent: GameEvent;
    actions?: Pick<GameActions, 'dismissEvent' | 'handleEventChoice'>;
    activeBuff?: Player['tempBuff'] | null;
    challengeModifiers?: Player['challengeModifiers'];
    className?: string;
}

/** 사건의 선택지 목록 — 사건 화면(`EventPanel`)과 지도 위 사건(`world/WorldEventSheet`)이 같은 카드 · 같은 미리보기를 쓴다. */
const EventChoices = ({ currentEvent, actions, activeBuff, challengeModifiers, className = '' }: EventChoicesProps) => {
    const choices = Array.isArray(currentEvent.choices) ? currentEvent.choices.slice(0, 3) : [];
    return (
        <div data-testid="event-choice-list" role="group" aria-label={MSG.EVENT_CHOICES_ARIA} className={`flex shrink-0 flex-col gap-2 ${className}`.trim()}>
            {choices.length > 0 ? choices.map((choice, idx) => (
                <EventChoiceCard
                    key={`${choice}_${idx}`}
                    index={idx}
                    title={formatEventText(choice)}
                    preview={getEventChoicePreview(currentEvent, idx, { activeBuff, player: { challengeModifiers } })}
                    stakes={getEventChoiceStakes(currentEvent, idx)}
                    refused={currentEvent.choiceFeedback?.choiceIndex === idx}
                    onChoose={() => actions?.handleEventChoice(idx)}
                />
            )) : (
                <ChoiceCard
                    data-testid="event-dismiss"
                    onClick={() => actions?.dismissEvent?.()}
                    title="이곳을 떠납니다."
                />
            )}
        </div>
    );
};

export default EventChoices;
