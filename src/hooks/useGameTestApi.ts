import { useEffect, type RefObject } from 'react';
import { canEquip } from '../utils/equipmentValidation';
import { setDimensionGravePool } from '../platform/dimensionGravePool';
import { getGravePrayerReward, type GravePrayerTier } from '../systems/gravePrayer';
import { canMeetMerchantIn, shouldMeetMerchant } from '../utils/wanderingMerchant';
import { EVENT_CHAINS } from '../data/eventChains';
import type { useGameEngine } from './useGameEngine';
import type {
    ClassJourneyLedger,
    EndgameProgress,
    EquipSlots,
    GameEvent,
    Item,
    Monster,
    Player,
    PostCombatResult,
    Relic,
} from '../types/index.js';
import type { FullStats } from '../utils/statsCalculator';
import type { GraveEntry } from '../utils/graveUtils';
import type { RunSummary } from '../reducers/actionTypes';
import { BALANCE, CONSTANTS } from '../data/constants';
import { generateFieldRoad } from '../systems/fieldRoad';
import { planFieldLand, type FieldLandPlan } from '../systems/fieldLand';
import { planRustle, type RustleSpot } from '../systems/rustlingGrass';
import { planFieldSpurs } from '../systems/fieldSpur';
import type { FieldRoadSpur } from '../types/fieldRoad';
import type { LeaderboardEntry } from '../types/session';
import { createFieldMapState, isFieldMapRegion } from '../systems/fieldMapWalk';
import { getFieldNodeLayout } from '../systems/fieldNodeState';
import { isFieldDoorOpen } from '../systems/fieldDoor';
import { getFieldBiome } from '../systems/fieldBiome';
import { planClimb, getAltarOffer, getClimbPlan, type ClimbPlan } from '../systems/fieldClimb';
import { readClimbRecord } from '../systems/climbRecord';
import { getPackCompanions, isForestSliceActive } from '../systems/forestSlice';
import { getClimbSummary, type ClimbSummaryLine } from '../utils/climbSummary';
import { CLIMB_BLESSING_IDS, type ClimbBlessingId } from '../data/climbBlessings';
import type { ClimbRecord } from '../types/fieldMap';
import type { SlashSignal } from '../types/combatFeedback';
import { getLostGuest } from '../systems/townGuest';
import { buildFieldQaBelowNode, buildFieldQaBelowClimbNode, buildFieldQaBesideChestMap, buildFieldQaMimicMap, buildFieldQaClimbedSummit, buildFieldQaSummitMap, pickFieldQaBiomeRegion,
    pickFieldQaMimicRegion, pickFieldQaTraitRegion } from './fieldQaSeeds';
import { createDailyTrialField } from '../systems/dailyTrial';
import { getLevelExpRequirement } from '../systems/expCurve';
import { DB } from '../data/db';
import { DEATH_LORE } from '../data/deathLore';
import { DEATH_LORE_TOTAL } from '../utils/deathLore';
import { createChapterProgress, type ChapterRecap } from '../utils/chapterRecap';
import { BAG_RECIPES } from '../data/bagRecipes';
import { MIRROR_NODES } from '../data/mirror';
import { getInventoryCapacity } from '../utils/inventoryCapacity';
import { RELICS, RELIC_SYNERGIES } from '../data/relics';
import { TOWN_GUESTS, type TownGuestId } from '../data/townLife';
import { isSignatureItem } from '../data/signatureItems';
import { getPrestigeUnlocks } from '../systems/prestigeUnlocks';
import { GS } from '../reducers/gameStates';
import type { GameMode } from '../reducers/gameStates';
import { AT } from '../reducers/actionTypes';
import { INITIAL_STATE } from '../reducers/gameReducer';
import { getPerfSnapshot, markPerf } from '../utils/performanceMarks';
import { calculateFullStats } from '../utils/statsCalculator';
import {
    ASCENSION_JOURNEY_DEVICE_QA_SCENARIO,
    CRYSTAL_EXCHANGE_DEVICE_QA_SCENARIO,
    GRAVE_RECOVERY_DEVICE_QA_SCENARIO,
    getDeviceQaScenario,
    isMockRuntime,
    ITEM_INVESTMENT_DEVICE_QA_SCENARIO,
    MIRROR_JOURNEY_DEVICE_QA_SCENARIO,
    PROGRESSION_ACCEPTANCE_DEVICE_QA_SCENARIO,
    SYSTEM_SETTINGS_DEVICE_QA_SCENARIO,
    TRUE_ENDING_JOURNEY_DEVICE_QA_SCENARIO,
} from '../utils/runtimeMode';
import { readDeviceQaSnapshot } from '../utils/localGameSnapshot';
import { createDailyProtocol, getProtocolDayKey, getProtocolWeekKey } from '../utils/protocolCycle';
import { buildClassVitals } from './gameActions/_shared';
import { BOUNDED_ENCOUNTERS } from '../data/boundedEncounters';
import { buildBoundedEncounterEvent } from '../utils/boundedEncounterEvent';
import {
    buildBoundedEncounterContext,
    isBoundedEncounterEligible,
} from '../utils/boundedEncounterSelector';
import { startExpedition } from '../utils/expeditionLedger';
import { EXPLORATION_RHYTHM_PROFILE } from '../data/progressionProfiles';
import { advanceExploreState } from '../utils/explorationPacing';
import { getAdditiveNumericRelicValue } from '../utils/relicEffectValues';
import { getStructuredFallbackPoolEvent } from '../data/structuredFallbackEvents';
import { ASCENSION_RULES } from '../data/ascensionRules';
import { isChapterRuleBossName } from '../data/chapterBossRules';

const RETURN_BRIEFING_RENDER_DELAY_MS = 50;

/**
 * `useGameTestApi`가 받는 엔진 스냅샷 — `useGameEngine()`의 반환 모양이 곧 정의다
 * (App.tsx 호출부: `engineRef = useRef(engine)`, `engine = useGameEngine()`).
 * 손으로 병행 선언하지 않고 `ReturnType`으로 도출한다 — 엔진이 필드를 추가/변경하면
 * 여기도 자동으로 따라간다.
 */
export type EngineSnapshot = ReturnType<typeof useGameEngine>;

/**
 * `sanitizeValue`가 만드는 JSON 안전 값 — 함수/심볼/순환 참조까지 문자열로 접는다.
 * `undefined`도 그대로 허용한다 — `value == null`(null/undefined) 입력을 그대로
 * 돌려주는 기존 동작(JSON.stringify가 object key는 생략하고 array 원소는 null로
 * 접는 표준 동작에 맡긴다)을 유지하기 위함이다.
 */
export type SanitizedValue =
    | string
    | number
    | boolean
    | null
    | undefined
    | SanitizedValue[]
    | { [key: string]: SanitizedValue };

/** `avatarScenarioMap`(seedAvatarScenario) 프리셋 1건 — `Item`/`EquipSlots` 도메인 타입을 그대로 쓴다. */
interface AvatarScenario {
    name: string;
    job: string;
    level: number;
    loc: string;
    equip: EquipSlots;
    inv?: Item[];
}

const buildReturnBriefingScenarioPlayer = (player: Player, now: Date): Partial<Player> => {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const weeklyMission = BALANCE.WEEKLY_MISSIONS[0];

    return {
        ...player,
        quests: [{
            id: 'return_bounty',
            isBounty: true,
            title: '귀환 현상수배',
            goal: 1,
            progress: 1,
            reward: { gold: 100 },
        }, {
            // 2026-11 고도화 E1: "멈춘 자리"의 본편 장 · 다음 가방 줄을 화면 계약(세 폭 · 11px)이 함께 잰다.
            id: 81,
            progress: 3,
        }],
        inv: [...(player.inv || []), { id: 'return-bag-material', name: BAG_RECIPES[0].inputs[0].name, type: 'mat', price: 1 }],
        bagTier: 0,
        weeklyProtocol: {
            kills: weeklyMission.target,
            explores: 0,
            bossKills: 0,
            lastResetWeek: getProtocolWeekKey(now),
            claimed: [],
        },
        stats: {
            ...player.stats,
            lastSeenAt: now.getTime() - (7 * 60 * 60 * 1000),
            dailyProtocol: {
                date: getProtocolDayKey(yesterday),
                relicShards: 0,
                missions: [
                    { id: 'kill_n', type: 'kills', goal: 10, progress: 10, done: true, reward: { essence: 5 } },
                    { id: 'explore_n', type: 'explores', goal: 10, progress: 10, done: true, reward: { item: '중급 체력 물약' } },
                    { id: 'gold_n', type: 'goldSpend', goal: 300, progress: 0, done: false, reward: { relicShard: 1 } },
                ],
            },
        },
        meta: {
            ...player.meta,
            storyMilestones: { seen: [], pending: [] },
        },
        lastExpeditionSummary: null,
    };
};

/** getTrueEndingJourneySnapshot() 반환 모양. */
export interface TrueEndingJourneySnapshot {
    gameState: GameMode;
    combatTurn: number;
    enemy: { name?: string; baseName?: string; hp?: number; maxHp?: number } | null;
    name: string;
    level: number;
    prestigeRank: number;
    primalShards: number;
    trueEndingSeen: boolean;
    endgameReceiptKey: string | null;
    heartIds: Array<string | undefined>;
    heartCount: number;
    classJourney: ClassJourneyLedger | null;
    settings: NonNullable<Player['settings']>;
    titles: string[];
    activeTitle: string | null;
    demonKingSlain: number;
    activeQuestIds: Array<string | number>;
    claimedQuestIds: Array<string | number>;
}

/** getInvestmentSnapshot() 반환 모양. */
export interface InvestmentSnapshot {
    name: string;
    gold: number;
    weaponEnhance: number;
    crafts: number;
    syntheses: number;
    synthProtects: number;
    inventory: Array<{
        id?: string;
        name?: string;
        type?: Item['type'];
        tier: number;
        enhance: number;
    }>;
}

/** getAscensionSnapshot() 반환 모양. */
export interface AscensionSnapshot {
    gameState: GameMode;
    name: string;
    level: number;
    prestigeRank: number;
    essence: number;
    bonusAtk: number;
    bonusHp: number;
    bonusMp: number;
    inventoryCount: number;
    inventoryIds: Array<string | undefined>;
    relicCount: number;
    /** Wave 95: 이 단계에서 고른 회차 규칙 id · 넘어간 정수 사다리 단계. */
    ascensionRuleId: string | null;
    ladderRank: number;
    /** Wave 105: 겹친 규칙의 두 번째 비틀기 · 이번 여정의 도전 조건. */
    ascensionSecondModifier: string | null;
    challengeModifiers: string[];
}

/** getMirrorSnapshot() 반환 모양. */
export interface MirrorSnapshot {
    essence: number;
    mirror: Record<string, number>;
}

/** getCrystalExchangeSnapshot() 반환 모양. */
export interface CrystalExchangeSnapshot {
    premiumCurrency: number;
    maxInv: number;
    synthProtects: number;
    reviveTokens: number;
    cosmeticTitles: string[];
    titles: string[];
}

/** getProgressionAcceptanceSnapshot() 반환 모양. */
export interface ProgressionAcceptanceSnapshot {
    job: string;
    level: number;
    hp: number;
    maxHp: number;
    mp: number;
    maxMp: number;
    gold: number;
    skillChoices: Record<string, string>;
    codexClaimed: string[];
    codexBonusAtk: number;
    signatureSet: string;
    relicSynergies: string[];
}

/** getDomMetrics()의 `rect()` 헬퍼가 만드는 사각 경계값. */
export interface DomBoundsSnapshot {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
}

/** getDomMetrics() 반환 모양 — 모바일 터미널 패널의 레이아웃 계측값. */
export interface DomMetricsSnapshot {
    viewport: { width: number; height: number; documentWidth: number };
    safeArea: { top: string; bottom: string };
    panel: DomBoundsSnapshot | null;
    scrollViewport: DomBoundsSnapshot | null;
    archiveButton: DomBoundsSnapshot | null;
    firstLog: DomBoundsSnapshot | null;
    panelStyle: {
        display: string;
        flexDirection: string;
        justifyContent: string;
        alignItems: string;
        paddingTop: string;
        paddingBottom: string;
    } | null;
    scrollStyle: {
        display: string;
        flex: string;
        alignSelf: string;
        marginTop: string;
        marginBottom: string;
    } | null;
    panelChildren: Array<{ tag: string; className: string; position: string } & Partial<DomBoundsSnapshot>>;
    scrollTop: number | null;
    scrollHeight: number | null;
    clientHeight: number | null;
}

/** getGoldMultiplierCombatSnapshot() 반환 모양. */
export interface GoldMultiplierCombatSnapshot {
    gameState: GameMode;
    enemy: { name?: string; hp?: number; gold?: number } | null;
    gold: number;
    totalGold: number;
    kills: number;
    relicOrder: Array<string | undefined>;
}

/** seedBagCraftingScenario() 반환 모양 — Wave 33 가방 제작 e2e가 이름·칸 수로 단언한다. */
export interface BagCraftingSeed {
    recipeName: string;
    capacityBefore: number;
    capacityAfter: number;
}

/** Wave 70: seedDimensionGraveScenario() 반환 모양 — 묘비 주인 이름 · 유품 카탈로그 이름과 그 카탈로그 수치. */
export interface DimensionGraveSeed {
    uid: string;
    playerName: string;
    itemName: string;
    catalogVal: number;
    forgedVal: number;
}

/** Wave 70: getDimensionGraveSnapshot() — 가방에 든 그 유품의 수치(카탈로그로 다시 만들었는지) · 오늘 만난 묘비 수 · 기도한 수. */
export interface DimensionGraveSnapshot {
    rewardVals: number[];
    metToday: number;
    metUids: string[];
    prayers: number;
    gold: number;
}

/** Wave 75: seedWanderingMerchantScenario() 반환 모양 — 만나는 탐험 수 · 판매용으로 넣은 재료 이름. */
export interface WanderingMerchantSeed {
    loc: string;
    explores: number;
    sellItemName: string;
}

/** Wave 75: getWanderingMerchantSnapshot() — 지금 모드 · 골드 · 가방 이름 · 이번 만남의 재고(없으면 빈 배열). */
export interface WanderingMerchantSnapshot {
    gameState: GameMode;
    gold: number;
    invNames: string[];
    stock: Array<{ name: string; price: number; rare: boolean; sold: boolean }>;
}

/** injectRelicReplaceChoice() 반환 모양 — e2e가 이름으로 단언한다. */
export interface RelicReplaceChoiceSeed {
    capacity: number;
    ownedNames: string[];
    offeredName: string;
}

/** getCanonicalUndyingRelicChoiceSnapshot() 반환 모양. */
export interface CanonicalUndyingRelicChoiceSnapshot {
    pendingIds: Array<string | undefined>;
    ownedRelicCount: number;
    ownedUndyingCount: number;
}

/** getCanonicalFreeSkillRelicChoiceSnapshot() 반환 모양. */
export interface CanonicalFreeSkillRelicChoiceSnapshot {
    pendingIds: Array<string | undefined>;
    ownedRelicCount: number;
    ownedSpellEchoCount: number;
}

/** getCanonicalEventChanceRelicChoiceSnapshot() 반환 모양. */
export interface CanonicalEventChanceRelicChoiceSnapshot {
    pendingIds: Array<string | undefined>;
    ownedRelicCount: number;
    ownedAncientMapCount: number;
    ownedWandererCharmCount: number;
    eventChanceBonus: number;
}

/**
 * `window.__AETHERIA_TEST_API__`로 노출되는 e2e/스모크 계약 — 문서화된 전체 표면.
 * `tests/e2e/**`·`scripts/smoke-gameplay.mjs`·`scripts/perf-guard.mjs`가 이 인터페이스를
 * 통해서만 엔진을 조작·관측한다. 새 멤버를 추가하면 여기에도 시그니처를 추가할 것 —
 * `const testApi: AetheriaTestApi = {...}`가 어긋난 멤버를 즉시 컴파일 에러로 잡는다.
 */
/**
 * 지역 지도 QA 시드의 갈래(2026-12 칸 지도 정리부터 노드 지도) — walk: 입구에 선 새 지도 · mimic: 상자가 가장 많은 길의 첫 상자에서
 * 미믹이 깨어남 · opened: 상자를 모두 연 지도(꼭대기에 닿으면 클리어) · cleared: 클리어한 지역 · paid: 클리어한 지역, 오늘 무료 자동 탐험을
 * 다 쓴 상태(다음 한 번은 골드) · 골드 넉넉 · biome: 숲이 아닌 바이옴의 새 지도 · door: 그 지역의 꼭대기 마당, 게이지 가득(문이 열린다) ·
 * trait: 지도 갈래 카드가 셋인 지역 · firstChest: 첫 여정, 열지 않은 상자 바로 아래 노드
 */
export type FieldMapSeedKind = 'walk' | 'mimic' | 'opened' | 'cleared' | 'paid' | 'biome' | 'door' | 'trait' | 'firstChest' | 'weary';

/**
 * 2026-12 노드 지도 화면(작업 단위 4) — `walk`: 입구에 선 새 지도 · `summit`: 상자가 가장 많은 길로 올라 꼭대기에 선 지도 ·
 * `door`: 구역 보스가 있는 지역의 꼭대기, 게이지 가득(문이 열린다)
 */
export type NodeMapSeedKind = 'walk' | 'summit' | 'door';

/**
 * 2026-12-28 숲 조각(FOREST_SLICE_SPEC) — 설정을 켠 채 고요한 숲(또는 받은 지역)에 선다. `altar` · `pack`: 제단 · 무리 노드 바로 아래 · `slash`: 무리 노드
 * 바로 아래, 지역보다 훨씬 높은 레벨(무리도 걸으며 벤다) · `summit`: 꼭대기 마당(지킴이가 기다린다)
 */
export type ForestSliceSeedKind = 'altar' | 'pack' | 'slash' | 'summit';

/** 숲 조각의 지금 상태 — 계획 · 보인 축복 · 기록 · 결산 줄 · 방금 벤 싸움. */
export interface ForestSliceSnapshot {
    active: boolean;
    plan: ClimbPlan | null;
    offer: ClimbBlessingId[] | null;
    record: ClimbRecord;
    summary: ClimbSummaryLine[];
    slash: SlashSignal | null;
    companions: number;
}

/** 2026-11 오늘의 시련 — `entry`: 첫 전직 뒤 시작의 마을 대기 · `door`: 걷는 시련의 셋째 지도 꼭대기 마당(문이 열린다, 한 번 치면 쓰러지는 공격력) · `doomed`: 생명 1 */
export type DailyTrialSeedKind = 'entry' | 'door' | 'doomed';

