/**
 * Game Action Type Constants
 * 모든 reducer action type을 상수로 관리하여 오타를 방지합니다.
 *
 * 2026-09 Wave 7 Y2: `AT` 바로 옆에 `ActionPayloadMap`(AT 키 → payload 타입)을 두고
 * 거기서 `GameAction` 판별 유니온을 도출한다. 아래 import는 전부 `import type`이라
 * 런타임 의존(순환 포함)이 생기지 않는다 — `gameReducer.ts`에서 import 하지 않는 것이
 * 이 파일의 유일한 제약이다(`GameState`는 gameReducer 소유).
 */
import type { Item, Monster, Player, PostCombatResult, Relic } from '../types';
import type { DailyProtocol, DailyProtocolMissionType } from '../types/player.js';
import type { GameEvent, LeaderboardEntry, LiveConfig, LogEntry } from '../types/session.js';
import type { GraveEntry } from '../utils/graveUtils.js';
import type { buildRunSummary } from '../utils/gameUtils.js';
import type { DeathLoreView } from '../utils/deathLore.js';
import type { DailyTrialSave } from './dailyTrial';
import type { GameMode } from './gameStates';
import type { DuelFoe } from '../types/duel';
import type { FieldMapTrait, FieldPending, FieldSummitChoice } from '../types/fieldMap';
import type { ClimbBlessingId } from '../data/climbBlessings';
import type { TownMealId } from '../data/townLife';

export type UseCombatItemPayload = {
    itemId: string;
    expectedTurn: number;
    seed: number;
    now: number;
};

export type AscendPayload = {
    expectedPrestigeRank: number;
    sourceReceiptKey: string | null;
    /** 2026-10 Wave 58: 계승 화면에서 고른 새 여정의 도전 조건(리듀서가 다시 거른다). 없으면 없음. */
    challengeModifiers?: string[];
    /** 2026-10 Wave 58: 새 여정의 첫 유물 선택지를 뽑는 난수 씨앗(리듀서는 순수해야 한다). 없으면 0. */
    seed?: number;
    /** 2026-10 Wave 91: 새 단계의 선택형 회차 규칙(무거운 셋)을 거절한다. 강제 규칙에는 효과가 없다. */
    declineRule?: boolean;
    /** 2026-10 Wave 94: 계승 화면의 패에서 고른 회차 규칙 id. 패 밖이거나 없으면 패에서 가장 가벼운 카드. */
    ruleId?: string;
};

export interface ResolveBoundedEncounterChoicePayload {
    encounterId: string;
    choiceId: string;
    expeditionId: string;
    occurrenceSequence: number;
}

export interface ResolveChainGoldChoicePayload {
    chainId: string;
    step: number;
    choiceIndex: number;
    /** Wave 61: 지불이 일일 '골드 소비'를 채울 때 유물 파편 변환 판정에 쓰는 난수(0 이상 1 미만, 선택). */
    relicRoll?: number;
}

export interface DeferChainEventPayload {
    chainId: string;
    step: number;
    choiceIndex: number;
    expectedExploreCount: number;
}

export interface ResolveFallbackEventTransactionPayload {
    transactionId: string;
    choiceIndex: number;
    /**
     * 2026-10 Wave 62 C18: 내기 거래(원장 `chance`)의 승패 난수 [0, 1) — 훅이 굴려 넘긴다(리듀서는 난수를 부르지 않는다).
     * 내기 거래에만 있고, 내기가 아닌 거래에는 없다(있거나 없으면 리듀서가 동일 참조로 거부한다).
     */
    roll?: number;
}

/** 2026-09 N1b — 플레이어 호출 정찰의 단일 전이 페이로드 (비용·게이지·카드 개방). */
export interface ResolveScoutPayload {
    seed: number;
    now: number;
}

/**
 * 2026-09 Wave 19 K1 — AI 이벤트 응답 1건의 정산 페이로드.
 * `event`가 있으면 카드를 열고, `null`이면 조용히 idle로 돌아간다(폴백도 못 고른 경우 ·
 * `generateEvent`가 reject한 경우). **늦게 도착한 응답을 버리는 판정은 리듀서가 한다** —
 * 페이로드에는 "무엇을 받았는가"만 있고 "지금 반영해도 되는가"는 상태가 답한다.
 */
export interface ResolveAiEventPayload {
    event: GameEvent | null;
}

