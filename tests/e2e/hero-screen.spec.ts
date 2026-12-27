import { test, expect, type Page } from '@playwright/test';
import { HERO_GROUPS } from '../../src/utils/heroScreen';
import { SIZES } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { setShell } from './worldShellHelpers';

/**
 * E2E: 영웅 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.7) — 넓은 지도 화면에서 가방 · 초상이 여는 모험 기록이다. 실제 화면으로만 알 수 있는
 * 것을 잰다: 다섯 묶음이 한 줄에 다 보이는가 · 열한 탭의 내용이 하나도 빠지지 않는가 · 주인공이 늘 보이는가 · 44px · 11px · 가로 넘침 · 지도의 이동 단추가 보이는가.
 */
const VIEWS = [SIZES[0], SIZES[2], SIZES[3]];
/** 탭마다 그 내용이 떴다는 표시 */
const CONTENT: Readonly<Record<string, string>> = {
    inventory: '[data-testid="inventory-view-toggle"], [data-testid^="inventory"]', equipment: '[data-testid="equipment-panel"]', skills: '[data-testid^="skill"]', stats: '[data-testid^="stats"]',
    quest: '[data-testid^="quest"]', achievements: '[data-testid^="achievement"]', codex: '[data-testid^="codex"]', pass: '[data-testid^="season"]', graves: '[data-testid^="grave"]', system: '[data-testid="system-reset-section"]',
};

const readScreen = (page: Page) => page.evaluate(() => {
    const screen = document.querySelector('[data-testid="mobile-archive-console"]')!;
    const shown = (element: Element) => { const rect = element.getBoundingClientRect(); return rect.width > 1 && rect.height > 1; };
    const small = Array.from(screen.querySelectorAll('button')).filter(shown).flatMap((button) => {
        const { width, height } = button.getBoundingClientRect();
        return width < 43.5 || height < 43.5 ? [`${button.dataset.testid ?? button.textContent} ${Math.round(width)}×${Math.round(height)}`] : [];
    });
    const tiny = Array.from(screen.querySelectorAll('*')).filter((element) => (
        shown(element) && Array.from(element.childNodes).some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())
    )).flatMap((element) => (parseFloat(getComputedStyle(element).fontSize) < 11 ? [element.textContent ?? ''] : []));
    return { small, tiny, overflowX: document.documentElement.scrollWidth - innerWidth };
});

for (const size of VIEWS) {
    test.describe(`영웅 화면 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('다섯 묶음이 한 줄에 다 보이고, 묶음마다 제 탭의 내용이 뜨며, 주인공은 늘 위에 서 있다', async ({ page }) => {
            await page.locator('[data-world-command="bag"]').click();
            await expect(page.getByTestId('hero-stage')).toBeVisible();
            await expect(page.getByTestId('persistent-status-bar')).toHaveCount(0);
            await expect(page.locator('[data-testid^="hero-group-"]')).toHaveCount(HERO_GROUPS.length);
            for (const { id, tabs } of HERO_GROUPS) {
                await page.getByTestId(`hero-group-${id}`).click();
                await expect(page.getByTestId(`hero-group-${id}`)).toBeInViewport({ ratio: 1 });
                for (const tab of tabs) {
                    if (tabs.length > 1) await page.getByTestId(`archive-tab-${tab}`).click();
                    await expect(page.getByTestId('mobile-archive-console-content').locator(CONTENT[tab]!).first(), tab).toBeVisible();
                    await expect(page.getByTestId('hero-stage-figure'), tab).toBeInViewport({ ratio: 1 });
                    expect(await readScreen(page), tab).toEqual({ small: [], tiny: [], overflowX: 0 });
                }
            }
        });

        test('묶음은 마지막에 본 갈래를 기억하고, 닫으면 서 있던 자리로 돌아온다', async ({ page }) => {
            await page.locator('[data-world-command="bag"]').click();
            await page.getByTestId('hero-slot-weapon').click();
            await expect(page.getByTestId('equipment-panel')).toBeVisible();
            await expect(page.getByTestId('equipment-character-preview')).toHaveCount(0);
            await page.getByTestId('hero-group-codex').click();
            await page.getByTestId('hero-group-gear').click();
            await expect(page.getByTestId('equipment-panel')).toBeVisible();
            await page.getByTestId('mobile-console-return-log').click();
            await expect(page.getByTestId('world-shell')).toBeVisible();
        });

        test('세계 지도는 무대 없이 뜨고, 누른 지역의 이름 · 이동 단추가 스크롤 없이 보인다', async ({ page }) => {
            await page.locator('[data-world-command="map"]').click();
            await page.getByTestId('control-map-open').click();
            await expect(page.getByTestId('world-region-map')).toBeVisible();
            await expect(page.getByTestId('hero-stage')).toHaveCount(0);
            await page.locator('[data-place="고요한 숲"]').click();
            await expect(page.getByTestId('map-move-selected')).toBeInViewport({ ratio: 1 });
            await expect(page.getByTestId('map-move-selected')).toBeEnabled();
            expect(await readScreen(page)).toEqual({ small: [], tiny: [], overflowX: 0 });
        });
    });
}
