// 자연 플레이 드라이버 — 실제 액션 팩토리 · 리듀서로 게임을 처음부터 여러 회차 끝까지 돈다(화면 없음).
//
// 2026-10 Wave 117(소유자 결정 "저장소 안에 다시 만듦"): 밸런스 결정을 잰 드라이버가 저장소 밖에 있다가 컨테이너 재시작으로
//   지워졌다(원장 §123). 이 파일은 그 역할을 저장소 안에서 다시 맡는다. 게임 판정을 다시 쓰지 않는다 — 플레이어가 누르는
//   액션(`createGameActions` · `createCombatActions` · `createInventoryActions`)을 화면 대신 정책이 누른다.
//
// 결정론: 같은 (seed, 옵션)이면 같은 결과다. 전역 `Math.random`은 시드 난수로, `Date`는 행동마다 `stepSeconds`씩 가는 가짜
//   시계로 바꾼다(전투 · 계승 · 제작 액션이 `Math.random`을 직접 쓴다). 기록 id는 카운터라 기록 한 줄이 난수열을 밀지 않는다
//   (원장 §119.1 — 기록 id가 난수를 쓰던 예전 드라이버는 표시만 바꾼 변경도 짝 비교를 깼다).
//
// 정책은 일부러 단순하다. 바꾸면 기준선이 바뀌므로 정책 변경은 옵션으로 켜고 짝 비교로 잰다.

import { DB } from '../../src/data/db.ts';
import { getMonsterFamily } from '../../src/data/monsters.ts';
import { QUESTS } from '../../src/data/quests.ts';
import { EVENT_CHAINS } from '../../src/data/eventChains.ts';
import { isMainStoryQuest } from '../../src/data/storyChapters.ts';
import { AT } from '../../src/reducers/actionTypes.ts';
import { INITIAL_STATE, gameReducer } from '../../src/reducers/gameReducer.ts';
import { GS } from '../../src/reducers/gameStates.ts';
import { createGameActions } from '../../src/hooks/useGameActions.ts';
import { createCombatActions } from '../../src/hooks/useCombatActions.ts';
import { createInventoryActions } from '../../src/hooks/useInventoryActions.ts';
import { calculateFullStats } from '../../src/utils/statsCalculator.ts';
import { createSeededRandom, deriveSeed } from '../../src/utils/seededRandom.ts';
import { getJobSkills } from '../../src/utils/gameUtils.ts';
import { getClaimableQuestEntries } from '../../src/utils/questProgress.ts';
import { getQuestBoardRecommendations } from '../../src/utils/questOperations.ts';
import { getEquipmentDecision, pickBestEquippable } from '../../src/utils/equipmentUtils.ts';
import { getEnhanceMaterialCount, getEnhancePreview } from '../../src/utils/enhancementUtils.ts';
import { getEnhanceBranchKind, getEnhanceBranchOptions, getItemEnhanceBranches, getOwedEnhanceBranchLevels } from '../../src/utils/enhanceBranch.ts';
import { ENHANCE_MATERIAL_SHOP_SOURCE, getEnhanceMaterialOffer } from '../../src/utils/enhanceMaterialShop.ts';
import { BALANCE, CONSTANTS } from '../../src/data/constants.ts';
import { getInventoryCapacity } from '../../src/utils/inventoryCapacity.ts';
import { getShopBuyPrice, getShopCatalog } from '../../src/utils/shopRotation.ts';
import { mapRouteGateLevels, MAP_ROUTE_START_LOCATION } from '../../src/utils/mapRouteGate.ts';
import { getRelicChoiceDecisionStrip } from '../../src/utils/relicChoiceDecision.ts';
import { getRelicSynergyScore } from '../../src/utils/relicSynergyHint.ts';
import { CHAPTER_PICK_SKIP_ID, getChapterPickOffer, getNextChapterPick } from '../../src/utils/chapterPick.ts';
import { getRunBuildProfile } from '../../src/utils/runProfile.ts';
import { getPrestigeUnlocks } from '../../src/systems/prestigeUnlocks.ts';
import { getActiveRelicSynergies, isRelicReplacementUpgrade } from '../../src/data/relics.ts';
import { MIRROR_ENDLESS_NODES, MIRROR_NODES } from '../../src/data/mirror.ts';
import { getMirrorNodeCost, isMirrorTreeComplete } from '../../src/systems/mirrorUpgrades.ts';
import { getRestCost } from '../../src/utils/expeditionReturnFlow.ts';
import { countDiscoveredSignatures, getDiscoveredSignatureNames } from '../../src/utils/signatureDiscovery.ts';
import { getAscensionRule, getAscensionRuleOffer, isActiveAscensionRuleOptional } from '../../src/systems/ascensionRule.ts';
import { HIDDEN_BOSS_UNLOCKS } from '../../src/utils/bossPresence.ts';
import { hasChallengeModifier } from '../../src/utils/challengeRules.ts';
import { getChargeBreakDamage, getChargeDamageTaken, isChargeBrokenByDamage } from '../../src/systems/bossMechanics.ts';
import { estimateEnemyNextHit } from '../../src/utils/enemyThreat.ts';
import { getRuleSkillMpCost, isRuleItemSealed } from '../../src/systems/chapterBossRule.ts';
import { getBehaviorCombo, getChargeBreakMult, getCrossRhythmStrike, getFinisherStrike, getThirdBeat, isPotionSkillReady, isPursuitCrit } from '../../src/systems/relicBehaviorCombos.ts';
import { getAutoExploreStep } from '../../src/utils/autoExplore.ts';
import { areAllFieldChestsOpened, getFieldMapLayout, getFieldNeighbor, isFieldMapRegion, planFieldAutoStep } from '../../src/systems/fieldMapWalk.ts';
import { getFieldChestReward } from '../../src/systems/fieldChest.ts';
import { getFieldAutoRunsUsed, isFieldAutoResumable, isFieldAutoWalkUnlocked, planPlayerFieldAutoWalk } from '../../src/utils/fieldAuto.ts';
import { getFieldDoor, isFieldDoorOpen } from '../../src/systems/fieldDoor.ts';
import { FIELD_OTHER_TRAITS, getFieldTraitOffer, isFieldTraitChoiceOpen } from '../../src/systems/fieldTrait.ts';
import { getFieldNodeLayout, isAtFieldNodeSummit, isFieldNodeAutoResumable, isFieldNodeState, planFieldNodeAutoRunStep, setFieldMapShapeOverride } from '../../src/systems/fieldNodeState.ts';
import { planNodeAutoClimb, planNodeChestRoute } from '../../src/systems/fieldNodeWalk.ts';
import { getMapAccess } from '../../src/utils/mapAccess.ts';

// v2 (Wave 119): 퇴마 · 회복 기술을 쓴다 — v1은 위력(`mult`) 있는 기술만 써서 성직자가 회복도 퇴마도 하지 않았다(원장 §126).
// v3 (Wave 128): 받은 이야기 임무 — 본편 장과 곁가지 이야기를 여는 임무 — 를 받은 순서대로 하러 간다. v2는 본편 장의 목표 지역만
//   찾아가 Wave 128(모든 이야기의 0단계를 임무가 연다) 뒤 곁가지 이야기를 여는 임무를 거의 끝내지 않았다(원장 §137). 곁가지 이야기를
//   여는 임무가 없는 게임(Wave 127까지)에서는 v2와 같은 결과다. 회차마다 이야기별로 닿은 단계(`chainSteps`)도 남긴다(상태만 읽는다).
// v4 (2026-11 오버월드 3단계): 지도 지역에서는 탐험이 구역 보스 카드를 띄우지 않고 지도의 보스 문이 같은 카드를 연다. 손으로 걷는
//   정책은 상자 → (열린) 보스 문 → 출구 순서이고, 문이 목표가 아닐 때는 밟지 않는다. 걷지 않는 정책(`field: 'off'`)은 문이 열려 있으면
//   탐험 대신 문을 연다(걸어서 문까지 간 사람 — `fieldOpenDoor`). 둘 다 정책이 바뀐 것이라 v3 결과와 짝 비교하지 말 것.
// v5 (2026-12 노드 지도 측정): `--map-shape node`가 새 지도를 노드 지도로 만들고(`setFieldMapShapeOverride`) 노드를 고른다 —
//   손 정책 `--node-path chest|fight|random`(상자 최대 · 조우 최대 · 무작위 경로), 꼭대기 마당에서 열린 문 → (`--reclimb on`이고 이 지역이
//   목표면) 다시 오르기 → 들어갈 수 있는 첫 출구. 기본 `grid`는 v4와 결과가 바이트 동일하다(`driverVersion` 제외 — 계약이 잡는다).
//   게임 기본 모양이 노드로 바뀐 뒤(2026-12 전환)에도 드라이버 기본은 `grid`다 — 모양을 늘 명시로 고정하므로 v5 결과와 그대로 짝 비교한다.
export const DRIVER_VERSION = 5;

/**
 * 이벤트 화면의 틀과 정체(H7, 2026-11) — 회차 기록 `events`의 입력이다(관찰 전용, 상태만 읽는다).
 *   틀: 이야기 단계 · 한정 조우 · 모닥불 · 정찰 · 구역 보스 카드 · 다른 차원의 묘비 · 행상인 · 폴백(AI 끔).
 *   정체: id가 있으면 id, 없으면 제목 + 문장 + 선택지(숫자는 지운다 — 같은 글의 레벨 비례 수치를 다른 글로 세지 않는다).
 *   "처음 보는 선택" = 그 회차에서 처음 나온 정체의 수(재미 분석 §2.1).
 */
export const classifyEventFrame = (event) => {
    if (!event) return null;
    const text = () => [event.title || '', event.desc || '', ...(Array.isArray(event.choices) ? event.choices : [])]
        .join('|').replace(/\d+/g, '#');
    if (event._chainId) return { kind: 'chain', key: `chain:${event._chainId}:${event._chainStep ?? ''}` };
    if (event.isBoundedEncounter) return { kind: 'bounded', key: `bounded:${event.boundedEncounterId ?? text()}` };
    if (event.isCampfire) return { kind: 'campfire', key: `campfire:${text()}` };
    if (event.isScout) return { kind: 'scout', key: `scout:${text()}` };
    if (event.isBossGaugeChallenge) return { kind: 'gauge', key: `gauge:${text()}` };
    if (event.isDimensionGrave) return { kind: 'grave', key: 'grave' };
    if (event.isWanderingMerchant) return { kind: 'merchant', key: 'merchant' };
    return { kind: event.source ? 'fallback' : 'other', key: `${event.source ? 'fallback' : 'other'}:${text()}` };
};

/** 직업 경로 기본값 — 경로 이름 → [1차, 2차, 3차]. */
export const JOB_PATHS = {
    knight: ['전사', '나이트', '드래곤 나이트'],
    berserker: ['전사', '버서커', '드래곤 나이트'],
    archmage: ['마법사', '아크메이지', '대마법사'],
    warlock: ['마법사', '흑마법사', '대마법사'],
    cleric: ['마법사', '성직자', '팔라딘'],
    shaman: ['마법사', '무당', '시간술사'],
    assassin: ['도적', '어쌔신', '그림자 주군'],
    ranger: ['도적', '레인저', '사냥의 군주'],
};

const FINAL_STORY_QUEST_ID = 87;
// `data/relics.ts`의 등급 순서(내보내지 않는다)와 같다 — 나아지는 교체에서 내려놓을 유물을 고를 때만 쓴다.
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const START_EPOCH_MS = 1_790_000_000_000;
// 첫 여정의 시작 시각(`currentRun.startedAt`)은 `INITIAL_STATE`를 만든 실제 시각이다 — 장의 선물 패의 씨앗이라(2026-11 H3)
// 그대로 두면 측정이 비결정적이고, 고정 시각 하나로 두면 모든 시드가 같은 패를 받는다. 시드마다 다른 과거 시각(하루 안)을 쓴다.
const DAY_MS = 86_400_000;
const firstRunStartedAt = (seed) => START_EPOCH_MS - 1 - (deriveSeed(seed, 'first-run-started-at') % DAY_MS);
const ROUTE_GATES = mapRouteGateLevels(MAP_ROUTE_START_LOCATION, DB.MAPS);
const STORY_QUEST_IDS = QUESTS.filter((quest) => isMainStoryQuest(quest)).map((quest) => quest.id);
/** 이야기를 여는 임무 → 그 이야기와 시작 지역(0단계 `loc`) — 데이터에서 도출한다(임무로 여는 단계가 없는 게임이면 비어 있다). */
const STORY_OPENINGS = new Map(EVENT_CHAINS.flatMap((chain) => {
    const questStart = chain.steps[0]?.questStart;
    return questStart ? [[questStart.questId, { chainId: chain.id, loc: chain.steps[0].loc }]] : [];
}));
const HIDDEN_BOSS_NAMES = new Set(HIDDEN_BOSS_UNLOCKS.map((entry) => entry.boss));
const GEAR_TYPES = ['weapon', 'armor', 'shield'];
const ENHANCE_SLOTS = ['weapon', 'armor', 'offhand'];
/** 경제 정책(`economy: 'basic'`)이 남겨 두는 골드 — 휴식 몇 번 값. 강화 · 장비 구매가 쉴 돈까지 쓰지 않게 한다. */
const ECONOMY_RESERVE_RESTS = 3;
/** 경제 정책이 안전지대에서 비워 두는 가방 칸. */
const ECONOMY_FREE_BAG_SLOTS = 4;
/** 가방 정리(`bagRoom: 'tidy'`)가 남기는 소모품 — 종류마다 이만큼(효과가 큰 것부터), 나머지는 판다. */
const TIDY_KEEP_CONSUMABLES = { hp: 3, mp: 3, cure: 1, buff: 1 };
const HP_POTIONS = DB.ITEMS.consumables.filter((item) => item.type === 'hp').sort((a, b) => (b.val || 0) - (a.val || 0));
const MP_POTIONS = DB.ITEMS.consumables.filter((item) => item.type === 'mp').sort((a, b) => (b.val || 0) - (a.val || 0));

const isHuntMap = (name) => {
    const map = DB.MAPS[name];
    return Boolean(map) && map.type !== 'safe' && Array.isArray(map.monsters) && map.monsters.length > 0 && ROUTE_GATES.has(name);
};
const mapLevel = (name) => (Number.isFinite(Number(DB.MAPS[name]?.level)) ? Number(DB.MAPS[name].level) : 0);

/** 가짜 시계 — `new Date()` · `Date.now()`가 드라이버 시각을 읽는다(인자가 있는 생성은 그대로). */
const installClock = (clock) => {
    const RealDate = globalThis.Date;
    class DriverDate extends RealDate {
        constructor(...args) {
            if (args.length === 0) super(clock.now);
            else super(...args);
        }
        static now() { return clock.now; }
    }
    globalThis.Date = DriverDate;
    return () => { globalThis.Date = RealDate; };
};

