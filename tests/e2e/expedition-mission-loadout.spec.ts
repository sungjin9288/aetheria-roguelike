import { expect, test } from '@playwright/test';
import { startE2ERun } from './testHelpers';

const readPlayer = (page: any) => page.evaluate(() => {
    const state = window.render_game_to_text?.();
    return state ? JSON.parse(state).player : null;
});

test('마을에서 고른 원정 임무 3개가 출정 snapshot, 필드 tracker, Map에 동일하게 유지된다', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedExpeditionMissionLoadoutScenario?.());

    // 게시판으로 가는 단추는 화면에 하나다(원정 준비 카드의 '원정 임무 구성'은 같은 곳으로 갔다).
    await expect(page.getByTestId('control-quests')).toHaveCount(1);
    await page.getByTestId('control-quests').click();
    const board = page.getByTestId('quest-board-panel');
    await expect(board).toBeVisible({ timeout: 8_000 });
    await expect(board).toContainText('3/3');

    const selectedRow = page.getByTestId('quest-active-row').filter({ hasText: '멧돼지 사냥' });
    const replacementRow = page.getByTestId('quest-active-row').filter({ hasText: '평원의 코볼트' });
    await expect(selectedRow.getByTestId('quest-board-toggle-expedition-focus')).toHaveAttribute('data-focus-selected', 'true');
    await expect(replacementRow.getByTestId('quest-board-toggle-expedition-focus')).toBeDisabled();

    await selectedRow.getByTestId('quest-board-toggle-expedition-focus').click();
    await expect(replacementRow.getByTestId('quest-board-toggle-expedition-focus')).toBeEnabled();
    await replacementRow.getByTestId('quest-board-toggle-expedition-focus').click();
    await expect(board).toContainText('3/3');
    await expect(page.getByTestId('level-up-banner')).toBeHidden({ timeout: 5_000 });
    await page.screenshot({ path: 'playtest-artifacts/expedition-mission-loadout/quest-board.png' });

    await page.getByTestId('quest-board-close').click();
    const preparation = page.getByTestId('control-expedition-prep');
    // 목적지 이름은 목표와 출발 단추가 말한다 — 같은 이름을 세 번째 칸에 다시 적지 않는다.
    await expect(preparation).toContainText('고요한 숲으로 출발');
    await expect(preparation).toContainText('목표');
    await expect(preparation).toContainText('고요한 숲에서 슬라임 추적 · 외 2건');
    await expect(preparation).not.toContainText('멧돼지 사냥');
    await expect(preparation.getByTestId('control-expedition-focus-list')).toHaveCount(0);
    await page.screenshot({ path: 'playtest-artifacts/expedition-mission-loadout/expedition-prep.png' });

    await page.getByTestId('control-expedition-start').click();
    await expect.poll(() => readPlayer(page)).toMatchObject({
        loc: '고요한 숲',
        expeditionFocusQuestIds: [80, 1, 3],
        activeExpeditionFocusQuestIds: [80, 1, 3],
    });

    // 2026-11 화면 B안: 지도 위 임무 카드는 얇은 띠다 — 지금 임무의 제목 · 다음 걸음 · 진행 수만(원정 목록은 임무 탭).
    // 고른 세 임무가 원정에 실렸는지는 위의 상태 단언(`activeExpeditionFocusQuestIds`)이 잡는다.
    const tracker = page.getByTestId('control-mission-tracker');
    await expect(tracker).toHaveAttribute('data-compact', 'true');
    await expect(tracker).toContainText('고요한 숲에서 슬라임 추적');
    await expect(tracker.getByTestId('control-expedition-focus-list')).toHaveCount(0);
    await page.screenshot({ path: 'playtest-artifacts/expedition-mission-loadout/field-tracker.png' });

    await page.getByTestId('control-map-open').click();
    const map = page.getByTestId('map-navigator');
    await expect(map).toBeVisible();
    await expect(map.locator('[aria-label*="임무 경로"]').first()).toBeVisible();
    await page.screenshot({ path: 'playtest-artifacts/expedition-mission-loadout/map.png' });
});
