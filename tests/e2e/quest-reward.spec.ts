import { test, expect } from '@playwright/test';
import { startE2ERun } from './testHelpers';

test('마을의 완료 임무 트래커에서 보상을 바로 수령한다', async ({ page }) => {
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedClaimableQuestScenario?.());

    const claimButton = page.getByTestId('control-claim-quest-reward');
    await expect(claimButton).toBeVisible({ timeout: 8_000 });
    await expect(claimButton).toBeEnabled();
    await expect(claimButton).toContainText('보상 받기');
    await claimButton.evaluate((button) => {
        if (!(button instanceof HTMLElement)) return;
        button.click();
        button.click();
    });

    await expect(claimButton).toBeHidden({ timeout: 8_000 });
    await expect.poll(async () => page.evaluate(() => {
        const state = window.render_game_to_text?.();
        if (!state) return null;
        const parsed = JSON.parse(state);
        return {
            exp: parsed.player?.exp,
            gold: parsed.player?.gold,
            questCount: parsed.player?.questCount,
            seasonXp: parsed.player?.seasonXp,
            completionLogs: parsed.logTail?.filter((log: { text: string }) => log.text === '임무 완료: 슬라임 소탕').length,
        };
    })).toEqual({ exp: 150, gold: 300, questCount: 0, seasonXp: 30, completionLogs: 1 });
});

test('첫 이야기 다음에는 짧은 일반 토벌을 먼저 추천한다', async ({ page }) => {
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario?.());

    await page.getByTestId('control-quests').click();
    await expect(page.getByTestId('quest-board-panel')).toBeVisible({ timeout: 8_000 });

    await expect(page.getByTestId('quest-featured-list')).toContainText('추천 임무');
    const firstRecommendation = page.getByTestId('quest-featured-list').getByTestId('quest-decision-row').first();
    await expect(firstRecommendation.getByTestId('quest-board-start-operation')).toHaveText('수락');
    await expect(firstRecommendation).toContainText('슬라임 소탕 (0/3)');
    await expect(firstRecommendation).not.toContainText('슬라임 3마리 처치');
    await expect(firstRecommendation).not.toContainText('보스 임무');
    await expect(firstRecommendation).not.toContainText('거미떼 퇴치');
});

test('추천 임무 버튼이 같은 frame에 두 번 눌려도 임무와 안내는 한 번만 추가된다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario?.());

    await page.getByTestId('control-quests').click();
    const acceptButton = page.getByTestId('quest-featured-list')
        .getByTestId('quest-decision-row')
        .first()
        .getByTestId('quest-board-start-operation');
    await expect(acceptButton).toBeVisible({ timeout: 8_000 });
    await acceptButton.evaluate((button) => {
        if (!(button instanceof HTMLElement)) return;
        button.click();
        button.click();
    });

    await expect(page.getByTestId('quest-board-panel')).toBeHidden({ timeout: 8_000 });
    await expect.poll(async () => page.evaluate(() => {
        const state = window.render_game_to_text?.();
        if (!state) return null;
        const parsed = JSON.parse(state);
        return {
            questCount: parsed.player?.questCount,
            expeditionFocusQuestIds: parsed.player?.expeditionFocusQuestIds,
            acceptedLogs: parsed.logTail?.filter((log: { text: string }) => log.text === '임무 수락: 슬라임 소탕').length,
        };
    })).toEqual({ questCount: 1, expeditionFocusQuestIds: [1], acceptedLogs: 1 });
});

test('진행 중인 긴 임무를 손실 확인 후 포기할 수 있다', async ({ page }) => {
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAbandonableQuestScenario?.());

    await page.getByTestId('control-quests').click();
    await expect(page.getByTestId('quest-board-panel')).toBeVisible({ timeout: 8_000 });

    const activeMission = page.getByTestId('quest-active-row').filter({ hasText: '거미떼 퇴치' });
    await expect(activeMission).toContainText('2/10');
    await activeMission.getByTestId('quest-board-abandon-mission').click();
    await expect(activeMission.getByTestId('quest-board-abandon-warning')).toContainText('지금까지의 진행도 2/10이 사라집니다.');

    await activeMission.getByTestId('quest-board-abandon-cancel').click();
    await expect(activeMission).toBeVisible();
    await activeMission.getByTestId('quest-board-abandon-mission').click();
    await activeMission.getByTestId('quest-board-abandon-confirm').click();

    await expect(activeMission).toBeHidden({ timeout: 8_000 });
    await expect.poll(async () => page.evaluate(() => {
        const state = window.render_game_to_text?.();
        return state ? JSON.parse(state).player?.questCount : null;
    })).toBe(0);
});

