import type { ReactNode } from 'react';
import { ChevronDown, Flag, Landmark } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import { MSG } from '../../data/messages';
import { getPreferredScrollBehavior } from '../../utils/scrollBehavior';

interface LastExpeditionLine {
  destination: string;
  battles: number;
  explores: number;
  expGained: number;
}

interface TownActionsProps {
  lastExpedition: LastExpeditionLine | null;
  onOpenDebrief: () => void;
  quickButtons: ReactNode;
  quickCount: number;
  facilityButtons: ReactNode;
  facilityCount: number;
  /** 접힌 시설 줄의 작은 아이콘(이름 나열 대신 — 소유자 2026-11-18 "글자의 나열을 최소로"). */
  facilityIcons: ReactNode[];
}

// 2026-10 통합 감사(UX-01): 접힌 마을 시설을 열면 단추가 화면 아래(작은 폰에서는 전부)에 그려져
//   "눌러도 아무 일이 없는" 것처럼 보였다. 열릴 때 펼친 시설 묶음을 화면 안으로 끌어온다(닫을 때는 그대로).
const revealTownFacilities = (details: HTMLDetailsElement) => {
  if (!details.open) return;
  details.scrollIntoView({ block: 'nearest', behavior: getPreferredScrollBehavior() });
};

const quickGridClass = (count: number) => {
  if (count === 3) return 'grid grid-cols-3 gap-2';
  if (count > 1) return 'grid grid-cols-2 gap-2';
  return 'grid grid-cols-1 gap-2';
};

/**
 * 마을 조작판의 아래쪽(2026-10 에테르 유리) — 빠른 행동(유리) 한 줄과 접히는 마을 시설(유리 격자).
 *   지난 원정의 정리를 다시 여는 곳은 여기뿐이라 빠른 행동 줄의 끝에 낮은 단추로 둔다 — 지역 · 전투 · 탐험 · 경험은 단추 이름과
 *   여는 화면이 말한다(줄 하나를 더 쓰지 않는다).
 *   단추 자체는 조작판의 `renderActionButton`이 그린다 — 이 컴포넌트는 배치만 소유한다.
 */
const TownActions = ({
  lastExpedition,
  onOpenDebrief,
  quickButtons,
  quickCount,
  facilityButtons,
  facilityCount,
  facilityIcons,
}: TownActionsProps) => (
  <>
    <div data-testid="control-town-quick-actions" className={`ae-town-quick ${quickGridClass(quickCount + (lastExpedition ? 1 : 0))}`}>
      {quickButtons}
      {lastExpedition && (
        <ActionButton
          variant="ghost"
          data-testid="control-last-expedition"
          title={MSG.LAST_EXPEDITION_TITLE(lastExpedition.destination)}
          aria-label={`${MSG.LAST_EXPEDITION_TITLE(lastExpedition.destination)} — ${MSG.LAST_EXPEDITION_SUMMARY_LINE(
            lastExpedition.battles, lastExpedition.explores, lastExpedition.expGained,
          )}`}
          icon={<Flag size={16} />}
          label={<span>{MSG.LAST_EXPEDITION_LABEL}</span>}
          onClick={onOpenDebrief}
          className="ae-dock-btn"
        />
      )}
    </div>
    {facilityCount > 0 && (
      <details
        data-testid="control-town-facilities"
        onToggle={(event) => revealTownFacilities(event.currentTarget)}
        className="ae-town-facilities group"
      >
        <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 px-3 py-2 text-left font-readable [&::-webkit-details-marker]:hidden">
          <Landmark size={16} aria-hidden="true" className="shrink-0 text-ae-gold" />
          <span className="shrink-0 aether-type-title font-semibold text-ae-ink">{MSG.TOWN_FACILITIES_TITLE}</span>
          <span aria-hidden="true" className="ae-town-facility-icons flex min-w-0 flex-1 items-center justify-end gap-2 text-ae-ink-2">
            {facilityIcons}
          </span>
          <ChevronDown size={16} aria-hidden="true" className="ae-town-facilities-chevron shrink-0 text-ae-ink-3" />
        </summary>
        <div data-testid="control-town-facility-actions" className="ae-town-facility-grid grid grid-cols-3 gap-2 p-2 pt-0">
          {facilityButtons}
        </div>
      </details>
    )}
  </>
);

export default TownActions;
