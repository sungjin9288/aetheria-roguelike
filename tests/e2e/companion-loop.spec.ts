import { expect, test, type Page } from '@playwright/test';
import { SIZES, readTile } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, readFaults, setShell } from './worldShellHelpers';

/** 길동무(2026-12-29, docs/design/overhaul-2026-12/COMPANION_LOOP_SPEC.md) — 따라 걷기 · 샛길 · 손 내밀기 · 제단 · 광장 */
const api = (page: Page, name: string, ...args: unknown[]) => page.evaluate(
    ([key, list]) => (window.__AETHERIA_TEST_API__ as unknown as Record<string, (...rest: unknown[]) => unknown>)[key as string](...(list as unknown[])),
    [name, args] as const,
);
const FIGURE = '.ae-companion-body';
const readPlayer = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player);

for (const size of SIZES) {
    test.describe(`길동무 · ${size.width}×${size.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('길동무가 주인공 뒤를 한 칸 안에서 따라 걷고, 화면의 단추와 글자는 기준 안이다', async ({ page }) => {
            await api(page, 'seedCompanionScenario', '고요한 숲', '늑대', ['늑대'], 20, 3);
            // 자리표는 크기가 없는 점이다 — 보이는 것은 그 안의 그림이다
            await expect(page.getByTestId('road-companion').locator(FIGURE)).toBeVisible();
            const before = await readTile(page);
            await page.keyboard.down('ArrowUp');
            await expect.poll(() => readTile(page), { timeout: 5_000 }).not.toBe(before);
            await page.keyboard.up('ArrowUp');
            const [hero, mate] = await Promise.all([page.getByTestId('field-road-hero'), page.getByTestId('road-companion').locator(FIGURE)].map((one) => one.boundingBox()));
            const gap = Math.hypot(hero!.x + hero!.width / 2 - mate!.x - mate!.width / 2, hero!.y + hero!.height - mate!.y - mate!.height);
            expect(gap).toBeGreaterThan(4);
            expect(gap).toBeLessThan(90);
            expect(await readFaults(page, '[data-testid="world-shell"]')).toEqual(CLEAN);
        });

        for (const [loc, friend, kind] of [['고요한 숲', '숲의 정령', 'thicket'], ['북부 설원', '화염 정령', 'web'], ['신성한 호수', '물의 정령', 'pool']]) test(`맞는 길동무와 걸으면 막힌 샛길이 열리고, 끝까지 걸으면 한 번 찾는다 — ${loc} · ${kind}`, async ({ page }) => {
            const spot = await api(page, 'seedFieldSpurScenario', loc, friend, kind) as { nodeId: number; cacheTile: number };
            const spur = page.locator(`[data-testid="road-spur"][data-spur-node="${spot.nodeId}"]`);
            await expect(spur).toHaveAttribute('data-spur-open', 'false');
            await page.locator(`[data-node-id="${spot.nodeId}"]`).focus();
            await page.keyboard.press('Enter');
            await expect(spur).toHaveAttribute('data-spur-open', 'true', { timeout: 10_000 });
            const gold = (await readPlayer(page)).gold;
            const side = await page.evaluate((id) => {
                const gate = document.querySelector(`[data-spur-node="${id}"] .is-gate`)!.getBoundingClientRect();
                const hero = document.querySelector('[data-testid="field-road-hero"]')!.getBoundingClientRect();
                return gate.left > hero.left ? 'ArrowRight' : 'ArrowLeft';
            }, spot.nodeId);
            await page.keyboard.down(side);
            await expect.poll(async () => (await readPlayer(page)).fieldMap.caches, { timeout: 5_000 }).toEqual([spot.nodeId]);
            await page.keyboard.up(side);
            expect((await readPlayer(page)).gold).toBeGreaterThan(gold);
        });

        test('길동무가 없으면 샛길은 열리지 않는다', async ({ page }) => {
            const spot = await api(page, 'seedFieldSpurScenario', '고요한 숲', null, 'thicket') as { nodeId: number };
            await page.locator(`[data-node-id="${spot.nodeId}"]`).focus();
            await page.keyboard.press('Enter');
            await expect.poll(async () => (await readPlayer(page)).fieldMap.pos, { timeout: 10_000 }).toBe(spot.nodeId);
            await expect(page.locator(`[data-testid="road-spur"][data-spur-node="${spot.nodeId}"]`)).toHaveAttribute('data-spur-open', 'false');
            await expect(page.getByTestId('road-companion')).toHaveCount(0);
        });

        test('싸움에서 때가 아닐 때 손을 내밀면 버릇 한 줄만 뜨고 차례는 지나가지 않는다', async ({ page }) => {
            await api(page, 'seedForestSliceScenario', 'pack');
            await api(page, 'setCompanions', '늑대', ['늑대']);
            await page.keyboard.down('ArrowUp');
            const reach = page.getByTestId('combat-action-reach');
            await expect(reach).toBeVisible({ timeout: 15_000 });
            await page.keyboard.up('ArrowUp');
            await expect(page.getByTestId('combat-stage-friend')).toBeVisible();
            const box = await reach.boundingBox();
            expect(box!.height).toBeGreaterThanOrEqual(44);
            expect(box!.width).toBeGreaterThanOrEqual(44);
            if (await reach.getAttribute('data-reach-open') === 'false') {
                const hp = (await readPlayer(page)).hp;
                await reach.click();
                await expect(page.getByTestId('log-notice')).toContainText('「');
                expect((await readPlayer(page)).hp).toBe(hp);
                await expect(page.getByTestId('combat-focus-panel')).toBeVisible();
            }
        });

        test('빛의 길동무와 오르면 제단이 축복을 넷 보이고, 넷 모두 화면 안에서 고를 수 있다', async ({ page }) => {
            await api(page, 'seedForestSliceScenario', 'altar');
            await api(page, 'setCompanions', '성스러운 물고기', ['성스러운 물고기']);
            const node = page.locator('[data-node-role="altar"][data-node-state="next"]').first();
            await node.focus();
            await page.keyboard.press('Enter');
            const cards = page.getByTestId('altar-sheet').locator('[data-testid^="altar-blessing-"]');
            await expect(cards).toHaveCount(4, { timeout: 10_000 });
            await expect.poll(() => readFaults(page, '[data-testid="altar-sheet"]'), { timeout: 3_000 }).toEqual(CLEAN);
            await cards.last().scrollIntoViewIfNeeded();
            await expect(cards.last()).toBeInViewport({ ratio: 0.95 });
        });

        test('멀리 있는 안전지대의 광장에서도 바꿔 데리고 나가고, 많이 데려왔어도 끝까지 고를 수 있다', async ({ page }) => {
            const met = ['늑대', '슬라임', '숲의 정령', '거미떼', '독버섯', '숲 요정', '물의 정령', '화염 정령', '성스러운 물고기', '해골 병사', '얼음 정령', '돌 거인'];
            await api(page, 'seedCompanionScenario', '북부 요새', '돌 거인', met, 30);
            await expect(page.getByTestId('town-companion-figure')).toHaveCount(6);
            const spot = (await page.locator('[data-testid="town-companion-figure"][data-companion="얼음 정령"]').locator(FIGURE).boundingBox())!;
            await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height * 0.8);
            const open = page.getByTestId('town-companion');
            await expect(open).toBeVisible({ timeout: 10_000 });
            await open.click();
            const cards = page.getByTestId('town-companion-card');
            await expect(cards).toHaveCount(met.length);
            await expect(cards.first()).toHaveAttribute('data-companion', '돌 거인');
            await expect.poll(() => readFaults(page, '[data-testid="town-companion-sheet"]'), { timeout: 3_000 }).toEqual(CLEAN);
            await cards.last().click();
            await expect(page.getByTestId('road-companion')).toHaveAttribute('data-companion', '늑대');
        });

        test('광장의 길동무 곁에서 바꿔 데리고 나가고, 모두 두고 갈 수도 있다', async ({ page }) => {
            await api(page, 'seedCompanionScenario', '시작의 마을', '늑대', ['늑대', '슬라임', '숲의 정령', '광산 박쥐']);
            await expect(page.getByTestId('town-companion-figure')).toHaveCount(3);
            // 그림은 누르기를 받지 않는다 — 그 자리의 땅을 눌러 곁으로 걷는다
            const spot = (await page.locator('[data-testid="town-companion-figure"][data-companion="숲의 정령"]').locator(FIGURE).boundingBox())!;
            await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height * 0.8);
            const open = page.getByTestId('town-companion');
            await expect(open).toBeVisible({ timeout: 10_000 });
            await open.click();
            const sheet = page.getByTestId('town-companion-sheet');
            await expect(sheet).toBeVisible();
            await expect.poll(() => readFaults(page, '[data-testid="town-companion-sheet"]'), { timeout: 3_000 }).toEqual(CLEAN);
            await sheet.locator('[data-companion="슬라임"]').click();
            const friend = page.getByTestId('road-companion');
            await expect(friend).toHaveAttribute('data-companion', '슬라임');
            if (await sheet.count() === 0) await open.click();
            await page.getByTestId('town-companion-stay').click();
            await expect(friend).toHaveCount(0);
            await expect(page.getByTestId('town-companion-figure')).toHaveCount(4);
        });
    });
}
