import { expect, test, type Page } from '@playwright/test';
import { readGame } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { setShell } from './worldShellHelpers';

/** 맞춰 막기(2026-12-31, docs/design/overhaul-2026-12/TIMED_GUARD_SPEC.md) — 고요한 숲의 무리와 싸우며 고리를 실제로 맞춘다 */
const VIEWS = [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 430, height: 932 }] as const;

/** 고리가 뜨면 브라우저 안에서 그 시각에 맞춰 누른다 — 밖에서 누르면 시험 도구의 지연이 박자를 흔든다. `offset`이 null이면 누르지 않는다. */
const pressRingAt = (page: Page, offset: number | null) => page.evaluate((delay) => {
    const watcher = new MutationObserver(() => {
        const ring = document.querySelector<HTMLElement>('[data-testid="timed-guard-ring"]');
        if (!ring) return;
        watcher.disconnect();
        if (delay === null) return;
        window.setTimeout(() => document.querySelector('[data-testid="timed-guard-surface"]')
            ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })), Number(ring.dataset.leadMs) + delay);
    });
    watcher.observe(document.body, { childList: true, subtree: true });
}, offset);

const enterPack = async (page: Page) => {
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedForestSliceScenario?.('pack'))).toBe(true);
    await setShell(page, true);
    const node = page.locator('[data-node-kind="wild"][data-node-state="next"]').first();
    await expect(node).toBeVisible();
    const box = (await node.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByTestId('combat-action-guard')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1_100);
};
/** 적이 치는 예고(공격 · 강타)가 될 때까지 친다 */
const waitForStrike = async (page: Page) => {
    for (let turn = 0; turn < 8; turn += 1) {
        if (/공격|강타/u.test(await page.getByTestId('enemy-intent').innerText())) return;
        await page.getByTestId('combat-action-attack').click();
        await page.waitForTimeout(700);
    }
};
const hp = async (page: Page) => (await readGame(page)).player.hp as number;

for (const view of VIEWS) {
    test(`${view.width}×${view.height}: 고리가 뜨고, 닫히는 순간 누르면 쳐 내고, 누르지 않으면 보통 막기다`, async ({ page }) => {
        await page.setViewportSize(view);
        await startE2ERun(page);
        await enterPack(page);

        await waitForStrike(page);
        const before = await hp(page);
        await pressRingAt(page, 0);
        await page.getByTestId('combat-action-guard').click();
        const ring = page.getByTestId('timed-guard-ring');
        await expect(ring).toBeVisible();
        await page.waitForTimeout(250);
        await page.screenshot({ path: test.info().outputPath('ring.png') });
        const hint = (await page.locator('.ae-timed-ring-hint').boundingBox())!;
        expect(hint.x).toBeGreaterThanOrEqual(0);
        expect(hint.x + hint.width).toBeLessThanOrEqual(view.width);
        await expect(page.locator('[data-slice-callout="timed"]')).toHaveText(/쳐 냄|비껴 냄/u, { timeout: 2_000 });
        const deflected = await page.locator('[data-slice-callout="timed"]').innerText();
        await page.screenshot({ path: test.info().outputPath('result.png') });
        await expect(ring).toHaveCount(0);
        if (deflected.includes('쳐 냄')) expect(await hp(page)).toBe(before);

        await page.waitForTimeout(900);
        await page.getByTestId('combat-action-attack').click();
        await page.waitForTimeout(700);
        await waitForStrike(page);
        const again = await hp(page);
        await page.getByTestId('combat-action-guard').click();
        await expect(ring).toBeVisible();
        await expect(ring).toHaveCount(0, { timeout: 2_000 });
        await expect(page.locator('[data-slice-callout="timed"]')).toHaveCount(0);
        expect(await hp(page)).toBeLessThan(again);
    });
}

test('움직임 줄이기면 고리 없이 바로 막는다', async ({ page }) => {
    await page.setViewportSize(VIEWS[1]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await startE2ERun(page);
    await enterPack(page);
    await waitForStrike(page);
    const before = await hp(page);
    await page.getByTestId('combat-action-guard').click();
    await expect(page.getByTestId('timed-guard-ring')).toHaveCount(0);
    await expect.poll(() => hp(page)).toBeLessThan(before);
});
