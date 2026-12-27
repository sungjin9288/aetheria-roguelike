import { test, expect, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';
import { CLEAN, PIECES, readFaults, readOverlapsWith, readPieceOverlaps, setShell } from './worldShellHelpers';

/**
 * E2E: 데스크톱의 넓은 지도 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.10). 실제 화면으로만 알 수 있는 것을 잰다:
 * 세계가 창의 왼쪽을 다 쓰는가 · 영웅 화면이 늘 옆에 서 있는가 · 같은 것을 두 번 그리지 않는가 · 글쇠만으로 열고 닫는가 · 전투 조작이 화면 안인가.
 */
const VIEWS = [{ label: '1024×768', width: 1024, height: 768 }, { label: '1440×900', width: 1440, height: 900 }];
const panel = (page: Page) => page.getByTestId('desktop-hero-panel');
/** 화면은 10px 아래에서 올라오며 선다(`MobileGameLayout`) — 창 맨 위에 닿은 뒤에 자리를 잰다. 닿지 않으면 여기서 떨어진다 */
const settleAtTop = (page: Page, testId: string) => expect.poll(
    async () => Math.abs((await page.getByTestId(testId).boundingBox())!.y), { timeout: 5_000, message: `${testId}이 창 맨 위에 선다` },
).toBeLessThan(0.5);

for (const size of VIEWS) {
    test.describe(`데스크톱의 세계 · ${size.label}`, () => {
        test.use({ isMobile: false, hasTouch: false });
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('세계가 창의 왼쪽을 채우고 영웅 화면이 옆에 서 있으며, 같은 것을 두 번 그리지 않는다', async ({ page }) => {
            await settleAtTop(page, 'town-world');
            const hero = (await panel(page).boundingBox())!;
            expect(hero.y).toBe(0);
            expect(hero.height).toBe(size.height);
            expect(hero.x + hero.width).toBeCloseTo(size.width, 0);
            const world = (await page.getByTestId('town-world').boundingBox())!;
            expect([world.x, world.y, world.height].map(Math.round)).toEqual([0, 0, size.height]);
            expect(world.width).toBeCloseTo(hero.x, 0);
            await expect(page.getByTestId('hero-stage')).toHaveCount(1);
            for (const id of ['world-hud-portrait', 'world-vitals', 'mobile-console-return-log']) await expect(page.getByTestId(id).locator('visible=true'), id).toHaveCount(0);
            await expect(page.locator('[data-world-command="bag"]')).toBeHidden();
            expect(await readOverlapsWith(page, 'town-world-hero')).toEqual([]);
            expect(await readPieceOverlaps(page)).toEqual([]);
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
        });

        test('글쇠만으로: 상점을 열고 Escape로 닫으면 그 문 앞이고, 지도는 영웅 화면에서 열리고 닫힌다', async ({ page }) => {
            await page.getByTestId('world-map').focus();
            await page.keyboard.press('Enter');
            await page.getByTestId('world-map-menu').getByTestId('control-market').focus();
            await page.keyboard.press('Enter');
            const sheet = page.getByTestId('world-facility-sheet');
            await expect(sheet).toBeInViewport({ ratio: 1 });
            expect((await sheet.boundingBox())!.width).toBeLessThanOrEqual(576);
            await expect(panel(page)).toHaveAttribute('data-archive-available', 'false');
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0);
            await expect(page.getByTestId('town-world')).toHaveAttribute('data-town-near', 'market');
            await page.getByTestId('world-map').click();
            await page.getByTestId('control-map-open').click();
            await expect(panel(page).getByTestId('world-region-map')).toBeVisible();
            await expect(page.getByTestId('town-world')).toBeVisible();
            await panel(page).getByTestId('mobile-console-return-log').click();
            await expect(panel(page).getByTestId('hero-stage')).toBeVisible();
        });

        test('전투 무대도 세계 자리를 채우고, 조작은 화면 안이며, 옆 칸은 무대만 남고 잠긴다', async ({ page }) => {
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedStageMatchupScenario('나이트', '레드 드래곤', '용의 둥지', 'boss', 9999));
            const attack = page.locator('[data-combat-action="attack"]');
            await expect(attack).toBeInViewport({ ratio: 1 });
            await settleAtTop(page, 'combat-stage');
            const stage = (await page.getByTestId('combat-stage').boundingBox())!;
            const hero = (await panel(page).boundingBox())!;
            expect(stage.x).toBeCloseTo(0, 0);
            expect(stage.y).toBeCloseTo(0, 0);
            expect(stage.width).toBeCloseTo(hero.x, 0);
            await expect(panel(page).getByTestId('desktop-archive-locked')).toBeVisible();
            await expect(panel(page).getByTestId('hero-stage')).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        });
    });
}

test('끄면 지금의 세 칸 배치다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await startE2ERun(page);
    await expect(page.getByTestId('desktop-game-layout')).toBeVisible();
    await expect(page.getByTestId('desktop-world')).toHaveCount(0);
    await setShell(page, true);
    await expect(page.getByTestId('desktop-world')).toBeVisible();
    await expect(page.getByTestId('desktop-game-layout')).toHaveCount(0);
});
