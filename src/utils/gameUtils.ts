import { isTrialPlayer } from './trialPlayer.js';
import type { Dispatch } from 'react';
import { ITEMS } from '../data/items.js';
import type { CodexCategory, Item, Monster, Player, Quest, QuestProgressState } from "../types/index.js";
import type { QuestReward } from '../types/quest.js';
import type { GameAction } from '../reducers/gameReducer.js';
import { DB } from '../data/db.js';
import { BALANCE } from '../data/constants.js';
import { getSignatureBaseName } from '../data/signatureItems.js';
import { BOSS_MONSTERS } from '../data/monsters.js';
import { getWeaponMagicSkills } from './equipmentUtils.js';
import { DEFAULT_EXPLORE_STATE } from './explorationPacing.js';
import { TITLES, TITLE_PASSIVES, type TitlePassive } from '../data/titles.js';
import { PREMIUM_SHOP } from '../data/premiumShop.js';
import { getRunBuildProfile, getTraitSkill } from './runProfileUtils.js';
import { calcPerformanceScore, getDifficultyMults } from '../systems/DifficultyManager.js';
import { AT } from '../reducers/actionTypes.js';
import { MSG } from '../data/messages.js';
import { getCurrentRunSnapshot, getJourneyEssenceGain } from './runProgress.js';
import { getCycleBestLevel } from './cycleBestLevel.js';
import { withCanonicalEquipmentBaseIdentity } from './equipmentBaseIdentity.js';
import { getSeasonArchive } from './seasonPassPresentation.js';
import { formatSkillText } from './skillPresentation.js';
import { countDiscoveredMaps } from './discoveredMaps.js';
import { getJourneyCounter, getJourneyMaxKillStreak } from './journeyScope.js';
import { getCodexEntryName } from './codexIdentity.js';
import { getGoldIncome, getVisibleLocationName, type ChallengeHolder } from './challengeRules.js';
import { getVisibleSky } from './visibleSky.js';
import { getEliteTitleName, getEliteTitlePassiveLabel } from './eliteTitles.js';
import { syncQuestProgress } from './questProgress.js';
import { ASCENSION_RULES } from '../data/ascensionRules.js';
import { getConqueredRuleOrdinals } from '../systems/ascensionRule.js';
import {
    countCompletedSignatureSets,
    countDiscoveredSignatures,
    isSignatureName,
} from './signatureDiscovery.js';

export { countDiscoveredSignatures } from './signatureDiscovery.js';

/** `TITLES` 배열 원소 — 칭호 정의(조건/색상)를 데이터에서 그대로 도출한 타입. */
type TitleDef = (typeof TITLES)[number];

// --- 공유 유틸리티 (Shared Utilities) ---
/**
 * 배열이 아닌 값을 빈 배열로 안전하게 변환.
 *
 * 2026-09 Wave 6 X1: `= any` 기본값 제거. 그 기본값은 `deps`가 any 타입으로 들어온
 * 값을 그대로 넘기던 훅 팩토리 호출부를 위한 하위 호환이었는데, 이제 그 경계가
 * `GameActionDeps`로 닫혔다. 타입이 없는 값(예: 아직 any인 `currentEvent.outcomes`)을
 * 넘기는 호출부는 `toArray<EventOutcome>(…)`처럼 원소 타입을 명시한다.
 */
export const toArray = <T,>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : []);

/** 플레이어의 직업 스킬 목록을 반환 (패시브 제외 — 전투용 액티브 스킬만) */
export const getJobSkills = (player: Player) => {
    const classSkills = toArray(DB.CLASSES[player?.job as string]?.skills).filter((s) => !s.passive);
    // cycle 631: equip || {} 명시 — explicit default-elimination caller-side
    //   conversion. player.equip undefined인 경우 getWeaponMagicSkills 내부
    //   default {} 의존이었으나 cycle 631에서 default 제거.
    const weaponSkills = getWeaponMagicSkills(player?.equip || {});
    // cycle 613: stats 인자 명시 추가 — explicit default-elimination cascade.
    const traitSkill = getTraitSkill(player, {});
    return [...classSkills, ...weaponSkills, ...(traitSkill ? [traitSkill] : [])];
};

