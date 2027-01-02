import { test, expect, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * 2026-12-25 큰 그림 위의 날씨 · 진 엔딩의 배경(docs/design/overhaul-2026-12/WORLD_MOOD_PLAN.md §7).
 * 날씨 층은 그림 칸 안에만 있고 누르기를 받지 않으며 이름 · 시설 · 선택지를 가리지 않는다. 어떤 날씨인지는 단위 시험
 * (`tests/visible-sky-contract.test.js`)이 지킨다 — 여기서는 실제 화면의 자리와 누르기를 본다.
 */
const SIZES = [[375, 667], [390, 844], [430, 932]] as const;

/** 날씨 층이 바로 위 칸을 꽉 채우고 넘치지 않는지, 한가운데를 눌러도 층이 받지 않는지 */
const measureWeather = (page: Page, host: string) => page.getByTestId(host).getByTestId('scene-weather').evaluate((layer) => {
    const own = layer.getBoundingClientRect();
    const box = layer.parentElement!.getBoundingClientRect();
    const hit = document.elementFromPoint(own.x + own.width / 2, own.y + own.height / 2);
    return {
        weather: (layer as HTMLElement).dataset.roadWeather,
        fills: Math.abs(own.width - box.width) <= 4 && Math.abs(own.height - box.height) <= 4,
        blocks: layer.contains(hit),
        hidden: layer.getAttribute('aria-hidden'),
    };
});

for (const [width, height] of SIZES) {
    test(`마을 무대에 그 마을의 날씨가 내리고 층은 누르기를 받지 않는다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await startE2ERun(page);
        expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedTownSkyScenario?.('북부 요새', 0))).toBe(true);
        const stage = page.getByTestId('town-stage');
        await expect(stage.getByTestId('scene-weather')).toBeAttached({ timeout: 8_000 });
        expect(await measureWeather(page, 'town-stage')).toEqual({ weather: 'snow', fills: true, blocks: false, hidden: 'true' });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: `output/playwright/visual-first/town-weather-${width}.png` });
        // 맑은 마을에는 층이 없다.
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedTownSkyScenario?.('시작의 마을', 0));
        await expect(stage.getByTestId('scene-weather')).toHaveCount(0);
    });
}

test('사망 화면의 무대는 쓰러진 자리의 날씨다 — 기록 카드와 같은 하늘', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.());
    await expect(page.getByTestId('run-summary-card')).toBeVisible({ timeout: 8_000 });
    expect(await measureWeather(page, 'run-summary-stage')).toMatchObject({ weather: 'snow', fills: true, blocks: false });
});
