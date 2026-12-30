import { expect, test, type Page } from '@playwright/test';
import { SIZES, readTile } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, readFaults, setShell } from './worldShellHelpers';

/** 살아 있는 고리의 첫 조각(2026-12-29, docs/design/overhaul-2026-12/LIVING_LOOP_SPEC.md) — 굴의 어둠 · 횃불과 시작의 마을의 한 끼 · 데려온 사람 */
const api = (page: Page, name: string, ...args: unknown[]) => page.evaluate(
    ([key, list]) => (window.__AETHERIA_TEST_API__ as unknown as Record<string, (...rest: unknown[]) => unknown>)[key as string](...(list as unknown[])),
    [name, args] as const,
);

for (const size of SIZES) {
    test.describe(`살아 있는 고리 · ${size.width}×${size.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('광산은 어둡고, 어둠 속의 상자를 말하지 않으며, 걸으면 불이 따라온다', async ({ page }) => {
            await api(page, 'seedHeroScreenScenario', '버려진 광산', 2, 0);
            await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-biome', 'cave');
            const dark = page.getByTestId('cave-dark');
            await expect(dark).toBeVisible();
            // 주인공이 선 자리는 비치고 지도의 맨 위는 어둡다
            const readAlpha = () => dark.evaluate((canvas: HTMLCanvasElement) => {
                const hero = document.querySelector('[data-testid="field-road-hero"]')!.getBoundingClientRect();
                const box = canvas.getBoundingClientRect();
                const context = canvas.getContext('2d')!;
                const at = (x: number, y: number) => context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3];
                const [sx, sy] = [canvas.width / box.width, canvas.height / box.height];
                return { hero: at((hero.left + hero.width / 2 - box.left) * sx, (hero.bottom - box.top) * sy - 2), top: at(canvas.width / 2, 4) };
            });
            const alpha = await readAlpha();
            expect(alpha.hero).toBeLessThan(40);
            expect(alpha.top).toBeGreaterThan(220);
            expect(await page.getByTestId('cave-torch').count()).toBeGreaterThan(1);
            await expect(page.locator('[data-testid="cave-torch"][data-torch-lit="true"]')).toHaveCount(0);
            await expect(page.locator('[data-node-kind="chest"][data-node-state="ahead"]')).toHaveCount(0);

            const before = await readTile(page);
            await page.keyboard.down('ArrowUp');
            await expect.poll(() => readTile(page), { timeout: 5_000 }).not.toBe(before);
            await page.keyboard.up('ArrowUp');
            await expect.poll(async () => (await readAlpha()).hero, { timeout: 3_000 }).toBeLessThan(40);
            expect(await readFaults(page, '[data-testid="world-shell"]')).toEqual(CLEAN);
        });

        test('길 잃은 광부 곁의 노드를 밟으면 그 횃불이 켜지고 함께 돌아온다', async ({ page }) => {
            const nodeId = await api(page, 'seedLostGuestScenario', 'miner') as number;
            await expect(page.getByTestId('lost-guest')).toBeAttached();
            const torch = page.locator(`[data-testid="cave-torch"][data-torch-node="${nodeId}"]`);
            await expect(torch).toHaveAttribute('data-torch-lit', 'false');
            await page.locator(`[data-node-id="${nodeId}"]`).focus();
            await page.keyboard.press('Enter');
            await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player.townGuests), { timeout: 10_000 }).toEqual(['miner']);
            await expect(page.getByTestId('lost-guest')).toHaveCount(0);
        });

        test('여관에서 한 끼를 고르고, 데려온 광부가 마을에 서 있다', async ({ page }) => {
            await api(page, 'seedLivingTownScenario', true, true);
            await expect(page.getByTestId('town-guest-miner')).toBeVisible();
            await page.getByTestId('town-door-rest').focus();
            await page.keyboard.press('Enter');
            const meal = page.getByTestId('town-meal');
            await expect(meal).toBeInViewport({ ratio: 1, timeout: 10_000 });
            await meal.click();
            const sheet = page.getByTestId('town-meal-sheet');
            await expect(sheet).toBeVisible();
            for (const id of ['tea', 'skewer', 'lantern']) await expect(page.getByTestId(`town-meal-${id}`)).toBeInViewport({ ratio: 1 });
            // 시트는 아래에서 올라온다 — 다 올라온 뒤에 잰다
            await expect.poll(() => readFaults(page, '[data-testid="town-meal-sheet"]'), { timeout: 3_000 }).toEqual(CLEAN);
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0);
            await meal.click();
            await page.getByTestId('town-meal-lantern').click();
            await expect(sheet).toHaveCount(0);
            await expect(meal).toContainText('등불씨 볶음');
            // 새 전투를 끄고 광부도 없으면 여관이 낼 것이 없다
            await api(page, 'seedLivingTownScenario', false, false);
            await expect(meal).toHaveCount(0);
            await expect(page.getByTestId('town-guest-miner')).toHaveCount(0);
        });
    });
}
