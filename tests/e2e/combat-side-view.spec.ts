import { test, expect, type Page } from '@playwright/test';
import { startE2ERun, waitForModeTransition } from './testHelpers';

// 2026-12 전투 무대 옆 시점(컨셉 D, 원장 §205) — 주인공이 무대 왼쪽에서 오른쪽의 적을 본다. 가장 낮은 무대(가로 줄 배치)에는 주인공이 없다.

const seedCombat = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await startE2ERun(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 8_000 });
    await waitForModeTransition(page);
};

test('넓은 무대에서는 주인공이 왼쪽 · 적이 오른쪽에 같은 땅에 서고, 주인공은 적 쪽을 본다', async ({ page }) => {
    await seedCombat(page, 390, 844);
    const hero = page.getByTestId('combat-stage-hero');
    const foe = page.getByTestId('enemy-portrait');
    await expect(hero).toBeVisible();
    await expect(hero.locator('img')).toHaveJSProperty('complete', true);
    expect(await hero.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const [heroBox, foeBox, stageBox] = await Promise.all([hero.boundingBox(), foe.boundingBox(), page.getByTestId('enemy-status').boundingBox()]);
    expect(heroBox && foeBox && stageBox).toBeTruthy();
    expect(heroBox!.x + heroBox!.width).toBeLessThanOrEqual(foeBox!.x + 1);
    expect(heroBox!.x).toBeGreaterThanOrEqual(stageBox!.x);
    expect(foeBox!.x + foeBox!.width).toBeLessThanOrEqual(stageBox!.x + stageBox!.width + 1);
    // 발이 같은 땅이다 — 두 칸의 아래 끝 차이가 24px 안이다.
    expect(Math.abs((heroBox!.y + heroBox!.height) - (foeBox!.y + foeBox!.height))).toBeLessThanOrEqual(24);
    const transform = await hero.locator('img').evaluate((img) => getComputedStyle(img).transform);
    expect(transform.startsWith('matrix(-1')).toBe(true);
});

// 2026-12 V2: 띠가 한 줄이 되어 375 × 667 무대는 가로 줄 배치(180px 이하)를 벗어났다 — 주인공이 선다. 더 낮은 화면으로 잰다.
test('가장 낮은 무대(375 × 568 가로 줄 배치)에는 주인공이 없고 적은 그대로다', async ({ page }) => {
    await seedCombat(page, 375, 568);
    const stageHeight = await page.locator('.ae-combat-stage-slot').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(stageHeight).toBeLessThanOrEqual(181);
    await expect(page.getByTestId('enemy-portrait')).toBeVisible();
    await expect(page.getByTestId('combat-stage-hero')).toBeHidden();
});
