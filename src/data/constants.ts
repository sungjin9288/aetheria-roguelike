export const APP_ID = 'aetheria-rpg';
// Vite env (test 환경에선 import.meta.env 부재 가능 — plain Node/tsx 실행 시 process.env로 폴백.
// Vite/브라우저에선 import.meta.env가 항상 존재하므로 이 폴백은 실제 빌드 동작에 영향 없음).
// `process.env`(NodeJS.ProcessEnv)는 MODE/DEV/PROD 같은 Vite 전용 키를 갖지 않으므로
// 읽는 쪽 계약은 "불완전할 수 있는 env" = Partial<ImportMetaEnv>로 좁힌다.
const ENV: Partial<ImportMetaEnv> = (typeof import.meta !== 'undefined' && import.meta.env)
    || (typeof process !== 'undefined' && process.env)
    || {};
// Admin UIDs — 환경변수에서 쉼표 구분으로 주입 (VITE_ADMIN_UIDS=uid1,uid2)
export const ADMIN_UIDS = (ENV.VITE_ADMIN_UIDS || '').split(',').map((s: string) => s.trim()).filter(Boolean);

/**
 * 몬스터 접두사 1건. `isElite`가 8건 중 2건(고대/재앙의)에만 있어 리터럴 추론으로는
 * 선택 필드를 표현할 수 없으므로 여기만 원소 타입을 명시한다.
 */
export interface MonsterPrefixDef {
    name: string;
    mod: number;
    expMod: number;
    dropMod: number;
    /** 일부 접두사(고대/재앙의)에만 있다. */
    isElite?: boolean;
}

const MONSTER_PREFIXES: MonsterPrefixDef[] = [
    { name: '허약한', mod: 0.7, expMod: 0.7, dropMod: 0.8 },
    { name: '일반적인', mod: 1.0, expMod: 1.0, dropMod: 1.0 },
    { name: '날렵한', mod: 1.1, expMod: 1.1, dropMod: 1.2 },
    { name: '단단한', mod: 1.2, expMod: 1.2, dropMod: 1.2 },
    { name: '광폭한', mod: 1.3, expMod: 1.4, dropMod: 1.5 },
    { name: '거대', mod: 1.5, expMod: 1.6, dropMod: 2.0 },
    { name: '고대', mod: 1.8, expMod: 2.0, dropMod: 3.0, isElite: true },
    { name: '재앙의', mod: 2.5, expMod: 3.0, dropMod: 5.0, isElite: true },
];

/**
 * 게임 전역 상수. 타입은 리터럴에서 도출한다(`typeof CONSTANTS`) — 선언 인터페이스를
 * 따로 두지 않으므로 키 추가/삭제가 타입과 구조적으로 어긋날 수 없다.
 * 값이 곧 계약이라 `CONSTANTS.오타`는 컴파일 에러다.
 */
export const CONSTANTS = {
    DEFAULT_JOB: '모험가',
    START_LOCATION: '시작의 마을',
    ABYSS_MAP_NAME: '혼돈의 심연',
    ENHANCE_MATERIAL_NAME: '강화 재료',

    // GEMINI_API_KEY는 Cloudflare Pages Function에서만 사용한다.
    // Client no longer needs this key directly
    USE_AI_PROXY: ENV.VITE_USE_AI_PROXY === 'true' || false,
    AI_PROXY_URL: ENV.VITE_AI_PROXY_URL || '/api/ai-proxy',
    MAX_LEVEL: 99,
    // Wave 15 G2 — `firestore.rules`의 공개 묘비(`graves.gold <= 9999999`) 리터럴 사본.
    //   실측(§18/§19): 공개 묘비 문서 6개 필드 중 `gold`만 클라이언트가 값을 보장하지
    //   않으면서 동시에 도달 가능했다 — `Σ floor(player.gold/2 × dropBonus)`이고 상한도
    //   묘비 개수 제한도 없다. rules는 완화하지 않는다 — 완화는 공개 문서의 유일한 위조
    //   경계를 없애고, rules는 수동 배포라 효력 시점도 불확실하다(CLAUDE.md §8-6). 대신
    //   업로드 페이로드에서만(회수용 로컬 묘비는 그대로) 이 값으로 클램프한다.
    MAX_PUBLIC_GRAVE_GOLD: 9_999_999,
    // 2026-11 E7 — 순위표 정렬 점수(`rankScore`)의 칸 상한. `firestore.rules` 리터럴과 같은 값이다(사본 — 바꾸면 rules · 계약을 함께).
    //   점수 = 계승 단계 × 10⁸ + 심연 최고 기록 × 10³ + 회차 최고 레벨 — 칸마다 상한으로 자르므로 앞 칸이 언제나 이긴다.
    //   최대 999,999,999,999 < 2⁵³(정수 그대로 Firestore 정수로 쓰인다). `utils/leaderboardScore.ts`가 소유한다.
    LEADERBOARD_MAX_PRESTIGE_RANK: 9_999,
    LEADERBOARD_MAX_ABYSS_RECORD: 99_999,
    LEADERBOARD_MAX_LEVEL: 999,
    // `firestore.rules`의 `totalKills <= 100000` 사본 — 평생 처치 수가 넘으면 순위표 쓰기가 통째로 거부되던 것을 막는다(보낼 때만 자른다).
    LEADERBOARD_MAX_TOTAL_KILLS: 100_000,
    START_HP: 150,
    START_MP: 50,
    START_GOLD: 200,
    // slice 23: 150 → 200 — 초반 레벨 간격 감속 (학습 구간 확보). 전투 템포
    //   (slice 19)는 빠르게 유지하되 레벨당 전투 수를 늘린다. Lv1→5 누적
    //   요구 745 → 998 (+34%).
    START_NEXT_EXP: 200,
    // 사망 직후 여정 기록 카드 전에 보이는 짧은 순간(ms) — 누르면 곧바로 넘어가고, 움직임 줄이기 설정이면 건너뛴다(화면 연출이라 판정과 무관).
    DEATH_BEAT_MS: 1200,
    // cycle 195: SAVE_KEY 제거 — Firebase Firestore 사용으로 localStorage save key 미사용 (dead).
    // 5.1 — meta.essenceLifetime 도입 (dataMigration에서 essence + 거울 구매 이력으로 역산)
    // 5.2 — 2026-12 칸 지도 정리: 세이브의 칸 지도를 노드 지도로 바꾼다(`utils/fieldMapMigration.ts`)
    DATA_VERSION: 5.2,
    // cycle 309: REMOTE_CONFIG_ENABLED 제거 — RemoteConfigLoader.ts (dead module) 외
    //   read 0건. RemoteConfigLoader 자체가 import 0건이라 cascade dead.
    MONSTER_PREFIXES,
} as const;

/** `CONSTANTS` 리터럴에서 도출한 전역 상수 타입 (수기 선언 금지 — 리터럴이 진실 원천). */
export type GameConstants = typeof CONSTANTS;

// ── BALANCE 서브구조 중 리터럴이 표현하지 못하는 것만 명시 타입을 갖는다 ─────────
//   (1) 열린 레코드: 키가 아이템/층 데이터에서 오는 number·string이라 리터럴 키 집합으로
//       색인할 수 없다(`BALANCE.TIER_REQ_LEVEL[item.tier]`).
//   (2) 선택 필드: 항목마다 있고 없는 보상 종류(gold/exp/item/premiumCurrency).
//   이 두 경우 외에는 전부 리터럴 도출이므로, 여기에 스칼라 키를 손으로 늘리지 말 것.

/** 등급 → hex 색. 등급 문자열은 아이템/유물 데이터에서 온다(열린 키).
 *  2026-10 (감사 VD-07): 등급 색은 한 벌이다 — 이 hex · 아래 `RARITY_CLASSES` · `src/index.css`의 `--aether-rarity-*-rgb`가
 *  같은 색을 말한다(`tests/rarity-presentation-single-source.test.js`). 영웅은 금, 전설은 산호 — 위험 · 잠김의 장미색과 다르다. */
const RARITY_COLORS: Record<string, string> = { common: '#c9d2db', uncommon: '#7dd4d8', rare: '#bba4f6', epic: '#f0c36a', legendary: '#ff9f7a' };

/** 합성 티어(= 아이템 tier) → 성공률 / 골드 비용. tier는 아이템 데이터의 number다. */
const SYNTHESIS_SUCCESS_RATES: Record<number, number> = { 1: 1.0, 2: 0.95, 3: 0.85, 4: 0.7, 5: 0.5 };
const SYNTHESIS_GOLD_COSTS: Record<number, number> = { 1: 150, 2: 600, 3: 2500, 4: 10000, 5: 40000 };

/** 아이템 티어 → 장착 최소 레벨. */
const TIER_REQ_LEVEL: Record<number, number> = { 1: 1, 2: 10, 3: 28, 4: 45, 5: 60, 6: 75 };

/** 심연 마일스톤 보상 종류. */
export interface AbyssMilestoneReward {
    type: 'relic_choice' | 'legendary_item';
}

/** 심연 층(number) → 마일스톤 보상. */
const ABYSS_MILESTONE_REWARDS: Record<number, AbyssMilestoneReward> = {
    // cycle 194: 'prestige_points' reward type을 사용 가능한 보상으로 교체.
    //   기존엔 player.prestigePoints 카운터가 어디에서도 소비/표시되지 않는 dead currency였음
    //   (combatBossHandlers에서 +1만 하고 끝). UI/ASCEND/spend 시스템 미구현 상태에서 player가
    //   abyss 75/200/500층 도달해도 visible 보상 0건이던 회귀.
    //   대안: 75/500은 relic_choice (선택지 다양화), 200은 legendary_item (기존 패턴 일관).
    10:  { type: 'relic_choice' },
    25:  { type: 'relic_choice' },
    50:  { type: 'legendary_item' },
    75:  { type: 'relic_choice' },     // was prestige_points 1
    100: { type: 'legendary_item' },
    150: { type: 'relic_choice' },
    200: { type: 'legendary_item' },   // was prestige_points 2
    300: { type: 'legendary_item' },
    500: { type: 'relic_choice' },     // was prestige_points 3 — 최종 마일스톤도 의미 있는 보상
};

/** 심연 보스 층(number) → 보스 이름. */
const ABYSS_BOSS_NAMES: Record<number, string> = {
    10: '혼돈의 수호자',
    20: '심연의 파수꾼',
    30: '차원 분열자',
    40: '엔트로피 군주',
    50: '무한의 화신',
    60: '허무의 전령',
    70: '멸절의 사도',
    80: '공허의 심판자',
    90: '허무의 황제',
    100: '공허의 신',
};

/** 발견 체인 1건. 보상은 체인마다 구성이 달라(아이템형/크리스탈형) 전부 선택 필드다. */
export interface DiscoveryChainDef {
    id: string;
    label: string;
    locations: string[];
    reward: { gold?: number; exp?: number; item?: string; premiumCurrency?: number };
    desc: string;
}

const DISCOVERY_CHAINS: DiscoveryChainDef[] = [
    {
        id: 'fire_convergence',
        label: '화염의 수렴',
        locations: ['화염의 협곡', '화염의 사원', '용의 둥지'],
        // cycle 177: '용의 숨결' items.ts 미등록 → '용의 화염' (tier 5 화염 무기).
        reward: { gold: 3000, exp: 2000, item: '용의 화염' },
        desc: '세 곳의 화염 지역을 탐험하니 고대 용의 기운이 하나로 수렴합니다.',
    },
    {
        id: 'frozen_truth',
        label: '동결된 진실',
        locations: ['북부 설원', '얼음 성채', '빙하 심연'],
        // cycle 177: '영원의 빙결정' items.ts 미등록 → '빙결의 왕관검' (tier 5 냉기 무기).
        reward: { gold: 3000, exp: 2000, item: '빙결의 왕관검' },
        desc: '얼어붙은 세계의 끝에서 잊혀진 진실을 찾아냅니다.',
    },
    {
        id: 'void_resonance',
        label: '공허의 공명',
        locations: ['에테르 관문', '혼돈의 심연', '차원의 틈새'],
        reward: { gold: 5000, exp: 3000, premiumCurrency: 10 },
        desc: '차원의 경계가 공명하며 에테르의 비밀이 드러납니다.',
    },
    {
        id: 'ancient_pilgrimage',
        label: '고대 순례길',
        locations: ['잊혀진 폐허', '피라미드', '고대 보물고', '금지된 도서관'],
        reward: { gold: 8000, exp: 5000, premiumCurrency: 15 },
        desc: '고대 문명의 네 거점을 순례하여 잃어버린 지식을 모았습니다.',
    },
    {
        id: 'demon_trail',
        label: '마왕의 흔적',
        locations: ['암흑 성', '마왕성', '혼돈의 심연'],
        // cycle 177: '마왕의 인장' items.ts 미등록 → '마왕의 대낫' (tier 5 어둠 무기 — 보스 흔적).
        reward: { gold: 6000, exp: 4000, item: '마왕의 대낫' },
        desc: '마왕의 세력 근거지를 모두 밟아, 그의 흔적을 추적합니다.',
    },
];

// Game Balance Constants - Centralized magic numbers
/**
 * 밸런스 상수. 타입은 리터럴에서 도출한다(`typeof BALANCE`) — 209키 전부가 실제 값의
 * 모양 그대로 타입이 되고, 인덱스 시그니처가 없으므로 `BALANCE.오타`는 컴파일 에러다.
 * 새 수치는 그냥 리터럴에 추가하면 된다(별도 선언 불필요).
 */
