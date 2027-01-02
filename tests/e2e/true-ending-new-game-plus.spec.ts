import { expect, test, type Page } from '@playwright/test';
import { stayOnClassicScreen } from './classicScreen';
import type { TrueEndingJourneySnapshot } from '../../src/hooks/useGameTestApi';

const TRUE_ENDING_URL = '/?e2e=1&deviceQa=true-ending-journey';
const PRODUCTION_SAVE_SENTINELS = Object.freeze({
    'aetheria.game.snapshot.v1': 'release-complete-v1-sentinel',
    'aetheria.game.snapshot.v2.primary': 'release-complete-v2-primary-sentinel',
    'aetheria.game.snapshot.v2.staged': 'release-complete-v2-staged-sentinel',
});

// W8-Z6: window.__AETHERIA_TEST_API__?.getTrueEndingJourneySnapshot?.()의 반환은
//   `TrueEndingJourneySnapshot | undefined`(옵셔널 체이닝) — e2e 실행 중엔 항상
//   존재하므로 이 헬퍼 한 곳에서만 non-null로 좁혀, 모든 호출부가 직접 필드를
//   읽을 수 있게 한다(개별 호출부를 고치지 않는다).
const snapshot = (page: Page): Promise<TrueEndingJourneySnapshot> => page.evaluate(() => (
    window.__AETHERIA_TEST_API__?.getTrueEndingJourneySnapshot?.()
)) as Promise<TrueEndingJourneySnapshot>;

const bootTrueEndingJourney = async (page: Page) => {
    await page.addInitScript((sentinels) => {
        for (const [key, value] of Object.entries(sentinels)) {
            window.localStorage.setItem(key, value);
        }
    }, PRODUCTION_SAVE_SENTINELS);
    await stayOnClassicScreen(page);
    await page.goto(TRUE_ENDING_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('combat-action-attack')).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await snapshot(page))?.enemy?.baseName).toBe('마왕');
};

const clickAttackWithSeed = async (page: Page, seed: number) => {
    const armed = await page.evaluate((value) => (
        window.__AETHERIA_TEST_API__?.armNextCombatSeed?.(value)
    ), seed);
    expect(armed).toBe(true);
    await page.getByTestId('combat-action-attack').click();
};

const dismissLegendaryDropIfPresent = async (page: Page) => {
    const overlay = page.getByTestId('legendary-drop-overlay');
    if (await overlay.isVisible().catch(() => false)) await overlay.click();
};

const defeatDemonKing = async (page: Page) => {
    await clickAttackWithSeed(page, 1);
    await expect.poll(async () => (await snapshot(page))?.enemy?.baseName).toBe('원시의 신');
    await dismissLegendaryDropIfPresent(page);
    const state = await snapshot(page);
    expect(state.gameState).toBe('combat');
    expect(state.primalShards).toBe(0);
    expect(state.demonKingSlain).toBe(4);
    expect(state.trueEndingSeen).toBe(false);
};

const defeatTrueBoss = async (page: Page) => {
    const weakened = await page.evaluate(() => (
        window.__AETHERIA_TEST_API__?.weakenTrueBossForJourney?.()
    ));
    expect(weakened).toBe(true);
    await expect.poll(async () => (await snapshot(page))?.enemy?.hp).toBe(1);
    await clickAttackWithSeed(page, 2);
    await expect(page.getByTestId('true-ending-screen')).toBeVisible({ timeout: 12_000 });
    const state = await snapshot(page);
    expect(state.gameState).toBe('true_ending');
    expect(state.trueEndingSeen).toBe(true);
    expect(state.primalShards).toBe(0);
    expect(state.heartCount).toBe(1);
    expect(state.endgameReceiptKey).toBeTruthy();
};

const flushJourney = async (page: Page) => {
    await page.evaluate(async () => {
        await window.__AETHERIA_TEST_API__?.flushLocalSave?.();
    });
};

const setSafeArea = (page: Page) => page.evaluate(() => {
    document.documentElement.style.setProperty('--aether-safe-area-top', '47px');
    document.documentElement.style.setProperty('--aether-safe-area-bottom', '34px');
});

