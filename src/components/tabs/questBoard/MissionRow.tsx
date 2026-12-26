import { ChevronDown } from 'lucide-react';
import { MSG } from '../../../data/messages';
import type { Player } from '../../../types/index.js';
import { isSelfDescribingHuntQuest } from '../../../utils/questOperations.js';
import { getQuestObjectiveGateNotice } from '../../../utils/questObjectiveGate';
import { getQuestMark } from '../../../utils/questVisual';
import QuestMark from '../../QuestMark';
import ActionButton from '../../ui/ActionButton';
import Chip from '../../ui/Chip';
import { LifetimeCounterChip, MissionArt, MissionChips, QuestObjectiveGateLine, QuestRowShell } from './MissionParts';
import { getMissionFacts, getMissionTitle, getQuestObjectiveText, getResonanceChipTone, type BoardMission, type OpenMission } from './missionView';

/** 펼친 안내의 한 줄 — 이름표와 값. */
const DetailLine = ({ label, value }: { label: string; value: string }) => (
  <div className="flex gap-2">
    <dt className="w-14 shrink-0 text-ae-ink-3">{label}</dt>
    <dd className="min-w-0 flex-1 text-ae-ink">{value}</dd>
  </div>
);

/** 펼쳤을 때만 보이는 것 — 줄에 이미 있는 말(지역 · 보상 · 추천 줄의 소문)은 되풀이하지 않는다. */
const MissionDetail = ({ mission, hookShown }: { mission: OpenMission; hookShown: boolean }) => {
  const { quest, brief, meta, resonance, reason, storyHook } = mission;
  return (
    <div data-testid="quest-board-detail-sheet" className="aether-type-body mt-2 space-y-1.5 px-1 pb-1 pt-2 font-readable shadow-[inset_0_1px_0_var(--aether-hairline)]">
      {!(hookShown && reason === storyHook) && <p className="text-ae-ink-2">{reason}</p>}
      <dl className="space-y-1">
        <DetailLine label={MSG.QUEST_BOARD_OBJECTIVE} value={getQuestObjectiveText(quest)} />
        <DetailLine label={MSG.QUEST_BOARD_RISK} value={`${brief.riskLabel} · ${brief.riskDetail}`} />
        <DetailLine label={MSG.QUEST_BOARD_RETURN} value={brief.extraction} />
      </dl>
      <div className="flex flex-wrap gap-1">
        <Chip className="tabular-nums">{MSG.LEVEL_LABEL(quest.minLv || 1)}</Chip>
        <Chip>{meta.emphasis}</Chip>
        {quest.buildTag && <Chip>{quest.buildLabel || quest.buildTag}</Chip>}
        {resonance.label && <Chip tone={getResonanceChipTone(resonance.score)}>{resonance.label}</Chip>}
      </div>
    </div>
  );
};

/** 그림 옆의 글 — 제목(펼치는 줄이면 끝에 화살표), (제목이 대상을 말하지 않으면) 목표, 칩. */
const MissionSummary = ({ mission, player, expanded }: { mission: BoardMission; player: Player; expanded?: boolean }) => {
  const { quest, isLockedPreview } = mission;
  return (
    <span className="block min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className={`aether-type-title min-w-0 font-display font-bold ${isLockedPreview ? 'text-ae-ink-2' : 'text-ae-ink'}`}><QuestMark mark={getQuestMark(quest)} />{getMissionTitle(quest)}</span>
          <LifetimeCounterChip quest={quest} />
        </span>
        {expanded !== undefined && (
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`shrink-0 text-ae-ink-3 transition-transform duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
          />
        )}
      </span>
      {!isSelfDescribingHuntQuest(quest) && (
        <span data-testid="quest-featured-objective" className="aether-type-body mt-0.5 block font-readable text-ae-ink-2">
          {getQuestObjectiveText(quest)}
        </span>
      )}
      <MissionChips {...getMissionFacts(mission, player)} />
      {!isLockedPreview && <QuestObjectiveGateLine gate={getQuestObjectiveGateNotice(quest, player.level)} />}
    </span>
  );
};

interface MissionRowProps {
    mission: BoardMission;
    player: Player;
    kind: 'featured' | 'available';
    expanded: boolean;
    onToggle: () => void;
    onAccept: () => void;
    acceptTestId: string;
    /** 이 화면의 금빛 주 행동 — 첫 번째로 받을 수 있는 추천 임무 하나뿐이다. */
    primary?: boolean;
}

/** 받을 임무 한 줄 — 왼쪽 그림과 글을 누르면 안내가 펼쳐지고, 오른쪽은 수락 하나다. 잠긴 임무는 누를 것이 없다. */
const MissionRow = ({ mission, player, kind, expanded, onToggle, onAccept, acceptTestId, primary = false }: MissionRowProps) => {
  if (mission.isLockedPreview) {
    return (
      <QuestRowShell kind="locked-preview" testId="quest-decision-row">
        <div className="flex items-center gap-2.5">
          <MissionArt quest={mission.quest} dim />
          <MissionSummary mission={mission} player={player} />
        </div>
      </QuestRowShell>
    );
  }
  const title = getMissionTitle(mission.quest);
  return (
    <QuestRowShell kind={kind} testId="quest-decision-row" story={mission.lane === 'story'}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="quest-board-detail-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-ae-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ae-ether"
        >
          <MissionArt quest={mission.quest} />
          <MissionSummary mission={mission} player={player} expanded={expanded} />
        </button>
        <ActionButton
          variant={primary ? 'primary' : 'glass'}
          data-testid={acceptTestId}
          onClick={onAccept}
          label={MSG.QUEST_BOARD_ACCEPT}
          aria-label={MSG.QUEST_BOARD_ACCEPT_ARIA(title)}
          className="aether-type-body min-h-11 w-14 shrink-0 px-1 font-readable font-bold"
        />
      </div>
      {/* 소문은 카드 전체 폭을 쓴다 — 그림과 단추 사이(375px에서 약 150px)에 두면 다섯 줄이 되어 셋째 추천을 첫 화면 밖으로 밀었다. */}
      {kind === 'featured' && mission.storyHook && (
        <p data-testid="quest-story-hook" className="aether-type-body mt-1 px-1 font-readable text-ae-ether-hi">{mission.storyHook}</p>
      )}
      {expanded && <MissionDetail mission={mission} hookShown={kind === 'featured'} />}
    </QuestRowShell>
  );
};

export default MissionRow;
