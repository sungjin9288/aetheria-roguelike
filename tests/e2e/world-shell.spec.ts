import { test, expect, type Page } from '@playwright/test';
import { openFieldRoad } from '../../src/systems/fieldRoadExits';
import { getFieldTileNode, getFieldTilePath, getWalkableNeighbors } from '../../src/systems/fieldTileWalk';
import { SIZES, openSettings, readFocus, readGame, readRoad, readTile, seedWalk, setRoad } from './fieldRoadHelpers';
import { assignFirstQuickSlot, startE2ERun } from './testHelpers';
import { CLEAN, PIECES, readFaults, readOverlapsWith, readPieceOverlaps, setShell } from './worldShellHelpers';

/**
 * E2E: 넓은 지도 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.1 1단계) — 설정 '넓은 지도 화면'을 켜면 사냥 지역의 길 지도가
 * 화면 전체를 쓰고 상태 표시줄 · 조작판 대신 작은 표시와 아이콘 셋만 뜬다. 여기서는 실제 화면으로만 알 수 있는 것을 잰다: 지도가 뷰포트를 채우는가 ·
 * 덮는 것이 주인공을 가리지 않는가(입구 · 꼭대기 · 갈림길 시트) · 44px · 11px · 누르기로 걷는가 · 꺼 두면 지금 화면인가. 판정 · 행동의 자리는
 * tests/world-shell-contract.test.js가 잡는다.
 */

const VIEWS = [SIZES[0], SIZES[2], SIZES[3]];
const settle = (page: Page) => expect.poll(async () => (await readFocus(page)).settled, { timeout: 5_000 }).toBe(true);
/** 주인공 그림과 겹친 조각 — 움직임이 멈춘 뒤에 잰다 */
const readHeroOverlaps = async (page: Page) => {
    await settle(page);
    return readOverlapsWith(page, 'field-road-hero');
};

/** 화면에 보이는 가까운 길 칸 하나 — 다른 노드를 밟지 않고, 덮은 것이 없는 자리 */
const pickOpenTile = async (page: Page) => {
    const { layout, road: generated, pos } = await readRoad(page);
    // 넓은 지도 화면의 길에는 마당 위로 출구의 길이 이어져 있다
    const road = openFieldRoad(generated, layout);
    const from = await readTile(page);
    const seen = new Set([from]);
    for (const tile of seen) for (const next of getWalkableNeighbors(road, tile)) if ([null, pos].includes(getFieldTileNode(road, next))) seen.add(next);
    const track = await page.getByTestId('field-map').evaluate((section) => {
        const rect = section.querySelector<HTMLElement>('.ae-road-track')!.getBoundingClientRect();
        return { left: rect.left, top: rect.top, width: rect.width };
    });
    const size = track.width / road.width;
    for (const tile of [...seen].sort((a, b) => getFieldTilePath(road, from, b).length - getFieldTilePath(road, from, a).length)) {
        const at = { x: track.left + ((tile % road.width) + 0.5) * size, y: track.top + (road.height - 0.5 - Math.floor(tile / road.width)) * size };
        const open = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[data-testid="field-road-scroll"]')), at);
        if (tile !== from && open) return { tile, at };
    }
    throw new Error('누를 수 있는 길 칸이 보이지 않는다');
};