/**
 * 현재 직업의 패시브 스킬 보너스 계산
 * @param {object} player
 * @returns {{ hp: number, mp: number, atk: number, def: number }}
 */
export const getPassiveSkillBonuses = (player: Player) => {
    const cls = DB.CLASSES[player?.job as string];
    const bonus = { hp: 0, mp: 0, atk: 0, def: 0, crit: 0, goldMult: 0, expMult: 0, lowHpAtkMult: 1 };
    if (!cls) return bonus;
    toArray(cls.skills).filter((s) => s.passive).forEach((s) => {
        if (s.effect === 'hp_up')   bonus.hp   += (s.val || 0);
        if (s.effect === 'mp_up')   bonus.mp   += (s.val || 0);
        if (s.effect === 'atk_up')  bonus.atk  += (s.val || 0);
        if (s.effect === 'def_up')  bonus.def  += (s.val || 0);
        // crit_up: 크리티컬 확률 보너스 (도적/암살자/마법사 계열)
        if (s.effect === 'crit_up') bonus.crit += (s.val || 0);
        // gold_up: 골드 획득량 배율 보너스 (레인저/사냥꾼 계열)
        if (s.effect === 'gold_up') bonus.goldMult += (s.val || 0);
        // exp_up: 경험치 획득량 배율 보너스 (성직자/팔라딘 계열)
        if (s.effect === 'exp_up')  bonus.expMult  += (s.val || 0);
        // low_hp_atk: HP 30% 이하 시 ATK 배율 (무당 죽음의 직관)
        //   2026-10 Wave 58: "이하"는 경계를 포함한다(30%에서도 발동). `<`이던 동안 정확히 30%에서는 꺼져 있었다.
        if (s.effect === 'low_hp_atk' && s.val) {
            const hpRatio = (player.hp || 0) / Math.max(1, player.maxHp || 150);
            if (hpRatio <= BALANCE.LOW_HP_PASSIVE_THRESHOLD) bonus.lowHpAtkMult = Math.max(bonus.lowHpAtkMult, s.val);
        }
    });
    return bonus;
};

/** 티어 → 등급 자동 매핑 */
const TIER_TO_RARITY: Record<number, string> = { 1: 'common', 2: 'uncommon', 3: 'rare', 4: 'epic', 5: 'legendary', 6: 'legendary' };

/** 아이템 등급 반환 (명시적 rarity 우선, 없으면 tier 기반 자동 매핑) */
export const getItemRarity = (item: Item | null | undefined) => item?.rarity || TIER_TO_RARITY[item?.tier ?? 0] || 'common';

/** 아이템 인스턴스 생성 (고유 ID 부여) */
export const makeItem = (
    template: Item | null | undefined,
    rng: () => number = Math.random,
    now: () => number = Date.now,
): Item => withCanonicalEquipmentBaseIdentity({
    ...template,
    id: `${now()}_${rng().toString(16).slice(2, 8)}`,
});

/** 전체 DB 아이템 목록을 하나의 배열로 반환 */
// cycle 293: export 제거 — findItemByName 내부 1회만 사용, 외부 consumer 0건.
const getAllItems = () => [
    ...toArray(DB.ITEMS?.consumables),
    ...toArray(DB.ITEMS?.weapons),
    ...toArray(DB.ITEMS?.armors),
    ...toArray(DB.ITEMS?.materials)
];

/** 이름으로 아이템을 찾아 반환 */
export const findItemByName = (name: string | undefined) => getAllItems().find((i: Item) => i.name === name);

/** 일반 보상 텍스트 배열 포맷
 *
 *  cycle 407: essence / relicShard 분기 제거 — 호출 사이트
 *  (AchievementPanel / QuestTab / QuestBoardPanel)는 quest/achievement
 *  reward만 전달. quests.ts/achievements에 essence/relicShard 0건이라 unreachable.
 */
