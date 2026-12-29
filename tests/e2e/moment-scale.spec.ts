import { test, expect, type Page } from '@playwright/test';
import { seedWalk, settleMoments } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { setShell } from './worldShellHelpers';

/**
 * E2E: 순간의 크기(2026-12-28 고도화 설계서 L4) — 화면으로만 알 수 있는 것을 잰다: 등반의 첫 보스가 화면 전체를 쓰고 저절로 걷히는가 · 걷는 손가락이
 * 뒤의 단추에 닿지 않는가 · 전투로 오른 레벨이 결과 카드를 닫은 뒤 지도에서 보이는가 · 움직임 줄이기에서 꺼지는가. 판정은 `tests/moment-scale-contract.test.js`다.
 */

const WIDTHS = [[375, 667], [390, 844], [430, 932]] as const;
const seedBoss = (page: Page, name: string) => page.evaluate(
    (boss) => window.__AETHERIA_TEST_API__?.seedStageMatchupScenario?.('나이트', boss, '마왕성', 'boss', 4000), name,
);
const readEnemyHp = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').enemy?.hp);
/** 다가가는 화면(`useMomentApproach`)이 지금 걸려 있는가 — 배율이 1보다 크다 */
const watchApproach = (page: Page, testId: string) => page.evaluate((id) => {
    window.__approachPeak = 1;
    const tick = () => {
        const box = document.querySelector(`[data-testid="${id}"]`);
        const scale = box ? new DOMMatrix(getComputedStyle(box).transform).a : 1;
        window.__approachPeak = Math.max(window.__approachPeak ?? 1, scale);
        requestAnimationFrame(tick);
    };
    tick();
}, testId);
const readApproach = (page: Page) => page.evaluate(() => window.__approachPeak ?? 1);

declare global {
    interface Window { __approachPeak?: number }
}

for (const [width, height] of WIDTHS) {
    test(`등반의 첫 보스는 화면 전체를 쓰고, 이름이 잘리지 않으며, 저절로 걷힌다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        expect(await seedBoss(page, '마왕')).toBe(true);
        const splash = page.getByTestId('moment-splash');
        await expect(splash).toBeVisible();
        const box = (await splash.boundingBox())!;
        expect([box.x, box.y, box.width, box.height].map(Math.round)).toEqual([0, 0, width, height]);
        const plate = await splash.locator('.ae-splash-plate').evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, clipped: element.scrollWidth > element.clientWidth + 1 };
        });
        expect(plate.left).toBeGreaterThanOrEqual(0);
        expect(plate.right).toBeLessThanOrEqual(width);
        expect(plate.bottom).toBeLessThanOrEqual(height);
        expect(plate.clipped).toBe(false);
        await expect(page.getByTestId('moment-banners').locator('.sr-only')).toHaveText('보스 등장 마왕');
        await expect(splash).toHaveCount(0, { timeout: 4_000 });
        await expect(page.getByTestId('encounter-banner')).toHaveCount(0);
        await expect(page.getByTestId('combat-action-attack')).toBeVisible();
    });
}

test('누르면 걷히고, 그 손가락은 뒤의 공격 단추에 닿지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    // 뒤에 공격 단추가 서는 자리를 먼저 잰다
    expect(await seedBoss(page, '마왕')).toBe(true);
    await expect(page.getByTestId('moment-splash')).toHaveCount(0, { timeout: 4_000 });
    const attack = (await page.getByTestId('combat-action-attack').boundingBox())!;
    const at = { x: attack.x + attack.width / 2, y: attack.y + attack.height / 2 };

    // 다른 등반이면 다시 화면 전체다
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('walk'))).toBe(true);
    await expect(page.getByTestId('combat-focus-panel')).toHaveCount(0);
    expect(await seedBoss(page, '지옥의 문지기')).toBe(true);
    await expect(page.getByTestId('moment-splash')).toBeVisible();
    const before = await readEnemyHp(page);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.getByTestId('moment-splash')).toHaveCount(0, { timeout: 500 });
    expect(await readEnemyHp(page)).toBe(before);
});

test('전투로 오른 레벨은 결과 카드를 닫고 지도가 드러난 뒤에 보인다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    await setShell(page, true);
    await settleMoments(page);
    await watchApproach(page, 'field-road-scroll');
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextCombatSeed?.(7));
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedSwiftVictoryScenario?.(true))).toBe(true);
    await page.getByTestId('combat-action-attack').click();
    const card = page.getByTestId('post-combat-card');
    await expect(card).toHaveAttribute('data-card-mode', 'full', { timeout: 6_000 });
    await expect(page.getByTestId('world-level-burst')).toHaveCount(0);
    expect(await readApproach(page)).toBe(1);
    await page.getByTestId('post-combat-close').click();
    await expect(page.getByTestId('world-level-burst')).toBeAttached({ timeout: 2_000 });
    await expect(page.getByTestId('world-level-burst')).toHaveCount(0, { timeout: 3_000 });
    expect(await readApproach(page)).toBeGreaterThan(1.1);
    // 지나가면 화면은 제자리다
    await expect.poll(() => page.getByTestId('field-road-scroll').evaluate((box) => getComputedStyle(box).transform)).toBe('none');
});

test('혼돈의 심연에서도 오른 레벨이 방이 드러난 뒤에 보인다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAbyssScenario?.(3))).toBeTruthy();
    await setShell(page, true);
    await expect(page.getByTestId('town-world-scroll')).toBeVisible();
    await settleMoments(page);
    await watchApproach(page, 'town-world-scroll');
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedSwiftVictoryScenario?.(true))).toBe(true);
    await page.getByTestId('combat-action-attack').click();
    await expect(page.getByTestId('post-combat-card')).toHaveAttribute('data-card-mode', 'full', { timeout: 6_000 });
    await expect(page.getByTestId('world-level-burst')).toHaveCount(0);
    await page.getByTestId('post-combat-close').click();
    await expect(page.getByTestId('world-level-burst')).toBeAttached({ timeout: 2_000 });
    await expect(page.getByTestId('world-level-burst')).toHaveCount(0, { timeout: 3_000 });
    expect(await readApproach(page)).toBeGreaterThan(1.1);
});

test.describe('움직임 줄이기', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });
    test('첫 보스도 띠로 알리고, 오른 레벨에 화면이 다가가지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        expect(await seedBoss(page, '마왕')).toBe(true);
        await expect(page.getByTestId('encounter-banner')).toBeVisible();
        await expect(page.getByTestId('moment-splash')).toHaveCount(0);

        await seedWalk(page, 'road');
        await setShell(page, true);
        await watchApproach(page, 'field-road-scroll');
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextCombatSeed?.(7));
        expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedSwiftVictoryScenario?.(true))).toBe(true);
        await page.getByTestId('combat-action-attack').click();
        await page.getByTestId('post-combat-close').click({ timeout: 8_000 });
        await expect(page.getByTestId('field-map')).toBeVisible();
        await page.waitForTimeout(900);
        expect(await readApproach(page)).toBe(1);
        await expect(page.getByTestId('world-level-burst')).toHaveCount(0);
    });
});
