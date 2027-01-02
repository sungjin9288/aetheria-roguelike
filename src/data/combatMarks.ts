/**
 * 2026-12 글 흔적 걷어내기 V5 — 전투 표식. 한 차례에 일어난 일(유물 발동 · 상태 부여 · 회피 · 저항 · 충전 끊기 · 강화)을
 * 적 · 주인공 위에 아이콘 + 짧은 이름으로 보인다. 피해 · 회복 숫자는 이미 무대가 띄우므로 표식이 아니다.
 *
 * 표시 전용이다 — 게임 판정은 표식을 읽지 않고, 세이브 · 기록 줄에 남지 않는다(`appendCombatLogs`는 `type` · `text`만 옮긴다).
 * 그림은 `scripts/combat_mark_icons.py`가 만든 32 × 32 픽셀 아이콘(`public/assets/combat-marks/<id>.png`)이고, 목록 · 순서는 그 스크립트와 같다.
 */

export const COMBAT_MARK_ICONS = [
    'poison', 'burn', 'bleed', 'stun',
    'freeze', 'curse', 'blind', 'fear',
    'taunt', 'relic', 'evade', 'resist',
    'charge-break', 'heal', 'power-up', 'guard',
] as const;

export type CombatMarkId = typeof COMBAT_MARK_ICONS[number];
export type CombatMarkTarget = 'hero' | 'enemy';

export interface CombatMark {
    readonly id: CombatMarkId;
    /** 표식이 뜨는 쪽 — 상태가 걸린 쪽, 회피 · 저항 · 유물은 그 덕을 본 쪽. */
    readonly target: CombatMarkTarget;
}

/** 엔진 기록 줄에 붙이는 표식 — 상태 차이로 알 수 없는 사건(회피 · 저항 · 유물 발동 · 충전 끊기)만 붙인다. */
export const MARK = {
    heroEvade: { id: 'evade', target: 'hero' },
    enemyEvade: { id: 'evade', target: 'enemy' },
    heroResist: { id: 'resist', target: 'hero' },
    heroRelic: { id: 'relic', target: 'hero' },
    chargeBreak: { id: 'charge-break', target: 'enemy' },
    enemyHeal: { id: 'heal', target: 'enemy' },
} as const satisfies Record<string, CombatMark>;

/** 표식이 무대에 머무는 시간(전투 속도 배율을 곱한다) — 실기기 테스트로 다시 정한다. */
export const COMBAT_MARK_HOLD_MS = 1400;
/** 주인공의 공격 동작(앞으로 한 걸음) 길이. */
export const HERO_ATTACK_STEP_MS = 260;
/** 걸으며 베기(숲 조각) — 적이 튀었다 사라지고 숫자가 떠 있는 시간. 걷기는 기다리지 않는다. */
export const SLASH_MOMENT_MS = 900;

/** 한 차례에 보이는 표식의 최대 수 — 쪽마다. 넘치면 앞의 것부터 남긴다. */
export const COMBAT_MARK_MAX_PER_TARGET = 3;

export const getCombatMarkIconSrc = (id: CombatMarkId): string => `/assets/combat-marks/${id}.png`;
