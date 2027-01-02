import { test, expect, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * 2026-12 글 흔적 걷어내기 V7 — 기록 탭의 그림: 임무 게시판 · 임무 탭 카드의 목표 그림, 유해 카드의 지역 띠.
 */
const noOverflow = async (page: Page, width: number) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
};

const imageLoaded = (locator: ReturnType<Page['locator']>) => locator.locator('img').first().evaluate((image) => (
    image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
));

for (const [width, height] of [[375, 667], [390, 844], [430, 932]] as const) {
    test(`임무 게시판 · 임무 탭 카드는 목표 그림을 든다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        await page.getByTestId('control-quests').click();
        const board = page.getByTestId('quest-board-panel');
        await expect(board).toBeVisible({ timeout: 8_000 });
        const thumb = board.getByTestId('quest-target-thumb').first();
        await expect(thumb).toBeVisible();
        await expect.poll(() => imageLoaded(thumb)).toBe(true);
        const box = await thumb.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(60);
        // 수락 단추는 44px 그대로다(소수 자리 배치에서는 43.99997로 읽힌다).
        const accept = board.getByTestId('quest-board-start-operation').first();
        expect((await accept.boundingBox())!.height).toBeGreaterThanOrEqual(44 - 0.01);
        await noOverflow(page, width);
        await page.screenshot({ path: `output/playwright/visual-first/quest-board-${width}.png` });

        await accept.click();
        await page.getByTestId('status-character-chip').click();
        await page.getByTestId('archive-tab-quest').click();
        const card = page.locator('[data-testid^="quest-tab-entry-"]').first();
        await expect(card).toBeVisible({ timeout: 8_000 });
        await expect(card.getByTestId('quest-target-thumb')).toBeVisible();
        await noOverflow(page, width);
        await page.screenshot({ path: `output/playwright/visual-first/quest-tab-${width}.png` });
    });

    test(`유해 카드는 그 지역의 그림 띠를 든다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedGraveRecoveryScenario?.());
        await page.getByTestId('status-character-chip').click();
        await page.getByTestId('archive-tab-graves').click();
        const strip = page.getByTestId('grave-region-art').first();
        await expect(strip).toBeVisible({ timeout: 8_000 });
        await expect.poll(() => imageLoaded(strip)).toBe(true);
        await noOverflow(page, width);
        await page.screenshot({ path: `output/playwright/visual-first/graves-${width}.png` });
    });
}
