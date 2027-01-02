import { useState } from 'react';
import { motion as Motion } from 'framer-motion';
import PixelIcon from '../ui/PixelIcon';
import { MSG } from '../../data/messages';
import type { GameActions } from '../../hooks/actionDeps';
import type { GameMode } from '../../reducers/gameStates';
import type { Player } from '../../types/index.js';
import { getPreparedExpeditionFocusQuestIds, MAX_EXPEDITION_FOCUS_QUESTS } from '../../utils/expeditionMissionFocus.js';
import { getQuestBoardRecommendations } from '../../utils/questOperations.js';
import FocusPanelHeader from '../FocusPanelHeader';
import ActionButton from '../ui/ActionButton';
import Chip from '../ui/Chip';
import ActiveMissionRow from './questBoard/ActiveMissionRow';
import LockedMissionList from './questBoard/LockedMissionList';
import { SectionHead } from './questBoard/MissionParts';
import MissionRow from './questBoard/MissionRow';
import type { ActiveMission, BoardMission } from './questBoard/missionView';

/** QuestBoardPanel이 실제로 호출하는 액션만 좁힌 부분집합. */
type QuestBoardActions = Pick<GameActions,
    'acceptQuest' | 'toggleExpeditionFocusQuest' | 'completeQuest' | 'abandonQuest' | 'requestBounty'
>;

type QuestId = string | number;

interface QuestBoardPanelProps {
    player: Player;
    actions?: QuestBoardActions;
    setGameState?: (state: GameMode) => void;
    onOpenArchiveConsole?: () => void;
}

/** 추천 목록은 늘 세 줄이다 — 받을 임무가 모자라면 가장 먼저 열릴 임무를 미리 보인다. */
const FEATURED_ROWS = 3;

interface MissionListProps {
    missions: BoardMission[];
    player: Player;
    selectedQuestId: QuestId | null;
    onSelect: (questId: QuestId | null) => void;
    onAccept: (questId: QuestId) => void;
}

// 묶음 이름은 알릴 수(보상 대기)가 있을 때만 그린다 — 바로 위 '임무 선택'이 같은 말을 해서, 글꼴이 넓은 기기의 375×667에서 셋째 추천을 화면 밖으로 밀었다.
const FeaturedSection = ({ missions, player, selectedQuestId, onSelect, onAccept, claimableCount }: MissionListProps & { claimableCount: number }) => {
  const primaryIndex = missions.findIndex((mission) => !mission.isLockedPreview);
  return (
    <section data-testid="quest-featured-list" className="space-y-1.5">
      {claimableCount > 0
        ? <SectionHead title="추천 임무" aside={<Chip tone="good" className="shrink-0">{MSG.QUEST_TAB_CLAIMABLE_COUNT(claimableCount)}</Chip>} />
        : <h3 className="sr-only">추천 임무</h3>}
      {missions.map((mission, index) => (
        <MissionRow
          key={`featured_${mission.quest.id}`}
          kind="featured"
          mission={mission}
          player={player}
          primary={index === primaryIndex}
          expanded={selectedQuestId === mission.quest.id}
          onToggle={() => onSelect(selectedQuestId === mission.quest.id ? null : (mission.quest.id ?? null))}
          onAccept={() => onAccept(mission.quest.id!)}
          acceptTestId="quest-board-start-operation"
        />
      ))}
    </section>
  );
};

const BacklogSection = ({ missions, player, selectedQuestId, onSelect, onAccept }: MissionListProps) => (
  <section data-testid="quest-board-backlog" className="space-y-1.5">
    <SectionHead title="다른 임무" />
    {missions.map((mission) => (
      <MissionRow
        key={`available_${mission.quest.id}`}
        kind="available"
        mission={mission}
        player={player}
        expanded={selectedQuestId === mission.quest.id}
        onToggle={() => onSelect(selectedQuestId === mission.quest.id ? null : (mission.quest.id ?? null))}
        onAccept={() => onAccept(mission.quest.id!)}
        acceptTestId="quest-board-accept-mission"
      />
    ))}
  </section>
);

interface ActiveSectionProps {
    entries: ActiveMission[];
    player: Player;
    actions?: QuestBoardActions;
}