// cycle 556: reward default {} 제거 — 3 callers (QuestBoardPanel/QuestTab/
//   AchievementPanel) 모두 reward 명시 전달이라 default 도달 불가.
// 2026-10 Wave 62 (원장 §61.4 C16): 골드는 받을 플레이어(`holder`)가 실제로 받는 금액이다('빈손의 시작'이면 절반, `getGoldIncome`) —
//   수령(`CLAIM_QUEST_REWARD` · `CLAIM_ACHIEVEMENT_REWARD`)이 `grantGold`로 같은 규칙을 건다.
export const formatRewardParts = (reward: QuestReward, holder?: ChallengeHolder) => {
    const parts = [];
    if (reward.exp) parts.push(`경험 ${reward.exp}`);
    if (reward.gold) parts.push(`골드 ${getGoldIncome(holder, reward.gold)}`);
    if (reward.item) parts.push(reward.item);
    // 2026-10: 칭호 보상(임무 152·153·154·201·202)은 수령 때 지급되는데(rewardHandlers) 보상 줄에서 빠져 있었다.
    if (reward.title) parts.push(MSG.QUEST_REWARD_TITLE(getTitleLabel(reward.title)));
    if (reward.premiumCurrency) parts.push(`에테르 크리스탈 ${reward.premiumCurrency}`);
    return parts;
};

/** 칭호 토큰 — 소비처(SystemTab/RunSummaryCard/statsCalculator 등)가 넘기는 `player.activeTitle`/`player.titles[i]` 형태. */
type TitleToken = string | null | undefined;

/** 칭호 메타데이터 조회 */
export const getTitleDefinition = (token: TitleToken): TitleDef | null => TITLES.find((title) => title.id === token) || null;

/** 칭호 표시 이름 반환 (ID 또는 문자열 모두 지원) */
export const getTitleLabel = (token: TitleToken) => {
    if (!token) return '';
    // 2026-10 Wave 72: 정예 목격 칭호(`elite:<지역>`)는 표에 없는 생성 칭호다 — 이름은 지역에서 만든다.
    return getTitleDefinition(token)?.name || getEliteTitleName(token) || String(token);
};

const ELITE_TITLE_COLOR = 'text-amber-300';
/** 표에 색이 없는 칭호의 기본 색 — 희귀 등급 보라(2026-10 에테르 유리, 사이버 보라 대체). */
export const DEFAULT_TITLE_COLOR = 'text-ae-rarity-rare';
/** 칭호 색상 반환 */
export const getTitleColor = (token: TitleToken) => (
    getTitleDefinition(token)?.color || (getEliteTitleName(token) ? ELITE_TITLE_COLOR : DEFAULT_TITLE_COLOR)
);

/** 칭호 패시브 메타 조회 */
export const getTitlePassive = (token: TitleToken): TitlePassive | null => {
    if (!token) return null;
    return TITLE_PASSIVES[token] || null;
};

/** 칭호 패시브 표시 문구 */
export const getTitlePassiveLabel = (token: TitleToken) => {
    // 정예 목격 칭호는 장착 패시브가 없다 — 효과는 모은 만큼 합산되므로(`sumEliteTitleBonus`) 그 칭호 하나의 몫을 보인다.
    const eliteLabel = getEliteTitlePassiveLabel(token);
    if (eliteLabel) return eliteLabel;
    const passive = getTitlePassive(token);
    return passive?.label ? formatSkillText(passive.label) : '패시브 없음';
};

/**
 * 아이템/몬스터를 도감에 등록 (immutable — 새 player 반환)
 * 2026-09 B3: category를 CodexCategory로 좁힘 — JSDoc에만 있던 계약을 타입으로 옮겼다.
 */
export const registerCodex = (player: Player, category: CodexCategory, name: string | undefined) => {
    if (!name || !category) return player;
    const codex = player.stats?.codex || {};
    const cat = codex[category] || {};
    if (cat[name]) return player; // 이미 등록됨
    return {
        ...player,
        stats: {
            ...player.stats,
            codex: {
                ...codex,
                // cycle 438: timestamp 출력 dead 제거 — production read 0건.
                //   codex consumer는 `codex[cat][name]` truthy check 또는 Object.keys
                //   count만 사용. discovered 필드만 의미 있음.
                [category]: { ...cat, [name]: { discovered: true } },
            },
        },
    };
};

/**
 * cycle 193: 신규 codex 등록 수 카운트 — SEASON_XP.codexDiscover dispatch 신호용.
 *   registerCodex/registerLootToCodex 호출 전후 codex 카테고리 사이즈 비교로 카운트.
 */
const countCodexEntries = (player: Player): number => {
    const codex = player.stats?.codex || {};
    let total = 0;
    for (const cat of Object.values(codex)) {
        if (cat && typeof cat === 'object') total += Object.keys(cat).length;
    }
    return total;
};

