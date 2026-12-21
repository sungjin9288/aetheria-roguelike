import { test, expect } from '@playwright/test';
import { startE2ERun, exploreOnce } from './testHelpers';

/**
 * 2026-12 글 흔적 걷어내기 V3 — 마을 이야기 카드.
 * 임무를 받아 이야기 줄이 와도 마을 무대는 비켜서지 않는다: 단서 + 장 본문은 무대 위 카드가 보이고, 시설 배지(입구)는 그대로다.
 * 카드가 든 줄은 아래 띠에서 빠지고(띠가 자라 무대를 밀지 않는다), 닫으면 그림 창 · 주인공이 돌아온다.
 * 무대가 접히는 짧은 화면(375 × 667)은 이전 규칙 그대로 띠가 이야기를 보인다 — V2가 다룬다.
 */
for (const [width, height] of [[390, 844], [430, 932]] as const) {
    test(`임무 수령 뒤에도 마을 무대가 남고 이야기는 무대 위 카드다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        await page.getByTestId('control-expedition-start').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextExploreSeed?.(8));
        await exploreOnce(page);
        await page.getByTestId('control-move').click();
        await page.getByTestId('control-route-option-시작의 마을').click();
        await page.getByTestId('expedition-debrief-close-icon').click();
        await page.getByTestId('control-claim-quest-reward').click();

        const stage = page.getByTestId('town-stage');
        const card = page.getByTestId('town-story-card');
        await expect(stage).toBeVisible();
        await expect(card).toBeVisible();
        await expect(card).toBeInViewport({ ratio: 1 });
        await expect(card.locator('[data-story-line-type="story"]')).toContainText('마법전쟁이 남긴 변이');
        await expect(page.getByTestId('town-story-card-close')).toBeInViewport({ ratio: 1 });
        // 시설 입구는 카드 아래 그대로다.
        await expect(page.getByTestId('town-stage-facilities').getByTestId('control-market')).toBeInViewport({ ratio: 1 });
        // 카드가 든 이야기 줄은 아래 띠에 다시 보이지 않는다.
        // 2026-12 V2: 띠에는 기록 줄이 없다.
        await expect(page.getByTestId('terminal-panel').locator('[data-log-type]')).toHaveCount(0);

        const metrics = await card.evaluate((node) => ({
            minFont: Math.min(...[...node.querySelectorAll('h3, p')].map((el) => parseFloat(getComputedStyle(el).fontSize))),
            overflowX: node.scrollWidth - node.clientWidth,
        }));
        expect(metrics.minFont).toBeGreaterThanOrEqual(11);
        expect(metrics.overflowX).toBeLessThanOrEqual(0);

        await page.getByTestId('town-story-card-close').click();
        await expect(card).toBeHidden();
        await expect(stage).toBeVisible();
        await expect(page.getByTestId('town-stage').locator('.ae-town-stage-hero')).toBeVisible();
    });
}