export const AT = Object.freeze({
    // Boot / Auth
    SET_BOOT_STAGE: 'SET_BOOT_STAGE',
    SET_UID: 'SET_UID',

    // Data Loading
    LOAD_DATA: 'LOAD_DATA',
    RESET_GAME: 'RESET_GAME',

    // Live State
    SET_LIVE_CONFIG: 'SET_LIVE_CONFIG',
    SET_LEADERBOARD: 'SET_LEADERBOARD',

    // Game Flow
    SET_GAME_STATE: 'SET_GAME_STATE',
    SET_SYNC_STATUS: 'SET_SYNC_STATUS',

    // Entities
    SET_PLAYER: 'SET_PLAYER',
    ACCEPT_QUEST: 'ACCEPT_QUEST',
    ABANDON_QUEST: 'ABANDON_QUEST',
    REQUEST_BOUNTY: 'REQUEST_BOUNTY',
    UPDATE_EXPEDITION_FOCUS_QUEST: 'UPDATE_EXPEDITION_FOCUS_QUEST',
    SET_ENEMY: 'SET_ENEMY',
    SET_EVENT: 'SET_EVENT',
    // 2026-10 통합 감사(town-nav UX-09): 선택 없이 이벤트를 떠난다 — 지나친 이벤트를 기록에 한 줄 남기고 대기로 돌아간다.
    LEAVE_EVENT: 'LEAVE_EVENT',
    SET_GRAVE: 'SET_GRAVE',

    // UI
    SET_AI_THINKING: 'SET_AI_THINKING',
    SET_VISUAL_EFFECT: 'SET_VISUAL_EFFECT',
    SET_SIDE_TAB: 'SET_SIDE_TAB',
    SET_SHOP_ITEMS: 'SET_SHOP_ITEMS',
    SET_EXPEDITION_DEBRIEF_OPEN: 'SET_EXPEDITION_DEBRIEF_OPEN',
    RECORD_RETURN_SUPPLY_REWARD: 'RECORD_RETURN_SUPPLY_REWARD',
    CLEAR_ECONOMY_RECEIPT: 'CLEAR_ECONOMY_RECEIPT',

    // Logs
    ADD_LOG: 'ADD_LOG',
    UPDATE_LOG: 'UPDATE_LOG',

    // Feature Additions
    SET_QUICK_SLOT: 'SET_QUICK_SLOT',
    SET_POST_COMBAT_RESULT: 'SET_POST_COMBAT_RESULT',
    USE_INVENTORY_ITEM: 'USE_INVENTORY_ITEM',
    BUY_SHOP_ITEM: 'BUY_SHOP_ITEM',
    SELL_INVENTORY_ITEM: 'SELL_INVENTORY_ITEM',
    CRAFT_RECIPE: 'CRAFT_RECIPE',
    CRAFT_BAG: 'CRAFT_BAG',
    SYNTHESIZE_ITEMS: 'SYNTHESIZE_ITEMS',
    AUTO_SELL_MATERIALS: 'AUTO_SELL_MATERIALS',
    // 2026-11 재미 분석 G4: 쓰지 않는 장비 한 번에 팔기 — 화면이 본 id 중 판매 순간에도 대상인 것만 판다.
    SELL_UNUSED_EQUIPMENT: 'SELL_UNUSED_EQUIPMENT',
    // 2026-10 Wave 75: 떠돌이 행상인 — 만남 카드에서 상점을 열고(사고팔기) 떠나면 만남이 끝난다.
    OPEN_MERCHANT_SHOP: 'OPEN_MERCHANT_SHOP',
    LEAVE_MERCHANT: 'LEAVE_MERCHANT',
    PURCHASE_PREMIUM_OFFER: 'PURCHASE_PREMIUM_OFFER',
    USE_COMBAT_ITEM: 'USE_COMBAT_ITEM',
    RESOLVE_COMBAT_ACTION: 'RESOLVE_COMBAT_ACTION',
    RESOLVE_BOUNDED_ENCOUNTER_CHOICE: 'RESOLVE_BOUNDED_ENCOUNTER_CHOICE',
    RESOLVE_CHAIN_GOLD_CHOICE: 'RESOLVE_CHAIN_GOLD_CHOICE',
    DEFER_CHAIN_EVENT: 'DEFER_CHAIN_EVENT',
    RESOLVE_FALLBACK_EVENT_TRANSACTION: 'RESOLVE_FALLBACK_EVENT_TRANSACTION',
    // 2026-09 N1b — 정찰 1회를 단일 reducer 전이로 해소 (연타 이중 과금 차단)
    RESOLVE_SCOUT: 'RESOLVE_SCOUT',
    // 2026-09 Wave 19 K1 — AI 이벤트 준비 → 정산 2전이. 훅이 EVENT를 먼저 세우고
    //   응답을 기다리던 구조를 대체한다(준비 중은 EVENT_PENDING이고, 응답의 반영
    //   권한은 리듀서 하나에 있다 — 늦게 도착한 응답은 상태 검사로 버려진다).
    BEGIN_AI_EVENT: 'BEGIN_AI_EVENT',
    RESOLVE_AI_EVENT: 'RESOLVE_AI_EVENT',
    // 2026-11 지역 지도 걷기(docs/OVERWORLD_WALK_DESIGN_2026-11.md) — 지도 만들기 · 한 걸음 · 처리할 일 지우기 · 자동 탐험 시작.
    FIELD_ENTER: 'FIELD_ENTER',
    FIELD_STEP: 'FIELD_STEP',
    FIELD_CLEAR_PENDING: 'FIELD_CLEAR_PENDING',
    FIELD_AUTO_START: 'FIELD_AUTO_START',
    // 2026-11 지도 갈래 — 클리어한 지역의 새 지도 성격 고르기(`systems/fieldTrait.ts`).
    FIELD_CHOOSE_TRAIT: 'FIELD_CHOOSE_TRAIT',
    // 2026-12 노드 지도의 꼭대기 마당 — 출구 · 보스 문 · 다시 오르기(`systems/fieldNodeState.ts`, 설정으로만 켠다).
    FIELD_SUMMIT: 'FIELD_SUMMIT',
    // 2026-12-28 숲 조각(docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md) — 제단의 축복 고르기 · 걸으며 베기.
    FIELD_CHOOSE_BLESSING: 'FIELD_CHOOSE_BLESSING',
    FIELD_SLASH: 'FIELD_SLASH',
    // 2026-12-30 다른 차원의 묘비 앞의 기도 — 닫기 · 보상 · 회복을 한 번에(`systems/gravePrayer.ts`)
    PRAY_DIMENSION_GRAVE: 'PRAY_DIMENSION_GRAVE',
    // 2026-12-29 여관의 한 끼(docs/design/overhaul-2026-12/LIVING_LOOP_SPEC.md §3)
    CHOOSE_TOWN_MEAL: 'CHOOSE_TOWN_MEAL',
    /** 광장에서 함께 걸을 길동무를 고른다(`null`이면 모두 두고 간다) */
    CHOOSE_COMPANION: 'CHOOSE_COMPANION',
    /** 길동무가 연 샛길 끝의 것을 찾는다 */
    FIELD_OPEN_CACHE: 'FIELD_OPEN_CACHE',
    FIELD_TURN_SLUICE: 'FIELD_TURN_SLUICE',

    // v4.0 — Relic / Prestige / Title / Daily
    SET_PENDING_RELICS: 'SET_PENDING_RELICS',
    ADD_RELIC: 'ADD_RELIC',
    // 2026-09 Wave 27 N2 (D3): 보유 상한에서 제안 유물을 보유 유물 하나와 맞바꾼다.
    REPLACE_RELIC: 'REPLACE_RELIC',
    DECLINE_RELIC: 'DECLINE_RELIC',
    // 2026-11 H3: 장 경계 3택 — 받을 권리 · 패 · 효과는 `utils/chapterPick.ts`, 검증은 리듀서가 소유한다.
    CLAIM_CHAPTER_PICK: 'CLAIM_CHAPTER_PICK',
    ASCEND: 'ASCEND',
    // 2026-09 Wave 28 (D6): 계승 제안 미루기 / 미룬 계승 다시 열기 — 둘 다 게이트는 리듀서가 소유한다.
    DEFER_ASCENSION: 'DEFER_ASCENSION',
    REOPEN_ASCENSION: 'REOPEN_ASCENSION',
    // 2026-10 Wave 95: 계승 화면의 회차 규칙 패 다시 뽑기 — 횟수 · 허용은 리듀서가 소유한다(리로드로 되돌릴 수 없다).
    REROLL_ASCENSION_RULE_OFFER: 'REROLL_ASCENSION_RULE_OFFER',
    UNLOCK_TITLES: 'UNLOCK_TITLES',
    // 2026-09 Wave 30: 칭호 전환은 유효 최대치를 바꾸므로 클램프를 소유한 리듀서 전이다.
    SET_ACTIVE_TITLE: 'SET_ACTIVE_TITLE',
    SET_DAILY_PROTOCOL: 'SET_DAILY_PROTOCOL',
    UPDATE_DAILY_PROTOCOL: 'UPDATE_DAILY_PROTOCOL',

    // v5.0
    SET_RUN_SUMMARY: 'SET_RUN_SUMMARY',

    // v4.2 — Season Pass
    ADD_SEASON_XP: 'ADD_SEASON_XP',
    CLAIM_QUEST_REWARD: 'CLAIM_QUEST_REWARD',
    CLAIM_ACHIEVEMENT_REWARD: 'CLAIM_ACHIEVEMENT_REWARD',
    CLAIM_SEASON_REWARD: 'CLAIM_SEASON_REWARD',
    CLAIM_CODEX_REWARD: 'CLAIM_CODEX_REWARD',

    // v4.3 — Enhancement + Weekly + Challenge + Skill Branch
    ENHANCE_ITEM: 'ENHANCE_ITEM',
    CLAIM_WEEKLY_MISSION: 'CLAIM_WEEKLY_MISSION',
    UPDATE_WEEKLY_PROTOCOL: 'UPDATE_WEEKLY_PROTOCOL',
    CHOOSE_SKILL_BRANCH: 'CHOOSE_SKILL_BRANCH',

    // v5.0 — 내러티브 이벤트 체인
    UPDATE_EVENT_CHAIN: 'UPDATE_EVENT_CHAIN',

    // 2026-07 — 에테르 거울 (에센스 소비 영구 업그레이드 트리)
    PURCHASE_MIRROR_NODE: 'PURCHASE_MIRROR_NODE',

    // 2026-11 오늘의 시련 — 본편을 통째로 보관하고 시작 · 나가기(결과 화면) · 끝(본편 복원). 격리 규칙은 `reducers/dailyTrial.ts`.
    BEGIN_DAILY_TRIAL: 'BEGIN_DAILY_TRIAL',
    ABANDON_DAILY_TRIAL: 'ABANDON_DAILY_TRIAL',
    END_DAILY_TRIAL: 'END_DAILY_TRIAL',
    // 2026-12-31 비무: 시작과 끝만 본편을 바꿔 낀다(`reducers/duel.ts`)
    BEGIN_DUEL: 'BEGIN_DUEL',
    END_DUEL: 'END_DUEL',
} as const);

