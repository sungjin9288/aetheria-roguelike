import { DUEL_TEXT } from '../data/duelText.js';
import { BALANCE } from '../data/constants';
import type { CombatMark } from '../data/combatMarks';
import { MSG } from '../data/messages';
import type { CombatFeedback, DefeatedEnemySnapshot, Monster, SliceTurnEvents } from '../types/index.js';
import { getSliceCallouts } from './sliceCombatView';

/**
 * 전투 연출의 박자와 문구 — 게임 필 감사 GF-01 · 02 · 06 · 11. 순수 함수만 둔다(타이머는 `useCombatFeedbackBeats`).
 *
 * 리듀서는 한 차례를 한 전이에서 끝낸다(§8-1). 여기서 정하는 것은 **보여 주는 순서**뿐이다:
 *   0ms              내 타격 — 적 피격 숫자 · 적 막대 · 내 치명타 금색 비네트 / 처치면 쓰러진 적
 *   counterDelayMs   적 반격 — 내 피격 숫자 · 붉은 테두리 · 적 강타 붉은 비네트와 흔들림
 *   killBeatMs       처치 순간 끝 — 결과 카드 · 유물 선택이 뜬다
 * 모션 감소 설정에서는 박자를 나누지 않고(지연 0) 처치 순간도 짧게 정지 표시한다.
 * `timeScale`은 설정 '전투 속도'(2026-11 A5, `getCombatTimeScale`)의 배율이다 — 빠르게(0.5)면 네 박자가 모두 절반이다.
 * 모션 감소 설정의 처치 정지(`KILL_BEAT_REDUCED_MS`)는 이미 최소라 줄이지 않는다.
 */
export interface CombatBeatTiming {
    counterDelayMs: number;
    killBeatMs: number;
    pulseMs: number;
    shakeMs: number;
}

const scaleMs = (ms: number, timeScale: number): number => (
    Number.isFinite(timeScale) && timeScale > 0 && timeScale < 1 ? Math.round(ms * timeScale) : ms
);

export const getCombatBeatTiming = (reducedMotion: boolean, timeScale = 1): CombatBeatTiming => ({
    counterDelayMs: reducedMotion ? 0 : scaleMs(BALANCE.ENEMY_TURN_DELAY_MS, timeScale),
    killBeatMs: reducedMotion ? BALANCE.KILL_BEAT_REDUCED_MS : scaleMs(BALANCE.KILL_BEAT_MS, timeScale),
    pulseMs: scaleMs(BALANCE.COMBAT_PULSE_MS, timeScale),
    shakeMs: scaleMs(BALANCE.COMBAT_SHAKE_MS, timeScale),
});

/**
 * 내 치명타 금빛이 끝나는 시각 — 적 반격(붉은 비네트)이 오기 전에 끝난다.
 * D20(소유자 결정 2026-10-26)으로 반격 박자(300ms)가 비네트 길이(320ms)보다 짧아져, 두 색이 겹치지 않도록 반격 박자에서 자른다.
 */
export const getCritPulseEndMs = (timing: CombatBeatTiming, counterDelayMs: number): number => (
    counterDelayMs > 0 ? Math.min(timing.pulseMs, counterDelayMs) : timing.pulseMs
);

/** 내가 적을 맞혔고 적이 그 뒤에 행동한 차례만 박자를 나눈다 — 앞의 연출(적 피격)이 없으면 기다릴 이유가 없다. */
export const isCounterStaggered = (feedback: CombatFeedback | null | undefined): boolean => Boolean(
    feedback
    && feedback.kind === 'continue'
    && feedback.enemyDamage > 0
    && feedback.enemyActed,
);

/** `useDamageFlash`가 읽는 내 피격 연출 지연 — 같은 차례(key)에 한 번만 쓴다. */
export interface CounterStagger {
    key: string | null;
    delayMs: number;
}

export const getCounterStagger = (
    feedback: CombatFeedback | null | undefined,
    reducedMotion: boolean,
    timeScale = 1,
): CounterStagger => ({
    key: feedback?.key ?? null,
    delayMs: isCounterStaggered(feedback) ? getCombatBeatTiming(reducedMotion, timeScale).counterDelayMs : 0,
});

