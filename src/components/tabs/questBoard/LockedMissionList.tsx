import { ChevronDown } from 'lucide-react';
import { MSG } from '../../../data/messages';
import type { Player } from '../../../types/index.js';
import { getQuestMark } from '../../../utils/questVisual';
import QuestMark from '../../QuestMark';
import { LifetimeCounterChip, MissionArt, MissionChips } from './MissionParts';
import { getMissionFacts, getQuestObjectiveText, type LockedMission } from './missionView';

/** 곧 열릴 임무 — 지금 고를 수 없는 것이라 접어 둔다. 펼치면 무엇을 하는 임무인지와 여는 조건 하나를 보인다. */
const LockedMissionList = ({ missions, player }: { missions: LockedMission[]; player: Player }) => (
  <details data-testid="quest-board-locked" className="group">
    <summary data-testid="quest-board-locked-toggle" className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-ae-sm font-readable shadow-[inset_0_-1px_0_var(--aether-hairline)] [&::-webkit-details-marker]:hidden">
      <span className="font-display text-[14px] font-bold text-ae-ink">{MSG.QUEST_BOARD_LOCKED_TITLE}</span>
      <span className="text-[12px] tabular-nums text-ae-ink-2">{missions.length}</span>
      <ChevronDown size={16} aria-hidden="true" className="ml-auto text-ae-ink-3 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
    </summary>
    <div className="mt-1.5 grid gap-1.5">
      {missions.map((quest) => (
        <div key={`locked_${quest.id}`} data-testid="quest-locked-row" className="aether-locked-row flex items-center gap-2.5 rounded-ae-md p-2">
          <MissionArt quest={quest} size="md" dim />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className="font-display text-[14px] font-bold text-ae-ink-2"><QuestMark mark={getQuestMark(quest)} />{quest.title}</span>
              <LifetimeCounterChip quest={quest} />
            </div>
            <div className="aether-type-body mt-0.5 font-readable text-ae-ink-2">{getQuestObjectiveText(quest)}</div>
            <MissionChips {...getMissionFacts({ quest, isLockedPreview: true }, player)} />
          </div>
        </div>
      ))}
    </div>
  </details>
);

export default LockedMissionList;