// cycle 301: ActionType type alias 제거 — 외부 import 0건. AT const literal types로 충분.

// cycle 210: dead duplicate GS / GameStateValue export 제거 — gameStates.ts의 GS export가
//   유일한 정식 source. src/ 전체에서 GS는 항상 './reducers/gameStates'로부터 import.
//   actionTypes.ts의 GS는 분리 후 정리되지 않은 잔해. cycle 195/206/207 dead cleanup 패턴.

// ─────────────────────────────────────────────────────────────────────────────
// 2026-09 Wave 7 Y2 — action payload 판별 유니온
//
// `ActionPayloadMap`이 "AT 키 → payload 타입"의 단일 원천이고, `GameAction`은 여기서
// 기계적으로 도출된다. 따라서 (a) 핸들러는 `action.payload`를 캐스트 없이 좁혀진 타입으로
// 받고, (b) 모든 `dispatch({ type: AT.X, payload })` 호출부가 이 맵에 대해 컴파일 검증된다.
//
// 슬라이스 규칙(계획서 §11): **핸들러와 모든 dispatch 호출부에서 모양을 확인한 키만**
// 실타입으로 넣는다. 이번 패스에서 닫지 못한 키도 유니온이 AT 63종을 전부 덮도록
// 맵에는 남긴다 — 빠뜨리면 그 키의 dispatch payload가 `never`로 떨어져 통합이 막힌다.
// ─────────────────────────────────────────────────────────────────────────────