const assertTrueEndingGeometry = async (
    page: Page,
    viewport: { width: number; height: number },
) => {
    await setSafeArea(page);
    const screen = page.getByTestId('true-ending-screen');
    const confirm = page.getByTestId('true-ending-confirm');
    await confirm.scrollIntoViewIfNeeded();
    await expect(confirm).toBeInViewport();

    const geometry = await screen.evaluate((root) => {
        const bounds = root.getBoundingClientRect();
        const buttons = [...root.querySelectorAll<HTMLElement>('button')];
        const confirmButton = root.querySelector<HTMLElement>('[data-testid="true-ending-confirm"]');
        const confirmBounds = confirmButton?.getBoundingClientRect();
        const style = getComputedStyle(root);
        return {
            viewport: { width: window.innerWidth, height: window.innerHeight },
            documentWidth: document.documentElement.scrollWidth,
            bounds: {
                top: Math.round(bounds.top),
                bottom: Math.round(bounds.bottom),
                left: Math.round(bounds.left),
                right: Math.round(bounds.right),
            },
            localOverflow: root.scrollWidth - root.clientWidth,
            paddingTop: Number.parseFloat(style.paddingTop),
            paddingBottom: Number.parseFloat(style.paddingBottom),
            minButtonHeight: Math.min(...buttons.map((button) => button.getBoundingClientRect().height)),
            confirmBounds: confirmBounds ? {
                top: Math.round(confirmBounds.top),
                bottom: Math.round(confirmBounds.bottom),
                left: Math.round(confirmBounds.left),
                right: Math.round(confirmBounds.right),
            } : null,
        };
    });

    expect(geometry.viewport).toEqual(viewport);
    expect(geometry.documentWidth).toBeLessThanOrEqual(viewport.width);
    expect(geometry.localOverflow).toBeLessThanOrEqual(1);
    expect(geometry.bounds).toEqual({
        top: 0,
        bottom: viewport.height,
        left: 0,
        right: viewport.width,
    });
    expect(geometry.paddingTop).toBeGreaterThanOrEqual(47);
    expect(geometry.paddingBottom).toBeGreaterThanOrEqual(34);
    expect(geometry.minButtonHeight).toBeGreaterThanOrEqual(44);
    expect(geometry.confirmBounds?.top).toBeGreaterThanOrEqual(0);
    expect(geometry.confirmBounds?.bottom).toBeLessThanOrEqual(viewport.height);
    expect(geometry.confirmBounds?.left).toBeGreaterThanOrEqual(0);
    expect(geometry.confirmBounds?.right).toBeLessThanOrEqual(viewport.width);
};

const assertProductionSavesUntouched = async (page: Page) => {
    const values = await page.evaluate((keys) => Object.fromEntries(
        keys.map((key) => [key, window.localStorage.getItem(key)]),
    ), Object.keys(PRODUCTION_SAVE_SENTINELS));
    expect(values).toEqual(PRODUCTION_SAVE_SENTINELS);
};

