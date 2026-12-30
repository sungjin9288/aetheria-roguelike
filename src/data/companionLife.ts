import { withJosa } from './koreanParticles.js';

/**
 * 길동무 3단계(2026-12-31, docs/design/overhaul-2026-12/COMPANION_LOOP_SPEC.md §7)의 문구 — 일어난 일만 말하고 무엇을 하라고 하지 않는다.
 * 첫 화면 데이터 묶음(`game-data`)에 들어가지 않게 따로 둔다(`vite.config.js`의 `PRESENTATION_ONLY_DATA`).
 */
export const FACES_TEXT = {
    /** 무대 알림의 이름표(이름 자리는 지역이다)와 세계 지도 표식의 읽기 이름 */
    ALL_MET: '얼굴을 모두 만난 곳',
    /** 고른 지역의 상세 — 만난 얼굴만 선다. 남은 수 · 못 만난 종은 말하지 않는다 */
    TITLE: '만난 얼굴',
} as const;

/**
 * 자람(§7.2) — 함께 꼭대기에 닿은 지도가 `climbs`장이 되면 그 단계다. `scale`은 그림의 크기뿐이고 능력치 · 길의 일 · 싸움의 도움은 그대로다.
 */
export const COMPANION_GROWTH: readonly { readonly climbs: number; readonly scale: number }[] = Object.freeze([
    { climbs: 3, scale: 1.15 },
    { climbs: 8, scale: 1.3 },
]);

/** 첫 단계에 얻는 이름 — 여정과 종의 해시가 고르고, 한 여정에서 둘이 같은 이름을 쓰지 않는다(`systems/companionGrowth.ts`) */
export const COMPANION_NAMES: readonly string[] = Object.freeze([
    '콩이', '보리', '두부', '밤톨', '호두', '솔이', '달래', '냉이', '도토리', '망개', '머루', '다래', '오디', '자두', '살구', '모과',
    '탱자', '유자', '대추', '누룽지', '강정', '약과', '시루', '조청', '노을', '구름이', '여울', '마루', '아람', '가람', '하루', '나래',
    '별이', '단비', '그루', '이랑', '고랑', '몽돌', '조약돌', '반디', '송이', '알밤', '수수', '기장', '메밀', '깨돌이', '토리', '모래',
]);

export const GROWTH_TEXT = {
    /** 화면은 이름과 종을 함께 말한다 */
    CALL: (species: string, name: string | null): string => (name ? `${species} ${name}` : species),
    CLIMBS: (count: number): string => `함께 오른 지도 ${count}`,
    NAMED_LABEL: '이름이 생겼습니다',
    GROWN_LABEL: '더 자랐습니다',
    NAMED: (species: string, name: string): string => `[길동무] ${species}에게 이름이 생겼습니다. ${name}입니다.`,
    GROWN: (call: string): string => `[길동무] ${withJosa(call, '이/가')} 더 자랐습니다.`,
} as const;

/** 흔들리는 풀숲(§7.3)이 지도 한 장에 있을 확률 — 지도 씨앗의 도메인 난수가 정한다 */
export const RUSTLE_CHANCE = 0.12;

/** 색이 다른 모습 — 보랏빛이 기본이고, 원래 보라에 가까워 차이가 작은 종만 금빛이다(`tests/rustling-grass-contract.test.js`가 모든 종의 색 차이를 잰다) */
export const GOLD_TINT_SPECIES: readonly string[] = Object.freeze([
    '차원 분열체', '데스나이트', '암흑 사제', '어둠 수호자', '구름 정령', '균열 감시자', '저주받은 기사', '망령 기사',
    '뇌운 와이번', '차원 방랑자', '공허 감시병', '붕괴한 수호자', '차원의 포식자', '공허의 감시자', '허무의 기사', '종말의 마법사',
]);

export const RUSTLE_TEXT = {
    /** 화면 낭독기가 읽는 말 — 무엇이 있는지는 말하지 않는다 */
    ARIA: '풀숲이 흔들립니다',
    TINTED: '색이 다릅니다',
} as const;