/** `SET_PLAYER`/`LOAD_DATA`가 넘기는 부분 갱신 — reducer가 `{...state.player, ...patch}`로 병합한다. */
export type PlayerPatch = Partial<Player>;

/**
 * 런 요약(`state.runSummary`) — 생산자 `gameUtils.buildRunSummary`가 곧 정의다.
 * `deathLore`(2026-11 B6)는 패배 전이(`settleNonVictory`)가 덧붙이는 이번 사망의 증언이고 저장되지 않는다.
 */
export type RunSummary = ReturnType<typeof buildRunSummary> & { deathLore?: DeathLoreView | null };

/** `LOAD_DATA` — 클라우드/로컬 스냅샷을 `migrateData()`로 정규화한 결과(+ QA 시드). */
export interface LoadDataPayload {
    player: PlayerPatch;
    /**
     * 2026-09 Wave 20 L1: 여기만 `string`으로 남는다 — 이 값은 `migrateData`를 거친
     * `JSON.parse` 결과(localStorage/Firestore)라 **신뢰 밖**이다. `GameMode`로
     * 선언하면 캐스트 없는 거짓말이 되고, 손상된 세이브의 `'formation'`이 유니온으로
     * 흘러 `restorableMode`의 `never`가 런타임에 거짓이 된다.
     * 좁히기는 `LOAD_DATA` 핸들러가 `isGameMode`로 한다.
     */
    gameState?: string;
    enemy?: Monster | null;
    grave?: GraveEntry | GraveEntry[] | null;
    currentEvent?: GameEvent | null;
    quickSlots?: Array<Item | null> | null;
    /** 2026-09 Wave 34: 저장된 유물 제안. `LOAD_DATA`가 `restorePendingRelics`로 다시 좁힌다(신뢰 밖 입력). */
    pendingRelics?: unknown;
    /** Firestore Timestamp(`toMillis()`) 또는 ms 숫자. */
    lastActive?: number | { toMillis?: () => number } | null;
}

