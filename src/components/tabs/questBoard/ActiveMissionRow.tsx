import { Gift, House, Target } from 'lucide-react';
import { MSG } from '../../../data/messages';
import type { GameActions } from '../../../hooks/actionDeps';
import type { Player } from '../../../types/index.js';
import { getQuestObjectiveGateNotice } from '../../../utils/questObjectiveGate';
import { getQuestMark } from '../../../utils/questVisual';
import QuestMark from '../../QuestMark';
import ActionButton from '../../ui/ActionButton';
import Chip from '../../ui/Chip';
import { LifetimeCounterChip, MissionArt, MissionChips, QuestObjectiveGateLine, QuestRowShell } from './MissionParts';
import {
    getQuestObjectiveText, getQuestProgressPercent, getQuestProgressText, getResonanceChipTone, getRewardSummary, type ActiveMission,
} from './missionView';

type ActiveMissionActions = Pick<GameActions, 'toggleExpeditionFocusQuest' | 'completeQuest' | 'abandonQuest'>;

/** 진행 막대 옆의 수 — 완료는 초록, 현상수배는 금빛, 그 밖은 에테르. */
const MissionProgress = ({ entry }: { entry: ActiveMission }) => {
  const fill = entry.isComplete ? 'bg-ae-good' : entry.isBounty ? 'bg-ae-gold' : 'bg-ae-ether';
  return (
    <div className="mt-2 flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ae-sunk">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${fill}`}
          style={{ width: `${getQuestProgressPercent(entry.progress, entry.quest.goal!)}%` }}
        />
      </div>
      <span data-testid="quest-operation-progress" className="shrink-0 text-[12px] font-semibold tabular-nums text-ae-ink">
        {getQuestProgressText(entry.quest, entry.progress)}
      </span>
    </div>
  );
};

const AbandonConfirm = ({ entry, onCancel, onConfirm }: { entry: ActiveMission; onCancel: () => void; onConfirm: () => void }) => (
  <div data-testid="quest-board-abandon-warning" className="mt-2 pt-2 shadow-[inset_0_1px_0_var(--aether-hairline)]">
    <div className="font-readable text-[12px] leading-[1.45] text-ae-threat">
      {MSG.QUEST_ABANDON_PROGRESS_LOSS(getQuestProgressText(entry.quest, entry.progress))}
      {entry.isBounty && ` ${MSG.BOUNTY_ABANDON_WARNING}`}
    </div>
    <div className="mt-2 grid grid-cols-2 gap-2">
      <ActionButton variant="ghost" data-testid="quest-board-abandon-cancel" onClick={onCancel} label="계속 진행" className="min-h-[44px] px-3 text-[13px]" />
      <ActionButton variant="danger" data-testid="quest-board-abandon-confirm" onClick={onConfirm} label="포기 확정" className="min-h-[44px] px-3 text-[13px]" />
    </div>
  </div>
);

interface ActiveMissionRowProps {
    entry: ActiveMission;
    player: Player;
    focused: boolean;
    focusLimitReached: boolean;
    confirmingAbandon: boolean;
    onConfirmAbandon: (questId: string | number | null) => void;
    actions?: ActiveMissionActions;
}

const MissionActions = ({ entry, focused, focusLimitReached, onConfirmAbandon, actions }: Omit<ActiveMissionRowProps, 'player' | 'confirmingAbandon'>) => (
  <div className="mt-2 grid grid-cols-2 gap-2">
    <ActionButton
      data-testid="quest-board-toggle-expedition-focus"
      data-focus-selected={focused}
      title={focused ? '이번 원정에서 제외' : '이번 원정에 추가'}
      disabled={!focused && focusLimitReached}
      onClick={() => actions?.toggleExpeditionFocusQuest(entry.id)}
      icon={<Target size={15} />}
      label={focused ? '원정 제외' : '원정 추가'}
      className="aether-disabled-action min-h-[44px] px-3 text-[13px]"
    />
    {entry.isComplete ? (
      <ActionButton
        data-testid="quest-board-claim-reward"
        onClick={() => actions?.completeQuest(entry.id)}
        icon={<Gift size={15} className="text-ae-good" />}
        label="보상 받기"
        className="min-h-[44px] px-3 text-[13px]"
      />
    ) : (
      <ActionButton variant="ghost" data-testid="quest-board-abandon-mission" onClick={() => onConfirmAbandon(entry.id)} label="임무 포기" className="min-h-[44px] px-3 text-[13px]" />
    )}
  </div>
);

/** 진행 중 임무 한 장 — 그림 · 제목 · 칩 · 진행 막대 · 조작. 끝낸 임무는 보상만 남긴다(지역 · 위험 · 귀환은 더 쓸 데가 없다). */
const ActiveMissionRow = ({ entry, player, focused, focusLimitReached, confirmingAbandon, onConfirmAbandon, actions }: ActiveMissionRowProps) => {
  const { quest, brief, resonance, isBounty, isComplete } = entry;
  const reward = getRewardSummary(quest.reward, player);
  return (
    <QuestRowShell kind={isComplete ? 'reward' : isBounty ? 'bounty' : 'active'} testId="quest-active-row">
      <div className="flex items-center gap-2.5">
        <MissionArt quest={quest} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <div className={`font-display text-[15px] font-bold ${isComplete ? 'text-ae-good' : 'text-ae-ink'}`}><QuestMark mark={getQuestMark(quest)} />{quest.title}</div>
            <LifetimeCounterChip quest={quest} />
            {focused && <Chip tone="ether">이번 원정</Chip>}
            {quest.buildTag && <Chip>{quest.buildLabel || quest.buildTag}</Chip>}
            {resonance.label && <Chip tone={getResonanceChipTone(resonance.score)}>{resonance.label}</Chip>}
          </div>
          {!isBounty && <div className="aether-type-body mt-0.5 font-readable text-ae-ink-2">{getQuestObjectiveText(quest)}</div>}
          {!isBounty && !isComplete && <QuestObjectiveGateLine gate={getQuestObjectiveGateNotice(quest, player.level)} />}
          <MissionChips {...(isComplete ? { reward } : { route: brief.route, risk: { label: brief.riskLabel, tone: brief.riskTone }, reward })} />
        </div>
      </div>
      {!isComplete && (
        <div data-testid="quest-return-rule" className="aether-type-body mt-2 flex items-start gap-1.5 font-readable text-ae-ink-2">
          <House size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ae-ink-3" />
          <span><span className="sr-only">{MSG.QUEST_BOARD_RETURN} </span>{brief.extraction}</span>
        </div>
      )}
      <MissionProgress entry={entry} />
      {confirmingAbandon ? (
        <AbandonConfirm
          entry={entry}
          onCancel={() => onConfirmAbandon(null)}
          onConfirm={() => {
            actions?.abandonQuest(entry.id);
            onConfirmAbandon(null);
          }}
        />
      ) : (
        <MissionActions entry={entry} focused={focused} focusLimitReached={focusLimitReached} onConfirmAbandon={onConfirmAbandon} actions={actions} />
      )}
    </QuestRowShell>
  );
};

export default ActiveMissionRow;
