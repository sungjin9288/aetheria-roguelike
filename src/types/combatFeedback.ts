/**
 * 전투 차례의 연출 기록 (게임 필 감사 GF-01 · 02 · 06 · 11).
 *
 * 전투 한 차례(플레이어 행동 → 적 반격 → 정산)는 리듀서의 한 전이에서 끝난다(§8-1). 화면은 그 결과만 보므로
 * "누가 무엇을 했는가"를 기록 꼬리(마지막 줄의 종류)로 추측해 왔고, 그래서 플레이어 치명타 연출이 적의 강타에 붙었다.
 * 이 기록은 정산이 그 차례의 사실을 구조로 남긴 것이다 — 연출(치명타 비네트 · 강타 흔들림 · 처치 순간 · 주고받는 박자 ·
 * 화면 낭독기 요약)은 모두 이것을 읽는다.
 *
 * 저장하지 않는다: 세이브 봉투(일곱 필드)에 넣지 않고 `LOAD_DATA`가 비운다 — `presentationEpoch`처럼 표시 전용이라
 * `DATA_VERSION`과 무관하다. 게임 판정은 이 기록을 읽지 않는다.
 */
import type { MonsterBase } from './monster.js';
import type { CombatMark } from '../data/combatMarks.js';
import type { CombatAct, CombatActSource } from '../data/skillMotion.js';

/** 전투 차례 해석기(`combatActionTurn` · `combatItemTurn`)가 결과와 함께 남기는 그 차례의 사실. */
export interface CombatTurnSignals {
    /** 플레이어의 이번 행동이 치명타였다. */
    playerCrit: boolean;
    /** 적의 이번 행동이 강타(브레스 포함)였다. */
    enemyHeavy: boolean;
    /** 적이 이번 차례에 행동했다(반격 단계가 있었다). */
    enemyActed: boolean;
    /** 차례 끝의 적 생명 — 처치면 마지막 일격 뒤 값이라 0 이하일 수 있다(넘친 피해). */
    enemyHpAfter: number;
    /** 내 행동 직후(적의 차례 전)의 적 생명 — 뒤이은 지속 피해 · 반사 피해와 내가 직접 준 피해를 가른다. */
    enemyHpAfterAction: number;
    /** 이번 차례에 실제로 나간 행동(뒤섞인 기술이면 뽑힌 기술) — 행동하지 못한 차례 · 불발에는 없다. 무대의 몸짓만 읽는다. */
    act?: CombatActSource;
    /** 숲 조각 싸움의 차례에만 있다 — 적 생명 차이로 알 수 없는 사실(감싸기로 막힌 피해 · 쓰러진 동료 · 끊고 막은 강타). */
    slice?: SliceTurnEvents;
}

/** 숲 조각(2026-12-28) 한 차례의 사실 — 등반 결산과 전투 화면이 읽는다. 게임 판정은 읽지 않는다. */
export interface SliceTurnEvents {
    /** 내 행동이 준 피해 — 우두머리가 동료 덕에 버틴 몫도 센다. */
    readonly dealt: number;
    /** 이번 행동이 쓰러뜨린 동료 수. */
    readonly felled: number;
    /** 예고된 강타를 끊었다(기술의 피해 · 기절). */
    readonly heavyBroken: boolean;
    /** 강타를 막기로 받아 냈다. */
    readonly heavyGuarded: boolean;
    /** 맞춰 막은 정도(TIMED_GUARD_SPEC) — 보통 막기 · 다른 행동에는 없다 */
    readonly timing?: 'slip' | 'clean';
    /** 건드리지 않은 반격 자세가 헛돌았다. */
    readonly counterWhiffed: boolean;
    /** 반격 자세를 건드려 되받아친 한 방을 맞았다. */
    readonly countered: boolean;
}

/** 걸으며 베기(FOREST_SLICE_SPEC §2) — 전투 화면을 열지 않고 끝난 싸움이다. 지도 화면이 베는 모습을 그리는 데만 쓴다(전리품은 `postCombatResult`). */
export interface SlashSignal {
    readonly name: string;
    readonly baseName: string;
    /** 색이 다른 개체(흔들리는 풀숲) */
    readonly tinted?: boolean;
    /** 준 피해의 합(넘친 피해 · 감싸기로 막힌 몫 포함). */
    readonly damage: number;
    /** 베는 동안 줄어든 내 생명 — 늘었거나 그대로면 0. */
    readonly lost: number;
    /** 쓴 행동 수 — 무리가 아니면 언제나 1. */
    readonly actions: number;
    readonly pack: boolean;
}

/**
 * 쓰러진 적의 표시용 모습 — 처치 순간을 그리는 동안 상태 표시줄이 읽는다. 적의 무게(보스 · 의뢰 우두머리 · 정예) 표시가
 * 처치 순간에 바뀌지 않게 그 플래그도 함께 옮긴다.
 */
export type DefeatedEnemySnapshot = Required<Pick<MonsterBase, 'name' | 'baseName' | 'hp' | 'maxHp'>>
    & Pick<MonsterBase, 'isBoss' | 'isElite' | 'huntChampion' | 'tinted' | 'duelJob'>;

/** 정산 영수증(`combatReceipt.kind`)과 같은 갈래 — 거부된 기술도 차례를 쓴다. */
export type CombatFeedbackKind = 'continue' | 'victory' | 'defeat' | 'escape' | 'joined' | 'rejected';

export interface CombatFeedback {
    /** 차례의 영수증 키(`combatReceipt.key`와 같다) — 연출이 새 차례를 알아보는 기준이다. */
    key: string;
    kind: CombatFeedbackKind;
    /** 이번 차례에 적이 잃은 생명(넘친 피해 포함, 0 이상). */
    enemyDamage: number;
    /** 그중 내 행동이 직접 준 피해 — 물약 · 보조 기술을 쓴 차례의 지속 피해와 반사 피해는 0이다(무대에서 덤비는 자세는 이것을 읽는다). */
    strikeDamage: number;
    /** 이번 차례 플레이어 생명 변화(회복 +, 피해 −). 쓰러지면 0까지의 변화다. */
    playerHpDelta: number;
    playerCrit: boolean;
    enemyHeavy: boolean;
    enemyActed: boolean;
    /** 처치한 차례에만 있다. */
    defeatedEnemy: DefeatedEnemySnapshot | null;
    /**
     * 2026-12 V5 전투 표식 — 이 차례에 걸린 상태 · 유물 발동 · 회피 · 저항 · 충전 끊기 · 강화. 쪽마다 최대
     * `COMBAT_MARK_MAX_PER_TARGET`이고 일어난 순서다. 피해 · 회복 숫자는 표식이 아니다(무대가 숫자를 띄운다).
     */
    marks: CombatMark[];
    /** 이번 행동의 몸짓 분류(`data/skillMotion.ts`) — 소모품 · 도주 · 행동하지 못한 차례에는 없다. */
    act?: CombatAct;
    /** 숲 조각 싸움의 차례에만 있다(`CombatTurnSignals.slice` 그대로). */
    slice?: SliceTurnEvents;
    /** 걸으며 벤 싸움에만 있다(`AT.FIELD_SLASH`). */
    slash?: SlashSignal;
}
