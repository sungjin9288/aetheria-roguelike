import { test, expect, type Page } from '@playwright/test';
import { SIZES, readGame } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, PIECES, readFaults, readOverlapsWith, readPieceOverlaps, setShell } from './worldShellHelpers';

/**
 * E2E: 걷는 마을 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.2) — 넓은 지도 화면을 켜면 시작의 마을은 걸어 다니는 마을이고
 * 시설은 건물이다. 여기서는 실제 화면으로만 알 수 있는 것을 잰다: 마을이 뷰포트를 채우는가 · 건물을 누르면 걸어가 열리는가 · 어느 문 앞에 서든
 * 주인공 · 말풍선이 가려지지 않는가 · 시설을 닫으면 그 문 앞인가 · 남쪽 길로 나가는가. 행동의 자리는 tests/world-town-shell-contract.test.js가 잡는다.
 */

const VIEWS = [SIZES[0], SIZES[2], SIZES[3]];
const town = (page: Page) => page.getByTestId('town-world');

/** 주인공이 서고 화면 굴림이 멈출 때까지 */
const settle = async (page: Page) => {
    await expect(page.getByTestId('town-world-hero')).toHaveAttribute('data-hero-walking', 'false', { timeout: 10_000 });
    await expect.poll(() => page.getByTestId('town-world-scroll').evaluate(async (box) => {
        const before = box.scrollTop;
        await new Promise((resolve) => { setTimeout(resolve, 120); });
        return Math.abs(box.scrollTop - before);
    }), { timeout: 5_000 }).toBeLessThan(0.5);
};
/** 손가락으로 건물을 누른다 — 화면 밖이면 그쪽으로 걸어 다가간 뒤에 */
const walkToDoor = async (page: Page, id: string) => {
    await page.getByTestId(`town-door-${id}`).focus();
    await page.keyboard.press('Enter');
};

/** 시설 시트 — 화면 아래에 붙고, 그 문 앞의 주인공 · 사람이 시트와 위 표시 사이에 온전히 보인다 */
const expectSheet = async (page: Page, id: string) => {
    const sheet = page.getByTestId('world-facility-sheet');
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(300);
    await settle(page);
    const box = (await sheet.boundingBox())!;
    const view = page.viewportSize()!;
    expect(Math.round(box.y + box.height)).toBe(view.height);
    for (const figure of ['town-world-hero', `town-person-${id}`]) {
        const overlaps = await readOverlapsWith(page, figure);
        expect(overlaps, figure).toEqual([]);
    }
    expect(await readFaults(page, PIECES)).toEqual(CLEAN);
};

