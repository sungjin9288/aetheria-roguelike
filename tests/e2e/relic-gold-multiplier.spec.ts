import { expect, test } from '@playwright/test';
import { releaseEvidenceScreenshot } from './releaseEvidenceScreenshot';
import { startE2ERun } from './testHelpers';

type GoldMultiplierOrder = 'gold-magnet-first' | 'merchant-seal-first';

const snapshot = async (page: any) => page.evaluate(() => (
    window.__AETHERIA_TEST_API__?.getGoldMultiplierCombatSnapshot?.()
));

const settleOrder = async (page: any, order: GoldMultiplierOrder, seed: number) => {
    expect(await page.evaluate((value: GoldMultiplierOrder) => (
        window.__AETHERIA_TEST_API__?.injectGoldMultiplierCombat?.(value)
    ), order)).toBe(true);
    const attack = page.getByTestId('combat-action-attack');
    await expect(attack).toBeVisible();
    const before = await snapshot(page);
    expect(before).toMatchObject({
        gameState: 'combat',
        enemy: { name: '골드 정책 허수아비', hp: 1, gold: 101 },
        gold: 0,
    });
    expect(before.relicOrder).toEqual(order === 'gold-magnet-first'
        ? ['gold_magnet', 'merchant_seal']
        : ['merchant_seal', 'gold_magnet']);

    expect(await page.evaluate((value: number) => (
        window.__AETHERIA_TEST_API__?.armNextCombatSeed?.(value)
    ), seed)).toBe(true);
    await attack.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
    });
    await expect.poll(async () => (await snapshot(page))?.gameState).toBe('idle');
    const after = await snapshot(page);
    expect(after).toMatchObject({
        enemy: null,
        gold: 161,
        totalGold: 161,
        kills: before.kills + 1,
    });
    return after;
};

test('390x844 production reducer settles both gold_mult inventory orders identically without clipping or duplicate settlement', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);

    expect(await page.evaluate(() => (
        window.__AETHERIA_TEST_API__?.injectGoldMultiplierCombat?.('gold-magnet-first')
    ))).toBe(true);
    const panel = page.getByTestId('combat-focus-panel');
    await expect(panel).toBeVisible();
    const layout = await panel.evaluate((node) => {
        const bounds = node.getBoundingClientRect();
        const actions = ['attack', 'skill', 'item', 'escape'].map((key) => (
            document.querySelector<HTMLElement>(`[data-testid="combat-action-${key}"]`)?.getBoundingClientRect()
        ));
        return {
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            documentWidth: document.documentElement.scrollWidth,
            documentHeight: document.documentElement.scrollHeight,
            panelBounds: { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom },
            actionBounds: actions.map((action) => action && ({
                left: action.left,
                top: action.top,
                right: action.right,
                bottom: action.bottom,
                height: action.height,
            })),
        };
    });
    expect(layout).toMatchObject({ viewportWidth: 390, viewportHeight: 844 });
    expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.documentHeight).toBeLessThanOrEqual(layout.viewportHeight);
    expect(layout.panelBounds.left).toBeGreaterThanOrEqual(0);
    expect(layout.panelBounds.top).toBeGreaterThanOrEqual(0);
    expect(layout.panelBounds.right).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.panelBounds.bottom).toBeLessThanOrEqual(layout.viewportHeight);
    for (const action of layout.actionBounds) {
        if (!action) throw new Error('COMBAT_ACTION_BOUNDS_MISSING');
        expect(action.height).toBeGreaterThanOrEqual(44);
        expect(action.left).toBeGreaterThanOrEqual(0);
        expect(action.top).toBeGreaterThanOrEqual(0);
        expect(action.right).toBeLessThanOrEqual(layout.viewportWidth);
        expect(action.bottom).toBeLessThanOrEqual(layout.viewportHeight);
    }

    const forward = await settleOrder(page, 'gold-magnet-first', 20260813);
    const reverse = await settleOrder(page, 'merchant-seal-first', 20260814);
    expect(forward.gold).toBe(reverse.gold);
    expect(forward.totalGold).toBe(reverse.totalGold);

    // 게임 필 감사 GF-02: 결과 카드는 처치 순간(쓰러진 적 · 처치 도장)이 끝난 뒤에 열린다 — 스냅샷이 아니라 등장을 기다린다.
    const postCombatCard = page.getByTestId('post-combat-card');
    const cardAppeared = await postCombatCard
        .waitFor({ state: 'visible', timeout: 3_000 })
        .then(() => true)
        .catch(() => false);
    if (cardAppeared) {
        await postCombatCard.getByTestId('post-combat-close').click();
        await expect(postCombatCard).toBeHidden();
    }
    await expect(page.getByTestId('damage-number')).toHaveCount(0);
    await expect(page.locator('[data-log-type="loading"]')).toHaveCount(0);

    // 2026-12 글 흔적 걷어내기 V3: 안전지대 대기 화면은 늘 마을 무대라 아래 칸은 한 줄 띠다 — 기록 줄은 '지난 소식' 시트에서 읽는다.
    const sheetOpen = page.getByTestId('log-sheet-open');
    if (await sheetOpen.isVisible().catch(() => false)) {
        await sheetOpen.click();
        await expect(page.getByTestId('log-sheet')).toBeVisible();
    }
    const terminal = (await page.getByTestId('log-sheet').count()) > 0
        ? page.getByTestId('log-sheet')
        : page.getByTestId('terminal-panel');
    const logReview = await terminal.evaluate((panel) => {
        const viewport = panel.querySelector<HTMLElement>('.custom-scrollbar');
        if (!viewport) throw new Error('COMBAT_LOG_VIEWPORT_MISSING');
        const bounds = viewport.getBoundingClientRect();
        const rows = [...viewport.querySelectorAll<HTMLElement>('.aether-log-row')];
        return {
            rowCount: rows.length,
            viewportOverflow: viewport.scrollWidth - viewport.clientWidth,
            horizontallyOverflowingRows: rows.filter((row) => row.scrollWidth > row.clientWidth + 1).length,
            oversizedRows: rows.filter((row) => row.getBoundingClientRect().height > bounds.height + 1).length,
        };
    });
    expect(logReview.rowCount).toBeGreaterThan(0);
    expect(logReview.viewportOverflow).toBeLessThanOrEqual(1);
    expect(logReview.horizontallyOverflowingRows).toBe(0);
    expect(logReview.oversizedRows).toBe(0);

    const lastLogRow = terminal.locator('.aether-log-row').last();
    await lastLogRow.scrollIntoViewIfNeeded();
    const lastRowReachability = await lastLogRow.evaluate((row) => {
        const viewport = row.closest<HTMLElement>('.custom-scrollbar');
        if (!viewport) throw new Error('COMBAT_LOG_VIEWPORT_MISSING');
        const bounds = viewport.getBoundingClientRect();
        const rowBounds = row.getBoundingClientRect();
        return {
            top: rowBounds.top,
            bottom: rowBounds.bottom,
            viewportTop: bounds.top,
            viewportBottom: bounds.bottom,
        };
    });
    expect(lastRowReachability.top).toBeGreaterThanOrEqual(lastRowReachability.viewportTop - 1);
    expect(lastRowReachability.bottom).toBeLessThanOrEqual(lastRowReachability.viewportBottom + 1);

    await releaseEvidenceScreenshot(page, testInfo, 'relic-gold-multiplier-390x844.png', {
        fullPage: true,
    });
});
