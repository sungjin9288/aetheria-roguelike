import { Backpack, BookOpen, Gift, GraduationCap, ListChecks, Map as MapIcon, MapPin, Moon, Route, ScrollText, Target } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import Chip from '../ui/Chip';
import { MSG } from '../../data/messages';
import type { getExpeditionPreparation } from '../../utils/adventureGuide';
import type { getTownActionPresentation } from '../../utils/townActionPresentation';

const townPrimaryIcons: Record<string, LucideIcon> = {
  claim_quest: Gift,
  explore: MapIcon,
  open_class: GraduationCap,
  open_inventory: Backpack,
  open_move: Route,
  open_quest_board: ScrollText,
  rest: Moon,
};

// 주 단추가 이미 말하는 준비 상태 — '…으로 출발'은 출발할 수 있다는 말이고, '임무 보상 받기'는 보상이 기다린다는 말이다.
const SAID_BY_PRIMARY: ReadonlySet<string> = new Set(['출발 가능', '보상 대기']);

interface ExpeditionPrepStripProps {
  preparation: ReturnType<typeof getExpeditionPreparation>;
  primary: ReturnType<typeof getTownActionPresentation>['primary'];
  onPrimaryAction: () => void;
  onOpenArchive?: () => void;
  /** 오늘의 임무 한 줄(2026-11 고도화 E2) — 누를 수 없는 정보다. */
  dailyLine: string;
  dailyComplete: boolean;
}

/**
 * 마을의 원정 준비 카드 — 목표 한 줄과 금빛 주 행동 하나다(`townActionPresentation`이 고른다).
 *   임무 게시판으로 가는 단추는 이 카드에 두지 않는다(빠른 행동 또는 시설의 '임무' 하나) — 같은 곳으로 가는 단추가 둘이었다.
 *   준비 상태 칩은 주 단추가 말하지 않는 것(휴식 권장 · 무기 필요 · 경로 확인 필요 …)만 그린다.
 */
const ExpeditionPrepStrip = ({
  preparation,
  primary,
  onPrimaryAction,
  onOpenArchive,
  dailyLine,
  dailyComplete,
}: ExpeditionPrepStripProps) => {
  const PrimaryIcon = townPrimaryIcons[primary.kind] || Route;
  const claiming = primary.kind === 'claim_quest';
  // 보상을 받을 때의 목표는 '무엇의 보상인가'다 — '마을에서 보상 받기'는 주 단추와 같은 말이다.
  const goal = (claiming && preparation.tracker?.title) || preparation.goalLabel;
  // 목표나 주 단추가 이미 목적지 이름을 말하면('고요한 숲 탐험 1번' · '고요한 숲으로 출발') 목적지는 그리지 않는다.
  const destinationSaid = claiming || `${goal} ${primary.label}`.includes(preparation.destination);

  return (
    <section
      data-testid="control-expedition-prep"
      data-expedition-readiness={preparation.readinessLabel}
      aria-label="원정 준비"
      className="aether-expedition-prep ae-card ae-prep-card px-3.5 pb-3 pt-1.5 font-readable"
    >
      <div className="flex items-center justify-between gap-2">
        {/* 2026-11 고도화 E2: 오늘의 임무 줄은 머리 줄의 왼쪽 칸에 겹쳐 놓는다 — 이 줄은 '모험 기록' 단추로 이미 44px라
            줄을 새로 쓰지 않는다(새 줄이 기록 창을 줄여 이야기 기록이 잘렸다, 원장 §159). */}
        <div
          data-testid="control-town-daily"
          className="flex min-w-0 items-center gap-1 aether-type-meta text-ae-ink-2"
        >
          <ListChecks size={13} aria-hidden="true" className={`shrink-0 ${dailyComplete ? 'text-ae-good' : 'text-ae-gold'}`} />
          <span className="tabular-nums">{dailyLine}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!SAID_BY_PRIMARY.has(preparation.readinessLabel) && <Chip tone="neutral">{preparation.readinessLabel}</Chip>}
          {onOpenArchive && (
            <button
              type="button"
              data-testid="mobile-console-open-archive"
              onClick={onOpenArchive}
              className="ae-btn ae-btn-ghost ae-prep-archive min-h-[44px]"
            >
              <span className="ae-btn-icon" aria-hidden="true"><BookOpen size={14} /></span>
              모험 기록
            </button>
          )}
        </div>
      </div>

      <div data-testid="control-town-goal" className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        <p className="flex min-w-0 items-center gap-1.5 aether-type-body font-semibold text-ae-ink">
          <Target size={15} aria-hidden="true" className="shrink-0 text-ae-gold" />
          <span className="sr-only">{MSG.TOWN_GOAL_LABEL}</span>
          <span className="min-w-0">{goal}</span>
        </p>
        {!destinationSaid && (
          <p className="flex shrink-0 items-center gap-1 aether-type-meta text-ae-ink-2">
            <MapPin size={13} aria-hidden="true" className="shrink-0" />
            <span className="sr-only">{MSG.TOWN_DESTINATION_LABEL}</span>
            {preparation.destination}
          </p>
        )}
      </div>

      <div data-testid="control-town-primary" data-town-primary-kind={primary.kind} className="mt-2.5">
        <ActionButton
          variant="primary"
          data-testid={primary.testId}
          disabled={primary.disabled}
          onClick={onPrimaryAction}
          icon={<PrimaryIcon size={16} />}
          label={primary.label}
          className="w-full"
        />
      </div>
    </section>
  );
};

export default ExpeditionPrepStrip;
