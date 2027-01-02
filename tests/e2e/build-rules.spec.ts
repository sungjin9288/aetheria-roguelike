import { test, expect } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * 빌드가 싸우는 법을 바꾼다(2026-12-28, BUILD_RULES_SPEC) — 새 전투 시험을 켠 플레이어의 강화 카드와 능력치 화면.
 * 규칙 갈래는 이름 · 하는 일 · 새 전투가 서지 않는 곳의 수치를 함께 말하고, 켜진 조합은 새 전투의 몫을 한 줄 더 말한다.
 */
for (const { width, height } of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 430, height: 932 }]) {
    test(`강화 갈래가 규칙을 말하고, 고른 갈래와 켜진 조합이 같은 말로 남는다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page, { openStatusConsole: true });
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({
            gold: 100_000, materialCount: 3, weaponEnhance: 2, forestSlice: true, comboEffect: 'third_beat',
        }));
        const panel = page.getByTestId('equipment-panel');
        await expect(panel).toBeVisible();
        if (await panel.getAttribute('data-equipment-view') === 'summary') await page.getByTestId('equipment-detail-toggle').click();
        await page.getByTestId('equipment-enhance-weapon').click();

        const decision = page.getByTestId('enhance-decision-card');
        await expect(decision).toBeVisible();
        const edge = page.getByTestId('enhance-branch-option-weapon_edge_3');
        const vital = page.getByTestId('enhance-branch-option-weapon_vital_3');
        await expect(edge).toContainText('몰아 치기');
        await expect(vital).toContainText('빈틈 베기');
        await expect(page.getByTestId('enhance-branch-elsewhere-weapon_edge_3')).toContainText('무기 공격력 +6%');
        await expect(page.getByTestId('enhance-branch-change-weapon_edge_3')).toHaveCount(0);
        await expect(edge).toHaveAttribute('aria-checked', 'false');
        await vital.scrollIntoViewIfNeeded();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
        const clipped = await decision.locator('*').evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX === 'hidden').length);
        expect(clipped).toBe(0);
        if (process.env.BUILD_RULES_SHOTS) await page.screenshot({ path: `${process.env.BUILD_RULES_SHOTS}/enhance-${width}.png` });

        await vital.click();
        await page.evaluate(() => {
            Math.random = () => 0;
            document.querySelector<HTMLElement>('[data-testid="enhance-decision-confirm"]')?.click();
        });
        await expect(decision).toBeHidden();
        await expect(page.getByTestId('equipment-enhance-branches-weapon')).toContainText('빈틈 베기');

        await page.getByTestId('archive-tab-stats').click();
        const line = page.getByTestId('stats-synergy-slice');
        await line.scrollIntoViewIfNeeded();
        await expect(line).toContainText('새 전투 · 모든 행동을 박자로 세고');
        if (process.env.BUILD_RULES_SHOTS) await page.screenshot({ path: `${process.env.BUILD_RULES_SHOTS}/stats-${width}.png` });
    });
}
