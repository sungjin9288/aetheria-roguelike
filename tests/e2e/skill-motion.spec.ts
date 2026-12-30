import { test, expect, type Page } from '@playwright/test';
import { startE2ERun, waitForModeTransition } from './testHelpers';

// 2026-12-30 기술 연출(docs/design/overhaul-2026-12/SKILL_MOTION_PLAN.md) — 쓴 기술의 분류가 무대의 효과로 나온다. 분류 · 그림 · 시간의 정본은
// tests/skill-motion-*.test.js이고, 여기서는 실제 화면에서 누른 기술이 그 효과를 띄우고 사라지는지만 본다.

const seed = async (page: Page, job: string) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    expect(await page.evaluate((name) => window.__AETHERIA_TEST_API__?.seedStageMatchupScenario?.(name, '늑대', '고요한 숲', 'elite', 9000), job)).toBe(true);
    // Lv20 레인저의 기력은 저격(100)에 모자란다
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatSkillReadinessScenario?.(120))).toBe(true);
    await expect(page.getByTestId('combat-stage-hero')).toBeVisible({ timeout: 8_000 });
    await waitForModeTransition(page);
};
const cast = (page: Page, skill: string) => page.getByTestId('combat-skill-chip').filter({ hasText: skill }).first().click();

for (const [job, skill, motion] of [
    ['전사', '출혈베기', 'slash'], ['레인저', '저격', 'shoot'], ['마법사', '화염구', 'bolt'], ['성직자', '기적의 손길', 'heal'], ['나이트', '도발', 'hex'],
] as const) {
    test(`${job}의 ${skill}은 ${motion} 효과로 보이고 끝나면 사라진다`, async ({ page }) => {
        await seed(page, job);
        const effect = page.getByTestId('combat-stage-effect');
        await expect(effect).toHaveCount(0);
        await cast(page, skill);
        await expect(effect).toHaveAttribute('data-skill-motion', motion);
        const pieces = effect.locator('.ae-stage-fx');
        expect(await pieces.count()).toBeGreaterThan(0);
        await expect.poll(() => pieces.evaluateAll((nodes) => nodes.every((node) => getComputedStyle(node).opacity === '0' && node.getAnimations().length === 0))).toBe(true);
    });
}

test('움직임 줄이기에서는 날아가지 않고 닿은 자리의 모습만 잠깐 보인다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seed(page, '마법사');
    await cast(page, '화염구');
    const pieces = page.getByTestId('combat-stage-effect').locator('.ae-stage-fx');
    await expect(pieces.first()).toBeAttached();
    const shown = await pieces.evaluateAll((nodes) => nodes.map((node) => ({ name: getComputedStyle(node).animationName, transform: getComputedStyle(node).transform })));
    for (const piece of shown) expect(piece).toEqual({ name: 'ae-stage-fx-hold', transform: 'none' });
    await expect(page.getByTestId('combat-stage-hero-sheet')).toHaveAttribute('data-hero-pose', 'ready');
});