/** `RESOLVE_COMBAT_ACTION` — 공격/기술/도주/막기/손 내밀기 1턴 (`systems/combatActionTurn.ts`). 막기는 숲 조각 싸움에서만 받는다. */
export interface ResolveCombatActionPayload {
    kind: 'attack' | 'skill' | 'escape' | 'guard' | 'reach';
    /** 맞춰 막기(고요한 숲) — 막기에서만 읽고, 고리가 뜨지 않는 차례면 턴 해석기가 버린다 */
    timing?: 'slip' | 'clean';
    expectedTurn: number;
    seed: number;
    now: number;
}

/** `UPDATE_DAILY_PROTOCOL` — 일일 임무 진척 1건. `itemRng`는 결정론 테스트 전용 주입구. */
export interface UpdateDailyProtocolPayload {
    type: DailyProtocolMissionType;
    amount?: number;
    relicRoll?: number;
    now?: number;
    logSeed?: number;
    itemRng?: () => number;
}

/** `UPDATE_WEEKLY_PROTOCOL` — 주간 임무 진척 1건. */
export interface UpdateWeeklyProtocolPayload {
    type: 'kills' | 'explores' | 'bossKills';
    now?: number;
}

/** `BUY_SHOP_ITEM` — UI는 선택 대상과 스냅샷만 넘기고 가격/지급은 reducer가 확정한다. */
export interface BuyShopItemPayload {
    source: string;
    itemName: string;
    /** `Player['gold']`와 같은 스냅샷 — reducer가 `state.player.gold !== expectedGold`로 그대로 비교한다. */
    expectedGold: Player['gold'];
    expectedInventorySize: number;
    relicRoll?: number;
}

/** `CRAFT_BAG` — 만들 가방 단계와 소비할 재료 인스턴스 id(2026-09 Wave 33). 단계는 지금 단계 + 1이어야 한다. */
export interface CraftBagPayload {
    tier: number;
    inputIds: string[];
    relicRoll?: number;
}

/** `CRAFT_RECIPE` — 소비할 재료 인스턴스 id까지 호출부가 확정해 넘긴다. */
export interface CraftRecipePayload {
    recipeId: string;
    inputIds: string[];
    relicRoll?: number;
}

/** `SYNTHESIZE_ITEMS` — 합성 롤은 호출부 seed, 판정은 reducer. */
export interface SynthesizeItemsPayload {
    itemIds: string[];
    useProtect: boolean;
    successRoll: number;
    outputRoll: number;
    relicRoll?: number;
}

/** `ENHANCE_ITEM` — expected* 는 rapid tap 재생(replay) 거부용 스냅샷. */
export interface EnhanceItemPayload {
    itemId: string;
    /** `equipmentUtils.getEquipmentIdentity`의 반환형 — 식별 불가 장비는 null이다. */
    expectedItemIdentity: string | null;
    expectedLevel: number;
    expectedGold: number;
    roll: number;
    relicRoll?: number;
    /**
     * 고른 강화 갈래(2026-11 H6) — 이번 강화로 닿는 갈래 단계(앞서 건너뛴 단계 포함)마다 하나, 순서대로.
     * 골라야 할 갈래가 있는데 없거나 맞지 않으면 리듀서가 아무것도 쓰지 않고 거부한다(`resolveEnhanceBranchChoices`).
     */
    branches?: readonly string[];
}

