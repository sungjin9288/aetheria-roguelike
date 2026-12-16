import { test, expect } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * E2E: Explore 버튼 흐름.
 *
 * 시작의 마을은 안전지대라 탐험이 비활성이다. 다른 지역으로 이동한 뒤 탐험 흐름을 검증한다.
 * cycle 58: 핵심 게임플레이 진입점 검증.
 */
test.describe('Explore flow', () => {
    test.beforeEach(async ({ page }) => {
        await startE2ERun(page);
    });

    test('마을에서는 결과 없는 탐험을 숨기고 이동만 노출', async ({ page }) => {
        const explore = page.getByTestId('control-explore');
        const move = page.getByTestId('control-move');
        await expect(explore).toHaveCount(0);
        await expect(move).toBeVisible({ timeout: 5_000 });
        await expect(move).toHaveAccessibleName('이동');
        await expect(page.getByTestId('control-map-signal')).toBeVisible({ timeout: 5_000 });

        await page.getByTestId('control-expedition-start').click();
        // 2026-12 노드 지도 전환: 첫 사냥 지역(고요한 숲)은 탐험 단추 대신 오르는 지도다 — 노드를 눌러 조우하면 탐험 1회다.
        //   새 캐릭터는 길 지도로 그린다(기본 켬, 원장 §202).
        await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-shape', 'road', { timeout: 5_000 });
        await expect(explore).toHaveCount(0);
    });

    test('이동 버튼 클릭 → 이동 가능 지역 노출', async ({ page }) => {
        const move = page.getByTestId('control-move');
        await expect(move).toBeVisible({ timeout: 8_000 });
        await move.click();
        // 이동 메뉴는 시작의 마을의 인접 지역(고요한 숲 등) 노출
        await expect(page.locator('text=/고요한 숲|이동|취소/').first()).toBeVisible({ timeout: 5_000 });
    });
});