/**
 * loot 아이템 배열을 codex에 일괄 등록
 * @returns updated player (caller가 prev player와 countCodexEntries 비교로 신규 수 판정).
 */
export const registerLootToCodex = (player: Player, lootItems: Item[]): Player => {
    let p = player;
    for (const item of lootItems) {
        const cat: CodexCategory | null = item.type === 'weapon' ? 'weapons'
            : item.type === 'armor' ? 'armors'
            : item.type === 'shield' ? 'shields'
            : item.type === 'mat' ? 'materials' : null;
        // 2026-10 Wave 61: 장비는 바탕 이름으로 등록한다(접두어 사본은 같은 도감 항목이다 — `utils/codexIdentity.ts`).
        if (cat) p = registerCodex(p, cat, getCodexEntryName(cat, item));
        // 2026-10 Wave 58: 접두어가 붙은 전설 각인을 얻으면 그 전설 각인 자체도 발견한 것이다(전설 도감 · 수집 업적).
        const signatureBase = cat ? getSignatureBaseName(item) : null;
        if (cat && signatureBase && signatureBase !== item.name) p = registerCodex(p, cat, signatureBase);
    }
    return p;
};

/**
 * cycle 193: 신규 codex 등록 수 헬퍼 — 호출 전후 비교용.
 *   SEASON_XP.codexDiscover 적용 시 caller 패턴: const before = countNewCodexEntries(player);
 *   ... registerLootToCodex 등 호출 후 ... const newCount = countNewCodexEntries(updated) - before;
 *   if (newCount > 0) dispatch ADD_SEASON_XP * newCount.
 */
export const countNewCodexEntries = (player: Player) => countCodexEntries(player);

/**
 * 골드 획득을 누적 통계와 함께 반영
 *
 * cycle 505: amount default 0 제거 — 9+ callsite 모두 amount 명시 전달이라
 *   default 도달 불가. body의 `if (!amount) return player` defensive guard는
 *   caller가 0을 넘기는 케이스에서 활성이라 보존.
 */
export const grantGold = (player: Player, amount: number) => {
    if (!amount) return player;
    // 2026-10 Wave 62 (원장 §61.4 C16): 도전 규칙 '빈손의 시작'의 "얻는 골드도 절반"은 모든 골드 수입에 걸린다 — 전투 승리 골드만
    //   절반이던 동안 임무 · 업적 · 시즌 · 도감 · 주간 · 첫 방문 · 이벤트 · 판매 골드는 그대로였다. 비용(음수)은 그대로다.
    const income = getGoldIncome(player, amount);
    if (!income) return player;
    const stats = player.stats || {};
    const next: Player = {
        ...player,
        gold: (player.gold || 0) + income,
        stats: {
            ...stats,
            total_gold: (stats.total_gold || 0) + Math.max(0, income),
        }
    };
    // 2026-10 Wave 64 (원장 §65): 누적 골드 임무(64 '황금 수집가')는 번 그 자리에서 진행된다 — 판매 · 임무 보상처럼 마을에서
    //   번 골드로 목표를 넘겨도 다음 탐험 · 전투까지 수령 버튼이 없었을 것이다(Wave 61 제작 임무와 같은 결함 종류).
    return next.quests?.length ? { ...next, quests: syncQuestProgress(next, '', DB.QUESTS).updatedQuests } : next;
};

/** `getActiveQuestEntries()`가 만드는 진행 중 퀘스트 1건 — `quest`는 현상수배(`isBounty`)면 `QuestProgressState` 자체, 그 외엔 `DB.QUESTS` 카탈로그 원본. */
interface ActiveQuestEntry {
    id: QuestProgressState['id'];
    quest: Quest;
    progress: number;
    isBounty: boolean;
    isComplete: boolean;
}

/** 플레이어의 활성 퀘스트를 화면 렌더링용으로 정규화 */
export const getActiveQuestEntries = (player: Player): ActiveQuestEntry[] => (
    toArray(player?.quests)
        .map((questState: QuestProgressState): ActiveQuestEntry | null => {
            const quest: Quest | undefined = questState?.isBounty
                ? questState
                : DB.QUESTS.find((entry) => entry.id === questState?.id);
            if (!quest) return null;

            const progress = questState?.progress || 0;
            return {
                id: questState.id,
                quest,
                progress,
                isBounty: Boolean(questState?.isBounty),
                isComplete: progress >= (quest.goal || 0),
            };
        })
        .filter((entry): entry is ActiveQuestEntry => entry !== null)
);