for (const size of VIEWS) {
    test.describe(`넓은 지도 화면 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await seedWalk(page, 'road');
            await setShell(page, true);
        });

        test('지도가 화면을 채우고, 명령 단추는 셋이며, 덮는 것이 주인공 · 서로를 가리지 않는다', async ({ page }) => {
            const map = await page.getByTestId('field-map').boundingBox();
            expect(map).toEqual({ x: 0, y: 0, width: size.width, height: size.height });
            await expect(page.locator('[data-world-command]')).toHaveCount(3);
            expect(await page.locator('[data-variant="primary"]:visible').count()).toBeLessThanOrEqual(1);
            await expect(page.getByTestId('persistent-status-bar')).toHaveCount(0);
            await expect(page.getByTestId('control-field-actions')).toHaveCount(0);
            expect(await readHeroOverlaps(page)).toEqual([]);
            expect(await readPieceOverlaps(page)).toEqual([]);
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
            // 갈 곳도 화면 안에 있다
            const focus = await readFocus(page);
            for (const node of focus.next) expect(node.top, `노드 ${node.id}`).toBeGreaterThanOrEqual(-1);
        });

        test('누르면 그 자리까지 걷고, 걷는 동안 · 선 뒤에도 주인공이 가려지지 않는다', async ({ page }) => {
            const goal = await pickOpenTile(page);
            await page.touchscreen.tap(goal.at.x, goal.at.y);
            await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-tile', String(goal.tile), { timeout: 10_000 });
            await expect(page.getByTestId('field-road-hero')).toHaveAttribute('data-hero-walking', 'false');
            expect(await readHeroOverlaps(page)).toEqual([]);
        });

        test('지도 묶음에서 떠나면 갈림길이 아래 시트로 올라오고, 되돌리면 지도로 온다', async ({ page }) => {
            // 정찰은 묶음 안이 아니라 그 자리의 금빛 행동이고, 묶음을 연 동안 비켜선다
            await expect(page.getByTestId('control-scout')).toBeVisible();
            await page.getByTestId('world-map').click();
            await expect(page.getByTestId('control-map-open')).toBeVisible();
            await expect(page.getByTestId('control-scout')).toHaveCount(0);
            expect(await readFaults(page, '[data-testid="world-map-menu"]')).toEqual(CLEAN);
            await page.getByTestId('control-move').click();
            const sheet = page.getByTestId('world-route-sheet');
            await expect(sheet.getByTestId('control-route-board')).toBeVisible();
            await page.waitForTimeout(300);
            const box = (await sheet.boundingBox())!;
            expect(Math.round(box.y + box.height)).toBe(size.height);
            expect(await readHeroOverlaps(page)).toEqual([]);
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
            await page.getByTestId('control-move-cancel').click();
            await expect(sheet).toHaveCount(0);
            await expect(page.locator('[data-world-command]')).toHaveCount(3);
        });

        test('초상은 기록을, 가방 아이콘은 가방을 열고, 등록한 빠른 칸은 왼쪽 아래에 선다', async ({ page }) => {
            await page.getByTestId('control-open-bag').click();
            await expect(page.getByTestId('world-shell')).toHaveCount(0);
            await assignFirstQuickSlot(page);
            await page.getByTestId('mobile-console-return-log').click();
            const slot = page.getByTestId('quick-slot-0');
            await expect(slot).toBeVisible();
            const box = (await slot.boundingBox())!;
            expect(box.x).toBeLessThan(size.width / 3);
            expect(box.y).toBeGreaterThan(size.height * 0.75);
            expect(await readPieceOverlaps(page)).toEqual([]);
            await page.getByTestId('world-hud-portrait').click();
            await expect(page.getByTestId('world-shell')).toHaveCount(0);
            await expect(page.getByTestId('mobile-console-return-log')).toBeVisible();
        });

        test('거부한 까닭은 지도 위에 뜬다', async ({ page }) => {
            await page.getByTestId('control-open-bag').click();
            await assignFirstQuickSlot(page);
            await page.getByTestId('mobile-console-return-log').click();
            // 생명이 가득한데 물약을 쓴다
            await page.getByTestId('quick-slot-0').click();
            const notice = page.getByTestId('log-notice');
            await expect(notice).toBeVisible();
            const box = (await notice.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        });

        test('판단할 것이 없는 승리는 카드 없이 지도에서 줍고 바로 다시 걷는다', async ({ page }) => {
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextCombatSeed?.(7));
            expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedSwiftVictoryScenario?.())).toBe(true);
            await page.getByTestId('combat-action-attack').click();
            const lines = page.getByTestId('world-pickup-lines');
            await expect(lines).toBeVisible({ timeout: 6_000 });
            const box = (await lines.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(size.width);
            expect(await readOverlapsWith(page, 'world-pickup-lines')).toEqual([]);
            await expect(page.getByTestId('post-combat-card')).toHaveCount(0);
            // 누르는 것 없이 다음 노드가 열려 있다
            await expect(page.locator('[data-testid="field-map"] [data-node-state="next"]:enabled').first()).toBeAttached();
            await expect(page.getByTestId('world-pickup')).toHaveCount(0, { timeout: 4_000 });
        });

        test('판단할 것이 있는 승리는 결과 카드가 뜬다', async ({ page }) => {
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectPostCombatResult?.());
            await expect(page.getByTestId('post-combat-card')).toHaveAttribute('data-card-mode', 'full');
            await expect(page.getByTestId('world-pickup')).toHaveCount(0);
        });

        test('사건은 지도 위에서 벌어진다: 지도가 남고, 말풍선 · 선택지가 화면 안이며, 고르면 지도로 온다', async ({ page }) => {
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectEvent?.());
            const event = page.getByTestId('event-panel');
            await expect(event).toBeVisible();
            await expect(page.getByTestId('field-map')).toBeVisible();
            await expect(page.getByTestId('event-scene-art')).toHaveCount(0);
            await settle(page);
            // 주인공과 배우가 말풍선 위에 온전히 보인다
            const top = (await event.boundingBox())!.y;
            for (const id of ['field-road-hero', 'world-event-actor']) {
                const box = (await page.getByTestId(id).boundingBox())!;
                expect(box.y, id).toBeGreaterThanOrEqual(0);
                expect(box.y + box.height, id).toBeLessThanOrEqual(top + 1);
            }
            expect(await readFaults(page, '.ae-world-speech, .ae-world-event .ae-choice-card')).toEqual(CLEAN);
            await page.getByTestId('event-choice-0').click();
            await expect(event).toHaveCount(0);
            await expect(page.getByTestId('world-shell')).toHaveAttribute('data-world-mode', 'walk');
        });

        test('유물은 지도 위 받침돌로 고른다: 누르면 그 유물의 카드가 보이고, 받으면 지도로 온다', async ({ page }) => {
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRelicChoice?.());
            const pedestals = page.locator('[data-testid^="relic-pedestal-"]');
            await expect(pedestals.first()).toBeVisible();
            await expect(page.getByTestId('field-map')).toBeVisible();
            await settle(page);
            const top = (await page.getByTestId('relic-choice-panel').boundingBox())!.y;
            const hero = (await page.getByTestId('field-road-hero').boundingBox())!;
            expect(hero.y).toBeGreaterThanOrEqual(0);
            expect(hero.y + hero.height).toBeLessThanOrEqual(top + 1);
            expect(await readFaults(page, '.ae-relic-pedestal, .ae-world-relic-advice, .ae-world-relic .ae-choice-card, .ae-world-relic .ae-btn')).toEqual(CLEAN);

            const other = page.locator('[data-testid^="relic-pedestal-"][aria-pressed="false"]').first();
            const index = (await other.getAttribute('data-testid'))!.replace('relic-pedestal-', '');
            await page.getByTestId(`relic-pedestal-${index}`).click();
            await expect(page.getByTestId(`relic-choice-${index}`)).toBeVisible();
            const readRelicCount = () => page.evaluate(() => window.__AETHERIA_TEST_API__?.getAscensionSnapshot?.().relicCount);
            const before = await readRelicCount();
            await page.getByTestId('relic-choice-take').click();
            await expect(page.getByTestId('relic-choice-panel')).toHaveCount(0);
            await expect(page.getByTestId('world-shell')).toHaveAttribute('data-world-mode', 'walk');
            expect(await readRelicCount()).toBe(before! + 1);
        });

        test('꼭대기: 카드 없이 길마다 이름표가 화면 안에 서고, 걸어 나가면 그 지역이다', async ({ page }) => {
            expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('summit'))).toBe(true);
            await expect(page.getByTestId('field-summit-hint')).toBeVisible({ timeout: 8_000 });
            await expect(page.getByTestId('field-summit-card')).toHaveCount(0);
            expect(await readHeroOverlaps(page)).toEqual([]);
            expect(await readPieceOverlaps(page)).toEqual([]);
            expect(await readFaults(page, `${PIECES}, .ae-road-exit-name`)).toEqual(CLEAN);
            // 이름표는 서로도, 위 표시와도 겹치지 않는다
            const names = await page.locator('.ae-road-exit-name').evaluateAll((all) => all.map((name) => {
                const { left, right, top, bottom } = name.getBoundingClientRect();
                return { name: name.textContent, left, right, top, bottom };
            }));
            const hud = (await page.locator('.ae-world-top').boundingBox())!;
            for (const [i, a] of names.entries()) {
                expect(a.top, `${a.name}`).toBeGreaterThanOrEqual(hud.y + hud.height - 1);
                for (const b of names.slice(i + 1)) expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, `${a.name} ↔ ${b.name}`).toBe(false);
            }
            const exit = page.locator('[data-testid="field-summit-exit"]:not([data-exit-blocked])').first();
            const to = await exit.getAttribute('data-exit-to');
            const box = (await exit.boundingBox())!;
            await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
            await expect.poll(async () => (await readGame(page)).player?.loc, { timeout: 10_000 }).toBe(to);
        });
    });
}

test('설정: 끈 화면을 다시 켤 수 있고, 길 지도를 끄면 노드 지도의 화면이다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    await expect(page.getByTestId('world-shell')).toHaveCount(0);
    await expect(page.getByTestId('persistent-status-bar')).toBeVisible();
    await openSettings(page);
    // 옛 화면을 붙드는 도우미(classicScreen.ts)를 놓는다 — 그대로면 설정에서 켠 화면을 곧바로 다시 끈다
    await page.evaluate(() => { window.__keepWorldShell = true; });
    await page.getByTestId('world-shell-settings-on').click();
    await page.getByTestId('mobile-console-return-log').click();
    await expect(page.getByTestId('world-shell')).toBeVisible();
    await expect(page.getByTestId('persistent-status-bar')).toHaveCount(0);

    // 길 지도를 끄면 노드 지도 — 넓은 화면은 길 지도의 것이라 지금 화면으로 돌아간다
    await page.getByTestId('world-hud-portrait').click();
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('system'));
    await expect(page.getByTestId('system-tab')).toBeVisible({ timeout: 8_000 });
    await setRoad(page, false);
    await page.getByTestId('mobile-console-return-log').click();
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-shape', 'node');
    await expect(page.getByTestId('world-shell')).toHaveCount(0);
    await expect(page.getByTestId('persistent-status-bar')).toBeVisible();
});

test('새 플레이어는 처음부터 넓은 화면이다 — 휴대폰 · 데스크톱, 설정에서 끄면 다시 켤 때까지 옛 화면이다', async ({ page }) => {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 860 }]) {
        await page.setViewportSize(viewport);
        await page.goto('/?e2e=1', { waitUntil: 'domcontentloaded' });
        const start = page.getByTestId('intro-start-button');
        const shell = page.getByTestId('world-shell');
        await expect(start.or(shell)).toBeVisible({ timeout: 20_000 });
        if (await start.isVisible()) await start.click();
        await expect(shell).toBeVisible({ timeout: 20_000 });
        await expect(page.getByTestId('town-world-hero')).toBeInViewport();
        await expect(page.getByTestId('desktop-world')).toHaveCount(viewport.width >= 1024 ? 1 : 0);
        await expect(page.getByTestId('persistent-status-bar')).toHaveCount(0);
    }
});
