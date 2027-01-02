import PixelIcon from './ui/PixelIcon';
import type { PixelIconName } from './ui/pixelIconMaps';
import { MSG } from '../data/messages';
import type { QuestMarkKind } from '../types/index.js';

const MARKS: Readonly<Record<QuestMarkKind, { icon: PixelIconName; tone: string }>> = {
    story: { icon: 'book', tone: 'text-ae-ether-hi' },
    boss: { icon: 'skull', tone: 'text-ae-threat' },
    abyss: { icon: 'stairs', tone: 'text-ae-ink-2' },
};

/**
 * 임무 제목 앞의 표식 — 제목 글자에 붙어 있던 대괄호 머리표(이야기 · 보스 · 심연)를 대신한다(2026-12-26 소유자 결정).
 * 제목과 한 줄로 흐르는 글자 크기 아이콘이고, 종류 이름은 낭독기만 읽는다. 어느 임무가 표식을 드는지는 `getQuestMark`가 정한다.
 */
const QuestMark = ({ mark }: { mark: QuestMarkKind | null }) => {
    if (!mark) return null;
    const { icon, tone } = MARKS[mark];
    return (
        <>
            <span aria-hidden="true" data-testid="quest-mark" data-quest-mark={mark} className={`mr-1 inline-block align-[-0.15em] ${tone}`}><PixelIcon name={icon} /></span>
            <span className="sr-only">{MSG.QUEST_MARK_LABELS[mark]} </span>
        </>
    );
};

export default QuestMark;