// 2026-10 Wave 58: 업적 진행값 · 달성 판정은 utils/achievementProgress.ts가 소유한다(계승 · 사망 경로의 달성 기록이 함께 읽는다).
export { getAchievementCurrentValue, isAchievementUnlocked } from './achievementProgress.js';

// Milestone Utility
export const checkMilestones = (killRegistry: Record<string, number>, lastKillName: string) => {
    const rewards = [];
    const count = killRegistry[lastKillName] || 0;

    // 1. Monster Count Milestones
    if (count === 10) rewards.push({ type: 'gold', val: 100, msg: `🥉 [${lastKillName}] 사냥꾼 (10마리 처치)` });
    if (count === 50) rewards.push({ type: 'item', val: '하급 체력 물약', msg: `🥈 [${lastKillName}] 학살자 (50마리 처치)` });
    if (count === 100) rewards.push({ type: 'item', val: '강철 롱소드', msg: `🥇 [${lastKillName}] 지배자 (100마리 처치)` });

    // 2. Boss Milestones
    // Simple check: if name is in a boss list (manual for now, or based on stats)
    // Let's assume high EXP (>200) monsters are bosses for simplicity in this MVP logic or use manual list
    const bosses = BOSS_MONSTERS;
    if (bosses.includes(lastKillName)) {
        if (count === 1) rewards.push({ type: 'title', val: `[${lastKillName}] 처치자`, msg: `👑 [${lastKillName}] 최초 처치!` });
        if (count === 5) rewards.push({ type: 'gold', val: 5000, msg: `👑 [${lastKillName}] 숙련자 (5회 처치)` });
    }

    return rewards;
};

// Data Migration Utility
export { migrateData } from './dataMigration.js';

/**
 * 달성 칭호 체크 — 현재 player 상태를 기반으로 새로 획득한 칭호 ID 배열 반환
 * @param {object} player
 * @returns {string[]} 새로 해금된 칭호 ID 목록
 */
