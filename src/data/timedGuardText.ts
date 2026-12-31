import type { GuardTiming } from '../systems/timedGuard.js';

/** 맞춰 막기의 문구(TIMED_GUARD_SPEC) — 규칙만 말하고 막으라고 권하지 않는다. */
export const TIMED_GUARD_TEXT = {
    HINT: '고리가 닫힐 때 누르기',
    CALLOUT: { slip: '비껴 냄', clean: '쳐 냄' } satisfies Record<GuardTiming, string>,
    LOG: { slip: '공격을 비껴 냅니다.', clean: '공격을 쳐 냅니다.' } satisfies Record<GuardTiming, string>,
    SETTING_TITLE: '맞춰 막기',
    SETTING_DESC: '고요한 숲에서 막기를 누르면 고리가 닫힙니다. 닫히는 순간에 다시 누르면 더 잘 막습니다. 끄면 바로 막습니다.',
} as const;
