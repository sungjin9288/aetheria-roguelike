import { expect, test, type Locator, type Page } from '@playwright/test';
import { assignFirstQuickSlot, openTownFacilities, startE2ERun, townFacilityEntry, waitForModeTransition } from './testHelpers';

/**
 * E2E: 마을 시설 에테르 유리(2026-10 wave 3) — 임무 게시판 · 제작소 · 교환소 · 거울.
 * 렌더 계약(tests/town-facilities-design.test.js)이 단추 위계를 잡고, 여기서는 실제 화면의 크기 · 배치를 잰다.
 *   - 금빛 주 행동은 화면마다 하나, 조작은 44px, 가로 넘침 없음(375 · 430)
 *   - 교환소 · 거울은 1024px 이상에서 가운데 시트(폭 ≤ 640, 둥근 모서리), 휴대폰에서는 한 화면 가득
 *   - 펼친 마을 시설의 단추는 홈 표시줄(아래 안전 영역) 위에 있다
 */

const measurePanel = (panel: Locator) => panel.evaluate((root) => {
    const buttons = [...root.querySelectorAll<HTMLElement>('button')].filter((node) => node.offsetParent !== null);
    const leaves = [...root.querySelectorAll<HTMLElement>('*')]
        .filter((node) => node.children.length === 0 && (node.textContent || '').trim() && node.offsetParent !== null);
    return {
        primaryCount: root.querySelectorAll('[data-variant="primary"]').length,
        minButtonHeight: Math.min(...buttons.map((node) => node.getBoundingClientRect().height)),
        minFont: Math.min(...leaves.map((node) => parseFloat(getComputedStyle(node).fontSize))),
        horizontalOverflow: root.scrollWidth - root.clientWidth,
        pageWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
    };
});

const expectTidyPanel = async (panel: Locator, maxPrimary = 1) => {
    const metrics = await measurePanel(panel);
    expect(metrics.primaryCount).toBeLessThanOrEqual(maxPrimary);
    // 2026-10-26: 변형이 끝난 단추도 43.9999px로 잴 때가 있다(부동소수점) — 1/100px 아래 차이는 44px다.
    expect(metrics.minButtonHeight).toBeGreaterThanOrEqual(43.99);
    expect(metrics.minFont).toBeGreaterThanOrEqual(11);
    expect(metrics.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(metrics.pageWidth).toBeLessThanOrEqual(metrics.viewportWidth);
    return metrics;
};

const sheetGeometry = (page: Page, testId: string) => page.getByTestId(testId).evaluate((section) => {
    const rect = section.getBoundingClientRect();
    return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        radius: parseFloat(getComputedStyle(section).borderTopLeftRadius),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
    };
});

for (const width of [375, 430]) {
    test.describe(`마을 시설 유리 · ${width}px`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width, height: 844 });
            await startE2ERun(page);
        });

        test('임무 게시판: 금빛 주 행동은 첫 추천 임무 하나 · 임무 카드는 호박빛 유리', async ({ page }) => {
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario?.());
            await page.getByTestId('control-quests').click();
            const panel = page.getByTestId('quest-board-panel');
            await expect(panel).toBeVisible({ timeout: 8_000 });

            const metrics = await expectTidyPanel(panel);
            expect(metrics.primaryCount).toBe(1);
            await expect(page.getByTestId('quest-board-start-operation').first()).toHaveAttribute('data-variant', 'primary');
            await expect(page.getByTestId('quest-decision-row').first()).toHaveClass(/\bae-town-mission\b/);
        });

        test('제작소: 제작 방식 전환은 눌림 상태가 바뀌는 44px 단추다', async ({ page }) => {
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedBagCraftingScenario?.());
            const panel = page.getByTestId('crafting-panel');
            await expect(panel).toBeVisible({ timeout: 8_000 });
            await expect(page.getByTestId('crafting-mode-craft')).toHaveAttribute('aria-pressed', 'true');
            await expectTidyPanel(panel, 0);

            await page.getByTestId('crafting-mode-synth').click();
            await expect(page.getByTestId('crafting-mode-synth')).toHaveAttribute('aria-pressed', 'true');
            await expect(page.getByTestId('crafting-mode-craft')).toHaveAttribute('aria-pressed', 'false');
            await expect(page.getByTestId('crafting-synthesize-action')).toHaveAttribute('data-variant', 'primary');
            await expectTidyPanel(panel, 1);

            await page.getByTestId('crafting-mode-bag').click();
            await expect(page.getByTestId('bag-craft-action')).toHaveAttribute('data-variant', 'glass');
            await expectTidyPanel(panel, 0);
        });
    });
}

