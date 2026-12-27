import { X } from 'lucide-react';
import EventChoices from '../event/EventChoices';
import Chip from '../ui/Chip';
import { MSG } from '../../data/messages';
import { formatEventText, getEventPanelCopy } from '../../utils/eventPresentation';
import { stripPictographs } from '../../utils/logText';
import type { GameActions } from '../../hooks/actionDeps';
import type { GameEvent } from '../../types/session';
import type { Player } from '../../types/index.js';

interface WorldEventSheetProps {
    player: Player;
    /** 없으면 이야기를 준비하는 중이다 */
    event: GameEvent | null;
    actions: Pick<GameActions, 'dismissEvent' | 'handleEventChoice'>;
}

/** 지도 위 사건의 말풍선과 선택지(2026-12, ONE_WORLD_PLAN §4.3) — 선택지 · 미리보기 · 거부 이유는 사건 화면(`EventPanel`)과 같은 부품이다. */
const WorldEventSheet = ({ player, event, actions }: WorldEventSheetProps) => {
    if (!event) return <p role="status" className="ae-world-speech font-readable">{MSG.AI_EVENT_PREPARING}</p>;
    const { title, kind } = getEventPanelCopy(event);
    return (
        <section data-testid="event-panel" aria-label={title} className="ae-world-event">
            <div data-testid="event-situation" className="ae-world-speech">
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="min-w-0 flex-1 font-display text-[15px] font-extrabold leading-tight text-ae-gold-text">{title}</h2>
                    {!title.includes(kind) && <Chip tone="ether">{kind}</Chip>}
                    <button type="button" data-testid="event-close" aria-label={MSG.UI_BACK} onClick={() => actions.dismissEvent()} className="ae-world-speech-close">
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>
                <p aria-live="polite" className="font-readable text-[14px] leading-relaxed text-ae-ink">{stripPictographs(formatEventText(event.desc))}</p>
            </div>
            <EventChoices currentEvent={event} actions={actions} activeBuff={player.tempBuff} challengeModifiers={player.challengeModifiers} />
        </section>
    );
};

export default WorldEventSheet;
