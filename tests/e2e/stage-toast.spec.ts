import { test, expect, type Page } from '@playwright/test';
import { exploreOnce, settleFieldInterruption, startE2ERun } from './testHelpers';

/**
 * 2026-12 글 흔적 걷어내기 V1 — 무대 알림층. 새 여정의 첫 승리는 칭호 · 업적을 함께 얻는다 —
 * 기록 줄이 아니라 무대 위 표식(아이콘 + 종류 + 이름)이 뜨고, 세 폭에서 화면 밖으로 넘치지 않으며 글자는 11px 이상이다.
 */
const WIDTHS = [375, 390, 430] as const;

const waitForFirstWinToast = async (page: Page) => {
    const toast = page.locator('[data-testid="stage-toast"][data-stage-toast="achievement"]');
    for (let attempt = 0; attempt < 12; attempt += 1) {
        if (await toast.first().isVisible().catch(() => false)) return toast.first();
        if (await page.getByTestId('combat-action-attack').isVisible().catch(() => false)) {
            await page.getByTestId('combat-action-attack').click({ timeout: 1_000 }).catch(() => undefined);
            await page.waitForTimeout(250);
            continue;
        }
        await settleFieldInterruption(page).catch(() => undefined);
        if (await toast.first().isVisible().catch(() => false)) return toast.first();
        await exploreOnce(page).catch(() => undefined);
    }
    await expect(toast.first()).toBeVisible({ timeout: 5_000 });
    return toast.first();
};

for (const width of WIDTHS) {
    test(`첫 승리의 칭호 · 업적은 무대 위 표식이다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await startE2ERun(page);
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.sendCommand?.('이동 고요한 숲'));

        const toast = await waitForFirstWinToast(page);
        await expect(toast).toContainText('업적 달성');

        const metrics = await toast.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const sizes = [...element.querySelectorAll('*')]
                .filter((node) => (node.textContent ?? '').trim().length > 0 && node.children.length === 0)
                .map((node) => parseFloat(getComputedStyle(node).fontSize));
            return { left: box.left, right: box.right, viewport: window.innerWidth, minFont: Math.min(...sizes) };
        });
        expect(metrics.left).toBeGreaterThanOrEqual(0);
        expect(metrics.right).toBeLessThanOrEqual(metrics.viewport);
        expect(metrics.minFont).toBeGreaterThanOrEqual(11);
    });
}