test('현상수배는 정확한 보상 · 귀환 기준과 진행 수치를 한 줄에 모은다', async ({ page }) => {
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedActiveBountyPresentationScenario?.());

    await page.getByTestId('control-quests').click();
    const bounty = page.getByTestId('quest-active-row').filter({ hasText: '[현상수배] 물의 정령 토벌' });
    await expect(bounty).toContainText('보상');
    await expect(bounty).toContainText('경험 16 · 골드 24');
    await expect(bounty).toContainText('귀환 기준');
    const progress = bounty.getByTestId('quest-operation-progress');
    await expect(progress).toHaveText('0/8');
    // 진행 수는 진행 막대 바로 옆이다.
    const [barBox, progressBox] = await Promise.all([
        progress.locator('xpath=preceding-sibling::*[1]').boundingBox(),
        progress.boundingBox(),
    ]);
    expect(barBox).not.toBeNull();
    expect(progressBox).not.toBeNull();
    expect(progressBox!.x - (barBox!.x + barBox!.width)).toBeLessThanOrEqual(12);
    await expect(bounty).not.toContainText('골드와 경험 획득');
    await bounty.screenshot({ path: 'playtest-artifacts/mobile-quest-expedition/active-bounty-compact.png' });
});

test('모바일 게시판 첫 화면에 추천 임무 3개의 핵심 판단 정보가 보인다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario?.());

    await page.getByTestId('control-quests').click();
    const featuredList = page.getByTestId('quest-featured-list');
    await expect(featuredList).toBeVisible({ timeout: 8_000 });
    const rows = featuredList.getByTestId('quest-decision-row');
    await expect(rows).toHaveCount(3);

    for (let index = 0; index < 3; index += 1) {
        const row = rows.nth(index);
        await expect(row).toContainText('목적지');
        await expect(row).toContainText('보상');
        // 받을 수 있는 줄은 위험과 수락, 아직 잠긴 미리보기 줄은 이유 하나를 보인다.
        if ((await row.getAttribute('data-quest-row-kind')) === 'locked-preview') {
            await expect(row.getByTestId('quest-lock-reason')).toBeVisible();
            await expect(row.getByRole('button')).toHaveCount(0);
        } else {
            await expect(row).toContainText('위험');
            await expect(row.getByTestId('quest-board-start-operation')).toBeVisible();
        }
        const bounds = await row.boundingBox();
        expect(bounds, `recommendation ${index + 1} should have geometry`).not.toBeNull();
        expect(bounds!.y).toBeGreaterThanOrEqual(0);
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
    }

    await expect(page.getByTestId('level-up-banner')).toBeHidden({ timeout: 4_000 });
    await expect(page.getByTestId('damage-number')).toBeHidden({ timeout: 4_000 });
    await page.screenshot({
        path: 'playtest-artifacts/mobile-quest-expedition/quest-board-compact.png',
        fullPage: false,
    });
});

test('추천 임무 수락 후 하나의 출발 버튼으로 목적 권역에 진입한다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario?.());

    await page.getByTestId('control-quests').click();
    const firstRecommendation = page.getByTestId('quest-featured-list').getByTestId('quest-decision-row').first();
    await expect(firstRecommendation).toContainText('슬라임 소탕');
    await firstRecommendation.getByTestId('quest-board-start-operation').click();

    const preparation = page.getByTestId('control-expedition-prep');
    await expect(preparation).toBeVisible({ timeout: 8_000 });
    await expect(preparation).toContainText('고요한 숲');
    await expect(preparation).toContainText('고요한 숲으로 출발');
    await expect(preparation).toContainText('목표');
    await expect(preparation).not.toContainText('자원');
    await expect(preparation).not.toContainText('장비');
    await expect(preparation).not.toContainText('귀환 기준');

    const startButton = page.getByTestId('control-expedition-start');
    await expect(startButton).toBeVisible();
    await expect(startButton).toBeEnabled();
    await expect(page.getByTestId('level-up-banner')).toBeHidden({ timeout: 4_000 });
    await expect(page.getByTestId('damage-number')).toBeHidden({ timeout: 4_000 });
    await page.screenshot({
        path: 'playtest-artifacts/mobile-quest-expedition/expedition-prep.png',
        fullPage: false,
    });
    await startButton.click();

    await expect.poll(async () => page.evaluate(() => {
        const state = window.render_game_to_text?.();
        return state ? JSON.parse(state).player?.loc : null;
    })).toBe('고요한 숲');
});
