import { BookOpen, X } from 'lucide-react';
import { MSG } from '../../data/messages';
import { getVisibleLocationVisual } from '../../utils/challengeRules';
import { stripPictographs } from '../../utils/logText';
import type { Player } from '../../types/index.js';
import type { LogEntry } from '../../types/session.js';

interface TownStoryCardProps {
    player: Player;
    /** 보일 줄 — `getOpenTownStory`(`utils/fieldStage.ts`)가 고른다 */
    lines: readonly LogEntry[];
    onDismiss?: (lastLogId: string) => void;
}

/** 마을 이야기 카드 — 임무를 받거나 보상을 받은 뒤의 이야기를 마을 위에서 읽는다. */
const TownStoryCard = ({ player, lines, onDismiss }: TownStoryCardProps) => {
    const visual = getVisibleLocationVisual(player);
    const lastId = lines[lines.length - 1]?.id;
    return (
        <article data-testid="town-story-card" aria-label={MSG.TOWN_STORY_CARD_TITLE} className="ae-town-story-card">
            <header className="ae-town-story-card-head">
                {visual ? (
                    <img src={visual.src} alt="" aria-hidden="true" width={40} height={40} className="ae-town-story-card-art" />
                ) : (
                    <BookOpen size={18} aria-hidden="true" className="shrink-0 text-ae-gold-text" />
                )}
                <h3 className="min-w-0 flex-1 font-display text-[15px] font-bold leading-tight text-ae-gold-text">{MSG.TOWN_STORY_CARD_TITLE}</h3>
                <button
                    type="button"
                    data-testid="town-story-card-close"
                    aria-label={MSG.TOWN_STORY_CARD_CLOSE_ARIA}
                    onClick={() => lastId && onDismiss?.(lastId)}
                    className="ae-town-story-card-close"
                >
                    <X size={18} aria-hidden="true" />
                </button>
            </header>
            <div className="ae-town-story-card-body">
                {lines.map((line) => (
                    <p key={line.id} data-story-line-type={line.type} className="ae-town-story-card-line">{stripPictographs(line.text)}</p>
                ))}
            </div>
        </article>
    );
};

export default TownStoryCard;