/** `PURCHASE_PREMIUM_OFFER` — 프리미엄 상점 1건. */
export interface PurchasePremiumOfferPayload {
    offerId: string;
    expectedCurrency: number;
}

/** `PURCHASE_MIRROR_NODE` — 에테르 거울 노드 1단계. */
export interface PurchaseMirrorNodePayload {
    nodeId: string;
    expectedEssence: number;
    expectedLevel: number;
}

/** `BEGIN_DAILY_TRIAL` — 날짜는 `now`에서 나온다. `saved`는 시련 칸(`platform/dailyTrialStorage.ts`)에서 읽은 멈춘 판이다. */
export interface BeginDailyTrialPayload {
    now: number;
    saved?: DailyTrialSave | null;
}

/** 퀘스트/업적 id는 카탈로그(숫자)와 런타임 생성(현상수배 문자열)이 섞인다. */
export type QuestId = string | number;

/** AT 키 → payload 타입. `undefined`는 "payload 없는 액션"을 뜻한다. */
export interface ActionPayloadMap {
    // ── Boot / Auth ──────────────────────────────────────────────────────
    [AT.SET_BOOT_STAGE]: string;
    [AT.SET_UID]: string | null;

    // ── Data Loading ─────────────────────────────────────────────────────
    [AT.LOAD_DATA]: LoadDataPayload;
    [AT.RESET_GAME]: undefined;

    // ── Live State ───────────────────────────────────────────────────────
    [AT.SET_LIVE_CONFIG]: Partial<LiveConfig>;
    [AT.SET_LEADERBOARD]: LeaderboardEntry[];

    // ── Game Flow ────────────────────────────────────────────────────────
    [AT.SET_GAME_STATE]: GameMode;
    [AT.SET_SYNC_STATUS]: string;

    // ── Entities ─────────────────────────────────────────────────────────
    [AT.SET_PLAYER]: PlayerPatch | ((player: Player) => PlayerPatch);
    [AT.ACCEPT_QUEST]: { questId: QuestId };
    [AT.ABANDON_QUEST]: { questId: QuestId };
    [AT.REQUEST_BOUNTY]: { requestedAt: number; seed: number };
    [AT.UPDATE_EXPEDITION_FOCUS_QUEST]: { questId: QuestId; selected: boolean };
    [AT.SET_ENEMY]: Monster | null | ((enemy: Monster | null) => Monster | null);
    [AT.SET_EVENT]: GameEvent | null;
    [AT.LEAVE_EVENT]: undefined;
    [AT.SET_GRAVE]: GraveEntry | GraveEntry[] | null;

    // ── UI ───────────────────────────────────────────────────────────────
    [AT.SET_AI_THINKING]: boolean;
    [AT.SET_VISUAL_EFFECT]: string | null;
    [AT.SET_SIDE_TAB]: string;
    [AT.SET_SHOP_ITEMS]: Item[];
    [AT.SET_EXPEDITION_DEBRIEF_OPEN]: boolean;
    [AT.RECORD_RETURN_SUPPLY_REWARD]: { expeditionId: string };
    [AT.CLEAR_ECONOMY_RECEIPT]: undefined;

    // ── Logs ─────────────────────────────────────────────────────────────
    [AT.ADD_LOG]: LogEntry;
    [AT.UPDATE_LOG]: { id: string; log: LogEntry };

