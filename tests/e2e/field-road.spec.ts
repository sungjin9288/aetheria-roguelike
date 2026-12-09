import { test, expect, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * E2E: 숲길 지도 시제품(2026-12 길 필드, 소유자 결정 "C안 숲 시제품"). 설정 '숲길 지도 (시험)'을 켠 플레이어의 고요한 숲은 노드 지도를
 * 픽셀 숲길로 그린다 — 표시만 바뀌고 걷는 규칙은 노드 지도 그대로다(정본: tests/field-road-prototype.test.js · node-map.spec.ts).
 * 세 폭에서 (1) 설정을 켜면 숲길로 그려지고 끄면 노드 지도로 돌아온다 (2) 배치(노드 단추 44px · 가로 넘침 없음 · 그림이 길 폭을 채운다)
 * (3) 노드를 눌러 걸으면 말이 그 노드에 서고 지나온 길 · 연 상자가 그림에 남는다.
 * 2026-12 확장: 노드 지도 지역 전부에서 켜지고 색은 지역의 바이옴 팔레트다 — (4) 숲이 아닌 지역도 길로 그려지고 그 지도의 색이 숲과 다르다.
 */

const SIZES = [
    { label: 'iPhone mini 375×812', width: 375, height: 812 },
    { label: 'iPhone 14 390×844', width: 390, height: 844 },
    { label: 'iPhone Pro Max 430×932', width: 430, height: 932 },
];

const readGame = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));

const setRoad = async (page: Page, on: boolean) => {
    const chip = page.getByTestId('status-character-chip');
    if (!await page.getByTestId('system-tab').isVisible().catch(() => false)) {
        await chip.click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('system'));
    }
    await expect(page.getByTestId('system-tab')).toBeVisible({ timeout: 8_000 });
    const button = page.getByTestId(`field-road-settings-${on ? 'on' : 'off'}`);
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
};

const seedWalk = async (page: Page, shape: 'road' | 'node') => {
    const ok = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('walk'));
    expect(ok).toBe(true);
    const back = page.getByTestId('mobile-console-return-log');
    if (await back.isVisible().catch(() => false)) await back.click();
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-shape', shape, { timeout: 8_000 });
};

/** 조우(전투 · 사건)를 끝내고 지도로 돌아온다 */
const settleToMap = async (page: Page, timeout = 20_000) => {
    const deadline = Date.now() + timeout;
    const tap = (testId: string) => page.getByTestId(testId).click({ timeout: 1_000 }).catch(() => undefined);
    const visible = (testId: string) => page.getByTestId(testId).isVisible().catch(() => false);
    while (Date.now() < deadline) {
        // 결과 카드는 대기 상태 위에 뜬다 — 카드를 먼저 닫고 나서 '돌아왔다'를 판정한다(카드가 열려 있으면 노드를 누를 수 없다)
        if (await visible('combat-action-attack')) await tap('combat-action-attack');
        else if (await visible('post-combat-close')) await tap('post-combat-close');
        else if (await visible('post-combat-primary-action')) await tap('post-combat-primary-action');
        else if (await visible('relic-choice-skip')) await tap('relic-choice-skip');
        else if (await visible('event-panel')) {
            await page.locator('[data-testid^="event-choice-"]').last().click({ timeout: 1_000 }).catch(() => undefined);
        } else if ((await readGame(page)).gameState === 'idle' && await visible('field-map')) {
            // 결과 카드는 대기 상태가 된 조금 뒤에 뜬다 — 상태만 보면 카드가 뜨기 전에 '돌아왔다'로 읽는다. 누를 수 있는 다음 노드(또는 마당)가 있을 때가 돌아온 것이다.
            const map = page.getByTestId('field-map');
            const walkable = await map.locator('[data-node-state="next"]:enabled').count();
            if (walkable > 0 || await map.getAttribute('data-field-summit') === 'open') return;
        }
        await page.waitForTimeout(150);
    }
    throw new Error('지도로 돌아오지 못했다');
};

/** 노드를 눌러 그 노드에 설 때까지 기다린다(조우는 끝낸다) */
const walkTo = async (page: Page, nodeId: string) => {
    const before = (await readGame(page)).player?.fieldMap?.pos;
    await page.getByTestId(`field-node-${nodeId}`).click();
    await expect.poll(async () => {
        const state = await readGame(page);
        return state.gameState !== 'idle' || state.player?.fieldMap?.pos !== before;
    }, { timeout: 10_000 }).toBe(true);
    await settleToMap(page);
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-pos', nodeId, { timeout: 10_000 });
};