/**
 * 한 시드를 돈다. 반환값은 JSON으로 그대로 쓸 수 있는 결과다.
 * @param {object} options
 * @param {number} options.seed
 * @param {string[]} [options.jobPath]       1 · 2 · 3차 직업
 * @param {number} [options.runs]            이만큼 계승하면 멈춘다(회차 수)
 * @param {number} [options.maxSteps]        안전 상한(행동 수)
 * @param {number} [options.stepSeconds]     행동 하나가 가짜 시계에서 걸리는 시간
 * @param {'none'|'all'|'stacked'|`rank:${number}`} [options.ruleDecline] 거절할 수 있는 회차 규칙 카드를 거절하는 범위
 * @param {'default'|'fixed'|'random'} [options.rulePick] 회차 규칙 카드 — 화면이 처음 골라 두는 카드(기본), 고정 순서 규칙이 패에 있으면 그 카드, 또는 패에서 무작위
 *   (`fixed` — 첫 순환 미리보기 값을 잰 단계(`measuredRank`)에 놓는다, 원장 §121.7 · §128). 고르는 방식만 다르고 난수 소비는 같다.
 * @param {'none'|'basic'|'materials'} [options.economy] 골드를 쓰는 정책(E9, 2026-11) — `none`(기본, v3 그대로)은 휴식 · 물약에만 쓴다.
 *   `basic`은 장착한 장비를 강화하고(어디서나), 안전지대에서 쓰지 않을 장비 · 잡동사니 재료를 팔고 상점 장비가 나으면 산다.
 *   가방이 거의 차면 강화 재료가 아닌 재료를 싼 것부터 판다(원장 §164 — 후반 가방이 31/20이라 아무것도 살 수 없었다).
 *   `materials`는 `basic`에 더해 상점의 강화 재료(원장 §164)를 사서 가장 낮게 강화된 장비부터 강화한다 — `basic`과의 짝 비교가
 *   그 기능의 효과다. 휴식 몇 번 값(`ECONOMY_RESERVE_RESTS`)은 남긴다. 회차 기록 `economy`에 무엇이 강화를 막았는지(골드 · 재료 · 남길 돈)를 센다.
 * @param {'none'|'skip'|'relic'|'prefix'|'enhance'|'random'} [options.chapterPick] 장의 선물(H3, 2026-11) — `none`(기본, v3 그대로)은
 *   화면을 보지 않는다(선물이 없던 게임과 같다). `skip`은 넘기고, `relic` · `prefix` · `enhance`는 그 카드를(패에 없으면 유물 카드),
 *   `random`은 패에서 고르게 하나를 받는다(별도 시드 스트림 — 게임 난수를 쓰지 않는다). 칸이 찬 유물 카드는 유물 선택 정책이 교체 · 거절을 정한다.
 *   회차 기록 `chapterPicks`에 [회차 시작부터 시간, 장, 카드 종류, 레벨, 카드 내용]을 남긴다.
 * @param {'first'|'alt'|'random'} [options.enhanceBranch] 강화 갈래(H6, 2026-11) — 갈래 단계로 가는 강화에서 표의 첫 갈래 · 둘째 갈래 ·
 *   고르게 하나(별도 시드 스트림 — 게임 난수를 쓰지 않는다). 강화하는 경제 정책(`basic` · `materials`)에서만 쓰인다. 회차 기록
 *   `economy.branchAttempts`(갈래를 고른 강화 시도 수 = 강화 카드의 갈래 결정 수) · `economy.branches`(붙은 갈래 id별 수).
 * @param {'none'|'basic'|'full'} [options.bossResponse] 보스 충전 강타(H5, 2026-11)에 반응하는 정책 — `none`(기본)은 예고를 보지 않는다.
 *   `basic`은 보스가 강타를 모은 동안(끊기지 않았으면) 기절 기술 → 끊기까지 남은 피해에 닿는다고 어림한 가장 센 기술 → 생명이
 *   예상 피해 이하이면 물약 순서로 대응한다(도주는 하지 않는다). 어림은 공격력 × 위력 × 0.9 − 적 방어력이다(정책이라 엔진 식을 따르지 않는다).
 *   `full`은 `basic`에 빙결 · 은신 · 방어 강화 기술(예상 피해 ≥ 생명 60%일 때)을 더하고, 물약은 마시면 견딜 때만 마신다.
 *   옵션이라 `DRIVER_VERSION`은 그대로다. 회차 기록 `bossCharge`(충전 · 끊김 · 맞음)는 정책과 무관하게 상태 차이로 센다.
 * @param {'recommend'|'first'} [options.relicPick] 유물 선택(H4, 2026-11) — `recommend`(기본, v3 그대로)는 화면 추천 카드, `first`는 첫 카드다.
 *   칸이 찼으면 어느 쪽이든 나아지는 교체만 한다. 두 결과의 짝 비교가 유물 선택의 무게다(재미 분석 §2.5).
 * @param {'none'|'observe'|'aware'} [options.relicPlay] 행동 조합(H4, 2026-11)에 반응하는 정책 — `none`(기본)은 조합을 보지 않는다.
 *   `observe`는 `none`과 같은 행동에 회차 기록 `behavior`(일반 공격 · 기술 · 소모품 수, 조합별 켜진 차례 · 걸린 차례 · 터진 차례)만 더한다.
 *   `aware`는 걸린 조건을 쓴다 — 마무리 문턱의 적에 일반 공격(보스는 ×3이 가장 센 기술 이상일 때), 물약술이면 기력이 모자랄 때 물약,
 *   추격이면 보스 · 정예에 기절 기술 먼저, 교차 리듬이면 기술 뒤 일반 공격(보스 · 정예, 또는 ×1.8이 가장 센 기술 이상일 때).
 *   셋째 박자 · 끊는 일격은 기본 정책(가장 센 기술)이 이미 맞춘다. 옵션이라 `DRIVER_VERSION`은 그대로다.
 * @param {'off'|'on'} [options.autoExplore] 연속 탐험(H1, 2026-11) — `off`(기본, v3 그대로)는 토글을 쓰지 않는다. `on`은 토글을 켤 수
 *   있을 때마다 켜 둔 사람이다: 게임과 같은 판정(`getAutoExploreStep`)이 `attack` · `skill`을 내는 전투는 그 행동(일반 공격 · 지금 고른
 *   기술 — Q1 (c), 원장 §172)을 쓰고,
 *   판정이 멈춤을 내거나 드라이버가 탐험이 아닌 일(이동 · 휴식 · 물약 · 전직)을 하면 연쇄가 끊긴다. 끊긴 뒤 다음 탐험은 토글을 다시
 *   켜는 입력(수동 1번)이다. 회차 기록 `autoExplore`가 탐험 · 전투 입력을 연속 탐험 / 수동으로 나눠(Lv21 이후 따로) 세고, 멈춤 이유 ·
 *   연쇄 길이 · 연쇄 중 사망을 남긴다. 결과 카드를 닫는 것은 어느 쪽이든 입력으로 세지 않는다('계속 탐험'이 다음 탐험을 겸한다).
 *   옵션이라 `DRIVER_VERSION`은 그대로다.
 * @param {'off'|'on'} [options.bagRoom] 가방 여유(H1, 2026-11) — `off`(기본, v3 그대로)는 가방이 차도 계속 다닌다. `on`은 사냥 지역에서
 *   가방이 가득 차면 가장 가까운 안전지대로 가서 판다(쓰지 않을 장비 · 잡동사니 재료, 강화 재료가 아닌 재료는 싼 것부터 빈칸
 *   `ECONOMY_FREE_BAG_SLOTS`까지). 다녀와도 칸이 나지 않으면 `BAG_ROOM_RETRY_STEPS` 행동 동안 다시 가지 않는다. 가방이 찬 채로는
 *   결과 카드가 접히지 않아(D1) 연속 탐험이 걸음마다 멈추므로, 연속 탐험의 짝 측정은 두 짝 모두 이 정책을 켠다.
 *   `tidy`는 `on`에 더해 상점에서 소모품도 판다 — 종류마다 `TIDY_KEEP_CONSUMABLES`만 남기고, 나중에 낄 장비는 같은 이름을 한 벌만
 *   남긴다(`on`은 소모품을 팔지 않아 Lv21 이후
 *   가방이 물약 · 해독제로 차 한 행동 승리의 92%가 가방 가득으로 접히지 않았다, 원장 §172.7).
 * @param {'off'|'forest'|'all'} [options.field] 지역 지도 걷기(오버월드 2단계 측정, 2026-11) — `off`(기본, v3 그대로)는 지도 지역에서도
 *   `explore()`를 바로 부른다(터미널 입력 표면 — 조우 n번 = 탐험 n번이라 결과열이 같다). `forest`는 지도 지역(`BALANCE.FIELD_MAP_REGIONS`,
 *   지금은 고요한 숲)에서 실제 걷기 전이(`AT.FIELD_STEP`)로 걷는다: 열지 않은 상자를 가까운 순서로 돌고, 다 열면 들어갈 수 있는 가장
 *   가까운 출구로 나가 다음 행동에 되돌아온다(방문마다 새 지도 — 상자 수입의 상한 쪽 정책, 설계 §9). 미믹은 기존 전투 정책으로 싸운다.
 *   `all`은 3단계 전망이다 — 측정하는 동안 지도 지역 목록을 모든 사냥 지역으로 바꾸고 끝나면 되돌린다. 걸음은 행동이 아니다(가짜 시계 ·
 *   행동 수 그대로 — 걸음 수만 회차 기록 `field`에 남기고 걷는 시간은 요약기가 환산한다). 출구로 나간 뒤 되돌아오는 이동은 행동이다.
 *   옵션이라 `DRIVER_VERSION`은 그대로다.
 * @param {'off'|'on'|'unlimited'} [options.fieldAuto] 지도 자동 탐험(설계 §7) — `on`은 클리어한 지역의 새 지도에서 하루 횟수가 남아 있으면 켜 둔
 *   사람이다: 자동 경로(`planFieldAutoStep`)로 걷고, 조우는 연속 탐험과 같은 판정(`getAutoExploreStep`)이 일반 공격 · 고른 기술을 내면
 *   그것을 쓴다. 멈추면 손으로 처리하고, 판정이 다시 탐험이면 같은 지도에서 이어 간다(횟수를 쓰지 않는다). `field`가 `off`면 쓸 수 없다.
 *   가짜 시계로 1회차가 하루 남짓이라 `on`은 회차당 몇 번뿐이다. `unlimited`는 측정 전용으로 하루 횟수를 지운다(횟수 결정 — 설계 §11-1).
 * @param {string|null} [options.trialDay] 오늘의 시련(H8, 2026-11) — 날짜 키('YYYY-MM-DD')를 주면 본편 대신 그날의 시련 한 판을 걷는다:
 *   첫 전직을 마친 새 플레이어가 안전지대에서 시작 전이(`AT.BEGIN_DAILY_TRIAL`)를 부르고, 결과 화면에 닿으면 끝난다. 싸우고 걷는 정책은 위와
 *   같고(`field`는 `all`이어야 한다) 마을 일(임무 · 전직 · 거울 · 상점 · 이동)이 없다. 걷는 동안 생명이 절반 아래(마지막 지도는 80% 아래)면 생명
 *   물약, 기력이 25% 아래면 기력 물약을 쓴다. 결과의 `trial`에 판의 기록이 남는다. 옵션이라 `DRIVER_VERSION`은 그대로다.
 * @param {(prev: object, action: object, next: object) => void} [options.onDispatch] 리듀서 전이마다 부르는 관찰 함수(Wave 130 —
 *   기록 · 이벤트 문장 감사). 상태를 바꾸지 않고 난수도 쓰지 않아 결과는 그대로다(정책이 아니므로 `DRIVER_VERSION` 그대로).
 */
const TRACE = Boolean(process.env.NATURAL_PLAY_TRACE);

/**
 * 계승 화면에서 고르는 회차 규칙 카드. `default`는 아무것도 고르지 않는다(리듀서가 패에서 가장 가벼운 카드 — 화면이 처음 골라 두는 카드).
 * `fixed`는 고정 순서 규칙(`getAscensionRule`)이 패에 있으면 그 카드, 없으면 기본 카드다.
 * `random`은 패에서 고르게 하나다(Wave 122 — 기본 카드 무게표를 잴 때 무게로 고른 카드만 담기는 선택 편향을 없앤다). 굴림은 시드 ·
 * 단계의 별도 스트림이라 게임 난수(`Math.random`)를 쓰지 않는다.
 */
export const pickAscensionRuleId = (player, nextRank, rulePick, pickSeed = 0) => {
    if (rulePick === 'random') {
        const offer = getAscensionRuleOffer(player, nextRank);
        if (offer.length === 0) return undefined;
        return offer[Math.floor(createSeededRandom(deriveSeed(pickSeed, 'natural-play-rule-pick', nextRank))() * offer.length)].id;
    }
    if (rulePick !== 'fixed') return undefined;
    const fixedRule = getAscensionRule(nextRank);
    return fixedRule && getAscensionRuleOffer(player, nextRank).some((rule) => rule.id === fixedRule.id) ? fixedRule.id : undefined;
};

export const CHAPTER_PICK_POLICIES = Object.freeze(['none', 'skip', 'relic', 'prefix', 'enhance', 'random']);
/** 보스 충전 강타에 반응하는 정책(H5, 2026-11) — `none`(기본, v3 그대로)은 예고를 보지 않는다. */
export const BOSS_RESPONSE_POLICIES = Object.freeze(['none', 'basic', 'full']);

/**
 * 장의 선물 패에서 정책이 받을 카드 id. 카드 종류 정책은 그 종류가 패에 없으면(장비가 설 수 없어 대체 유물) 첫 유물 카드다.
 * `random`은 시드 · 회차 · 사망 수 · 장의 별도 스트림이라 게임 난수(`Math.random`)를 쓰지 않는다.
 */
export const pickChapterPickCardId = (offer, chapterPick, pickSeed = 0) => {
    if (chapterPick === 'skip' || offer.cards.length === 0) return CHAPTER_PICK_SKIP_ID;
    if (chapterPick === 'random') return offer.cards[Math.floor(createSeededRandom(pickSeed)() * offer.cards.length)].id;
    return (offer.cards.find((card) => card.kind === chapterPick) ?? offer.cards.find((card) => card.kind === 'relic') ?? offer.cards[0]).id;
};

export const ENHANCE_BRANCH_POLICIES = Object.freeze(['first', 'alt', 'random']);
/** 유물 선택 · 행동 조합 정책(H4, 2026-11) — 기본 `recommend` · `none`은 v3 그대로다. */
export const RELIC_PICK_POLICIES = Object.freeze(['recommend', 'first']);
export const RELIC_PLAY_POLICIES = Object.freeze(['none', 'observe', 'aware']);
/** 연속 탐험 정책(H1, 2026-11) — 기본 `off`는 v3 그대로다. */
export const AUTO_EXPLORE_POLICIES = Object.freeze(['off', 'on']);
/** 지역 지도 걷기 · 자동 탐험 정책(오버월드 2단계 측정) — 기본 `off`는 v3 그대로다. */
export const FIELD_POLICIES = Object.freeze(['off', 'forest', 'all']);
export const FIELD_AUTO_POLICIES = Object.freeze(['off', 'on', 'unlimited']);
/** 자동 걷기 정책(오버월드 3단계) — `on`은 첫 전직 뒤 지도 지역에서 자동 걷기를 켜 둔 사람이다(기본 `off`). */
export const FIELD_WALK_AUTO_POLICIES = Object.freeze(['off', 'on']);
/** 지도 갈래 정책(2026-11) — 클리어한 지역의 새 지도에서 고르는 성격. `plain`(기본)은 고르지 않고 걷는 사람이다(v4 그대로). */
export const MAP_TRAIT_POLICIES = Object.freeze(['plain', 'random', ...FIELD_OTHER_TRAITS]);
/** 첫 여정의 첫 상자 유물(2026-11) — `off`는 이미 받은 계정으로 시작한다(그 기능의 영향만 재는 짝). */
export const FIRST_CHEST_POLICIES = Object.freeze(['on', 'off']);
/** 지도 모양(v5, 2026-12) — `grid`(기본)는 게임 그대로, `node`는 측정하는 동안만 새 지도를 노드 지도로 만든다. */
export const MAP_SHAPE_POLICIES = Object.freeze(['grid', 'node']);
/** 노드 지도의 손 경로 — 상자 최대(하루 자동 탐험과 같은 경로) · 조우 최대 · 무작위(별도 시드 스트림). */
export const NODE_PATH_POLICIES = Object.freeze(['chest', 'fight', 'random']);
/** 꼭대기 마당의 다시 오르기 — `on`은 이 지역이 목표인 동안 출구 대신 같은 지역의 새 지도를 오른다. */
export const RECLIMB_POLICIES = Object.freeze(['off', 'on']);