test.describe('교환소 · 거울 시트', () => {
    for (const { label, seed, opener, sheet } of [
        // 소유자 결정 2026-10-26 D2: 둘 다 마을 시설에서 연다(설정 탭의 '장기 성장' 칸은 없앴다).
        { label: '교환소', seed: 'crystal', opener: 'control-crystal-exchange', sheet: 'premium-shop' },
        { label: '거울', seed: 'mirror', opener: 'control-mirror', sheet: 'mirror-panel' },
    ]) {
        test(`${label}: 1280px에서는 가운데 뜬 시트, 390px에서는 한 화면 가득`, async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 844 });
            await startE2ERun(page);
            await page.evaluate((kind) => (kind === 'crystal'
                ? window.__AETHERIA_TEST_API__?.seedCrystalExchangeScenario?.(80)
                : window.__AETHERIA_TEST_API__?.seedMirrorJourneyScenario?.()), seed);
            await openTownFacilities(page);
            await expect(page.getByTestId(opener)).toBeVisible({ timeout: 8_000 });
            await page.getByTestId(opener).click();
            await expect(page.getByTestId(sheet)).toBeVisible();

            const phone = await sheetGeometry(page, sheet);
            expect(phone.top).toBe(0);
            expect(phone.bottom).toBeGreaterThanOrEqual(843);
            expect(phone.radius).toBe(0);
            await expectTidyPanel(page.getByTestId(sheet));

            await page.setViewportSize({ width: 1280, height: 800 });
            // CSS가 먼저 시트를 가운데로 옮기고, 곧이어 데스크톱 배치로 바뀌며 시트가 새로 만들어진다.
            // 그 사이에 재면 사라진 시트를 읽어 자리가 모두 0이다 — 새 배치가 선 뒤에 한 번만 잰다.
            await expect(page.getByTestId('desktop-game-layout')).toBeVisible();
            await expect(page.getByTestId(sheet)).toBeVisible();
            const desk = await sheetGeometry(page, sheet);
            expect(desk.width).toBeLessThanOrEqual(640);
            expect(Math.abs((desk.left + desk.right) / 2 - desk.viewportWidth / 2)).toBeLessThanOrEqual(2);
            expect(desk.top).toBeGreaterThanOrEqual(16);
            expect(desk.bottom).toBeLessThanOrEqual(desk.viewportHeight - 16);
            expect(desk.radius, '돌판은 각지다(2026-12-28 L2)').toBe(0);
        });
    }
});

// 2026-10-26 iPhone 수용(시뮬레이터 iPhone 17 Pro): 마을 시설을 펼치면 기록 창 최소 높이(240)와 조작판이 화면을 넘쳐
//   마지막 줄(제작 · 에테르 거울)이 홈 표시줄 위에 걸렸다. Chromium에는 안전 영역이 없으므로 기기 값을 변수로 넣어 잰다.
test.describe('펼친 마을 시설 · 안전 영역', () => {
    for (const device of [
        { label: 'iPhone mini', width: 375, height: 812, top: 50, bottom: 34 },
        { label: 'iPhone Pro', width: 402, height: 874, top: 62, bottom: 34 },
        { label: 'iPhone Pro Max', width: 430, height: 932, top: 62, bottom: 34 },
    ]) {
        test(`${device.label}: 마지막 줄 단추가 홈 표시줄 위에 있고 화면이 넘치지 않는다`, async ({ page }) => {
            await page.setViewportSize({ width: device.width, height: device.height });
            await startE2ERun(page);
            await page.evaluate(({ top, bottom }) => {
                document.documentElement.style.setProperty('--aether-safe-area-top', `${top}px`);
                document.documentElement.style.setProperty('--aether-safe-area-bottom', `${bottom}px`);
            }, device);
            await expect(page.getByTestId('control-town-daily')).toBeVisible();
            await openTownFacilities(page);
            await waitForModeTransition(page);
            // 2026-11 고도화 E2: 오늘의 임무 줄은 원정 준비 카드 머리 줄에 겹쳐 있어 높이를 쓰지 않는다 — 펼친 동안에도 남는다.
            await expect(page.getByTestId('control-town-daily')).toBeVisible();

            const geometry = await townFacilityEntry(page).evaluate((grid) => {
                const shell = document.querySelector<HTMLElement>('[data-app-shell]')!;
                return {
                    lastButtonBottom: Math.max(...[...grid.querySelectorAll('button')].map((button) => button.getBoundingClientRect().bottom)),
                    shellOverflow: shell.scrollHeight - shell.clientHeight,
                };
            });
            expect(geometry.lastButtonBottom).toBeLessThanOrEqual(device.height - device.bottom);
            expect(geometry.shellOverflow).toBeLessThanOrEqual(0);
        });
    }
});

