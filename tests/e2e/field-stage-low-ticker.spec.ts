import { expect, test, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * 낮은 화면의 필드 무대(혼돈의 심연).
 * 2026-11: 무대 그림이 접히면(칸 185px 이하) 한 줄 소식 띠가 칸을 채웠다.
 * 2026-12 글 흔적 걷어내기 V2: 띠에 줄이 없어(빠른 칸 + '지난 소식' 단추 한 줄) 무대 그림이 낮은 화면에서도 남는다 —
 *   그림을 접는 기준은 130px(무대 최소 80)이고, 띠는 한 줄 높이 그대로 칸 바닥에 선다(빈 칸 없음).
 */

const LOW = [
    { width: 375, height: 667 },
    { width: 390, height: 664 },
] as const;

const box = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, height: r.height, display: getComputedStyle(el).display };
});

const seedAbyssField = async (page: Page) => {
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAutoExploreScenario?.())).toBe(true);
    await expect(page.getByTestId('field-stage-column')).toBeVisible({ timeout: 8_000 });
    await expect(page.getByTestId('log-sheet-open')).toBeVisible();
};

for (const viewport of LOW) {
    test(`${viewport.width}x${viewport.height}: 띠는 한 줄이고 무대 그림이 남는다`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await startE2ERun(page);
        await seedAbyssField(page);

        const column = await box(page, '[data-testid="field-stage-column"]');
        const slot = await box(page, '.ae-field-stage-slot');
        const strip = await box(page, '.ae-field-log-strip');

        expect(slot.display).toBe('flex');
        expect(slot.height).toBeGreaterThanOrEqual(80);
        expect(strip.height).toBeLessThanOrEqual(60);
        // 무대 + 띠가 칸을 채운다 — 띠는 칸 바닥에 선다.
        expect(Math.abs(strip.bottom - column.bottom)).toBeLessThanOrEqual(1);
        const open = await box(page, '[data-testid="log-sheet-open"]');
        expect(open.height).toBeGreaterThanOrEqual(44);
        expect(open.height).toBeLessThan(60);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    });
}

test('390x844: 무대 그림이 보이면 소식 띠는 내용 높이 그대로다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedAbyssField(page);

    const slot = await box(page, '.ae-field-stage-slot');
    const strip = await box(page, '.ae-field-log-strip');
    expect(slot.display).toBe('flex');
    expect(slot.height).toBeGreaterThanOrEqual(88);
    expect(strip.height).toBeLessThan(100);
});
