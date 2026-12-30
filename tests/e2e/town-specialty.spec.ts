import { expect, test, type Page } from '@playwright/test';
import { TOWN_GUESTS, TOWN_MEALS, TOWN_MEAL_IDS, type TownGuestId, type TownMealId } from '../../src/data/townLife';
import { SIZES } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, readFaults, setShell } from './worldShellHelpers';

/** 마을 다섯의 특기와 데려올 사람(2026-12-31, docs/design/overhaul-2026-12/LIVING_LOOP_SPEC.md §6) */
const api = (page: Page, name: string, ...args: unknown[]) => page.evaluate(
    ([key, list]) => (window.__AETHERIA_TEST_API__ as unknown as Record<string, (...rest: unknown[]) => unknown>)[key as string](...(list as unknown[])),
    [name, args] as const,
);
const readGuests = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player.townGuests);
const SPECIALTIES = TOWN_MEAL_IDS.filter((id) => TOWN_MEALS[id].town);

const openInn = async (page: Page) => {
    await page.getByTestId('town-door-rest').focus();
    await page.keyboard.press('Enter');
    const meal = page.getByTestId('town-meal');
    await expect(meal).toBeInViewport({ ratio: 1, timeout: 10_000 });
    await meal.click();
    await expect(page.getByTestId('town-meal-sheet')).toBeVisible();
    return meal;
};

test.describe('마을의 특기와 데려온 사람', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        await setShell(page, true);
    });

    for (const id of SPECIALTIES) {
        const { town, guest, name } = TOWN_MEALS[id as TownMealId];
        test(`${town} — ${name}, 데려온 사람, 길 잃은 자리`, async ({ page }) => {
            const guestId = guest as TownGuestId;
            await api(page, 'seedTownSpecialtyScenario', town, []);
            await expect(page.getByTestId(`town-guest-${guestId}`)).toHaveCount(0);
            const meal = await openInn(page);
            const card = page.getByTestId(`town-meal-${id}`);
            await expect.poll(() => readFaults(page, '[data-testid="town-meal-sheet"]'), { timeout: 3_000 }).toEqual(CLEAN);
            await page.screenshot({ path: test.info().outputPath(`${id}-sheet.png`) });
            await card.click();
            await expect(meal).toContainText(name);

            await api(page, 'seedTownSpecialtyScenario', town, [guestId]);
            await expect(page.getByTestId(`town-guest-${guestId}`)).toBeVisible();
            await page.screenshot({ path: test.info().outputPath(`${id}-town.png`) });

            const nodeId = await api(page, 'seedLostGuestScenario', guestId) as number;
            const lost = page.getByTestId('lost-guest');
            await expect(lost).toHaveAttribute('data-guest', guestId);
            await expect(lost).toBeInViewport();
            await page.screenshot({ path: test.info().outputPath(`${id}-lost.png`) });
            await page.locator(`[data-node-id="${nodeId}"]`).focus();
            await page.keyboard.press('Enter');
            await expect.poll(() => readGuests(page), { timeout: 10_000 }).toEqual([guestId]);
            await expect(lost).toHaveCount(0);
            expect(TOWN_GUESTS[guestId].home).toBe(town);
        });
    }
});

test('어둠의 동굴도 굴이다 — 어둡고, 횃불대가 서 있고, 어둠 속의 상자를 말하지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await setShell(page, true);
    await api(page, 'seedHeroScreenScenario', '어둠의 동굴', 2, 0);
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-biome', 'cave');
    await expect(page.getByTestId('cave-dark')).toBeVisible();
    expect(await page.getByTestId('cave-torch').count()).toBeGreaterThan(1);
    await expect(page.locator('[data-node-kind="chest"][data-node-state="ahead"]')).toHaveCount(0);
    expect(await readFaults(page, '[data-testid="world-shell"]')).toEqual(CLEAN);
    await page.screenshot({ path: test.info().outputPath('cave.png') });
});

for (const size of SIZES) {
    test(`한 끼가 모두 모인 차림표 · ${size.width}×${size.height}`, async ({ page }) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        await startE2ERun(page);
        await setShell(page, true);
        await api(page, 'seedTownSpecialtyScenario', '시작의 마을', Object.keys(TOWN_GUESTS));
        await openInn(page);
        for (const id of TOWN_MEAL_IDS) {
            const card = page.getByTestId(`town-meal-${id}`);
            await card.evaluate((node) => node.scrollIntoView({ block: 'center' }));
            await expect(card).toBeInViewport({ ratio: 1 });
            // 카드를 넘기는 동안에도 닫는 단추가 그 자리에 있다
            await expect(page.getByTestId('town-meal-close')).toBeInViewport({ ratio: 1 });
        }
        await expect.poll(() => readFaults(page, '[data-testid="town-meal-sheet"]'), { timeout: 3_000 }).toEqual(CLEAN);
        await page.screenshot({ path: test.info().outputPath('menu.png') });
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('town-meal-sheet')).toHaveCount(0);
    });
}
