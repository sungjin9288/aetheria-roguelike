import { test, expect, type Page } from '@playwright/test';
import { startE2ERun, waitForModeTransition } from './testHelpers';

// 2026-12-30 몬스터 공격 연출(docs/design/overhaul-2026-12/SKILL_MOTION_PLAN.md §7) — 종의 분류가 무대의 효과로 나온다. 분류 · 그림 · 시간의 정본은
// tests/foe-motion-contract.test.js이고, 여기서는 실제 화면에서 적의 반격이 그 효과를 주인공 위에 띄우고 사라지는지만 본다.

const seed = async (page: Page, foe: string, heavyChance: number) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    expect(await page.evaluate(([name, heavy]) => window.__AETHERIA_TEST_API__?.seedStageMatchupScenario?.('전사', name as string, '고요한 숲', 'elite', 9000, { heavyChance: heavy as number }), [foe, heavyChance] as const)).toBe(true);
    await expect(page.getByTestId('combat-stage-hero')).toBeVisible({ timeout: 8_000 });
    await waitForModeTransition(page);
};
const attack = (page: Page) => page.locator('[data-combat-action="attack"]').first().click();

for (const [foe, heavyChance, motion] of [
    ['늑대', 0, 'bite'], ['미라', 0, 'claw'], ['돌 거인', 0, 'smash'], ['리치', 0, 'bolt'], ['레드 드래곤', 1, 'breath'],
] as const) {
    test(`${foe}의 반격은 ${motion} 효과로 주인공에게 닿고 끝나면 사라진다`, async ({ page }) => {
        await seed(page, foe, heavyChance);
        const effect = page.getByTestId('combat-stage-foe-effect');
        await expect(effect).toHaveCount(0);
        await attack(page);
        await expect(effect).toHaveAttribute('data-skill-motion', motion);
        const pieces = effect.locator('.ae-stage-fx');
        const hero = (await page.getByTestId('combat-stage-hero').boundingBox())!;
        await expect.poll(() => pieces.evaluateAll((nodes) => nodes.length > 0 && nodes.every((node) => getComputedStyle(node).opacity === '0' && node.getAnimations().length === 0))).toBe(true);
        const last = (await pieces.last().boundingBox())!;
        expect(last.x).toBeLessThan(hero.x + hero.width);
        expect(last.x + last.width).toBeGreaterThan(hero.x);
    });
}

test('움직임 줄이기에서는 날아오지 않고 닿은 자리의 모습만 잠깐 보인다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seed(page, '리치', 0);
    await attack(page);
    const pieces = page.getByTestId('combat-stage-foe-effect').locator('.ae-stage-fx');
    await expect(pieces.first()).toBeAttached();
    const shown = await pieces.evaluateAll((nodes) => nodes.map((node) => ({ name: getComputedStyle(node).animationName, transform: getComputedStyle(node).transform })));
    for (const piece of shown) expect(piece).toEqual({ name: 'ae-stage-fx-hold', transform: 'none' });
});
