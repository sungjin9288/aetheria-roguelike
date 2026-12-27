import { test, expect, type Page } from '@playwright/test';
import { SIZES } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, PIECES, readFaults, readOverlapsWith, readPieceOverlaps, setShell } from './worldShellHelpers';

/**
 * E2E: 혼돈의 심연의 방 · 가장자리까지 채운 전투 무대(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.4 · §4.9). 실제 화면으로만 알 수 있는 것을 잰다:
 * 방이 화면을 채우는가 · 계단까지 걸어가면 탐험이 되는가 · 층을 넘기면 다음 방인가 · 전투 무대가 화면 끝까지인가 · 조작이 화면 안인가.
 */
const VIEWS = [SIZES[0], SIZES[2], SIZES[3]];
const shell = (page: Page) => page.getByTestId('world-shell');
const seedFloor = async (page: Page, floor: number) => {
    await page.evaluate((value) => window.__AETHERIA_TEST_API__?.seedAbyssScenario?.(value), floor);
    await expect(shell(page)).toHaveAttribute('data-abyss-floor', String(floor));
    // 시드가 올린 레벨 · 생명의 띠가 지나간 뒤에 잰다
    await expect(page.getByTestId('level-up-banner')).toHaveCount(0, { timeout: 8_000 });
};

for (const size of VIEWS) {
    test.describe(`심연의 방 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('방이 화면을 채우고, 덮는 것이 주인공 · 서로를 가리지 않으며, 원정 행동이 묶음 안에 있다', async ({ page }) => {
            await seedFloor(page, 7);
            expect(await page.getByTestId('town-world').boundingBox()).toEqual({ x: 0, y: 0, width: size.width, height: size.height });
            await expect(page.locator('[data-variant="primary"]:visible')).toHaveCount(1);
            await expect(page.getByTestId('persistent-status-bar')).toHaveCount(0);
            expect(await readOverlapsWith(page, 'town-world-hero')).toEqual([]);
            expect(await readPieceOverlaps(page)).toEqual([]);
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
            await page.getByTestId('world-map').click();
            for (const id of ['control-map-open', 'control-move', 'control-scout']) await expect(page.getByTestId(id)).toBeVisible();
        });

        test('계단까지 걸어가면 탐험이 되고, 싸워 이기면 다음 층의 방에 선다', async ({ page }) => {
            await seedFloor(page, 7);
            await page.getByTestId('town-door-leave').focus();
            await page.keyboard.press('Enter');
            const attack = page.locator('[data-combat-action="attack"]:enabled');
            // 무엇을 만나는지는 탐험이 정한다 — 싸움을 만날 때까지 닫고 다시 탐험한다
            await expect.poll(async () => {
                if (await attack.count()) return true;
                for (const id of ['event-close', 'relic-choice-skip', 'control-explore']) {
                    const button = page.getByTestId(id);
                    if (await button.count() && await button.isEnabled()) { await button.click({ timeout: 1_000 }).catch(() => undefined); break; }
                }
                return false;
            }, { timeout: 20_000, intervals: [600] }).toBe(true);
            // 전투 무대는 화면 위 · 양옆 끝까지이고 조작판은 화면 안이다
            const stage = (await page.locator('.ae-combat-stage').boundingBox())!;
            expect({ x: Math.round(stage.x), y: Math.round(stage.y), width: Math.round(stage.width) }).toEqual({ x: 0, y: 0, width: size.width });
            await expect(attack.first()).toBeInViewport({ ratio: 1 });
            expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
            await attack.first().click();
            await expect(shell(page)).toHaveAttribute('data-abyss-floor', '8', { timeout: 10_000 });
        });
    });
}
