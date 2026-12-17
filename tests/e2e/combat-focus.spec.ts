import { test, expect } from '@playwright/test';
import { startE2ERun, waitForModeTransition } from './testHelpers';

test.describe('Combat focus mode', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        const seeded = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false));
        expect(seeded).toBe(true);
        await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 8_000 });
        await waitForModeTransition(page);
    });

    test('적 판단과 네 가지 주 행동이 첫 viewport에 함께 보인다', async ({ page }) => {
        await expect(page.getByTestId('persistent-status-bar')).toHaveAttribute('data-status-mode', 'combat');
        await expect(page.getByTestId('enemy-status')).toContainText('정예 숲의 정령');
        const enemyArt = page.getByTestId('enemy-portrait').locator('[data-monster-art]');
        await expect(enemyArt).toHaveAttribute('data-monster-art', 'exact');
        await expect(enemyArt).toHaveAttribute('data-region-family', 'forest');
        await expect(enemyArt.locator('img')).toHaveJSProperty('complete', true);
        const intent = page.getByTestId('enemy-intent');
        await expect(intent).toBeVisible();
        await expect(intent).toHaveAttribute('data-intent-kind', /^(attack|heavy|guard|stunned|breath|phase)$/);
        await expect(intent).not.toContainText('권장 대응');

        const viewport = page.viewportSize();
        expect(viewport).not.toBeNull();
        const terminal = page.getByTestId('terminal-panel');
        const terminalBox = await terminal.boundingBox();
        const attackBox = await page.getByTestId('combat-action-attack').boundingBox();
        expect(terminalBox).not.toBeNull();
        expect(attackBox).not.toBeNull();
        expect(terminalBox!.y + terminalBox!.height).toBeLessThanOrEqual(attackBox!.y + 1);
        expect(terminalBox!.x).toBeGreaterThanOrEqual(0);
        expect(terminalBox!.x + terminalBox!.width).toBeLessThanOrEqual(viewport!.width + 1);
        for (const key of ['attack', 'skill', 'item', 'escape']) {
            const action = page.getByTestId(`combat-action-${key}`);
            await expect(action).toBeVisible();
            const box = await action.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.height).toBeGreaterThanOrEqual(44);
            expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1);
        }
        await page.screenshot({ path: 'playtest-artifacts/monster-region-art/combat-forest.png' });
    });

    // 2026-11 화면 B안: 전투 무대 아래 기록은 한 줄 소식이고 전체 기록은 '지난 소식' 시트다 — 시트를 열고 닫아도 주 행동은 제자리다.
    test('아이템과 지난 소식을 열어도 주 행동 상태를 유지한다', async ({ page }) => {
        const attack = page.getByTestId('combat-action-attack');
        const before = await attack.boundingBox();

        const itemAction = page.getByTestId('combat-action-item');
        await itemAction.click();
        await expect(itemAction).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByRole('button', { name: /회복 물약/ })).toBeVisible();
        await itemAction.click();

        await expect(page.getByTestId('combat-log-toggle')).toHaveCount(0);
        const sheetOpen = page.getByTestId('log-sheet-open');
        await sheetOpen.click();
        const sheet = page.getByTestId('log-sheet');
        await expect(sheet).toBeVisible();
        await expect(sheet.locator('[data-log-id]').first()).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(sheetOpen).toBeFocused();
        await expect(attack).toBeVisible();

        const after = await attack.boundingBox();
        expect(before).not.toBeNull();
        expect(after).not.toBeNull();
        expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1);
    });

    test('전투 소모품 연속 입력은 한 번의 아이템 턴만 확정한다', async ({ page }) => {
        const before = await page.evaluate(() => {
            const rendered = JSON.parse(window.render_game_to_text?.() || '{}');
            const testApi = window.__AETHERIA_TEST_API__;
            return {
                hp: rendered.player?.hp,
                maxHp: rendered.player?.maxHp,
                itemCount: testApi?.getAscensionSnapshot?.()?.inventoryIds
                    ?.filter((id) => id === 'smoke-combat-heal').length,
            };
        });
        expect(before.hp).toBeLessThan(before.maxHp);
        expect(before.itemCount).toBe(1);

        await page.getByTestId('combat-action-item').click();
        const potion = page.getByTestId('combat-consumable-smoke-combat-heal');
        await expect(potion).toBeVisible();

        await potion.evaluate((button: HTMLButtonElement) => {
            button.click();
            button.click();
        });

        await expect(potion).toBeHidden();
        await expect.poll(async () => {
            return page.evaluate(() => {
                const rendered = JSON.parse(window.render_game_to_text?.() || '{}');
                const testApi = window.__AETHERIA_TEST_API__;
                return {
                    gameState: rendered.gameState,
                    itemCount: testApi?.getAscensionSnapshot?.()?.inventoryIds
                        ?.filter((id) => id === 'smoke-combat-heal').length,
                    successLogCount: rendered.logTail.filter((log: { type: string; text: string }) => (
                        log.type === 'success' && log.text === '회복 물약 사용.'
                    )).length,
                    enemyTurnLogCount: rendered.logTail.filter((log: { type: string; text: string }) => (
                        ['enemy', 'enemy-heavy'].includes(log.type) // D25: 적 행동 줄의 종류
                        && log.text.includes('정예 숲의 정령')
                    )).length,
                };
            });
        }).toEqual({
            gameState: 'combat',
            itemCount: 0,
            successLogCount: 1,
            enemyTurnLogCount: 1,
        });
        await expect(page.getByTestId('combat-focus-panel')).toBeVisible();
    });

    test('기력이 부족한 기술은 필요한 비용을 보여주고 무반응 입력을 막는다', async ({ page }) => {
        const seeded = await page.evaluate(() => (
            window.__AETHERIA_TEST_API__?.seedCombatSkillReadinessScenario?.(2)
        ));
        expect(seeded).toBe(true);

        const readiness = page.getByTestId('combat-skill-readiness');
        const skillAction = page.getByTestId('combat-action-skill');
        await expect(readiness).toHaveAttribute('data-skill-state', 'energy');
        await expect(readiness).toContainText('강타 · 필요 기력 10 · 현재 2');
        // 막혔을 때만 줄이 보인다(로드맵 R8 b) — 쓸 수 있으면 '기술' 단추 둘째 줄과 같은 이름이라 화면에서 내린다.
        const readinessLine = page.getByTestId('combat-skill-readiness-line');
        await expect(readinessLine).toHaveAttribute('data-line-shown', 'true');
        expect(await readinessLine.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(8);
        await expect(skillAction).toBeDisabled();
        await expect(skillAction).toContainText('기력 부족');
        await page.screenshot({ path: 'playtest-artifacts/mobile-combat-focus/skill-energy-blocked.png' });

        const restored = await page.evaluate(() => (
            window.__AETHERIA_TEST_API__?.seedCombatSkillReadinessScenario?.(10)
        ));
        expect(restored).toBe(true);
        await expect(readiness).toHaveAttribute('data-skill-state', 'ready');
        await expect(skillAction).toBeEnabled();
        await expect(readinessLine).toHaveAttribute('data-line-shown', 'false');
        expect(await readinessLine.evaluate((node) => node.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
        await expect(skillAction).toHaveAttribute('aria-describedby', 'combat-skill-readiness');
        await expect(skillAction).toContainText('기술');
    });

    test('보스 기믹과 대응도 행동을 밀어내지 않는다', async ({ page }) => {
        const seeded = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(true));
        expect(seeded).toBe(true);

        await expect(page.getByTestId('enemy-status')).toContainText('고대 호수의 수호신');
        await expect(page.getByTestId('combat-boss-signature')).toContainText('보스 기믹');
        await expect(page.getByTestId('combat-boss-counter')).toContainText('공략 요령');
        await page.locator('[data-app-shell]').evaluate((shell) => { shell.scrollTop = 0; });

        const viewport = page.viewportSize();
        const escape = await page.getByTestId('combat-action-escape').boundingBox();
        expect(viewport).not.toBeNull();
        expect(escape).not.toBeNull();
        expect(escape!.y + escape!.height).toBeLessThanOrEqual(viewport!.height + 1);
        await expect(page.getByTestId('level-up-banner')).toBeHidden({ timeout: 4_000 });
        await page.screenshot({ path: 'playtest-artifacts/mobile-combat-focus/boss-focus.png' });
    });
});

