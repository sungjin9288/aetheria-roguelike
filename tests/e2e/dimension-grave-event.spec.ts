import { test, expect, type Page } from '@playwright/test';
import { SIZES } from './fieldRoadHelpers';
import { startE2ERun, expectExploreReady, exploreOnce } from './testHelpers';
import { setShell } from './worldShellHelpers';

/**
 * E2E: 다른 차원의 묘비 — 싸우지 않고 기도로 받는다(2026-12-30 소유자 결정).
 *
 * 시드: seedDimensionGraveScenario(묶음) — 풀에 다른 플레이어의 묘비 하나(유품 수치는 위조)를 넣고, 기도하면 그 묶음이 나오게 묘비를 고른다.
 * 탐험 시드 1은 모닥불을 비껴가고(0.627) 묘비 확률 안(0.003)이다. 판정의 정본은 tests/dimension-grave-event-contract.test.js이고,
 * 여기서는 화면 경로를 본다: 탐험 → 묘비 카드 → 기도 → 무릎 꿇는 모습 → 얻은 것이 머리 위로 → 다시 걷기.
 */

const TRIGGER_SEED = 1;
type Tier = 'gold' | 'supplies' | 'gear' | 'fineGear';

const meetGrave = async (page: Page, tier: Tier) => {
    await expectExploreReady(page, 8_000);
    const seed = await page.evaluate((value) => window.__AETHERIA_TEST_API__?.seedDimensionGraveScenario?.(value), tier);
    if (!seed) throw new Error('묘비를 놓지 못했다');
    await page.evaluate((value) => window.__AETHERIA_TEST_API__?.armNextExploreSeed?.(value), TRIGGER_SEED);
    await exploreOnce(page);
    await expect(page.getByTestId('event-choice-0')).toContainText('기도', { timeout: 8_000 });
    return seed;
};
const readGrave = (page: Page, itemName: string) => page.evaluate((name) => window.__AETHERIA_TEST_API__!.getDimensionGraveSnapshot(name), itemName);

test('옛 화면: 묘비 카드는 실제 확률을 말하고, 기도하면 싸움 없이 골드를 한 번 받는다', async ({ page }) => {
    await startE2ERun(page);
    await page.getByTestId('control-town-primary').getByRole('button').first().click();
    const seed = await meetGrave(page, 'gold');
    const panel = page.getByTestId('event-panel');
    await expect(panel).toContainText(seed.playerName);
    await expect(panel).not.toContainText(seed.itemName);
    for (const chance of ['골드 70%', '재료와 소모품 25%', '장비 4%', '고급 장비 1%']) await expect(page.getByTestId('event-choice-0')).toContainText(chance);
    await expect(page.getByTestId('event-choice-1')).toContainText('지나친다');
    await expect(page.getByTestId('event-choice-2')).toHaveCount(0);

    const before = await readGrave(page, seed.itemName);
    await page.getByTestId('event-choice-0').dblclick();
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('world-pickup')).toHaveAttribute('data-pickup-kind', 'prayer');
    const after = await readGrave(page, seed.itemName);
    expect(after.gold).toBeGreaterThan(before.gold);
    expect(after).toMatchObject({ prayers: 1, metToday: 1, metUids: [seed.uid], rewardVals: [] });
    const game = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));
    expect(game.gameState).toBe('idle');
    expect(game.enemy ?? null).toBeNull();
});

for (const size of [SIZES[0], SIZES[2], SIZES[3]]) {
    test(`넓은 지도 화면 · ${size.label}: 묘비를 향해 무릎을 꿇고, 유품은 카탈로그 수치로 받는다`, async ({ page }) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        await startE2ERun(page);
        await page.getByTestId('control-town-primary').getByRole('button').first().click();
        const seed = await meetGrave(page, 'gear');
        expect(seed.forgedVal).not.toBe(seed.catalogVal);
        await setShell(page, true);
        await expect(page.getByTestId('world-event-actor')).toHaveAttribute('data-actor', 'gravestone');
        const stone = await page.getByTestId('world-event-actor').boundingBox();

        await page.getByTestId('event-choice-0').click();
        const hero = page.getByTestId('field-road-hero');
        await expect(hero).toHaveClass(/is-praying/);
        // 묘비는 기도하는 동안 그 자리에 있다
        const kept = await page.getByTestId('world-event-actor').boundingBox();
        expect(Math.abs(kept!.x - stone!.x)).toBeLessThan(2);
        const heroBox = await hero.boundingBox();
        const facing = await hero.getAttribute('data-hero-facing');
        expect(facing).toBe(Math.abs(kept!.x - heroBox!.x) < 8 ? 'up' : kept!.x > heroBox!.x ? 'right' : 'left');

        await expect(page.getByTestId('world-pickup-lines')).toContainText(seed.itemName);
        const lines = await page.getByTestId('world-pickup-lines').boundingBox();
        expect(lines!.x).toBeGreaterThanOrEqual(0);
        expect(lines!.x + lines!.width).toBeLessThanOrEqual(size.width);
        await expect(page.getByTestId('world-pickup-status')).toContainText('기도');
        expect((await readGrave(page, seed.itemName)).rewardVals).toEqual([seed.catalogVal]);
        // 끝나면 묘비가 사라지고 다시 걸을 수 있다
        await expect(page.getByTestId('world-event-actor')).toHaveCount(0, { timeout: 5_000 });
        await expect(hero).not.toHaveClass(/is-praying/);
    });
}