export const checkTitles = (player: Player): string[] => {
    // 오늘의 시련은 칭호를 남기지 않는다.
    if (isTrialPlayer(player)) return [];
    const existing = new Set(player.titles || []);
    return TITLES.filter((t) => {
        if (existing.has(t.id)) return false;
        const { type, val } = t.cond;
        // 2026-10 Wave 108: 여정 범위 칭호는 이번 여정의 값이다(사망 · 계승이 새로 센다 — `utils/journeyScope.ts`).
        if (type === 'kills')          return getJourneyCounter(player.stats, 'kills') >= val;
        if (type === 'bossKills')      return getJourneyCounter(player.stats, 'bossKills') >= val;
        if (type === 'level')          return (player.level ?? 0) >= val;
        if (type === 'deaths')         return (player.stats?.deaths        || 0) >= val;
        if (type === 'total_gold')     return getJourneyCounter(player.stats, 'total_gold') >= val;
        if (type === 'rests')          return getJourneyCounter(player.stats, 'rests') >= val;
        if (type === 'relicCount')     return getJourneyCounter(player.stats, 'relicCount') >= val;
        if (type === 'prestige')       return (player.meta?.prestigeRank   || 0) >= val;
        // cycle 199: 'prestigeRank' cond.type — cycle 197에서 PRESTIGE_TITLES 10종을 정식 등록할
        //   때 도입. ASCEND가 직접 newTitle을 grant하지만 checkTitles에도 fallback handler를 추가해
        //   복구 케이스(저장 손실 / 마이그레이션 등) 보호.
        if (type === 'prestigeRank')   return (player.meta?.prestigeRank   || 0) >= val;
        // cycle 201: 'seasonTier' cond.type — cycle 175에서 시즌 패스 보상 칭호 3종(시즌
        //   선구자 / 정복자 / 마스터)을 정식 등록할 때 도입. CLAIM_SEASON_REWARD가 직접 grant하지만
        //   checkTitles에도 fallback handler를 추가해 복구 케이스(저장 손실 / migration 등) 보호.
        //   cycle 199 'prestigeRank' 회귀와 동일 패턴.
        // 2026-09 Wave 13 E3: live seasonPass.tier 단독 폴백은 Wave 12 D2의 완주 회전이
        //   tier를 0으로 되돌린 뒤에는 이 칭호 3종을 영구 복구 불가로 만든다 — 회전은
        //   "리셋 직전 addNewTitles 1회"로 grant 경로는 지켰지만, titles가 그 뒤에 다시
        //   비워지는 복구 시나리오(이 함수가 존재하는 이유 그 자체)는 못 지킨다. 그래서
        //   **lifetime max** — live tier와 archive[].tier 중 큰 값 — 로 읽는다. archive만
        //   보면 회전 전(아카이브 0건인 시즌 1) 플레이어의 현재 시즌 칭호가 사라지므로
        //   max이지 archive-only가 아니다.
        if (type === 'seasonTier') {
            const liveTier = player.seasonPass?.tier || 0;
            const archivedMaxTier = getSeasonArchive(player.seasonPass).reduce(
                (max, entry) => Math.max(max, Number(entry?.tier) || 0),
                0,
            );
            return Math.max(liveTier, archivedMaxTier) >= val;
        }
        // cycle 260: 'questReward' cond.type — cycle 209 quest reward title grant 후 잔존
        //   누락. claimQuestReward가 직접 grant하지만 checkTitles에 fallback 없어 저장 손실 시
        //   영구 복구 불가하던 회귀. stats.claimedQuestIds 영구 ledger와 매칭. cycle 199 / 201
        //   동일 lens. val = quest id (152/153/154/201/202).
        if (type === 'questReward') {
            const claimedIds = player.stats?.claimedQuestIds;
            return Array.isArray(claimedIds) && claimedIds.includes(val);
        }
        // cycle 262: 'cosmetic' cond.type — cycle 185 cosmetic 4종 ('별을 보는 자' 등) 정식
        //   등록 후 잔존 누락. purchaseCosmeticTitle이 직접 grant하지만 checkTitles에 fallback
        //   없어 player.titles 손실 시 premium 구매 자산 silent loss. cycle 199/201/260 동일 lens.
        //   매핑: PREMIUM_SHOP.cosmeticTitles[i].name === title.id (Korean) ↔ i.id (영문) ↔ stats.cosmeticTitles 영문 ID.
        if (type === 'cosmetic') {
            const ownedEnglishIds = Array.isArray(player.stats?.cosmeticTitles)
                ? player.stats.cosmeticTitles
                : [];
            if (ownedEnglishIds.length === 0) return false;
            const cosmeticDef = PREMIUM_SHOP.cosmeticTitles.find(
                (c) => c?.name === t.id
            );
            return Boolean(cosmeticDef && ownedEnglishIds.includes(cosmeticDef.id));
        }
        if (type === 'abyssFloor')     return (player.stats?.abyssFloor    || 0) >= val;
        if (type === 'abyssRecord')    return (player.stats?.abyssRecord   || 0) >= val;
        if (type === 'bountyDone')     return getJourneyCounter(player.stats, 'bountiesCompleted') >= val;
        if (type === 'crafts')         return getJourneyCounter(player.stats, 'crafts') >= val;
        // cycle 85: 합성(synthesis) 카운터 — alchemist 칭호용. cycle 82에서 INITIAL_STATE에
        // syntheses:0 declarative하게 추가했고, achievement target='synths'와 동일한 필드를 읽음.
        if (type === 'synths')         return getJourneyCounter(player.stats, 'syntheses') >= val;
        // cycle 95: 최대 연속 처치 — berserker 칭호용. combatVictory에서 max-ever를 누적.
        if (type === 'maxKillStreak') return getJourneyMaxKillStreak(player.stats) >= val;
        // cycle 103: 발견 체인 — chain_master 칭호용. exploreFlow.checkDiscoveryChains에서
        // stats.discoveryChains 배열에 완료 ID push. cycle 102 achievement target과 동일 source.
        if (type === 'discoveryChains') {
            const chains = player.stats?.discoveryChains;
            return Array.isArray(chains) && chains.length >= val;
        }
        if (type === 'demonKingSlain') return (player.stats?.demonKingSlain || 0) >= val;
        if (type === 'noDeathWin')     return (player.stats?.demonKingSlain || 0) >= val && (player.stats?.deaths || 0) === 0;
        if (type === 'explores')       return getJourneyCounter(player.stats, 'explores') >= val;
        // cycle 83: 'discoveries' 시맨틱 통일 — visitedMaps.length(맵 발견 수)로 교체.
        // cartographer("지도 제작자") 칭호가 stats.discoveries(이벤트 카운터)만으로 풀리던
        // 회귀 수정. achievement(target='discoveries') 정합성 기준선과 일치시킴.
        if (type === 'discoveries')    return countDiscoveredMaps(player.stats) >= val;
        // cycle 77: 도주 카운터 기반 칭호 (cautious_explorer / survivor_instinct).
        if (type === 'escapes')        return getJourneyCounter(player.stats, 'escapes') >= val;
        // 2026-10 Wave 89: 회차 규칙 정복(정복 기록 `stats.ruleConquestRanks`) — val은 규칙 번호(1 ~ 규칙 수), 0은 모든 규칙.
        if (type === 'ruleConquest') {
            const conquered = getConqueredRuleOrdinals(player.stats);
            // 2026-10 Wave 105: 0('모든 규칙의 정복자')은 기본 여섯 규칙이다 — 겹친 규칙 정복으로 채우지 않는다.
            return val === 0 ? ASCENSION_RULES.every((_, index) => conquered.has(index + 1)) : conquered.has(val);
        }
        if (type === 'signatureSetsCompleted') return countCompletedSignatureSets(player) >= val;
        if (type === 'signaturesDiscovered') {
            // cycle 75: codex 합집합 크기 근사 → SIGNATURE_REGISTRY 교집합 정확 카운트로 교체.
            // 기존 근사는 일반 weapon/armor/shield까지 포함되어 칭호가 의도보다 일찍 풀렸음.
            return countDiscoveredSignatures(player) >= val;
        }
        return false;
    }).map((t) => t.id);
};