// 소유자 결정 D25(2026-10-26): 적의 행동은 '적 행동' 배지다(적 강타에 '치명타' 배지 없음).
//   2026-11 화면 B안: 휴대폰 전투 무대 아래 기록은 한 줄 소식이라 이번 차례만 보이고(내 행동이 첫 줄), 지난 차례는 '지난 소식' 시트에 있다.
//   지난 차례를 한 줄로 접는 요약은 기록 창(panel) 몫이다 — 단위 계약 `selectCombatLogSummary`가 지킨다.
test('D25 전투 한 줄 소식은 이번 차례만 보이고 적 행동을 따로 표시한다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 8_000 });
    await waitForModeTransition(page);

    const ticker = page.getByTestId('log-ticker');
    const attack = page.getByTestId('combat-action-attack');
    const lines = ticker.getByTestId('log-ticker-text');
    const readTurn = () => lines.evaluateAll((nodes) => nodes.map((node) => ({
        id: node.getAttribute('data-log-id'),
        badge: node.getAttribute('data-log-badge'),
    })));

    await attack.click();
    await expect(ticker.locator('[data-log-badge="enemy"]').first()).toBeVisible({ timeout: 5_000 });
    const firstTurn = await readTurn();
    expect(firstTurn.length).toBeGreaterThan(0);
    expect(firstTurn.length).toBeLessThanOrEqual(3);
    expect(firstTurn[0].badge, '첫 줄은 내 행동').not.toBe('enemy');

    await expect(attack).toBeEnabled({ timeout: 5_000 });
    await attack.click();
    await expect.poll(async () => (await readTurn()).some((line) => firstTurn.some((prev) => prev.id === line.id)), {
        message: '지난 차례 줄은 한 줄 소식에서 빠진다',
        timeout: 5_000,
    }).toBe(false);
    const enemyRows = ticker.locator('[data-log-badge="enemy"]');
    for (const row of await enemyRows.all()) {
        await expect(row.getByTestId('log-type-badge')).toHaveText('적 행동');
    }
    await expect(ticker.locator('[data-log-type="enemy-heavy"] [data-testid="log-type-badge"]', { hasText: '치명타' })).toHaveCount(0);
    await expect(page.getByTestId('combat-log-previous-turn')).toHaveCount(0);

    // 지난 차례는 시트에 그대로 있다.
    await page.getByTestId('log-sheet-open').click();
    const sheet = page.getByTestId('log-sheet');
    await expect(sheet).toBeVisible();
    for (const line of firstTurn) {
        await expect(sheet.locator(`[data-log-id="${line.id}"]`)).toHaveCount(1);
    }
});