    // ── Feature Additions ────────────────────────────────────────────────
    [AT.SET_QUICK_SLOT]: { index: number; item: Item | null };
    // 2026-09 Wave 8 Z1: 생산자(combatVictory.ts) 리터럴에서 도출한 실제 계약으로 확정.
    //   카드(PostCombatCard) · 상태(GameState.postCombatResult) · 이 payload가 같은 타입이다.
    [AT.SET_POST_COMBAT_RESULT]: PostCombatResult | null;
    [AT.USE_INVENTORY_ITEM]: { itemId: string };
    [AT.BUY_SHOP_ITEM]: BuyShopItemPayload;
    [AT.SELL_INVENTORY_ITEM]: { itemId: string };
    [AT.CRAFT_RECIPE]: CraftRecipePayload;
    [AT.CRAFT_BAG]: CraftBagPayload;
    [AT.SYNTHESIZE_ITEMS]: SynthesizeItemsPayload;
    [AT.AUTO_SELL_MATERIALS]: undefined;
    [AT.SELL_UNUSED_EQUIPMENT]: { itemIds: string[] };
    [AT.OPEN_MERCHANT_SHOP]: undefined;
    [AT.LEAVE_MERCHANT]: undefined;
    [AT.PURCHASE_PREMIUM_OFFER]: PurchasePremiumOfferPayload;
    [AT.USE_COMBAT_ITEM]: UseCombatItemPayload;
    [AT.RESOLVE_COMBAT_ACTION]: ResolveCombatActionPayload;
    [AT.RESOLVE_BOUNDED_ENCOUNTER_CHOICE]: ResolveBoundedEncounterChoicePayload;
    [AT.RESOLVE_CHAIN_GOLD_CHOICE]: ResolveChainGoldChoicePayload;
    [AT.DEFER_CHAIN_EVENT]: DeferChainEventPayload;
    [AT.RESOLVE_FALLBACK_EVENT_TRANSACTION]: ResolveFallbackEventTransactionPayload;
    [AT.RESOLVE_SCOUT]: ResolveScoutPayload;
    [AT.BEGIN_AI_EVENT]: undefined;
    [AT.RESOLVE_AI_EVENT]: ResolveAiEventPayload;
    [AT.FIELD_ENTER]: undefined;
    /**
     * `nodeId`는 이어진 바로 위 층 노드다. `auto`면 자동 탐험의 걸음이다(미믹이 나오지 않는다). `now`는 상자 아이템 id · 기록의 시각.
     */
    [AT.FIELD_STEP]: { nodeId: number; auto?: boolean; now: number };
    /** 화면 쪽 훅이 처리를 시작한 일 — 지금 남은 일과 종류가 같을 때만 지운다. */
    [AT.FIELD_CLEAR_PENDING]: { kind: FieldPending['kind'] };
    [AT.FIELD_AUTO_START]: { now: number };
    /** `seq`는 화면이 본 지도 순번 — 그 사이 지도가 바뀌었으면 무시한다. 닫기는 `trait: 'plain'`. */
    [AT.FIELD_CHOOSE_TRAIT]: { seq: number; trait: FieldMapTrait; now: number };
    /** 노드 지도의 꼭대기 마당에서 고르기 — `seq`는 화면이 본 지도 순번(그 사이 지도가 바뀌었으면 무시한다). */
    [AT.FIELD_SUMMIT]: { seq: number; choice: FieldSummitChoice; now: number };
    /** 제단의 축복 하나를 고른다 — `null`은 지나치기다. 지금 보인 축복(`getAltarOffer`) 안의 것만 받는다. */
    [AT.FIELD_CHOOSE_BLESSING]: { blessingId: ClimbBlessingId | null; now: number };
    /** 열려 있는 다른 차원의 묘비 앞에서 기도한다 — 그 이벤트가 아니면 무시한다. `now`는 아이템 id · 기록의 시각. */
    [AT.PRAY_DIMENSION_GRAVE]: { now: number };
    /** 여관의 한 끼 하나를 고른다 — 여관이 지금 내는 것(`getMealMenu`)만 받는다. */
    [AT.CHOOSE_TOWN_MEAL]: { mealId: TownMealId; now: number };
    [AT.CHOOSE_COMPANION]: { name: string | null; now: number };
    [AT.FIELD_OPEN_CACHE]: { nodeId: number; now: number };
    [AT.FIELD_TURN_SLUICE]: { seq: number; now: number };
    /** 막 나타난 적을 걸으며 벤다 — 벨 수 있는 싸움인지는 리듀서가 정한다(`systems/sliceSlash.ts`). 아니면 싸움이 그대로 열린다. */
    [AT.FIELD_SLASH]: { seed: number; now: number; /** 자동 걷기 · 자동 탐험 — 안전한 싸움을 지도 위에서 끝낸다 */ auto?: boolean };

