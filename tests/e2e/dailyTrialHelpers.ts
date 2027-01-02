import type { Page } from '@playwright/test';

/** 오늘의 시련의 두 화면(지금 화면 `daily-trial.spec.ts` · 넓은 지도 화면 `world-trial.spec.ts`)이 같은 날 · 같은 씨앗으로 잰다 */

export const DAY = '2026-12-05';

export const readState = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));

/** 흐르는 시계를 시련 날짜의 낮으로 옮긴다 — 다시 불러와도 같은 날이다. */
export const shiftClock = async (page: Page) => {
    const offset = new Date(`${DAY}T12:00:00`).getTime() - Date.now();
    await page.addInitScript((shift) => {
        const Original = Date;
        const now = () => Original.now() + shift;
        class ShiftedDate extends Original {
            constructor(...args: ConstructorParameters<typeof Date> | []) {
                if (args.length === 0) super(now());
                else super(...(args as ConstructorParameters<typeof Date>));
            }

            static now() { return now(); }
        }
        window.Date = ShiftedDate as DateConstructor;
    }, offset);
};

/**
 * 화면의 난수(`Math.random` — 지도 조우 · 전투 행동 씨앗)를 고정한다. 시련 조건은 날짜가 정하지만 첫 조우의 적(정예 여부)과 전투는
 * 난수라, 고정하지 않으면 걷기 시험이 가끔 첫 전투에서 쓰러지거나(쓰러짐은 아래 '쓰러지면' 시험의 몫이다) 유물 선택이 끼어든다.
 */
export const seedRandom = async (page: Page, seed: number) => {
    await page.addInitScript((initial) => {
        let state = initial >>> 0;
        Math.random = () => {
            state = (state + 0x6d2b79f5) >>> 0;
            let value = state;
            value = Math.imul(value ^ (value >>> 15), value | 1);
            value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
            return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
        };
    }, seed);
};

export const seedTrial = (page: Page, kind: 'entry' | 'door' | 'doomed') => page.evaluate(
    (value) => window.__AETHERIA_TEST_API__?.seedDailyTrialScenario?.(value), kind,
);
