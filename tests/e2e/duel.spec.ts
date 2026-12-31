import { expect, test, type Page } from '@playwright/test';
import { SIZES, readGame, settleMoments } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, readFaults, readPieceOverlaps, setShell } from './worldShellHelpers';

/** 비무 — 광장의 다른 플레이어와 겨루기(2026-12-31, docs/design/overhaul-2026-12/DUEL_SPEC.md) */
const ENTRIES = [{ uid: 'rival', nickname: '성진', job: '나이트', level: 20, bestLevel: 48, prestigeRank: 1, abyssRecord: 12, activeTitle: null }];

const readPlayer = async (page: Page) => (await readGame(page)).player;

/** 전직한 나로 광장에 서서 그 사람 곁까지 걸어가 비무 시트를 연다 */
const openDuelSheet = async (page: Page, job = '전사') => {
    expect(await page.evaluate(([list, name]) => window.__AETHERIA_TEST_API__?.seedPlazaScenario('시작의 마을', list, 0, { job: name, level: 20 }), [ENTRIES, job] as const)).toBe(true);
    const rival = page.locator('[data-testid="town-visitor"][data-visitor-kind="ranker"]').first();
    await expect(rival).toBeAttached();
    await settleMoments(page);
    const spot = (await rival.boundingBox())!;
    await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
    const ask = page.locator('[data-world-side="duel"]');
    await expect(ask).toBeVisible({ timeout: 10_000 });
    await ask.click();
    await expect(page.getByTestId('town-duel-sheet')).toBeVisible();
};

const startDuel = async (page: Page) => {
    await page.getByTestId('town-duel-start').click();
    await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 8_000 });
};

for (const size of SIZES) {
    test.describe(`비무 · ${size.width}×${size.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('청하기 → 겨루기 → 결과 → 광장: 기록만 남고 여정은 그대로다', async ({ page }) => {
            await openDuelSheet(page);
            await page.waitForTimeout(500);
            expect(await readFaults(page, '[data-testid="town-duel-sheet"]')).toEqual(CLEAN);
            expect(await readPieceOverlaps(page)).toEqual([]);
            await page.screenshot({ path: test.info().outputPath('sheet.png') });
            const before = await readPlayer(page);

            await startDuel(page);
            await expect(page.getByTestId('combat-stage-foe-pixels')).toBeVisible({ timeout: 8_000 });
            await expect(page.getByTestId('combat-action-item')).toBeDisabled();
            await page.waitForTimeout(1_200);
            await page.screenshot({ path: test.info().outputPath('fight.png') });
            const attack = page.getByTestId('combat-action-attack');
            for (let turn = 0; turn < 60 && !await page.getByTestId('duel-result').isVisible(); turn += 1) {
                await attack.click({ timeout: 1_500 }).catch(() => undefined);
                await page.waitForTimeout(60);
            }
            await expect(page.getByTestId('duel-result')).toBeVisible({ timeout: 8_000 });
            await expect(page.getByTestId('duel-result-record')).toHaveText(/^(1승 0패|0승 1패)$/);
            await page.waitForTimeout(400);
            await page.screenshot({ path: test.info().outputPath('result.png') });
            const card = (await page.getByTestId('duel-result').locator('section').boundingBox())!;
            expect(card.x).toBeGreaterThanOrEqual(0);
            expect(card.x + card.width).toBeLessThanOrEqual(size.width);
            expect(card.y + card.height).toBeLessThanOrEqual(size.height);

            await page.getByTestId('duel-return').click();
            await expect(page.getByTestId('duel-result')).toHaveCount(0);
            await expect(page.getByTestId('town-visitor').first()).toBeAttached();
            const after = await readPlayer(page);
            for (const key of ['name', 'job', 'level', 'hp', 'mp', 'gold', 'exp', 'loc']) expect(after[key], key).toEqual(before[key]);
        });
    });
}

test.describe('비무 · 새 전투', () => {
    for (const { label, width, height } of [{ label: '휴대폰', width: 375, height: 667 }, { label: '데스크톱', width: 1280, height: 800 }]) {
        test(`${label}: 예고를 읽고 막으며 겨루고, 상대는 그 직업의 모습이다`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await startE2ERun(page);
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.setForestSliceEnabled(true));
            await setShell(page, true);
            await openDuelSheet(page);
            await startDuel(page);
            await expect(page.getByTestId('combat-action-guard')).toBeEnabled();
            await expect(page.getByTestId('combat-action-reach')).toHaveCount(0);
            await expect(page.getByTestId('combat-stage-foe-pixels')).toBeVisible({ timeout: 8_000 });
            await page.waitForTimeout(1_200);
            await page.screenshot({ path: test.info().outputPath('slice.png') });
            for (const action of ['guard', 'attack', 'guard', 'attack']) {
                if (await page.getByTestId('duel-result').isVisible()) break;
                await page.getByTestId(`combat-action-${action}`).click();
                await page.waitForTimeout(500);
            }
            await page.screenshot({ path: test.info().outputPath('slice-after.png') });
        });
    }
});

test.describe('비무의 거절과 기권', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        await setShell(page, true);
    });

    test('전직 전에는 이유를 말하고 단추가 없다', async ({ page }) => {
        await openDuelSheet(page, '모험가');
        await expect(page.getByTestId('town-duel-refusal')).toContainText('첫 전직');
        await expect(page.getByTestId('town-duel-start')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('town-duel-sheet')).toHaveCount(0);
    });

    test('기권하면 그 자리에서 끝나고, 같은 사람과는 오늘 다시 겨루지 않는다', async ({ page }) => {
        await openDuelSheet(page);
        await startDuel(page);
        await expect(page.getByTestId('combat-action-escape')).toContainText('기권');
        await page.getByTestId('combat-action-escape').click();
        await expect(page.getByTestId('duel-result')).toHaveAttribute('data-outcome', 'left');
        await page.getByTestId('duel-return').click();
        await openDuelSheet(page);
        await expect(page.getByTestId('town-duel-refusal')).toContainText('오늘은 이미');
        await expect(page.getByTestId('town-duel-ledger')).toContainText('0승 1패');
    });
});