export interface AetheriaTestApi {
    getTrueEndingJourneySnapshot: () => TrueEndingJourneySnapshot;
    getInvestmentSnapshot: () => InvestmentSnapshot;
    getAscensionSnapshot: () => AscensionSnapshot;
    getMirrorSnapshot: () => MirrorSnapshot;
    getCrystalExchangeSnapshot: () => CrystalExchangeSnapshot;
    getProgressionAcceptanceSnapshot: () => ProgressionAcceptanceSnapshot;
    getDomMetrics: () => DomMetricsSnapshot;
    getPerfSnapshot: () => Record<string, number>;
    markPerf: (name: string) => PerformanceEntry | null;
    resetGame: () => void;
    flushLocalSave: EngineSnapshot['flushLocalSave'];
    triggerPlatformBack: () => boolean;
    armNextCombatSeed: (seed: number) => boolean;
    armNextExploreSeed: (seed: number) => boolean;
    sendCommand: (command: string) => void;
    setSideTab: (tab: string) => void;
    /** 길 지도 설정(기본 켬, 원장 §202) — 노드 지도 화면을 보는 스펙은 끈다. */
    setFieldRoadEnabled: (on: boolean) => void;
    /** 넓은 지도 화면 설정(기본 켬) — 옛 화면을 보는 스펙은 끈다(`tests/e2e/classicScreen.ts`). */
    setWorldShellEnabled: (on: boolean) => void;
    /** 숲 조각 시험 설정(기본 끔, FOREST_SLICE_SPEC §1). */
    setForestSliceEnabled: (on: boolean) => void;
    /** `forestSlice`는 새 전투를 켜고, `comboEffect`는 그 행동 조합의 유물 두 조각을 쥐여 준다(2026-12-28 빌드 규칙 화면 검증). */
    seedEnhanceScenario: (params: { gold: number; materialCount: number; weaponEnhance: number; forestSlice?: boolean; comboEffect?: string }) => void;
    seedItemInvestmentScenario: () => void;
    seedSeasonJourneyScenario: () => void;
    seedGraveRecoveryScenario: () => void;
    /** 2026-10 Wave 92: `prestigeRank`(기본 2)를 넘기면 그 단계에서 계승하는 화면 — 다음 회차 규칙 미리보기 확인용. */
    /** Wave 95: `receiptKey`를 주면 마왕 처치 영수증을 세운다(회차 규칙 패 다시 뽑기는 영수증이 있는 계승에서만 열린다). */
    /** Wave 98: `mirrorFullTree`면 거울 8노드를 모두 채우고 정수 9,000을 둔다(끝없는 단계가 열린 계승 화면). */
    /** Wave 105: `conqueredBaseRules`면 기본 회차 규칙 여섯을 모두 정복한 기록을 둔다(겹친 규칙 패가 열린 계승 화면). */
    seedAscensionJourneyScenario: (prestigeRank?: number, receiptKey?: string, mirrorFullTree?: boolean, conqueredBaseRules?: boolean) => void;
    seedTrueEndingJourneyScenario: () => boolean;
    weakenTrueBossForJourney: () => boolean;
    /** Wave 96: `fullTree`면 거울 8노드를 모두 채우고 정수 10,000을 둔다(끝없는 단계가 열린 상태). */
    seedMirrorJourneyScenario: (fullTree?: boolean) => void;
    seedCrystalExchangeScenario: (balance: number) => void;
    seedSystemSettingsScenario: () => void;
    seedProgressionAcceptanceScenario: () => boolean;
    seedClaimableQuestScenario: () => void;
    seedPostFirstStoryScenario: () => void;
    seedTownRecoveryScenario: () => void;
    /** 2026-12-25: 안전지대 `loc`에서 탐험 `explores`번 한 대기 상태 — 마을 하늘(`utils/visibleSky`)이 그 둘로 정해진다. */
    seedTownSkyScenario: (loc: string, explores: number) => boolean;
    /** 2026-12-29: 길 잃은 사람 바로 아래 노드에 선 상태 — 다음 걸음에 함께 돌아온다(굴이면 그 횃불도 켜진다). 그 노드 번호를 돌려준다. */
    seedLostGuestScenario: (id: TownGuestId) => number | null;
    /** 그 마을에 서서 한 끼를 고를 수 있는 상태 — `guests`는 이미 데려온 사람 */
    seedTownSpecialtyScenario: (loc: string, guests: TownGuestId[]) => void;
    /** 2026-12-29: 시작의 마을 대기 상태 — 데려온 광부가 있는가 · 새 전투를 켰는가(여관이 내는 것이 달라진다). */
    seedLivingTownScenario: (miner: boolean, forestSlice: boolean) => void;
    /** 길동무를 데려온 여정 — `loc`의 새 지도(또는 마을)에 선다. `active`가 null이면 모두 광장에 둔다 */
    seedCompanionScenario: (loc: string, active: string | null, met: string[], level?: number, explores?: number) => boolean;
    setCompanions: (active: string | null, met: string[], grown?: { climbs?: Record<string, number>; tinted?: string[] }) => void;
    /** 2026-12-31: 흔들리는 풀숲이 있는 지도에서 그 조우 바로 아래 노드에 선다 — 흔들리는 칸과 그 노드를 돌려준다 */
    seedRustleScenario: (loc: string) => RustleSpot | null;
    /** 2026-12-30: 명예의 전당을 읽은 안전지대 — 비우면 접속하지 않은 광장(떠돌이만)이다 */
    /** `duelist`를 넘기면 그 직업 · 레벨의 나로 선다(비무는 첫 전직 뒤에 열린다) */
    seedPlazaScenario: (loc: string, entries: LeaderboardEntry[], explores?: number, duelist?: Pick<Player, 'job' | 'level'>) => boolean;
    /** 2026-12-30: 꼭대기만 남기고 모두 밟은 지도의 노드 `pos`에 선다 — 걸어 다녀도 싸움이 열리지 않는다 */
    seedWalkedFieldScenario: (loc: string, explores: number, pos: number) => void;
    /** 막힌 샛길의 곁 노드 바로 아래에 선다 — 샛길이 난 노드와 샛길 끝의 칸을 돌려준다(없으면 null) */
    /** 땅의 규칙이 선 지도 — 꼭대기와 열쇠의 조우만 남기고 모두 밟았다. 물레 · 돌기둥 곁(없으면 샛길 곁)에 선다 */
    seedFieldLandScenario: (loc: string) => (FieldLandPlan & { pos: number }) | null;
    seedFieldSpurScenario: (loc: string, active: string | null, kind: FieldRoadSpur['kind']) => { nodeId: number; cacheTile: number } | null;
    seedDailyMissionRewardScenario: () => boolean;
    seedExpeditionDebriefScenario: () => boolean | undefined;
    /**
     * 2026-11 B1: 원정 정리 시트 시드(`seedExpeditionDebriefScenario`) 위에 그 원정 중에 넘은 장 결산 셋(1 · 2 · 3장)을 싣는다 —
     * 시트는 최신 2칸 + '외 1장'을 그린다. 큰 순간은 가장 긴 줄(구역 보스 이름 둘 + 외 N · 전직)로 채워 좁은 폭을 시험한다.
     */
    seedChapterRecapScenario: () => boolean;
    /**
     * 2026-11 H3 장 경계 3택: 이번 여정에서 `reached`장(기본 4)까지 들어선 대기 상태 — 받은 장은 비운다. 장비는 접두어 없는
     * 무기 · 방어구라 패가 유물 · 접두어 · 무료 강화 셋이다.
     */
    seedChapterPickScenario: (reached?: number) => boolean;
    seedMilestoneStoryScenario: () => void;
    seedClassJourneyScenario: () => boolean;
    seedFirstDeathStoryScenario: () => void;
    seedAbandonableQuestScenario: () => void;
    seedActiveBountyPresentationScenario: () => void;
    seedExpeditionMissionLoadoutScenario: () => void;
    seedCombatFocusScenario: (bossMode: boolean) => boolean;
    /**
     * 소유자 결정 2026-10-26 D1: 지금 지역에서 한 번 치면 쓰러지는 일반 적과 싸우는 중으로 만든다 — 생명 · 기력은 실효 최대치,
     * 경험은 0(레벨이 오르지 않는다), 가방은 앞의 다섯 칸만 남긴다(가득 차지 않는다). 첫 공격의 승리가 접힌 결과 카드다.
     * `levelUp`이면 다음 레벨 바로 앞에 세운다 — 첫 공격의 승리로 레벨이 오르고 펼친 결과 카드가 뜬다.
     */
    seedSwiftVictoryScenario: (levelUp?: boolean) => boolean;
    /** 2026-12: 넓은 지도 화면의 위 표시가 가장 붐비는 상태 — 긴 지역 이름 · 큰 골드 · 긴 임무 제목 · 연속 처치 · 상태이상. 모르는 이름이면 false. */
    seedWorldHudScenario: (loc: string, questTitle: string, gold: number) => boolean;
    /** 2026-12: 혼돈의 심연의 이 층(싸울 층)에 세운다 — 한 번 치면 쓰러뜨리는 강한 캐릭터다 */
    seedAbyssScenario: (floor: number) => string | null;
    /**
     * 2026-11 H1: 연속 탐험을 켤 수 있는 상태로 만든다 — 첫 전직(전사) 뒤 · 처음 숲 대기 · Lv10 경험 0(숲의 처치로 레벨이 오르지 않는다) ·
     * 공격력 500(숲의 일반 적은 최소 피해 한 방) · 생명 · 기력 실효 최대 · 가방 앞 다섯 칸. 연속 탐험 토글이 그려지고 켤 수 있다.
     */
    seedAutoExploreScenario: () => boolean;
    /**
     * 2026-11 지역 지도 걷기: 첫 지도 지역에서 Lv10 전직 캐릭터(공격력 500)로 새 지도의 입구에 선다. 'mimic'은 첫 상자를 막 연
     * 자리에 미믹 처리할 일을 남기고(훅이 전투를 연다), 'cleared'는 그 지역을 클리어한 기록과 오늘 쓰지 않은 자동 탐험을 준다.
     */
    seedFieldMapScenario: (kind?: FieldMapSeedKind) => boolean;
    seedNodeMapScenario: (kind?: NodeMapSeedKind) => boolean;
    /** 2026-12-28 숲 조각 — 그런 노드가 있는 지도를 찾아 세운다. */
    /** `loc`은 새 전투가 서는 사냥 지역(없으면 고요한 숲) — 그 지역의 레벨로 세운다. */
    seedForestSliceScenario: (kind: ForestSliceSeedKind, loc?: string) => boolean;
    getForestSliceSnapshot: () => ForestSliceSnapshot;
    /**
     * 2026-12-28 L5: 영웅 화면 · 세계 지도 — 여러 지역을 다녀온 중반의 캐릭터를 `loc`에 세운다. 유물 `relics`개(앞의 둘은 조합 '공허의 용')와
     * 이번 등반의 축복 `blessings`개를 든다. 모르는 지역이면 false.
     */
    seedHeroScreenScenario: (loc: string, relics: number, blessings: number) => boolean;
    /** 2026-11 오늘의 시련: 입구를 열거나(본편) 걷는 시련의 끝을 앞당긴다. 성공 여부를 돌려준다. */
    seedDailyTrialScenario: (kind: DailyTrialSeedKind) => boolean;
    /**
     * 2026-11 H5: 충전 강타를 모은 보스(`bossName` — 실제 `mechanics`, `mapName`에서)와 싸우는 중으로 만든다. 보스 생명은 3200이고
     * 예고 칩은 충전 강타 · 끊기까지 남은 피해다(`partialDamage`만큼 이미 깎인 상태). 생명은 실효 최대치다.
     */
    seedBossChargeScenario: (bossName: string, mapName: string, partialDamage?: number) => boolean;
    /** 2026-11 B5: 장 보스 규칙이 있는 보스와 싸우는 전투 — 규칙 칩 · 거부 줄 검증용. 규칙 없는 보스면 false. */
    seedChapterBossRuleScenario: (bossName: string, mapName: string) => boolean;
    /** 2026-12-25 동작 시트: 고른 직업 · 몬스터를 그 지역 무대에 세운다(여러 번 때려 볼 수 있는 생명). 모르는 이름이면 false. */
    seedStageMatchupScenario: (job: string, monsterName: string, mapName: string, rank?: 'normal' | 'elite' | 'boss', enemyHp?: number, foe?: { resistance?: Monster['resistance']; heavyChance?: number }) => boolean;
    seedCombatSkillReadinessScenario: (mp: number) => boolean;
    /**
     * 2026-11 H4: 행동 조합 하나의 유물 두 조각을 든 채 일반 적과 전투를 시작한다 — `enemyHpRatio`는 적의 남은 생명 비율,
     * `beatCount`는 셋째 박자의 센 수. 조합 효과가 없거나 유물을 못 찾으면 false.
     */
    seedBehaviorComboScenario: (effect: string, options?: { enemyHpRatio?: number; beatCount?: number }) => boolean;
    seedAvatarScenario: (preset: string) => boolean;
    injectPostCombatResult: () => void;
    injectRelicChoice: () => boolean | undefined;
    /** 2026-10-26 D24: 가방에 전설 각인 무기 하나를 넣고 그 이름을 돌려준다 — 전설 획득 알림(초점을 옮기지 않는 상태 알림) e2e 시드. */
    injectLegendaryAcquisition: () => string | false;
    injectUndyingRelicChoice: () => void;
    /** Wave 30: 유물 상한(현재 rank)을 채운 채 유물 하나를 제안한다 — 교체 패널 e2e 시드. */
    injectRelicReplaceChoice: () => RelicReplaceChoiceSeed | false;
    /** Wave 33: 가방 1단계 재료와 골드를 채우고 제작소를 연다(가방 단계 0). */
    seedBagCraftingScenario: () => BagCraftingSeed | false;
    /**
     * Wave 70: 다른 차원의 묘비 풀에 묘비 하나(유품 수치는 위조)를 넣고, 지금 던전에서 다음 탐험이 선택 이벤트를 받을 수 있게
     * 탐험 기록을 맞춘다(원정 시작 뒤 탐험 1회 · 직전 이야기 뒤 일반 탐험). 기도의 결과를 견주게 유품을 묘비 하나로 고정한다.
     */
    seedDimensionGraveScenario: (tier?: GravePrayerTier) => DimensionGraveSeed | false;
    getDimensionGraveSnapshot: (itemName: string) => DimensionGraveSnapshot;
    seedWanderingMerchantScenario: () => WanderingMerchantSeed | false;
    getWanderingMerchantSnapshot: () => WanderingMerchantSnapshot;
    getCanonicalUndyingRelicChoiceSnapshot: () => CanonicalUndyingRelicChoiceSnapshot;
    injectFreeSkillRelicChoice: () => void;
    getCanonicalFreeSkillRelicChoiceSnapshot: () => CanonicalFreeSkillRelicChoiceSnapshot;
    injectGoldMultiplierCombat: (order: unknown) => boolean;
    getGoldMultiplierCombatSnapshot: () => GoldMultiplierCombatSnapshot;
    injectEventChanceRelicChoice: () => boolean;
    injectStackedEventChanceRelicChoice: () => boolean;
    getCanonicalEventChanceRelicChoiceSnapshot: () => CanonicalEventChanceRelicChoiceSnapshot;
    /** 2026-11 B6: `lore`가 'known'이면 이미 들은 증언, 'none'이면 증언 칸 없음(기본은 새 증언). */
    injectRunSummary: (lore?: unknown) => void;
    /** 2026-11 B6 P1: 들은 증언 장부에 가장 긴 줄부터 `count`개를 넣는다(능력치 탭 '돌기둥의 증언' e2e 시드). 넣은 수를 돌려준다. */
    seedDeathLoreLedger: (count: number) => number;
    /** `desc`를 저작 사건의 글로 넘기면 그 사건의 배우가 지도에 선다(`utils/worldEvent.ts`) */
    injectEvent: (desc?: string) => void;
    seedFallbackWagerScenario: (mode: unknown) => boolean;
    seedBoundedEncounterScenario: (region: string, encounterId: string) => boolean;
    resolveBoundedEncounterChoice: (
        encounterId: string,
        choiceId: string,
        expeditionId: string,
        occurrenceSequence: number,
    ) => void;
    getBoundedEncounterReceiptKeys: () => string[];
    showReturnBriefingScenario: () => void;
}

/**
 * smoke test / dev harness용 window API 등록.
 * engineRef와 fullStatsRef는 render 중 동기 갱신된 ref여야 한다.
 */
