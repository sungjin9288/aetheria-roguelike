import { test, expect } from '@playwright/test';
import { startE2ERun, waitForModeTransition } from './testHelpers';

/**
 * 2026-12 글 흔적 걷어내기 V5(전투 표식) + V2(띠 걷어내기).
 * 흡혈 조합(흡혈 군주)을 든 채 공격하면 차례마다 유물이 발동한다 — 그 사실은 기록 줄이 아니라 주인공 위 표식(아이콘 + 이름)이고,
 * 무대 아래 띠에는 줄이 없다('지난 소식' 단추가 새 소식 수를 든다). 표식은 잠깐 머문 뒤 사라진다.
 */
for (const [width, height] of [[375, 667], [390, 844], [430, 932]] as const) {
    test(`공격 차례의 유물 발동은 주인공 위 표식이다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedBehaviorComboScenario?.('vampire_lord'))).toBe(true);
        await expect(page.getByTestId('combat-stage')).toBeVisible({ timeout: 8_000 });
        await waitForModeTransition(page);

        await page.getByTestId('combat-action-attack').click();
        const heroMarks = page.getByTestId('combat-marks-hero');
        const relic = heroMarks.locator('[data-combat-mark="relic"]');
        await expect(relic).toBeVisible({ timeout: 3_000 });
        await expect(relic).toContainText('유물 발동');
        await expect(relic.locator('img')).toHaveAttribute('src', '/assets/combat-marks/relic.png');
        await expect(relic).toBeInViewport({ ratio: 1 });
        const fontSize = await relic.locator('.ae-combat-mark-label').evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
        expect(fontSize).toBeGreaterThanOrEqual(11);
        await page.screenshot({ path: `output/playwright/visual-first/combat-marks-${width}.png` });

        // 띠에는 줄이 없고 단추가 새 소식 수를 든다.
        await expect(page.getByTestId('log-ticker')).toHaveCount(0);
        await expect(page.getByTestId('log-sheet-unread')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

        // 표식은 잠깐 머문 뒤 사라진다.
        await expect(heroMarks).toHaveCount(0, { timeout: 4_000 });
    });
}