/** 진 엔딩 배경의 지금 — 돌문이 제목 칸 위에 온전히 보이는지, 줄이 늘 때 제목 칸이 움직이는지, 불빛이 꺼졌는지 */
const readEndingScene = (page: Page) => page.getByTestId('true-ending-scene').evaluate((scene) => {
    const title = document.querySelector('[data-testid="true-ending-screen"] h1')!.parentElement!.getBoundingClientRect();
    const glow = scene.querySelector('.ae-town-gate-glow')!.getBoundingClientRect();
    const { endingPillars, endingSky, endingGate } = (scene as HTMLElement).dataset;
    return {
        state: `${endingPillars} ${endingSky} ${endingGate}`,
        lines: document.querySelectorAll('[data-testid="true-ending-narrative"] p').length,
        titleTop: Math.round(title.top),
        gateCenter: { x: glow.left + glow.width / 2, y: glow.top + glow.height / 2 },
        litPillars: [...scene.querySelectorAll('.ae-ending-pillar')].filter((light) => Number(getComputedStyle(light).opacity) > 0.05).length,
        dawn: Number(getComputedStyle(scene.querySelector('.ae-ending-dawn')!).opacity),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
});

test.describe('진 엔딩의 배경은 글과 함께 간다', () => {
    for (const viewport of [{ width: 375, height: 667 }, { width: 430, height: 932 }, { width: 1440, height: 900 }]) {
        test(`먼 돌기둥이 꺼지고 날이 밝고 언덕의 돌문만 남는다 (${viewport.width}px)`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await bootTrueEndingJourney(page);
            await defeatDemonKing(page);
            await defeatTrueBoss(page);
            await expect.poll(async () => (await readEndingScene(page)).lines, { timeout: 6_000 }).toBe(1);
            // 제목 칸의 등장 움직임(1.5초)이 끝난 자리 — 다음 줄(1.8초 뒤) 앞이다.
            await page.waitForTimeout(1_500);
            const first = await readEndingScene(page);
            expect(first.state).toBe('lit night still');
            expect(first.litPillars).toBeGreaterThan(0);
            expect(first.dawn).toBe(0);

            await expect.poll(async () => (await readEndingScene(page)).state, { timeout: 12_000 }).toBe('out dawn calling');
            await expect(page.getByTestId('true-ending-screen')).toHaveAttribute('data-reveal-state', 'complete', { timeout: 6_000 });
            await expect.poll(async () => (await readEndingScene(page)).dawn, { timeout: 6_000 }).toBe(1);
            const last = await readEndingScene(page);
            expect(last.litPillars).toBe(0);
            expect(Math.abs(last.titleTop - first.titleTop), '줄이 늘어도 제목 칸은 제자리다').toBeLessThanOrEqual(2);
            expect(last.gateCenter.x).toBeGreaterThan(0);
            expect(last.gateCenter.x).toBeLessThan(viewport.width);
            expect(last.gateCenter.y).toBeGreaterThan(0);
            expect(last.gateCenter.y, '돌문은 제목 칸 위나 옆에서 보인다').toBeLessThan(viewport.width < 1024 ? last.titleTop : viewport.height / 2);
            expect(last.overflow).toBeLessThanOrEqual(0);
            await page.screenshot({ path: `output/playwright/visual-first/true-ending-${viewport.width}.png` });
        });
    }
});