export const useGameTestApi = (
    engineRef: RefObject<EngineSnapshot>,
    fullStatsRef: RefObject<FullStats>,
    handlePlatformBack?: () => boolean,
) => {
    useEffect(() => {
        if (typeof window === 'undefined' || !isMockRuntime()) return undefined;

        const deviceQaScenario = getDeviceQaScenario();

        const avatarScenarioMap: Record<string, AvatarScenario> = {
            'early-gear-choice': {
                name: '첫 여정',
                job: '모험가',
                level: 1,
                loc: '시작의 마을',
                equip: {
                    weapon: { id: 'smoke-early-dagger', name: '낡은 단검', type: 'weapon', hands: 1, val: 4, jobs: ['모험가'] },
                    offhand: null,
                    armor: { id: 'smoke-early-clothes', name: '낡은 여행복', type: 'armor', val: 2, jobs: ['모험가'] },
                },
                inv: [
                    { id: 'smoke-early-bow', name: '길잡이 활', type: 'weapon', hands: 2, val: 12, jobs: ['모험가'] },
                    { id: 'smoke-early-armor', name: '튼튼한 여행복', type: 'armor', val: 8, jobs: ['모험가'] },
                    { id: 'smoke-early-potion', name: '초급 회복 물약', type: 'hp', val: 30, price: 20 },
                ],
            },
            'paladin-plate': {
                name: '성광 기사',
                job: '팔라딘',
                level: 24,
                loc: '북부 요새',
                equip: {
                    weapon: { id: 'smoke-paladin-blade', name: '성광 롱소드', type: 'weapon', hands: 1, elem: '빛', enhance: 4 },
                    offhand: { id: 'smoke-paladin-shield', name: '축성 방패', type: 'shield', elem: '빛', enhance: 2 },
                    armor: { id: 'smoke-paladin-armor', name: '성기사의 갑주', type: 'armor', elem: '빛', enhance: 3 },
                },
            },
            'archmage-robe': {
                name: '성운 현자',
                job: '아크메이지',
                level: 28,
                loc: '별의 제단',
                equip: {
                    weapon: { id: 'smoke-archmage-staff', name: '혜성의 지팡이', type: 'weapon', hands: 2, elem: '냉기', enhance: 5 },
                    offhand: { id: 'smoke-archmage-focus', name: '시간의 마도서', type: 'shield', subtype: 'focus', elem: '빛', enhance: 2 },
                    armor: { id: 'smoke-archmage-robe', name: '세계수의 로브', type: 'armor', elem: '자연', enhance: 4 },
                },
            },
            'shadow-lord-leather': {
                name: '야영 그림자',
                job: '그림자 주군',
                level: 31,
                loc: '무너진 회랑',
                equip: {
                    weapon: { id: 'smoke-shadow-dagger', name: '균열 단검', type: 'weapon', hands: 1, elem: '어둠', enhance: 6 },
                    offhand: { id: 'smoke-shadow-offhand', name: '밤의 송곳니', type: 'weapon', hands: 1, elem: '어둠', enhance: 5 },
                    armor: { id: 'smoke-shadow-armor', name: '균열 외피갑옷', type: 'armor', elem: '어둠', enhance: 4 },
                },
            },
            'ranger-coat': {
                name: '숲길 추적자',
                job: '레인저',
                level: 22,
                loc: '고요한 숲',
                equip: {
                    weapon: { id: 'smoke-ranger-bow', name: '바람 사냥활', type: 'weapon', hands: 2, elem: '자연', enhance: 3, jobs: ['레인저'] },
                    offhand: null,
                    armor: { id: 'smoke-ranger-coat', name: '전설의 사냥꾼 외투', type: 'armor', elem: '자연', enhance: 3, jobs: ['레인저'] },
                },
            },
            'berserker-plate': {
                name: '혈풍 광전사',
                job: '버서커',
                level: 27,
                loc: '붉은 협곡',
                equip: {
                    weapon: { id: 'smoke-berserker-axe', name: '광전사의 도끼', type: 'weapon', hands: 2, elem: '화염', enhance: 5 },
                    offhand: null,
                    armor: { id: 'smoke-berserker-armor', name: '혼돈의 갑주', type: 'armor', elem: '어둠', enhance: 4 },
                },
            },
            'adventurer-straw-hat': {
                name: '들녘 신참',
                job: '모험가',
                level: 6,
                loc: '시작의 마을',
                equip: {
                    weapon: { id: 'smoke-adventurer-dagger', name: '녹슨 단검', type: 'weapon', hands: 1, enhance: 1 },
                    offhand: null,
                    armor: { id: 'smoke-adventurer-hat', name: '짚 모자', type: 'armor', enhance: 0 },
                },
            },
            'adventurer-travel-tunic': {
                name: '길잡이 견습',
                job: '모험가',
                level: 6,
                loc: '시작의 마을',
                equip: {
                    weapon: { id: 'smoke-adventurer-axe', name: '녹슨 도끼', type: 'weapon', hands: 1, enhance: 1 },
                    offhand: { id: 'smoke-adventurer-shield', name: '목재 방패', type: 'shield', enhance: 0 },
                    armor: { id: 'smoke-adventurer-tunic', name: '여행자 튜닉', type: 'armor', enhance: 0 },
                },
            },
            'legendary-loadout': {
                name: '전설 연출',
                job: '팔라딘',
                level: 50,
                loc: '세계의 끝',
                equip: {
                    weapon: { id: 'smoke-legendary-weapon', name: '성검 에테르니아', type: 'weapon', hands: 1, elem: '빛', tier: 5, enhance: 7 },
                    offhand: { id: 'smoke-legendary-offhand', name: '천공 성전', type: 'shield', subtype: 'focus', elem: '빛', tier: 5, enhance: 5 },
                    armor: { id: 'smoke-legendary-armor', name: '드래곤로드 갑주', type: 'armor', elem: '화염', tier: 5, enhance: 6 },
                },
                inv: [
                    { id: 'smoke-legendary-inv-1', name: '마왕의 대낫', type: 'weapon', hands: 2, elem: '어둠', tier: 5, enhance: 6 },
                    { id: 'smoke-legendary-inv-2', name: '라그나로크', type: 'weapon', hands: 2, elem: '화염', tier: 5, enhance: 5 },
                    { id: 'smoke-legendary-inv-3', name: '세계수의 지팡이', type: 'weapon', hands: 2, elem: '자연', tier: 5, enhance: 4 },
                    { id: 'smoke-legendary-inv-4', name: '에테르 그리모어', type: 'shield', subtype: 'focus', elem: '어둠', tier: 6, enhance: 3 },
                    { id: 'smoke-legendary-inv-5', name: '빙결의 왕관검', type: 'weapon', hands: 1, elem: '냉기', tier: 5, enhance: 4 },
                ],
            },
        };

        const encounterDiscoveryScenario = {
            encounterId: 'forest-root-resonance',
            encounterVersion: 1,
            choiceId: 'anchor-root-ward',
            family: '뿌리 아래 공명 결계',
            choiceLabel: '결계의 흐름을 이어 둔다',
        };

        const classJourneyScenario = (lastPlayedAt = Date.now()): ClassJourneyLedger => ({
            version: 2,
            sequence: 7,
            byJob: {
                '전사': {
                    expeditionIds: ['smoke-expedition-debrief'],
                    skillBranches: ['파워배시:A', '파워배시:B'],
                    signatureItems: ['성검 에테르니아'],
                    bossNames: ['고대 호수의 수호신'],
                    regions: ['고요한 숲', '신성한 호수'],
                    encounterDiscoveries: [encounterDiscoveryScenario],
                    representativeExpeditionId: 'smoke-expedition-debrief',
                    lastPlayedAt,
                },
            },
        });

        // cycle 616: fallback default '' 제거 — explicit default-elimination
        //   pattern (cycle 608-615 lens 정착, 8번째 적용). 3 callers (line
        //   200/207/214)에 '' 명시 추가 후 default unreachable.
        const safeText = (value: unknown, fallback: string): string => {
            if (typeof value === 'string') return value;
            if (typeof value === 'number' || typeof value === 'boolean') return String(value);
            if (value && typeof value === 'object') {
                const record = value as Record<string, unknown>;
                for (const key of ['label', 'text', 'id', 'name', 'desc']) {
                    try {
                        const candidate = record[key];
                        if (typeof candidate === 'string') return candidate;
                        if (typeof candidate === 'number' || typeof candidate === 'boolean') return String(candidate);
                    } catch {
                        continue;
                    }
                }
                return fallback;
            }
            return fallback;
        };
        // cycle 617: fallback default '[item]' 제거 — explicit default-elimination
        //   pattern (cycle 608-616 lens 정착, 9번째 적용). 2 callers (line 213/
        //   217)에 '[item]' 명시 추가 후 default unreachable.
        const safeList = (items: unknown, fallback: string): string[] => (
            Array.isArray(items) ? items.map((item: unknown) => safeText(item, fallback)) : []
        );
        // cycle 615: depth default 0 제거 — explicit default-elimination
        //   pattern (cycle 608-614 lens 정착). top-level caller (line 164)에
        //   0 명시 추가 후 default unreachable.
        const sanitizeValue = (value: unknown, depth: number): SanitizedValue => {
            if (depth > 6) return '[max-depth]';
            if (value == null) return value;
            if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
            if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') return `[${typeof value}]`;
            if (Array.isArray(value)) return value.map((entry: unknown) => sanitizeValue(entry, depth + 1));
            if (typeof value !== 'object') return null;

            try {
                const tag = Object.prototype.toString.call(value);
                if (tag === '[object Date]') return (value as Date).toISOString();
                if (tag !== '[object Object]') return safeText(value, tag);
            } catch {
                return '[unserializable]';
            }

            const next: { [key: string]: SanitizedValue } = {};
            const record = value as Record<string, unknown>;
            for (const key of Object.keys(value)) {
                try {
                    next[key] = sanitizeValue(record[key], depth + 1);
                } catch {
                    next[key] = '[unserializable]';
                }
            }
            return next;
        };

        window.render_game_to_text = () => {
            const e = engineRef.current;
            const fs = fullStatsRef.current;
            return JSON.stringify(sanitizeValue({
                bootStage: e.bootStage,
                mode: e.gameState === GS.DEAD && e.runSummary
                    ? 'run_summary'
                    : !e.player.name
                        ? 'intro'
                        : 'game',
                gameState: e.gameState,
                isAiThinking: e.isAiThinking,
                syncStatus: e.syncStatus,
                player: {
                    name: e.player.name || '',
                    job: e.player.job,
                    level: e.player.level,
                    exp: e.player.exp,
                    // 2026-11 H1: 연속 탐험 e2e가 읽는다 — 걸음이 실제 탐험인지 · 생명 멈춤 문턱 설정.
                    explores: e.player.stats?.explores ?? 0,
                    autoExploreHpStop: e.player.settings?.autoExploreHpStop ?? null,
                    questCount: Array.isArray(e.player.quests) ? e.player.quests.length : 0,
                    expeditionFocusQuestIds: Array.isArray(e.player.expeditionFocusQuestIds)
                        ? e.player.expeditionFocusQuestIds
                        : [],
                    activeExpeditionFocusQuestIds: Array.isArray(e.player.activeExpedition?.focusQuestIds)
                        ? e.player.activeExpedition.focusQuestIds
                        : [],
                    claimedQuestIds: Array.isArray(e.player.stats?.claimedQuestIds)
                        ? e.player.stats.claimedQuestIds
                        : [],
                    claimedAchievements: Array.isArray(e.player.stats?.claimedAchievements)
                        ? e.player.stats.claimedAchievements
                        : [],
                    seasonXp: e.player.seasonPass?.xp || 0,
                    storyMilestones: e.player.meta?.storyMilestones || { seen: [], pending: [] },
                    classJourneySequence: e.player.classJourney?.sequence || 0,
                    activeExpeditionId: e.player.activeExpedition?.id || '',
                    lastExpeditionSummaryId: e.player.lastExpeditionSummary?.id || '',
                    loc: e.player.loc,
                    // 2026-10 Wave 72: 정예 목격 칭호(`elite:<지역>`) 기록을 e2e가 읽는다.
                    titles: Array.isArray(e.player.titles) ? e.player.titles : [],
                    // 2026-11 H3: 장의 선물 — 받은 장과 무료 강화 카드가 올린 무기 강화 단계를 e2e가 읽는다.
                    chapterPicks: Array.isArray(e.player.stats?.currentRun?.chapterPicks) ? e.player.stats.currentRun.chapterPicks : [],
                    weaponEnhance: e.player.equip?.weapon?.enhance || 0,
                    hp: e.player.hp,
                    maxHp: fs.maxHp,
                    mp: e.player.mp,
                    maxMp: fs.maxMp,
                    gold: e.player.gold,
                    // 2026-11 지역 지도 걷기: 걷는 상태 · 클리어 기록 · 오늘 쓴 자동 탐험 — e2e가 읽는다.
                    fieldMap: e.player.fieldMap ?? null,
                    firstChestRelic: Boolean(e.player.stats?.firstChestRelic),
                    // 2026-11 오늘의 시련: 지금 걷는 시련 · 본편의 기록 장부.
                    trialRun: e.player.trialRun ?? null,
                    dailyTrialDays: e.player.stats?.dailyTrial?.days ?? [],
                    fieldClearedRegions: e.player.fieldClearedRegions ?? [],
                    townGuests: e.player.townGuests ?? [],
                    meal: e.player.meal ?? null,
                    fieldAutoRuns: e.player.stats?.fieldAutoRuns ?? null,
                    // 노드 지도의 노드 · 길 · 입구 · 꼭대기 · 출구 · 보스 문 · 바이옴 — e2e 탐험 도우미가 길을 고른다.
                    fieldNodes: (() => {
                        const field = e.player.fieldMap;
                        const mapData = field && e.player.loc ? DB.MAPS[e.player.loc] : null;
                        if (!field || !mapData || field.loc !== e.player.loc) return null;
                        return getFieldNodeLayout(field, mapData).nodes.map((node) => ({
                            id: node.id, row: node.row, kind: node.kind, next: node.next,
                            ...(node.chestId === undefined ? {} : { chestId: node.chestId }),
                        }));
                    })(),
                    fieldLayout: (() => {
                        const field = e.player.fieldMap;
                        const mapData = field && e.player.loc ? DB.MAPS[e.player.loc] : null;
                        if (!field || !mapData || field.loc !== e.player.loc) return null;
                        const layout = getFieldNodeLayout(field, mapData);
                        return {
                            entrance: layout.entrance,
                            summit: layout.summit,
                            exits: layout.exits,
                            doorOpen: isFieldDoorOpen(e.player, e.player.loc!, mapData),
                            biome: getFieldBiome(e.player.loc, mapData),
                        };
                    })(),
                },
                enemy: e.enemy
                    ? {
                        name: e.enemy.name,
                        baseName: e.enemy.baseName || e.enemy.name,
                        hp: e.enemy.hp,
                        maxHp: e.enemy.maxHp,
                        isBoss: Boolean(e.enemy.isBoss),
                        phase2Triggered: Boolean(e.enemy.phase2Triggered),
                    }
                    : null,
                currentEvent: e.currentEvent
                    ? {
                        desc: safeText(e.currentEvent.desc, ''),
                        choices: safeList(e.currentEvent.choices, '[choice]'),
                    }
                    : null,
                pendingRelics: Array.isArray(e.pendingRelics) ? e.pendingRelics.map((r) => r.name) : null,
                postCombatResult: e.postCombatResult
                    ? {
                        enemy: safeText(e.postCombatResult.enemy, ''),
                        exp: e.postCombatResult.exp,
                        gold: e.postCombatResult.gold,
                        items: safeList(e.postCombatResult.items, '[item]'),
                    }
                    : null,
                runSummary: e.runSummary
                    ? {
                        level: e.runSummary.level,
                        job: e.runSummary.job,
                        loc: e.runSummary.loc,
                        kills: e.runSummary.kills,
                        bossKills: e.runSummary.bossKills,
                        relicsFound: e.runSummary.relicsFound,
                        totalGold: e.runSummary.totalGold,
                        escapes: e.runSummary.escapes,
                        discoveries: e.runSummary.discoveries,
                        maxKillStreak: e.runSummary.maxKillStreak,
                        killedBy: e.runSummary.killer ? safeText(e.runSummary.killer.name, '') : null,
                        killerHpPercent: e.runSummary.killer?.hpPercent ?? null,
                        essenceGained: e.runSummary.essenceGained ?? null,
                        previousBestLevel: e.runSummary.previousBestLevel ?? null,
                    }
                    : null,
                sideTab: e.sideTab,
                logTail: e.logs.slice(-6).map((log) => ({ type: log.type, text: log.text })),
            // cycle 615: depth 0 명시 추가 — explicit default-elimination cascade.
            }, 0));
        };

        // cycle 593: window.advanceTime dead method 제거 — 정의만 있고 read
        //   0건 (src/scripts/tests 어디에서도 호출 0건). cycle 329에서 정리한
        //   3 dead methods (getState/clearPostCombat/injectAscensionPreview)
        //   동일 lens 회귀.
        // cycle 329: getState / clearPostCombat / injectAscensionPreview 3 dead methods 제거.
        //   scripts/, tests/, docs 어디에서도 호출 0건. Playwright QA 훅 잔존이었던 것 정리.
        // runTrackingComplete: 생산자(gameUtils.buildRunSummary)가 항상 채우는 필드지만
        //   기존 시드엔 없었다(undefined) — RunSummaryCard는 `=== false`일 때만 경고를
        //   보여주므로 undefined와 true는 동일하게 보인다. true를 명시해 동작을 그대로
        //   유지하면서 RunSummary를 완전한 값으로 닫는다.
        const runSummaryScenario: RunSummary = {
            level: 17, job: '모험가', loc: '북부 요새',
            kills: 142, bossKills: 3, relicsFound: 5,
            totalGold: 1842, prestigeRank: 2, activeTitle: 'veteran',
            primaryBuild: '치명타와 기력 회복',
            difficultyLabel: '열세',
            recentWinRate: 42,
            escapes: 2,
            discoveries: 16,
            maxKillStreak: 12,
            signaturesAcquired: 1,
            signatureNames: ['성검 에테르니아'],
            runTrackingComplete: true,
            // 사망 화면의 쓰러뜨린 적 · 모은 계승 정수 · 이번 회차 이전 최고 레벨(이번 여정보다 높다).
            killer: { name: Object.keys(DB.MONSTERS)[0] ?? '', hpPercent: 38 },
            essenceGained: 1240,
            previousBestLevel: 21,
            weather: 'snow',
            // 2026-11 B6: 가장 긴 증언 줄 — 좁은 폭에서 잘리지 않는지 보는 값이다.
            deathLore: (() => {
                const longest = [...DEATH_LORE].sort((a, b) => b.text.length - a.text.length)[0];
                return longest ? { id: longest.id, text: longest.text, isNew: true, collected: 7, total: DEATH_LORE_TOTAL } : null;
            })(),
        };
        const withLoreState = (lore: unknown): RunSummary => {
            if (lore === 'none') return { ...runSummaryScenario, deathLore: null };
            if (lore === 'known' && runSummaryScenario.deathLore) {
                return { ...runSummaryScenario, deathLore: { ...runSummaryScenario.deathLore, isNew: false } };
            }
            return runSummaryScenario;
        };

        const testApi: AetheriaTestApi = {
            getTrueEndingJourneySnapshot: () => {
                const er = engineRef.current;
                const endgame: Partial<EndgameProgress> = er.player.meta?.endgame || {};
                const heartIds = (er.player.inv || [])
                    .filter((item) => item?.name === '원시의 심장')
                    .map((item) => item.id);
                return {
                    gameState: er.gameState,
                    // cycle W8-Z6: `combatTurn`은 useGameEngine 반환 표면에 없다(reducer
                    //   내부 replay-guard 전용, combatDeps로만 흘러간다) — `er.combatTurn`은
                    //   항상 undefined였고 이 필드는 이미 항상 0이었다. 값을 그대로 굳혀
                    //   존재하지 않는 필드 참조를 없앤다(true-ending 스펙의 progress 판정은
                    //   OR로 엮인 enemy.hp 변화가 실질적으로 담당해 동작에 영향 없다).
                    combatTurn: 0,
                    enemy: er.enemy ? {
                        name: er.enemy.name,
                        baseName: er.enemy.baseName || er.enemy.name,
                        hp: er.enemy.hp,
                        maxHp: er.enemy.maxHp,
                    } : null,
                    name: er.player.name || '',
                    level: er.player.level || 0,
                    prestigeRank: er.player.meta?.prestigeRank || 0,
                    primalShards: endgame.primalShards || 0,
                    trueEndingSeen: endgame.trueEndingSeen === true,
                    endgameReceiptKey: endgame.lastEndgameReceiptKey || null,
                    heartIds,
                    heartCount: heartIds.length,
                    classJourney: structuredClone(er.player.classJourney || null),
                    settings: { ...(er.player.settings || {}) },
                    titles: [...(er.player.titles || [])],
                    activeTitle: er.player.activeTitle || null,
                    demonKingSlain: er.player.stats?.demonKingSlain || 0,
                    activeQuestIds: (er.player.quests || []).map((quest) => quest.id),
                    claimedQuestIds: Array.isArray(er.player.stats?.claimedQuestIds)
                        ? [...er.player.stats.claimedQuestIds]
                        : [],
                };
            },
            getInvestmentSnapshot: () => {
                const player = engineRef.current.player;
                return {
                    name: player.name || '',
                    gold: player.gold || 0,
                    weaponEnhance: player.equip?.weapon?.enhance || 0,
                    crafts: player.stats?.crafts || 0,
                    syntheses: player.stats?.syntheses || 0,
                    synthProtects: player.stats?.synthProtects || 0,
                    inventory: (player.inv || []).map((item) => ({
                        id: item.id,
                        name: item.name,
                        type: item.type,
                        tier: item.tier || 0,
                        enhance: item.enhance || 0,
                    })),
                };
            },
            getAscensionSnapshot: () => {
                const er = engineRef.current;
                return {
                    gameState: er.gameState,
                    name: er.player.name || '',
                    level: er.player.level || 0,
                    prestigeRank: er.player.meta?.prestigeRank || 0,
                    essence: er.player.meta?.essence || 0,
                    bonusAtk: er.player.meta?.bonusAtk || 0,
                    bonusHp: er.player.meta?.bonusHp || 0,
                    bonusMp: er.player.meta?.bonusMp || 0,
                    inventoryCount: er.player.inv?.length || 0,
                    inventoryIds: (er.player.inv || []).map((item) => item.id),
                    relicCount: er.player.relics?.length || 0,
                    ascensionRuleId: er.player.meta?.ascensionRule?.ruleId ?? null,
                    ladderRank: er.player.meta?.rank || 0,
                    ascensionSecondModifier: er.player.meta?.ascensionRule?.secondModifier ?? null,
                    challengeModifiers: [...(er.player.challengeModifiers || [])],
                };
            },
            getMirrorSnapshot: () => {
                const player = engineRef.current.player;
                return {
                    essence: player.meta?.essence || 0,
                    mirror: { ...(player.meta?.mirror || {}) },
                };
            },
            getCrystalExchangeSnapshot: () => {
                const player = engineRef.current.player;
                return {
                    premiumCurrency: player.premiumCurrency || 0,
                    maxInv: player.maxInv || 20,
                    synthProtects: player.stats?.synthProtects || 0,
                    reviveTokens: player.reviveTokens || 0,
                    cosmeticTitles: [...(player.stats?.cosmeticTitles || [])],
                    titles: [...(player.titles || [])],
                };
            },
            getProgressionAcceptanceSnapshot: () => {
                const player = engineRef.current.player;
                const fullStats = fullStatsRef.current;
                return {
                    job: player.job || '',
                    level: player.level || 0,
                    hp: player.hp || 0,
                    maxHp: fullStats?.maxHp || player.maxHp || 0,
                    mp: player.mp || 0,
                    maxMp: fullStats?.maxMp || player.maxMp || 0,
                    gold: player.gold || 0,
                    skillChoices: { ...(player.skillChoices || {}) },
                    codexClaimed: [...(player.stats?.codexClaimed || [])],
                    codexBonusAtk: player.stats?.codexBonusAtk || 0,
                    signatureSet: fullStats?.activeSignatureSet?.name || '',
                    relicSynergies: (fullStats?.activeSynergies || []).map((synergy) => synergy.label),
                };
            },
            getDomMetrics: () => {
                const rect = (node: Element | null | undefined): DomBoundsSnapshot | null => {
                    if (!(node instanceof HTMLElement)) return null;
                    const bounds = node.getBoundingClientRect();
                    return {
                        top: Math.round(bounds.top),
                        bottom: Math.round(bounds.bottom),
                        left: Math.round(bounds.left),
                        right: Math.round(bounds.right),
                        width: Math.round(bounds.width),
                        height: Math.round(bounds.height),
                    };
                };

                const panel = document.querySelector('[data-testid="terminal-panel"]');
                const scrollViewport = panel?.querySelector('.custom-scrollbar');
                const firstLog = panel?.querySelector('.aether-log-row');
                const archiveButton = document.querySelector('[data-testid="mobile-console-open-archive"]');
                const panelStyle = panel instanceof HTMLElement ? window.getComputedStyle(panel) : null;
                const scrollStyle = scrollViewport instanceof HTMLElement ? window.getComputedStyle(scrollViewport) : null;

                return {
                    viewport: {
                        width: window.innerWidth,
                        height: window.innerHeight,
                        documentWidth: document.documentElement.scrollWidth,
                    },
                    safeArea: {
                        top: getComputedStyle(document.documentElement).getPropertyValue('--aether-safe-area-top').trim(),
                        bottom: getComputedStyle(document.documentElement).getPropertyValue('--aether-safe-area-bottom').trim(),
                    },
                    panel: rect(panel),
                    scrollViewport: rect(scrollViewport),
                    archiveButton: rect(archiveButton),
                    firstLog: rect(firstLog),
                    panelStyle: panelStyle ? {
                        display: panelStyle.display,
                        flexDirection: panelStyle.flexDirection,
                        justifyContent: panelStyle.justifyContent,
                        alignItems: panelStyle.alignItems,
                        paddingTop: panelStyle.paddingTop,
                        paddingBottom: panelStyle.paddingBottom,
                    } : null,
                    scrollStyle: scrollStyle ? {
                        display: scrollStyle.display,
                        flex: scrollStyle.flex,
                        alignSelf: scrollStyle.alignSelf,
                        marginTop: scrollStyle.marginTop,
                        marginBottom: scrollStyle.marginBottom,
                    } : null,
                    panelChildren: panel instanceof HTMLElement
                        ? Array.from(panel.children).map((child) => ({
                            tag: child.tagName,
                            className: child.className,
                            position: window.getComputedStyle(child).position,
                            ...rect(child),
                        }))
                        : [],
                    scrollTop: scrollViewport instanceof HTMLElement ? Math.round(scrollViewport.scrollTop) : null,
                    scrollHeight: scrollViewport instanceof HTMLElement ? Math.round(scrollViewport.scrollHeight) : null,
                    clientHeight: scrollViewport instanceof HTMLElement ? Math.round(scrollViewport.clientHeight) : null,
                };
            },
            getPerfSnapshot: () => getPerfSnapshot(),
            markPerf: (name: string) => markPerf(name),
            resetGame: () => engineRef.current.actions.reset?.(),
            flushLocalSave: () => engineRef.current.flushLocalSave(),
            triggerPlatformBack: () => handlePlatformBack?.() ?? false,
            armNextCombatSeed: (seed: number) => {
                if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) return false;
                document.documentElement.dataset.aetheriaCombatSeed = String(seed);
                return true;
            },
            armNextExploreSeed: (seed: number) => {
                if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) return false;
                document.documentElement.dataset.aetheriaExploreSeed = String(seed);
                return true;
            },
            sendCommand: (command: string) => engineRef.current.handleCommand(command),
            setSideTab: (tab: string) => engineRef.current.actions.setSideTab?.(tab),
            setFieldRoadEnabled: (on: boolean) => engineRef.current.actions.setFieldRoadEnabled?.(on),
            setWorldShellEnabled: (on: boolean) => engineRef.current.actions.setWorldShellEnabled?.(on),
            setForestSliceEnabled: (on: boolean) => engineRef.current.actions.setForestSliceEnabled?.(on),
            // cycle 605: 4 defaults batch 제거 (gold/materialCount/weaponEnhance
            //   inner + outer {}) — 3 production caller (smoke-gameplay:275/279/
            //   283) 모두 완전 object 명시 (3 fields 모두 전달)이라 outer/inner
            //   defaults 모두 도달 불가. cycle 561 buildProceduralOutcome 동일
            //   패턴 (outer + inner destructure defaults 동시 정리).
            seedEnhanceScenario: ({ gold, materialCount, weaponEnhance, forestSlice, comboEffect }: {
                gold: number;
                materialCount: number;
                weaponEnhance: number;
                forestSlice?: boolean;
                comboEffect?: string;
            }) => {
                const er = engineRef.current;
                const preservedInventory = (er.player.inv || []).filter((item) => item?.name !== CONSTANTS.ENHANCE_MATERIAL_NAME);
                const seededMaterials = Array.from({ length: materialCount }, (_, index): Item => ({
                    id: `smoke-enhance-material-${index}`,
                    name: CONSTANTS.ENHANCE_MATERIAL_NAME,
                    type: 'mat',
                    price: 40,
                    desc: '테스트용 강화 재료',
                    desc_stat: CONSTANTS.ENHANCE_MATERIAL_NAME,
                }));
                // cycle W8-Z6: fallback의 `atk`는 Item 도메인 필드가 아니다(무기 기본 공격력은
                //   `val`) — er.player.equip.weapon이 항상 존재하는 실제 플로우에서는 이
                //   분기가 도달되지 않지만, 타입을 닫으면서 실제 producer 필드(`val`)로 고쳤다.
                const nextWeapon: Item = er.player.equip?.weapon || {
                    name: '테스트 검',
                    type: 'weapon',
                    tier: 1,
                    val: 4,
                    enhance: 0,
                };

                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        gold,
                        ...(forestSlice ? { settings: { ...(er.player.settings || {}), forestSlice: true } } : {}),
                        ...(comboEffect ? { relics: RELICS.filter((relic) => RELIC_SYNERGIES.find((syn) => syn.bonus.effect === comboEffect)?.requires.includes(relic.name ?? '')).map((relic) => ({ ...relic })) } : {}),
                        inv: [...preservedInventory, ...seededMaterials],
                        equip: {
                            ...er.player.equip,
                            weapon: { ...nextWeapon, enhance: weaponEnhance },
                        },
                    },
                });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'equipment' });
            },
            seedItemInvestmentScenario: () => {
                const er = engineRef.current;
                const recipe = DB.ITEMS.recipes.find((entry) => entry.id === 'r1');
                const recipeMaterials = (recipe?.inputs || []).flatMap((input) => (
                    Array.from({ length: input.qty ?? 0 }, (_, index): Item => ({
                        id: `investment-${input.name}-${index}`,
                        name: input.name,
                        type: 'mat',
                    }))
                ));
                const enhanceMaterials = Array.from({ length: 5 }, (_, index): Item => ({
                    id: `investment-enhance-${index}`,
                    name: CONSTANTS.ENHANCE_MATERIAL_NAME,
                    type: 'mat',
                }));
                const synthesisItems = DB.ITEMS.weapons
                    .filter((item) => item.tier === 2)
                    .slice(0, 3)
                    .map((item, index) => ({ ...item, id: `investment-synth-${index}` }));

                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        name: er.player.name || '정비 검증',
                        job: '모험가',
                        level: Math.max(2, er.player.level || 1),
                        loc: '시작의 마을',
                        gold: 5_000,
                        premiumCurrency: 0,
                        inv: [...recipeMaterials, ...enhanceMaterials, ...synthesisItems],
                        equip: {
                            ...er.player.equip,
                            weapon: {
                                id: 'investment-equipped-weapon',
                                name: '낡은 단검',
                                type: 'weapon',
                                hands: 1,
                                tier: 1,
                                val: 4,
                                enhance: 0,
                                jobs: ['모험가'],
                            },
                        },
                        stats: {
                            ...(er.player.stats || {}),
                            synthProtects: 1,
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.CRAFTING });
            },
            seedSeasonJourneyScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        seasonPass: {
                            xp: 650,
                            tier: 3,
                            claimed: [1, 2],
                            isPremium: false,
                            seasonId: 'S1',
                        },
                    },
                });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'pass' });
            },
            seedGraveRecoveryScenario: () => {
                const er = engineRef.current;
                const now = Date.now();
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        name: er.player.name || '이리엘',
                        job: er.player.job || '모험가',
                        loc: '시작의 마을',
                        gold: 120,
                        stats: {
                            ...er.player.stats,
                            deaths: Math.max(3, er.player.stats?.deaths || 0),
                        },
                    },
                });
                er.dispatch({
                    type: AT.SET_GRAVE,
                    payload: [
                        {
                            loc: '고요한 숲',
                            gold: 72,
                            items: [
                                { id: 'grave-smoke-bow', name: '숲길 사냥활', type: 'weapon', tier: 2 },
                                { id: 'grave-smoke-potion', name: '초급 회복 물약', type: 'hp', tier: 1 },
                            ],
                            timestamp: now - 60_000,
                        },
                        {
                            loc: '시작의 마을',
                            gold: 24,
                            // cycle W8-Z6: 'accessory'는 ItemType 9종에 없다(실제 데이터에도 0건) —
                            //   가장 가까운 실제 카테고리인 'mat'로 고쳤다(회수 패널은 name만 읽는다).
                            items: [{ id: 'grave-smoke-ring', name: '여행자의 반지', type: 'mat', tier: 2 }],
                            timestamp: now,
                        },
                    ],
                });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'graves' });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedAscensionJourneyScenario: (prestigeRank = 2, receiptKey, mirrorFullTree, conqueredBaseRules) => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        ...(conqueredBaseRules ? {
                            stats: {
                                ...(er.player.stats || {}),
                                ruleConquestRanks: ASCENSION_RULES.map((_, index) => index + 1),
                                ruleConquestRuleIds: ASCENSION_RULES.map((rule) => rule.id),
                            },
                        } : {}),
                        name: '리베아',
                        gender: er.player.gender || 'female',
                        job: '팔라딘',
                        level: 50,
                        loc: '마왕성',
                        gold: 12_480,
                        inv: [
                            { id: 'ascension-smoke-blade', name: '성검 에테르니아', type: 'weapon', tier: 5 },
                            { id: 'ascension-smoke-potion', name: '대회복 물약', type: 'hp', tier: 3 },
                        ],
                        // effect: Relic은 판별 유니온이라 val 없는 유물도 effect가 필수다.
                        //   전투에 쓰이지 않는 시나리오라 매개변수 없는 valueless effect로 채운다.
                        relics: [{ id: 'ascension-smoke-relic', name: '용기의 문장', rarity: 'legendary', effect: 'mp_restore_battle' }],
                        meta: {
                            ...er.player.meta,
                            prestigeRank,
                            essence: mirrorFullTree ? 9_000 : 180,
                            bonusAtk: 10,
                            bonusHp: 50,
                            bonusMp: 30,
                            mirror: mirrorFullTree
                                ? Object.fromEntries(MIRROR_NODES.map((node) => [node.id, node.maxLevel]))
                                : { start_gold: 2 },
                            ...(typeof receiptKey === 'string' ? {
                                rank: 400,
                                endgame: {
                                    version: 1 as const, primalShards: 0, legacyInventoryMigrated: true, trueEndingSeen: false,
                                    ...(er.player.meta?.endgame || {}),
                                    lastEndgameReceiptKey: receiptKey,
                                },
                            } : {}),
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.ASCENSION });
            },
            seedTrueEndingJourneyScenario: () => {
                const er = engineRef.current;
                const basePlayer = structuredClone(INITIAL_STATE.player);
                const signatureWeapon = DB.ITEMS.weapons.find((item) => item.name === '성검 에테르니아');
                if (!signatureWeapon) return false;
                const meta: NonNullable<Player['meta']> = {
                    ...(basePlayer.meta || {}),
                    prestigeRank: 3,
                    essence: 640,
                    bonusAtk: 45,
                    bonusHp: 180,
                    bonusMp: 90,
                    // Wave 100: 이 회차를 빈 기준점에서 시작한 것으로 둔다 — 진 엔딩 화면의 "이번 회차 요약"이 새 각인을 센다.
                    cycleStart: { rank: 3, signatures: [], eliteTitles: 0 },
                    storyMilestones: { seen: ['first_death', 'first_job_change'], pending: [] },
                    endgame: {
                        version: 1,
                        primalShards: 2,
                        legacyInventoryMigrated: true,
                        lastEndgameReceiptKey: null,
                        trueEndingSeen: false,
                    },
                };
                const level = 75;
                const vitals = buildClassVitals(level, '전사', meta);
                // 의도적인 구형(v1) classJourney 픽스처 — true-ending-new-game-plus.spec.ts가
                //   이 원장을 시드해 마왕 처치 시 실제 마이그레이션 경로(utils/classJourney.ts,
                //   버전 2 승격)가 정확히 동작하는지 검증한다(`expect(initial.classJourney
                //   .version).toBe(1)`). `version`은 `number`로 넓혀 리터럴 유니온 충돌
                //   (1 vs 2)을 캐스트가 통과하게 한다. `encounterDiscoveries: []`는 실제
                //   v1 세이브엔 없던 필드지만, 생산자(normalizeClassJourneyEncounterDiscoveries)
                //   가 없거나 빈 배열이나 동일하게 `[]`로 정규화하므로(있음/없음이 결과에
                //   드러나지 않음) 캐스트를 통과시키는 목적으로만 명시했다 — 이 스펙의 어떤
                //   단언도 두 표현을 구분하지 않는다.
                const classJourney = {
                    version: 1 as number,
                    sequence: 3,
                    byJob: {
                        전사: {
                            expeditionIds: ['true-ending-expedition-1'],
                            skillBranches: ['파워배시:A'],
                            signatureItems: ['성검 에테르니아'],
                            bossNames: ['마왕'],
                            regions: ['마왕성'],
                            encounterDiscoveries: [],
                            representativeExpeditionId: 'true-ending-expedition-1',
                            lastPlayedAt: 1_786_406_400_000,
                        },
                    },
                } as ClassJourneyLedger;
                const player = {
                    ...basePlayer,
                    name: '종언 검증',
                    gender: 'female',
                    job: '전사',
                    level,
                    hp: vitals.maxHp,
                    maxHp: vitals.maxHp,
                    mp: vitals.maxMp,
                    maxMp: vitals.maxMp,
                    atk: 1_000_000,
                    def: 1_000,
                    exp: 0,
                    nextExp: getLevelExpRequirement(level),
                    loc: '마왕성',
                    inv: [],
                    equip: {
                        weapon: { ...signatureWeapon, id: 'true-ending-ethernia' },
                        armor: structuredClone(basePlayer.equip?.armor || null),
                        offhand: null,
                    },
                    quests: [{ id: 87, progress: 0, isBounty: false }],
                    settings: { readabilityMode: 'high', equipmentDetailMode: 'full' },
                    classJourney,
                    meta,
                    stats: {
                        ...(basePlayer.stats || {}),
                        kills: 320,
                        bossKills: 24,
                        demonKingSlain: 3,
                        visitedMaps: ['시작의 마을', '마왕성'],
                        killRegistry: { 마왕: 3 },
                    },
                };
                const demonKing = {
                    ...structuredClone(DB.MONSTERS['마왕']),
                    name: '마왕',
                    baseName: '마왕',
                    level: 70,
                    hp: 1,
                    maxHp: 1,
                    atk: 1,
                    def: 0,
                    exp: 5_000,
                    gold: 9_999,
                    isBoss: true,
                    pattern: { guardChance: 0, heavyChance: 0 },
                };

                er.dispatch({ type: AT.RESET_GAME });
                er.dispatch({
                    type: AT.LOAD_DATA,
                    payload: { player, gameState: GS.IDLE, enemy: null, quickSlots: [null, null, null] },
                });
                er.dispatch({ type: AT.SET_ENEMY, payload: demonKing });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            weakenTrueBossForJourney: () => {
                const er = engineRef.current;
                if (er.gameState !== GS.COMBAT || er.enemy?.baseName !== '원시의 신') return false;
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: (enemy: Monster | null) => ({ ...enemy, hp: 1 }),
                });
                return true;
            },
            seedMirrorJourneyScenario: (fullTree) => {
                const er = engineRef.current;
                const fullMirror = Object.fromEntries(MIRROR_NODES.map((node) => [node.id, node.maxLevel]));
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        name: '리베아',
                        job: '모험가',
                        level: er.player.level || 1,
                        loc: '시작의 마을',
                        meta: {
                            ...er.player.meta,
                            essence: fullTree ? 10_000 : 220,
                            mirror: fullTree ? fullMirror : {
                                start_gold: 1,
                                campfire_rate: 1,
                            },
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'system' });
            },
            seedCrystalExchangeScenario: (balance: number) => {
                const er = engineRef.current;
                const premiumCurrency = Math.max(0, Number(balance) || 0);
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        name: '리베아',
                        job: '모험가',
                        level: er.player.level || 1,
                        loc: '시작의 마을',
                        premiumCurrency,
                        maxInv: 25,
                        reviveTokens: 1,
                        titles: [],
                        stats: {
                            ...(er.player.stats || {}),
                            synthProtects: 2,
                            cosmeticTitles: [],
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'system' });
            },
            seedSystemSettingsScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        name: '리베아',
                        job: '레인저',
                        level: 18,
                        loc: '시작의 마을',
                        premiumCurrency: 65,
                        settings: {
                            readabilityMode: 'standard',
                            equipmentDetailMode: 'auto',
                        },
                        // 2026-10 Wave 72: 정예 목격 칭호 둘 — 칭호 바꾸기 목록이 묶음으로 보이는지 화면에서 본다.
                        titles: ['wanderer', 'cartographer', 'chain_master', 'elite:고요한 숲', 'elite:수정 동굴'],
                        activeTitle: 'cartographer',
                        // effect/val: Relic은 effect가 판별자인 유니온이라 항상 필요하다.
                        //   desc 문구에 맞춰 가장 가까운 실제 effect로 채웠다(SystemTab은
                        //   desc 텍스트만 그대로 보여준다).
                        relics: [
                            {
                                id: 'system-settings-smoke-compass',
                                name: '길잡이의 나침반',
                                rarity: 'rare',
                                desc: '탐험 보상 +12%, 첫 이동 시 기력 8 회복',
                                effect: 'drop_rate',
                                val: 0.12,
                            },
                            {
                                id: 'system-settings-smoke-feather',
                                name: '바람깃 부적',
                                rarity: 'uncommon',
                                desc: '회피율 +4%',
                                effect: 'first_turn_evade',
                                val: 0.04,
                            },
                        ],
                        meta: {
                            ...er.player.meta,
                            essence: 220,
                            prestigeRank: 2,
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'system' });
            },
            seedProgressionAcceptanceScenario: () => {
                const er = engineRef.current;
                const signatureWeapon = DB.ITEMS.weapons.find((item) => item.name === '마왕의 대낫');
                const signatureArmor = DB.ITEMS.armors.find((item) => item.name === '암흑 군주의 망토');
                if (!signatureWeapon || !signatureArmor) return false;

                const discoveredWeapons = Object.fromEntries(
                    DB.ITEMS.weapons.slice(0, 5).map((item) => [item.name, { discovered: true }]),
                );
                // cycle W8-Z6: 3개 모두 실제 RELICS 항목이자 '원초의 분노' 시너지 요건
                //   (requires 이름 3종 일치)이다 — 예전엔 {id,name,rarity:'legendary'}만
                //   있는 가짜 객체였다(rarity도 실측과 다름: epic/epic/uncommon). Relic이
                //   effect를 판별자로 하는 유니온이라 값을 손으로 다시 지어내지 않고
                //   RELICS에서 그대로 찾아 쓴다(시너지는 이름 매칭이라 동작은 동일하다).
                const relicNames = ['고대의 분노', '드래곤 발톱', '광전사의 분노'];
                const foundRelics = relicNames
                    .map((name) => RELICS.find((relic) => relic.name === name))
                    .filter((relic): relic is Relic => relic !== undefined);
                if (foundRelics.length !== relicNames.length) return false;
                const relics = foundRelics.map((relic, index) => ({
                    ...relic,
                    id: `progression-acceptance-relic-${index}`,
                }));

                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        name: '성장 검증',
                        gender: er.player.gender || 'female',
                        job: '모험가',
                        level: 5,
                        exp: 0,
                        loc: '시작의 마을',
                        gold: 400,
                        hp: 120,
                        maxHp: 180,
                        mp: 25,
                        maxMp: 70,
                        equip: {
                            weapon: { ...signatureWeapon, id: 'progression-acceptance-weapon' },
                            armor: { ...signatureArmor, id: 'progression-acceptance-armor' },
                            offhand: null,
                        },
                        relics,
                        skillChoices: {},
                        stats: {
                            ...(er.player.stats || {}),
                            relicCount: relics.length,
                            codex: {
                                weapons: discoveredWeapons,
                                armors: {},
                                shields: {},
                                monsters: {},
                                recipes: {},
                                materials: {},
                            },
                            codexClaimed: [],
                            codexBonusAtk: 0,
                            codexBonusDef: 0,
                            codexBonusHp: 0,
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'stats' });
                return true;
            },
            seedClaimableQuestScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        loc: '시작의 마을',
                        level: 1,
                        exp: 0,
                        nextExp: 200,
                        gold: 200,
                        quests: [{ id: 1, progress: 3, isBounty: false }],
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedPostFirstStoryScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        loc: '시작의 마을',
                        level: 1,
                        exp: 60,
                        nextExp: 200,
                        quests: [],
                        stats: {
                            ...er.player.stats,
                            claimedQuestIds: [80],
                            kills: 1,
                            explores: 2,
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedTownRecoveryScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        loc: '시작의 마을',
                        level: 2,
                        hp: Math.max(1, Math.floor((er.player.maxHp || 180) * 0.4)),
                        gold: 500,
                        quests: [{ id: 1, progress: 1, isBounty: false }],
                        stats: {
                            ...er.player.stats,
                            kills: 1,
                            explores: 2,
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedTownSkyScenario: (loc: string, explores: number) => {
                if (DB.MAPS[loc]?.type !== 'safe') return false;
                const er = engineRef.current;
                er.dispatch({ type: AT.SET_PLAYER, payload: (p: Player) => ({ ...p, loc, stats: { ...p.stats, explores } }) });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedTownSpecialtyScenario: (loc, guests) => {
                const er = engineRef.current;
                er.dispatch({ type: AT.SET_PLAYER, payload: (p: Player) => ({ ...p, loc, level: 40, meal: null, townGuests: guests, challengeModifiers: [], fieldMap: null, settings: { ...(p.settings || {}), forestSlice: true } }) });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedLostGuestScenario: (id) => {
                const er = engineRef.current;
                const loc = TOWN_GUESTS[id].lostIn;
                const mapData = DB.MAPS[loc];
                const level = id === 'miner' ? 12 : 40;
                const base: Player = { ...er.player, loc, level, townGuests: [], challengeModifiers: [], fieldMap: null };
                const fresh = createFieldMapState(base, loc);
                const layout = getFieldNodeLayout(fresh, mapData);
                const guest = getLostGuest(base, layout);
                const fieldMap = guest && buildFieldQaBelowNode(fresh, layout, layout.nodes[guest.nodeId]);
                if (!guest || !fieldMap) return null;
                er.dispatch({ type: AT.SET_PLAYER, payload: { ...base, exp: 0, nextExp: getLevelExpRequirement(level), atk: id === 'miner' ? 60 : 900, status: [], activeExpedition: null, fieldMap } });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return guest.nodeId;
            },
            seedLivingTownScenario: (miner: boolean, forestSlice: boolean) => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => ({
                        ...p, loc: CONSTANTS.START_LOCATION, level: 8, job: DB.CLASSES[CONSTANTS.DEFAULT_JOB].next?.[0] ?? CONSTANTS.DEFAULT_JOB, meal: null, townGuests: miner ? ['miner'] : [],
                        firstVisitRewardMaps: [BALANCE.FIELD_CAVE.REGIONS[0]], settings: { ...(p.settings || {}), forestSlice },
                    }),
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedCompanionScenario: (loc: string, active: string | null, met: string[], level = 8, explores = 0) => {
                if (!DB.MAPS[loc]) return false;
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => {
                        const next: Player = {
                            ...p, loc, level, exp: 0, nextExp: getLevelExpRequirement(level), companions: { active, met }, townGuests: [], challengeModifiers: [], fieldMap: null,
                            activeExpedition: null, stats: { ...p.stats, explores, companionLedger: met }, settings: { ...(p.settings || {}), forestSlice: true },
                        };
                        return { ...next, fieldMap: isFieldMapRegion(loc, DB.MAPS[loc]) ? createFieldMapState(next, loc) : null };
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedPlazaScenario: (loc: string, entries: LeaderboardEntry[], explores = 0, duelist = undefined) => {
                if (DB.MAPS[loc]?.type !== 'safe') return false;
                const er = engineRef.current;
                er.dispatch({ type: AT.SET_LEADERBOARD, payload: entries });
                er.dispatch({ type: AT.SET_PLAYER, payload: (p: Player) => ({ ...p, ...duelist, loc, challengeModifiers: [], stats: { ...p.stats, explores } }) });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedWalkedFieldScenario: (loc: string, explores: number, pos: number) => {
                const er = engineRef.current;
                const base: Player = {
                    ...er.player, loc, level: 20, companions: undefined, townGuests: [], challengeModifiers: [], fieldMap: null, activeExpedition: null,
                    status: [], stats: { ...er.player.stats, explores, firstChestRelic: true },
                };
                const fresh = createFieldMapState(base, loc);
                const layout = getFieldNodeLayout(fresh, DB.MAPS[loc]);
                const visited = layout.nodes.map(({ id }) => id).filter((id) => id !== layout.summit);
                const openedChests = layout.nodes.flatMap(({ chestId }) => (chestId === undefined ? [] : [chestId]));
                er.dispatch({ type: AT.SET_PLAYER, payload: { ...base, exp: 0, nextExp: getLevelExpRequirement(20), fieldMap: { ...fresh, pos, visited, openedChests } } });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            setCompanions: (active: string | null, met: string[], grown = {}) => engineRef.current.dispatch({ type: AT.SET_PLAYER, payload: { companions: { active, met, ...grown } } }),
            seedRustleScenario: (loc: string) => {
                const er = engineRef.current;
                const base: Player = {
                    ...er.player, loc, level: 20, companions: { active: null, met: [] }, townGuests: [], challengeModifiers: [], fieldMap: null, activeExpedition: null,
                    status: [], settings: { ...(er.player.settings || {}), forestSlice: true }, stats: { ...er.player.stats, firstChestRelic: true },
                };
                for (let explores = 0; explores < 400; explores += 1) {
                    const fresh = createFieldMapState({ ...base, stats: { ...base.stats, explores } }, loc);
                    const layout = getFieldNodeLayout(fresh, DB.MAPS[loc]);
                    const spot = planRustle(layout, generateFieldRoad(layout));
                    const fieldMap = spot ? buildFieldQaBelowNode(fresh, layout, layout.nodes[spot.nodeId]) : null;
                    if (!spot || !fieldMap) continue;
                    er.dispatch({ type: AT.SET_ENEMY, payload: null });
                    er.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                    er.dispatch({ type: AT.SET_PLAYER, payload: { ...base, stats: { ...base.stats, explores }, fieldMap } });
                    er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                    return spot;
                }
                return null;
            },
            seedFieldSpurScenario: (loc: string, active: string | null, kind: FieldRoadSpur['kind']) => {
                const er = engineRef.current;
                const mapData = DB.MAPS[loc];
                const base: Player = {
                    ...er.player, loc, level: 20, companions: { active, met: active ? [active] : [] }, townGuests: [], challengeModifiers: [], fieldMap: null, activeExpedition: null,
                    status: [], settings: { ...(er.player.settings || {}), forestSlice: true }, stats: { ...er.player.stats, firstChestRelic: true },
                };
                for (let explores = 0; explores < 40; explores += 1) {
                    const fresh = createFieldMapState({ ...base, stats: { ...base.stats, explores } }, loc);
                    const layout = getFieldNodeLayout(fresh, mapData);
                    const spur = planFieldSpurs(generateFieldRoad(layout), layout).find((one) => one.kind === kind);
                    // 무리가 없는 층의 빈 길 노드 — 닿아도 싸움이 열리지 않는다
                    const node = spur ? layout.nodes[spur.nodeId] : null;
                    const fieldMap = node?.kind === 'path' && !planClimb(layout).packFloors.includes(node.row) ? buildFieldQaBelowNode(fresh, layout, node) : null;
                    if (!spur || !fieldMap) continue;
                    er.dispatch({ type: AT.SET_PLAYER, payload: { ...base, exp: 0, nextExp: getLevelExpRequirement(20), fieldMap } });
                    er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                    return { nodeId: spur.nodeId, cacheTile: spur.cacheTile };
                }
                return null;
            },
            seedFieldLandScenario: (loc: string) => {
                const er = engineRef.current;
                const base: Player = {
                    ...er.player, loc, level: 20, companions: undefined, townGuests: [], challengeModifiers: [], fieldMap: null, activeExpedition: null,
                    status: [], settings: { ...(er.player.settings || {}), forestSlice: true }, stats: { ...er.player.stats, firstChestRelic: true },
                    // 열쇠의 조우를 이기고 돌아올 수 있는 능력치
                    atk: 5000, maxHp: 5000, hp: 5000,
                };
                for (let explores = 0; explores < 40; explores += 1) {
                    const fresh = createFieldMapState({ ...base, stats: { ...base.stats, explores } }, loc);
                    const layout = getFieldNodeLayout(fresh, DB.MAPS[loc]);
                    const plan = planFieldLand(generateFieldRoad(layout), layout);
                    if (!plan) continue;
                    // 꼭대기와 열쇠의 조우만 남기고 모두 밟은 지도 — 걸어 다녀도 싸움이 열리지 않는다
                    const pos = plan.device?.nodeId ?? plan.spurs[0].nodeId;
                    const visited = layout.nodes.map(({ id }) => id).filter((id) => id !== layout.summit && id !== plan.keyNode);
                    const openedChests = layout.nodes.filter(({ kind }) => kind === 'chest').map(({ id }) => id);
                    er.dispatch({ type: AT.SET_PLAYER, payload: { ...base, exp: 0, nextExp: getLevelExpRequirement(20), fieldMap: { ...fresh, pos, visited, openedChests } } });
                    er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                    return { ...plan, pos };
                }
                return null;
            },
            seedWorldHudScenario: (loc: string, questTitle: string, gold: number) => {
                const er = engineRef.current;
                const quest = DB.QUESTS.find(({ title }) => title === questTitle);
                const questId = quest?.id;
                if (!DB.MAPS[loc] || questId === undefined) return false;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => ({ ...p, loc, gold, fieldMap: null, killStreak: 7, status: ['poison', 'curse'], quests: [{ id: questId, progress: 0 }] }),
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedAbyssScenario: (floor: number) => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => ({ ...p, loc: CONSTANTS.ABYSS_MAP_NAME, level: 60, atk: 9000, maxHp: 90000, hp: 90000, stats: { ...p.stats, abyssFloor: floor - 1 } }),
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return er.player.loc ?? null;
            },
            seedDailyMissionRewardScenario: () => {
                const er = engineRef.current;
                const dailyProtocol = createDailyProtocol(er.player, new Date());
                dailyProtocol.relicShards = 4;
                dailyProtocol.missions = dailyProtocol.missions.map((mission) => (
                    mission.type === 'goldSpend'
                        ? { ...mission, progress: mission.goal - 1 }
                        : mission
                ));

                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (player: Player) => ({
                        ...player,
                        stats: { ...player.stats, dailyProtocol },
                    }),
                });
                er.dispatch({
                    type: AT.UPDATE_DAILY_PROTOCOL,
                    payload: { type: 'goldSpend', amount: 1 },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedExpeditionDebriefScenario: () => {
                const er = engineRef.current;
                const endedAt = Date.now();
                const signatureWeapon = DB.ITEMS.weapons.find((item) => item.name === '성검 에테르니아');
                const armor = DB.ITEMS.armors.find((item) => item.name === '기사의 흉갑');
                if (!signatureWeapon || !armor) return false;

                const level = 20;
                const skillChoices = { '파워배시': 'A' };
                const baseVitals = buildClassVitals(level, '전사', er.player.meta || {});
                const startVitals = buildClassVitals(level - 1, '전사', er.player.meta || {});
                const equip = {
                    weapon: { ...signatureWeapon, id: 'smoke-journey-signature' },
                    armor: { ...armor, id: 'smoke-journey-armor' },
                    offhand: null,
                };
                const journeyPlayer = {
                    ...er.player,
                    job: '전사',
                    level,
                    exp: 0,
                    nextExp: getLevelExpRequirement(level),
                    maxHp: baseVitals.maxHp,
                    maxMp: baseVitals.maxMp,
                    skillChoices,
                    equip,
                };
                const journeyStats = calculateFullStats(journeyPlayer)!;
                const lowestHp = Math.floor(startVitals.maxHp * 0.3);
                const returnHp = journeyStats.maxHp;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        job: journeyPlayer.job,
                        level: journeyPlayer.level,
                        exp: journeyPlayer.exp,
                        nextExp: journeyPlayer.nextExp,
                        maxHp: journeyPlayer.maxHp,
                        maxMp: journeyPlayer.maxMp,
                        skillChoices,
                        equip,
                        hp: returnHp,
                        mp: journeyStats.maxMp,
                        loc: '시작의 마을',
                        activeExpedition: null,
                        quests: [{ id: 80, progress: 1, isBounty: false }],
                        expeditionFocusQuestIds: [80],
                        classJourney: classJourneyScenario(endedAt),
                        meta: {
                            ...er.player.meta,
                            storyMilestones: { seen: [], pending: ['first_safe_return'] },
                        },
                        lastExpeditionSummary: {
                            id: 'smoke-expedition-debrief',
                            startedAt: endedAt - (11 * 60_000),
                            endedAt,
                            origin: '시작의 마을',
                            destination: '고요한 숲',
                            lastLocation: '신성한 호수',
                            returnLocation: '시작의 마을',
                            returnReason: 'safe_return',
                            durationMs: 11 * 60_000,
                            startLevel: 19,
                            endLevel: 20,
                            expGained: 185,
                            goldDelta: 76,
                            battles: 4,
                            bossBattles: 1,
                            explores: 6,
                            newItems: ['초급 회복 물약', '초급 회복 물약'],
                            lostItemCount: 1,
                            completedQuests: ['첫 숲길 조사'],
                            lowestHp,
                            lowestHpPercent: Math.round((lowestHp / startVitals.maxHp) * 100),
                            returnHp,
                            maxHpAtReturn: baseVitals.maxHp,
                            reviewedAt: null,
                            job: '전사',
                            skillChoices,
                            equipmentNames: ['성검 에테르니아', '기사의 흉갑'],
                            bossNames: ['고대 호수의 수호신'],
                            signatureItems: ['성검 에테르니아'],
                            encounterDiscoveries: [encounterDiscoveryScenario],
                            // ExpeditionSummary 필수 필드 — 생산자(startExpedition/endExpedition)는
                            //   실제 진행 중이던 원정의 프로필을 싣는다. 이 시드는 원정을 거치지
                            //   않고 결과만 직접 주입하므로, 이 파일이 이미 쓰는 기본 프로필을
                            //   그대로 채운다(디브리핑 UI는 이 필드를 읽지 않는다).
                            progressionProfile: EXPLORATION_RHYTHM_PROFILE,
                        },
                    },
                });
                er.dispatch({ type: AT.SET_EXPEDITION_DEBRIEF_OPEN, payload: true });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedChapterRecapScenario: () => {
                if (testApi.seedExpeditionDebriefScenario() === false) return false;
                const er = engineRef.current;
                const expeditionId = 'smoke-expedition-debrief';
                const recap = (chapter: number, levelFrom: number, levelTo: number, moments: ChapterRecap['moments']): ChapterRecap => ({
                    chapter, passed: [], expeditionId, levelFrom, levelTo, explores: 18 + chapter, kills: 31 + chapter, bossKills: chapter, relics: 1, moments,
                });
                // 이름은 지역 데이터의 구역 보스에서 읽는다(지도 순서 앞의 셋). 직업은 바로 위 시드가 세운 직업이다 — 그 디스패치는 아직
                // engineRef에 반영되지 않았으므로 함수형 payload의 `p.job`으로 읽는다.
                const bosses = Object.values(DB.MAPS).map((map) => map?.boss).filter((boss): boss is string => typeof boss === 'string' && boss.length > 0).slice(0, 3);
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => {
                        const currentRun = p.stats?.currentRun;
                        if (!currentRun) return p;
                        const jobMoment: ChapterRecap['moments'] = p.job ? [{ kind: 'job', job: p.job }] : [];
                        const chapters = {
                            ...createChapterProgress(p.stats),
                            reached: 4,
                            recaps: [
                                recap(1, 1, 8, [{ kind: 'story', count: 1 }]),
                                recap(2, 8, 15, [{ kind: 'areaBoss', names: bosses.slice(0, 2), more: 1 }, ...jobMoment, { kind: 'signature', count: 1 }]),
                                recap(3, 15, 20, [{ kind: 'areaBoss', names: bosses.slice(1, 3), more: 2 }, { kind: 'hunt', count: 2 }, { kind: 'eliteTitle', count: 3 }]),
                            ],
                        };
                        // 장 결산만 시험한다 — 4장 선물은 받은 것으로 둬 정리 시트를 닫은 뒤 선물 화면이 뜨지 않게 한다.
                        return { ...p, stats: { ...p.stats, currentRun: { ...currentRun, chapters, chapterPicks: [4] } } };
                    },
                });
                return true;
            },
            seedChapterPickScenario: (reached = 4) => {
                const er = engineRef.current;
                const weapon = DB.ITEMS.weapons.find((item: Item) => !item.prefixed);
                const armor = DB.ITEMS.armors.find((item: Item) => !item.prefixed);
                if (!weapon || !armor) return false;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => {
                        const currentRun = p.stats?.currentRun;
                        if (!currentRun) return p;
                        const chapters = { ...createChapterProgress(p.stats), reached };
                        return {
                            ...p,
                            loc: CONSTANTS.START_LOCATION,
                            equip: {
                                ...p.equip,
                                weapon: { ...weapon, id: 'e2e_chapter_pick_weapon', enhance: 0 },
                                armor: { ...armor, id: 'e2e_chapter_pick_armor', enhance: 0 },
                            },
                            stats: { ...p.stats, currentRun: { ...currentRun, chapters, chapterPicks: [] } },
                        };
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedMilestoneStoryScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        loc: '시작의 마을',
                        activeExpedition: null,
                        lastExpeditionSummary: null,
                        meta: {
                            ...er.player.meta,
                            storyMilestones: { seen: [], pending: ['first_job_change'] },
                        },
                    },
                });
                er.dispatch({ type: AT.SET_EXPEDITION_DEBRIEF_OPEN, payload: false });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedClassJourneyScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: { classJourney: classJourneyScenario() },
                });
                return true;
            },
            seedFirstDeathStoryScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        meta: {
                            ...er.player.meta,
                            storyMilestones: { seen: [], pending: ['first_death'] },
                        },
                    },
                });
                er.dispatch({ type: AT.SET_RUN_SUMMARY, payload: runSummaryScenario });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.DEAD });
            },
            seedAbandonableQuestScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        loc: '시작의 마을',
                        level: 2,
                        quests: [{ id: 110, progress: 2, isBounty: false }],
                        stats: {
                            ...er.player.stats,
                            claimedQuestIds: [80],
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedActiveBountyPresentationScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        loc: '시작의 마을',
                        level: 1,
                        quests: [{
                            id: 'bounty-presentation',
                            title: '[현상수배] 물의 정령 토벌',
                            desc: '물의 정령 8마리를 처치하라.',
                            target: '물의 정령',
                            goal: 8,
                            progress: 0,
                            reward: { exp: 16, gold: 24 },
                            isBounty: true,
                        }],
                        expeditionFocusQuestIds: ['bounty-presentation'],
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedExpeditionMissionLoadoutScenario: () => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        loc: '시작의 마을',
                        level: 4,
                        hp: er.player.maxHp,
                        quests: [
                            { id: 80, progress: 0, isBounty: false },
                            { id: 1, progress: 1, isBounty: false },
                            { id: 2, progress: 1, isBounty: false },
                            { id: 3, progress: 0, isBounty: false },
                        ],
                        expeditionFocusQuestIds: [80, 1, 2],
                        activeExpedition: null,
                        stats: {
                            ...er.player.stats,
                            claimedQuestIds: [],
                            visitedMaps: ['시작의 마을', '고요한 숲'],
                        },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            },
            seedCombatFocusScenario: (bossMode: boolean) => {
                const er = engineRef.current;
                const isBoss = bossMode === true;
                const testPotion: Item = {
                    id: 'smoke-combat-heal',
                    name: '회복 물약',
                    type: 'hp',
                    val: 50,
                    desc: '생명 50 회복',
                    desc_stat: '생명 50 회복',
                };
                const inv = (er.player.inv || []).some((item) => item.id === testPotion.id)
                    ? er.player.inv
                    : [...(er.player.inv || []), testPotion];
                const scenarioPatch = {
                    loc: isBoss ? '신성한 호수' : '고요한 숲',
                    level: isBoss ? 35 : er.player.level,
                    mp: Math.max(10, er.player.mp || 0),
                    inv,
                };
                const scenarioPlayer = { ...er.player, ...scenarioPatch };
                const effectiveMaxHp = calculateFullStats(scenarioPlayer)!.maxHp;

                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        ...scenarioPatch,
                        hp: Math.max(1, effectiveMaxHp - 1),
                    },
                });
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: {
                        name: isBoss ? '고대 호수의 수호신' : '정예 숲의 정령',
                        baseName: isBoss ? '고대 호수의 수호신' : '숲의 정령',
                        level: isBoss ? 35 : 2,
                        hp: isBoss ? 3200 : 134,
                        maxHp: isBoss ? 3200 : 134,
                        atk: isBoss ? 120 : 16,
                        def: isBoss ? 54 : 5,
                        exp: isBoss ? 2400 : 24,
                        gold: isBoss ? 1800 : 18,
                        isElite: !isBoss,
                        isBoss,
                        pattern: { heavyChance: isBoss ? 0.4 : 0.2, guardChance: isBoss ? 0.45 : 0.1 },
                    },
                });
                [
                    ['event', '숲의 기운이 짙어집니다.'],
                    ['warning', '정예 개체가 길을 막았습니다.'],
                    ['combat', `${isBoss ? '고대 호수의 수호신' : '정예 숲의 정령'} 등장!`],
                    // 실제 기록처럼 감기는 줄 — 낮은 화면에서 세 줄 소식이 칸을 넘는지 재는 e2e(ticker-strip-fit)가 이 길이에 기댄다.
                    ['combat', '적의 움직임을 살핍니다 — 가지를 휘감으며 숨을 고르는 정령의 발밑에서 젖은 흙이 천천히 솟아오릅니다.'],
                ].forEach(([type, text], index) => {
                    er.dispatch({
                        type: AT.ADD_LOG,
                        payload: { id: `combat-focus-${Date.now()}-${index}`, type, text },
                    });
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            seedBossChargeScenario: (bossName: string, mapName: string, partialDamage = 0) => {
                const er = engineRef.current;
                const profile = DB.MONSTERS[bossName];
                if (!profile?.mechanics?.charge || !DB.MAPS[mapName]) return false;
                const scenarioPlayer = { ...er.player, loc: mapName, level: 35 };
                const fullStats = calculateFullStats(scenarioPlayer)!;
                er.dispatch({ type: AT.SET_PLAYER, payload: { loc: mapName, level: 35, hp: fullStats.maxHp, mp: fullStats.maxMp } });
                const maxHp = 3200;
                const dealt = Math.max(0, Math.floor(Number(partialDamage) || 0));
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: {
                        name: bossName, baseName: bossName, level: 35, hp: maxHp - dealt, maxHp, atk: 120, def: 54, exp: 2400, gold: 1800,
                        isBoss: true, pattern: { heavyChance: 0.4, guardChance: 0.45 }, mechanics: profile.mechanics,
                        actionCount: 3, chargeArmed: true, chargeHpMark: maxHp,
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            seedStageMatchupScenario: (job: string, monsterName: string, mapName: string, rank = 'normal', enemyHp = 400, foe = {}) => {
                const er = engineRef.current;
                if (!DB.CLASSES[job] || !DB.MONSTERS[monsterName] || !DB.MAPS[mapName]) return false;
                const scenarioPlayer = { ...er.player, job, loc: mapName, level: 20 };
                const { maxHp, maxMp } = calculateFullStats(scenarioPlayer)!;
                er.dispatch({ type: AT.SET_PLAYER, payload: { job, loc: mapName, level: 20, hp: maxHp, mp: maxMp } });
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: {
                        name: monsterName, baseName: monsterName, level: 20, hp: enemyHp, maxHp: 400, atk: 24, def: 5, exp: 24, gold: 18,
                        isElite: rank === 'elite', isBoss: rank === 'boss', pattern: { heavyChance: foe.heavyChance ?? 0.2, guardChance: 0 },
                        ...(foe.resistance ? { resistance: foe.resistance } : {}),
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            seedChapterBossRuleScenario: (bossName: string, mapName: string) => {
                const er = engineRef.current;
                if (!isChapterRuleBossName(bossName) || !DB.MAPS[mapName]) return false;
                const scenarioPlayer = { ...er.player, loc: mapName, level: 40 };
                const fullStats = calculateFullStats(scenarioPlayer)!;
                er.dispatch({ type: AT.SET_PLAYER, payload: { loc: mapName, level: 40, hp: fullStats.maxHp, mp: fullStats.maxMp } });
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: {
                        name: bossName, baseName: bossName, level: 40, hp: 4000, maxHp: 4000, atk: 60, def: 40, exp: 2400, gold: 1800,
                        isBoss: true, pattern: { heavyChance: 0.2, guardChance: 0.2 },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            seedSwiftVictoryScenario: (levelUp = false) => {
                const er = engineRef.current;
                const species = er.player.loc ? DB.MAPS[er.player.loc]?.monsters?.[0] : undefined;
                if (er.gameState !== GS.IDLE || !species) return false;
                const exp = levelUp ? (er.player.nextExp ?? 1) - 1 : 0;
                const scenarioPlayer = { ...er.player, exp, inv: (er.player.inv || []).slice(0, 5) };
                const fullStats = calculateFullStats(scenarioPlayer)!;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: { exp, inv: scenarioPlayer.inv, hp: fullStats.maxHp, mp: fullStats.maxMp },
                });
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: {
                        name: species,
                        baseName: species,
                        level: 1,
                        hp: 1,
                        maxHp: 1,
                        atk: 1,
                        def: 0,
                        exp: 1,
                        gold: 1,
                        pattern: { heavyChance: 0, guardChance: 0 },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            seedAutoExploreScenario: () => {
                const er = engineRef.current;
                // 지도가 아닌 사냥 지역 · 기본 직업의 첫 전직(데이터에서 읽는다).
                // 2026-11 오버월드 3단계: 사냥 지역은 모두 지도 지역이라(연속 탐험 대신 자동 걷기 · 지도 자동 탐험) 연속 탐험이
                // 남는 곳은 지도가 아닌 사냥 지역(혼돈의 심연)뿐이다.
                const loc = Object.keys(DB.MAPS)
                    .find((name) => DB.MAPS[name]?.type !== 'safe' && (DB.MAPS[name]?.monsters?.length ?? 0) > 0
                        && !isFieldMapRegion(name, DB.MAPS[name]));
                const job = DB.CLASSES[CONSTANTS.DEFAULT_JOB]?.next?.[0];
                if (!loc || !job) return false;
                const patch = {
                    job,
                    loc,
                    level: 10,
                    exp: 0,
                    nextExp: getLevelExpRequirement(10),
                    atk: 500,
                    inv: (er.player.inv || []).slice(0, 5),
                    status: [],
                    activeExpedition: null,
                };
                const fullStats = calculateFullStats({ ...er.player, ...patch })!;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: { ...patch, hp: fullStats.maxHp, mp: fullStats.maxMp },
                });
                er.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedFieldMapScenario: (kind: FieldMapSeedKind = 'walk') => {
                const er = engineRef.current;
                // 3단계: biome · door는 숲이 아닌 바이옴의 지역(구역 보스가 있는 첫 지역), 나머지는 첫 지도 지역(고요한 숲).
                //   trait(지도 갈래)는 카드가 셋이고 정예가 많은 지도가 있는 지역, mimic은 미믹이 나오는 첫 지역(초반 구간 밖)이다.
                const loc = kind === 'biome' || kind === 'door' ? pickFieldQaBiomeRegion()
                    : kind === 'trait' ? pickFieldQaTraitRegion(er.player)
                        : kind === 'mimic' ? pickFieldQaMimicRegion() : BALANCE.FIELD_MAP_REGIONS[0];
                const mapData = loc ? DB.MAPS[loc] : null;
                const job = DB.CLASSES[CONSTANTS.DEFAULT_JOB]?.next?.[0];
                if (!loc || !mapData || !job || !isFieldMapRegion(loc, mapData)) return false;
                const level = typeof mapData.level === 'number' ? Math.max(10, mapData.level + 2) : 10;
                const created = createFieldMapState({ ...er.player, fieldMap: null }, loc);
                // 클리어한 지역의 새 지도는 성격을 고를 수 있다 — 갈래 시드(trait)만 고르기 전이고 나머지는 보통 지도를 고른 뒤다.
                const fresh = kind === 'cleared' || kind === 'paid' ? { ...created, trait: 'plain' as const } : created;
                const layout = getFieldNodeLayout(fresh, mapData);
                const allChests = layout.nodes.flatMap((node) => (node.chestId === undefined ? [] : [node.chestId])).sort((a, b) => a - b);
                const fieldMap = kind === 'mimic' ? buildFieldQaMimicMap(fresh, layout)
                    : kind === 'opened' ? { ...fresh, openedChests: allChests }
                        : kind === 'door' ? buildFieldQaSummitMap(fresh, layout)
                            : kind === 'firstChest' ? buildFieldQaBesideChestMap(fresh, layout)
                                : fresh;
                if (!fieldMap) return false;
                const patch = {
                    job,
                    loc,
                    level,
                    exp: 0,
                    nextExp: getLevelExpRequirement(level),
                    atk: 500,
                    inv: (er.player.inv || []).slice(0, 5),
                    status: [],
                    activeExpedition: null,
                    fieldMap,
                    fieldClearedRegions: kind === 'cleared' || kind === 'paid' || kind === 'trait' ? [loc] : [],
                    ...(kind === 'firstChest' ? { relics: [], meta: { ...er.player.meta, prestigeRank: 0 } } : {}),
                    stats: {
                        ...er.player.stats,
                        // 첫 여정의 첫 상자는 firstChest 시드만 — 나머지는 이미 받은 계정이다(상자가 유물 선택을 열지 않는다).
                        firstChestRelic: kind === 'firstChest' ? undefined : true,
                        ...(kind === 'firstChest' ? { deaths: 0, relicCount: 0 } : {}),
                        fieldAutoRuns: kind === 'paid'
                            ? { day: getProtocolDayKey(new Date()), used: BALANCE.FIELD_AUTO_RUNS_PER_DAY }
                            : undefined,
                        // 보스 문은 그 지역 게이지가 찼을 때만 열린다.
                        ...(kind === 'door' ? { bossGauge: { ...(er.player.stats?.bossGauge || {}), [loc]: 1 } } : {}),
                    },
                    ...(kind === 'paid' ? { gold: 100_000 } : {}),
                    // 미믹 시드는 처치 보상을 보는 시험이다 — 미믹은 초반 구간 밖(신성한 호수 Lv7, 공격력 ×2.5)이라 기본 생명으로는 진다.
                    // 바이옴 시드는 지도 쪽 멈춤을 보는 시험이다 — 조우 한 번에 생명이 자동 걷기 문턱(50%) 아래로 내려가면 다시 켜도 곧바로 멈춘다.
                    ...(kind === 'mimic' || kind === 'biome' ? { maxHp: 5_000 } : {}),
                    // 지도 전체를 도는 시험이다 — 가방이 차면 자동 걷기 · 자동 탐험이 꺼진다.
                    ...(kind === 'opened' || kind === 'biome' ? { maxInv: 60 } : {}),
                };
                const fullStats = calculateFullStats({ ...er.player, ...patch })!;
                er.dispatch({ type: AT.SET_PENDING_RELICS, payload: null });
                er.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                er.dispatch({ type: AT.SET_ENEMY, payload: null });
                er.dispatch({
                    type: AT.SET_PLAYER,
                    // weary — 자동 걷기의 생명 문턱(기본 50%) 아래에서 시작한다.
                    payload: { ...patch, hp: kind === 'weary' ? Math.floor(fullStats.maxHp * 0.4) : fullStats.maxHp, mp: fullStats.maxMp },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedNodeMapScenario: (kind: NodeMapSeedKind = 'walk') => {
                const er = engineRef.current;
                const loc = kind === 'door' ? pickFieldQaBiomeRegion() : BALANCE.FIELD_MAP_REGIONS[0];
                const mapData = loc ? DB.MAPS[loc] : null;
                const job = DB.CLASSES[CONSTANTS.DEFAULT_JOB]?.next?.[0];
                if (!loc || !mapData || !job || !isFieldMapRegion(loc, mapData)) return false;
                const fresh = createFieldMapState({ ...er.player, fieldMap: null }, loc);
                const layout = getFieldNodeLayout(fresh, mapData);
                const level = typeof mapData.level === 'number' ? Math.max(10, mapData.level + 2) : 10;
                const patch = {
                    job,
                    loc,
                    level,
                    exp: 0,
                    nextExp: getLevelExpRequirement(level),
                    atk: 500,
                    inv: (er.player.inv || []).slice(0, 5),
                    status: [],
                    activeExpedition: null,
                    fieldMap: kind === 'walk' ? fresh : buildFieldQaSummitMap(fresh, layout),
                    fieldClearedRegions: [],
                    stats: {
                        ...er.player.stats,
                        firstChestRelic: true,
                        ...(kind === 'door' ? { bossGauge: { ...(er.player.stats?.bossGauge || {}), [loc]: 1 } } : {}),
                    },
                };
                const fullStats = calculateFullStats({ ...er.player, ...patch })!;
                er.dispatch({ type: AT.SET_PENDING_RELICS, payload: null });
                er.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                er.dispatch({ type: AT.SET_ENEMY, payload: null });
                er.dispatch({ type: AT.SET_PLAYER, payload: { ...patch, hp: fullStats.maxHp, mp: fullStats.maxMp } });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedForestSliceScenario: (kind: ForestSliceSeedKind, region?: string) => {
                const er = engineRef.current;
                const loc = region ?? BALANCE.FOREST_SLICE.REGIONS[0];
                const mapData = DB.MAPS[loc];
                if (!mapData || !BALANCE.FOREST_SLICE.REGIONS.includes(loc)) return false;
                const regionLevel = Number([mapData.level].flat()[0]) || 1;
                const first = createFieldMapState({ ...er.player, fieldMap: null }, loc);
                const layoutFor = (seed: number) => getFieldNodeLayout({ ...first, seed }, mapData);
                const seeds = Array.from({ length: 50 }, (_, index) => (first.seed + index) >>> 0);
                const fieldMap = kind === 'summit'
                    ? buildFieldQaClimbedSummit(first, layoutFor(first.seed))
                    : seeds.map((seed) => buildFieldQaBelowClimbNode({ ...first, seed }, layoutFor(seed), kind === 'altar' ? 'altar' : 'pack')).find(Boolean);
                if (!fieldMap) return false;
                const level = (kind === 'slash' ? BALANCE.FOREST_SLICE.OUTLEVEL_GAP + 5 : 3) + regionLevel - 1;
                const patch = {
                    loc,
                    level,
                    exp: 0,
                    nextExp: getLevelExpRequirement(level),
                    atk: kind === 'slash' ? 500 : 30,
                    inv: (er.player.inv || []).slice(0, 5),
                    status: [],
                    activeExpedition: null,
                    fieldMap,
                    settings: { ...(er.player.settings || {}), forestSlice: true },
                    stats: { ...er.player.stats, firstChestRelic: true },
                };
                const fullStats = calculateFullStats({ ...er.player, ...patch })!;
                er.dispatch({ type: AT.SET_PENDING_RELICS, payload: null });
                er.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                er.dispatch({ type: AT.SET_ENEMY, payload: null });
                er.dispatch({ type: AT.SET_PLAYER, payload: { ...patch, hp: fullStats.maxHp, mp: fullStats.maxMp } });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            seedHeroScreenScenario: (loc: string, relics: number, blessings: number) => {
                const er = engineRef.current;
                if (!DB.MAPS[loc]) return false;
                const pair = RELIC_SYNERGIES.find((syn) => syn.bonus.effect === 'void_pursuit')?.requires ?? [];
                const held = [...RELICS.filter((relic) => pair.includes(relic.name ?? '')), ...RELICS.filter((relic) => !pair.includes(relic.name ?? ''))];
                const level = Number([DB.MAPS[loc]?.level].flat()[0]) || 1;
                const visited = Object.entries(DB.MAPS).filter(([, map]) => (Number([map.level].flat()[0]) || 99) <= level).map(([name]) => name);
                const base = { ...er.player, loc, level, fieldMap: null };
                const patch = {
                    loc, level, exp: 0, nextExp: getLevelExpRequirement(level), gold: 12840, status: [], activeExpedition: null,
                    equip: {
                        weapon: { ...DB.ITEMS.weapons.find((item) => item.tier === 3)!, id: 'hero-screen-weapon' },
                        armor: { ...DB.ITEMS.armors.find((item) => item.tier === 3)!, id: 'hero-screen-armor' },
                        offhand: null,
                    },
                    relics: held.slice(0, relics).map((relic) => ({ ...relic })),
                    fieldMap: isFieldMapRegion(loc, DB.MAPS[loc]) ? { ...createFieldMapState(base, loc), blessings: CLIMB_BLESSING_IDS.slice(0, blessings) } : null,
                    settings: { ...(er.player.settings || {}), forestSlice: true },
                    stats: { ...er.player.stats, visitedMaps: visited, firstChestRelic: true },
                };
                const fullStats = calculateFullStats({ ...er.player, ...patch })!;
                er.dispatch({ type: AT.SET_PLAYER, payload: { ...patch, hp: fullStats.maxHp, mp: fullStats.maxMp } });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return true;
            },
            getForestSliceSnapshot: () => {
                const { player, enemy, combatFeedback } = engineRef.current;
                const field = player.fieldMap?.loc === player.loc ? player.fieldMap : null;
                return {
                    active: isForestSliceActive(player),
                    plan: field ? getClimbPlan(field) : null,
                    offer: getAltarOffer(player),
                    record: readClimbRecord(field),
                    summary: getClimbSummary(player),
                    slash: combatFeedback?.slash ?? null,
                    companions: enemy ? getPackCompanions(enemy) : 0,
                };
            },
            seedDailyTrialScenario: (kind: DailyTrialSeedKind) => {
                const er = engineRef.current;
                const run = er.player.trialRun;
                if (kind === 'entry') {
                    const job = DB.CLASSES[CONSTANTS.DEFAULT_JOB]?.next?.[0];
                    if (!job || run) return false;
                    const patch = { job, loc: CONSTANTS.START_LOCATION, level: 12, exp: 0, nextExp: getLevelExpRequirement(12), status: [], activeExpedition: null, fieldMap: null };
                    const fullStats = calculateFullStats({ ...er.player, ...patch })!;
                    er.dispatch({ type: AT.SET_PENDING_RELICS, payload: null });
                    er.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                    er.dispatch({ type: AT.SET_PLAYER, payload: { ...patch, hp: fullStats.maxHp, mp: fullStats.maxMp } });
                    er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                    return true;
                }
                if (!run) return false;
                if (kind === 'doomed') {
                    er.dispatch({ type: AT.SET_PLAYER, payload: { hp: 1, atk: 1, relics: [] } });
                    return true;
                }
                const last = createDailyTrialField(run.dayKey, BALANCE.DAILY_TRIAL_MAPS);
                const lastMap = DB.MAPS[last.loc];
                if (!lastMap) return false;
                const summit = buildFieldQaSummitMap(last, getFieldNodeLayout(last, lastMap));
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: { atk: 99_999, trialRun: { ...run, map: BALANCE.DAILY_TRIAL_MAPS }, fieldMap: summit },
                });
                return true;
            },
            seedBehaviorComboScenario: (effect: string, options: { enemyHpRatio?: number; beatCount?: number } = {}) => {
                const er = engineRef.current;
                const synergy = RELIC_SYNERGIES.find((syn) => syn.bonus.effect === effect);
                const relics = synergy?.requires.map((name) => RELICS.find((relic) => relic.name === name));
                const species = (er.player.loc ? DB.MAPS[er.player.loc]?.monsters?.[0] : undefined)
                    ?? Object.values(DB.MAPS).find((map) => (map.monsters?.length ?? 0) > 0)?.monsters?.[0];
                if (!synergy || !relics || relics.some((relic) => !relic) || !species) return false;
                const ownedRelics = relics.filter((relic): relic is Relic => Boolean(relic)).map((relic) => ({ ...relic }));
                const beatCount = Math.max(0, Math.floor(Number(options.beatCount) || 0));
                const scenarioPlayer: Player = { ...er.player, level: 20, relics: ownedRelics };
                const fullStats = calculateFullStats(scenarioPlayer)!;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        level: 20, relics: ownedRelics, hp: fullStats.maxHp, mp: fullStats.maxMp,
                        combatFlags: beatCount > 0 ? { beatCount } : {},
                    },
                });
                const maxHp = 2000;
                const ratio = Math.min(1, Math.max(0.01, Number(options.enemyHpRatio) || 1));
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: {
                        name: species, baseName: species, level: 20, hp: Math.max(1, Math.floor(maxHp * ratio)), maxHp,
                        atk: 30, def: 0, exp: 10, gold: 5, pattern: { heavyChance: 0, guardChance: 0 },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            seedCombatSkillReadinessScenario: (mp: number) => {
                const er = engineRef.current;
                if (er.gameState !== GS.COMBAT || !er.enemy) return false;

                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: { mp: Math.max(0, Number(mp) || 0) },
                });
                return true;
            },
            // cycle 604: preset default 'paladin-plate' 제거 — 1 production
            //   caller (scripts/smoke-gameplay:305 seedAvatarScenario?.(preset.id))
            //   1 arg 명시 전달이라 default 도달 불가. cycle 593 dead exposure
            //   pivot에 이은 동일 모듈 default cleanup.
            seedAvatarScenario: (preset: string) => {
                const er = engineRef.current;
                const scenario = avatarScenarioMap[preset];
                if (!scenario) return false;

                const payload: Partial<Player> = {
                    name: scenario.name,
                    job: scenario.job,
                    level: scenario.level,
                    loc: er.player.loc || scenario.loc,
                    equip: scenario.equip,
                };
                if (Array.isArray(scenario.inv)) {
                    payload.inv = scenario.inv;
                }

                const previewStats = calculateFullStats({ ...er.player, ...payload })!;
                payload.hp = Math.min(Math.max(0, Number(er.player.hp) || 0), previewStats.maxHp);
                payload.mp = Math.min(Math.max(0, Number(er.player.mp) || 0), previewStats.maxMp);

                er.dispatch({ type: AT.SET_PLAYER, payload });
                er.dispatch({ type: AT.SET_SIDE_TAB, payload: 'equipment' });
                return true;
            },
            injectPostCombatResult: () => {
                // 생산자(combatVictory.ts)가 항상 채우는 필드 중 이 QA 시드가 원래
                //   생략하던 부분의 기본값 — hpLow/mpLow를 seed가 명시하므로 추천은
                //   playerHp/playerMaxHp/playerMp/playerMaxMp를 읽지 않고, 카드의 생명 · 기력 막대가 읽는다.
                const defaults = {
                    enemyTier: 'NORMAL' as const,
                    isBoss: false,
                    playerHp: 100,
                    playerMaxHp: 100,
                    playerMp: 50,
                    playerMaxMp: 50,
                    primaryBuild: '균형 잡힌 성장',
                    enemyWeakness: null,
                    enemyResistance: null,
                    bossRewardHint: null,
                    bossClearBonus: 0,
                    // 소유자 결정 D1: 이 시드는 판단할 거리(장비 갱신 · 성향 공명)를 든 원래 카드다 — 한 행동 처치가 아니다.
                    swift: false,
                };
                const seed: Partial<PostCombatResult> = {
                    enemy: '테스트 골렘',
                    exp: 22,
                    gold: 18,
                    items: ['룬 마도서', '강철 롱소드'],
                    leveledUp: false,
                    hpLow: false,
                    mpLow: false,
                    invFull: false,
                    upgradeHint: { name: '강철 롱소드', summary: '공격력 +4 / 방어력 +1' },
                    traitHint: { name: '룬 마도서', summary: '비전 성향과 잘 맞는 전리품입니다.' },
                };
                engineRef.current.dispatch({
                    type: AT.SET_POST_COMBAT_RESULT,
                    payload: { ...defaults, ...seed } as PostCombatResult,
                });
            },
            injectLegendaryAcquisition: () => {
                const er = engineRef.current;
                const signatureWeapon = DB.ITEMS.weapons.find((item) => isSignatureItem(item));
                if (!signatureWeapon) return false;
                const item = { ...signatureWeapon, id: `e2e-legendary-${Date.now()}` };
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (player: Player) => ({ ...player, inv: [...(player.inv || []), item] }),
                });
                return signatureWeapon.name ?? false;
            },
            injectRelicChoice: () => {
                const er = engineRef.current;
                const fortressRelic = RELICS.find((relic) => relic.effect === 'fortress');
                if (!fortressRelic) return false;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        job: '나이트',
                        relics: [],
                        equip: {
                            weapon: {
                                id: 'test_relic_build_weapon',
                                name: '여행자의 검',
                                type: 'weapon',
                                hands: 1,
                                elem: '물리',
                            },
                            offhand: null,
                            armor: null,
                        },
                    },
                });
                er.dispatch({
                    type: AT.SET_PENDING_RELICS,
                    payload: [
                        // val: NumericRelic은 effect가 판별자인 유니온이라 val이 필수다.
                        //   실제 'bloodthirst'/'mind_burn'(같은 effect)의 val 크기와 맞췄다.
                        { id: 'test_relic_amber', name: '황혼의 파편', desc: '치명타 확률 +3%, 휴식 비용 -10%', rarity: 'epic', effect: 'crit_mp_regen', val: 15 },
                        fortressRelic,
                        { id: 'test_relic_violet', name: '균열의 서판', desc: '기술 피해 18% 증가', rarity: 'rare', effect: 'skill_mult', val: 0.18 },
                    ],
                });
            },
            injectRelicReplaceChoice: () => {
                const er = engineRef.current;
                const capacity = getPrestigeUnlocks(er.player.meta?.prestigeRank).maxRelics;
                const owned = RELICS.slice(0, capacity).map((relic) => ({ ...relic }));
                const offered = RELICS.find((relic) => !owned.some((entry) => entry.id === relic.id));
                if (!offered || owned.length < capacity) return false;
                er.dispatch({ type: AT.SET_PLAYER, payload: { relics: owned } });
                er.dispatch({ type: AT.SET_PENDING_RELICS, payload: [offered] });
                return {
                    capacity,
                    ownedNames: owned.map((relic) => String(relic.name)),
                    offeredName: String(offered.name),
                };
            },
            seedBagCraftingScenario: () => {
                const er = engineRef.current;
                const recipe = BAG_RECIPES[0];
                if (!recipe) return false;
                const materials = recipe.inputs.flatMap((input) => (
                    Array.from({ length: input.qty }, (_, index): Item => ({
                        ...(DB.ITEMS.materials.find((entry) => entry.name === input.name) || { name: input.name, type: 'mat' }),
                        id: `bag-seed-${input.name}-${index}`,
                    }))
                ));
                const seededPlayer = { ...er.player, bagTier: 0, inv: materials };
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: { loc: CONSTANTS.START_LOCATION, gold: recipe.gold + 1_000, bagTier: 0, inv: materials },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.CRAFTING });
                const capacityBefore = getInventoryCapacity(seededPlayer);
                return { recipeName: recipe.name, capacityBefore, capacityAfter: capacityBefore + recipe.slots };
            },
            seedDimensionGraveScenario: (tier = 'gold') => {
                const er = engineRef.current;
                // 지금 쓸 수 있는 1등급 무기를 유품으로 둔다 — 장비 묶음이 뽑히면 이 유품이 나온다
                const item = DB.ITEMS.weapons.find((entry) => (entry.tier || 1) === 1 && typeof entry.val === 'number' && canEquip(entry, er.player, {}).ok);
                if (!item || typeof item.val !== 'number' || typeof item.name !== 'string') return false;
                const forgedVal = item.val * 100;
                const playerName = '차원의 방랑자';
                const explores = Math.max(Number(er.player.stats?.explores) || 0, Number(er.player.activeExpedition?.explores) || 0) + 1;
                // 보상은 탐험 수 · 묘비 · 지역의 해시다 — 바라는 묶음이 나오는 묘비를 찾는다(카드가 열리며 탐험 수가 하나 오른다)
                const praying = { ...er.player, stats: { ...(er.player.stats || {}), explores: explores + 1 } };
                const uid = Array.from({ length: 5_000 }, (_, i) => `qa-dimension-grave-${i}`)
                    .find((id) => getGravePrayerReward(praying, { uid: id, playerName, level: 23, place: null, itemName: String(item.name) }).tier === tier);
                if (!uid) return false;
                setDimensionGravePool([{
                    uid,
                    playerName,
                    level: 23,
                    loc: '잊혀진 폐허',
                    gold: 0,
                    items: [{ ...item, id: 'qa-forged-relic', val: forgedVal }],
                }]);
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => {
                        return {
                            ...p,
                            // 이야기 체인 단계는 묘비보다 먼저 뜬다 — 이 시드는 묘비 경로만 보므로 체인을 끝난 상태로 둔다.
                            eventChainProgress: Object.fromEntries(EVENT_CHAINS.map((chain) => [chain.id, chain.steps.length])),
                            stats: {
                                ...(p.stats || {}),
                                explores,
                                lastInvadeDate: null,
                                dailyInvadeCount: 0,
                                invadedGraveUids: [],
                                exploreState: { ...(p.stats?.exploreState || {}), sinceNarrativeEvent: 3 },
                            },
                        };
                    },
                });
                return { uid, playerName, itemName: item.name, catalogVal: item.val, forgedVal };
            },
            getDimensionGraveSnapshot: (itemName: string) => {
                const er = engineRef.current;
                const today = new Date().toDateString();
                const sameDay = er.player.stats?.lastInvadeDate === today;
                return {
                    rewardVals: (er.player.inv || [])
                        .filter((entry: Item) => entry?.name === itemName)
                        .map((entry: Item) => Number(entry.val)),
                    metToday: sameDay ? Number(er.player.stats?.dailyInvadeCount) || 0 : 0,
                    prayers: Number(er.player.stats?.gravePrayers) || 0,
                    gold: Number(er.player.gold) || 0,
                    metUids: sameDay && Array.isArray(er.player.stats?.invadedGraveUids) ? er.player.stats.invadedGraveUids : [],
                };
            },
            seedWanderingMerchantScenario: () => {
                const er = engineRef.current;
                const loc = er.player.loc;
                const mapData = loc ? DB.MAPS[loc] : null;
                if (!loc || !mapData || !canMeetMerchantIn(mapData)) return false;
                // 만남은 탐험 수 · 지역의 해시다 — 지금 지역에서 만나는 다음 탐험 수를 찾는다(원정 시작 기록보다 커야 선택 이벤트가 열린다).
                let explores = Math.max(Number(er.player.stats?.explores) || 0, Number(er.player.activeExpedition?.explores) || 0) + 1;
                while (!shouldMeetMerchant({ ...er.player, stats: { ...(er.player.stats || {}), explores } }, mapData, loc)) explores += 1;
                const material = DB.ITEMS.materials.find((entry) => (Number(entry.price) || 0) > 0 && entry.name !== CONSTANTS.ENHANCE_MATERIAL_NAME);
                if (!material) return false;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => ({
                        ...p,
                        gold: Math.max(p.gold || 0, 100_000),
                        inv: [...(p.inv || []), { ...material, id: 'qa-merchant-sell' }],
                        // 이야기 체인 단계는 행상인보다 먼저 뜬다 — 이 시드는 행상인 경로만 보므로 체인을 끝난 상태로 둔다.
                        eventChainProgress: Object.fromEntries(EVENT_CHAINS.map((chain) => [chain.id, chain.steps.length])),
                        stats: {
                            ...(p.stats || {}),
                            explores,
                            exploreState: { ...(p.stats?.exploreState || {}), sinceNarrativeEvent: 3 },
                        },
                    }),
                });
                return { loc, explores, sellItemName: String(material.name) };
            },
            getWanderingMerchantSnapshot: () => {
                const er = engineRef.current;
                return {
                    gameState: er.gameState,
                    gold: Number(er.player.gold) || 0,
                    invNames: (er.player.inv || []).map((entry: Item) => String(entry.name)),
                    stock: (er.player.merchantVisit?.stock || []).map((slot) => ({ ...slot })),
                };
            },
            injectUndyingRelicChoice: () => {
                const ids = ['undying', 'blood_pact', 'twin_blades'];
                const choices = ids
                    .map((id) => RELICS.find((relic) => relic.id === id))
                    .filter((relic): relic is Relic => relic !== undefined);
                if (choices.length !== ids.length) return;
                engineRef.current.dispatch({
                    type: AT.SET_PENDING_RELICS,
                    payload: choices,
                });
            },
            getCanonicalUndyingRelicChoiceSnapshot: () => {
                const er = engineRef.current;
                return {
                    pendingIds: Array.isArray(er.pendingRelics)
                        ? er.pendingRelics.map((relic: Relic) => relic.id)
                        : [],
                    ownedRelicCount: (er.player.relics || []).length,
                    ownedUndyingCount: (er.player.relics || [])
                        .filter((relic: Relic) => relic.id === 'undying').length,
                };
            },
            injectFreeSkillRelicChoice: () => {
                const ids = ['spell_echo', 'time_ring', 'mana_crystal'];
                const choices = ids
                    .map((id) => RELICS.find((relic) => relic.id === id))
                    .filter((relic): relic is Relic => relic !== undefined);
                if (choices.length !== ids.length) return;
                engineRef.current.dispatch({
                    type: AT.SET_PENDING_RELICS,
                    payload: choices,
                });
            },
            getCanonicalFreeSkillRelicChoiceSnapshot: () => {
                const er = engineRef.current;
                return {
                    pendingIds: Array.isArray(er.pendingRelics)
                        ? er.pendingRelics.map((relic: Relic) => relic.id)
                        : [],
                    ownedRelicCount: (er.player.relics || []).length,
                    ownedSpellEchoCount: (er.player.relics || [])
                        .filter((relic: Relic) => relic.id === 'spell_echo').length,
                };
            },
            injectGoldMultiplierCombat: (order: unknown) => {
                if (order !== 'gold-magnet-first' && order !== 'merchant-seal-first') return false;
                const goldMagnet = RELICS.find((relic) => relic.id === 'gold_magnet');
                const merchantSeal = RELICS.find((relic) => relic.id === 'merchant_seal');
                if (!goldMagnet || !merchantSeal) return false;
                const relics = order === 'gold-magnet-first'
                    ? [goldMagnet, merchantSeal]
                    : [merchantSeal, goldMagnet];
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: {
                        name: '골드 정산 검증자',
                        hp: 100,
                        maxHp: 100,
                        mp: 50,
                        maxMp: 50,
                        atk: 200,
                        def: 20,
                        gold: 0,
                        relics,
                        stats: {
                            ...(er.player.stats || {}),
                            kills: 0,
                            total_gold: 0,
                            bossKills: 0,
                            killRegistry: {},
                        },
                    },
                });
                er.dispatch({
                    type: AT.SET_ENEMY,
                    payload: {
                        name: '골드 정책 허수아비',
                        baseName: '골드 정책 허수아비',
                        level: 1,
                        hp: 1,
                        maxHp: 1,
                        atk: 1,
                        def: 0,
                        exp: 0,
                        gold: 101,
                        pattern: { guardChance: 0, heavyChance: 0 },
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
                return true;
            },
            getGoldMultiplierCombatSnapshot: () => {
                const er = engineRef.current;
                const relics = er.player.relics || [];
                return {
                    gameState: er.gameState,
                    enemy: er.enemy ? {
                        name: er.enemy.name,
                        hp: er.enemy.hp,
                        gold: er.enemy.gold,
                    } : null,
                    gold: er.player.gold || 0,
                    totalGold: er.player.stats?.total_gold || 0,
                    kills: er.player.stats?.kills || 0,
                    relicOrder: relics
                        .filter((relic: Relic) => relic.effect === 'gold_mult')
                        .map((relic: Relic) => relic.id),
                };
            },
            injectEventChanceRelicChoice: () => {
                const ids = ['ancient_map', 'wanderer_charm', 'mana_crystal'];
                const choices = ids
                    .map((id) => RELICS.find((relic) => relic.id === id))
                    .filter((relic): relic is Relic => relic !== undefined);
                if (choices.length !== ids.length) return false;
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: { relics: [] },
                });
                er.dispatch({
                    type: AT.SET_PENDING_RELICS,
                    payload: choices,
                });
                return true;
            },
            injectStackedEventChanceRelicChoice: () => {
                const er = engineRef.current;
                const hasWandererCharm = (er.player.relics || [])
                    .some((relic: Relic) => relic.id === 'wanderer_charm');
                const ids = ['ancient_map', 'mana_crystal', 'stone_skin'];
                const choices = ids
                    .map((id) => RELICS.find((relic) => relic.id === id))
                    .filter((relic): relic is Relic => relic !== undefined);
                if (!hasWandererCharm || choices.length !== ids.length) return false;
                er.dispatch({
                    type: AT.SET_PENDING_RELICS,
                    payload: choices,
                });
                return true;
            },
            getCanonicalEventChanceRelicChoiceSnapshot: () => {
                const er = engineRef.current;
                const relics = er.player.relics || [];
                return {
                    pendingIds: Array.isArray(er.pendingRelics)
                        ? er.pendingRelics.map((relic: Relic) => relic.id)
                        : [],
                    ownedRelicCount: relics.length,
                    ownedAncientMapCount: relics
                        .filter((relic: Relic) => relic.id === 'ancient_map').length,
                    ownedWandererCharmCount: relics
                        .filter((relic: Relic) => relic.id === 'wanderer_charm').length,
                    eventChanceBonus: getAdditiveNumericRelicValue(relics, 'event_chance'),
                };
            },
            injectRunSummary: (lore?: unknown) => {
                const er = engineRef.current;
                er.dispatch({ type: AT.SET_RUN_SUMMARY, payload: withLoreState(lore) });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.DEAD });
            },
            seedDeathLoreLedger: (count: number) => {
                const ids = [...DEATH_LORE]
                    .sort((a, b) => b.text.length - a.text.length)
                    .slice(0, Math.max(0, Math.floor(Number(count) || 0)))
                    .map((line) => line.id);
                engineRef.current.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => ({ ...p, stats: { ...p.stats, deathLore: ids } }),
                });
                return ids.length;
            },
            injectEvent: (desc = '낡은 봉인이 흔들립니다. 틈 사이로 희미한 빛이 새어 나옵니다.') => {
                const er = engineRef.current;
                er.dispatch({
                    type: AT.SET_EVENT,
                    payload: {
                        desc,
                        choices: ['봉인을 조사한다', '안전하게 후퇴한다'],
                        outcomes: [
                            { choiceIndex: 0, gold: 40, log: '봉인 조각에서 골드 40을 회수했습니다.' },
                            { choiceIndex: 1, hp: 10, log: '안전하게 후퇴하며 호흡을 가다듬었습니다.' },
                        ],
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
            },
            seedFallbackWagerScenario: (mode: unknown) => {
                if (mode !== 'insufficient' && mode !== 'boundary') return false;
                const er = engineRef.current;
                const transactionId = 'fallback:suspicious-merchant-wager:v1';
                er.dispatch({
                    type: AT.SET_PLAYER,
                    payload: (player: Player) => ({
                        ...player,
                        gold: mode === 'boundary' ? 500 : 499,
                    }),
                });
                const fallbackEvent = getStructuredFallbackPoolEvent(transactionId);
                er.dispatch({
                    type: AT.SET_EVENT,
                    // getStructuredFallbackPoolEvent(data/structuredFallbackEvents.ts, 이
                    //   트랙 밖)가 Object.freeze로 감싸 돌려주는 값이라 choices/outcomes가
                    //   readonly다 — 얕은 스프레드로 새 mutable 배열을 만들어 GameEvent에
                    //   맞춘다(참조만 새로 만들 뿐 값은 동일해 동작은 그대로다).
                    payload: {
                        ...fallbackEvent,
                        choices: [...fallbackEvent.choices],
                        outcomes: [...fallbackEvent.outcomes] as GameEvent['outcomes'],
                        source: 'fallback',
                    },
                });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                return true;
            },
            seedBoundedEncounterScenario: (region: string, encounterId: string) => {
                const er = engineRef.current;
                const encounter = BOUNDED_ENCOUNTERS.find((entry) => (
                    entry.id === encounterId && entry.region === region
                ));
                if (!encounter) return false;
                const basePlayer = structuredClone(INITIAL_STATE.player);
                const classJourney = encounter.eligibility.previousBoss
                    ? classJourneyScenario()
                    : basePlayer.classJourney;
                const codex = encounter.eligibility.requiresSignature
                    ? {
                        ...(basePlayer.stats?.codex || {}),
                        weapons: {
                            ...(basePlayer.stats?.codex?.weapons || {}),
                            // CodexEntry 도메인 shape — 실제 producer(registerCodex)와
                            //   같은 모양(discovered: true)으로 맞췄다(이전엔 boolean만
                            //   직접 대입해 CodexEntry 타입과 맞지 않았다).
                            '성검 에테르니아': { discovered: true },
                        },
                    }
                    : basePlayer.stats?.codex;
                const buildFixture = encounter.id === 'forest-root-resonance'
                    ? {
                        job: '전사',
                        equip: {
                            weapon: DB.ITEMS.weapons.find((item) => item.name === '롱소드'),
                            armor: null,
                            offhand: DB.ITEMS.armors.find((item) => item.name === '목재 방패'),
                        },
                    }
                    : encounter.id === 'plain-windpath-stance'
                        ? {
                            job: '전사',
                            equip: {
                                weapon: DB.ITEMS.weapons.find((item) => item.name === '양손검'),
                                armor: null,
                                offhand: null,
                            },
                        }
                        : null;
                const seededPlayer: Player = {
                    ...basePlayer,
                    name: '지역 사건 검증',
                    job: buildFixture?.job || encounter.eligibility.lineage?.[0] || '모험가',
                    loc: region,
                    hp: encounter.eligibility.hpBand === 'strained' ? 80 : 120,
                    maxHp: 150,
                    mp: 40,
                    maxMp: 60,
                    stats: {
                        ...(basePlayer.stats || {}),
                        explores: 0,
                        exploreState: { ...(basePlayer.stats?.exploreState || {}), sinceNarrativeEvent: 0 },
                        codex,
                    },
                    eventChainProgress: { lost_wizard: 99 },
                    classJourney,
                    equip: buildFixture?.equip || basePlayer.equip,
                    activeExpedition: null,
                };
                const expeditionPlayer = startExpedition(
                    seededPlayer,
                    region,
                    Date.now(),
                    DB.QUESTS,
                    EXPLORATION_RHYTHM_PROFILE,
                );
                const occurrenceSequence = Number(expeditionPlayer.stats?.explores || 0) + 1;
                const eventPlayer = {
                    ...expeditionPlayer,
                    stats: {
                        ...expeditionPlayer.stats,
                        explores: occurrenceSequence,
                        exploreState: advanceExploreState(
                            expeditionPlayer.stats,
                            'narrative_event',
                        ),
                    },
                };
                const expeditionId = eventPlayer.activeExpedition?.id;
                const eligibilityContext = buildBoundedEncounterContext(eventPlayer, region);
                if (typeof expeditionId !== 'string'
                    || !eligibilityContext
                    || !isBoundedEncounterEligible(encounter, eligibilityContext, {
                    expeditionId,
                    occurrenceSequence,
                })) return false;
                er.dispatch({ type: AT.SET_PLAYER, payload: eventPlayer });
                er.dispatch({ type: AT.SET_EVENT, payload: buildBoundedEncounterEvent(encounter, occurrenceSequence) });
                er.dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                return true;
            },
            resolveBoundedEncounterChoice: (
                encounterId: string,
                choiceId: string,
                expeditionId: string,
                occurrenceSequence: number,
            ) => {
                engineRef.current.dispatch({
                    type: AT.RESOLVE_BOUNDED_ENCOUNTER_CHOICE,
                    payload: { encounterId, choiceId, expeditionId, occurrenceSequence },
                });
            },
            getBoundedEncounterReceiptKeys: () => Object.keys(
                engineRef.current.player.eventChainProgress?.boundedEncounterReceipts || {},
            ),
            showReturnBriefingScenario: () => {
                const er = engineRef.current;
                const now = new Date();

                er.dispatch({ type: AT.SET_BOOT_STAGE, payload: 'data' });
                setTimeout(() => {
                    const current = engineRef.current;
                    current.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                    current.dispatch({ type: AT.SET_PENDING_RELICS, payload: null });
                    current.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
                    current.dispatch({
                        type: AT.SET_PLAYER,
                        payload: (player: Player) => buildReturnBriefingScenarioPlayer(player, now),
                    });

                    setTimeout(() => {
                        engineRef.current.dispatch({ type: AT.SET_BOOT_STAGE, payload: 'ready' });
                    }, RETURN_BRIEFING_RENDER_DELAY_MS);
                }, RETURN_BRIEFING_RENDER_DELAY_MS);
            },
        };

        window.__AETHERIA_TEST_API__ = testApi;

        let deviceQaSeedTimer: ReturnType<typeof setTimeout> | undefined;
        if (
            deviceQaScenario === ITEM_INVESTMENT_DEVICE_QA_SCENARIO
            || deviceQaScenario === GRAVE_RECOVERY_DEVICE_QA_SCENARIO
            || deviceQaScenario === ASCENSION_JOURNEY_DEVICE_QA_SCENARIO
            || deviceQaScenario === MIRROR_JOURNEY_DEVICE_QA_SCENARIO
            || deviceQaScenario === CRYSTAL_EXCHANGE_DEVICE_QA_SCENARIO
            || deviceQaScenario === SYSTEM_SETTINGS_DEVICE_QA_SCENARIO
            || deviceQaScenario === PROGRESSION_ACCEPTANCE_DEVICE_QA_SCENARIO
            || deviceQaScenario === TRUE_ENDING_JOURNEY_DEVICE_QA_SCENARIO
        ) {
            let attempts = 0;
            const seedWhenReady = () => {
                const engine = engineRef.current;
                if (engine.bootStage === 'ready') {
                    // 첫 설치에만 scenario seed를 주입한다. 이후 실행은 실제 저장된 결과를
                    // 복원해야 재화 차감과 성장 확정의 persistence를 검증할 수 있다.
                    if (readDeviceQaSnapshot(undefined, deviceQaScenario)) return;

                    if (deviceQaScenario === ITEM_INVESTMENT_DEVICE_QA_SCENARIO) {
                        testApi.seedItemInvestmentScenario();
                    } else if (deviceQaScenario === GRAVE_RECOVERY_DEVICE_QA_SCENARIO) {
                        testApi.seedGraveRecoveryScenario();
                    } else if (deviceQaScenario === MIRROR_JOURNEY_DEVICE_QA_SCENARIO) {
                        testApi.seedMirrorJourneyScenario();
                    } else if (deviceQaScenario === CRYSTAL_EXCHANGE_DEVICE_QA_SCENARIO) {
                        testApi.seedCrystalExchangeScenario(180);
                    } else if (deviceQaScenario === SYSTEM_SETTINGS_DEVICE_QA_SCENARIO) {
                        testApi.seedSystemSettingsScenario();
                    } else if (deviceQaScenario === PROGRESSION_ACCEPTANCE_DEVICE_QA_SCENARIO) {
                        testApi.seedProgressionAcceptanceScenario();
                    } else if (deviceQaScenario === TRUE_ENDING_JOURNEY_DEVICE_QA_SCENARIO) {
                        testApi.seedTrueEndingJourneyScenario();
                    } else {
                        testApi.seedAscensionJourneyScenario();
                    }
                    return;
                }
                attempts += 1;
                if (attempts < 100) deviceQaSeedTimer = setTimeout(seedWhenReady, 100);
            };
            deviceQaSeedTimer = setTimeout(seedWhenReady, 0);
        }

        return () => {
            delete document.documentElement.dataset.aetheriaCombatSeed;
            delete document.documentElement.dataset.aetheriaExploreSeed;
            if (deviceQaSeedTimer) clearTimeout(deviceQaSeedTimer);
            delete window.render_game_to_text;
            // cycle 593: window.advanceTime delete paired removal (정의 자체 제거됨).
            delete window.__AETHERIA_TEST_API__;
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
};