    // ── v4.0 — Relic / Prestige / Title / Daily ──────────────────────────
    [AT.SET_PENDING_RELICS]: Relic[] | null;
    [AT.ADD_RELIC]: Relic;
    /** `relicId`는 `pendingRelics`의 제안, `replaceRelicId`는 내려놓을 보유 유물 — 둘 다 id로만 보낸다. */
    [AT.REPLACE_RELIC]: { relicId: string; replaceRelicId: string };
    [AT.DECLINE_RELIC]: undefined;
    /** `cardId`는 패의 카드 id 또는 `'skip'`(넘기기) — 받을 권리가 없는 장 · 패 밖 카드는 동일 참조로 무시한다. */
    [AT.CLAIM_CHAPTER_PICK]: { chapter: number; cardId: string };
    [AT.ASCEND]: AscendPayload;
    [AT.DEFER_ASCENSION]: undefined;
    [AT.REOPEN_ASCENSION]: undefined;
    /** 화면이 본 다시 뽑기 횟수 — 다르면(연타 · 늦은 요청) 무시한다. */
    [AT.REROLL_ASCENSION_RULE_OFFER]: { expectedRerolls: number };
    [AT.UNLOCK_TITLES]: string[];
    [AT.SET_ACTIVE_TITLE]: string | null;
    [AT.SET_DAILY_PROTOCOL]: DailyProtocol | null;
    [AT.UPDATE_DAILY_PROTOCOL]: UpdateDailyProtocolPayload;

    // ── v5.0 ─────────────────────────────────────────────────────────────
    [AT.SET_RUN_SUMMARY]: RunSummary | null;

    // ── v4.2 — Season Pass ───────────────────────────────────────────────
    [AT.ADD_SEASON_XP]: number;
    [AT.CLAIM_QUEST_REWARD]: { questId: QuestId };
    // 업적 id는 카탈로그 전용(문자열) — 현상수배 같은 런타임 생성이 없다.
    [AT.CLAIM_ACHIEVEMENT_REWARD]: { achievementId: string };
    [AT.CLAIM_SEASON_REWARD]: { tier: number };
    [AT.CLAIM_CODEX_REWARD]: { milestoneId: string };

    // ── v4.3 — Enhancement + Weekly + Challenge + Skill Branch ───────────
    [AT.ENHANCE_ITEM]: EnhanceItemPayload;
    [AT.CLAIM_WEEKLY_MISSION]: { missionId: string };
    [AT.UPDATE_WEEKLY_PROTOCOL]: UpdateWeeklyProtocolPayload;
    [AT.CHOOSE_SKILL_BRANCH]: { skillName: string; choice: string };

    // ── v5.0 — 내러티브 이벤트 체인 ───────────────────────────────────────
    //   `step`은 다음 스텝 번호이거나, 실패 분기에서 'failed' 문자열이다.
    [AT.UPDATE_EVENT_CHAIN]: { chainId: string; step: number | 'failed' };

    // ── 2026-07 — 에테르 거울 ────────────────────────────────────────────
    [AT.PURCHASE_MIRROR_NODE]: PurchaseMirrorNodePayload;

    // ── 2026-11 — 오늘의 시련 ────────────────────────────────────────────
    [AT.BEGIN_DAILY_TRIAL]: BeginDailyTrialPayload;
    [AT.ABANDON_DAILY_TRIAL]: undefined;
    [AT.END_DAILY_TRIAL]: { now: number };
    [AT.BEGIN_DUEL]: { foe: DuelFoe; now: number };
    [AT.END_DUEL]: { now: number };
}

/** 모든 action type 리터럴의 유니온 — `AT`의 값 집합과 같다. */
export type ActionType = keyof ActionPayloadMap;

/**
 * reducer가 받는 action — `ActionPayloadMap`에서 도출한 판별 유니온.
 * payload 타입이 `undefined`인 키는 payload 자체를 생략한다.
 */
export type GameAction = {
    [K in ActionType]: ActionPayloadMap[K] extends undefined
        ? { type: K; payload?: undefined }
        : { type: K; payload: ActionPayloadMap[K] };
}[ActionType];

/** 특정 action type 하나로 좁힌 action 멤버 — 핸들러 시그니처에 쓴다. */
export type ActionOf<K extends ActionType> = Extract<GameAction, { type: K }>;

type AssertNever<T extends never> = T;

/**
 * 컴파일 가드 — `AT`에 키를 추가하고 `ActionPayloadMap`에 빠뜨리면 여기서 에러가 난다.
 * (맵에 없는 키는 dispatch payload가 `never`로 떨어져 조용히 호출부를 막는다.)
 */
export type ActionPayloadMapIsExhaustive =
    AssertNever<Exclude<(typeof AT)[keyof typeof AT], ActionType>>;