test.describe('True Ending → New Game+ production journey', () => {
    test('completed quests have distinct accessible reward actions', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await bootTrueEndingJourney(page);
        await defeatDemonKing(page);
        await defeatTrueBoss(page);
        await flushJourney(page);
        await page.addInitScript(() => {
            const key = 'aetheria.device-qa.true-ending-journey.snapshot.v1';
            const saved = JSON.parse(window.localStorage.getItem(key)!);
            saved.player.quests.push({ id: 86, progress: 10, isBounty: false });
            window.localStorage.setItem(key, JSON.stringify(saved));
        });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('true-ending-screen')).toBeVisible();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.triggerPlatformBack?.());
        await expect(page.getByTestId('true-ending-pending-quest-86')).toBeVisible();
        await expect(page.getByTestId('true-ending-pending-quest-87')).toBeVisible();
        const finalQuest = page.getByRole('button', { name: '세계의 끝 보상 받기', exact: true });
        const riftQuest = page.getByRole('button', { name: '에테르의 균열 보상 받기', exact: true });
        await expect(finalQuest).toBeVisible();
        await expect(riftQuest).toBeVisible();
        await finalQuest.click();
        await expect(finalQuest).toBeHidden();
        await expect(riftQuest).toBeVisible();
        await expect(page.getByTestId('true-ending-confirm')).toBeDisabled();
        await assertProductionSavesUntouched(page);
    });

    test('390x844: production combat, platform back, reload and duplicate confirmation stay atomic', async ({ page }) => {
        const viewport = { width: 390, height: 844 };
        await page.setViewportSize(viewport);
        await bootTrueEndingJourney(page);
        const initial = await snapshot(page);
        // 이 시나리오는 항상 classJourney를 시드하므로(seedTrueEndingJourneyScenario) null이 아니다.
        const initialClassJourney = initial.classJourney!;
        const migratedClassJourney = {
            ...initialClassJourney,
            version: 2,
            byJob: Object.fromEntries(Object.entries(initialClassJourney.byJob).map(([job, record]) => [
                job,
                { ...(record as object), encounterDiscoveries: [] },
            ])),
        };
        expect(initialClassJourney.version).toBe(1);

        await defeatDemonKing(page);
        await flushJourney(page);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('combat-action-attack')).toBeVisible({ timeout: 20_000 });
        await expect.poll(async () => (await snapshot(page))?.enemy?.baseName).toBe('원시의 신');
        const reloadedBoss = await snapshot(page);
        expect(reloadedBoss.primalShards).toBe(0);
        expect(reloadedBoss.classJourney).toEqual(migratedClassJourney);
        expect(reloadedBoss.settings).toEqual(initial.settings);

        await defeatTrueBoss(page);
        const endingBeforeReload = await snapshot(page);
        await flushJourney(page);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('true-ending-screen')).toBeVisible({ timeout: 20_000 });
        const restoredEnding = await snapshot(page);
        expect(restoredEnding.endgameReceiptKey).toBe(endingBeforeReload.endgameReceiptKey);
        expect(restoredEnding.heartIds).toEqual(endingBeforeReload.heartIds);
        expect(restoredEnding.heartCount).toBe(1);
        expect(restoredEnding.classJourney).toEqual(migratedClassJourney);
        expect(restoredEnding.settings).toEqual(initial.settings);

        const backHandled = await page.evaluate(() => (
            window.__AETHERIA_TEST_API__?.triggerPlatformBack?.()
        ));
        expect(backHandled).toBe(true);
        await expect(page.getByTestId('true-ending-screen')).toHaveAttribute('data-reveal-state', 'complete');
        await assertTrueEndingGeometry(page, viewport);
        await expect(page.getByTestId('true-ending-pending-quest-87')).toBeVisible();
        await expect(page.getByTestId('true-ending-pending-reward-guidance')).toBeVisible();
        await expect(page.getByTestId('true-ending-confirm')).toBeDisabled();
        await page.getByTestId('true-ending-claim-quest-87').click();
        await expect(page.getByTestId('true-ending-pending-quests')).toBeHidden();
        await expect(page.getByTestId('true-ending-confirm')).toBeEnabled();
        const claimedBeforeAscension = await snapshot(page);
        expect(claimedBeforeAscension.claimedQuestIds).toContain(87);
        expect(claimedBeforeAscension.activeQuestIds).not.toContain(87);

        await page.evaluate(() => {
            const button = document.querySelector<HTMLButtonElement>('[data-testid="true-ending-confirm"]');
            button?.click();
            button?.click();
        });
        await expect(page.getByTestId('true-ending-screen')).toBeHidden({ timeout: 10_000 });
        const ascended = await snapshot(page);
        expect(ascended.gameState).toBe('idle');
        expect(ascended.level).toBe(1);
        expect(ascended.prestigeRank).toBe(4);
        expect(ascended.primalShards).toBe(0);
        expect(ascended.trueEndingSeen).toBe(true);
        expect(ascended.heartCount).toBe(0);
        // 2026-10 Wave 108: 계승하면 임무를 처음부터 다시 한다 — 수령 기록도 새 여정에는 없다.
        expect(ascended.claimedQuestIds).not.toContain(87);
        expect(ascended.activeQuestIds).not.toContain(87);
        expect(ascended.endgameReceiptKey).toBe(endingBeforeReload.endgameReceiptKey);
        expect(ascended.classJourney).toEqual(migratedClassJourney);
        expect(ascended.settings).toEqual(initial.settings);
        expect(ascended.titles.filter((title: string) => title === ascended.activeTitle)).toHaveLength(1);

        await flushJourney(page);
        const savedJourney = await page.evaluate(() => JSON.parse(
            window.localStorage.getItem('aetheria.device-qa.true-ending-journey.snapshot.v1') || 'null',
        ));
        expect(savedJourney?.player?.meta?.prestigeRank).toBe(4);
        expect(savedJourney?.player?.stats?.claimedQuestIds).not.toContain(87);
        expect(savedJourney?.player?.quests?.some((quest: { id: number }) => quest.id === 87)).toBe(false);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect.poll(() => page.evaluate(() => JSON.parse(
            window.render_game_to_text?.() || '{}',
        ).bootStage)).toBe('ready');
        await expect.poll(async () => (await snapshot(page))?.gameState).toBe('idle');
        const finalReload = await snapshot(page);
        expect(finalReload.prestigeRank).toBe(4);
        expect(finalReload.heartCount).toBe(0);
        expect(finalReload.claimedQuestIds).not.toContain(87);
        expect(finalReload.activeQuestIds).not.toContain(87);
        expect(finalReload.endgameReceiptKey).toBe(endingBeforeReload.endgameReceiptKey);
        expect(finalReload.classJourney).toEqual(migratedClassJourney);
        expect(finalReload.settings).toEqual(initial.settings);
        await assertProductionSavesUntouched(page);

        await expect(page.getByRole('region', { name: '원정 준비' })).toBeVisible({ timeout: 10_000 });
        await expect(page.getByRole('button', { name: '이동', exact: true })).toBeEnabled();
        await expect.poll(() => page.getByRole('region', { name: '원정 준비' }).evaluate((element) => {
            for (let node: Element | null = element; node; node = node.parentElement) {
                if (Number(getComputedStyle(node).opacity) < 1) return false;
            }
            return true;
        })).toBe(true);
        await expect(page.getByRole('region', { name: '원정 준비' })).toBeInViewport();
        await page.screenshot({
            path: 'playtest-artifacts/long-term-progression-audit/true-ending-new-game-plus-390x844.png',
            fullPage: false,
        });
    });

    test('375x667: reduced motion reveals the complete ending without a forced wait', async ({ page }) => {
        const viewport = { width: 375, height: 667 };
        await page.setViewportSize(viewport);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await bootTrueEndingJourney(page);
        await defeatDemonKing(page);
        await defeatTrueBoss(page);

        await expect(page.getByTestId('true-ending-screen')).toHaveAttribute('data-reveal-state', 'complete');
        await expect(page.getByTestId('true-ending-skip')).toBeHidden();
        await expect(page.getByTestId('true-ending-pending-quest-87')).toBeVisible();
        await expect(page.getByTestId('true-ending-confirm')).toBeDisabled();
        // 2026-10 Wave 100: 실제 마왕 처치가 회차 규칙을 정복했고, 정복 각인이 이번 회차의 새 각인으로 잡힌다.
        await expect(page.getByTestId('true-ending-cycle-summary')).toBeVisible();
        await expect(page.getByTestId('true-ending-cycle-rule')).toContainText('정복 · 칭호');
        await expect(page.getByTestId('true-ending-cycle-signatures')).toContainText('새 전설 각인');
        // 2026-10 Wave 134(원장 §147): 화면 이름은 '진 엔딩' · '계승'이고, 남는 것 · 새로 시작하는 것은 계승 화면과 같은 표다.
        const ending = page.getByTestId('true-ending-screen');
        await expect(ending.getByRole('heading', { level: 1 })).toHaveText('진 엔딩');
        const guidance = page.getByTestId('true-ending-new-game-plus-guidance');
        await expect(guidance).toContainText('다음 여정에 남는 것');
        await expect(guidance).toContainText('전설 각인 수집');
        await expect(guidance).toContainText('처음부터 다시');
        await expect(page.getByTestId('true-ending-confirm')).toHaveText('계승하고 새 여정');
        await expect(page.getByTestId('true-ending-continue')).toHaveText('현재 여정 계속');
        await expect(ending).not.toContainText(/New Game|True Ending|Legendary/u);
        await assertTrueEndingGeometry(page, viewport);
        await page.getByTestId('true-ending-continue').click();
        await expect(page.getByTestId('true-ending-screen')).toBeHidden({ timeout: 10_000 });
        const continued = await snapshot(page);
        expect(continued.gameState).toBe('idle');
        expect(continued.activeQuestIds).toContain(87);
        expect(continued.claimedQuestIds).not.toContain(87);
        await flushJourney(page);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect.poll(async () => (await snapshot(page))?.gameState).toBe('idle');
        await expect(page.getByTestId('true-ending-screen')).toBeHidden();
        const restoredJourney = await snapshot(page);
        expect(restoredJourney.activeQuestIds).toContain(87);
        expect(restoredJourney.claimedQuestIds).not.toContain(87);
        await assertProductionSavesUntouched(page);
    });

    test('430x932: first-frame skip exposes a reachable New Game+ action', async ({ page }) => {
        const viewport = { width: 430, height: 932 };
        await page.setViewportSize(viewport);
        await bootTrueEndingJourney(page);
        await defeatDemonKing(page);
        await defeatTrueBoss(page);

        const skip = page.getByTestId('true-ending-skip');
        await expect(skip).toBeVisible();
        await expect(skip).toHaveCSS('min-height', '44px');
        await skip.click();
        await expect(page.getByTestId('true-ending-screen')).toHaveAttribute('data-reveal-state', 'complete');
        await assertTrueEndingGeometry(page, viewport);
        await assertProductionSavesUntouched(page);
    });
});
