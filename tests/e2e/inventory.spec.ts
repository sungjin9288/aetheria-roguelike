import { test, expect } from '@playwright/test';
import { assignFirstQuickSlot, startE2ERun } from './testHelpers';

/**
 * E2E: 가방 화면 — 장비 한 줄(그림 · 이름 · 지금 장비와의 비교 · 장착)과 빠른 칸 고르기.
 */
test.describe('가방 화면', () => {
    test.beforeEach(async ({ page }) => {
        await startE2ERun(page, { openStatusConsole: true });
    });

    test('가방 진입 → 가방 화면 헤더 노출', async ({ page }) => {
        const invTab = page.locator('[data-testid$="-tab-inventory"]').first();
        await expect(invTab).toBeVisible({ timeout: 8_000 });
        await invTab.click();
        await expect(page.getByText('가방', { exact: true }).first()).toBeVisible({ timeout: 5_000 });
    });

    test('초반 장비 후보는 추천·대표 변화·장착·세트 기여를 바로 표시', async ({ page }) => {
        const seeded = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAvatarScenario?.('early-gear-choice'));
        expect(seeded).toBe(true);

        await page.locator('[data-testid$="-tab-inventory"]').first().click();
        await expect(page.getByTestId('inventory-equipment-disclosure')).toHaveAttribute('data-equipment-view', 'summary');

        const decision = page.locator('[data-testid^="inventory-equipment-decision-"]').first();
        await expect(decision).toBeVisible({ timeout: 5_000 });
        await expect(decision).toContainText('추천 교체');
        await expect(decision).toContainText('모험가 세트 +2');
        // 2026-12 묶음 B: 쓸 수 있다는 말은 단추가 한다 — 비교 줄은 한 줄이고 증감은 부호가 붙은 수치다.
        await expect(decision).toContainText(/(공격력|방어력) \+\d+/);
        await expect(decision).not.toContainText('장착 가능');
        const row = page.getByTestId('inventory-item-row').filter({ has: page.locator('[data-testid^="inventory-equipment-decision-"]') }).first();
        await expect(row.getByRole('button', { name: '장착', exact: true })).toBeEnabled();

        const widthMetrics = await page.evaluate(() => ({
            viewport: window.innerWidth,
            page: document.documentElement.scrollWidth,
            scrollX: window.scrollX,
        }));
        expect(widthMetrics.page).toBeLessThanOrEqual(widthMetrics.viewport);
        expect(widthMetrics.scrollX).toBe(0);

        await page.getByTestId('damage-number').waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => undefined);
        await decision.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
        await page.evaluate(() => window.scrollTo(0, 0));

        await page.screenshot({
            path: 'playtest-artifacts/mobile-equipment-disclosure/inventory-summary.png',
        });
    });

    test('강화 재료가 없어도 결과는 확인하고 실행만 보류한다', async ({ page }) => {
        const seeded = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAvatarScenario?.('early-gear-choice'));
        expect(seeded).toBe(true);

        await page.locator('[data-testid$="-tab-inventory"]').first().click();
        await page.getByTestId('inventory-detail-toggle').click();

        const previewButton = page.getByTestId('inventory-enhance-smoke-early-bow');
        await expect(page.getByTestId('inventory-item-row').filter({ has: previewButton })).not.toContainText('강화 비용');
        await expect(previewButton).toBeVisible();
        await expect(previewButton).toBeEnabled();
        await previewButton.click();

        const decision = page.getByTestId('enhance-decision-card');
        await expect(decision).toBeVisible();
        await expect(decision).toContainText('재료 부족');
        await expect(page.getByTestId('enhance-decision-confirm')).toBeDisabled();

        await page.getByTestId('enhance-decision-cancel').click();
        await expect(decision).toBeHidden();
    });

    test('빠른 칸은 단추 하나를 눌러 고르고, 넣으면 닫힌 채 칸 번호를 보인다', async ({ page }) => {
        expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAvatarScenario?.('early-gear-choice'))).toBe(true);
        await page.locator('[data-testid$="-tab-inventory"]').first().click();

        const toggle = page.getByTestId('quick-slot-toggle').first();
        await expect(toggle).toHaveAccessibleName(/빠른 칸 고르기/);
        await expect(page.getByTestId('quick-slot-assign-0')).toHaveCount(0);
        await assignFirstQuickSlot(page);
        await expect(toggle).toBeFocused();
        await expect(toggle).toHaveAccessibleName(/빠른 칸 1에 있음/);

        // 다시 열어 뺀다.
        await toggle.click();
        await page.getByTestId('quick-slot-unassign').click();
        await expect(toggle).not.toHaveAttribute('data-slot', '1');
    });
});