for (const size of SIZES) {
    test.describe(`숲길 지도 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
        });

        test('설정을 켜면 고요한 숲이 숲길로 그려지고, 배치가 화면 안이다', async ({ page }) => {
            await setRoad(page, true);
            await seedWalk(page, 'road');
            const map = page.getByTestId('field-map');
            await expect(page.getByTestId('field-map-tap-hint')).toBeVisible();

            const sizes = await map.locator('[data-node-id]').evaluateAll((nodes) => nodes.map((node) => {
                const rect = node.getBoundingClientRect();
                return { id: node.getAttribute('data-node-id'), width: rect.width, height: rect.height };
            }));
            expect(sizes.length).toBeGreaterThan(5);
            for (const node of sizes) {
                expect(node.width, `노드 ${node.id} 너비`).toBeGreaterThanOrEqual(44);
                expect(node.height, `노드 ${node.id} 높이`).toBeGreaterThanOrEqual(44);
            }
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, '가로 넘침 없음').toBeLessThanOrEqual(0);

            // 그림은 길 폭을 채우고 실제로 칠해져 있다(빈 캔버스가 아니다)
            const scene = await page.getByTestId('field-road-scene').evaluate((node) => {
                const canvas = node as HTMLCanvasElement;
                const rect = canvas.getBoundingClientRect();
                const track = canvas.parentElement!.getBoundingClientRect();
                const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, Math.min(canvas.height, 96)).data;
                const colors = new Set<string>();
                let transparent = 0;
                for (let i = 0; i < data.length; i += 4) {
                    colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
                    if (data[i + 3] !== 255) transparent += 1;
                }
                return { width: rect.width, trackWidth: track.width, colors: colors.size, transparent };
            });
            expect(Math.abs(scene.width - scene.trackWidth), '그림이 길 폭을 채운다').toBeLessThanOrEqual(1);
            expect(scene.colors, '그림에 여러 색이 칠해져 있다').toBeGreaterThan(6);
            expect(scene.transparent, '비친 픽셀 없음').toBe(0);

            // 지도는 화면보다 넓어 옆으로 굴리고(문서는 넘치지 않는다), 말과 지금 갈 수 있는 곳은 화면 안이거나 그쪽 가장자리에 화살표가 선다
            const wide = await page.getByTestId('field-road-scroll').evaluate((box) => {
                const frame = box.getBoundingClientRect();
                const inside = (node: Element) => {
                    const rect = node.getBoundingClientRect();
                    const center = rect.left + rect.width / 2;
                    return center >= frame.left && center <= frame.right;
                };
                const next = Array.from(box.querySelectorAll('[data-node-state="next"]'));
                return {
                    scrollWidth: box.scrollWidth,
                    clientWidth: box.clientWidth,
                    touchAction: getComputedStyle(box.closest('[data-testid="field-map"]')!).touchAction,
                    hero: inside(box.querySelector('[data-testid="field-road-hero"]')!),
                    next: next.length,
                    hidden: next.filter((node) => !inside(node)).length,
                    arrows: document.querySelectorAll('[data-testid^="field-road-more-"]').length,
                };
            });
            expect(wide.scrollWidth, '지도가 화면보다 넓다').toBeGreaterThan(wide.clientWidth + 48);
            expect(wide.touchAction, '손가락으로 옆으로도 굴린다').toContain('pan-x');
            expect(wide.hero, '말이 화면 안').toBe(true);
            expect(wide.next).toBeGreaterThan(0);
            expect(wide.hidden === 0 || wide.arrows > 0, `화면 밖 갈 곳 ${wide.hidden} · 화살표 ${wide.arrows}`).toBe(true);

            // 옆으로 굴려 갈 곳을 화면 밖으로 밀면 화살표가 서고, 누르면 그곳이 다시 보인다
            await page.getByTestId('field-road-scroll').evaluate((box) => box.scrollTo({ left: box.scrollWidth, behavior: 'auto' }));
            const arrow = page.getByTestId('field-road-more-left');
            if (await arrow.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true).catch(() => false)) {
                const box = await arrow.boundingBox();
                expect(box!.width).toBeGreaterThanOrEqual(44);
                expect(box!.height).toBeGreaterThanOrEqual(44);
                await arrow.click();
                await expect(arrow).toBeHidden({ timeout: 5_000 });
            }
            await page.getByTestId('field-road-scroll').evaluate((box, left) => box.scrollTo({ left, behavior: 'auto' }), 0);

            // 말은 입구 노드 위에 서 있다
            const hero = await page.getByTestId('field-road-hero').boundingBox();
            const entrance = await page.getByTestId('field-node-0').boundingBox();
            expect(Math.abs((hero!.x + hero!.width / 2) - (entrance!.x + entrance!.width / 2)), '말의 가로 자리').toBeLessThanOrEqual(4);
        });

        test('노드를 눌러 걸으면 말이 그 노드에 서고, 상자를 열면 그림이 바뀐다', async ({ page }) => {
            await setRoad(page, true);
            await seedWalk(page, 'road');
            const map = page.getByTestId('field-map');
            const scene = page.getByTestId('field-road-scene');
            await expect(scene).toHaveAttribute('data-walked', '0');

            const next = map.locator('[data-node-state="next"]').first();
            const nextId = (await next.getAttribute('data-node-id'))!;
            await walkTo(page, nextId);
            await expect(page.getByTestId(`field-node-${nextId}`)).toHaveAttribute('data-node-state', 'current');
            await expect(scene, '지나온 오솔길 하나').toHaveAttribute('data-walked', '1');
            const node = await page.getByTestId(`field-node-${nextId}`).boundingBox();
            await expect.poll(async () => {
                const box = await page.getByTestId('field-road-hero').boundingBox();
                return Math.abs((box!.x + box!.width / 2) - (node!.x + node!.width / 2));
            }, { timeout: 5_000, message: '말이 그 노드에 선다' }).toBeLessThanOrEqual(4);

            // 이어진 상자가 있으면 열어 본다 — 상자 수가 오르고 걷는 규칙은 노드 지도와 같다
            const chest = map.locator('[data-node-state="next"][data-node-kind="chest"]').first();
            if (await chest.count()) {
                const chestId = (await chest.getAttribute('data-node-id'))!;
                const opened = (await map.getAttribute('data-field-chests'))!;
                await walkTo(page, chestId);
                await expect(map).not.toHaveAttribute('data-field-chests', opened);
            }
        });

        test('숲이 아닌 지역도 길로 그려지고, 그 바이옴의 색으로 칠한다', async ({ page }) => {
            await setRoad(page, true);
            const ok = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('door'));
            expect(ok).toBe(true);
            const back = page.getByTestId('mobile-console-return-log');
            if (await back.isVisible().catch(() => false)) await back.click();
            const map = page.getByTestId('field-map');
            await expect(map).toHaveAttribute('data-field-shape', 'road', { timeout: 8_000 });
            const biome = await map.getAttribute('data-field-biome');
            expect(biome, '숲이 아닌 바이옴').not.toBe('forest');
            expect((await readGame(page)).player?.loc, '고요한 숲이 아닌 지역').not.toBe('고요한 숲');

            // 가장 많이 칠한 색(바닥)이 초록이 아니다 — 숲 팔레트로 칠하면 초록이 가장 많다
            const scene = await page.getByTestId('field-road-scene').evaluate((node) => {
                const canvas = node as HTMLCanvasElement;
                const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
                const counts = new Map<string, number>();
                let transparent = 0;
                for (let i = 0; i < data.length; i += 4) {
                    const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
                    counts.set(key, (counts.get(key) ?? 0) + 1);
                    if (data[i + 3] !== 255) transparent += 1;
                }
                const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([key]) => key);
                return { top, transparent };
            });
            expect(scene.transparent, '비친 픽셀 없음').toBe(0);
            // 숲 팔레트의 바닥 · 풀숲 색(data/fieldRoadPalette.ts)
            const forestGround = ['62,116,54', '54,104,52', '30,74,46', '28,58,44'];
            expect(scene.top.filter((key) => forestGround.includes(key)), `많이 칠한 색 ${scene.top.join(' / ')}`).toEqual([]);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, '가로 넘침 없음').toBeLessThanOrEqual(0);
            await expect(page.getByTestId('field-road-hero')).toBeVisible();
        });

        test('설정을 끄면 같은 지도가 노드 지도로 돌아온다', async ({ page }) => {
            await setRoad(page, true);
            await setRoad(page, false);
            await seedWalk(page, 'node');
            await expect(page.getByTestId('field-road-scene')).toHaveCount(0);
        });
    });
}