/**
 * 타이틀 획득 로그를 처리하는 함수를 생성합니다.
 * useCombatActions, useGameActions, useInventoryActions에서 동일하게 쓰이는 패턴을 통합합니다.
 * @param {Function} dispatch - Redux dispatch
 * @param {Function} addLog - 로그 출력 함수
 * @returns {Function} (updatedPlayer: Player) => void
 */
export const makeEmitTitles = (dispatch: Dispatch<GameAction>, addLog: (type: string, text: string) => void) => (updatedPlayer: Player) => {
    const newTitles = checkTitles(updatedPlayer);
    if (newTitles.length > 0) {
        dispatch({ type: AT.UNLOCK_TITLES, payload: newTitles });
        newTitles.forEach((id) => addLog('system', MSG.TITLE_UNLOCKED(getTitleLabel(id))));
    }
};

/** 사망 화면의 "쓰러뜨린 적" — 그 순간 싸우던 적의 표시 이름과 남은 생명 비율(살아 있으면 1% 이상). */
export interface RunSummaryKiller {
    name: string;
    hpPercent: number | null;
    /** 종 — 사망 화면 무대의 초상을 찾는다(표시 이름 "…의 망령"으로 찾으면 묘비 주인 이름의 그림이 나온다). 2026-12 V6. */
    baseName?: string;
    /** 보스에게 쓰러졌을 때만 있다 — 사망 화면의 돌아보기 문장이 "보스 앞에서 멈춤"을 말해도 되는지의 근거. */
    isBoss?: true;
}

const getRunSummaryKiller = (enemy: Monster | null | undefined): RunSummaryKiller | null => {
    const name = typeof enemy?.name === 'string' ? enemy.name : '';
    if (!enemy || !name) return null;
    const species = {
        ...(typeof enemy.baseName === 'string' && enemy.baseName ? { baseName: enemy.baseName } : {}),
        ...(enemy.isBoss ? { isBoss: true as const } : {}),
    };
    const maxHp = Number(enemy.maxHp);
    const hp = Math.max(0, Number(enemy.hp) || 0);
    if (!Number.isFinite(maxHp) || maxHp <= 0) return { name, hpPercent: null, ...species };
    const percent = Math.min(100, Math.ceil((hp / maxHp) * 100));
    return { name, hpPercent: hp > 0 ? Math.max(1, percent) : 0, ...species };
};

