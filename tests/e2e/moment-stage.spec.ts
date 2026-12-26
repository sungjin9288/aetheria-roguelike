import { test, expect, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * 2026-12 글 흔적 걷어내기 V6 — 사망 · 계승 화면의 무대.
 * 쓰러진 자리의 큰 그림 위에 주인공과 상대가 서고, 쓰러진 쪽은 눕는다. 무대 아래 기록 · 단추는 그대로 닿는다.
 */
const expectStage = async (page: Page, testId: string, width: number) => {
    const stage = page.getByTestId(testId);
    await expect(stage).toBeVisible({ timeout: 8_000 });
    await expect.poll(() => stage.locator('img').evaluateAll((images) => images.every((image) => (
        image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
    )))).toBe(true);
    await expect(stage.locator('[data-figure="hero"]')).toBeVisible();
    await expect(stage.locator('[data-figure="foe"]')).toBeVisible();
    const box = await stage.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(120);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // 누운 몸이 무대 안에 온전히 남는다 — 발 쪽을 축으로 눕히던 동안 절반이 아래 가장자리에 잘렸다(등장 움직임이 끝난 뒤 잰다).
    await expect.poll(async () => {
        const [floor, body] = await Promise.all([stage.boundingBox(), stage.locator('[data-figure-fallen] img').boundingBox()]);
        return Math.round(Math.max(body!.y + body!.height - floor!.y - floor!.height, floor!.x - body!.x, body!.x + body!.width - floor!.x - floor!.width));
    }, { timeout: 4_000 }).toBeLessThanOrEqual(2);
};

for (const [width, height] of [[375, 667], [390, 844], [430, 932]] as const) {
    test(`사망 화면 머리는 쓰러진 자리의 무대다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.());
        await expect(page.getByTestId('run-summary-card')).toBeVisible({ timeout: 8_000 });
        await expectStage(page, 'run-summary-stage', width);
        await expect(page.getByTestId('run-summary-stage')).toHaveAttribute('data-fallen', 'hero');
        await expect(page.getByTestId('run-summary-stage').locator('[data-figure="hero"]')).toHaveAttribute('data-figure-fallen', 'true');
        // 2026-12 화면 정리 C: 상대의 이름 · 남은 생명 막대는 무대 안이고, 두 캐릭터의 몸을 덮지 않는다(머리 위쪽 15%까지는 겹쳐도 된다).
        const [stageBox, plateBox, foeBox] = await Promise.all([
            page.getByTestId('run-summary-stage').boundingBox(),
            page.getByTestId('run-summary-killed-by').boundingBox(),
            page.getByTestId('run-summary-stage').locator('[data-figure="foe"]').boundingBox(),
        ]);
        expect(plateBox!.y).toBeGreaterThanOrEqual(stageBox!.y - 0.5);
        expect(plateBox!.x + plateBox!.width).toBeLessThanOrEqual(stageBox!.x + stageBox!.width + 0.5);
        expect(plateBox!.y + plateBox!.height).toBeLessThanOrEqual(foeBox!.y + foeBox!.height * 0.15);
        await page.screenshot({ path: `output/playwright/visual-first/death-stage-${width}.png` });
    });

    test(`계승 화면 머리는 마왕을 쓰러뜨린 무대다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAscensionJourneyScenario?.());
        await expect(page.getByTestId('ascension-screen')).toBeVisible({ timeout: 8_000 });
        await expectStage(page, 'ascension-stage', width);
        await expect(page.getByTestId('ascension-stage')).toHaveAttribute('data-scene-key', 'demon-king-castle');
        await expect(page.getByTestId('ascension-stage').locator('[data-figure="foe"]')).toHaveAttribute('data-figure-fallen', 'true');
        // 결정 단추는 그대로 화면 안이다.
        await expect(page.getByTestId('ascension-confirm')).toBeInViewport();
        await page.screenshot({ path: `output/playwright/visual-first/ascension-stage-${width}.png` });
    });
}