// 데스크톱 배치(1024px 이상)의 기록 창은 지난 차례를 한 줄로 접는다(D25).
test('D25 (데스크톱 기록 창) 전투 기록은 지난 차례를 한 줄로 접고 적 행동을 따로 표시한다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await startE2ERun(page);
    // 정예 시나리오다 — 보스 시나리오(공격력 120)는 시작 능력치의 플레이어를 두 차례 안에 쓰러뜨릴 수 있어 기록을 재기 전에 여정이 끝났다.
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 8_000 });
    await waitForModeTransition(page);

    const terminal = page.getByTestId('terminal-panel');
    const attack = page.getByTestId('combat-action-attack');
    const folded = terminal.getByTestId('combat-log-previous-turn');
    await attack.click();
    await expect(terminal.locator('[data-log-badge="enemy"]').first()).toBeVisible({ timeout: 5_000 });
    await expect(folded).toHaveCount(0);

    await expect(attack).toBeEnabled({ timeout: 5_000 });
    await attack.click();
    await expect(folded).toBeVisible({ timeout: 5_000 });
    await expect(folded).toContainText('지난 차례');
    const enemyRows = terminal.locator('[data-log-badge="enemy"]');
    await expect(enemyRows.first()).toBeVisible();
    for (const row of await enemyRows.all()) {
        await expect(row.getByTestId('log-type-badge')).toHaveText('적 행동');
    }
    await expect(terminal.locator('[data-log-type="enemy-heavy"] [data-testid="log-type-badge"]', { hasText: '치명타' })).toHaveCount(0);
});