/**
 * 조우가 가장 많은 길의 다음 노드 — from 다음 노드부터 꼭대기까지, 같으면 상자가 많은 길, 같으면 왼쪽(`planNodeChestRoute`의 거울).
 * 오늘의 시련(`pathIsEncounter`)은 오솔길도 조우로 센다.
 */
export const planNodeFightStep = (layout, from, pathIsEncounter = false) => {
    const best = new Map();
    for (let index = layout.nodes.length - 1; index >= 0; index -= 1) {
        const node = layout.nodes[index];
        const fights = node.kind === 'encounter' || (pathIsEncounter && node.kind === 'path') ? 1 : 0;
        const chests = node.kind === 'chest' ? 1 : 0;
        const choice = node.next
            .map((id) => ({ id, score: best.get(id), col: layout.nodes[id].col }))
            .sort((a, b) => b.score.fights - a.score.fights || b.score.chests - a.score.chests || a.col - b.col)[0];
        best.set(node.id, {
            fights: fights + (choice?.score.fights ?? 0),
            chests: chests + (choice?.score.chests ?? 0),
            next: choice?.id ?? null,
        });
    }
    return best.get(from)?.next ?? null;
};

/** 정책이 이 지도의 패에서 고르는 성격 — 패에 없으면 `plain`. `random`은 별도 시드 스트림이라 게임 난수를 쓰지 않는다. */
export const pickMapTrait = (offer, mapTrait, pickSeed = 0) => {
    if (mapTrait === 'random') return offer[Math.floor(createSeededRandom(pickSeed)() * offer.length)] ?? 'plain';
    return offer.includes(mapTrait) ? mapTrait : 'plain';
};
/** `field: 'forest'` — 2단계 모양(지도는 고요한 숲 하나, 나머지 사냥 지역은 탐험 단추)을 재는 목록. */
const FOREST_ONLY_FIELD_REGIONS = Object.freeze(['고요한 숲']);
/** 3단계 전망(`field: 'all'`)이 지도 지역으로 켜는 곳 — 사냥 지역 전부(안전지대 · 층이 있는 혼돈의 심연은 판정이 다시 거른다). */
const ALL_FIELD_HUNT_REGIONS = Object.keys(DB.MAPS).filter((name) => {
    const map = DB.MAPS[name];
    return map.type !== 'safe' && map.level !== 'infinite' && Array.isArray(map.monsters) && map.monsters.length > 0;
});
/** 한 행동 안에서 걷는 걸음 상한 — 처리할 일이 생기지 않으면(막힌 지도) 탐험으로 넘어간다. */
const FIELD_WALK_GUARD = 4000;
const FIELD_DIRECTIONS = ['up', 'right', 'down', 'left'];
/** 연속 탐험 입력을 따로 세는 레벨(재미 분석 §2.2 — 전직 뒤 1행동 전투가 대부분인 구간). */
const AUTO_EXPLORE_LATE_LEVEL = 21;
/** 가방 여유 정책 — 다녀와도 칸이 나지 않았으면 이만큼의 행동 동안 다시 팔러 가지 않는다. */
const BAG_ROOM_RETRY_STEPS = 300;
/** 회차 기록 `behavior`가 세는 행동 조합 효과(`relicBehaviorCombos.ts`의 6개). */
const BEHAVIOR_EFFECTS = Object.freeze(['cross_rhythm', 'break_strike', 'void_pursuit', 'battle_alchemy', 'third_beat', 'finisher']);

/** 강화 갈래 정책이 이번 강화에서 고르는 갈래(골라야 할 단계마다 하나). `random`은 시드 · 시도 번호의 별도 스트림이다. */
export const pickEnhanceBranches = (item, enhanceBranch, pickSeed = 0) => {
    const owed = getOwedEnhanceBranchLevels(item, (item?.enhance || 0) + 1);
    const kind = getEnhanceBranchKind(item);
    return owed.map((level, index) => {
        const options = getEnhanceBranchOptions(kind, level);
        if (enhanceBranch === 'alt') return options[1] ?? options[0];
        if (enhanceBranch === 'random') {
            return options[Math.floor(createSeededRandom(deriveSeed(pickSeed, 'natural-play-enhance-branch', index))() * options.length)];
        }
        return options[0];
    });
};

