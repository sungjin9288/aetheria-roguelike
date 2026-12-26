/**
 * 임무 게시판의 화면 전용 읽기 — 추천 · 진행 중 · 다른 임무 · 곧 열릴 임무가 같은 칩과 같은 문장을 쓴다.
 * 판정은 하지 않는다(추천 · 위험 · 잠금은 utils/questOperations, 진입 레벨은 utils/questObjectiveGate 소유).
 */
import { MSG } from '../../../data/messages';
import type { Quest, QuestReward } from '../../../types/index.js';
import type { ChallengeHolder } from '../../../utils/challengeRules';
import { formatRewardParts } from '../../../utils/gameUtils';
import { getQuestObjectiveGate } from '../../../utils/questObjectiveGate';
import { getQuestBoardRecommendations, isBasicHuntQuest } from '../../../utils/questOperations.js';
import type { ChipTone } from '../../ui/Chip';

type QuestBoardRecommendations = ReturnType<typeof getQuestBoardRecommendations>;

/** 받을 수 있는 임무 1건(추천 · 다른 임무 공용). */
export type OpenMission = QuestBoardRecommendations['featured'][number] & { isLockedPreview?: false };
/** 진행 중 임무 1건. */
export type ActiveMission = QuestBoardRecommendations['activeEntries'][number];
/** 아직 받을 수 없는 임무 1건 — `Quest` + 잠금 이유. */
export type LockedMission = QuestBoardRecommendations['locked'][number];
/** 추천 목록의 빈 자리를 채우는 잠긴 임무 미리보기. 판별자는 `isLockedPreview`. */
export interface LockedPreview { quest: LockedMission; isLockedPreview: true }
export type BoardMission = OpenMission | LockedPreview;

/** 칩 한 줄이 그리는 값. 없는 값의 칩은 그리지 않는다. */
export interface MissionFacts {
    route?: string | null;
    risk?: { label: string; tone?: string } | null;
    lock?: string | null;
    reward?: string | null;
}

/** 위험 어조 → 칩 색. 위험 칩은 추천을 말하지 않는다 — 색은 무게만 알린다. */
const RISK_CHIP_TONE: Readonly<Record<string, ChipTone>> = Object.freeze({
    danger: 'threat',
    warning: 'gold',
    upgrade: 'ether',
    resonance: 'ether',
    recommended: 'ether',
});

export const getRiskChipTone = (tone: string | undefined): ChipTone => RISK_CHIP_TONE[tone ?? ''] || 'neutral';

export const getResonanceChipTone = (score: number): ChipTone => (score >= 6 ? 'ether' : 'neutral');

export const getQuestObjectiveText = (quest: Quest): string => {
    if (quest?.objective) return quest.objective;
    if (quest?.desc) return quest.desc;
    return quest?.target === 'level'
        ? MSG.QUEST_TAB_OBJECTIVE_LEVEL(quest.goal)
        : MSG.QUEST_TAB_OBJECTIVE_COUNT(quest.target, quest.goal);
};

export const getQuestProgressText = (quest: Quest, progress: number): string => (
    quest?.target === 'level'
        ? MSG.QUEST_TAB_PROGRESS_LEVEL(progress, quest.goal)
        : `${progress}/${quest.goal}`
);

export const getQuestProgressPercent = (progress: number, goal: number): number => (
    Math.min(100, (Math.max(0, progress) / Math.max(1, goal)) * 100)
);

// 2026-10 Wave 62 (원장 §61.4 C16): 골드는 받을 플레이어가 실제로 받는 금액이다('빈손의 시작'이면 절반) — 수령과 같은 규칙.
export const getRewardSummary = (reward: QuestReward | undefined, player: ChallengeHolder): string => (
    formatRewardParts(reward ?? {}, player).join(' · ')
);

/** 제목이 곧 목표인 기본 토벌은 진행도를 제목에 붙인다. */
export const getMissionTitle = (quest: Quest): string => (
    isBasicHuntQuest(quest) ? `${quest.title} (0/${quest.goal})` : String(quest.title)
);

/** 이유는 하나다 — 레벨이 모자라면 필요한 레벨, 아니면 먼저 끝낼 이야기의 이름. */
export const getLockReason = (quest: LockedMission, playerLevel: number): string => (
    playerLevel < (quest.minLv || 1) ? quest.lockLabel : quest.lockDetail
);

export const getMissionFacts = (mission: BoardMission, player: ChallengeHolder & { level?: number }): MissionFacts => {
    const reward = getRewardSummary(mission.quest.reward, player);
    if (mission.isLockedPreview) {
        return {
            route: mission.quest.location || getQuestObjectiveGate(mission.quest)?.map,
            lock: getLockReason(mission.quest, player.level ?? 1),
            reward,
        };
    }
    const { route, riskLabel, riskTone } = mission.brief;
    return { route, risk: { label: riskLabel, tone: riskTone }, reward };
};
