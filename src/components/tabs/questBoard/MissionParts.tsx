import type { ReactNode } from 'react';
import PixelIcon from '../../ui/PixelIcon';
import { MSG } from '../../../data/messages';
import type { Quest } from '../../../types/index.js';
import { isLifetimeCounterQuest } from '../../../utils/cumulativeQuestProgress';
import { getQuestVisual } from '../../../utils/questVisual';
import type { QuestObjectiveGate } from '../../../utils/questObjectiveGate';
import Chip from '../../ui/Chip';
import QuestTargetThumb from '../QuestTargetThumb';
import { getRiskChipTone, type MissionFacts } from './missionView';

/** 묶음 머리 — 제목과 오른쪽 값 한 줄. 상자 대신 머리카락 선 하나로 나눈다. */
export const SectionHead = ({ title, aside }: { title: string; aside?: ReactNode }) => (
  <div className="flex items-center justify-between gap-3 pb-1.5 ae-rule-b">
    <h3 className="min-w-0 font-display text-[14px] font-bold text-ae-ink">{title}</h3>
    {aside}
  </div>
);

interface QuestRowShellProps {
    children: ReactNode;
    kind: 'featured' | 'locked-preview' | 'available' | 'active' | 'bounty' | 'reward';
    testId: string;
    /** 이야기 임무(본편 장 · 곁가지 이야기를 여는 임무)는 같은 카드에 에테르 결만 더한다. */
    story?: boolean;
}

// 2026-10 에테르 유리: 임무 카드는 호박빛 유리(`.ae-town-mission`) — 보상 수령 가능은 초록 결, 이야기는 에테르 결.
export const QuestRowShell = ({ children, kind, testId, story = false }: QuestRowShellProps) => {
  const accent = kind === 'reward' ? 'is-reward' : kind === 'locked-preview' ? 'is-quiet' : story ? 'is-story' : '';
  return (
    <div data-testid={testId} data-quest-row-kind={kind} className={`ae-town-mission p-2 ${accent}`.trim()}>
      {children}
    </div>
  );
};

/** 목표 그림 — 횟수 · 골드 · 제작처럼 그림이 없는 목표는 같은 틀에 표적 아이콘을 둔다(줄이 어긋나지 않게). */
export const MissionArt = ({ quest, size = 'lg', dim = false }: { quest: Quest; size?: 'lg' | 'md'; dim?: boolean }) => (
  <span className={`flex shrink-0 ${dim ? 'opacity-60 grayscale' : ''}`.trim()}>
    {getQuestVisual(quest) ? <QuestTargetThumb quest={quest} size={size} /> : (
      <span aria-hidden="true" className={`ae-quest-thumb is-${size} text-ae-gold-text`}>
        <PixelIcon name="target" scale={2} />
      </span>
    )}
  </span>
);

const FACT_CHIP_CLASS = 'max-w-full whitespace-normal text-left';

/** 지역 · 위험(잠겼으면 이유) · 보상 — 아이콘이 이름표를 대신하고, 이름은 읽기 전용으로 남긴다. */
export const MissionChips = ({ route, risk, lock, reward }: MissionFacts) => (
  <span data-testid="quest-mission-chips" className="mt-1 flex flex-wrap gap-1">
    {route && (
      <Chip icon={<PixelIcon name="pinSmall" />} className={FACT_CHIP_CLASS}>
        <span><span className="sr-only">{MSG.QUEST_BOARD_DESTINATION} </span>{route}</span>
      </Chip>
    )}
    {risk && (
      <Chip tone={getRiskChipTone(risk.tone)} icon={<PixelIcon name={risk.tone === 'danger' || risk.tone === 'warning' ? 'warning' : 'shield'} />} className={FACT_CHIP_CLASS}>
        <span><span className="sr-only">{MSG.QUEST_BOARD_RISK} </span>{risk.label}</span>
      </Chip>
    )}
    {lock && (
      <Chip icon={<PixelIcon name="lockSmall" />} data-testid="quest-lock-reason" className={FACT_CHIP_CLASS}>
        <span><span className="sr-only">{MSG.QUEST_BOARD_LOCKED} </span>{lock}</span>
      </Chip>
    )}
    {reward && (
      <Chip tone="gold" icon={<PixelIcon name="gift" />} className={FACT_CHIP_CLASS}>
        <span><span className="sr-only">{MSG.QUEST_BOARD_REWARD} </span>{reward}</span>
      </Chip>
    )}
  </span>
);

/** Wave 28: 목표 지역에 아직 걸어 들어갈 수 없을 때만 실제 진입 레벨을 말한다(수락 규칙은 그대로). */
export const QuestObjectiveGateLine = ({ gate }: { gate: QuestObjectiveGate | null }) => (gate ? (
  <span data-testid="quest-objective-gate" className="aether-type-meta mt-1 block font-readable text-ae-gold-text">
    {MSG.QUEST_OBJECTIVE_GATE_NOTICE(gate.map, gate.routeGateLevel)}
  </span>
) : null);

/** 진행도를 평생 누적 기록에서 읽는 임무 표시 — 판정은 진행도와 같은 표(`isLifetimeCounterQuest`)가 소유한다. */
export const LifetimeCounterChip = ({ quest }: { quest: Quest }) => (isLifetimeCounterQuest(quest) ? (
  <Chip title={MSG.QUEST_LIFETIME_COUNTER_HINT} data-testid="quest-lifetime-counter-chip">
    {MSG.QUEST_LIFETIME_COUNTER_CHIP}
  </Chip>
) : null);
