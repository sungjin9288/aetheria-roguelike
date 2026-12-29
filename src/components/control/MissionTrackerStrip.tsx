import { Gift, MapPin, Undo2 } from 'lucide-react';
import type { QuestTracker } from '../../utils/adventureGuide';
import { MAX_EXPEDITION_FOCUS_QUESTS } from '../../utils/expeditionMissionFocus';
import QuestMark from '../QuestMark';

/**
 * 원정 임무 카드 — 호박빛 카드 하나(2026-10 에테르 유리, 시안 mock-expedition).
 *   보상 대기는 금빛 림, 현상수배는 장밋빛 림이 더해진다(`data-tracker-kind`). 진행 막대는 장식이고 숫자는 칩이 말한다.
 *   다 한 임무는 선물 그림과 한 줄이다 — 원정 중에는 받을 수 없으므로 단추가 없다(받는 단추는 마을의 주 행동이다).
 */
interface MissionTrackerStripProps {
  tracker: QuestTracker;
  /** 2026-11 화면 B안: 지도 위에서는 한 장의 얇은 띠다 — 제목 · 다음 걸음 · 진행 수만(막대 · 장소 · 귀환 · 원정 목록은 임무 탭에 있다). */
  compact?: boolean;
}

const MissionTrackerStrip = ({ tracker, compact = false }: MissionTrackerStripProps) => {
  const focusQuests = tracker.focusQuests || [];
  const showFocusOverview = !compact && tracker.focusQuests?.length > 1;
  if (tracker.kind === 'claimable') {
    return (
      <section
        data-testid="control-mission-tracker"
        data-tracker-kind={tracker.kind}
        data-compact={compact ? 'true' : undefined}
        aria-label="현재 임무"
        className="aether-mission-strip ae-mission-card flex items-center gap-2.5 px-2.5 py-2 font-readable"
      >
        <Gift size={18} aria-hidden="true" className="shrink-0 text-ae-gold" />
        <span className="min-w-0 flex-1 aether-type-body font-bold text-ae-ink"><QuestMark mark={tracker.mark} />{tracker.title}</span>
        <span className="shrink-0 aether-type-meta font-semibold text-ae-gold-text">{tracker.nextStep}</span>
      </section>
    );
  }
  const progress = Math.max(0, Math.min(100, tracker.progressPercent || 0));

  return (
    <section
      data-testid="control-mission-tracker"
      data-tracker-kind={tracker.kind}
      data-compact={compact ? 'true' : undefined}
      aria-label="현재 임무"
      className={`aether-mission-strip ae-mission-card font-readable ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2.5'}`}
    >
      <div className={`flex justify-between gap-3 ${compact ? 'items-center' : 'items-start'}`}>
        <div className="min-w-0">
          {!compact && <div className="ae-eyebrow tabular-nums">이번 원정 · {tracker.focusCount}/{MAX_EXPEDITION_FOCUS_QUESTS}</div>}
          <div className={`${compact ? '' : 'mt-1 '}aether-type-title font-extrabold text-ae-ink`}>
            <QuestMark mark={tracker.mark} />{tracker.title}
          </div>
          <div className="mt-0.5 aether-type-body text-ae-ink-2">
            {tracker.nextStep}
          </div>
        </div>
        <div className="ae-mission-count shrink-0 tabular-nums">
          {tracker.progressLabel}
        </div>
      </div>
      {!compact && (
        <div aria-hidden="true" className="ae-gauge ae-gauge-ether ae-sunk ae-mission-gauge mt-3">
          <div className="ae-gauge-fill" style={{ width: `${progress}%` }} />
        </div>
      )}
      {showFocusOverview && (
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 min-[401px]:grid-cols-3" data-testid="control-expedition-focus-list">
          {focusQuests.map((quest) => (
            <div key={quest.questId} className="ae-well flex min-h-[40px] min-w-0 items-center justify-between gap-2 rounded-ae-sm px-2.5 py-1.5">
              <div className="min-w-0 break-words aether-type-meta font-semibold text-ae-ink"><QuestMark mark={quest.mark} />{quest.title}</div>
              <div className="shrink-0 aether-type-label tabular-nums text-ae-ink-3">{quest.progressLabel}</div>
            </div>
          ))}
        </div>
      )}
      {!compact && <div
        data-testid="control-mission-context"
        className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 aether-type-meta text-ae-ink"
      >
        {/* 2026-11 마을 · 지도 무대: 칸 이름(장소 · 귀환)은 아이콘이다 — 소유자 2026-11-18 "글자의 나열을 최소로". 낭독기는 이름을 읽는다. */}
        <div className="inline-flex min-w-0 items-center gap-1 font-semibold">
          <MapPin size={13} aria-hidden="true" className="shrink-0 text-ae-ink-3" />
          <span className="sr-only">장소</span>
          {tracker.routeLabel || '현재 지역'}
        </div>
        <div className="inline-flex min-w-0 items-center gap-1 font-semibold">
          <Undo2 size={13} aria-hidden="true" className="shrink-0 text-ae-ink-3" />
          <span className="sr-only">귀환</span>
          {tracker.returnLabel || '계속 진행'}
        </div>
      </div>}
    </section>
  );
};

export default MissionTrackerStrip;