/**
 * 런 종료 요약(RunSummary) 데이터를 생성 (#1 — 중복 코드 제거)
 * useCombatActions의 전투 패배 / 도주 실패 사망 두 경로에서 공통으로 사용.
 * @param {object} player - 최종 플레이어 상태
 * @param {string} loc - 사망 위치 (player.loc).
 * @param context.enemy - 쓰러뜨린 적(그 순간의 상태). 전투가 아닌 종료면 없다.
 */
export const buildRunSummary = (player: Player, loc: string | undefined, context: { enemy?: Monster | null } = {}) => {
    const buildProfile = getRunBuildProfile(player, { maxHp: player.maxHp });
    const recentBattles = (player.stats?.recentBattles || []).slice(-20);
    const currentRun = getCurrentRunSnapshot(player.stats || {});

    // 이 런에서 획득한 signature — inventory + equip 합산, 중복 제거
    const signatureSet = new Set<string>();
    const collectSignature = (item: Item | null | undefined) => {
        const name = item?.name;
        if (isSignatureName(name)) signatureSet.add(name);
    };
    (player?.inv || []).forEach(collectSignature);
    collectSignature(player?.equip?.weapon);
    collectSignature(player?.equip?.armor);
    collectSignature(player?.equip?.offhand);
    const signatureNames = [...signatureSet];

    return {
        level:        player.level,
        job:          player.job || '모험가',
        kills:        currentRun.kills,
        bossKills:    currentRun.bossKills,
        relicsFound:  player.relics?.length || 0,
        activeTitle:  player.activeTitle || null,
        // Wave 62 A10: 길 잃은 여행이면 사망 화면도 위치를 숨긴다(`getVisibleLocationName`).
        loc:          getVisibleLocationName(player, loc || player.loc) || '???',
        prestigeRank: player.meta?.prestigeRank || 0,
        totalGold:    currentRun.totalGold,
        primaryBuild: buildProfile.primary.name,
        // cycle 344: buildTags 필드 제거 — RunSummaryCard / runShareText / outcomeAnalysis
        //   어디에서도 summary.buildTags read 0건이던 dead output.
        difficultyLabel: getDifficultyMults(calcPerformanceScore(player)).label,
        recentWinRate: recentBattles.length > 0
            ? Math.round((recentBattles.filter((battle) => battle.result === 'win').length / recentBattles.length) * 100)
            : null,
        signaturesAcquired: signatureNames.length,
        signatureNames,
        // cycle 78: 도주 누적 카운트 — RunSummary가 cycle 74의 stats.escapes를
        // reflection 단계에서 노출. RunShareText는 cycle 65 phase 4의
        // primaryBuild/difficulty 라인 다음에 자연스럽게 한 라인 추가 가능.
        escapes: currentRun.escapes,
        // cycle 84: 맵 발견 수 — cycle 83에서 'discoveries' 시맨틱을 visitedMaps.length로
        // 통일한 후속 작업. reflection/share 단계에 탐험 폭 자랑 라인을 silence-over-noise
        // 패턴으로 노출.
        discoveries: currentRun.discoveries,
        // cycle 96: 최대 연속 처치 — cycle 95에서 누적된 stats.maxKillStreak를 reflection
        // 으로 노출. berserker 칭호와 같은 데이터 소스.
        maxKillStreak: currentRun.maxKillStreak,
        runTrackingComplete: currentRun.complete,
        // 사망 화면: 무엇에 쓰러졌는지 · 그 적이 얼마나 남았는지 · 이번 여정에 모은 계승 정수 · 이번 회차의 이전 최고 레벨.
        //   기준점이 없는 값(이전 세이브)은 null — 화면이 그 줄을 그리지 않는다.
        killer: getRunSummaryKiller(context.enemy),
        // 쓰러진 자리의 날씨 — 사망 화면의 그림이 방금 싸우던 하늘을 이어 그린다(표시만).
        weather: getVisibleSky(player).weather,
        essenceGained: getJourneyEssenceGain(player),
        previousBestLevel: getCycleBestLevel(player.meta),
    };
};