export const runNaturalPlay = async (options) => {
    const {
        seed,
        jobPath = JOB_PATHS.knight,
        runs: targetRuns = 1,
        maxSteps = 400_000,
        stepSeconds = 15,
        ruleDecline = 'none',
        rulePick = 'default',
        economy = 'none',
        chapterPick = 'none',
        enhanceBranch = 'first',
        bossResponse = 'none',
        relicPick = 'recommend',
        relicPlay = 'none',
        autoExplore = 'off',
        bagRoom = 'off',
        field = 'off',
        fieldAuto = 'off',
        fieldWalkAuto = 'off',
        mapTrait = 'plain',
        firstChest = 'on',
        mapShape = 'grid',
        nodePath = 'chest',
        reclimb = 'off',
        trialDay = null,
        onDispatch,
    } = options;
    if (!MAP_TRAIT_POLICIES.includes(mapTrait)) throw new Error(`unknown mapTrait ${mapTrait}`);
    if (mapTrait !== 'plain' && field === 'off') throw new Error(`mapTrait ${mapTrait} needs field forest|all`);
    if (!FIRST_CHEST_POLICIES.includes(firstChest)) throw new Error(`unknown firstChest ${firstChest}`);
    if (!MAP_SHAPE_POLICIES.includes(mapShape)) throw new Error(`unknown mapShape ${mapShape}`);
    if (!NODE_PATH_POLICIES.includes(nodePath)) throw new Error(`unknown nodePath ${nodePath}`);
    if (!RECLIMB_POLICIES.includes(reclimb)) throw new Error(`unknown reclimb ${reclimb}`);
    const useNodeMap = mapShape === 'node';
    if (useNodeMap && field === 'off') throw new Error('mapShape node needs field forest|all');
    if (!useNodeMap && (nodePath !== 'chest' || reclimb !== 'off')) throw new Error('nodePath · reclimb need mapShape node');
    const choosesTrait = mapTrait !== 'plain';
    if (trialDay !== null && field !== 'all') throw new Error("trialDay needs field 'all'");
    if (!FIELD_POLICIES.includes(field)) throw new Error(`unknown field ${field}`);
    if (!FIELD_AUTO_POLICIES.includes(fieldAuto)) throw new Error(`unknown fieldAuto ${fieldAuto}`);
    if (fieldAuto !== 'off' && field === 'off') throw new Error(`fieldAuto ${fieldAuto} needs field forest|all`);
    if (!FIELD_WALK_AUTO_POLICIES.includes(fieldWalkAuto)) throw new Error(`unknown fieldWalkAuto ${fieldWalkAuto}`);
    if (fieldWalkAuto !== 'off' && field === 'off') throw new Error(`fieldWalkAuto ${fieldWalkAuto} needs field forest|all`);
    const useField = field !== 'off';
    const useFieldAuto = fieldAuto !== 'off';
    const useWalkAuto = fieldWalkAuto === 'on';
    const countsFieldInputs = useFieldAuto || useWalkAuto;
    if (!['off', 'on', 'tidy'].includes(bagRoom)) throw new Error(`unknown bagRoom ${bagRoom}`);
    const keepBagRoom = bagRoom !== 'off';
    const tidyBag = bagRoom === 'tidy';
    if (!AUTO_EXPLORE_POLICIES.includes(autoExplore)) throw new Error(`unknown autoExplore ${autoExplore}`);
    const useAutoExplore = autoExplore === 'on';
    if (!RELIC_PICK_POLICIES.includes(relicPick)) throw new Error(`unknown relicPick ${relicPick}`);
    if (!RELIC_PLAY_POLICIES.includes(relicPlay)) throw new Error(`unknown relicPlay ${relicPlay}`);
    const trackBehavior = relicPick !== 'recommend' || relicPlay !== 'none';
    if (!BOSS_RESPONSE_POLICIES.includes(bossResponse)) throw new Error(`unknown bossResponse ${bossResponse}`);
    if (!ENHANCE_BRANCH_POLICIES.includes(enhanceBranch)) throw new Error(`unknown enhanceBranch ${enhanceBranch}`);
    if (!['none', 'basic', 'materials'].includes(economy)) throw new Error(`unknown economy ${economy}`);
    if (!CHAPTER_PICK_POLICIES.includes(chapterPick)) throw new Error(`unknown chapterPick ${chapterPick}`);
    if (!Number.isInteger(seed)) throw new Error('seed must be an integer');

    const clock = { now: START_EPOCH_MS };
    const restoreDate = installClock(clock);
    const realRandom = Math.random;
    Math.random = createSeededRandom(deriveSeed(seed, 'natural-play'));
    // 지도 지역 목록(`isFieldMapRegion`이 부를 때마다 읽는다) — 3단계부터 게임은 사냥 지역 전부다. `forest`는 측정하는 동안만 2단계
    //   모양(고요한 숲 하나)으로 바꾸고 끝나면 되돌린다. `all` · `off`는 게임 그대로다.
    const fieldRegionsBackup = [...BALANCE.FIELD_MAP_REGIONS];
    if (field === 'all') BALANCE.FIELD_MAP_REGIONS.splice(0, BALANCE.FIELD_MAP_REGIONS.length, ...ALL_FIELD_HUNT_REGIONS);
    if (field === 'forest') BALANCE.FIELD_MAP_REGIONS.splice(0, BALANCE.FIELD_MAP_REGIONS.length, ...FOREST_ONLY_FIELD_REGIONS);
    // 지도 모양(v5) — 측정하는 동안 새 지도의 모양을 정책 값으로 고정한다(시련의 첫 지도도 이 뒤에 만들어진다). 끝나면 되돌린다.
    //   게임 기본값(`BALANCE.FIELD_MAP_SHAPE`)이 2026-12 전환으로 노드가 되었으므로 `grid`도 명시해야 격자 짝이 격자로 돈다.
    setFieldMapShapeOverride(mapShape);

    const initial = structuredClone(INITIAL_STATE);
    initial.player.stats.currentRun.startedAt = firstRunStartedAt(seed);
    if (firstChest === 'off') initial.player.stats.firstChestRelic = true;
    let state = { ...initial, bootStage: 'ready', logs: [] };
    if (trialDay !== null) {
        const [year, month, day] = trialDay.split('-').map(Number);
        clock.now = new Date(year, month - 1, day, 12, 0, 0).getTime();
        state = { ...state, player: { ...state.player, name: '용사', gender: 'male', job: jobPath[0], level: 10, loc: CONSTANTS.START_LOCATION } };
        state = gameReducer(state, { type: AT.BEGIN_DAILY_TRIAL, payload: { now: clock.now } });
        if (!state.dailyTrial) throw new Error(`trial did not start for ${trialDay}`);
    }
    const trialStartLevel = trialDay !== null ? Number(state.player.level) || 0 : 0;
    let logCounter = 0;
    const dispatch = (action) => {
        const prev = state;
        state = gameReducer(state, action);
        observeEventFrame(prev);
        observeBossCharge(prev);
        onDispatch?.(prev, action, state);
    };
    const addLog = (type, text) => dispatch({ type: AT.ADD_LOG, payload: { id: `np-${logCounter++}`, type, text } });
    const getFullStats = (player) => calculateFullStats(player ?? state.player);

    const buildActions = () => {
        const deps = {
            player: state.player,
            gameState: state.gameState,
            uid: 'natural-play',
            grave: state.grave,
            currentEvent: state.currentEvent,
            isAiThinking: state.isAiThinking,
            enemy: state.enemy,
            liveConfig: state.liveConfig ?? null,
            dispatch,
            addLog,
            addStoryLog: () => {},
            getFullStats,
        };
        const combatDeps = {
            ...deps,
            clearPendingCombat: () => {},
            schedulePendingCombat: () => {},
            claimCombatItem: () => true,
            claimCombatAction: () => true,
            combatTurn: state.combatTurn,
        };
        return { ...createGameActions(deps), ...createCombatActions(combatDeps), ...createInventoryActions(deps) };
    };

    const result = {
        driverVersion: DRIVER_VERSION,
        seed,
        jobPath,
        ruleDecline,
        rulePick,
        ...(economy === 'none' ? {} : { economy }),
        ...(chapterPick === 'none' ? {} : { chapterPick }),
        ...(enhanceBranch === 'first' ? {} : { enhanceBranch }),
        ...(bossResponse === 'none' ? {} : { bossResponse }),
        ...(relicPick === 'recommend' ? {} : { relicPick }),
        ...(relicPlay === 'none' ? {} : { relicPlay }),
        ...(useAutoExplore ? { autoExplore } : {}),
        ...(keepBagRoom ? { bagRoom } : {}),
        ...(useField ? { field } : {}),
        ...(useFieldAuto ? { fieldAuto } : {}),
        ...(useWalkAuto ? { fieldWalkAuto } : {}),
        ...(choosesTrait ? { mapTrait } : {}),
        ...(firstChest === 'off' ? { firstChest } : {}),
        ...(useNodeMap ? { mapShape, nodePath, reclimb } : {}),
        stepSeconds,
        runs: [],
        deaths: [],
        steps: 0,
        stalled: null,
    };

    let step = 0;
    let run = null;
    const rank = () => Number(state.player?.meta?.prestigeRank) || 0;
    const claimed = () => new Set((state.player?.stats?.claimedQuestIds || []).map(String));
    const hours = () => (clock.now - START_EPOCH_MS) / 3_600_000;
    const openRun = () => {
        const meta = state.player?.meta || {};
        run = {
            run: result.runs.length + 1,
            rank: rank(),
            ruleId: meta.ascensionRule?.rank === rank() ? meta.ascensionRule?.ruleId ?? null : null,
            secondModifier: meta.ascensionRule?.rank === rank() ? meta.ascensionRule?.secondModifier ?? null : null,
            // 거절할 수 있는 카드였는가(선택형 규칙, 또는 무거운 두 번째 비틀기가 붙은 겹친 카드) — 미리보기 값은 이 회차만 잰다.
            ruleOptional: meta.ascensionRule?.rank === rank() ? isActiveAscensionRuleOptional(meta) : false,
            ruleDeclined: Boolean(state.player?.ascensionRuleDeclined),
            challengeModifiers: [...(state.player?.challengeModifiers || [])],
            startStep: step,
            startHours: hours(),
            deaths: 0,
            levelAt: {},
            // 레벨이 바뀐 시각 [회차 시작부터 시간, 레벨] — 사망하면 1로 내려간다. 다시 오르기(원장 §139)와 구간 비중을 잰다(관찰 전용, H2).
            climbs: [],
            combats: 0,
            eliteCombats: 0,
            bossCombats: 0,
            // 보스 · 정예 종별 교전 수(지역 · 종) — 사망 수와 나눠 교전당 사망률을 본다.
            fightsBy: {},
            // 큰 순간(원장 §80 정의 + 토벌 의뢰) — [회차 시작부터 시간, 종류]. 상태 차이만 읽는다(정책 · 난수 불변).
            moments: [],
            // 이벤트 화면(H7) — 틀별 수 · 처음 보는 정체의 틀별 수 · 처음 보는 정체의 시각 [회차 시작부터 시간, 틀]. 상태만 읽는다.
            events: { total: 0, byKind: {}, firstByKind: {}, firstAt: [], storySlotByLoc: {} },
            // 보스 충전 강타(H5) — 모은 수 · 끊긴 수(기절 · 피해) · 맞은 수 · 강타 전에 쓰러뜨린 수. 상태 차이만 읽는다.
            bossCharge: { charged: 0, broken: 0, hit: 0, killed: 0 },
            // 경제 정책을 켠 회차만 — 강화 시도 · 성공, 다음 강화를 막은 것(골드 · 재료 · 남길 돈)을 본 대기 차례 수, 판매 · 구매 수.
            ...(chapterPick === 'none' ? {} : { chapterPicks: [] }),
            // 유물 정책을 켠 회차만(H4) — 전투 행동 종류별 수, 조합별 켜진 차례(on) · 조건이 걸린 차례(ready) · 터진 차례(fired),
            //   aware 정책이 조합 때문에 바꾼 행동 수(plays). 상태만 읽는다.
            ...(trackBehavior ? {
                behavior: {
                    attack: 0, skill: 0, item: 0,
                    on: Object.fromEntries(BEHAVIOR_EFFECTS.map((effect) => [effect, 0])),
                    ready: Object.fromEntries(BEHAVIOR_EFFECTS.map((effect) => [effect, 0])),
                    fired: Object.fromEntries(BEHAVIOR_EFFECTS.map((effect) => [effect, 0])),
                    plays: Object.fromEntries(BEHAVIOR_EFFECTS.map((effect) => [effect, 0])),
                },
            } : {}),
            // 연속 탐험을 켠 회차만(H1) — 입력: 연속 탐험이 낸 탐험 · 일반 공격 · 고른 기술(auto) / 그 밖(manual, 토글을 다시 켜는 탐험 포함),
            //   `late`는 Lv21 이후만. 멈춤 이유별 수 · 연쇄 길이(켠 뒤 멈출 때까지 연속 탐험이 낸 걸음 수) · 연쇄 중 사망.
            ...(useAutoExplore ? {
                autoExplore: {
                    inputs: { autoExplore: 0, autoAttack: 0, autoSkill: 0, manualExplore: 0, manualCombat: 0 },
                    late: { autoExplore: 0, autoAttack: 0, autoSkill: 0, manualExplore: 0, manualCombat: 0 },
                    starts: 0, stops: {}, chains: [], deathsInChain: 0,
                },
            } : {}),
            // 지도 걷기를 켠 회차만(오버월드 2단계) — 걸음(손 · 자동, Lv21 이후 따로) · 조우 · 지도 · 출구 · 클리어, 상자(수 · 골드 · 아이템),
            //   미믹(만남 · 처치 · 도주 · 사망, 강화 재료가 든 미믹의 처치), 번 골드(평생 누적의 회차 차이 — 상자 골드의 몫을 본다).
            //   자동 탐험을 켜면 시작 · 끝까지 돈 수 · 멈춤 이유, 지도 지역 전투 입력(자동 / 손)도 센다. 상태만 읽는다.
            ...(useField ? {
                field: {
                    maps: 0, steps: 0, autoSteps: 0, lateSteps: 0, lateAutoSteps: 0, encounters: 0, autoEncounters: 0,
                    exits: 0, clears: 0, fallbacks: 0, chests: 0, chestGold: 0, chestItems: 0,
                    mimics: 0, mimicWins: 0, mimicFlees: 0, mimicDeaths: 0, mimicRareWins: 0,
                    goldStart: Number(state.player?.stats?.total_gold) || 0,
                    // 오버월드 3단계 — 보스 문을 연 수 · 그 카드로 도전한 수
                    doorCards: 0, doorFights: 0,
                    ...(countsFieldInputs ? {
                        inputs: { autoCombat: 0, manualCombat: 0 }, late: { autoCombat: 0, manualCombat: 0 },
                    } : {}),
                    ...(useFieldAuto ? { autoRuns: 0, autoDone: 0, autoResumes: 0, autoStops: {} } : {}),
                    // 자동 걷기 — 켠 수 · 걸음(Lv21 이후 따로) · 그동안의 조우 · 자동 전투 입력 · 멈춤 이유
                    // 지도 갈래 — 고를 수 있던 지도에서 고른 성격별 수(정책이 `plain`이 아닐 때만)
                    ...(choosesTrait ? { traits: {} } : {}),
                    // 노드 지도(v5) — 꼭대기 마당에 닿은 수 · 다시 오른 수
                    ...(useNodeMap ? { summits: 0, reclimbs: 0 } : {}),
                    ...(useWalkAuto ? { walk: { starts: 0, steps: 0, lateSteps: 0, encounters: 0, combat: 0, stops: {} } } : {}),
                },
            } : {}),
            ...(economy === 'none' ? {} : {
                economy: { enhanceTries: 0, enhanceSuccess: 0, blockedGold: 0, blockedMaterial: 0, blockedReserve: 0, maxed: 0, sold: 0, gearBought: 0, shopVisits: 0, branchAttempts: 0, branches: {}, ...(economy === 'materials' ? { materialBought: 0 } : {}) },
            }),
        };
    };
    const closeRun = () => {
        if (autoChain) endAutoChain('run_end');
        if (fieldAutoRunning) stopFieldAuto('run_end');
        if (fieldWalkRunning) stopFieldWalk('run_end');
        if (run.field) {
            const { goldStart, ...fieldRecord } = run.field;
            run.field = { ...fieldRecord, goldEarned: (Number(state.player?.stats?.total_gold) || 0) - goldStart };
        }
        const meta = state.player?.meta || {};
        const { momentBest: _best, momentJobs: _jobs, eventSeen: _seen, chainBest, ...runRecord } = run;
        result.runs.push({
            ...runRecord,
            // 이야기별로 그 회차에 닿은 가장 높은 단계(사망하면 처음부터라 최고치) — 어떤 이야기가 열리고 끝났는지 본다(v3).
            chainSteps: { ...(chainBest || {}) },
            endStep: step,
            hours: Number((hours() - run.startHours).toFixed(3)),
            ladderRank: Number(meta.rank) || 0,
            metaBonus: { atk: Number(meta.bonusAtk) || 0, hp: Number(meta.bonusHp) || 0, mp: Number(meta.bonusMp) || 0 },
            essence: Number(meta.essence) || 0,
            // 회차 끝에 발견한 전설 각인 — 직전 회차 끝에 없던 것이 그 회차의 새 각인이다(계승 화면 요약과 같은 규칙, 원장 §121.7).
            //   Wave 125부터 발견은 계정 수집(도감 ∪ 장부)이라 사망으로 줄지 않는다.
            signatures: getDiscoveredSignatureNames(state.player),
        });
        run = null;
    };
    // `rank:N` — 그 단계의 카드 하나만 거절한다(앞 회차는 받아들임과 같은 역사라 받아들임 결과와 깨끗한 짝이 된다, 원장 §128).
    // 이벤트 화면이 새로 열린 순간만 센다 — 거부 문장(`choiceFeedback`)만 바뀐 같은 이벤트는 다시 세지 않는다.
    function observeBossCharge(prev) {
        if (!run) return;
        const before = prev.enemy;
        const after = state.enemy;
        const wasArmed = Boolean(before?.chargeArmed);
        const isArmed = Boolean(after?.chargeArmed) && after?.name === before?.name;
        if (!wasArmed && Boolean(after?.chargeArmed)) { run.bossCharge.charged += 1; return; }
        if (!wasArmed || isArmed) return;
        // 모은 강타가 풀렸다 — 같은 적이 남아 있으면 끊김 · 맞음(행동 기록의 끊김 줄), 적이 사라졌으면 강타 전에 쓰러뜨렸다.
        if (!after || after.name !== before.name || (after.hp ?? 0) <= 0) { run.bossCharge.killed += 1; return; }
        // 기록은 길이 상한이 있어 길이로 자를 수 없다 — 직전 상태에 없던 기록 객체만 본다(리듀서는 남은 기록 객체를 그대로 둔다).
        const seen = new Set(prev.logs || []);
        const newLogs = (state.logs || []).filter((log) => !seen.has(log));
        const chargeName = before.mechanics?.charge?.name;
        const broken = chargeName && newLogs.some((log) => typeof log?.text === 'string' && log.text.includes(chargeName) && log.text.includes('끊겼'));
        run.bossCharge[broken ? 'broken' : 'hit'] += 1;
    }

    function observeEventFrame(prev) {
        if (!run || state.gameState !== GS.EVENT || !state.currentEvent || state.currentEvent === prev.currentEvent) return;
        const frame = classifyEventFrame(state.currentEvent);
        const before = prev.gameState === GS.EVENT ? classifyEventFrame(prev.currentEvent) : null;
        if (!frame || before?.key === frame.key) return;
        const events = run.events;
        const seen = run.eventSeen || (run.eventSeen = new Set());
        events.total += 1;
        events.byKind[frame.kind] = (events.byKind[frame.kind] || 0) + 1;
        // 이야기 이벤트 자리(폴백 · 한정 조우)가 어느 지역에서 열렸는가 — 새 한정 조우를 놓을 곳의 크기다.
        if (frame.kind === 'fallback' || frame.kind === 'bounded' || frame.kind === 'other') {
            const loc = state.player?.loc || '?';
            events.storySlotByLoc[loc] = (events.storySlotByLoc[loc] || 0) + 1;
        }
        if (seen.has(frame.key)) return;
        seen.add(frame.key);
        events.firstByKind[frame.kind] = (events.firstByKind[frame.kind] || 0) + 1;
        events.firstAt.push([Number((hours() - run.startHours).toFixed(3)), frame.kind]);
    }
    // 연속 탐험(H1) — 켜진 연쇄 { steps }. 게임과 같은 판정을 지금 상태로 읽는다(상태만 읽고 게임 난수를 쓰지 않는다).
    let autoChain = null;
    const autoStep = () => getAutoExploreStep({
        gameState: state.gameState, player: state.player, enemy: state.enemy, currentEvent: state.currentEvent,
        pendingRelics: state.pendingRelics, postCombatResult: state.postCombatResult, isAiThinking: Boolean(state.isAiThinking),
    });
    function endAutoChain(reason) {
        if (!autoChain || !run?.autoExplore) { autoChain = null; return; }
        const record = run.autoExplore;
        record.stops[reason] = (record.stops[reason] || 0) + 1;
        record.chains.push(autoChain.steps);
        autoChain = null;
    }
    // 지도 자동 탐험 — 켜짐은 화면 상태다(`useFieldMap`과 같다 — 세이브 봉투 밖). 판정은 연속 탐험과 같되 직업 조건이 없다.
    let fieldAutoRunning = false;
    let fieldMimicFight = null;
    let lastFieldMapKey = null;
    const fieldAutoStep = () => getAutoExploreStep({
        gameState: state.gameState, player: state.player, enemy: state.enemy, currentEvent: state.currentEvent,
        pendingRelics: state.pendingRelics, postCombatResult: state.postCombatResult, isAiThinking: Boolean(state.isAiThinking),
    }, { requireJob: false });
    function stopFieldAuto(reason) {
        if (fieldAutoRunning && run?.field?.autoStops) run.field.autoStops[reason] = (run.field.autoStops[reason] || 0) + 1;
        fieldAutoRunning = false;
    }
    // 자동 걷기(오버월드 3단계) — 켜짐은 화면 상태다(`useFieldMap`과 같다). 조우 판정은 연속 탐험 그대로(첫 전직 조건 포함)다.
    let fieldWalkRunning = false;
    let fieldWalkAck = { key: null, chests: [], done: false };
    const fieldWalkStep = () => getAutoExploreStep({
        gameState: state.gameState, player: state.player, enemy: state.enemy, currentEvent: state.currentEvent,
        pendingRelics: state.pendingRelics, postCombatResult: state.postCombatResult, isAiThinking: Boolean(state.isAiThinking),
    });
    function stopFieldWalk(reason) {
        if (fieldWalkRunning && run?.field?.walk) run.field.walk.stops[reason] = (run.field.walk.stops[reason] || 0) + 1;
        fieldWalkRunning = false;
    }
    const isLate = () => (Number(state.player?.level) || 1) >= AUTO_EXPLORE_LATE_LEVEL;
    function countFieldCombat(kind) {
        const record = run?.field;
        if (!record?.inputs) return;
        record.inputs[kind] += 1;
        if (isLate()) record.late[kind] += 1;
    }
    function countInput(kind) {
        if (!run?.autoExplore) return;
        run.autoExplore.inputs[kind] += 1;
        if ((Number(state.player?.level) || 1) >= AUTO_EXPLORE_LATE_LEVEL) run.autoExplore.late[kind] += 1;
    }
    const declineFor = (nextRank) => ruleDecline === 'all' || (ruleDecline === 'stacked' && nextRank > 6) || ruleDecline === `rank:${nextRank}`;

    let lastGameState = null;
    let lastCombatSnapshot = null;
    let previousTopState = null;
    let lastProgressStep = 0;
    let lastSignature = '';
    let lastMoments = null;
    let exploredThisIdle = false;
    let bagTripRetryAt = 0;
    let bagTripPending = false;

    try {
        while (step < maxSteps && result.runs.length < targetRuns) {
            // 오늘의 시련 — 결과 화면에 닿으면 판이 끝났다.
            if (state.dailyTrial?.result) break;
            step += 1;
            clock.now += stepSeconds * 1000;
            let A = buildActions();
            const p = state.player;
            lastGameState = previousTopState;
            previousTopState = state.gameState;

            // 진행 감시 — 같은 상태가 오래 이어지면 정책이 막힌 것이다(결과에 남기고 멈춘다).
            const signature = `${state.gameState}|${p?.loc}|${p?.level}|${p?.exp}|${p?.hp}|${p?.gold}|${state.combatTurn}|${(p?.stats?.explores) || 0}`;
            if (signature !== lastSignature) { lastSignature = signature; lastProgressStep = step; }
            if (TRACE) console.error(`${step} ${state.gameState} ${p?.loc} Lv${p?.level} hp${p?.hp} mp${p?.mp} g${p?.gold} | ${state.logs.at(-1)?.text ?? ''}`);
            if (step - lastProgressStep > 200) {
                result.stalled = { step, gameState: state.gameState, loc: p?.loc, level: p?.level, lastLogs: state.logs.slice(-6).map((log) => log.text) };
                break;
            }

            if (!String(p?.name || '').trim()) {
                A.start('용사', 'male', '모험가', [], declineFor(rank()));
                continue;
            }
            if (!run) openRun();
            detectMoments(p);
            const level = Number(p.level) || 1;
            if (run.levelAt[level] === undefined) run.levelAt[level] = Number((hours() - run.startHours).toFixed(3));
            if (run.climbs.at(-1)?.[1] !== level) run.climbs.push([Number((hours() - run.startHours).toFixed(3)), level]);

            // 연속 탐험(H1) — 켜져 있으면 지금 상태에서 판정이 멈춤인지 본다(결과 카드를 닫기 전 — 접히지 않은 카드는 멈춤이다).
            if (useAutoExplore && autoChain) {
                const next = autoStep();
                if (next.kind === 'stop') {
                    if (next.reason === 'defeat') run.autoExplore.deathsInChain += 1;
                    endAutoChain(next.reason);
                }
            }
            // 지도 자동 탐험 — 같은 판정으로 멈춤을 본다(결과 카드를 닫기 전 — 접히지 않은 카드는 멈춤이다).
            if (fieldAutoRunning) {
                const next = fieldAutoStep();
                if (next.kind === 'stop') stopFieldAuto(next.reason);
            }
            if (fieldWalkRunning) {
                const next = fieldWalkStep();
                if (next.kind === 'stop') stopFieldWalk(next.reason);
            }
            // 미믹 전투가 끝났다 — 결과 카드가 있으면 처치, 사망 화면이면 사망, 아니면 도주다.
            if (fieldMimicFight && state.gameState !== GS.COMBAT) {
                if (state.gameState === GS.DEAD) run.field.mimicDeaths += 1;
                else if (state.postCombatResult) {
                    run.field.mimicWins += 1;
                    if (fieldMimicFight.rare) run.field.mimicRareWins += 1;
                } else run.field.mimicFlees += 1;
                fieldMimicFight = null;
            }

            // 유물 선택 — 화면 추천(`getRelicChoiceDecisionStrip`). 칸이 찼으면 나아지는 교체만 한다.
            if (Array.isArray(state.pendingRelics) && state.pendingRelics.length > 0) {
                const owned = p.relics || [];
                const cards = state.pendingRelics.map((relic, index) => ({ relic, index, synergy: getRelicSynergyScore(relic, owned) }));
                const buildId = getRunBuildProfile(p, getFullStats()).primary.id;
                const decision = getRelicChoiceDecisionStrip(cards, buildId);
                const pick = state.pendingRelics[relicPick === 'first' ? 0 : Math.max(0, decision.recommendedIndex)];
                const capacity = getPrestigeUnlocks(p.meta?.prestigeRank).maxRelics;
                if (owned.length < capacity) {
                    dispatch({ type: AT.ADD_RELIC, payload: pick });
                } else {
                    const release = isRelicReplacementUpgrade(pick, owned) ? pickRelicToRelease(pick, owned) : null;
                    if (release) dispatch({ type: AT.REPLACE_RELIC, payload: { relicId: pick.id, replaceRelicId: release.id } });
                    else dispatch({ type: AT.DECLINE_RELIC });
                }
                continue;
            }

            // Wave 127: 전투 결과 카드에는 고를 것이 없다(전투 후 "밀어붙인다 / 숨을 고른다" 삭제) — 플레이어처럼 닫는다.
            if (state.postCombatResult) {
                dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                continue;
            }

            // 장의 선물(H3) — 화면과 같은 조건(대기 상태 · 유물 제안 · 전투 결과 없음)에서 뜬다.
            if (chapterPick !== 'none' && state.gameState === GS.IDLE) {
                const chapter = getNextChapterPick(p);
                const offer = chapter != null ? getChapterPickOffer(p, chapter) : null;
                if (offer) {
                    const pickSeed = deriveSeed(seed, 'natural-play-chapter-pick', result.runs.length, run.deaths, chapter);
                    const cardId = pickChapterPickCardId(offer, chapterPick, pickSeed);
                    const card = offer.cards.find((entry) => entry.id === cardId);
                    // 카드 내용(유물 id · 접두어 이름 · 오르는 강화 단계) — 어떤 카드가 효과를 냈는지 나눠 본다(관찰 전용).
                    const detail = card?.kind === 'relic' ? card.relic.id : card?.kind === 'prefix' ? `${card.slot}:${card.prefixName}` : card?.kind === 'enhance' ? `+${card.to}` : null;
                    run.chapterPicks.push([Number((hours() - run.startHours).toFixed(3)), chapter, card?.kind ?? 'skip', Number(p.level) || 1, detail]);
                    dispatch({ type: AT.CLAIM_CHAPTER_PICK, payload: { chapter, cardId } });
                    // 고르기는 행동으로 세지 않는다(가짜 시계 · 행동 수를 되돌린다) — 그래서 `skip`은 `none`과 결과가 같고(계약),
                    //   다른 정책과의 차이는 받은 카드의 효과뿐이다. 칸이 찬 유물 카드가 여는 교체 화면은 다른 유물 선택처럼 행동이다.
                    step -= 1;
                    clock.now -= stepSeconds * 1000;
                    continue;
                }
            }

            switch (state.gameState) {
            case GS.DEAD: {
                // 패배 정산(`handleDefeat`)이 이미 새 여정 player를 만들었으므로 죽은 순간의 기록은 전투 직전 스냅숏이다.
                const before = lastCombatSnapshot || { level, loc: p.loc, enemy: {} };
                const enemy = before.enemy || {};
                run.deaths += 1;
                result.deaths.push({
                    run: run.run, step, hours: Number((hours() - run.startHours).toFixed(3)), level: before.level, loc: before.loc,
                    hpRatio: before.hpRatio ?? null,
                    enemy: { name: enemy.name ?? null, baseName: enemy.baseName ?? null, isElite: Boolean(enemy.isElite), isBoss: Boolean(enemy.isBoss), huntChampion: Boolean(enemy.huntChampion) },
                });
                lastCombatSnapshot = null;
                A.reset();
                continue;
            }
            case GS.ASCENSION: {
                const ready = rank() >= 1 || claimed().has(String(FINAL_STORY_QUEST_ID));
                if (!ready) { A.cancelAscension(); continue; }
                for (const entry of getClaimableQuestEntries(p)) { A.completeQuest(entry.quest?.id ?? entry.id); A = buildActions(); }
                const before = rank();
                const ruleId = pickAscensionRuleId(state.player, before + 1, rulePick, seed);
                closeRun();
                A.confirmAscension([], declineFor(before + 1), ruleId);
                if (rank() === before) { openRun(); run.run = result.runs.length; result.runs.pop(); }
                continue;
            }
            case GS.COMBAT:
                playCombatTurn();
                continue;
            case GS.EVENT:
                playEvent();
                continue;
            case GS.MOVING:
            case GS.SHOP:
            case GS.JOB_CHANGE:
            case GS.QUEST_BOARD:
            case GS.CRAFTING:
            case GS.TRUE_ENDING:
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                continue;
            case GS.EVENT_PENDING:
                dispatch({ type: AT.RESOLVE_AI_EVENT, payload: { event: null } });
                continue;
            default:
                exploredThisIdle = false;
                await playIdle();
                // 연속 탐험이 켜져 있었는데 드라이버가 탐험이 아닌 일(이동 · 휴식 · 물약 · 계승 다시 열기)을 했다 — 사람이 멈춘 것이다.
                if (useAutoExplore && autoChain && !exploredThisIdle) endAutoChain('manual');
            }
        }
    } finally {
        Math.random = realRandom;
        restoreDate();
        BALANCE.FIELD_MAP_REGIONS.splice(0, BALANCE.FIELD_MAP_REGIONS.length, ...fieldRegionsBackup);
        setFieldMapShapeOverride(null);
    }
    if (run) closeRun();
    result.steps = step;
    if (trialDay !== null) {
        const before = lastCombatSnapshot;
        result.trial = {
            dayKey: trialDay,
            job: state.player.job,
            loc: state.player.loc,
            startLevel: trialStartLevel,
            result: state.dailyTrial?.result ?? null,
            level: Number(state.player.level) || 0,
            combats: result.runs[0]?.combats ?? 0,
            // 쓰러진 판만 — 마지막으로 싸운 적
            killer: state.dailyTrial?.result?.outcome === 'dead' && before ? { ...before.enemy, map: state.player.trialRun?.map ?? null } : null,
            potionsLeft: (state.player.inv || []).filter((item) => item.type === 'hp').length,
        };
    }
    result.finalLevel = Number(state.player?.level) || 0;
    result.finalRank = Number(state.player?.meta?.prestigeRank) || 0;
    // 끝난 시점의 이야기 임무 — 계승하지 못한 판을 진단한다.
    result.openStoryQuests = (state.player?.quests || [])
        .map((entry) => ({ entry, quest: QUESTS.find((quest) => quest.id === entry.id) }))
        .filter(({ quest }) => isMainStoryQuest(quest))
        .map(({ entry, quest }) => ({ id: quest.id, progress: entry.progress ?? null, goal: quest.goal, target: quest.target ?? null, location: quest.location ?? null }));
    result.claimedStoryQuests = QUESTS.filter((quest) => isMainStoryQuest(quest) && claimed().has(String(quest.id))).map((quest) => quest.id);
    return result;

    // ── 정책 ──────────────────────────────────────────────────────────────

    function playCombatTurn() {
        const A = buildActions();
        const p = state.player;
        const enemy = state.enemy || {};
        if (lastGameState !== GS.COMBAT) {
            run.combats += 1;
            if (enemy.isElite) run.eliteCombats += 1;
            if (enemy.isBoss) run.bossCombats += 1;
            if (enemy.isBoss || enemy.isElite) {
                const key = `${enemy.isBoss ? 'boss' : 'elite'}|${p.loc}|${enemy.baseName}`;
                run.fightsBy[key] = (run.fightsBy[key] || 0) + 1;
            }
            const mimicRef = enemy.fieldMimic;
            if (mimicRef && run.field) {
                run.field.mimics += 1;
                const reward = getFieldChestReward(mimicRef.loc, DB.MAPS[mimicRef.loc], mimicRef.seed, mimicRef.chestId, true);
                fieldMimicFight = { rare: (reward.guaranteed ?? []).includes(CONSTANTS.ENHANCE_MATERIAL_NAME) };
            }
        }
        // 지도 자동 탐험 — 판정이 일반 공격 · 고른 기술이면 그것, 아니면 멈추고 손으로 싸운다.
        if (fieldAutoRunning) {
            const kind = fieldAutoStep().kind;
            if (kind === 'attack' || kind === 'skill') {
                lastCombatSnapshot = { level: Number(p.level) || 1, loc: p.loc, hpRatio: Number((p.hp / Math.max(1, getFullStats().maxHp)).toFixed(3)), enemy: { name: enemy.name, baseName: enemy.baseName, isElite: enemy.isElite, isBoss: enemy.isBoss, huntChampion: enemy.huntChampion } };
                countFieldCombat('autoCombat');
                A.combat(kind);
                return;
            }
            stopFieldAuto(kind === 'stop' ? fieldAutoStep().reason : 'mode');
        }
        // 자동 걷기 — 같은 판정(첫 전직 조건 포함)이 일반 공격 · 고른 기술이면 그것, 아니면 멈추고 손으로 싸운다.
        if (fieldWalkRunning) {
            const next = fieldWalkStep();
            if (next.kind === 'attack' || next.kind === 'skill') {
                lastCombatSnapshot = { level: Number(p.level) || 1, loc: p.loc, hpRatio: Number((p.hp / Math.max(1, getFullStats().maxHp)).toFixed(3)), enemy: { name: enemy.name, baseName: enemy.baseName, isElite: enemy.isElite, isBoss: enemy.isBoss, huntChampion: enemy.huntChampion } };
                countFieldCombat('autoCombat');
                run.field.walk.combat += 1;
                A.combat(next.kind);
                return;
            }
            stopFieldWalk(next.kind === 'stop' ? next.reason : 'mode');
        }
        if (countsFieldInputs && isFieldMapRegion(p.loc, DB.MAPS[p.loc])) countFieldCombat('manualCombat');
        // 연속 탐험(H1) — 켜진 연쇄에서 판정이 일반 공격 · 고른 기술이면 그것(사람이 토글을 켠 것과 같은 행동). 기술은 지금 고른 기술이다.
        const autoCombat = useAutoExplore && autoChain ? autoStep().kind : null;
        if (autoCombat === 'attack' || autoCombat === 'skill') {
            lastCombatSnapshot = { level: Number(p.level) || 1, loc: p.loc, hpRatio: Number((p.hp / Math.max(1, getFullStats().maxHp)).toFixed(3)), enemy: { name: enemy.name, baseName: enemy.baseName, isElite: enemy.isElite, isBoss: enemy.isBoss, huntChampion: enemy.huntChampion } };
            countInput(autoCombat === 'attack' ? 'autoAttack' : 'autoSkill');
            autoChain.steps += 1;
            if (run.behavior) run.behavior[autoCombat] += 1;
            A.combat(autoCombat);
            return;
        }
        if (useAutoExplore) countInput('manualCombat');
        const stats = getFullStats();
        const hpRatio = p.hp / Math.max(1, stats.maxHp);
        lastCombatSnapshot = { level: Number(p.level) || 1, loc: p.loc, hpRatio: Number(hpRatio.toFixed(3)), enemy: { name: enemy.name, baseName: enemy.baseName, isElite: enemy.isElite, isBoss: enemy.isBoss, huntChampion: enemy.huntChampion } };
        const cooldowns = p.skillLoadout?.cooldowns || {};
        const skills = getJobSkills(p);
        // B5: 장 보스 규칙(기력 소모 두 배)은 화면의 기술 칸과 같은 판정으로 읽는다 — 규칙이 없는 전투는 이전과 같다.
        const usable = (skill) => (p.mp || 0) >= getRuleSkillMpCost(Number(skill.mp) || 0, enemy) && !((cooldowns[String(skill.name)] || 0) > 0);
        // '뒤섞인 기술' 회차는 고른 기술을 뺀 나머지가 무작위로 나간다(보조 기술이면 차례를 버린다) — 기술을 고르지 않는다.
        const canChooseSkill = !hasChallengeModifier(p, 'randomSkills');
        // 행동 조합(H4) — 이번 차례에 켜진 조합 · 걸린 조건. 기록(`behavior`)과 aware 정책이 같이 읽는다.
        const synergies = trackBehavior ? getActiveRelicSynergies(p.relics || []) : [];
        const comboOn = (effect) => Boolean(getBehaviorCombo(synergies, effect));
        const flags = p.combatFlags;
        const beat = trackBehavior ? getThirdBeat(synergies, flags) : null;
        const finisher = trackBehavior && (enemy.hp ?? 0) > 0 ? getFinisherStrike(synergies, enemy) : null;
        const ready = trackBehavior ? {
            cross_rhythm: Boolean(getCrossRhythmStrike(synergies, flags)),
            break_strike: getChargeBreakMult(synergies) > 1 && Boolean(enemy.mechanics?.charge && enemy.chargeArmed),
            void_pursuit: isPursuitCrit(synergies, enemy),
            battle_alchemy: isPotionSkillReady(synergies, flags),
            third_beat: Boolean(beat?.ready),
            finisher: Boolean(finisher),
        } : null;
        const recordAction = (kind, skill = null) => {
            const behavior = run.behavior;
            if (!behavior) return;
            behavior[kind] += 1;
            const damaging = kind === 'attack' || (kind === 'skill' && (Number(skill?.mult) || 0) > 0);
            const fired = {
                cross_rhythm: kind === 'attack',
                break_strike: damaging,
                void_pursuit: damaging,
                battle_alchemy: kind === 'skill',
                third_beat: kind === 'skill' && damaging,
                finisher: kind === 'attack',
            };
            for (const effect of BEHAVIOR_EFFECTS) {
                if (!comboOn(effect)) continue;
                behavior.on[effect] += 1;
                if (!ready[effect]) continue;
                behavior.ready[effect] += 1;
                if (fired[effect]) behavior.fired[effect] += 1;
            }
        };
        const attack = () => { recordAction('attack'); A.combat('attack'); };
        const useItem = (item) => { recordAction('item'); A.combatUseItem(item); };
        const useSkill = (skill) => {
            // '뒤섞인 기술' 회차는 고른 기술 대신 다른 기술이 나간다 — 기록은 고른 기술로 센다(어림).
            recordAction('skill', skill);
            const selected = skills[p.skillLoadout?.selected ?? 0];
            if (selected?.name !== skill.name) A.selectSkill(skill.name);
            buildActions().combat('skill');
        };
        // v2: 퇴마(`smite`) — 언데드 · 마족에게 회복 기술은 회복량만큼 신성 피해다(Wave 51). 쓸 수 있으면 먼저 쓴다.
        const family = getMonsterFamily(enemy);
        if (canChooseSkill && (family === 'undead' || family === 'demon')) {
            const smite = skills.filter((skill) => Number(skill.smite) > 0 && usable(skill))
                .sort((a, b) => (Number(b.val) || 0) - (Number(a.val) || 0))[0];
            if (smite) { useSkill(smite); return; }
        }
        // v2: 생명 50% 아래면 회복 기술(`hp_regen`)을 먼저, 없으면 30% 아래에서 물약.
        if (canChooseSkill && hpRatio < 0.5) {
            // 즉시 회복이 최대 생명의 20% 이상인 기술만 — 10% 회복(역경의 힘)으로 차례를 쓰면 버서커 1회차 사망이 늘었다(z +2.0).
            const heal = skills.filter((skill) => skill.effect === 'hp_regen' && (Number(skill.val) || 0) >= 0.2 && usable(skill))
                .sort((a, b) => (Number(b.val) || 0) - (Number(a.val) || 0))[0];
            if (heal) { useSkill(heal); return; }
        }
        // aware(H4): 걸린 조건을 쓴다. 가장 센 기술은 아래 기본 정책과 같은 기준이다.
        if (relicPlay === 'aware') {
            const play = (effect) => { run.behavior.plays[effect] += 1; };
            const damagingSkills = skills.filter((skill) => (Number(skill.mult) || 0) > 0 && skill.effect !== 'escape_100' && usable(skill));
            const bestMult = canChooseSkill ? Math.max(0, ...damagingSkills.map((skill) => Number(skill.mult) || 0)) : 0;
            const toughFight = Boolean(enemy.isBoss || enemy.isElite);
            if (finisher && (finisher.kill || finisher.mult >= bestMult)) { play('finisher'); attack(); return; }
            if (comboOn('battle_alchemy') && !ready.battle_alchemy && canChooseSkill && damagingSkills.length === 0 && potionsAllowed()) {
                // 엔진이 받아 주는 물약만 — 가득 찬 생명에 생명 물약은 거부돼(소모품 차례 없음) 같은 판단을 되풀이한다.
                const pool = [...(p.hp < stats.maxHp ? HP_POTIONS : []), ...((p.mp || 0) < (stats.maxMp || 0) ? MP_POTIONS : [])];
                const potion = pool.map((def) => (p.inv || []).find((item) => item.name === def.name)).find(Boolean);
                if (potion) { play('battle_alchemy'); useItem(potion); return; }
            }
            if (comboOn('void_pursuit') && toughFight && !ready.void_pursuit && canChooseSkill) {
                const stun = skills.find((skill) => (skill.effect === 'stun' || skill.effect === 'freeze') && usable(skill));
                if (stun) { play('void_pursuit'); useSkill(stun); return; }
            }
            if (ready.cross_rhythm && (toughFight || (getCrossRhythmStrike(synergies, flags)?.attackMult ?? 1) >= bestMult)) {
                play('cross_rhythm'); attack(); return;
            }
        }
        if (bossResponse === 'basic' && enemy.mechanics?.charge && enemy.chargeArmed && !isChargeBrokenByDamage(enemy)) {
            const breakLeft = getChargeBreakDamage(enemy) - getChargeDamageTaken(enemy);
            const stun = canChooseSkill && skills.find((skill) => skill.effect === 'stun' && usable(skill));
            if (stun) { useSkill(stun); return; }
            const breaker = canChooseSkill && skills
                .filter((skill) => (Number(skill.mult) || 0) > 0 && skill.effect !== 'escape_100' && usable(skill))
                .filter((skill) => (stats.atk || 0) * Number(skill.mult) * 0.9 - (Number(enemy.def) || 0) >= breakLeft)
                .sort((a, b) => Number(b.mult) - Number(a.mult))[0];
            if (breaker) { useSkill(breaker); return; }
            const incoming = estimateEnemyNextHit(p, enemy, 'charge');
            if (incoming != null && p.hp <= incoming && potionsAllowed()) {
                const potion = HP_POTIONS.map((def) => (p.inv || []).find((item) => item.name === def.name)).find(Boolean);
                if (potion) { useItem(potion); return; }
            }
        }
        if (bossResponse === 'full' && enemy.mechanics?.charge && enemy.chargeArmed && !isChargeBrokenByDamage(enemy)) {
            // `basic`에 더해 빙결 · 은신 · 방어 강화 기술을 쓰고, 물약은 마시면 강타를 견딜 때만 마신다(Wave 88 — 못 견디는 물약은 차례 낭비).
            const breakLeft = getChargeBreakDamage(enemy) - getChargeDamageTaken(enemy);
            const stun = canChooseSkill && skills.find((skill) => (skill.effect === 'stun' || skill.effect === 'freeze') && usable(skill));
            if (stun) { useSkill(stun); return; }
            const breaker = canChooseSkill && skills
                .filter((skill) => (Number(skill.mult) || 0) > 0 && skill.effect !== 'escape_100' && usable(skill))
                .filter((skill) => (stats.atk || 0) * Number(skill.mult) * (Number(skill.hits) || 1) * 0.9 - (Number(enemy.def) || 0) >= breakLeft)
                .sort((a, b) => Number(b.mult) - Number(a.mult))[0];
            if (breaker) { useSkill(breaker); return; }
            const incoming = estimateEnemyNextHit(p, enemy, 'charge');
            if (incoming != null && incoming >= p.hp * 0.6) {
                const guard = canChooseSkill && (skills.find((skill) => skill.effect === 'stealth' && usable(skill))
                    || skills.filter((skill) => (skill.effect === 'def_up' || skill.effect === 'all_up') && usable(skill))
                        .sort((a, b) => (Number(b.val) || 0) - (Number(a.val) || 0))[0]);
                if (guard) { useSkill(guard); return; }
            }
            if (incoming != null && p.hp <= incoming && potionsAllowed()) {
                const potion = HP_POTIONS.map((def) => (p.inv || []).find((item) => item.name === def.name))
                    .find((item) => item && Math.min(stats.maxHp, p.hp + (Number(item.val) || 0)) > incoming);
                if (potion) { useItem(potion); return; }
            }
        }
        if (hpRatio < 0.3 && potionsAllowed()) {
            const potion = HP_POTIONS.map((def) => (p.inv || []).find((item) => item.name === def.name)).find(Boolean);
            if (potion) { useItem(potion); return; }
        }
        let best = null;
        skills.forEach((skill) => {
            const mult = Number(skill.mult) || 0;
            if (mult <= 0 || skill.effect === 'escape_100' || !usable(skill)) return;
            if (!best || mult > best.mult) best = { skill, mult };
        });
        if (best && canChooseSkill) { useSkill(best.skill); return; }
        attack();
    }

    function playEvent() {
        const event = state.currentEvent;
        const choices = Array.isArray(event?.choices) ? event.choices : [];
        if (!event || choices.length === 0) {
            dispatch({ type: AT.SET_EVENT, payload: null });
            dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            return;
        }
        if (event.fromFieldDoor && run?.field) run.field.doorCards += 1;
        for (let index = 0; index < choices.length; index += 1) {
            const before = state;
            buildActions().handleEventChoice(index);
            if (event.fromFieldDoor && run?.field && index === 0 && state.gameState === GS.COMBAT) run.field.doorFights += 1;
            if (state.gameState !== GS.EVENT || state.currentEvent !== before.currentEvent && !state.currentEvent?.choiceFeedback) return;
        }
        dispatch({ type: AT.SET_EVENT, payload: null });
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
    }

    /** 오늘의 시련의 대기 차례 — 나은 장비를 끼고, 물약을 마시고, 걷는다(마을 일이 없다). */
    async function playTrialIdle() {
        for (const type of GEAR_TYPES) {
            const item = pickBestEquippable(state.player, type, { upgradesOnly: true });
            if (item) buildActions().useItem(item);
        }
        const p = state.player;
        const stats = getFullStats();
        const owned = (pool) => pool.map((def) => (p.inv || []).find((item) => item.name === def.name)).find(Boolean);
        const hpFloor = p.trialRun?.map >= BALANCE.DAILY_TRIAL_MAPS ? 0.8 : 0.5;
        const potion = (p.hp / Math.max(1, stats.maxHp) < hpFloor && owned(HP_POTIONS))
            || ((p.mp || 0) / Math.max(1, stats.maxMp) < 0.25 && owned(MP_POTIONS));
        if (potion) {
            const before = state.player;
            buildActions().useItem(potion);
            if (state.player !== before) return;
        }
        await walkField();
    }

    async function playIdle() {
        if (trialDay !== null) { await playTrialIdle(); return; }
        let A = buildActions();
        let p = state.player;

        // 계승을 미뤘는데 이제 준비됐으면 다시 연다(1회차는 마지막 이야기 임무를 받은 뒤).
        if (p.ascensionOfferDeferred && (rank() >= 1 || claimed().has(String(FINAL_STORY_QUEST_ID)))) {
            A.reopenAscension();
            return;
        }

        // 장비 — 지금보다 나은 것만 낀다.
        for (const type of ['weapon', 'armor', 'shield']) {
            const item = pickBestEquippable(p, type, { upgradesOnly: true });
            if (item) { A.useItem(item); A = buildActions(); p = state.player; }
        }

        if (economy !== 'none') { enhanceEquipped(); A = buildActions(); p = state.player; }

        // 임무 — 받을 수 있는 보상은 받고, 게시판 추천은 받는다.
        for (const entry of getClaimableQuestEntries(p)) {
            A.completeQuest(entry.quest?.id ?? entry.id);
            A = buildActions(); p = state.player;
        }
        // 임무 수락은 마을 게시판에서만 된다.
        if (DB.MAPS[p.loc]?.type === 'safe') {
            // 다음 이야기 장은 추천 칸에 없어도 받는다(사람은 이야기를 따라간다).
            const story = nextStoryQuest(p);
            if (story) { A.acceptQuest(story.id); A = buildActions(); p = state.player; }
            const board = getQuestBoardRecommendations(p);
            for (const entry of board.featured || []) {
                A.acceptQuest(entry.quest.id);
                A = buildActions(); p = state.player;
            }
        }

        // 전직
        const currentJob = DB.CLASSES[p.job];
        const nextJob = jobPath.find((job) => currentJob?.next?.includes(job));
        if (nextJob && (Number(p.level) || 1) >= (DB.CLASSES[nextJob]?.reqLv || 1)) {
            A.jobChange(nextJob);
            A = buildActions(); p = state.player;
        }

        // 거울 — 가장 싼 단계부터 살 수 있는 만큼.
        for (let guard = 0; guard < 50; guard += 1) {
            const essence = Number(p.meta?.essence) || 0;
            const mirror = p.meta?.mirror || {};
            const nodes = isMirrorTreeComplete(mirror) ? [...MIRROR_NODES, ...MIRROR_ENDLESS_NODES] : MIRROR_NODES;
            const candidates = nodes
                .map((node) => ({ node, level: Number(mirror[node.id]) || 0 }))
                .filter(({ node, level }) => level < (node.maxLevel ?? Infinity))
                .map(({ node, level }) => ({ node, cost: getMirrorNodeCost(node, level) }))
                .filter(({ cost }) => Number.isFinite(cost) && cost <= essence)
                .sort((a, b) => a.cost - b.cost);
            if (candidates.length === 0) break;
            const before = state;
            A.purchaseMirrorNode(candidates[0].node.id);
            A = buildActions(); p = state.player;
            if (state === before) break;
        }

        const stats = getFullStats();
        const map = DB.MAPS[p.loc];
        const lowHp = p.hp / Math.max(1, stats.maxHp) < 0.5;
        const lowMp = (p.mp || 0) / Math.max(1, stats.maxMp) < 0.25;
        // 쉴 돈이 없으면 돌아가도 소용없다 — 가진 것으로 계속 싸운다(골드 54로 마을 ↔ 평원을 오가던 시드 2).
        const canRest = (p.gold || 0) >= getRestCost(p);

        if (map?.type === 'safe') {
            if ((lowHp || lowMp) && canRest) {
                const before = state.player;
                A.rest();
                if (state.player !== before) return;
            }
            if (economy !== 'none') { tradeGear(); A = buildActions(); p = state.player; }
            else if (keepBagRoom && bagTripPending) {
                buildActions().openShop();
                if (state.gameState === GS.SHOP) { sellForRoom(); dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE }); }
                A = buildActions(); p = state.player;
            }
            if (bagTripPending) {
                bagTripPending = false;
                // 다녀와도 칸이 나지 않았다 — 한동안 다시 가지 않는다(남은 것이 전부 팔지 않는 물건이다).
                if ((p.inv || []).length >= getInventoryCapacity(p)) bagTripRetryAt = step + BAG_ROOM_RETRY_STEPS;
            }
            // 체력 물약 3개까지 산다.
            const owned = (p.inv || []).filter((item) => item.type === 'hp').length;
            if (owned < 3 && potionsAllowed()) {
                A.openShop();
                for (let index = owned; index < 3; index += 1) {
                    const shopActions = buildActions();
                    const before = state.player;
                    const potion = HP_POTIONS.find((def) => def.price <= (state.player.gold || 0) * 0.3 && def.val < 9999);
                    if (!potion) break;
                    shopActions.market('buy', potion, 'stock');
                    if (state.player === before) break;
                }
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                A = buildActions(); p = state.player;
            }
        } else if (lowHp || lowMp) {
            const potion = lowHp && potionsAllowed() ? HP_POTIONS.map((def) => (p.inv || []).find((item) => item.name === def.name)).find(Boolean) : null;
            if (potion) { A.useItem(potion); return; }
            const safe = canRest ? nearestSafeMap(p.loc) : null;
            if (safe) { stepToward(safe); return; }
        }

        // 가방 여유(H1) — 사냥 지역에서 가방이 가득 차면 팔러 간다.
        if (keepBagRoom && map?.type !== 'safe' && step >= bagTripRetryAt
            && (state.player.inv || []).length >= getInventoryCapacity(state.player)) {
            const safe = nearestSafeMap(state.player.loc);
            if (safe) { bagTripPending = true; stepToward(safe); return; }
        }

        // 받을 수 있는 이야기 장이 있으면 게시판(안전지대)으로 돌아간다.
        if (map?.type !== 'safe' && nextStoryQuest(state.player)) {
            const safe = nearestSafeMap(state.player.loc);
            if (safe) { stepToward(safe); return; }
        }

        const target = chooseTargetMap(state.player);
        if (target && target !== state.player.loc) { stepToward(target); return; }
        // 지도 지역 — 탐험 버튼 대신 걷는다(조우 = `explore()` 한 번).
        if (useField && isFieldMapRegion(state.player.loc, DB.MAPS[state.player.loc])) {
            exploredThisIdle = true;
            await walkField();
            return;
        }
        // 걷지 않는 정책(`field: 'off'`) — 지도 지역에서 보스 문이 열려 있으면 탐험 대신 문을 연다(문까지 걸어간 사람). 지도 지역의
        //   탐험은 구역 보스 카드를 띄우지 않으므로(오버월드 3단계) 이것이 없으면 구역 보스와 싸우지 않는다.
        if (!useField && isFieldMapRegion(state.player.loc, DB.MAPS[state.player.loc])
            && isFieldDoorOpen(state.player, state.player.loc, DB.MAPS[state.player.loc])) {
            const before = state.gameState;
            buildActions().fieldOpenDoor();
            if (state.gameState !== before) { exploredThisIdle = true; return; }
        }
        if (useAutoExplore) {
            // 켜진 연쇄에서 판정이 탐험이면 연속 탐험의 걸음이다. 아니면 수동 탭이고, 판정이 탐험이면 그 탭이 토글을 켠다.
            const canAuto = autoStep().kind === 'explore';
            if (autoChain && canAuto) {
                countInput('autoExplore');
                autoChain.steps += 1;
            } else {
                countInput('manualExplore');
                if (canAuto) { autoChain = { steps: 0 }; run.autoExplore.starts += 1; }
            }
            exploredThisIdle = true;
        }
        await buildActions().explore();
    }

    /**
     * 지도 걷기 — 처리할 일(조우 · 출구 · 미믹 · 보스 문) 하나를 넘길 때까지 걷는다. 걸음은 리듀서 전이(`AT.FIELD_STEP`) 그대로이고
     * 행동으로 세지 않는다. 정책: 자동 탐험 중이면 자동 경로, 자동 걷기 중이면 자동 걷기의 걸음(멈추면 사람이 상자를 열고 다시 켠다),
     * 아니면 열지 않은 상자 중 가장 가까운 곳 → 열린 보스 문 → 들어갈 수 있는 가장 가까운 출구.
     * 걸을 곳이 없거나 막히면(일어나면 안 된다 — `fallbacks`로 센다) 탐험 한 번으로 넘어간다.
     */
    async function walkField() {
        const record = run.field;
        const loc = state.player.loc;
        const mapData = DB.MAPS[loc];
        if (state.player.fieldMap?.loc !== loc) dispatch({ type: AT.FIELD_ENTER });
        if (!state.player.fieldMap?.autoRun) fieldAutoRunning = false;
        for (let guard = 0; guard < FIELD_WALK_GUARD; guard += 1) {
            let current = state.player.fieldMap;
            if (!current || current.loc !== loc) break;
            const mapKey = `${current.loc}:${current.seq}`;
            if (mapKey !== lastFieldMapKey) { lastFieldMapKey = mapKey; record.maps += 1; }
            if (current.pending) {
                const kind = current.pending.kind;
                if (kind === 'encounter') {
                    record.encounters += 1;
                    if (fieldAutoRunning) record.autoEncounters += 1;
                    if (fieldWalkRunning) record.walk.encounters += 1;
                }
                if (kind === 'exit') {
                    record.exits += 1;
                    fieldAutoRunning = false;
                    if (fieldWalkRunning) stopFieldWalk('left');
                }
                if (kind === 'door' && fieldWalkRunning) stopFieldWalk('door_open');
                await buildActions().processFieldPending();
                return;
            }
            if (choosesTrait) {
                chooseFieldTrait(current, mapData);
                current = state.player.fieldMap;
            }
            if (isFieldNodeState(current)) {
                const next = walkFieldNode(current, mapData);
                if (next === 'continue') continue;
                if (next === 'return') return;
                break;
            }
            let layout = getFieldMapLayout(current, mapData);
            if (useFieldAuto && maybeRunFieldAuto(current, layout)) {
                current = state.player.fieldMap;
                layout = getFieldMapLayout(current, mapData);
            }
            const door = getFieldDoor(state.player, current.loc, mapData, layout);
            let direction = null;
            let auto = false;
            let walked = false;
            if (fieldAutoRunning) {
                direction = planFieldAutoStep(current, layout, door);
                if (direction) auto = true;
                else { record.autoDone += 1; fieldAutoRunning = false; continue; }
            }
            if (!direction && useWalkAuto) {
                direction = planFieldWalkAutoStep(current, layout);
                if (direction) walked = true;
            }
            if (!direction) direction = planFieldManualStep(current, layout, door);
            if (!direction) break;
            const before = state.player;
            dispatch({ type: AT.FIELD_STEP, payload: { direction, auto, now: clock.now } });
            if (state.player === before) break;
            // 클리어는 상자를 다 연 지도의 출구를 밟는 걸음이 기록한다(리듀서).
            if ((state.player.fieldClearedRegions || []).length > (before.fieldClearedRegions || []).length) record.clears += 1;
            record.steps += 1;
            if (auto) record.autoSteps += 1;
            if (walked) record.walk.steps += 1;
            if (isLate()) {
                record.lateSteps += 1;
                if (auto) record.lateAutoSteps += 1;
                if (walked) record.walk.lateSteps += 1;
            }
            const opened = (state.player.fieldMap?.openedChests || []).length > current.openedChests.length;
            if (opened && state.player.fieldMap?.pending?.kind !== 'mimic') {
                record.chests += 1;
                record.chestGold += (Number(state.player.gold) || 0) - (Number(before.gold) || 0);
                record.chestItems += Math.max(0, (state.player.inv || []).length - (before.inv || []).length);
            }
            // 첫 여정의 첫 상자 — 유물 선택 화면이 열렸다. 다음 행동이 고른다(화면과 같은 순서).
            if (state.pendingRelics) return;
        }
        record.fallbacks += 1;
        await buildActions().explore();
    }

    /**
     * 노드 지도 한 걸음(v5) — 처리할 일은 호출자(`walkField`)가 넘긴다. 하루 자동 탐험 중이면 상자 최대 경로, 자동 걷기 중이면 자동
     * 오르기(앞이 상자뿐이면 멈추고 손 정책이 고른다), 아니면 손 정책(`nodePath`). 꼭대기 마당에서는 열린 문 → 다시 오르기 → 출구.
     * 'continue' = 다음 걸음, 'return' = 행동 끝(유물 선택), 'break' = 걸을 곳이 없다(탐험으로 넘어간다).
     */
    function walkFieldNode(current, mapData) {
        const record = run.field;
        let layout = getFieldNodeLayout(current, mapData);
        if (useFieldAuto && maybeRunFieldNodeAuto(current, layout)) {
            current = state.player.fieldMap;
            layout = getFieldNodeLayout(current, mapData);
        }
        if (isAtFieldNodeSummit(current, layout)) {
            if (fieldAutoRunning) { record.autoDone += 1; fieldAutoRunning = false; }
            if (fieldWalkRunning) stopFieldWalk('summit');
            return chooseFieldSummit(current, layout, mapData);
        }
        const inTrial = trialDay !== null;
        let nodeId = null;
        let auto = false;
        let walked = false;
        if (fieldAutoRunning) {
            nodeId = planFieldNodeAutoRunStep(current, layout);
            if (nodeId !== null) auto = true;
        }
        if (nodeId === null && useWalkAuto && isFieldAutoWalkUnlocked(state.player)) {
            if (!fieldWalkRunning && fieldWalkStep().kind === 'explore') {
                fieldWalkRunning = true;
                record.walk.starts += 1;
            }
            if (fieldWalkRunning) {
                const plan = planNodeAutoClimb(layout, current.pos);
                if (plan.kind === 'step') { nodeId = plan.nodeId; walked = true; } else stopFieldWalk(plan.reason);
            }
        }
        if (nodeId === null) {
            if (nodePath === 'fight') nodeId = planNodeFightStep(layout, current.pos, inTrial);
            else if (nodePath === 'random') {
                const options = layout.nodes[current.pos]?.next ?? [];
                const pick = createSeededRandom(deriveSeed(seed, 'natural-play-node-path', result.runs.length, run.deaths, current.loc, current.seq, current.pos))();
                nodeId = options[Math.floor(pick * options.length)] ?? null;
            } else nodeId = planNodeChestRoute(layout, current.pos)[0] ?? null;
        }
        if (nodeId === null) return 'break';
        const before = state.player;
        dispatch({ type: AT.FIELD_STEP, payload: { nodeId, auto, now: clock.now } });
        if (state.player === before) return 'break';
        if ((state.player.fieldClearedRegions || []).length > (before.fieldClearedRegions || []).length) record.clears += 1;
        if (state.player.fieldMap?.pos === layout.summit) record.summits += 1;
        record.steps += 1;
        if (auto) record.autoSteps += 1;
        if (walked) record.walk.steps += 1;
        if (isLate()) {
            record.lateSteps += 1;
            if (auto) record.lateAutoSteps += 1;
            if (walked) record.walk.lateSteps += 1;
        }
        const opened = (state.player.fieldMap?.openedChests || []).length > current.openedChests.length;
        if (opened && state.player.fieldMap?.pending?.kind !== 'mimic') {
            record.chests += 1;
            record.chestGold += (Number(state.player.gold) || 0) - (Number(before.gold) || 0);
            record.chestItems += Math.max(0, (state.player.inv || []).length - (before.inv || []).length);
        }
        return state.pendingRelics ? 'return' : 'continue';
    }

    /** 꼭대기 마당(v5) — 열린 보스 문 → 다시 오르기(정책 · 이 지역이 목표, 시련 제외) → 들어갈 수 있는 첫 출구(시련은 다음 지도). */
    function chooseFieldSummit(current, layout, mapData) {
        const trial = trialDay !== null;
        const summit = (choice) => {
            const before = state.player;
            dispatch({ type: AT.FIELD_SUMMIT, payload: { seq: current.seq, choice, now: clock.now } });
            return state.player !== before;
        };
        // 시련의 마지막 지도는 문이 처음부터 열려 있다(그 지도에는 출구가 없다).
        if (isFieldDoorOpen(state.player, current.loc, mapData) && summit({ kind: 'door' })) return 'continue';
        if (!trial && reclimb === 'on') {
            const target = chooseTargetMap(state.player);
            if ((!target || target === current.loc) && summit({ kind: 'reclimb' })) { run.field.reclimbs += 1; return 'continue'; }
        }
        const level = Number(state.player.level) || 1;
        const seasonActive = Boolean(state.liveConfig?.seasonEvent?.active);
        const exit = layout.exits.find((to) => trial || !getMapAccess(DB.MAPS, current.loc, to, level, seasonActive).reason);
        if (exit !== undefined && summit({ kind: 'exit', to: exit })) return 'continue';
        return 'break';
    }

    /** 노드 지도의 하루 자동 탐험(v5) — 켜거나 이어 간다. 새 지도로 바꿨으면 true(칸 지도의 `maybeRunFieldAuto`와 같은 규칙). */
    function maybeRunFieldNodeAuto(current, layout) {
        if (fieldAutoRunning) return false;
        if (fieldAutoStep().kind !== 'explore') return false;
        if (current.autoRun && isFieldNodeAutoResumable(current, layout)) {
            fieldAutoRunning = true;
            run.field.autoResumes += 1;
            return false;
        }
        const fresh = current.openedChests.length === 0 && current.visited.length === 1;
        if (!fresh && !current.autoRun) return false;
        if (!(state.player.fieldClearedRegions || []).includes(current.loc)) return false;
        if (fieldAuto === 'unlimited' && getFieldAutoRunsUsed(state.player, clock.now) > 0) {
            dispatch({ type: AT.SET_PLAYER, payload: (p) => ({ ...p, stats: { ...p.stats, fieldAutoRuns: undefined } }) });
        }
        if (getFieldAutoRunsUsed(state.player, clock.now) >= BALANCE.FIELD_AUTO_RUNS_PER_DAY) return false;
        const before = state.player;
        buildActions().fieldStartAuto();
        if (state.player === before || !state.player.fieldMap?.autoRun) return false;
        fieldAutoRunning = true;
        run.field.autoRuns += 1;
        return true;
    }

    /** 지도 갈래 — 고를 수 있는 새 지도면 정책의 성격을 고른다(보통 지도는 고르지 않고 걷는 것과 같다). */
    function chooseFieldTrait(current, mapData) {
        if (!isFieldTraitChoiceOpen(state.player)) return;
        const offer = getFieldTraitOffer(state.player, current, mapData);
        const pickSeed = deriveSeed(seed, 'natural-play-map-trait', result.runs.length, run.deaths, current.loc, current.seq);
        const trait = pickMapTrait(offer, mapTrait, pickSeed);
        const counts = run.field.traits;
        counts[trait] = (counts[trait] ?? 0) + 1;
        if (trait !== 'plain') buildActions().fieldChooseTrait(current.seq, trait);
    }

    /** 자동 탐험을 켜거나 이어 간다. 새 지도로 바꿨으면 true. */
    function maybeRunFieldAuto(current, layout) {
        if (fieldAutoRunning) return false;
        if (fieldAutoStep().kind !== 'explore') return false;
        // 이어 가기는 열지 않은 상자가 남았을 때만이다. 끝까지 돈 지도도 입구에서 한 걸음 떼면 게임 판정은 이어 가기를 허락하는데
        //   (`isFieldAutoResumable`), 그때 켜면 입구로 되돌아가 다시 끝나 출구로 가는 걸음과 진동한다.
        if (current.autoRun && isFieldAutoResumable(current, layout) && !areAllFieldChestsOpened(current, layout)) {
            fieldAutoRunning = true;
            run.field.autoResumes += 1;
            return false;
        }
        // 새로 켜는 것은 갓 들어선 지도이거나 자동 탐험을 끝까지 돈 지도에서만이다(손으로 걷던 지도는 손으로 끝낸다).
        const fresh = current.openedChests.length === 0 && current.visited.length === 1;
        if (!fresh && !current.autoRun) return false;
        if (!(state.player.fieldClearedRegions || []).includes(current.loc)) return false;
        if (fieldAuto === 'unlimited' && getFieldAutoRunsUsed(state.player, clock.now) > 0) {
            // 측정 전용 — 오늘 쓴 횟수를 지우고 켠다(하루 횟수가 없을 때 자동 탐험이 대신할 몫을 잰다).
            dispatch({ type: AT.SET_PLAYER, payload: (p) => ({ ...p, stats: { ...p.stats, fieldAutoRuns: undefined } }) });
        }
        if (getFieldAutoRunsUsed(state.player, clock.now) >= BALANCE.FIELD_AUTO_RUNS_PER_DAY) return false;
        const before = state.player;
        buildActions().fieldStartAuto();
        if (state.player === before || !state.player.fieldMap?.autoRun) return false;
        fieldAutoRunning = true;
        run.field.autoRuns += 1;
        return true;
    }

    /**
     * 자동 걷기의 다음 걸음 — 켜져 있지 않으면 켤 수 있을 때 켠다(첫 전직 뒤 · 판정이 탐험). 멈추면(상자 · 문 · 출구 · 막힘) 사람이
     * 이어받는다: 손 정책이 상자를 열고 문 · 출구로 간다. 상자에서 멈췄으면 다음 걸음에 다시 켠다(그 상자는 다시 멈추지 않는다).
     */
    function planFieldWalkAutoStep(current, layout) {
        if (!isFieldAutoWalkUnlocked(state.player)) return null;
        const key = `${current.loc}:${current.seq}`;
        if (fieldWalkAck.key !== key) fieldWalkAck = { key, chests: [], done: false };
        // 상자가 아닌 이유(문 · 출구 · 막힘)로 멈춘 지도는 사람이 끝낸다 — 다시 켜면 같은 자리에서 곧바로 멈춘다.
        if (fieldWalkAck.done) return null;
        if (!fieldWalkRunning) {
            if (fieldWalkStep().kind !== 'explore') return null;
            fieldWalkRunning = true;
            run.field.walk.starts += 1;
        }
        const seasonActive = Boolean(state.liveConfig?.seasonEvent?.active);
        const plan = planPlayerFieldAutoWalk(state.player, current, layout, fieldWalkAck.chests, seasonActive);
        if (plan.kind === 'step') return plan.direction;
        if (plan.chestId !== undefined) fieldWalkAck = { ...fieldWalkAck, chests: [...fieldWalkAck.chests, plan.chestId] };
        else fieldWalkAck = { ...fieldWalkAck, done: true };
        stopFieldWalk(plan.reason);
        return null;
    }

    /**
     * 손으로 걷는 다음 걸음 — 열지 않은 상자, 다 열었으면 열린 보스 문(도전한다), 문이 없으면 들어갈 수 있는 출구. 출구 · 문 칸은
     * 목표일 때만 밟는다(문은 상자 · 출구로 가는 유일한 길을 막지 않는 자리다).
     */
    function planFieldManualStep(current, layout, door = null) {
        const chests = layout.chests.filter((chest) => !current.openedChests.includes(chest.id)).map((chest) => chest.index);
        const level = Number(state.player.level) || 1;
        const seasonActive = Boolean(state.liveConfig?.seasonEvent?.active);
        // 오늘의 시련의 출구는 다음 지도다 — 진입 레벨을 보지 않는다(리듀서와 같다).
        const exits = layout.exits.filter((exit) => trialDay !== null || !getMapAccess(DB.MAPS, current.loc, exit.to, level, seasonActive).reason).map((exit) => exit.index);
        const targets = new Set(chests.length > 0 ? chests : door !== null ? [door] : exits);
        const blocked = new Set(layout.exits.map((exit) => exit.index).filter((index) => !targets.has(index)));
        if (door !== null && !targets.has(door)) blocked.add(door);
        // 문이 서 있는 칸 위에서 게이지가 차 문이 발밑에 나타났으면 한 칸 비켜섰다가 다시 밟는다(밟는 걸음이 문을 연다).
        if (door !== null && current.pos === door && targets.has(door)) {
            return FIELD_DIRECTIONS.find((direction) => {
                const next = getFieldNeighbor(layout, current.pos, direction);
                return next !== null && !blocked.has(next);
            }) ?? null;
        }
        const firstStep = new Map();
        const queue = [current.pos];
        const seen = new Set([current.pos]);
        for (let head = 0; head < queue.length; head += 1) {
            const here = queue[head];
            if (here !== current.pos && targets.has(here)) return firstStep.get(here);
            for (const direction of FIELD_DIRECTIONS) {
                const next = getFieldNeighbor(layout, here, direction);
                if (next === null || seen.has(next) || blocked.has(next)) continue;
                seen.add(next);
                firstStep.set(next, here === current.pos ? direction : firstStep.get(here));
                queue.push(next);
            }
        }
        return null;
    }

    /** 경제 정책이 남겨 두는 골드. */
    function economyReserve() {
        return getRestCost(state.player) * ECONOMY_RESERVE_RESTS;
    }

    /** 장착 장비 강화 한 번 — 갈래 단계면 정책의 갈래를 함께 보낸다. 리듀서가 받았으면 true. */
    function tryEnhance(item, slot) {
        const branches = pickEnhanceBranches(item, enhanceBranch, deriveSeed(seed, run.rank, run.economy.enhanceTries));
        const before = state.player;
        buildActions().enhanceItem(item.id, branches);
        if (state.player === before || (state.player.gold === before.gold && state.player.equip === before.equip)) return false;
        run.economy.enhanceTries += 1;
        if (branches.length > 0) run.economy.branchAttempts += 1;
        const after = state.player.equip?.[slot];
        if ((after?.enhance || 0) > (item.enhance || 0)) {
            run.economy.enhanceSuccess += 1;
            getItemEnhanceBranches(after).slice(getItemEnhanceBranches(item).length).forEach((id) => {
                run.economy.branches[id] = (run.economy.branches[id] || 0) + 1;
            });
        }
        return true;
    }

    /** 장착한 장비를 강화할 수 있는 만큼 강화한다 — 막히면 무엇이 막았는지 센다(대기 차례마다 한 번). */
    function enhanceEquipped() {
        for (const slot of ENHANCE_SLOTS) {
            for (let guard = 0; guard < 12; guard += 1) {
                const p = state.player;
                const item = p.equip?.[slot];
                const preview = item?.id ? getEnhancePreview(item, Number(p.gold) || 0, p.inv || [], slot) : null;
                if (!item?.id) break;
                if (!preview || !preview.requirement) { if (preview?.missing === 'max') run.economy.maxed += 1; break; }
                if (preview.missing === 'gold') { run.economy.blockedGold += 1; break; }
                if (preview.missing === 'material') { run.economy.blockedMaterial += 1; break; }
                if ((Number(p.gold) || 0) - preview.requirement.gold < economyReserve()) { run.economy.blockedReserve += 1; break; }
                if (!tryEnhance(item, slot)) break;
            }
        }
    }

    /** 안전지대 상점 — 쓰지 않을 장비 · 잡동사니 재료를 팔고, 나은 상점 장비를 산다(남길 돈 위에서만). */
    function tradeGear() {
        buildActions().openShop();
        if (state.gameState !== GS.SHOP) return;
        run.economy.shopVisits += 1;
        sellForRoom();
        const loc = state.player.loc;
        for (const type of GEAR_TYPES) {
            let best = null;
            for (const item of getShopCatalog(loc)) {
                if (item.type !== type) continue;
                const decision = getEquipmentDecision(state.player, item);
                const price = getShopBuyPrice(loc, item.price || 0);
                if (!decision?.equipable || decision.score <= 0) continue;
                if ((Number(state.player.gold) || 0) - price < economyReserve()) continue;
                if (!best || decision.score > best.score) best = { item, score: decision.score };
            }
            if (!best) continue;
            const before = state.player;
            buildActions().market('buy', best.item, 'stock');
            if (state.player === before) continue;
            run.economy.gearBought += 1;
            const bought = pickBestEquippable(state.player, type, { upgradesOnly: true });
            if (bought) buildActions().useItem(bought);
        }
        if (economy === 'materials') buyMaterialsAndEnhance();
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
    }

    /** 상점에서 쓰지 않을 장비 · 잡동사니 재료를 판다(경제 정책 · 가방 여유 정책 공용 — 상점 화면이 열려 있어야 한다). */
    function sellForRoom() {
        const sold = () => { if (run.economy) run.economy.sold += 1; };
        // 지금 낄 수 없어도 나중에 나아질 장비(레벨 · 직업 제한)는 남긴다 — `tidy`는 같은 이름을 한 벌만.
        const keptFuture = new Set();
        for (const item of [...(state.player.inv || [])]) {
            if (!GEAR_TYPES.includes(item.type)) continue;
            const decision = getEquipmentDecision(state.player, item);
            if (decision && !decision.equipable && decision.score > 0 && !(tidyBag && keptFuture.has(item.name))) {
                keptFuture.add(item.name);
                continue;
            }
            const before = state.player;
            buildActions().market('sell', item);
            if (state.player !== before) sold();
        }
        buildActions().autoSell();
        // 가방이 거의 차면 강화 재료가 아닌 재료를 싼 것부터 판다 — 살 자리를 남긴다.
        const roomFloor = getInventoryCapacity(state.player) - ECONOMY_FREE_BAG_SLOTS;
        const surplus = (state.player.inv || [])
            .filter((item) => item.type === 'mat' && item.name !== CONSTANTS.ENHANCE_MATERIAL_NAME)
            .sort((a, b) => (a.price || 0) - (b.price || 0));
        for (const item of surplus) {
            if ((state.player.inv || []).length <= roomFloor) break;
            const before = state.player;
            buildActions().market('sell', item);
            if (state.player !== before) sold();
        }
        if (tidyBag) sellSurplusConsumables(sold);
    }

    /** 가방 정리(`tidy`) — 소모품을 종류마다 효과가 큰 것부터 `TIDY_KEEP_CONSUMABLES`개만 남기고 판다. */
    function sellSurplusConsumables(sold) {
        for (const [type, keep] of Object.entries(TIDY_KEEP_CONSUMABLES)) {
            const surplus = (state.player.inv || [])
                .filter((item) => item.type === type)
                .sort((a, b) => (Number(b.val) || 0) - (Number(a.val) || 0) || (Number(b.price) || 0) - (Number(a.price) || 0))
                .slice(keep);
            for (const item of surplus) {
                const before = state.player;
                buildActions().market('sell', item);
                if (state.player !== before) sold();
            }
        }
    }

    /** 상점의 강화 재료(E9) — 가장 낮게 강화된 장비의 다음 단계에 모자란 재료를 사서 강화한다(남길 돈 위에서만). */
    function buyMaterialsAndEnhance() {
        for (let guard = 0; guard < 60; guard += 1) {
            const p = state.player;
            const target = ENHANCE_SLOTS
                .map((slot) => ({ slot, item: p.equip?.[slot] }))
                .filter(({ item }) => item?.id && (item.enhance || 0) < BALANCE.ENHANCE_MAX)
                .sort((a, b) => (a.item.enhance || 0) - (b.item.enhance || 0))[0];
            if (!target) return;
            const gold = Number(p.gold) || 0;
            const preview = getEnhancePreview(target.item, gold, p.inv || [], target.slot);
            if (!preview?.requirement) return;
            if (getEnhanceMaterialCount(p.inv || []) >= preview.requirement.materials) {
                if (gold - preview.requirement.gold < economyReserve()) return;
                if (!tryEnhance(target.item, target.slot)) return;
                continue;
            }
            const offer = getEnhanceMaterialOffer(p);
            if (!offer || gold - offer.price - preview.requirement.gold < economyReserve()) return;
            const before = state.player;
            buildActions().market('buy', offer.item, ENHANCE_MATERIAL_SHOP_SOURCE);
            if (state.player === before) return;
            run.economy.materialBought += 1;
        }
    }

    /** 나아지는 교체에서 내려놓을 유물 — `isRelicReplacementUpgrade`와 같은 기준(조합 수가 늘거나, 같으면 등급이 오른다). */
    function pickRelicToRelease(card, owned) {
        const rankOf = (relic) => RARITY_ORDER.indexOf(relic.rarity ?? 'common');
        const combosBefore = getActiveRelicSynergies(owned).length;
        let best = null;
        owned.forEach((released, index) => {
            if (released.borrowed) return;
            const combosAfter = getActiveRelicSynergies(owned.map((relic, i) => (i === index ? card : relic))).length;
            const better = combosAfter > combosBefore || (combosAfter === combosBefore && rankOf(card) > rankOf(released));
            if (!better) return;
            const score = combosAfter * 10 - rankOf(released);
            if (!best || score > best.score) best = { relic: released, score };
        });
        return best?.relic ?? null;
    }


    /** 큰 순간의 셈 — 각 항목이 늘면 그 종류의 순간이다(사망 · 계승으로 줄어든 뒤 다시 늘어도 순간이다). */
    function momentCounts(p) {
        const done = claimed();
        const chain = Object.entries(p.eventChainProgress || {}).reduce((sum, [, value]) => sum + (typeof value === 'number' ? value : 0), 0);
        const hunt = Object.values(p.huntContracts || {}).reduce((sum, entry) => sum + (Number(entry?.stage) || 0) + 10 * ((Number(entry?.round) || 1) - 1), 0);
        return {
            story: STORY_QUEST_IDS.filter((id) => done.has(String(id))).length,
            chain,
            job: p.job,
            relicOffer: Array.isArray(state.pendingRelics) && state.pendingRelics.length > 0 ? 1 : 0,
            signature: countDiscoveredSignatures(p),
            areaBoss: Object.values(p.stats?.areaBossDefeated || {}).filter(Boolean).length,
            merchant: p.merchantVisit ? `${p.merchantVisit.loc}|${(p.merchantVisit.stock || []).map((offer) => offer.name).join(',')}` : '',
            region: (p.stats?.visitedMaps || []).length,
            hunt,
            bag: Number(p.bagTier) || 0,
        };
    }

    function detectMoments(p) {
        const now = momentCounts(p);
        const before = lastMoments;
        lastMoments = now;
        if (!before || !run) return;
        const at = Number((hours() - run.startHours).toFixed(3));
        // 사망하면 여정이 처음부터라 이야기 · 지역 · 체인 · 의뢰를 다시 얻는다 — 회차 안 최고치를 넘을 때만 새 순간이다.
        const chainBest = run.chainBest || (run.chainBest = {});
        for (const [chainId, value] of Object.entries(p.eventChainProgress || {})) {
            if (typeof value === 'number' && value > (chainBest[chainId] ?? 0)) chainBest[chainId] = value;
        }
        const best = run.momentBest || (run.momentBest = {});
        for (const kind of ['story', 'chain', 'signature', 'areaBoss', 'region', 'hunt', 'bag']) {
            if (now[kind] > before[kind] && now[kind] > (best[kind] ?? 0)) run.moments.push([at, kind]);
            best[kind] = Math.max(best[kind] ?? 0, now[kind]);
        }
        const jobs = run.momentJobs || (run.momentJobs = new Set());
        if (now.job !== before.job && now.job !== '모험가' && !jobs.has(now.job)) { jobs.add(now.job); run.moments.push([at, 'job']); }
        if (now.relicOffer && !before.relicOffer) run.moments.push([at, 'relic']);
        if (now.merchant && now.merchant !== before.merchant) run.moments.push([at, 'merchant']);
        // 숨은 보스 처치 — 전투가 승리로 끝난 차례(살아서 전투를 벗어났고 마지막 적이 숨은 보스).
        if (lastGameState === GS.COMBAT && state.gameState !== GS.COMBAT && state.gameState !== GS.DEAD
            && HIDDEN_BOSS_NAMES.has(lastCombatSnapshot?.enemy?.baseName)) run.moments.push([at, 'hiddenBoss']);
    }

    /** '물약 없이' 회차에는 회복 · 보조 아이템을 쓸 수 없다(`consumableEffect`가 거부한다). */
    function potionsAllowed() {
        // B5: 장 보스 규칙 '꺼지지 않는 불'로 막힌 소모품은 쓰지 않는다(화면이 거부 줄을 보이는 것과 같다).
        return !hasChallengeModifier(state.player, 'noPotion') && !isRuleItemSealed(state.enemy);
    }

    /** 지금 받을 수 있는데 아직 받지 않은 이야기 장(선행 수령 · 수락 레벨). */
    function nextStoryQuest(p) {
        const done = claimed();
        const active = new Set((p.quests || []).map((entry) => String(entry.id)));
        const level = Number(p.level) || 1;
        return QUESTS.find((quest) => isMainStoryQuest(quest)
            && !done.has(String(quest.id)) && !active.has(String(quest.id))
            && level >= (quest.minLv || 1)
            && (quest.prerequisiteQuestId == null || done.has(String(quest.prerequisiteQuestId)))) || null;
    }

    function chooseTargetMap(p) {
        const level = Number(p.level) || 1;
        // 이동은 지역의 선언 레벨로 막힌다(`getMapAccess`) — 경로 게이트와 둘 다 넘어야 걸어 들어간다.
        const reachable = (name) => (ROUTE_GATES.get(name) ?? Infinity) <= level && mapLevel(name) <= level;
        // 이야기 임무의 목표 지역이 먼저다 — 받은 순서대로. 본편 장은 그 장의 지역, 곁가지 이야기를 여는 임무(v3)는 그 이야기가
        //   시작되는 지역이다(여는 임무의 목표가 그 지역에서 진행된다 — tests/story-quest-opening-contract). 이미 연 이야기면 아니다.
        for (const questState of p.quests || []) {
            const quest = QUESTS.find((entry) => entry.id === questState.id);
            if (!quest || Number(questState.progress) >= Number(quest.goal)) continue;
            const opening = STORY_OPENINGS.get(quest.id);
            const target = isMainStoryQuest(quest)
                ? quest.location
                : opening && !p.eventChainProgress?.[opening.chainId] ? opening.loc : null;
            if (target && reachable(target)) return target;
        }
        // 그 밖에는 걸어서 들어갈 수 있는 가장 높은 사냥 지역.
        let best = null;
        for (const name of Object.keys(DB.MAPS)) {
            if (!isHuntMap(name) || !reachable(name) || mapLevel(name) > level) continue;
            if (!best || mapLevel(name) > mapLevel(best)) best = name;
        }
        return best;
    }

    /** 지금 레벨로 걸을 수 있는 길(출구 · 지역 선언 레벨 · 계절 지역 제외)만 따르는 최단 경로. */
    function walkPath(from, accept) {
        const level = Number(state.player.level) || 1;
        const prev = new Map([[from, null]]);
        const queue = [from];
        while (queue.length) {
            const here = queue.shift();
            if (here !== from && accept(here)) {
                const path = [here];
                for (let at = prev.get(here); at; at = prev.get(at)) path.unshift(at);
                return path;
            }
            for (const next of DB.MAPS[here]?.exits || []) {
                const map = DB.MAPS[next];
                if (!map || prev.has(next) || map.seasonOnly || mapLevel(next) > level) continue;
                prev.set(next, here);
                queue.push(next);
            }
        }
        return [];
    }

    function nearestSafeMap(from) {
        const path = walkPath(from, (name) => DB.MAPS[name]?.type === 'safe');
        return path.length ? path[path.length - 1] : null;
    }

    function stepToward(target) {
        const path = walkPath(state.player.loc, (name) => name === target);
        const next = Array.isArray(path) && path.length > 1 ? path[1] : null;
        if (!next) return false;
        buildActions().move(next);
        return true;
    }
};
