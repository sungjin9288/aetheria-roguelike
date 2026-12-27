import { test, expect } from '@playwright/test';
import { stayOnClassicScreen } from './classicScreen';
import { startE2ERun, exploreOnce } from './testHelpers';

/**
 * E2E: Intro 화면 → 캐릭터 시작 flow.
 *
 * ?e2e=1 플래그로 Firebase 익명 인증 스킵 (헤드리스 환경 안정성).
 * cycle 58.
 */
test.describe('Intro flow', () => {
    test('페이지 로드 시 Intro 화면 노출', async ({ page }) => {
        await stayOnClassicScreen(page);
        await page.goto('/?e2e=1');
        const introInput = page.getByTestId('intro-name-input');
        await expect(introInput).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText('돌아올 때마다, 봉인은 마른다', { exact: true })).toBeVisible();
        await expect(page.getByTestId('intro-location')).toHaveText('시작의 마을');
        await expect(page.getByTestId('intro-start-button')).toHaveText('모험 시작');

        const background = page.getByTestId('intro-background');
        await expect(background).toBeVisible();
        await expect.poll(() => background.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);

        const layout = await page.evaluate(() => {
            const intro = document.querySelector<HTMLElement>('[data-testid="intro-screen"]');
            const controls = document.querySelector<HTMLElement>('[data-testid="intro-controls"]');
            const startButton = document.querySelector<HTMLElement>('[data-testid="intro-start-button"]');
            if (!intro || !controls || !startButton) throw new Error('Intro layout not ready');

            const introBounds = intro.getBoundingClientRect();
            const controlsBounds = controls.getBoundingClientRect();
            const buttonBounds = startButton.getBoundingClientRect();
            return {
                introHeight: introBounds.height,
                controlsBottom: controlsBounds.bottom,
                buttonHeight: buttonBounds.height,
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
            };
        });

        expect(layout.introHeight).toBeGreaterThanOrEqual(layout.viewportHeight - 1);
        expect(layout.controlsBottom).toBeLessThanOrEqual(layout.viewportHeight + 1);
        expect(layout.buttonHeight).toBeGreaterThanOrEqual(48);
        expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);

        const challengeSettings = page.getByTestId('intro-challenge-settings');
        await expect(challengeSettings).not.toHaveAttribute('open', '');
        await expect(page.getByTestId('intro-challenge-halfHp')).toBeHidden();
    });

    test('도전 설정은 선택 사항으로 접혀 있고 필요할 때만 펼친다', async ({ page }) => {
        await stayOnClassicScreen(page);
        await page.goto('/?e2e=1');

        const challengeSettings = page.getByTestId('intro-challenge-settings');
        await challengeSettings.locator('summary').click();
        await expect(challengeSettings).toHaveAttribute('open', '');

        const halfHp = page.getByTestId('intro-challenge-halfHp');
        await expect(halfHp).toBeVisible();
        await expect(halfHp).toHaveAttribute('aria-pressed', 'false');
        await halfHp.click();
        await expect(halfHp).toHaveAttribute('aria-pressed', 'true');
    });

    test('Intro에서 시작 버튼 클릭 → Dashboard 진입', async ({ page }) => {
        await stayOnClassicScreen(page);
        await page.goto('/?e2e=1');

        const introInput = page.getByTestId('intro-name-input');
        await expect(introInput).toBeVisible({ timeout: 15_000 });

        const startButton = page.getByTestId('intro-start-button');
        await expect(startButton).toBeVisible();
        // 다듬기(2026-10-30): 새 여정의 생명은 정해지는 것이지 회복이 아니다 — 첫 화면에 회복 숫자('+27')가 뜨던 결함.
        await page.evaluate(() => {
            const seen: string[] = [];
            (window as unknown as { __damageNumbersSeen: string[] }).__damageNumbersSeen = seen;
            new MutationObserver(() => {
                document.querySelectorAll('[data-testid="damage-number"]').forEach((node) => seen.push(node.textContent || ''));
            }).observe(document.body, { childList: true, subtree: true });
        });
        await startButton.click();

        // Intro 입력창 사라지고 게임 진입
        await expect(introInput).toBeHidden({ timeout: 15_000 });
        await expect(page.getByTestId('persistent-status-bar')).toBeVisible({ timeout: 15_000 });
        await expect(page.getByTestId('relic-choice-panel')).toBeHidden();
        await expect(page.getByTestId('control-town-primary')).toContainText('고요한 숲으로 첫 출발');
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => (window as unknown as { __damageNumbersSeen: string[] }).__damageNumbersSeen)).toEqual([]);
    });

    test('StatusBar에 레벨 표시 (게임 부트 완료)', async ({ page }) => {
        await startE2ERun(page);
        const statusBar = page.getByTestId('persistent-status-bar');
        await expect(statusBar).toContainText(/레벨 \d+/);
    });

    test('첫 출발 전에 첫 스토리 임무가 자동으로 이어진다', async ({ page }) => {
        await startE2ERun(page);

        const preparation = page.getByTestId('control-expedition-prep');
        await expect(preparation).toContainText('고요한 숲 탐험 1번');

        const primary = page.getByTestId('control-town-primary');
        await expect(primary).toHaveAttribute('data-town-primary-kind', 'open_move');
        await expect(primary).toContainText('고요한 숲으로 첫 출발');

        await primary.getByRole('button').click();
        await expect(page.getByTestId('control-mission-tracker')).toContainText('0/1');

        // 2026-10 Wave 127(소유자 결정): 첫 탐험은 강제 이야기를 띄우지 않는다 — 조용한 결과 씨앗으로 고정한다.
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextExploreSeed?.(8));
        await exploreOnce(page);
        const completedMission = page.getByTestId('control-mission-tracker');
        await expect(completedMission).toHaveAttribute('data-tracker-kind', 'claimable');
        await expect(completedMission.getByText('마을에서 보상 받기', { exact: true })).toHaveCount(1);
        // 원정 중에는 받을 수 없다 — 누를 수 없는 단추를 그리지 않는다.
        await expect(completedMission.getByRole('button')).toHaveCount(0);

        const geometry = await page.evaluate(() => {
            const shell = document.querySelector<HTMLElement>('[data-app-shell]');
            if (!shell) throw new Error('App shell not found');
            const shellBounds = shell.getBoundingClientRect();
            return {
                pageX: window.scrollX,
                documentWidth: document.documentElement.scrollWidth,
                viewportWidth: window.innerWidth,
                shellLeft: shellBounds.left,
                shellRight: shellBounds.right,
                shellScrollLeft: shell.scrollLeft,
                shellWidth: shell.scrollWidth,
                shellViewport: shell.clientWidth,
            };
        });
        expect(geometry.pageX).toBe(0);
        expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth);
        expect(geometry.shellLeft).toBeGreaterThanOrEqual(-1);
        expect(geometry.shellRight).toBeLessThanOrEqual(geometry.viewportWidth + 1);
        expect(geometry.shellScrollLeft).toBe(0);
        expect(geometry.shellWidth).toBeLessThanOrEqual(geometry.shellViewport);
    });
});