const ActiveSection = ({ entries, player, actions }: ActiveSectionProps) => {
  const [confirmAbandonQuestId, setConfirmAbandonQuestId] = useState<QuestId | null>(null);
  const focusedQuestIds = getPreparedExpeditionFocusQuestIds(player);
  const focusLimitReached = focusedQuestIds.length >= MAX_EXPEDITION_FOCUS_QUESTS;
  return (
    <section data-testid="quest-board-active" className="space-y-1.5">
      <SectionHead
        title={MSG.QUEST_TAB_ACTIVE_TITLE}
        aside={(
          <Chip tone={focusLimitReached ? 'ether' : 'neutral'} className="shrink-0 tabular-nums">
            {MSG.QUEST_BOARD_FOCUS_COUNT(focusedQuestIds.length, MAX_EXPEDITION_FOCUS_QUESTS)}
          </Chip>
        )}
      />
      {entries.map((entry) => (
        <ActiveMissionRow
          key={`active_${entry.id}`}
          entry={entry}
          player={player}
          focused={focusedQuestIds.some((id) => String(id) === String(entry.id))}
          focusLimitReached={focusLimitReached}
          confirmingAbandon={confirmAbandonQuestId === entry.id}
          onConfirmAbandon={setConfirmAbandonQuestId}
          actions={actions}
        />
      ))}
    </section>
  );
};

// Wave 32: 하루 1회 제한 없음 — 진행 중인 현상수배가 없으면 언제든 발급한다.
const BountySection = ({ active, onRequest }: { active: boolean; onRequest: () => void }) => (
  <section data-testid="quest-board-bounty" className="ae-town-mission flex items-center gap-2.5 p-2">
    <span aria-hidden="true" className="ae-quest-thumb is-md text-ae-gold-text"><PixelIcon name="sword" scale={2} /></span>
    <div className="min-w-0 flex-1">
      <h3 className="font-display text-[14px] font-bold text-ae-ink">현상수배</h3>
      <div className="aether-type-meta mt-0.5 font-readable text-ae-ink-2">
        {active ? '진행 중인 현상수배를 완료해야 다음 수배를 받을 수 있습니다.' : '지금 레벨에 맞는 토벌 의뢰를 바로 받습니다.'}
      </div>
    </div>
    {!active && (
      <ActionButton
        data-testid="quest-board-request-bounty"
        onClick={onRequest}
        label={MSG.QUEST_BOARD_BOUNTY_REQUEST}
        aria-label={MSG.QUEST_BOARD_BOUNTY_REQUEST_ARIA}
        className="aether-type-body min-h-11 w-12 shrink-0 px-1 font-readable font-bold"
      />
    )}
  </section>
);

/** 임무 게시판 — 추천 · 진행 중 · 현상수배 · 다른 임무 · 곧 열릴 임무(접힘). 빈 묶음은 그리지 않는다. */
const QuestBoardPanel = ({ player, actions, setGameState, onOpenArchiveConsole }: QuestBoardPanelProps) => {
  const [selectedQuestId, setSelectedQuestId] = useState<QuestId | null>(null);
  const { activeEntries, featured, backlog, locked } = getQuestBoardRecommendations(player);
  const previewCount = Math.max(0, FEATURED_ROWS - featured.length);
  const featuredMissions: BoardMission[] = [
    ...featured,
    ...locked.slice(0, previewCount).map((quest) => ({ quest, isLockedPreview: true as const })),
  ];
  const remainingLocked = locked.slice(previewCount);

  const acceptFeaturedMission = (questId: QuestId) => {
    actions?.acceptQuest(questId);
    setGameState?.('idle');
  };
  const claimableCount = activeEntries.filter((entry) => entry.isComplete).length;
  const listProps = { player, selectedQuestId, onSelect: setSelectedQuestId };

  return (
    <Motion.div
      data-testid="quest-board-panel"
      initial={false} animate={{ opacity: 1, y: 0 }}
      className="ae-town aether-focus-panel relative z-20 flex min-h-0 flex-1 flex-col overflow-hidden p-3"
    >
      <FocusPanelHeader
        eyebrow="마을 임무 게시판"
        title="임무 선택"
        titleClassName="flex items-center gap-2 text-[1.05rem] leading-tight"
        meta=""
        onBack={() => setGameState?.('idle')}
        backLabel={MSG.UI_BACK}
        backTestId="quest-board-close"
        bleedClassName="-mx-3 px-3"
        onOpenArchive={onOpenArchiveConsole}
        archiveLabel="가방"
        archiveTestId="quest-board-open-archive"
        rightSlot={<PixelIcon name="scroll" className="text-ae-gold-text" />}
      />
      <div className="flex-1 space-y-4 overflow-y-auto pr-1 custom-scrollbar">
        {featuredMissions.length > 0 && <FeaturedSection {...listProps} claimableCount={claimableCount} missions={featuredMissions} onAccept={acceptFeaturedMission} />}
        {activeEntries.length > 0 && <ActiveSection entries={activeEntries} player={player} actions={actions} />}
        <BountySection active={activeEntries.some((entry) => entry.isBounty)} onRequest={() => actions?.requestBounty()} />
        {backlog.length > 0 && <BacklogSection {...listProps} missions={backlog} onAccept={(questId) => actions?.acceptQuest(questId)} />}
        {remainingLocked.length > 0 && <LockedMissionList missions={remainingLocked} player={player} />}
      </div>
    </Motion.div>
  );
};

export default QuestBoardPanel;