export const BALANCE = {
    REST_COST: 60,              // 경제 완화 — Lv50 기준 1-2전투로 휴식 가능 (기존 80)
    SKILL_MP_COST: 10,
    CRIT_CHANCE: 0.1,
    DROP_CHANCE: 0.4,
    ESCAPE_CHANCE: 0.5,
    DAILY_AI_LIMIT: 50,
    // 관대함 하향 (2026-07 밸런스 감사): 큐레이션 폴백 이벤트 풀에 NPC/도박/퍼즐 등
    //   보상이 큰 "구조화" 이벤트가 섞일 확률. 기존 30%(하드코딩) → 22%로 하향해
    //   고보상 이벤트 조우 빈도를 낮춘다 (aiEventUtils.pickFallbackEvent).
    STRUCTURED_EVENT_MIX: 0.22,
    // 관대함 하향 (2026-07 밸런스 감사): FALLBACK_EVENT_POOL.structured 전수 스캔 결과
    //   (ad-hoc 스캔 스크립트로 gold 분포 추출: 200/200/300/300/500/500/800/1000),
    //   상위 ~10% 이상치이던 "운명의 주사위"(1000G) · "보물 상자 암호"(800G)를 각각
    //   ~28%/~25% 하향(1000→720, 800→600). 이 상수는 하향 후 실측 상한이자 회귀 가드 —
    //   tests/generosity-tuning.test.js가 STRUCTURED_EVENT_GOLD_CAP 이하임을 계약으로 고정한다.
    STRUCTURED_EVENT_GOLD_CAP: 720,
    // "보물 상자 암호" 퍼즐(기존 800G)의 하향 목표치(800→600, -25%). 위 CAP과 별도 상수인
    // 이유: 서로 다른 이벤트(도박 vs 퍼즐)의 보상이라 우연히 같은 값이 되어도 독립적으로
    // 조정 가능해야 함 (하나만 재조정 시 다른 하나에 영향 없도록).
    STRUCTURED_EVENT_PUZZLE_GOLD_CAP: 600,
    EVENT_CHANCE_NOTHING: 0.2,
    // 활성 토벌 임무의 목표 조우를 돕되 지역 몬스터 다양성은 절반가량 유지한다.
    // 목표가 7종 풀에 하나라면 실질 조우율은 약 53%(45% 집중 + 일반 풀 55%/7).
    HUNT_TARGET_FOCUS_CHANCE: 0.45,
    // 2026-10 Wave 76 (소유자 결정 "출현 확률을 낮추자"): 해금된 숨은 보스는 조우 풀의 한 칸(지역 5종 + 1 = 1/6)이 아니라
    //   그 지역 조우의 이 비율이다(허공의 눈은 배수). 원한의 용사가 지하 미궁 조우의 1/6이던 동안 2회차 사망 증가 전부가
    //   그 보스였다(원장 §77.5).
    HIDDEN_BOSS_ENCOUNTER_CHANCE: 0.03,
    // 2026-10 Wave 118 (소유자 결정 "보스를 조우의 일부로"): `bossEncounterShare` 지역(용의 둥지)의 조우 풀 보스는 풀의 한 칸이 아니라
    //   보스마다 조우의 이 비율이다 — 4종 중 2종이 보스라 조우의 절반이 보스였고 1회차 사망의 55%가 그 지역이었다(원장 §125).
    REGION_BOSS_ENCOUNTER_CHANCE: 0.15,
    MAP_HIGH_EVENT_CHANCE_THRESHOLD: 0.28,  // '이벤트↑' 배지 임계값 — 보정 없는 지역(×1)이 eventChance 0.28일 때의 실제 이야기 확률(× SPECIAL_EVENT_BASE_MULT)이 기준(Wave 61, mapBadges)
    PREFIX_CHANCE: 0.2,
    ITEM_PREFIX_CHANCE: 0.12,
    SPECIAL_EVENT_BASE_MULT: 0.25,
    SPECIAL_EVENT_MAX_CHANCE: 0.14,
    SPECIAL_EVENT_PITY_PER_EXPLORE: 0.015,
    ONE_HAND_ATK_RATIO: 0.44,
    OFFHAND_WEAPON_RATIO: 0.34,
    TWO_HAND_ATK_BONUS: 1.55,
    DUAL_WIELD_ATK_BONUS: 1.05,
    LOW_HP_WIN_THRESHOLDS: [0.2, 0.1, 0.05], // 낮은 생명 승리 임무(62 · 63 · 75)가 쓰는 경계 — 승리마다 누적 집계한다(Wave 61)
    LOW_HP_PASSIVE_THRESHOLD: 0.3,      // 직업 패시브 "HP 30% 이하"(무당 죽음의 직관)의 경계 — 이하이므로 포함(Wave 58)
    DUAL_WIELD_DEF_MULT: 0.92,
    ONE_HAND_CRIT_BONUS: 0.08,
    OFFHAND_ONE_HAND_CRIT_BONUS: 0.05,
    // 장비 비교 점수식(getEquipmentScore) 가중치 — ShopPanel/SmartInventory 공용 (2026-07 감사 중복 제거).
    EQUIP_SCORE_CRIT_WEIGHT: 2,
    EQUIP_SCORE_MP_DIVISOR: 5,
    DEBOUNCE_SAVE_MS: 500,
    LOG_MAX_SIZE: 50,
    ENEMY_TURN_DELAY_MS: 300,       // 적 반격 딜레이 (ms) — 게임 필 GF-06(소유자 결정 D20 2026-10-26: 450 → 300): 내 타격 뒤 적 반격 연출(내 피격 숫자 · 붉은 테두리 · 강타 흔들림)의 박자(표시 전용)
    // 게임 필 감사(GF-01 · 02): 전투 연출 박자 — 표시 전용이고 리듀서 판정 · 입력과 무관하다.
    KILL_BEAT_MS: 660,              // 처치 순간 — 쓰러진 적과 마지막 일격을 그리고 결과 카드 · 유물 선택은 그 뒤에 띄운다
    KILL_BEAT_REDUCED_MS: 150,      // 모션 감소 설정의 처치 순간 — 이동 없이 마지막 숫자만 정지 표시
    COMBAT_PULSE_MS: 320,           // 내 치명타(금색) · 적 강타(붉은색) 가장자리 비네트
    COMBAT_SHAKE_MS: 500,           // 적 강타 흔들림 — index.css `.animate-shake`(0.5s)와 같은 길이
    COMBAT_FAST_TIME_SCALE: 0.5,    // 2026-11 디자인 고도화 A5: 설정 '전투 속도 ×2' — 전투 연출 시간에만 곱한다(판정 · 난수 · 입력 보호 불변). CSS는 `[data-combat-speed="fast"]`의 `--ae-combat-time`
    // cycle 195: MILESTONE_KILLS 제거 — checkMilestones에서 10/50/100을 inline 하드코딩하고 있어 dead config.
    //   향후 milestone 변경 시 checkMilestones 함수를 직접 수정하거나 이 상수 재도입 필요.
    INV_MAX_SIZE: 20,               // 인벤토리 최대 슬롯 수
    STATUS_DOT_RATIO: 0.04,         // 상태이상 DoT 피해 비율 (maxHp 기준 4%)
    MIN_NOTHING_CHANCE: 0.12,
    QUIET_STREAK_NOTHING_REDUCTION: 0.05,
    RELIC_PITY_PER_EXPLORE: 0.01,
    RELIC_FIND_MAX_CHANCE: 0.18,
    // 2026-10 Wave 79 (소유자 결정 §82.4 b): 칸이 찼고 교체로 나아질 카드가 없는 탐험 유물 발견은 선택 화면 대신
    //   '유물의 잔향' — 같은 레벨 적 한 마리(spawnEnemy의 기본 경험치 10 + 레벨 × 10)를 처치한 만큼의 계승 정수다.
    RELIC_ECHO_EXP_BASE: 10,
    RELIC_ECHO_EXP_PER_LEVEL: 10,
    // 2026-10 Wave 80: 지역 토벌 의뢰(`data/huntContracts.ts`) — 처치 → 정예 처치 → 우두머리, 회차마다 다시.
    HUNT_CONTRACT_KILL_GOAL: 40,                  // 1단계: 그 지역에서 처치
    HUNT_CONTRACT_ELITE_GOAL: 3,                  // 2단계: 그 지역에서 정예 처치(우두머리 제외) — Wave 83부터 추적 점수 목표 = 이 값 × ELITE_TRACE
    HUNT_CONTRACT_ELITE_TRACE: 10,                // 2단계 정예 추적: 정예 처치 점수(일반 처치 1점)
    HUNT_CONTRACT_PREVIEW_LEVELS: 5,              // 지역 레벨 − 이 값부터 임무 탭에 미리 보인다
    HUNT_CONTRACT_GOLD_PER_LEVEL: 80,             // 1단계 보상 골드 = 지역 레벨 × 이 값
    HUNT_CONTRACT_ENHANCE_MATERIALS: 2,           // 2단계 보상 강화 재료 수
    HUNT_CONTRACT_CHAMPION_ESSENCE_KILLS: 50,     // 3단계 보상 정수 = 같은 레벨 적 처치 정수 × 이 값
    // Wave 81 (소유자 결정 (c) "예고 → 출현, 위협을 키운다"): ×3 · ×1.3이던 동안 240시드 우두머리 사망 0이었다.
    // Wave 82 (소유자 결정 (b) "우두머리를 더 세게"): ×5 · ×1.5 · 격노 +30%이던 Wave 81은 출현 2,757회에 사망 3회였다.
    // Wave 83 (소유자 결정 (b) "위협을 더"): ×6 · ×1.7 · 격노 +40% · 강타 40%이던 Wave 82는 출현 3,661회에 사망 10회(0.27%)였다.
    HUNT_CHAMPION_HP_MULT: 7,                     // 우두머리: 그 지역 일반 개체 대비
    // Wave 85 (소유자 결정 (b)): 생명 배율은 지역 레벨 이 값까지 레벨에 비례한다(`getHuntChampionHpMult`, Lv18 ×4.2 · Lv25 ×5.8).
    //   플레이어 화력은 레벨이 오를수록 생명보다 빨리 늘어 ×7 고정이던 동안 Lv18 전초기지 우두머리는 중앙값 13턴(받는 누적 피해 =
    //   최대 생명의 1.55배)이었고 Lv40대는 2 ~ 4턴(0.2 ~ 0.5배)이었다 — 출현당 사망 6%의 원인(원장 §89).
    HUNT_CHAMPION_HP_FULL_LEVEL: 30,
    // Wave 84 (소유자 결정 (b)): 받는 피해를 키우는 상태(저주 ×CURSE_PLAYER_DMG_TAKEN_MULT)를 거는 우두머리는 이 배율을 그 증폭으로 나눈다
    //   (`getHuntChampionAtkMult`) — 같은 배율 위에 저주가 곱해지던 동안 탑의 대마도사가 우두머리 사망 48회 중 25회였다(원장 §87).
    HUNT_CHAMPION_ATK_MULT: 2.0,
    HUNT_CHAMPION_REWARD_MULT: 4,                 // 우두머리 처치 경험치 · 골드
    HUNT_CHAMPION_OMEN_KILLS: 20,                 // 2단계 완료(기척) 뒤 그 지역 처치 이만큼이면 다음 일반 개체가 우두머리
    HUNT_CHAMPION_PHASE_THRESHOLD: 0.5,           // 격노 문턱(생명 비율)
    HUNT_CHAMPION_PHASE_ATK_BONUS: 0.5,           // 격노: 공격력 +50%
    HUNT_CHAMPION_PHASE_HEAVY_CHANCE: 0.5,        // 격노: 강타 확률
    // Wave 86 (소유자 결정 (c)): 우두머리 준비 안내 — 실효 최대치 대비 생명 · 기력이 이 비율 아래면 접근 경보 · 출현 · 임무 탭이 알린다.
    //   전초기지 우두머리 사망(원장 §89)은 기력이 빈(1 · 9) 플레이어가 경보 뒤에도 쉬지 않고 들어간 경우였다.
    HUNT_CHAMPION_READY_HP_PCT: 0.7,
    // Wave 87 → Wave 88: 예상 타격 계산용 고정 난수(우두머리 · 보스 공용, utils/enemyThreat.ts) — 회피 · 막기 · 방어 자세 판정에
    //   걸리지 않는 값. 강타는 패턴을 강타 확정으로 두고 굴린다.
    ENEMY_THREAT_PROBE_ROLL: 0.999,
    // 2026-11 H5 (소유자 결정 Q1 ~ Q4, docs/EXECUTION_SKETCH_H5_2026-11.md): 보스 충전 강타 — `every`번째 행동이 강타,
    //   그 앞 행동이 충전 차례다. 충전과 강타 사이에 보스 최대 생명 × `breakRatio` 이상을 깎거나 기절시키면 강타가 끊긴다.
    //   보스 데이터(`mechanics.charge`)가 값을 쓰지 않으면 이 기본값이다.
    BOSS_CHARGE_EVERY: 4,
    BOSS_CHARGE_BREAK_RATIO: 0.15,
    // 첫 강타 차례(몇 번째 행동) — 0이면 `every`번째. 2(소유자 결정 "B로 확정", 스케치 §8.1): 첫 행동이 충전, 둘째가 강타 —
    //   `every`번째(4)이던 동안 충전의 58%가 강타 전에 끝나 대응해도 사망이 줄지 않았다(z −0.82 → 2이면 −2.42).
    BOSS_CHARGE_FIRST_STRIKE: 2,
    // 2026-11 B5 (소유자 결정 2026-11-16 "본편 16장 보스 전부"): 장 보스 규칙의 수치 — 그 보스와의 전투에서만(data/chapterBossRules.ts).
    CHAPTER_RULE_COOLDOWN_MULT: 2,
    CHAPTER_RULE_SKILL_MP_MULT: 2,
    CHAPTER_RULE_BUFF_TURN_MULT: 0.5,
    CHAPTER_RULE_ITEM_LIMIT: 1,
    // 2026-12-31 맞춰 막기(docs/design/overhaul-2026-12/TIMED_GUARD_SPEC.md, 소유자 결정 "고요한 숲 한 곳에서 먼저") — 시간은 제안값이고 실기기에서 정한다.
    TIMED_GUARD: Object.freeze({
        REGIONS: Object.freeze(['고요한 숲']) as readonly string[],
        LEAD_MS: Object.freeze({ attack: 640, heavy: 900 }), // 막기를 누른 뒤 고리가 닫힐 때까지
        CLEAN_MS: 70,                 // 닫히는 순간의 앞뒤 — 쳐 냄(피해 0)
        SLIP_MS: 170,                 // 비껴 냄(보통 막기 × SLIP_RATIO)
        SLIP_RATIO: 0.5,
    }),
    // 2026-12-28 숲 조각(docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md, 소유자 결정 "숲부터 만들기" · "전부 다 진행") — 설정 '새 전투 시험'을
    //   켠 플레이어의 사냥 지역(REGIONS — 지역마다 쟀다, 명세 §11)에서만 쓴다. §8 · §11의 자동 플레이로 맞춘 값이다. 적의 생명 · 공격력을 올려서 맞추지 않는다.
    FOREST_SLICE: Object.freeze({
        REGIONS: Object.freeze([
            '고요한 숲', '서쪽 평원', '호수의 신전', '신성한 호수', '잊혀진 폐허', '버려진 광산', '수정 동굴', '고대 하수도', '바람의 고원', '몰락한 전초기지', '어둠의 동굴', '화염의 협곡', '화염의 사원', '용의 둥지',
            '피라미드', '얼음 성채', '북부 설원', '빙하 심연', '고대 마법 탑', '기계 폐도', '천공 정원', '심해 회랑', '붕괴된 마법 요새', '에테르 관문', '차원의 틈새', '암흑 성', '어둠의 지하 감옥', '마왕성',
            '지하 미궁', '공중 신전', '영혼의 강', '금지된 도서관', '세계수 숲', '고대 신전 도시', '차원의 균열 전초기지', '폐기된 연구소', '저주받은 묘지', '용암 지대', '폭풍의 고원', '에테르 폐허', '공허의 회랑',
            '종말의 전장', '고대 보물고', '봄의 정원', '서리 폭풍 유적',
        ]) as readonly string[],
        OUTLEVEL_GAP: 10,             // 지역 레벨보다 이만큼 높은 플레이어가 만난 무리는 걸으며 벤다(§2)
        HEAVY_WITHIN: 3,              // 이 수의 예고 안에 강타가 한 번은 나온다(§3)
        BREAK_RATIO: 0.18,            // 끊기 — 기술 한 번이 최대 생명의 이 비율 이상을 깎으면 예고된 강타가 사라진다
        GUARD_MULT: 0.3,              // 막기 — 이번 적 행동(동료 포함)의 피해 배율(§4)
        GUARD_REPEAT_MULT: 0.6,       // 이어서 막으면 두 번째부터 이 배율이고 기력을 돌려받지 못한다
        GUARD_MP_RATIO: 0.2,          // 첫 막기가 돌려주는 기력(실효 최대 기력의 비율)
        GUARD_MP_MIN: 3,
        STAGGER_MULT: 1.75,           // 받아냄 — 강타를 막은 뒤(또는 반격 자세를 헛돌린 뒤) 다음 피해 행동 한 번의 피해 배율
        COUNTER_MIN_LEVEL: 8,         // 반격 자세를 섞는 지역의 레벨(§11) — 그 아래 지역은 세 예고만 쓴다
        COUNTER_CHANCE: 0.25,         // 반격 자세를 예고할 확률(강타 · 방어 자세가 아닌 몫에서 가져온다)
        COUNTER_MULT: 2,              // 되받아치는 한 방의 배율(일반 공격 기준) — 피해를 주지 않으면 치지 않는다
        PACK_SIZE: 3,                 // 무리 — 우두머리에 붙는 동료 수(§5)
        PACK_HIT_MULT: 0.25,          // 동료 한 명의 타격 — 방어력을 뺀 우두머리 일반 공격의 비율(최소 1)
        PACK_FLOORS: 3,               // 지도마다 무리가 서는 층 수 — 그 층의 상자가 아닌 노드는 모두 무리다
        ALTAR_OFFER_COUNT: 3,         // 제단이 보이는 축복 수(§6) — 아직 없는 것이 모자라면 남은 만큼
        EXTRA_OFFERS: 1, // 한 끼 '맑은 차' · 빛의 길동무 — 제단이 더 보이는 축복 수(LIVING_LOOP_SPEC §3 · COMPANION_LOOP_SPEC §3)
        REFILL_RATIO: 0.3,            // 축복 '끊는 숨' — 강타를 끊으면 돌려받는 기력(실효 최대 기력의 비율)
        DOUBLE_EDGE_HP_RATIO: 0.4,    // 축복 '벼랑 끝' — 생명이 실효 최대의 이 비율 아래일 때(§6)
        STAGGER_HEAL_RATIO: 0.08,     // 갈래 '버텨 낸 숨' — 받아냄을 얻을 때마다 되찾는 실효 최대 생명의 비율(BUILD_RULES_SPEC §3)
        FELL_HEAL_RATIO: 0.005,       // 갈래 '거두는 손' — 쓰러뜨린 동료 하나마다 되찾는 실효 최대 생명의 비율
        STAGGER_EASE_MULT: 0.5,       // 갈래 '받아 흘리기' — 받아냄을 얻은 뒤 적 차례 한 번에 받는 피해의 배율
        DOUBLE_EDGE_TAKEN_MULT: 2,  // 축복 '벼랑 끝' — 한 번 더 친 바로 뒤 적 차례에 받는 피해 배율
        RIPOSTE_RATIO: 1,             // 축복 '돌기둥의 몸' — 막아서 줄인 피해 가운데 돌려주는 비율
        SWEEP_MULT: 1.3,              // 축복 '되받아 쓸기' · '빈틈 찌르기' — 막은(적이 행동을 잃은) 바로 다음 피해 행동의 피해 배율(동료도 모두 쓰러뜨린다)
        PARRY_TAKEN_MULT: 0.7,        // 축복 '맞받아치기' — 공격을 예고한 적을 일반 공격으로 친 차례에 받는 피해 배율
        GUARDIAN_HP_MULT: 1.6,        // 꼭대기 지킴이의 생명 배율(공격력은 그대로)
        GUARDIAN_REWARD_MULT: 2.5,    // 꼭대기 지킴이의 경험 · 골드 배율
    }),
    // 적의 강타 · 맹공 배율(이전에는 enemyAI의 리터럴 1.4) — 충전 강타의 배율 도출(`getChargeReleaseMult`)도 같은 값을 읽는다.
    ENEMY_HEAVY_HIT_MULT: 1.4,
    HUNT_CHAMPION_READY_MP_PCT: 0.3,
    // Wave 82 (소유자 결정 (c)): 같은 회차 안에서 의뢰가 차수로 이어진다 — 의뢰를 끝낸 뒤에도 그 지역에 머무는 구간(고대 마법 탑 Lv31 ~ 35)을 채운다.
    // Wave 84 (소유자 결정 (c)): 3차까지이던 동안 2회차 고대 마법 탑 Lv31 ~ 35는 세 차수를 다 끝낸 뒤 머무는 구간이라 3시간 이상 공백의 2/3였다(원장 §87).
    HUNT_CONTRACT_MAX_ROUNDS: 5,
    HUNT_CONTRACT_ROUND_GROWTH: 0.2,              // 차수마다 우두머리 생명 · 공격력 · 보상 +20%
    // Wave 84: 1단계 처치 목표는 차수마다 같다(40). 40 · 60 · 80으로 늘던 동안 2회차 고대 마법 탑 3시간 공백 58건이 모두
    //   2차 우두머리 직후 — 3차 1단계(처치 80)에서 시작했다(원장 §88).
    HUNT_CONTRACT_KILL_GOAL_PER_ROUND: 0,
    HUNT_CONTRACT_ELITE_GOAL_PER_ROUND: 1,        // 2단계 정예 목표: 3 · 4 · 5 · 6 · 7
    ANOMALY_BASE_CHANCE: 0.12,
    ANOMALY_PITY_PER_EXPLORE: 0.03,
    ANOMALY_MAX_CHANCE: 0.3,
    KEY_EVENT_PITY_PER_EXPLORE: 0.04,
    KEY_EVENT_MAX_CHANCE: 0.35,
    // v4.0 — 신규 시스템 상수
    EXP_SCALE_RATE: 1.15,           // EXP 곡선 — 레벨업마다 요구량 ×1.15. 읽는 곳은 systems/expCurve.ts 하나
    // 2026-11 H2(소유자 결정 S1): 후반 구간의 레벨 요구량 배율 — 레벨 from → to 사이의 레벨업은 이 배율이고 to 뒤는 EXP_SCALE_RATE로 돌아간다.
    //   1회차 Lv41-48 비중 48.4% → 39.8%(자연 플레이 8경로 × 24시드, 1.00 · 1.04 · 1.06을 재서 1.06 — 원장 §166).
    //   적 경험은 그대로다(계승 정수 · 전리품 등급과 연동). 대가: 정수 사다리가 낮은 채 마왕에 닿아 1회차 사망 +0.05(소유자 결정 "1.06 확정").
    EXP_SCALE_RATE_LATE: 1.06,
    EXP_LATE_BAND: { from: 40, to: 48 },
    // cycle 195: EXP_LEVEL_CAP_50 제거 — deprecated 상태로 cycle 99에서 EXP_LEVEL_HARD_CAP으로 이행 완료.
    EXP_LEVEL_HARD_CAP: 150000,     // 레벨당 최대 EXP 요구량 상한선 반감 (기존 300K → 150K)
    RELIC_FIND_CHANCE: 0.08,        // 탐색 시 유물 발견 확률 (8%)
    // 2026-07 감사: 시너지 소프트 pity — 보유 유물 기준 "1개만 더 모으면 완성"되는
    //   시너지 잔여 유물이 pool에 있으면, 유물 3(4)지선다 중 이 슬롯 수만큼은 그
    //   잔여 유물 후보군에서 가중 추첨으로 보장한다 (pickWeightedRelics owned 옵션).
    SYNERGY_PITY_SLOT: 1,
    // Wave 4 O2 (빌드–유물 공명): 현재 빌드 아키타입이 실제로 굴리는 유물 effect
    //   (RELIC_EFFECTS_BY_BUILD 5종)에 곱해지는 추첨 가중치 배율. 1.0이면 편향 없음.
    //   pickWeightedRelics에 buildId를 넘긴 호출부에만 적용되고, 시너지 pity 슬롯은
    //   편향 대상이 아니다(pity가 항상 우선). 1.6은 "내 빌드 유물이 보통보다 눈에
    //   띄게 자주 보이되, 다른 방향으로 갈아탈 선택지는 계속 남는" 수준.
    RELIC_BUILD_FIT_WEIGHT_MULT: 1.6,
    PRESTIGE_ATK_BONUS: 5,          // 환생당 영구 ATK 증가
    PRESTIGE_HP_BONUS: 25,          // 환생당 영구 HP 증가
    PRESTIGE_MP_BONUS: 15,          // 환생당 영구 MP 증가
    PRESTIGE_ESSENCE_REWARD: 200,    // 환생 완료 시 지급되는 계승 정수
    // PR #5 (2026-06) — 프레스티지 적 난이도 스케일링. 기존 프레스티지는 플레이어
    //   스탯만 올려(런이 점점 쉬워짐) 로그라이크 "깊을수록 어려움" 원칙에 역행했다.
    //   환생 rank당 적 hp/atk/def를 곱연산으로 올려 매 승천이 더 단단해지게 한다.
    //   rank0은 변화 없음(신규 플레이어/기본 곡선 불변). PER_RANK 0.05: rank5 +25%,
    //   rank10 +50%. 플레이어 flat 보너스(+5 atk/+25 hp)와 rank10 "스탯 2배" 해금이
    //   부분 상쇄 → net firmer하되 공정. (prestige-enemy-scaling.test.js로 가드)
    PRESTIGE_ENEMY_STAT_PER_RANK: 0.05,   // 환생 rank당 적 hp/atk/def 증가율
    PRESTIGE_ENEMY_REWARD_PER_RANK: 0.08, // 환생 rank당 적 exp/gold 증가율 (난도 보상)
    // 2026-09 Wave 40 (소유자 결정 "더 하드하게" — 연동 + 가산): 계승 rank마다 적의 전투 레벨(생명 · 공격력 · 방어력)이
    //   그 적 레벨의 10%씩 오른다(상한 30%). 보상 · 표시 레벨은 그대로다. 고정 가산(rank당 +1~2레벨)은 Lv1~5 지역 적을
    //   몇 배로 만들어, 거울 없이 4회차에 시드 하나가 20~38번 죽는 사망 루프였다(16시드 탐침). 비례 가산은 초반 지역을
    //   공정하게 두고 중후반을 단단하게 한다 — 같은 탐침에서 최악 시드가 런당 8번 이하였다.
    // 2026-10 Wave 73 (소유자 결정 "회차가 누적됨에 따라 몬스터들도 강해진다"): 비율 = LIMIT × (1 − DECAY^rank) — 계승할
    //   때마다 오르고 오르는 폭은 줄어든다(rank 1 ~ 5: +21 · 35 · 44 · 49 · 53%, 끝없이 다가가는 값 60%). 상한 30%(rank 3)에서
    //   멈추던 동안 4회차부터 적 전투 레벨이 그대로였고 2 · 3회차는 72 · 68%가 한 번도 죽지 않았다. 직선 증가(rank당 +20%,
    //   상한 없음)는 5 · 6회차에 런당 사망 4.2 · 6.5회 · 최악 시드 15 · 18회의 사망 루프였다(80시드 × 계승 5회, 원장 §76).
    PRESTIGE_ENEMY_LEVEL_PCT_LIMIT: 0.6,
    PRESTIGE_ENEMY_LEVEL_PCT_DECAY: 0.65,
    // 영구 스탯(정수 사다리 · 첫 죽음 · 계승 보상)은 이 레벨에 닿을 때까지 레벨에 비례해 적용된다(Wave 40). 계승 런이
    //   Lv1부터 전부 받던 동안 2·3회차 사망이 16시드 모두 0이었다.
    META_BONUS_FULL_LEVEL: 30,
    // 2026-10 Wave 72 (소유자 결정 "정예를 조우했다는 칭호 — 지역별 · 모은 만큼 합산"): 사냥 지역마다 그 지역에서 정예를 처음
    //   만나면 칭호 하나. 칭호 하나의 효과는 지역 레벨 단계로 정한다(`minLevel` 이상 중 가장 높은 단계, 심연 · 표기 없는 지역은
    //   마지막 단계). 효과는 장착과 상관없이 모은 만큼 더해지고 다른 영구 능력치처럼 `META_BONUS_FULL_LEVEL`까지 레벨에 비례한다.
    //   47곳을 모두 모으면 공격력 +51 · 방어력 +25 · 생명 +310 · 기력 +40이다(Lv48 전투 공격력의 수 %).
    ELITE_TITLE_BONUS_BANDS: [
        { minLevel: 0, atk: 0, def: 0, hp: 5, mp: 0 },
        { minLevel: 15, atk: 1, def: 0, hp: 5, mp: 0 },
        { minLevel: 30, atk: 1, def: 1, hp: 5, mp: 0 },
        { minLevel: 45, atk: 2, def: 1, hp: 10, mp: 0 },
        { minLevel: 60, atk: 2, def: 1, hp: 10, mp: 5 },
    ],
    // PR #8 (2026-06) — 프레스티지 해금 효과(PRESTIGE_UNLOCKS). AscensionScreen이
    //   광고하던 rank별 해금이 대부분 dead display text였던 것을 실제 구현.
    //   getPrestigeUnlocks(rank)가 단일 진실 원천(systems/prestigeUnlocks.ts).
    PRESTIGE_ESSENCE_BONUS: 0.10,    // rank≥1: 에센스 획득 +10%
    RELIC_CHOICE_BASE: 3,            // 유물 선택지 기본 3 (rank≥2면 +1 → 4지선다)
    PRESTIGE_RELIC_SLOT_BONUS: 1,    // rank≥2: 유물 최대 보유 +1 (5→6)
    PRESTIGE_ELITE_BONUS: 0.25,      // rank≥3: 엘리트 몬스터 출현 확률 +25%
    PRESTIGE_R10_STAT_MULT: 2,       // rank≥10: 영구 스탯 보너스 ×2 (에테르 초월)
    // feat/prestige-rank-ladder — rank4~9 해금 사다리. PR #8/#10/#11과 동일하게
    //   getPrestigeUnlocks(rank)가 단일 진실 원천. 비퇴행·순수 보너스만 추가.
    PRESTIGE_R4_CAMPFIRE_BONUS: 0.04,     // rank≥4: 캠프파이어 발견율 +4%p
    START_BOOT_RELIC_CHOICES_BONUS: 1,    // rank≥5: 시작 부트 유물 선택지 +1 (3→4)
    PRESTIGE_R6_RELIC_PITY_MULT: 1.5,     // rank≥6: 유물 발견 pity 누적 가속 ×1.5
    // 2026-10 Wave 89: 회차 규칙(data/ascensionRules.ts)의 표적 세트 각인 드롭률 배율 — pity 배율과 곱한다(상한은 같은 calculateCappedLootChance).
    ASCENSION_RULE_SIGNATURE_MULT: 3,
    // 2026-10 Wave 94 (소유자 결정 "로그라이크 느낌 — 회차 규칙 카드 뽑기"): 계승할 때 보이는 회차 규칙 카드 수(아직 정복하지 않은 규칙에서 뽑는다).
    ASCENSION_RULE_OFFER_COUNT: 3,
    // 2026-10 Wave 95 (소유자 결정 "무료 한 번 + 영구 능력치 — 섞어서"): 회차 규칙 패 다시 뽑기. 처음 FREE번은 무료이고 되돌릴 수 없다,
    //   그 뒤 PAID_MAX번까지는 한 번마다 다음 여정으로 넘어가는 정수 사다리 단계의 LADDER_COST만큼을 내려놓는다(계승할 때 적용).
    ASCENSION_RULE_REROLL_FREE: 1,
    ASCENSION_RULE_REROLL_PAID_MAX: 2,
    ASCENSION_RULE_REROLL_LADDER_COST: 0.5,
    CHALLENGE_MODIFIER_SLOTS: 3,          // 챌린지 모디파이어 동시 선택 기본 상한
    PRESTIGE_R7_CHALLENGE_SLOT_BONUS: 1,  // rank≥7: 챌린지 모디파이어 슬롯 +1 (3→4)
    PRESTIGE_R8_ESSENCE_BONUS: 0.10,      // rank≥8: 에센스 획득 추가 +10%p (rank1과 누적 +20%)
    PRESTIGE_R9_ELITE_REWARD_MULT: 1.25,  // rank≥9: 정예 처치 EXP/골드 보상 ×1.25

    // 2026-07 감사 — 장르 갭 (a): 에테르 거울 (에센스 소비 영구 업그레이드 트리).
    //   노드 정의/비용은 data/mirror.ts(MIRROR_NODES), 효과 계산은
    //   systems/mirrorUpgrades.ts(getMirrorEffects)가 단일 진실 원천.
    //   여기 상수는 "레벨당 효과 크기"만 — 노드 존재/비용/최대레벨은 MIRROR_NODES 참조.
    MIRROR_START_GOLD_PER_LEVEL: 100,        // start_gold: 레벨당 시작 골드 +100
    // 2026-10 Wave 96 (소유자 결정 "거울 확장 — 적은 능력치를 많은 정수로, 강해지는 속도를 늦춘다"): 거울 8노드를 다 채운 뒤 열리는
    //   끝없는 단계. k번째 단계(0부터) 비용 = BASE + STEP × k(정수 사다리는 단계당 150), 단계마다 영구 공격력 · 생명 · 기력 중 하나.
    MIRROR_ENDLESS_BASE_COST: 2000,
    MIRROR_ENDLESS_COST_STEP: 500,
    // 2026-10 Wave 97 (소유자 결정 "비용이 너무 가파르게 증가하면 반복되는 플레이에 질린다"): 단계 비용은 여기서 멈춘다(20단계에서 닿는다).
    //   계속 오르던 동안 회차마다 사는 단계가 13 → 7 → … → 3으로 줄었다(원장 §102).
    MIRROR_ENDLESS_COST_CAP: 12000,
    MIRROR_ENDLESS_ATK_PER_LEVEL: 1,
    MIRROR_ENDLESS_HP_PER_LEVEL: 5,
    MIRROR_ENDLESS_MP_PER_LEVEL: 3,
    // 2026-10 Wave 114 (소유자 결정 "정수로 올릴 수 있는 능력치의 한계" · "영구 총상한"): 끝없는 단계는 능력치마다 여기까지다.
    //   상한이 없던 동안 회차마다 6 ~ 7단계씩 직선으로 늘어 rank 12에 90단계였다(원장 §109). 정수 사다리 이월 상한
    //   (`ESSENCE_LADDER_ASCEND_CARRY_MAX_RANKS`)과 합한 것이 정수로 계승 너머까지 남는 능력치의 한계다.
    MIRROR_ENDLESS_MAX_LEVEL: 60,
    MIRROR_CAMPFIRE_BONUS_PER_LEVEL: 0.02,   // campfire_rate: 레벨당 캠프파이어 확률 +2%p
    MIRROR_RELIC_PITY_BONUS_PER_LEVEL: 0.25, // relic_pity: 레벨당 유물 pity 누적 +25%
    MIRROR_REST_DISCOUNT_PER_LEVEL: 0.20,    // rest_discount: 레벨당 휴식 비용 -20%
    MIRROR_ESSENCE_FLOW_BONUS_PER_LEVEL: 0.10, // essence_flow: 레벨당 에센스 획득 +10%
    MIRROR_REVIVE_HP_RATIO: 0.30,            // revive: 부활 시 HP 30%로 복구
    BOSS_PHASE2_THRESHOLD: 0.5,     // 보스 HP 50% 이하 → 패턴 전환
    BOUNTY_EXP_MULT: 2.0,           // 현상수배 EXP = 킬수 × 레벨 × 2.0
    BOUNTY_GOLD_MULT: 3.0,          // 현상수배 골드 = 킬수 × 레벨 × 3.0 (기존 2.5)

    // v4.1 — 등급 시스템
    // cycle 195: RARITY_TIERS / RARITY_SELL_MULT 제거 — UI 컴포넌트는 RARITY_CLASSES 사용,
    //   판매 multiplier는 ShopPanel 등이 별도 처리. 두 키 모두 dead config.
    // Hex 컬러 (인라인 스타일/아이콘/프레임용). Tailwind 클래스 버전은 RARITY_CLASSES 사용.
    RARITY_COLORS,

    // v4.1 — 합성 시스템
    SYNTHESIS_INPUT_COUNT: 3,
    SYNTHESIS_SUCCESS_RATES,
    SYNTHESIS_GOLD_COSTS, // 합성 비용 전반 완화
    SYNTHESIS_FAIL_RETURN: 1,
    SYNTHESIS_PROTECT_COST: 30,

    // v4.1 — 프리미엄 재화
    PREMIUM_CURRENCY_NAME: '에테르 크리스탈',
    INV_EXPAND_COST: 50,
    INV_EXPAND_AMOUNT: 5,
    // cycle 195: COSMETIC_TITLE_COST 제거 — cycle 185 이후 PREMIUM_SHOP.cosmeticTitles 각 항목에
    //   개별 cost 정의 (100/100/150/200). 통합 상수 dead.
    REVIVE_COST: 20,

    // v4.3 — 아이템 강화 시스템
    ENHANCE_MAX: 10,
    ENHANCE_STAT_BONUS: 0.1,   // 강화 레벨당 스탯 10% 보너스
    ENHANCE_COSTS: [150, 400, 800, 1800, 3500, 7000, 13000, 25000, 50000, 90000], // +0 -> +1부터 비용 필요
    // 초반부터 성공을 보장하지 않고, 고강화에서는 투자 결정을 요구하는 단계형 곡선.
    ENHANCE_RATES: [0.90, 0.80, 0.70, 0.60, 0.50, 0.42, 0.35, 0.28, 0.22, 0.18],
    ENHANCE_MATERIAL_COSTS: [1, 1, 1, 2, 2, 3, 3, 4, 4, 5],
    // 2026-11 H6 (소유자 결정 "권고안대로" — 실행 스케치 EXECUTION_SKETCH_H6_2026-11.md): 강화가 이 단계에 닿을 때 갈래 둘 중 하나를
    //   고른다(`data/enhanceBranches.ts` · `utils/enhanceBranch.ts`). 순서대로다 — 갈래 i는 이 표의 i번째 단계다.
    ENHANCE_BRANCH_LEVELS: [3, 6],
    // 2026-11 E9 (소유자 결정 Q7 (a) "재료를 골드로 구매", 원장 §163 · §164): 마을 상점이 강화 재료를 판다 — 이번 여정에 k개를 샀으면
    //   다음 하나는 기본값 + 오름폭 × k(상점 가격 규칙 `getShopBuyPrice`를 거친다). 강화를 막던 것이 골드가 아니라 재료였다.
    ENHANCE_MATERIAL_BUY_BASE: 1000,
    ENHANCE_MATERIAL_BUY_STEP: 500,

    // 레벨업 성장치
    HP_PER_LEVEL: 20,               // 레벨당 기본 HP 증가
    MP_PER_LEVEL: 10,               // 레벨당 기본 MP 증가
    ATK_PER_LEVEL: 3,               // 레벨당 기본 ATK 증가 (slice 19: 2 → 3, 레벨업 턴수 단축 체감)
    DEF_PER_LEVEL: 1,               // 레벨당 기본 DEF 증가

    // slice 19 — 몬스터 스폰 곡선 (기존 spawnEnemy inline 120+30L / 10+2L)
    // HP 곡선 70+32L: Lv1 -32%, Lv20 -1%, Lv50 +3% — 초반 전투 템포만 선택적 가속
    MONSTER_HP_BASE: 70,
    MONSTER_HP_PER_LEVEL: 32,
    // PR #3 (2026-06) — 적 DEF 곡선. spawnEnemy가 이전엔 def를 아예 안 만들어
    //   enemy.def는 항상 undefined였고 calculateDamage도 무시 → 적 방어력 완전 dead.
    //   def = BASE + level×PER_LEVEL (+ depth×PER_DEPTH). 비율 경감 K=100과 결합 시
    //   초반(Lv≤6 def≈4~9)은 ~4~8% 경감(무시 가능), 중후반(Lv30 def≈33 / Lv50 def≈53)은
    //   33~35% 경감으로 firmer. mid-game-ttk-bands 밴드(2~9턴) 내 검증 완료.
    MONSTER_DEF_BASE: 3,
    MONSTER_DEF_PER_LEVEL: 1,
    MONSTER_DEF_PER_DEPTH: 1,       // 무한 심연 depth당 추가 def (level 외 추가 압박)
    MONSTER_GOLD_BASE: 16,          // 초반 휴식 경제: Lv1 골드 18 → 3-4전투당 휴식 1회
    // 2026-11 적 레벨 폭(소유자 결정 "지역 레벨 ±4 · 강한 종은 폭 위쪽" · "지역 레벨÷5, 최대 ±4") — 일반 조우는
    //   지역 레벨 ± min(이 값, ⌊지역 레벨 ÷ ENEMY_LEVEL_SPREAD_STEP⌋) 안이다. 판정은 utils/enemyLevel.ts.
    ENEMY_LEVEL_SPREAD: 4,
    // 폭이 1레벨 늘어나는 지역 레벨 간격 — 레벨 차이가 주는 강함(생명 70 + 32L)은 낮은 레벨일수록 크다. 고정 ±4 · Lv3 지역
    //   1 ~ 5는 1회차 사망 1.08 → 1.45(서쪽 평원 멧돼지)였고, 이 간격(어디서나 약 ±15 ~ 18%)은 1.14로 유의하지 않았다(원장 §157).
    ENEMY_LEVEL_SPREAD_STEP: 5,
    // 접두어 배율 m을 같은 강함의 레벨로 바꾸는 오프셋 — (m − 1) × (레벨 + 이 값). 생명 곡선(70/32 ≈ 2.2) · 공격력
    //   곡선(15/4 ≈ 3.8)의 가운데다. 화면의 "+N" 표시에만 쓴다(스탯은 배율 그대로).
    PREFIX_LEVEL_EQUIV_OFFSET: 3,

    // slice 19 — 첫 유물 보장: 유물 0개 상태로 N탐험 경과 시 다음 전투형 탐험에서 유물 선택 보장
    FIRST_RELIC_PITY_EXPLORES: 6,

    // 레벨 마일스톤 보상
    LEVEL_MILESTONE_EVERY: 5,       // N레벨마다 골드 보너스
    LEVEL_MAJOR_MILESTONE_EVERY: 10, // N레벨마다 스탯 보너스
    MILESTONE_GOLD_PER_LV: 60,      // 마일스톤 골드 = level × 60
    MILESTONE_STAT_HP: 25,          // 메이저 마일스톤 HP 보너스
    MILESTONE_STAT_MP: 12,          // 메이저 마일스톤 MP 보너스
    MILESTONE_STAT_ATK: 4,          // 메이저 마일스톤 ATK 보너스

    // 아이템 티어별 장착 최소 레벨
    TIER_REQ_LEVEL,

    // 루팅 보너스 드랍
    LOOT_BONUS_MIN_LEVEL: 30,       // 보너스 장비 드랍 최소 추정 레벨
    LOOT_BOSS_BONUS_CHANCE: 0.25,   // 보스 보너스 장비 드랍 확률
    LOOT_NORMAL_BONUS_CHANCE: 0.06, // 일반 보너스 장비 드랍 확률
    LOOT_BASE_EXP: 10,             // 레벨 추정 기본 EXP
    LOOT_EXP_LEVEL_DIVISOR: 5,     // 레벨 추정 EXP 나눗수

    // 후반 강화 재료 드롭 (2026-09 Wave 39, 소유자 결정 "후반 드롭") — 초반 공급원(Lv3~18 지역의 코볼트 · 광석골렘)이
    //   끝난 뒤에도 탐험이 강화 재료를 낸다. 드롭 표와 무관하게 적 레벨로 판정한다(표가 있는 적은 보너스 장비 판정을 건너뛴다).
    ENHANCE_MATERIAL_LATE_DROP_MIN_LEVEL: 25,
    ENHANCE_MATERIAL_LATE_DROP_CHANCE: 0.02,
    ENHANCE_MATERIAL_LATE_BOSS_DROP_CHANCE: 0.5,

    // 난이도 매니저
    DIFFICULTY_BATTLE_WINDOW: 20,   // 최근 N 전투 분석
    // 신입 보호 (B+ 재설계 2026-06): 적을 "약화"시키지 않는다 — Lv1·첫 N전투에서
    //   불운한 즉사만 방지하는 초미세 상한 보정. EXP/골드 강제 보너스 제거(중립).
    //   기존(적 약화 HP×0.88/ATK×0.82)은 초반을 너무 쉽게 만들던 주원인 → 제거.
    BEGINNER_GRACE_MAX_LEVEL: 1,    // 이 레벨 이하에서만 적용 (기존 3)
    BEGINNER_GRACE_BATTLES: 2,      // 첫 N전투까지만 적용 (기존 5)
    BEGINNER_GRACE_ENEMY_MULT: 0.95, // 적 HP/ATK 상한 (기존 0.88/0.82 → 거의 정상)

    // 첫 죽음 메타 보상 (C-1, B+ 2026-06): 첫 사망 시 영구 메타 보너스 1회 지급 →
    //   "죽어도 남는다"를 1회차에 학습시켜 가혹한 완전 리셋 페널티를 공정하게 완충.
    //   메타는 RUN을 넘어 보존되어 다음 런 starter 스탯이 강해진다.
    FIRST_DEATH_BONUS_ATK: 2,       // 첫 죽음 영구 ATK
    FIRST_DEATH_BONUS_HP: 20,       // 첫 죽음 영구 최대 HP

    // 시작 부트 (B-1, B+ 2026-06): 캐릭터 생성 직후 유물 N선택 제공 → 첫 빌드 결정을
    //   0분에 노출(Hades 거울 / StS Neow). 느린 초반을 "내 빌드 실험"으로 전환.
    START_BOOT_RELIC_CHOICES: 3,
    // 관대함 하향 (2026-07 밸런스 감사): 0분에 legendary/epic이 뜨면 런 전체가 행운으로
    //   결정됨 — 로그라이크의 "적당한 불친절함"을 해치는 최상위 이상치. 시작 부트 후보
    //   풀만 rare 이하로 제한(파워는 그라인드가 아니라 선택/숙련에서 나와야 한다는 B+
    //   철학). 프레스티지/거울로 얻는 "선택지 수 증가"(startBootChoices)는 이 캡과
    //   독립 — 등급은 낮아도 더 많이 볼 수 있다.
    START_BOOT_RARITY_CAP: 'rare',

    // 초반 정예 (A-4, B+ 2026-06): Lv ≤ cap에서 낮은 확률로 "정예" 개체 스폰 →
    //   "방심하면 죽는" 첫 위협 모먼트. 완전 엘리트(1.8~2.5x)는 Lv1에 불공정하므로
    //   자동 조우는 전용 완화 배율로 시작 자원 고갈을 제한하고, 선택형 정예는 별도 강도를 유지한다.
    EARLY_ELITE_LEVEL_CAP: 6,       // 이 맵 레벨 이하에서만 초반 정예 스폰
    EARLY_ELITE_CHANCE: 0.10,       // 초반 전투당 정예 스폰 확률
    EARLY_ELITE_MULT: 1.4,          // 자동 등장 정예 HP/ATK 배율 — 시작 물약 2개 고갈 꼬리 완화
    EARLY_ELITE_PHASE_ATK_BONUS: 0.20,
    EARLY_ELITE_PHASE_HEAVY_BONUS: 0.10,
    ELITE_PHASE_ATK_BONUS: 0.25,
    ELITE_PHASE_HEAVY_BONUS: 0.15,

    // 캠프파이어 노드 (Phase 2, B+ 2026-06): 던전 탐험 중 "휴식 vs 단련" 반복 결정
    //   (Slay the Spire 캠프파이어). 위협(A-1/A-4)이 강해진 만큼 회복은 실질 선택이 됨.
    //   휴식=즉시 생존, 단련=다음 전투 공격 버프(다가올 위험에 베팅). 결정 밀도 ↑.
    CAMPFIRE_CHANCE: 0.08,          // 던전 탐험당 모닥불 조우 확률
    // 2026-11 소유자 결정 "이야기 이벤트는 확정이 아니라 확률": 사냥 지역에서 기다리는 이야기 단계는 탐험마다 이 확률로
    //   나타난다(탐험 수 · 지역 · 이야기 · 단계의 해시 — 탐험 난수를 쓰지 않는다). 안전지대의 단계는 탐험 단추가 곧 그 이야기라 확정이다.
    CHAIN_STEP_ENCOUNTER_CHANCE: 0.2,
    CAMPFIRE_HEAL_RATIO: 0.4,       // 휴식 선택 시 maxHP/maxMP 회복 비율
    // 관대함 하향 (2026-07 밸런스 감사): 단련 ATK 버프 +40% → +30%. 회복(40%)은 소모전
    //   완충 장치라 불친절함 하향 대상이 아니므로 유지 — 단련만 "다음 전투를 거의
    //   무료로 이기게 해주는" 수준의 관대함을 낮춘다.
    CAMPFIRE_FORGE_ATK: 0.3,        // 단련 선택 시 다음 전투 ATK 버프 비율 (+30%, 기존 +40%)
    CAMPFIRE_FORGE_TURNS: 5,        // 단련 버프 지속 턴 (다음 전투를 대체로 커버)

    // 탐험 스카우팅 (2026-07 감사 (b)): 던전 탐험 시 사전 정찰 선택 카드 2~3장을 제시해
    //   "정보 없는 단일 버튼 탐험"에 사전 결정 지점을 추가한다 (StS 노드맵/FTL 비콘 이식).
    //   체인 > 캠프파이어 > 스카우팅 > 나머지 롤 순으로 우선순위. 매번 뜨면 모바일 루프
    //   마찰이 크므로(스카우팅 1회 = 탭 +1) 확률형. 선택 화면이 연속되지 않도록
    //   optional spacing과 함께 0.15로 운영하며, 실제 관찰 뒤 한 축씩만 재조정한다.
    SCOUT_CHANCE: 0.15,                 // 던전 탐험당 스카우팅 조우 확률
    SCOUT_ELITE_CARD_CHANCE: 0.15,      // 3번째 슬롯이 "정예의 흔적" 카드로 대체될 확률
    SCOUT_COMBAT_REWARD_BONUS: 0.1,     // "전투의 기척" 선택 시 해당 전투 처치 보상(EXP/골드) +10%
    SCOUT_ELITE_HP_MULT: 1.5,           // 선택형 전투 + 확정 유물 보상이라 자동 초반 정예보다 강하게 유지
    // 관대함 하향 (2026-07 밸런스 감사): "이상 신호" 카드는 전투 회피 + quiet 롤(이변/유물/
    //   이벤트)만 굴려 사실상 "안전 버튼"이었다. quiet 롤의 anomaly(중독/화상 등 부정 효과)
    //   확률에만 ×1.5 가중해 위험을 소폭 되돌린다 — 유물/이벤트 확률은 그대로 두어
    //   "안전하지만 완전히 안전하지는 않은" 카드로 재조정.
    SCOUT_SIGNAL_ANOMALY_MULT: 1.5,

    // 원정 보스 접근 게이지 (2026-07 감사 축4 — 모바일 세션 정합): 구역 보스의 기존 15%
    //   순수 랜덤 강제 조우(exploreUtils.spawnEnemy)를 제거하고, 미격파 구역 보스가 있는
    //   던전에서 탐험할 때마다 누적되는 게이지로 대체한다. 만충 시 다음 탐험에서
    //   "도전 vs 회피" 선택 카드(StS 위험 선택)를 제시 — 15% 기댓값(~6.7탐험당 1회)과
    //   유사한 리듬을 유지하도록 1/0.14 ≈ 7.1탐험에 만충.
    BOSS_GAUGE_PER_EXPLORE: 0.14,   // 미격파 구역 보스 던전 탐험당 게이지 누적량 (약 7~8탐험에 만충)
    // Wave 62 C5(소유자 결정 "회피 — 계속 나아간다"를 설명대로): 회피를 고르면 그 탐험은 일반 롤로 이어지고, 그 지역을
    //   이 횟수만큼 더 탐험하는 동안 카드가 뜨지 않는다. 게이지는 만충 그대로라 그 뒤 다시 도전할 수 있다.
    //   5 = 빈 게이지가 다시 차는 탐험 수(⌈1/0.14⌉ = 8)보다 짧다 — 회피가 도전 실패(게이지 0)보다 싸지 않고, 보스의
    //   압박은 원정 한 번 안에 돌아온다. 그래도 5번이면 사냥 임무 몇 마리 · 정찰 한 번은 이어 갈 수 있다.
    BOSS_GAUGE_EVADE_EXPLORES: 5,

    // 현상수배 카운트
    BOUNTY_MIN_COUNT: 5,            // 현상수배 최소 처치 수
    BOUNTY_COUNT_RANGE: 6,          // 현상수배 처치 수 범위 (min + 0~range-1)
    // 2026-10 Wave 62 (원장 §61.4 C12): 현상수배 대상 지역의 레벨 창 = [레벨 − BELOW, 레벨 + ABOVE].
    //   창 안에 걸어갈 수 있는 사냥 지역이 없으면(최고 지역 Lv75 너머) 아래쪽을 BELOW씩 넓힌다.
    BOUNTY_LEVEL_WINDOW_BELOW: 10,
    BOUNTY_LEVEL_WINDOW_ABOVE: 5,

    // 전투 계산 — 속성 배율
    ELEMENT_WEAK_MULT: 1.25,        // 속성 약점 피해 배율
    ELEMENT_RESIST_MULT: 0.75,      // 속성 저항 피해 배율
    // 2026-10 Wave 57: 원소 저항 장비(`data/equipmentPassives.ts`)가 그 원소의 적 공격 피해에 곱하는 배율 — "50% 감소"(소유자 결정).
    //   적 공격의 원소는 적 자신의 원소(`resistance`)다. 같은 원소를 막는 장비가 둘이어도 한 번만 곱한다.
    EQUIP_ELEMENT_RESIST_MULT: 0.5,
    // 전투 계산 — 기본 공식
    GUARD_DAMAGE_MULT: 0.65,        // 가드 중 받는 피해 배율
    DAMAGE_BASE_RATIO: 0.9,         // 데미지 최솟값 비율 (분산 하한)
    DAMAGE_VARIANCE: 0.2,           // 데미지 분산 폭
    ENEMY_DEF_K: 100,               // 적 DEF 비율 경감 분모: mitigated = dmg × K/(K+def).
                                    //   def=K면 정확히 절반. flat 차감과 달리 스케일 붕괴 없음.
    // 상태이상 ATK 패널티 배율
    // 2026-10 Wave 55: 적 실명은 공격력 감소가 아니라 빗나감이다(연막탄 "적 명중률 하락", 소유자 결정 "전부 설명대로").
    //   빗나감 확률은 이전 공격력 배율 BLIND_ATK_MULT(0.65, 이번에 제거 — 읽는 곳이 없다)와 기대 피해가 같다(1 − 0.65).
    BLIND_ENEMY_MISS_CHANCE: 0.35,
    FEAR_ATK_MULT: 0.70,
    CURSE_ATK_MULT: 0.75,
    // 저주 DoT 비율 (maxHp 기준)
    CURSE_DOT_RATIO: 0.03,
    // cycle 108: 플레이어가 curse 상태일 때 받는 피해 배율. 적 cursedTurns가
    // CURSE_ATK_MULT(0.75)로 적의 ATK를 줄이는 것과 짝을 이루는 player-side 페널티.
    // MSG.SKILL_CURSE_AMPLIFY("저주가 강화되어 피해가 증폭됩니다") 의도 구현.
    CURSE_PLAYER_DMG_TAKEN_MULT: 1.30,
    // cycle 109: 플레이어가 blind 상태일 때 공격이 빗나갈 확률. 적의 BLIND_ENEMY_MISS_CHANCE(0.35, Wave 55 —
    // 그 전에는 적 ATK ×0.65)와 짝을 이루는 player-side 페널티. 다중 턴 효과 — 저주해제
    // 주문서 / purify 스킬 / 휴식으로 해제될 때까지 매 행동마다 roll.
    BLIND_PLAYER_MISS_CHANCE: 0.30,
    // cycle 110: 플레이어가 fear 상태일 때 flinch(턴 무위) 확률. 적의 FEAR_ATK_MULT
    // (0.70)와 짝을 이루는 player-side 페널티. blind miss(0.30)보다 약간 낮게 — 두 개가
    // 동시에 부여되는 상황에서 over-disable 방지. 다중 턴 효과.
    FEAR_PLAYER_FLINCH_CHANCE: 0.25,
    // 플레이어 기본 최대 HP (maxHp 미설정 시 fallback)
    DEFAULT_MAX_HP: 150,

    // v4.3 — 주간 미션
    WEEKLY_MISSIONS: [
        { id: 'weeklyKills', target: 50, reward: { gold: 10000, premiumCurrency: 5 }, label: '주간: 몬스터 50마리 처치' },
        { id: 'weeklyExplore', target: 20, reward: { gold: 8000, premiumCurrency: 5 }, label: '주간: 20회 탐험' },
        { id: 'weeklyBoss', target: 3, reward: { gold: 15000, premiumCurrency: 10 }, label: '주간: 보스 3마리 처치' },
    ],

    // v4.3 — 챌린지 런
    CHALLENGE_MODIFIERS: [
        { id: 'halfHp', label: '약한 생명력', desc: '최대 생명력이 절반으로 줄어듭니다.' },
        { id: 'noGold', label: '빈손의 시작', desc: '시작 골드가 없고 얻는 골드도 절반으로 줄어듭니다.' },
        { id: 'randomSkills', label: '뒤섞인 기술', desc: '기술을 쓰면 다른 기술이 무작위로 발동합니다.' },
        { id: 'eliteOnly', label: '강적의 길', desc: '보스를 제외한 모든 적이 정예 적으로 등장합니다.' },
        { id: 'noPotion', label: '물약 없이', desc: '회복과 보조 아이템을 사용할 수 없습니다.' },
        { id: 'blindMap', label: '길 잃은 여행', desc: '현재 위치와 지도 정보가 숨겨집니다.' },
    ],

    // 다른 차원의 묘비(2026-10 Wave 70, 소유자 결정 "이벤트식으로 발생 · 실제 플레이어 묘비만" → 2026-12-30 "싸우지 말고 기도로 ·
    //   확률 현저히 낮춰") — 다른 플레이어의 공개 묘비가 탐험 이벤트로 나타난다. 하루에 만나는 묘비 수가 DAILY_INVADE_LIMIT다.
    DAILY_INVADE_LIMIT: 2,
    DIMENSION_GRAVE_EVENT_CHANCE: 0.005,     // 자격이 있는 탐험 1회당(풀이 비면 난수를 쓰지 않는다)
    // 기도로 받는 것 하나 — 골드 > 재료 · 소모품 > 일반 장비 > 고급 장비(합 1). 고르기는 `systems/gravePrayer.ts`
    DIMENSION_GRAVE_PRAYER_CHANCES: { gold: 0.7, supplies: 0.25, gear: 0.04, fineGear: 0.01 },
    DIMENSION_GRAVE_PRAYER_GOLD_MULT: 10,    // 골드 = 내 레벨 일반 적 한 마리의 기본 골드 × 이 값
    DIMENSION_GRAVE_PRAYER_HEAL_RATIO: 0.1,  // "기도" — 실효 최대 생명의 10% 회복
    DIMENSION_GRAVE_POOL_LIMIT: 20,          // 최근 공개 묘비 몇 개를 불러올지
    DIMENSION_GRAVE_REFRESH_MS: 10 * 60 * 1000,
    DIMENSION_GRAVE_NAME_MAX: 16,            // 표시 이름 상한(인트로 이름 입력 maxLength와 같다)
    DIMENSION_GRAVE_UPLOAD_ITEM_LIMIT: 3,    // 사망 때 공개 묘비에 올리는 유품 수(rules 상한 5 안쪽)

    // 떠돌이 행상인(2026-10 Wave 75, 소유자 결정 "가방은 현행 유지, 대신 낮은 확률의 이벤트로 행상인 — 물품은 늘 바뀌고 가끔 희귀한
    //   재료 · 장비, 판매도 가능"): 사냥 지역 탐험 중에 드물게 만난다. 만남 · 재고는 탐험 난수를 쓰지 않고 탐험 수 · 지역의 해시로
    //   정한다 — 만나지 않는 탐험의 난수열은 기능 이전과 같다(`utils/wanderingMerchant.ts`). 판매가는 상점과 같다(경제 불변).
    WANDERING_MERCHANT_CHANCE: 0.012,              // 자격이 있는 탐험 1회당 — 약 80탐험(모델 2시간)에 한 번
    WANDERING_MERCHANT_PRICE_MULT: 1.3,            // 떠돌이 할증(기본 상품)
    WANDERING_MERCHANT_RARE_CHANCE: 0.35,          // 희귀 상품 한 칸이 붙을 확률
    WANDERING_MERCHANT_RARE_PRICE_MULT: 2,         // 희귀 상품 할증
    WANDERING_MERCHANT_RARE_MATERIAL_PRICE_PER_LEVEL: 40, // 희귀 재료(강화 재료)의 최저가 = 지역 레벨 × 이 값
    WANDERING_MERCHANT_CONSUMABLE_PRICE_FLOOR: 60,          // 소모품은 기본가가 max(이 값, 지역 레벨 × 아래 값) 이하인 것만 — Lv1에 영웅의 물약을 팔지 않는다
    WANDERING_MERCHANT_CONSUMABLE_PRICE_PER_LEVEL: 20,

    // 오늘의 원정지(2026-11 E6, 소유자 결정 2026-11-24 "날짜로 자동 선정") — 그날의 지역 처치 골드 · 경험을 조금 올린다.
    //   서버 · 운영 없이 날짜 키(오늘의 임무와 같은 기기 날짜)와 레벨 구간의 해시로 고른다 — 난수를 쓰지 않는다(`utils/dailyExpedition.ts`).
    //   놓쳐도 잃는 것이 없다(연속 기록 · 수령 없음). 시계를 바꾸면 고른 지역만 바뀐다 — 받을 보상이 아니라 작은 배율이라 받아들인다.
    DAILY_EXPEDITION_REWARD_MULT: 1.2,       // 그 지역에서 처치한 적의 골드 · 경험 배율(정수는 경험에서 나오는 만큼만 따라 오른다)
    DAILY_EXPEDITION_BAND_LEVELS: 5,         // 레벨 구간 폭 — 구간 안에서는 하루 내내 같은 지역(레벨업마다 바뀌지 않는다)
    DAILY_EXPEDITION_MIN_CANDIDATES: 2,      // 후보가 이보다 적은 구간(Lv1 ~ 5)은 원정지가 없다 — 늘 같은 지역이면 상시 보너스다
    DAILY_EXPEDITION_GATE_WINDOW: 5,         // 후보 = 구간 첫 레벨이 들어갈 수 있는 사냥 지역 중 경로 게이트가 그 최고값 − 이 값 이상인 곳

    // 발견 체인 (Discovery Chains)
    DISCOVERY_CHAINS,

    // 스킬 교체 비용
    SKILL_SWAP_COST: 50,

    // 2026-10 Wave 62 (원장 §61.4 C1, 소유자 결정 "전부 설명대로"): 도전 규칙 수 → 전투 경험치 · 골드 배율(인덱스 = 고른 규칙 수).
    //   선택 화면(ChallengeModifierPicker)이 같은 표에서 "+20% / +50% / +100% / +150%"를 그린다 — 화면은 +20 ~ +150%를 약속하고
    //   엔진은 3개부터 ×1.5 · 4개 ×2.0(1 ~ 2개는 보상 없음)이던 표({ threshold: 3, mult: 1.5, fullThreshold: 4, fullMult: 2.0 })를 대신한다.
    CHALLENGE_REWARD_MULT_BY_COUNT: [1, 1.2, 1.5, 2.0, 2.5],

    // v5.0 — 진 엔딩
    PRIMAL_SHARD_DROP_CHANCE: 0.5,  // 마왕 처치 시 파편 드랍 확률 (기존 0.4 → 진 엔딩 접근성 개선)
    PRIMAL_SHARD_REQUIRED: 3,       // 진 보스 해금에 필요한 파편 수

    // v4.3 — 무한 심연 강화
    ABYSS_MILESTONE_REWARDS,
    ABYSS_BOSS_FLOORS: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
    ABYSS_BOSS_NAMES,

    // 연속 처치 (Kill Streak) 시스템
    KILL_STREAK_DECAY_MS: 30000,        // 30초 비전투 시 스트릭 초기화
    KILL_STREAK_TIERS: [3, 5, 10, 20], // 보너스 발동 임계 연속 처치 수
    KILL_STREAK_ATK_BONUS: [0.05, 0.10, 0.18, 0.30], // 각 티어 ATK 배율 보너스
    KILL_STREAK_CRIT_BONUS: [0.03, 0.06, 0.10, 0.15], // 각 티어 CRIT 보너스

    // 인벤토리 UX 임계값
    INV_FULL_THRESHOLD: 18,             // 인벤토리 과밀 경고 임계 (최대의 ~90%)
    // 전투 결과 카드 — 승리 뒤 생명 · 기력이 이 비율 이하면 회복을 권하고 한 장 접기(D1)를 막는다(실효 최대치 기준)
    POST_COMBAT_HP_LOW_RATIO: 0.35,
    POST_COMBAT_MP_LOW_RATIO: 0.3,
    // 2026-11 H1 연속 탐험(docs/EXECUTION_SKETCH_H1_2026-11.md, `utils/autoExplore.ts`) — 걸음 사이 박자(전투 속도 ×2면 절반) ·
    //   설정의 생명 멈춤 문턱(소유자 결정 Q3 (b) 30 · 50 · 70%, 기본 50% — 실제 멈춤은 위 결과 카드 문턱 아래로 내려가지 않는다) ·
    //   "최소 피해 한 방" 시험 굴림(첫 굴림 = 피해 분산 최소, 나머지 = 치명타 · 빙결 판정에 걸리지 않는 값).
    AUTO_EXPLORE_STEP_MS: 450,
    AUTO_EXPLORE_HP_STOP_OPTIONS: [0.3, 0.5, 0.7],
    AUTO_EXPLORE_HP_STOP_DEFAULT: 0.5,
    AUTO_EXPLORE_PROBE_VARIANCE_ROLL: 0,
    AUTO_EXPLORE_PROBE_OTHER_ROLL: 0.999999,

    // 2026-11 지역 지도(docs/OVERWORLD_WALK_DESIGN_2026-11.md) — 3단계(소유자 결정 2026-11-16): 사냥 지역 전부가 지도다
    //   (안전지대 · 층이 있는 혼돈의 심연 · 몬스터 없는 곳 제외 — 목록 = `maps.ts`의 사냥 지역, 계약이 둘을 대조한다).
    //   2026-12부터 지도는 노드 지도(아래)이고 칸 지도는 지웠다(`DATA_VERSION` 5.2가 이전 세이브의 칸 지도를 노드 지도로 바꾼다).
    //   지역 레벨 10레벨 구간(최대 `FIELD_MAP_SIZE_MAX_BAND`)마다 층이 늘고, 상자는 3 + ⌊구간 ÷ 2⌋ + 0 ~ 1개다.
    FIELD_MAP_REGIONS: [
        '고요한 숲', '서쪽 평원', '호수의 신전', '신성한 호수', '잊혀진 폐허', '버려진 광산', '수정 동굴', '고대 하수도', '바람의 고원',
        '몰락한 전초기지', '어둠의 동굴', '화염의 협곡', '화염의 사원', '용의 둥지', '피라미드', '얼음 성채', '북부 설원', '빙하 심연',
        '고대 마법 탑', '기계 폐도', '천공 정원', '심해 회랑', '붕괴된 마법 요새', '에테르 관문', '차원의 틈새', '암흑 성',
        '어둠의 지하 감옥', '마왕성', '지하 미궁', '공중 신전', '영혼의 강', '금지된 도서관', '세계수 숲', '고대 신전 도시',
        '차원의 균열 전초기지', '폐기된 연구소', '저주받은 묘지', '용암 지대', '폭풍의 고원', '에테르 폐허', '공허의 회랑', '종말의 전장',
        '고대 보물고', '봄의 정원', '서리 폭풍 유적',
    ],
    FIELD_MAP_SIZE_MAX_BAND: 7,
    // 2026-12 노드 지도(docs/design/overhaul-2026-12/NODE_MAP_RULES.md, 소유자 결정 "권고대로") — 사냥 지역 지도의 유일한 모양이다.
    //   구간(지역 레벨 ÷ 10)마다 중간 층 수 · 모든 경로의 조우 하한 E · 폭 Δ, 상자 최대 경로의 조우 상한(E + 여분).
    //   전환 측정(작업 단위 5, 변형 C — 소유자 결정 "C로 확정")에서 층 +1 · 하한 [1,1,2,2,3,3,3,4] → [2,2,2,3,3,3,4,4] · 폭 +2 ·
    //   상자 최대 경로는 하한만큼만 싸운다로 정했다 — 자동 오르기 1회차 시간이 격자와 +0.4h(z 0.8), 사망 유의하지 않음.
    //   상자 상한은 지금 상자 수(`getFieldChestCountRange` + 0 ~ 1)이고, 상자 최대 경로가 그 수를 연다.
    FIELD_NODE_ROWS_BY_BAND: [7, 8, 9, 10, 11, 12, 13, 13],
    FIELD_NODE_ENCOUNTER_MIN_BY_BAND: [2, 2, 2, 3, 3, 3, 4, 4],
    FIELD_NODE_ENCOUNTER_SPREAD_BY_BAND: [4, 4, 4, 5, 5, 5, 6, 6],
    FIELD_NODE_CHEST_PATH_EXTRA_ENCOUNTERS: 0, // 상자 최대 경로의 조우는 하한 E + 이 값 이하
    FIELD_NODE_ROW_THREE_CHANCE: 0.4,      // 중간 층이 노드 3개일 확률(아니면 2개)
    FIELD_NODE_LINK_BOTH_CHANCE: 0.35,     // 연결을 만들 때 위 · 아래 노드를 함께 넘길 확률 — 낮을수록 갈림이 많다
    FIELD_NODE_SHAPE_ATTEMPTS: 24,
    FIELD_NODE_SHAPE_FALLBACKS: 3,          // 종류 배정이 기본 모양에서 모두 실패하면 넘어가 볼 모양 후보 수(그래도 실패하면 비상 지도)
    FIELD_NODE_KIND_ATTEMPTS: 12,          // 모양 하나에서 종류 배정을 다시 해 보는 횟수
    FIELD_NODE_REPAIR_STEPS: 400,          // 종류 배정의 국소 탐색 걸음 — 상자 경로를 고정한 뒤 나머지 노드를 한 자리씩 바꿔 경로 제약을 맞춘다
    FIELD_NODE_FOG_ROWS: 2,                // 지금 층에서 이만큼 위까지 노드 종류가 보인다(위치 · 길 · 꼭대기 마당은 늘 보인다)
    // 2026-12 랜드마크 노드(원장 §204, 소유자 결정 "정예 · 모닥불 · 사건 기척", 노드 지도 규칙 §2 (나) 기척 편향) — 지도마다 조우 노드
    //   몇 개에 기척 하나를 단다(`systems/fieldNodeOmen.ts`). 결과를 고정하지 않고 그 노드에서 하는 탐험 한 번의 이미 있는 문턱만 바꾼다
    //   (새 추첨 없음). elite 정예 추첨 문턱에 더하는 값(초반 구간 · 강적의 길 제외) · campfire 모닥불 문턱에 더하는 값(던전 지역만) ·
    //   events 사건 · 정찰 문턱 배율. 개수는 지도마다 MIN ~ MAX이고 한 층에 하나다(중간 층은 노드 2 ~ 3개라 피해 갈 길이 있다).
    FIELD_NODE_OMENS_MIN: 1,
    FIELD_NODE_OMENS_MAX: 2,
    FIELD_NODE_OMEN_EFFECTS: {
        elite: { eliteChance: 0.5, campfireChance: 0, events: 1 },
        campfire: { eliteChance: 0, campfireChance: 0.4, events: 1 },
        event: { eliteChance: 0, campfireChance: 0, events: 3 },
    },
    // 2026-12 길 필드 시제품(docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md, 소유자 결정 "C안 숲 시제품") — 설정에서 켠 플레이어의
    //   이 지역 지도만 노드 그래프를 숲길로 그린다(`systems/fieldRoad.ts`). 표시만 — 걷는 규칙 · 판정은 노드 지도 그대로(조우 = `explore()` 한 번).
    FIELD_ROAD_WIDTH_BY_BAND: [12, 12, 14, 14, 16, 16, 18, 18], // 가로 칸 수(레벨 10구간마다) — 화면(8칸 남짓)보다 넓어 옆으로도 굴린다. 2026-12 소유자 결정 "세로로만 길지 않게, 가로로도 크게 — 모험하는 느낌"
    FIELD_ROAD_ROW_STRIDE: 4,              // 노드 층 사이의 칸 수 — 고요한 숲(중간 7층)이 35칸, 가장 높은 지도(13층)는 59칸
    FIELD_ROAD_FOCUS_ROWS: 3,              // 다음 층까지 담지 못하는 낮은 칸에서 주인공 위로 비워 두는 높이(칸)
    FIELD_ROAD_STEP_MS: 180,               // 한 칸 걷는 시간(전투 속도 배율을 곱한다)
    // 풀숲(2026-12-29, docs/design/overhaul-2026-12/WILD_WALK_PLAN.md §1) — 조우와 무관하게 얼룩으로 자란다(표시만)
    FIELD_ROAD_GRASS_PATCH: 2.6,           // 얼룩 하나의 크기(칸)
    FIELD_ROAD_GRASS_SHARE: 0.46,          // 이 값보다 낮은 잡음이면 풀숲이다
    // 2026-12-26 조이스틱 걷기(docs/design/overhaul-2026-12/FREE_WALK_PLAN.md §3, `systems/fieldTileWalk.ts` · `systems/fieldSteer.ts`) —
    //   길로 그린 칸은 모두 걷고, 누른 곳까지 이어 걷거나 민 쪽으로 몬다. 표시 · 입력만 정한다(판정은 노드 칸을 밟는 순간의 `AT.FIELD_STEP` 그대로).
    FIELD_ROAD_PRESS_MS: 180,              // 밀지 않고 이만큼 대고 있으면 손가락을 따라 걷는다 — 그 전에 떼면 누른 곳까지 끝까지 간다
    FIELD_ROAD_PRESS_SLOP_PX: 8,           // 이만큼 움직이면 미는 것이다(조이스틱)
    FIELD_ROAD_STICK_RADIUS_PX: 44,        // 조이스틱의 반지름 — 이보다 멀리 밀면 고리가 손가락을 따라온다
    FIELD_ROAD_STICK_DEAD_PX: 6,           // 고리 한가운데 — 이 안이면 미는 쪽이 없다
    FIELD_ROAD_STEER_ALIGN: 0.7,           // 민 쪽과 이만큼(코사인, 45도) 나란한 길이 열려 있으면 그쪽이다. 정반대로 이만큼인 길은 고르지 않는다
    FIELD_ROAD_STEER_GAIN_TILES: 0.5,      // 막혔을 때 민 쪽으로 이만큼(칸) 나아가는 길을 찾는다
    FIELD_ROAD_STEER_LOOKAHEAD: 20,        // 그 길을 이만큼(칸) 앞까지 내다본다 — 넓은 지도에서 옆으로 길게 꺾인 길도 넘는다
    FIELD_ROAD_STEER_PEEK: 4,              // 비스듬히 밀어 두 쪽이 다 열렸을 때 견줘 보는 거리(칸)
    FIELD_ROAD_STEER_SAME: 0.96,           // 민 쪽이 이만큼(코사인, 약 16도) 그대로면 돌아가던 길을 마저 걷는다
    FIELD_ROAD_STEP_LEAD_MS: 34,           // 칸의 절반보다 이만큼(그림 두 장) 먼저 다음 칸을 정한다 — 모퉁이를 돌기 시작하기 전에 갈 쪽을 안다
    FIELD_ROAD_AUTO_STEP_MS: 110,          // 자동 걷기의 한 칸
    FIELD_ROAD_AUTO_RUN_STEP_MS: 70,       // 자동 탐험의 한 칸
    FIELD_ROAD_PRESS_DEAD_TILES: 0.75,     // 주인공에게서 이 안(칸 단위)을 누르면 선다 — 더 먼데도 갈 칸이 없으면 그쪽으로 부딪힌다
    FIELD_ROAD_STEP_SETTLE_MS: 60,         // 다 걸은 뒤 걷는 동작을 거두기까지
    FIELD_ROAD_BUMP_MS: 160,               // 막힌 쪽에 부딪히는 동작
    // 걷는 모습(2026-12-25, `systems/fieldRoadMotion.ts`) — 주인공 · 화면 · 발이 한 시계로 움직인다
    FIELD_ROAD_EASE_MS: 90,                // 걷기 시작하고 설 때 빠르기를 올리고 내리는 시간(빠른 걸음은 한 칸 시간의 절반까지)
    FIELD_ROAD_LONG_STRIDE_MS: 150,        // 한 칸이 이보다 짧으면(자동 진행) 한 걸음이 두 칸이다 — 발이 떨리지 않는다
    FIELD_ROAD_LIFT_PX: 2,                 // 걸음마다 몸이 솟는 높이
    FIELD_ROAD_SWAY_PX: 1,                 // 앞 · 뒤로 걸을 때 디딘 발 쪽으로 기우는 폭
    FIELD_ROAD_FOLLOW_EDGE_TILES: 2,       // 옆으로 걸을 때 화면 가장자리에서 이만큼 남으면 화면이 함께 간다
    FIELD_ROAD_CAMERA_EASE_MS: 90,         // 노드에 올라 다음 갈 곳을 비추러 화면이 옮겨 가는 느긋함(시간 상수) — 걷는 동안의 화면은 주인공에 붙어 있다
    // 굴의 어둠과 횃불(2026-12-29, docs/design/overhaul-2026-12/LIVING_LOOP_SPEC.md §2, `systems/caveTorch.ts`) — 표시만이다. 거리는 칸 단위
    FIELD_CAVE: Object.freeze({
        REGIONS: Object.freeze(['버려진 광산', '어둠의 동굴'] as readonly string[]), // 바닥이 굴인 지역
        TORCH_FLOORS: 2,       // 이만큼의 층마다 횃불대 하나
        HERO_SIGHT: 1.9,       // 주인공 둘레에서 다 보이는 거리
        LANTERN_SIGHT: 3.1,    // 한 끼 '등불씨 볶음'을 든 주인공 둘레
        TORCH_SIGHT: 2.6,      // 켠 횃불 둘레
        ENTRANCE_SIGHT: 3,     // 입구는 언제나 밝다
        FADE: 1.5,             // 다 보이는 곳에서 완전한 어둠까지
    }),
    // 실내(2026-12-30, docs/design/overhaul-2026-12/LAND_RULES_SPEC.md §5) — 풀밭이 아니라 돌바닥 · 벽으로 칠하는 지역. 표시만이고 어둠은 없다
    FIELD_HALL: Object.freeze({
        REGIONS: Object.freeze(['고대 하수도', '고대 보물고', '폐기된 연구소', '어둠의 지하 감옥', '지하 미궁', '금지된 도서관'] as readonly string[]),
    }),
    // 길동무(COMPANION_LOOP_SPEC §3) — 샛길 끝의 골드는 그 지역 일반 적 한 마리의 몫이고, 지역 재료 하나가 함께 있다
    COMPANION: Object.freeze({ CACHE_GOLD_MULT: 1 }),
    FIELD_CHEST_BASE: 3,
    FIELD_CHEST_EXTRA_MAX: 1,
    FIELD_CHEST_GOLD_MULT: 1.5,
    FIELD_CHEST_MATERIAL_CHANCE: 0.25,
    // 미믹은 고위험 고보상이다(2026-11-17 소유자 결정 "강한 대신 죽지 않고 잡으면 좋은 걸, 그래서 출현률이 낮아야"):
    //   상자의 2%만 미믹이고, 공격력은 정예와 같은 배율(초반 구간은 Wave 115와 같이 ×1.4)이며 생명은 지역 레벨에 비례한다 —
    //   6 + 1.2 × 지역 레벨, 최대 ×36(원장 §181: 자연 플레이에서 미믹전 행동 중앙값 3번 · Lv1 ~ 20은 7번, 생명 손실 중앙값 30%.
    //   플레이어 화력이 지역 레벨보다 빨리 자라 고정 배율은 어느 구간에서든 한 방이었다). 경험 · 골드는 정예 배율이다(생명 배율을 따르면 수십 배).
    //   처치하면 골드 5배 · 지역 재료 · 강화 재료 2개 · 지금 착용할 수 있는 이 직업 장비(위력 상위 1/4)를 확정으로 준다.
    FIELD_MIMIC_CHANCE: 0.02,
    FIELD_MIMIC_GOLD_MULT: 5,
    FIELD_MIMIC_ENHANCE_MATERIALS: 2,
    FIELD_MIMIC_HP_MULT_BASE: 6,
    FIELD_MIMIC_HP_MULT_PER_LEVEL: 1.2,
    FIELD_MIMIC_HP_MULT_MAX: 36,
    FIELD_MIMIC_EARLY_ATK_MULT: 1.4,
    FIELD_MIMIC_ATK_MULT: 2.5,
    FIELD_MIMIC_SPECIES: '미믹',        // 미믹 종(몬스터 데이터의 이름) — 정해진 종 경로로 만든다
    // 자동 탐험 하루 횟수(2026-11 소유자 결정 "무료 5 + 골드 1 + 크리스탈 3, 광고는 추후") — 무료를 다 쓰면 다음 한 번은 골드
    //   (레벨 × 200), 그 뒤 세 번은 크리스탈(점점 비싸진다). 광고 한 번은 광고를 켤 때 무료 다음 칸으로 넣는다(출시 범위 밖).
    FIELD_AUTO_RUNS_PER_DAY: 5,
    FIELD_AUTO_EXTRA_GOLD_RUNS: 1,
    FIELD_AUTO_EXTRA_GOLD_PER_LEVEL: 200,
    FIELD_AUTO_EXTRA_CRYSTAL_COSTS: [10, 20, 40],
    FIELD_AUTO_STEP_MS: 200,           // 자동 탐험 걸음 박자(전투 속도 ×2면 절반) — 걷는 모습을 빠르게 보인다(설계 §7)
    // 자동 걷기 · 자동 탐험이 지도 위에서 끝내는 싸움(2026-12-29, WILD_WALK_PLAN §2) — 이 안에서 끝나지 않으면 전투 화면을 연다
    FIELD_AUTO_FIGHT_MAX_ACTIONS: 6,   // 행동 수
    FIELD_AUTO_FIGHT_MAX_LOSS: 0.2,    // 잃어도 되는 생명(실효 최대의 몫)
    FIELD_AUTO_CARD_MS: 1600,          // 그 싸움의 결과 카드를 보이는 시간 — 지나면 이어 걷는다(직접 싸운 결과는 닫을 때까지 기다린다)
    FIELD_WALK_REPEAT_MS: 170,         // 누른 노드까지 오를 때 다음 걸음까지(`planNodeRouteTo`)
    // 2026-11 오버월드 3단계(소유자 결정 2026-11-16) — 자동 걷기(첫 전직 뒤, 하루 횟수 없음)의 걸음 박자. 2026-12-29부터 지도
    //   전체를 돈다(`planFieldSweep`).
    FIELD_AUTO_WALK_STEP_MS: 200,
    // 2026-11 지도 갈래(docs/PRE_PLAYTEST_FEATURES_2026-11.md §1, `systems/fieldTrait.ts`) — 이번 여정에서 클리어한 지역의 다음 지도에서
    //   보통 지도 1장 + 다른 성격 1 ~ 2장 중 하나를 고른다. 새 추첨 없이 이미 있는 문턱 · 지도 상자 수만 바꾼다.
    //   encounterSteps 모든 길의 조우 하한을 나누는 값(>1이면 조우가 적다, `getFieldNodeTargets`) · chests 상자 수 차이 ·
    //   eliteChance 일반 조우의 정예 추첨 문턱에 더하는 값 ·
    //   events 사건 · 정찰 문턱 배율 · chestGold 보통 상자 골드 배율 · chestMaterial 보통 상자 재료 문턱에 더하는 값.
    FIELD_TRAIT_OTHERS_MIN: 1,
    FIELD_TRAIT_OTHERS_MAX: 2,
    FIELD_TRAIT_EFFECTS: {
        plain: { encounterSteps: 1, chests: 0, eliteChance: 0, events: 1, chestGold: 1, chestMaterial: 0 },
        elite: { encounterSteps: 1, chests: 0, eliteChance: 0.3, events: 1, chestGold: 1.25, chestMaterial: 0.25 },
        chest: { encounterSteps: 0.8, chests: 2, eliteChance: 0, events: 1, chestGold: 1, chestMaterial: 0 },
        event: { encounterSteps: 1, chests: -1, eliteChance: 0, events: 1.6, chestGold: 1, chestMaterial: 0 },
        quiet: { encounterSteps: 1.5, chests: -1, eliteChance: 0, events: 1, chestGold: 1, chestMaterial: 0 },
    },
    // 2026-11 첫 여정의 첫 상자(같은 명세 §2, `systems/firstChestRelic.ts`) — 계정의 첫 여정에서 처음 여는 상자가 유물 고르기를 연다.
    FIRST_CHEST_RELIC_CHOICES: 3,

    // 2026-12-31 비무(명세 docs/design/overhaul-2026-12/DUEL_SPEC.md) — 대결 측정으로 맞춘다. 상대는 내 레벨로 서고, 둘 다 유물 · 영구 능력치 없이 겨룬다.
    DUEL: {
        TURNS: 7,                       // 같은 레벨의 보통 직업이 상대를 쓰러뜨리는 데 걸리는 차례(상대 생명의 기준)
        PEAK_TURNS: 2,                  // 가장 큰 한 차례 피해로도 버티는 횟수(상대 생명의 바닥)
        FOE_TURNS: 8,                   // 상대가 나를 쓰러뜨리는 데 걸리는 보통 공격 수(상대 공격력의 기준)
        GUARD_BASE: 0.16,
        HEAVY_BASE: 0.2,
        STYLE_STEP: 0.1,                // 직업의 강점이 막기 · 강타 비율에 더하는 몫
        HEAL_PER_GUARD: 0.05,           // 회복이 강점인 직업이 막을 때 되찾는 생명
        CHARGE_EVERY: 4,
        PROBE_ROUNDS: 3,                // 화력을 잴 때 치는 판 수와 차례 수
        PROBE_TURNS: 6,
        PROBE_HP_MULT: 10,              // 재는 상대의 생명 = 그 사람 최대 생명의 몇 배(한 차례에 쓰러지지 않을 만큼)
    },

    // 2026-11 오늘의 시련(명세 docs/PRE_PLAYTEST_FEATURES_2026-11.md §3) — 시작 조건의 크기. 지역별 시작 레벨 · 강화 · 물약은
    //   `data/dailyTrial.ts`의 표가 소유한다(몬스터 수치는 바꾸지 않는다 — 완주율은 시작 조건으로만 맞춘다).
    DAILY_TRIAL_MAPS: 3,                // 한 판의 지도 수 — 마지막 지도에는 출구가 없고 보스 문이 처음부터 열려 있다
    DAILY_TRIAL_MAP_LEVEL: 70,          // 지도 층 · 상자 수를 정하는 레벨(`getFieldMapBand`) — 지역 레벨과 무관하게 가장 큰 지도
    DAILY_TRIAL_RELICS: 2,
    DAILY_TRIAL_LEDGER_DAYS: 30,        // 장부에 남기는 날 수
    DAILY_TRIAL_HISTORY_DAYS: 5,        // 입구 화면이 보여 주는 지난 기록 수

    // 리텐션 훅 — 복귀 브리핑 카드
    RETURN_BRIEFING_HOURS: 2,           // 마지막 플레이로부터 이 시간(h) 이상 경과 시 복귀 브리핑 표시 (2026-11 고도화 E1: 6 → 2, 사람 테스트로 다시 정한다)
    RETURN_BRIEFING_RESUME_LINES: 3,    // 복귀 브리핑 "멈춘 자리" 최대 줄 수

    // 2026-11 B1 장 결산(`utils/chapterRecap.ts`, 명세 docs/CHAPTER_RECAP_DEATH_LORE_SPEC_2026-11.md §3)
    CHAPTER_RECAP_MIN_EXPLORES: 1,      // 떠나는 장의 탐험이 이보다 적으면 결산하지 않고 '지나친 장'으로 접는다
    CHAPTER_RECAP_MAX_MOMENTS: 3,       // 결산 한 칸의 큰 순간 최대 줄
    CHAPTER_RECAP_MAX_CARDS: 2,         // 원정 정리 시트에 그리는 결산 칸 수(넘으면 '외 N장')
    CHAPTER_RECAP_AREA_BOSS_NAMES: 2,   // 구역 보스 큰 순간에 적는 이름 수(넘으면 '외 N')

    // 2026-11 H3 장 경계 3택(`utils/chapterPick.ts`, 소유자 결정 S2 · S3, 실행 스케치 EXECUTION_SKETCH_H2_H3_2026-11.md §3)
    CHAPTER_PICK_CHAPTERS: [4, 5, 7],   // 이 장에 처음 들어서면 카드 셋 중 하나를 받는다(여정마다)
    CHAPTER_PICK_ENHANCE_STEPS: 2,      // 무료 강화 카드가 장착 무기에 더하는 단계(ENHANCE_MAX 안)
    CHAPTER_PICK_RELIC_RARITIES: ['rare', 'epic', 'legendary'], // 유물 카드의 등급 풀
    CHAPTER_PICK_RELIC_DRAWS: 3,        // 유물 카드 + 접두어 · 강화 카드가 설 수 없을 때의 대체 유물 칸

    // 리텐션 훅 — 심연 데일리 다이브
    ABYSS_DAILY_DIVE_MULT: 1.5,         // 혼돈의 심연 일일 첫 다이브 EXP/골드 배율
    ABYSS_DAILY_DIVE_COMBAT_COUNT: 5,   // 배율이 적용되는 하루 첫 전투 수 (1회는 체감 없음 — 리뷰 후속)

    // E1 — 런타임 에러 리포트 로컬 링버퍼
    ERROR_REPORT_RING_SIZE: 20,         // localStorage에 보관하는 최근 에러 리포트 최대 개수
    // A1 (2026-09 감사 G1) — 몬스터 statusOnHit 발동 확률 (강타 적중 시).
    //   spawnEnemy가 프로파일의 statusOnHit을 전파하기 전까지 CombatEngine.enemyAI의
    //   해당 분기는 런타임에서 한 번도 실행된 적이 없었다(필드 사장). 전파를 복구하면서
    //   "강타 적중 = 100% 상태이상"으로 두면 초반 정예 조우가 계약을 넘어선다.
    //   Lv1 정예 거미떼 500회 시뮬(tests/early-elite-spawn) 시작 물약 2개 소진:
    //     전파 전 13/500 · 전파 후 무조건 발동 73/500 · 0.35 → 44 · 0.15 → 28 · 0.08 → 22.
    //   H1 (Wave 3): PLAYER_STATUS_DURATION_TURNS 도입으로 플레이어 status가 만료되면서
    //   "한 번 중독 = 전투 끝까지 4%/턴" 구조가 해소됐다. 같은 시뮬 재측정(만료 3턴 기준,
    //   물약 2개 소진 / 500회 — 괄호는 만료 없던 종전 값):
    //     0.08 → 18(4.4% → 3.6%) · 0.15 → 24(5.6% → 4.8%) · 0.20 → 27(5.4%) · 0.25 → 29(6.6% → 5.8%).
    //   ≤5% 계약을 지키는 최대 구간은 0.15~0.18(0.18은 정확히 25/500 = 5.0%로 여유 0)이므로
    //   여유를 남겨 0.15로 올린다 — 만료 도입으로 종전 0.08의 두 배 가까운 발동률을 감당한다.
    MONSTER_STATUS_ON_HIT_CHANCE: 0.15,

    // H1 (Wave 3 감사) — 플레이어 상태이상 지속 턴. 적 상태이상(blindTurns/fearTurns/
    //   cursedTurns/tauntTurns)은 tickEnemyStatus에서 감소·만료하는데 플레이어 status만
    //   만료 경로가 없어 한 번 부여되면 전투 끝까지 유지됐다(중독 = maxHp 4%/턴 영구).
    //   같은 모델을 플레이어에 적용해 CombatEngine.tickCombatState에서 매 플레이어 턴
    //   1씩 감소시키고 0에서 해제한다. 해독제/정화/휴식은 종전대로 즉시 해제.
    PLAYER_STATUS_DURATION_TURNS: 3,
    // 2026-10 Wave 59 (소유자 결정 "보스 기믹 전부 설명대로") — 보스 "누적"의 중첩 1개당 추가 세기. 첫 중첩이 기본
    //   효과(지속 피해 최대 생명 4% · 저주 받는 피해 +30%)이고 그 위로 중첩마다 기본 효과의 이 비율만큼 더한다(3중첩 = 2배).
    STATUS_STACK_BONUS: 0.5,
    // 적 공격의 최소 피해 = 방어 전 피해의 이 비율(방어력으로 완전히 막지 못한다). enemyAttack에 인라인이던 0.10을 이름 붙였다 —
    //   보스 반격 · 브레스 · 소환 공격(Wave 59)이 같은 식을 쓴다.
    ENEMY_MIN_DMG_RATIO: 0.1,

    // H3 (Wave 3 감사) — handleVictory / 탐험 이상기후의 inline 숫자 정리(값 변경 없음).
    //   레벨 차 골드 감쇠: 플레이어가 적보다 (GAP_THRESHOLD + 1)레벨 이상 높을 때부터
    //   레벨당 SLOPE만큼 골드를 줄이되 FLOOR 아래로는 내려가지 않는다.
    VICTORY_GOLD_LEVEL_GAP_THRESHOLD: 9,
    VICTORY_GOLD_LEVEL_PENALTY_FLOOR: 0.3,
    VICTORY_GOLD_LEVEL_PENALTY_SLOPE: 0.07,
    //   'noGold' 도전 수정자의 골드 배율(0 아님 — 완전 차단이 아니라 반감).
    //   2026-10 Wave 62 (원장 §61.4 C16): 전투 골드만이 아니라 모든 골드 수입에 건다(`utils/challengeRules.ts`의 `getGoldIncome`,
    //   `grantGold`가 읽는다).
    NO_GOLD_MODIFIER_MULT: 0.5,
    //   2026-10 Wave 62 (원장 §61.2 A9): '약한 생명력'의 최대 생명 배율과 시작 하한. 시작 · 계승 · 전직 재구성은 전체에,
    //   레벨업 · 이야기 보상은 늘어나는 양에 곱한다(`utils/challengeRules.ts`) — 시작 때 한 번만 절반이던 동안 전직에서 사라졌다.
    CHALLENGE_HALF_HP_MULT: 0.5,
    CHALLENGE_HALF_HP_FLOOR: 50,
    //   보스 초회 토벌 보너스 골드 = max(FLOOR, 획득 골드 × RATE).
    FIRST_BOSS_BONUS_GOLD_FLOOR: 120,
    FIRST_BOSS_BONUS_GOLD_RATE: 0.35,
    //   탐험 기상 이변 '마력의 폭풍' 회복량 = 최대 기력 × RATIO.
    ANOMALY_MANA_REGEN_RATIO: 0.3,

    // A2 (2026-09 감사 G4) — 경제/인벤 임계값 단일화.
    //   기존엔 ShopPanel(판매 목록) / economyHandlers(개별 판매·재료 일괄 판매) 3곳에
    //   `Math.floor((item.price || 0) * 0.5)`이 inline 되어 있었고, 재료 "잡템" 임계
    //   `<= 30`은 SmartInventory와 economyHandlers에 각각 하드코딩되어 있었다.
    SELL_PRICE_RATIO: 0.5,                 // 아이템 판매가 = price × 이 비율 (내림)
    INVENTORY_JUNK_MATERIAL_PRICE_MAX: 30, // 일괄 판매 대상으로 간주하는 재료 최대 가격
    // 2026-09 — 계승 정수 원장(essence ledger).
    //   rank는 "지금 들고 있는 정수"가 아니라 "지금까지 번 정수"(meta.essenceLifetime)로
    //   산출한다. 거울 구매가 영구 스탯 사다리를 갉아먹던 숨은 비용을 제거하는 계약이며,
    //   단일 진실 원천은 systems/essenceLedger.ts.
    ESSENCE_PER_RANK: 150,       // 누적 정수 이만큼마다 계승 rank +1
    ESSENCE_EXP_DIVISOR: 8,      // 전투 정수 획득 = floor(enemy.exp / 이 값 × 획득 배율)
    ESSENCE_RANK_ATK: 1,         // rank 1단계당 영구 공격력
    ESSENCE_RANK_HP: 5,          // rank 1단계당 영구 최대 생명
    ESSENCE_RANK_MP: 3,          // rank 1단계당 영구 최대 기력
    // 2026-09 Wave 32 (소유자 결정): 계승할 때 사다리 단계 중 이 비율만 다음 런으로 넘긴다(내림). 한 런에 800단계
    //   안팎이 쌓여 통째로 넘어가던 동안 계승 런 48판 사망이 0이었다. 획득률은 1회차 성장의 몫이라 건드리지 않는다.
    ESSENCE_LADDER_ASCEND_CARRY: 0.1,
    // 2026-10 Wave 114 (소유자 결정 "영구 총상한"): 넘어가는 사다리는 비율과 상관없이 이 단계까지다. 비율만 있던 동안 1회차
    //   사다리가 800 → 1,370단계로 자라며 넘어가는 몫도 80 → 137단계로 따라 커져 2회차 사망이 시드당 0.25(무사망 77%)였다(원장 §120).
    //   70단계는 2순환 강제 카드의 사망 루프(한 회차 15번 이상)를 3 → 20%로 만들어 100단계로 정했다(소유자 결정, 원장 §121).
    ESSENCE_LADDER_ASCEND_CARRY_MAX_RANKS: 100,
    // 2026-09 Wave 37 (소유자 결정 "로그라이크의 느낌에 맞게 체감형 사다리"): 이 단계까지는 단계당 ESSENCE_PER_RANK 그대로다
    //   (1회차는 계승까지 800단계 안팎이라 건드리지 않는다). 그 뒤 k번째 단계의 비용은 ESSENCE_PER_RANK × (1 + k / SCALE)로
    //   늘어나, SOFTCAP_RANK + SCALE 단계에서 단계당 비용이 두 배가 된다. 계승을 미룬 런이 225 모델시간에 4,200단계
    //   (공격력 +4,200)까지 1:1로 쌓이던 것을 줄인다(원장 §35.5 · §37).
    ESSENCE_LADDER_SOFTCAP_RANK: 1000,
    ESSENCE_LADDER_SOFTCAP_SCALE: 1000,
    // 2026-09 D1 — 플레이어가 직접 부르는 정찰(스카우팅). 기존 25% 랜덤 발동은 그대로 두고,
    //   "골드를 내고 앞길을 미리 본다"는 능동 선택지를 추가한다. 비용은 지역 레벨에 따라
    //   완만하게 오른다(초반 마을 근처에서 부담이 되지 않도록 기본값을 낮게 유지).
    SCOUT_GOLD_COST: 30,                // 정찰 기본 비용 (골드)
    SCOUT_GOLD_COST_PER_MAP_LEVEL: 2,   // 지역 레벨 1당 추가 비용 (Lv20 지역 = 30 + 40 = 70)
    // 정예 카드 등장 편향 — 유물이 오래 안 나왔을수록(sinceRelic pity) 올리고,
    //   생명이 낮을 때는 내린다. 기본값(SCOUT_ELITE_CARD_CHANCE)은 그대로 두고 가감만 한다.
    SCOUT_ELITE_PITY_THRESHOLD: 3,      // 이 횟수를 넘긴 유물 미발견분부터 가산 시작
    SCOUT_ELITE_PITY_PER_STEP: 0.05,    // 초과 1회당 정예 카드 확률 +5%p
    SCOUT_ELITE_MAX_CARD_CHANCE: 0.45,  // 정예 카드 확률 상한
    SCOUT_LOW_HP_RATIO: 0.4,            // 생명이 이 비율 이하이면 위험 카드 편향을 낮춘다
    SCOUT_LOW_HP_ELITE_MULT: 0.35,      // 저생명 시 정예 카드 확률 배율
    MIRROR_FREE_SCOUT_PER_LEVEL: 1,     // scout_charges 노드 레벨당 원정 무료 정찰 +1회

    // 2026-09 Wave 3 I — 이벤트 결과 어휘 확장(유물/상태이상/정예/버프).
    //   모델 출력은 신뢰할 수 없으므로 aiEventUtils.normalizeOutcomes가 이 화이트리스트와
    //   상한만 통과시킨다. "죽음은 항상 공정" 원칙에 따라 이벤트가 직접 생명을 0으로
    //   만들 수 있는 어휘는 넣지 않는다 — 위험은 상태이상/정예 조우로만 표현한다.
    //   freeze/stun(턴 강탈)과 blind/fear(플레이어측 효과 없음)는 의도적으로 제외.
    EVENT_STATUS_IDS: ['poison', 'burn', 'bleed', 'curse'],
    EVENT_RELIC_MAX_COUNT: 2,           // 이벤트 1건이 열 수 있는 유물 선택지 최대 개수
    EVENT_STATUS_MAX_TURNS: 3,          // 이벤트 상태이상 지속 턴 상한
    EVENT_BUFF_MAX_MULT: 1.3,           // 이벤트 버프 배율 상한 (모닥불 단련과 같은 눈금)
    EVENT_BUFF_MAX_TURNS: 6,            // 이벤트 버프 지속 턴 상한
    // 절차적 outcome(buildProceduralOutcome)의 "위험" 선택 특수 결과 확률/가중.
    //   위험 선택이 ±골드로만 끝나지 않도록 1건의 특수 결과를 얹는다.
    EVENT_RISKY_SPECIAL_CHANCE: 0.35,
    EVENT_SPECIAL_WEIGHTS: { status: 45, elite: 30, relic: 15, buff: 10 },
    EVENT_BALANCED_BUFF_CHANCE: 0.12,   // "균형" 선택의 소폭 버프 확률
    EVENT_SPECIAL_STATUS_TURNS: 2,
    EVENT_SPECIAL_BUFF_MULT: 1.15,
    EVENT_SPECIAL_BUFF_TURNS: 4,

    // ── 시즌 여정 회전 (2026-09 Wave 12 D2) ────────────────────────────────
    //   시즌 상한(30티어 × SEASON_TIER_XP 200 = 6,000 XP)은 모델상 400액션(≈10시간)에
    //   닿는다. 상한 자체를 올리는 대신 **완주가 다음 시즌을 여는** 구조로 바꿨고,
    //   반복이 문자 그대로의 재탕이 되지 않도록 숫자 보상에 시즌 배율을 곱한다.
    //   적립량(SEASON_XP)과 티어 비용(SEASON_TIER_XP)은 의도적으로 건드리지 않는다 —
    //   Wave 12 D1이 고정하는 진행 비용 모델의 입력이기 때문이다.
    SEASON_REWARD_SCALE_PER_SEASON: 1.35,  // 시즌이 하나 넘어갈 때마다 숫자 보상에 곱하는 배율
    SEASON_REWARD_SCALE_MAX: 1.5,          // 누적 배율 상한 (S3에서 도달). 2026-09 Wave 37 소유자 결정: ×4에서 낮췄다 — 시즌 무료 트랙이 225 모델시간에 약 632만 골드로 후반 골드의 주 공급원이었다(원장 §36.3 · §37)
    SEASON_ARCHIVE_LIMIT: 12,              // 세이브에 남기는 직전 시즌 기록 수 (완주 횟수는 별도 누적)
} as const;

/** `BALANCE` 리터럴에서 도출한 밸런스 타입 (수기 선언 금지 — 리터럴이 진실 원천). */
export type BalanceConfig = typeof BALANCE;

Object.freeze(CONSTANTS);
Object.freeze(BALANCE);

/**
 * 희귀도 등급 → Tailwind 텍스트 색상 클래스
 * BALANCE.RARITY_COLORS는 hex 값, RARITY_CLASSES는 tailwind 클래스.
 * 두 값의 이름이 혼동되지 않도록 분리되어 있다.
 */
export const RARITY_CLASSES: Record<string, string> = Object.freeze({
    common: 'text-ae-rarity-common',
    uncommon: 'text-ae-rarity-uncommon',
    rare: 'text-ae-rarity-rare',
    epic: 'text-ae-rarity-epic',
    legendary: 'text-ae-rarity-legendary',
});
