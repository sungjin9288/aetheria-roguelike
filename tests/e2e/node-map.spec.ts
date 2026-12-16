import { test, expect, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * E2E: 노드 지도 화면(docs/design/overhaul-2026-12/NODE_MAP_RULES.md 작업 단위 4). 사냥 지역의 지도는 노드 지도이고(작업 단위 5에서
 * 칸 지도를 지웠다) 기본 그림은 길 지도다(원장 §202) — 이 스펙은 설정을 끈 플레이어의 노드 지도 화면을 본다. QA 시드는 `seedNodeMapScenario`(입구 · 꼭대기 마당 · 열린 보스 문)다. 세 폭에서 배치(노드 단추 44px 이상 · 가로 넘침 없음 · 글자 11px 이상),
 * 노드를 눌러 오르기, 꼭대기 마당(다시 오르기 · 열린 보스 문)을 본다. 판정의 정본은 tests/node-map-view-contract.test.js ·
 * node-map-game-path-contract.test.js다.
 */

const SIZES = [
    { label: 'iPhone mini 375×812', width: 375, height: 812 },
    { label: 'iPhone 14 390×844', width: 390, height: 844 },
    { label: 'iPhone Pro Max 430×932', width: 430, height: 932 },
];

const seed = async (page: Page, kind: 'walk' | 'summit' | 'door') => {
    // 길 지도가 기본이다(원장 §202) — 이 스펙은 노드 지도 화면을 보므로 설정을 끈다(같은 지도 · 같은 규칙).
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.setFieldRoadEnabled?.(false));
    const ok = await page.evaluate((value) => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.(value), kind);
    expect(ok).toBe(true);
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-shape', 'node', { timeout: 8_000 });
};

/** 조우(전투 · 사건)를 끝내고 노드 지도로 돌아온다 */
const settleToNodeMap = async (page: Page, timeout = 20_000) => {
    const deadline = Date.now() + timeout;
    const tap = (testId: string) => page.getByTestId(testId).click({ timeout: 1_000 }).catch(() => undefined);
    const visible = (testId: string) => page.getByTestId(testId).isVisible().catch(() => false);
    while (Date.now() < deadline) {
        const idle = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').gameState === 'idle');
        if (idle && await visible('field-map')) return;
        if (await visible('combat-action-attack')) await tap('combat-action-attack');
        else if (await visible('post-combat-close')) await tap('post-combat-close');
        else if (await visible('post-combat-primary-action')) await tap('post-combat-primary-action');
        else if (await visible('relic-choice-skip')) await tap('relic-choice-skip');
        else if (await visible('event-panel')) {
            await page.locator('[data-testid^="event-choice-"]').last().click({ timeout: 1_000 }).catch(() => undefined);
        } else if (await visible('mobile-console-return-log')) await tap('mobile-console-return-log');
        await page.waitForTimeout(150);
    }
    throw new Error('노드 지도로 돌아오지 못했다');
};

const expectNodeLayout = async (page: Page, width: number) => {
    const map = page.getByTestId('field-map');
    await expect(map).toBeVisible();
    await expect(page.getByTestId('control-explore')).toHaveCount(0);
    await expect(page.getByTestId('field-pad'), '노드 지도에는 방향 패드가 없다').toHaveCount(0);
    const sizes = await map.locator('[data-node-id]').evaluateAll((nodes) => nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { id: node.getAttribute('data-node-id'), width: rect.width, height: rect.height };
    }));
    expect(sizes.length).toBeGreaterThan(5);
    for (const size of sizes) {
        expect(size.width, `노드 ${size.id} 너비`).toBeGreaterThanOrEqual(44);
        expect(size.height, `노드 ${size.id} 높이`).toBeGreaterThanOrEqual(44);
    }
    const mapBox = await map.boundingBox();
    expect(mapBox!.x + mapBox!.width, '지도 화면 안').toBeLessThanOrEqual(width);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, '가로 넘침 없음').toBeLessThanOrEqual(0);
    const smallest = await map.evaluate((root) => Math.min(
        ...[...root.querySelectorAll('*')]
            .filter((node) => (node.textContent || '').trim().length > 0 && node.children.length === 0)
            .map((node) => parseFloat(getComputedStyle(node).fontSize)),
    ));
    expect(smallest, '지도 위 글자 11px 이상').toBeGreaterThanOrEqual(11);
};

for (const size of SIZES) {
    test.describe(`노드 지도 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
        });

        test('입구에서 바로 위 노드를 누르면 그 노드로 오른다', async ({ page }) => {
            await seed(page, 'walk');
            const map = page.getByTestId('field-map');
            await expect(map).toHaveAttribute('data-field-pos', '0');
            await expect(page.getByTestId('field-map-tap-hint')).toBeVisible();
            await expectNodeLayout(page, size.width);
            await expect(page.getByTestId('field-node-0')).toHaveAttribute('aria-current', 'location');

            const next = map.locator('[data-node-state="next"]').first();
            const nextId = await next.getAttribute('data-node-id');
            await expect(next).toBeEnabled();
            await next.click();
            // 누르면 걸음이 박자마다 나간다 — 걸음(또는 그 노드의 조우)이 시작된 뒤에 정리한다. 바로 정리하면 걸음 전의 대기 상태를
            //   '돌아왔다'로 읽고, 조우 노드면 그 뒤에 열린 전투를 기다리지 않는다.
            await expect.poll(() => page.evaluate(() => {
                const state = JSON.parse(window.render_game_to_text?.() || '{}');
                return state.gameState !== 'idle' || state.player?.fieldMap?.pos !== 0;
            }), { timeout: 8_000 }).toBe(true);
            await settleToNodeMap(page);
            await expect(map).toHaveAttribute('data-field-pos', nextId!, { timeout: 8_000 });
            await expect(page.getByTestId(`field-node-${nextId}`)).toHaveAttribute('data-node-state', 'current');
            await expect(page.getByTestId('field-node-0')).toHaveAttribute('data-node-state', 'visited');
        });

        test('꼭대기 마당에서 다시 오르면 같은 지역의 새 지도 입구에 선다', async ({ page }) => {
            await seed(page, 'summit');
            const card = page.getByTestId('field-summit-card');
            await expect(card).toBeVisible();
            await expectNodeLayout(page, size.width);
            const cardBox = await card.boundingBox();
            expect(cardBox!.x + cardBox!.width, '마당 카드 화면 안').toBeLessThanOrEqual(size.width);
            for (const button of await card.getByRole('button').all()) {
                const box = await button.boundingBox();
                expect(box!.height, '마당 단추 높이').toBeGreaterThanOrEqual(44);
            }
            await expect(card.getByTestId('field-summit-exit').first()).toBeVisible();
            await page.getByTestId('field-summit-reclimb').click();
            const map = page.getByTestId('field-map');
            await expect(map).toHaveAttribute('data-field-pos', '0', { timeout: 8_000 });
            await expect(card).toHaveCount(0);
        });

        test('게이지가 찬 지역의 꼭대기에는 보스 문이 열려 있고, 누르면 도전 카드다', async ({ page }) => {
            await seed(page, 'door');
            await expect(page.getByTestId('field-door-chip')).toBeVisible();
            const door = page.getByTestId('field-summit-door');
            await expect(door).toBeEnabled();
            await door.click();
            await expect(page.getByTestId('event-panel')).toBeVisible({ timeout: 8_000 });
        });
    });
}
