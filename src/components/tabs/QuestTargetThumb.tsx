import type { Quest } from '../../types/index.js';
import { getQuestVisual } from '../../utils/questVisual';

/**
 * 2026-12 글 흔적 걷어내기 V7 — 임무 카드의 목표 그림(몬스터 초상 · 지역 그림). 게시판은 크게, 기록 탭은 작게 쓴다. 목표가 그림이 없으면 아무것도 그리지 않는다.
 * 임무 문장이 목표를 말하므로 장식이다(`aria-hidden`).
 */
const QuestTargetThumb = ({ quest, size = 'md' }: { quest: Pick<Quest, 'target' | 'location'>; size?: 'lg' | 'md' }) => {
    const visual = getQuestVisual(quest);
    if (!visual) return null;
    return (
        <span
            data-testid="quest-target-thumb"
            data-quest-visual={visual.kind}
            data-quest-visual-key={visual.key}
            aria-hidden="true"
            className={`ae-quest-thumb is-${visual.kind} is-${size}`}
        >
            <img src={visual.src} alt="" loading="lazy" decoding="async" />
        </span>
    );
};

export default QuestTargetThumb;