/** 화면 낭독기용 이번 차례 요약 — 눈으로 보는 숫자 연출과 같은 사실을 말한다(권고 없음). */
export const getCombatAnnouncement = (feedback: CombatFeedback | null | undefined): string => {
    if (!feedback) return '';
    if (feedback.slash) return MSG.SLICE_SLASH_ARIA(feedback.slash.name, feedback.slash.damage);
    const parts: string[] = [];
    if (feedback.enemyDamage > 0) parts.push(MSG.COMBAT_FEEDBACK_ENEMY_DAMAGE(feedback.enemyDamage, feedback.playerCrit));
    for (const { text } of getSliceCallouts(feedback.slice)) parts.push(text);
    if (feedback.defeatedEnemy) {
        const { name, duelJob } = feedback.defeatedEnemy;
        parts.push(duelJob ? DUEL_TEXT.WON_ARIA(name) : MSG.COMBAT_FEEDBACK_KILL(name));
    }
    if (feedback.playerHpDelta < 0) {
        parts.push(MSG.COMBAT_FEEDBACK_PLAYER_DAMAGE(-feedback.playerHpDelta, feedback.enemyHeavy));
    } else if (feedback.playerHpDelta > 0) {
        parts.push(MSG.COMBAT_FEEDBACK_PLAYER_HEAL(feedback.playerHpDelta));
    }
    for (const target of ['enemy', 'hero'] as const) {
        const labels = (feedback.marks ?? []).filter((mark) => mark.target === target).map((mark) => MSG.COMBAT_MARK_LABELS[mark.id]);
        if (labels.length > 0) parts.push(MSG.COMBAT_FEEDBACK_MARKS(target, labels));
    }
    if (feedback.kind === 'defeat') parts.push(MSG.COMBAT_FEEDBACK_DEFEAT);
    return parts.join(MSG.COMBAT_FEEDBACK_SEPARATOR);
};

/** 상태 표시줄이 그릴 적 — 싸우는 중이면 살아 있는 적, 처치 순간이면 쓰러진 적(GF-02). */
export interface CombatStageView {
    enemy: Monster | null;
    /** `enemy`가 쓰러진 적이다 — '처치' 도장을 그린다. */
    enemyDefeated: boolean;
    /** 처치 순간 동안 결과 카드 · 유물 선택을 미룬다. */
    holdResultCards: boolean;
    /** 2026-12 V5: 이 차례의 전투 표식(무대가 적 · 주인공 위에 그린다). */
    marks: readonly CombatMark[];
    /** 2026-12 V5: 주인공 공격 동작. */
    heroAttack: boolean;
    /** 숲 조각 싸움의 이 차례 — 무대가 끊음 · 받아냄 · 쓰러진 동료를 짧게 알린다. 다른 싸움에는 없다. */
    slice?: SliceTurnEvents;
}

export const getCombatStageView = (
    liveEnemy: Monster | null | undefined,
    defeatedEnemy: DefeatedEnemySnapshot | null,
    marks: readonly CombatMark[] = [],
    heroAttack = false,
    slice: SliceTurnEvents | null = null,
): CombatStageView => ({
    enemy: liveEnemy ?? defeatedEnemy,
    enemyDefeated: !liveEnemy && Boolean(defeatedEnemy),
    holdResultCards: Boolean(defeatedEnemy),
    marks,
    heroAttack,
    ...(slice ? { slice } : {}),
});

/**
 * 화면 흔들림 — 리듀서의 'shake'는 전투 차례의 적 강타만 만든다. 그 흔들림은 박자(`shake`)가 대신 걸므로
 * 리듀서 값은 걸러 낸다(내 타격과 같은 프레임에 흔들리지 않게). 다른 효과는 그대로 통과한다.
 */
export const getPresentedVisualEffect = (engineEffect: string | null | undefined, shake: boolean): string | null => {
    if (shake) return 'shake';
    return engineEffect === 'shake' ? null : engineEffect ?? null;
};
