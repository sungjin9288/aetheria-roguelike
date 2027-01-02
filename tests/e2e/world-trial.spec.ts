import { test, expect, type Page } from '@playwright/test';
import { DAY, readState, seedRandom, seedTrial, shiftClock } from './dailyTrialHelpers';
import { startE2ERun, waitForModeTransition } from './testHelpers';
import { CLEAN, PIECES, readFaults, readOverlapsWith, readPieceOverlaps, setShell } from './worldShellHelpers';

/**
 * E2E: 넓은 지도 화면의 오늘의 시련(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.6). 걷는 마을의 모래시계 → 시련의 지도 → 마당 위의 길 → 보스 문 →
 * 결과 → 여정 그대로. 판정의 정본은 tests/daily-trial-contract.test.js이고 여기서는 자리 · 크기 · 겹침과 실제로 이어지는지를 본다.
 */
const SIZES = [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 430, height: 932 }];
const PLACES = `${PIECES}, [data-testid="daily-trial-hud"]`;

const enterTrial = async (page: Page) => {
    expect(await seedTrial(page, 'entry')).toBe(true);
    await expect.poll(async () => (await readState(page)).player?.level, { timeout: 8_000 }).toBe(12);
    const before = (await readState(page)).player;
    await page.getByTestId('world-map').click();
    await page.getByTestId('world-map-menu').getByTestId('control-daily-trial').click();
    await page.getByTestId('daily-trial-start').click();
    await expect(page.getByTestId('world-shell')).toBeVisible({ timeout: 8_000 });
    await expect(page.getByTestId('daily-trial-hud')).toBeVisible();
    await waitForModeTransition(page);
    return before;
};

const openRun = async (page: Page, size: { width: number; height: number }) => {
    await page.setViewportSize(size);
    await shiftClock(page);
    await seedRandom(page, 20261205);
    await startE2ERun(page, { name: '용사' });
    await setShell(page, true);
};

/** 싸움이 끝날 때까지 친다 — 시련 결과 · 결과 카드 · 마당의 문 가운데 하나가 뜨면 끝난 것이다 */
const fightOn = async (page: Page) => {
    const deadline = Date.now() + 20_000;
    const ended = () => Promise.all(['daily-trial-result', 'post-combat-close', 'field-summit-door'].map((id) => page.getByTestId(id).isVisible()));
    while (Date.now() < deadline && !(await ended()).includes(true)) {
        const attack = page.getByTestId('combat-action-attack');
        if (await attack.isVisible()) await attack.click({ timeout: 1_000 }).catch(() => undefined);
        await page.waitForTimeout(200);
    }
};

for (const size of SIZES) {
    test(`${size.width}×${size.height}: 시련의 지도도 화면 전체이고, 자동 걷기 · 가방 · 시련 줄만 겹치지 않고 뜬다`, async ({ page }) => {
        test.setTimeout(90_000);
        await openRun(page, size);
        const before = await enterTrial(page);
        const map = (await page.getByTestId('field-map').boundingBox())!;
        expect([map.x, map.y, map.width, map.height].map(Math.round)).toEqual([0, 0, size.width, size.height]);
        for (const id of ['world-map', 'world-auto', 'world-goal', 'control-scout', 'control-move']) await expect(page.getByTestId(id), id).toHaveCount(0);
        expect(await readFaults(page, PLACES)).toEqual(CLEAN);
        expect(await readPieceOverlaps(page)).toEqual([]);
        expect(await readOverlapsWith(page, 'field-road-hero')).toEqual([]);
        const hud = (await page.getByTestId('daily-trial-hud').boundingBox())!;
        for (const id of ['world-hud', 'log-sheet-open']) {
            const above = (await page.getByTestId(id).boundingBox())!;
            expect(above.y + above.height, id).toBeLessThanOrEqual(hud.y + 0.5);
        }

        // 가방은 영웅 화면이고, 시련의 네 갈래뿐이다
        await page.getByTestId('control-open-bag').click();
        await expect(page.getByTestId('hero-stage')).toBeVisible();
        await expect(page.locator('[data-testid^="hero-group-"]')).toHaveCount(2);
        await page.getByTestId('mobile-console-return-log').click();

        await page.getByTestId('daily-trial-leave').click();
        await page.getByTestId('daily-trial-leave-confirm').click();
        await expect(page.getByTestId('daily-trial-result')).toHaveAttribute('data-outcome', 'left');
        await page.getByTestId('daily-trial-return').click();
        await expect(page.getByTestId('town-world')).toBeVisible({ timeout: 8_000 });
        const after = (await readState(page)).player;
        expect({ ...after, dailyTrialDays: [] }).toEqual({ ...before, dailyTrialDays: [] });
    });
}

test('조우 → 전투(시련 줄은 이름 줄 위에 남는다) → 마지막 지도의 문 → 완주 → 마을', async ({ page }) => {
    test.setTimeout(150_000);
    await openRun(page, { width: 390, height: 844 });
    await enterTrial(page);
    for (let attempt = 0; attempt < 8 && (await readState(page)).gameState !== 'combat'; attempt += 1) {
        const skip = page.getByTestId('relic-choice-skip');
        if (await skip.isVisible()) await skip.click();
        await page.locator('[data-field-shape] [data-node-state="next"]').first().press('Enter').catch(() => undefined);
        await page.waitForTimeout(1_200);
    }
    expect((await readState(page)).gameState).toBe('combat');
    const attack = page.locator('[data-combat-action="attack"]');
    await expect(attack).toBeInViewport({ ratio: 1 });
    const hud = (await page.getByTestId('daily-trial-hud').boundingBox())!;
    for (const id of ['persistent-status-bar', 'log-sheet-open']) {
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.y, id).toBeGreaterThanOrEqual(hud.y + hud.height - 0.5);
    }
    expect(await seedTrial(page, 'door')).toBe(true);
    await fightOn(page);
    // 조우를 끝낸 뒤 마지막 지도의 마당에 선다 — 결과 카드가 떴으면 닫는다
    if (!(await page.getByTestId('daily-trial-result').isVisible())) {
        const door = page.getByTestId('field-summit-door');
        const close = page.getByTestId('post-combat-close');
        await expect(door.or(close).first()).toBeVisible({ timeout: 8_000 });
        if (await close.isVisible()) await close.click();
        await door.click({ timeout: 8_000 });
        await page.getByTestId('event-choice-0').click();
        await expect(attack).toBeVisible({ timeout: 8_000 });
        await fightOn(page);
    }
    await expect(page.getByTestId('daily-trial-result')).toHaveAttribute('data-outcome', 'cleared');
    await page.getByTestId('daily-trial-return').click();
    await expect(page.getByTestId('town-world')).toBeVisible({ timeout: 8_000 });
    expect((await readState(page)).player.dailyTrialDays[0]).toMatchObject({ day: DAY, tries: 1, best: { cleared: true, maps: 3 } });
});