for (const size of VIEWS) {
    test.describe(`걷는 마을 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
            await settle(page);
        });

        test('마을이 화면을 채우고, 명령 단추는 둘이며, 덮는 것이 주인공 · 서로를 가리지 않는다', async ({ page }) => {
            expect(await town(page).boundingBox()).toEqual({ x: 0, y: 0, width: size.width, height: size.height });
            await expect(page.locator('[data-world-command]')).toHaveCount(2);
            await expect(page.getByTestId('persistent-status-bar')).toHaveCount(0);
            await expect(page.getByTestId('town-stage')).toHaveCount(0);
            expect(await readOverlapsWith(page, 'town-world-hero')).toEqual([]);
            expect(await readPieceOverlaps(page)).toEqual([]);
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
        });

        test('게시판을 누르면 걸어가 열리고, 닫으면 그 문 앞에 다시 선다', async ({ page }) => {
            const door = (await page.getByTestId('town-door-quests').boundingBox())!;
            await page.touchscreen.tap(door.x + door.width / 2, door.y + Math.min(door.height - 6, door.height * 0.7));
            await expect.poll(async () => (await readGame(page)).gameState, { timeout: 10_000 }).toBe('quest_board');
            await expectSheet(page, 'quests');
            await page.getByTestId('quest-board-close').click();
            await expect(town(page)).toHaveAttribute('data-town-near', 'quests');
            await settle(page);
            await expect(page.locator('[data-world-context="quests"]')).toBeVisible();
            await expect(page.getByTestId('town-bubble')).toBeInViewport({ ratio: 1 });
            expect(await readOverlapsWith(page, 'town-world-hero')).toEqual([]);
            expect(await readOverlapsWith(page, 'town-bubble')).toEqual([]);
        });

        test('바로 가기: 지도 묶음에서 두 번 만에 상점이 열린다', async ({ page }) => {
            await page.getByTestId('world-map').click();
            const menu = page.getByTestId('world-map-menu');
            await expect(menu.locator('[data-town-facility]')).toHaveCount(7);
            await expect(menu).toBeInViewport({ ratio: 1 });
            expect(await readFaults(page, '[data-testid="world-map-menu"]')).toEqual(CLEAN);
            await menu.getByTestId('control-market').click();
            expect((await readGame(page)).gameState).toBe('shop');
            // 걷지 않고 그 문 앞이다 — 가게 사람이 시트 위쪽에 남는다
            await expectSheet(page, 'market');
            await page.getByTestId('shop-close').click();
            await expect(town(page)).toHaveAttribute('data-town-near', 'market');
        });

        test('남쪽 길로 걸어 나가면 갈림길이 아래 시트로 올라오고, 고르면 그 지역이다', async ({ page }) => {
            await walkToDoor(page, 'leave');
            const sheet = page.getByTestId('world-route-sheet');
            await expect(sheet.getByTestId('control-route-board')).toBeVisible({ timeout: 10_000 });
            await page.waitForTimeout(300);
            expect(await readOverlapsWith(page, 'town-world-hero')).toEqual([]);
            await page.getByTestId('control-move-cancel').click();
            await expect(sheet).toHaveCount(0);
            await expect(page.locator('[data-world-context="leave"]')).toBeVisible();
            await page.locator('[data-world-context="leave"]').click();
            await page.getByTestId('control-route-option-고요한 숲').click();
            await expect.poll(async () => (await readGame(page)).player?.loc).toBe('고요한 숲');
            await expect(page.getByTestId('field-map')).toBeVisible({ timeout: 8_000 });
        });

        test('돌문까지 가장 먼 길에서도 주인공 · 말풍선이 위 표시에 가리지 않는다', async ({ page }) => {
            for (const id of ['mirror', 'class', 'craft', 'story']) {
                await walkToDoor(page, id);
                if (id !== 'story') {
                    // 도착하면 시설이 열린다 — 화면 자리만 보려고 닫고 돌아온다
                    await page.waitForTimeout(200);
                    await expect.poll(async () => {
                        await page.keyboard.press('Escape');
                        return town(page).getAttribute('data-town-near');
                    }, { timeout: 12_000 }).toBe(id);
                    await expect.poll(async () => {
                        await page.keyboard.press('Escape');
                        return page.getByTestId('world-shell').getAttribute('data-world-mode');
                    }, { timeout: 8_000 }).toBe('town');
                } else await expect(town(page)).toHaveAttribute('data-town-near', id, { timeout: 12_000 });
                await settle(page);
                expect(await readOverlapsWith(page, 'town-world-hero'), id).toEqual([]);
                await expect(page.getByTestId('town-bubble'), id).toBeInViewport({ ratio: 1 });
                expect(await readOverlapsWith(page, 'town-bubble'), id).toEqual([]);
            }
        });
    });
}

test('끄면 지금 마을 화면이다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await expect(page.getByTestId('town-stage')).toBeVisible();
    await expect(town(page)).toHaveCount(0);
    await setShell(page, true);
    await expect(town(page)).toBeVisible();
    await setShell(page, false);
    await expect(page.getByTestId('town-stage')).toBeVisible();
    await expect(page.getByTestId('persistent-status-bar')).toBeVisible();
});