// 2026-12 살아 있는 마을(컨셉 E): 시설은 마을 무대 위의 배지 줄이다 — 조작판의 접히는 묶음은 무대가 없거나 접혔을 때만 나온다.
test.describe('살아 있는 마을 · 시설 배지', () => {
    for (const size of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 430, height: 932 }]) {
        test(`${size.width}x${size.height}: 배지가 무대 안에 한 줄이고 44px · 11px이며, 누르면 그 시설이 열린다`, async ({ page }) => {
            await page.setViewportSize(size);
            await startE2ERun(page);
            await waitForModeTransition(page);
            const stage = page.getByTestId('town-stage');
            const strip = page.getByTestId('town-stage-facilities');
            await expect(strip.locator('button').first()).toBeVisible({ timeout: 8_000 });
            await expect(page.getByTestId('control-town-facilities')).toHaveCount(0);

            const metrics = await strip.evaluate((node) => {
                const stageBox = node.closest('[data-testid="town-stage"]')!.getBoundingClientRect();
                const badges = [...node.querySelectorAll<HTMLElement>('button')].map((button) => {
                    const box = button.getBoundingClientRect();
                    const label = button.querySelector<HTMLElement>('.ae-town-badge-label')!;
                    return {
                        top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height, width: box.width,
                        font: parseFloat(getComputedStyle(label).fontSize),
                        clipped: label.scrollWidth > label.clientWidth + 1,
                    };
                });
                return { stage: { top: stageBox.top, bottom: stageBox.bottom, left: stageBox.left, right: stageBox.right }, badges };
            });
            expect(metrics.badges.length).toBeGreaterThanOrEqual(5);
            for (const badge of metrics.badges) {
                expect(badge.height).toBeGreaterThanOrEqual(44);
                expect(badge.width).toBeGreaterThanOrEqual(44);
                expect(badge.font).toBeGreaterThanOrEqual(11);
                expect(badge.clipped).toBe(false);
                expect(badge.top).toBeGreaterThanOrEqual(metrics.stage.top);
                expect(badge.bottom).toBeLessThanOrEqual(metrics.stage.bottom + 0.5);
                expect(badge.left).toBeGreaterThanOrEqual(metrics.stage.left);
                expect(badge.right).toBeLessThanOrEqual(metrics.stage.right + 0.5);
            }
            expect(new Set(metrics.badges.map((badge) => Math.round(badge.top))).size, '배지는 한 줄이다').toBe(1);

            await stage.getByTestId('control-market').click();
            await expect(page.getByTestId('shop-panel')).toBeVisible({ timeout: 8_000 });
        });
    }

    // '지난 소식' 단추는 무대 위에 겹쳐 선다 — 낮은 화면에서 마지막 배지(에테르 교환소)를 덮은 적이 있다.
    for (const quickSlot of [false, true]) {
        test(`낮은 화면에서도 '지난 소식' 단추가 시설 배지를 덮지 않는다 (빠른 칸 ${quickSlot ? '있음' : '없음'})`, async ({ page }) => {
            await page.setViewportSize({ width: 375, height: 844 });
            await startE2ERun(page, { openStatusConsole: quickSlot });
            if (quickSlot) {
                await page.locator('[data-testid$="-tab-inventory"]').first().click();
                await assignFirstQuickSlot(page);
                await page.getByRole('button', { name: '닫기', exact: true }).click();
            }
            let measured = 0;
            for (const height of [480, 500, 520, 530, 540, 550, 560, 570, 580, 590, 600, 620, 640, 667, 740, 844]) {
                await page.setViewportSize({ width: 375, height });
                await waitForModeTransition(page);
                await expect(page.getByTestId('log-sheet-open')).toBeVisible();
                const result = await page.evaluate(() => {
                    const open = document.querySelector('[data-testid="log-sheet-open"]')!.getBoundingClientRect();
                    const badges = [...document.querySelectorAll('[data-testid="town-stage-facilities"] button')]
                        .filter((node) => node.getClientRects().length > 0)
                        .map((node) => node.getBoundingClientRect());
                    return {
                        badges: badges.length,
                        overlapping: badges.filter((box) => box.left < open.right && box.right > open.left && box.top < open.bottom && box.bottom > open.top).length,
                    };
                });
                measured += result.badges;
                expect(result.overlapping, `${height}px`).toBe(0);
            }
            expect(measured).toBeGreaterThan(0);
        });
    }

    // 무대가 배지 자리를 그린 뒤에 알리던 동안, 마을로 돌아올 때마다 묶음이 한 번 그려졌다가 배지로 바뀌었다(칸 높이도 그때 튀었다).
    test('기록 · 상점에서 마을로 돌아와도 묶음이 스치지 않고 곧바로 배지다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        const badges = page.getByTestId('town-stage-facilities');
        await expect(badges.getByTestId('control-market')).toBeVisible({ timeout: 8_000 });
        await page.evaluate(() => {
            const seen = { drawer: 0, badges: 0 };
            (window as unknown as { __townEntries: typeof seen }).__townEntries = seen;
            new MutationObserver(() => {
                if (document.querySelector('[data-testid="control-town-facilities"]')) seen.drawer += 1;
                if (document.querySelector('[data-testid="town-stage-facilities"]:not(:empty)')) seen.badges += 1;
            }).observe(document.body, { childList: true, subtree: true });
        });
        for (let i = 0; i < 3; i += 1) {
            await page.getByTestId('status-character-chip').click();
            await expect(badges).toHaveCount(0);
            await page.getByTestId('mobile-console-return-log').click();
            await expect(badges.getByTestId('control-market')).toBeVisible();
        }
        const seen = await page.evaluate(() => (window as unknown as { __townEntries: { drawer: number; badges: number } }).__townEntries);
        expect(seen.badges, '돌아온 마을을 보았다').toBeGreaterThan(0);
        expect(seen.drawer, '묶음이 그려진 순간').toBe(0);
    });

    test('무대가 접히면 접히는 묶음이 시설을 대신하고, 무대가 돌아오면 배지가 돌아온다', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 480 });
        await startE2ERun(page);
        await waitForModeTransition(page);
        // 칸이 130px 이하라 무대 그림이 접힌다(필드 무대와 같은 규칙) — 시설은 조작판의 묶음으로 남는다.
        const drawer = page.getByTestId('control-town-facilities');
        await expect(drawer).toBeVisible({ timeout: 8_000 });
        await expect(page.getByTestId('town-stage')).toBeHidden();
        await openTownFacilities(page);
        await expect(drawer.getByTestId('control-market')).toBeVisible();

        // 띠가 한 줄이라 812에서는 펼친 묶음이 있어도 칸이 무대를 담는다 — 무대가 돌아오면 배지가 묶음을 대신하고
        //   묶음이 사라진 만큼 칸이 커질 뿐이라 배지와 묶음이 오가며 깜박이지 않는다.
        await page.setViewportSize({ width: 375, height: 812 });
        await expect(page.getByTestId('town-stage-facilities').getByTestId('control-market')).toBeVisible({ timeout: 8_000 });
        await expect(drawer).toHaveCount(0);
        await page.waitForTimeout(600);
        await expect(drawer).toHaveCount(0);
        await expect(page.getByTestId('town-stage')).toBeVisible();
    });
});
