import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { openTownFacilities, startE2ERun } from './testHelpers';

const VIEWPORTS = [
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
] as const;

const findUndersizedText = (root: Locator) => root.locator('*').evaluateAll((elements) => elements.flatMap((element) => {
    const hasOwnText = [...element.childNodes].some((node) => (
        node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())
    ));
    if (!hasOwnText || !(element instanceof HTMLElement) || element.offsetParent === null) return [];

    const fontSize = Number.parseFloat(getComputedStyle(element).fontSize);
    return fontSize < 11
        ? [{ text: element.textContent?.trim() || '', fontSize }]
        : [];
}));

const expectNoHorizontalOverflow = async (page: Page, root: Locator) => {
    const appShell = page.locator('[data-app-shell]');

    await expect.poll(async () => root.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.left >= -1 && bounds.right <= window.innerWidth + 1;
    }), { timeout: 4_000 }).toBe(true);

    const geometry = await root.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return {
            left: bounds.left,
            right: bounds.right,
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
            viewportWidth: window.innerWidth,
            documentWidth: document.documentElement.scrollWidth,
        };
    });
    const shellGeometry = await appShell.evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollLeft: element.scrollLeft,
        scrollWidth: element.scrollWidth,
    }));

    expect(geometry.left).toBeGreaterThanOrEqual(-1);
    expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
    expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth);
    expect(shellGeometry.scrollLeft).toBe(0);
    expect(shellGeometry.scrollWidth).toBeLessThanOrEqual(shellGeometry.clientWidth);
};

const expectReadableSurface = async (page: Page, root: Locator) => {
    await expect(root).toBeVisible({ timeout: 8_000 });
    expect(await findUndersizedText(root)).toEqual([]);
    await expectNoHorizontalOverflow(page, root);
};

const expectTouchTarget = async (target: Locator, minimum = 44) => {
    await expect(target).toBeVisible();
    const bounds = await target.boundingBox();
    expect(bounds).not.toBeNull();
    // 등장 움직임 중에는 소수 자리로 잰다(44px 단추가 43.99994) — 0.01px은 계산 오차다
    expect(bounds!.height).toBeGreaterThanOrEqual(minimum - 0.01);
    expect(bounds!.width).toBeGreaterThanOrEqual(minimum - 0.01);
};

const columnCount = (grid: Locator) => grid.evaluate((element) => (
    getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length
));

const expectTransientEffectsSettled = async (page: Page) => {
    await expect(page.getByTestId('level-up-banner')).toBeHidden({ timeout: 4_000 });
    await expect(page.getByTestId('damage-number')).toBeHidden({ timeout: 4_000 });
};

const expectRouteBranchesWithinMap = async (map: Locator) => {
    const geometry = await map.getByTestId('map-topology').evaluate((topology) => {
        const bounds = topology.getBoundingClientRect();
        const branches = [...topology.querySelectorAll('.aether-route-topology-branch')].map((branch) => {
            const branchBounds = branch.getBoundingClientRect();
            return { left: branchBounds.left, right: branchBounds.right };
        });
        return { left: bounds.left, right: bounds.right, branches };
    });

    for (const branch of geometry.branches) {
        expect(branch.left).toBeGreaterThanOrEqual(geometry.left - 1);
        expect(branch.right).toBeLessThanOrEqual(geometry.right + 1);
    }
};

for (const viewport of VIEWPORTS) {
    test(`${viewport.width}x${viewport.height} 핵심 원정 화면이 읽기 크기와 폭을 지킨다`, async ({ browser, baseURL }) => {
        const context = await browser.newContext({
            ...devices['iPhone 12'],
            baseURL: baseURL || 'http://localhost:4173',
            viewport: { ...viewport },
            screen: { ...viewport },
        });
        const page = await context.newPage();

        try {
            await startE2ERun(page);
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario?.());

            const preparation = page.getByTestId('control-expedition-prep');
            await expectReadableSurface(page, preparation);
            await expectTouchTarget(page.getByTestId('control-town-primary').locator('button'));
            // 2026-11 고도화 E2: 오늘의 임무 한 줄 — 원정 준비 카드 머리 줄, 11px 하한 · 가로 넘침 없음.
            await expect(page.getByTestId('control-town-daily')).toContainText('오늘의 임무');
            await expectReadableSurface(page, page.getByTestId('control-town-daily'));

            await page.getByTestId('control-quests').click();
            const questBoard = page.getByTestId('quest-board-panel');
            await expectReadableSurface(page, questBoard);
            await expectTouchTarget(page.getByTestId('quest-board-start-operation').first());
            // 2026-12 묶음 B: 받은 임무가 없으면 구역을 그리지 않는다. 곧 열릴 임무는 접혀 있고 누르면 펼쳐진다.
            await expect(questBoard.getByTestId('quest-board-active')).toHaveCount(0);
            const bountySection = questBoard.getByTestId('quest-board-bounty');
            await expect(bountySection).toBeVisible();
            await expect(questBoard.getByTestId('quest-board-backlog')).toHaveCount(0);
            const lockedMissions = questBoard.getByTestId('quest-board-locked');
            await expect(lockedMissions).toBeVisible();
            await expect(lockedMissions.getByTestId('quest-locked-row').first()).toBeHidden();
            if (viewport.width === 390) {
                const bountyBounds = await bountySection.boundingBox();
                const lockedBounds = await lockedMissions.boundingBox();
                expect(bountyBounds).not.toBeNull();
                expect(lockedBounds).not.toBeNull();
                expect(bountyBounds!.y + bountyBounds!.height).toBeLessThanOrEqual(viewport.height);
                expect(lockedBounds!.y).toBeLessThan(viewport.height);
            }
            await expectTransientEffectsSettled(page);
            if (viewport.width === 390) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/quest-board-390x844.png' });
            }

            const lockedToggle = lockedMissions.getByTestId('quest-board-locked-toggle');
            await expectTouchTarget(lockedToggle);
            await lockedToggle.click();
            await expect(lockedMissions.getByTestId('quest-locked-row').first()).toBeVisible();
            await expectReadableSurface(page, questBoard);

            const firstMission = page.getByTestId('quest-featured-list').getByTestId('quest-decision-row').first();
            await firstMission.getByTestId('quest-board-start-operation').click();
            await expectReadableSurface(page, preparation);
            if (viewport.width === 390) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/expedition-prep-390x844.png' });
            }

            const startExpedition = page.getByTestId('control-expedition-start');
            await expectTouchTarget(startExpedition);
            await startExpedition.click();

            const missionTracker = page.getByTestId('control-mission-tracker');
            await expectReadableSurface(page, missionTracker);
            await expect(missionTracker.getByText('0/3', { exact: true })).toHaveCount(1);
            await expect(missionTracker.getByTestId('control-expedition-focus-list')).toHaveCount(0);
            // 2026-11 화면 B안: 지도 위 임무 카드는 얇은 띠다 — 제목 · 다음 걸음 · 진행 수만. 장소는 상태 표시줄, 귀환은 지도 · 경로 판이 보인다.
            await expect(missionTracker).toHaveAttribute('data-compact', 'true');
            await expect(missionTracker.getByTestId('control-mission-context')).toHaveCount(0);
            await expect(page.getByTestId('persistent-status-bar')).toContainText('고요한 숲');
            const missionBounds = await missionTracker.boundingBox();
            expect(missionBounds).not.toBeNull();
            expect(missionBounds!.height).toBeLessThanOrEqual(96);
            if (viewport.width === 390) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/mission-tracker-390x844.png' });
            }

            await page.getByTestId('control-map-open').click();
            const map = page.getByTestId('map-navigator');
            await expectReadableSurface(page, map);
            await expectTouchTarget(page.getByTestId('map-move-selected'));
            expect(await columnCount(page.getByTestId('map-route-forecast'))).toBe(4);
            await expectRouteBranchesWithinMap(map);
            // 2026-09 G10: 목적지 배지를 선택 카드만이 아니라 전체 경로 목록의 모든 행에서
            //   읽을 수 있어야 한다. 좁은 화면에서도 가로 넘침 없이 들어가는지 확인한다.
            await page.getByTestId('map-world-list-toggle').click();
            const rowBadges = map.getByTestId('map-row-badges');
            if (await rowBadges.count() > 0) {
                await expect(rowBadges.first()).toBeVisible({ timeout: 4_000 });
                await expectNoHorizontalOverflow(page, rowBadges.first());
            }
            await page.getByTestId('map-world-list-toggle').click();
            if (viewport.width === 390) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/map-390x844.png' });
            }

            await page.getByTestId('mobile-console-return-log').click();
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false));
            const combat = page.getByTestId('combat-focus-panel');
            await expectReadableSurface(page, combat);
            // Wave 133: 전투 중 상태 표시줄도 11px 하한 안이다. 2026-12 화면 다듬기 묶음 D: 이름 · 레벨 한 줄이라 무대가 그만큼 크다(이전 60px 카드).
            const combatBar = page.getByTestId('persistent-status-bar');
            await expectReadableSurface(page, combatBar);
            await expect(combatBar).not.toContainText('전투 중');
            expect((await combatBar.boundingBox())!.height).toBeLessThanOrEqual(30);
            // 2026-11: 적 레벨 배지(시드 장면의 적은 레벨 2 · 접두어 레벨 없음)도 상태 표시줄 안에서 같은 하한을 지킨다.
            await expect(page.getByTestId('enemy-level-badge')).toHaveText('레벨 2');
            for (const action of ['attack', 'skill', 'item', 'escape']) {
                await expectTouchTarget(page.getByTestId(`combat-action-${action}`));
            }
            const combatIcon = combat.locator('.aether-combat-action-icon').first();
            const iconBounds = await combatIcon.boundingBox();
            expect(iconBounds).not.toBeNull();
            expect(iconBounds!.width).toBeGreaterThanOrEqual(28);
            expect(iconBounds!.height).toBeGreaterThanOrEqual(28);
            if (viewport.width === 390) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/combat-390x844.png' });
            }

            // 2026-11 B1: 결산 칸이 있는 원정 정리 시트(seedExpeditionDebriefScenario + 장 결산 셋) — 결산 칸도 이 화면 목록에 든다.
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedChapterRecapScenario?.());
            const debrief = page.getByTestId('expedition-debrief-card');
            await expect(page.getByTestId('debrief-chapter-recap')).toBeVisible({ timeout: 8_000 });
            await expectReadableSurface(page, debrief);
            await expectTouchTarget(page.getByTestId('expedition-debrief-primary-action'));
            await expect(debrief).toHaveCSS('opacity', '1');
            await expect(debrief.locator('..')).toHaveCSS('opacity', '1');

            await page.screenshot({
                path: `playtest-artifacts/mobile-legibility/${viewport.width}x${viewport.height}.png`,
                fullPage: false,
            });
        } finally {
            await context.close();
        }
    });
}

// 2026-10 Wave 132(원장 §145, 소유자 결정 "두 화면 모두"): 고르는 화면(유물 선택 · 교체)과 돌아보는 화면(사망)도
//   11px 하한 · 가로 넘침 없음 안이다. 판단 칸 이름 · 조합 줄 · 교체할 유물의 효과 · 결과 분석 머리말 · 메모가 9 ~ 10px였다.
for (const viewport of VIEWPORTS) {
    test(`${viewport.width}x${viewport.height} 유물 선택 · 교체 · 사망 화면도 읽기 크기와 폭을 지킨다`, async ({ browser, baseURL }) => {
        const context = await browser.newContext({
            ...devices['iPhone 12'],
            baseURL: baseURL || 'http://localhost:4173',
            viewport: { ...viewport },
            screen: { ...viewport },
        });
        const page = await context.newPage();

        try {
            await startE2ERun(page);

            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRelicChoice?.());
            const choice = page.getByTestId('relic-choice-panel');
            await expect(page.getByTestId('relic-choice-decision-strip')).toBeVisible({ timeout: 8_000 });
            await expectReadableSurface(page, choice);
            await page.getByTestId('relic-choice-skip').click();
            await expect(choice).toBeHidden({ timeout: 8_000 });

            const replace = await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRelicReplaceChoice?.());
            expect(replace).toBeTruthy();
            await expect(page.getByTestId('relic-replace-options')).toBeVisible({ timeout: 8_000 });
            await expectReadableSurface(page, page.getByTestId('relic-choice-panel'));
            await page.getByTestId('relic-choice-skip').click();
            await expect(page.getByTestId('relic-choice-panel')).toBeHidden({ timeout: 8_000 });

            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.());
            const summary = page.getByTestId('run-summary-card');
            await expect(summary).toBeVisible({ timeout: 8_000 });
            // 2026-12 화면 정리 C: 결과 분석 · 메모는 접혀 있다 — 펼친 글까지 함께 잰다.
            await expectTouchTarget(page.getByTestId('run-summary-details').locator('summary'));
            await page.getByTestId('run-summary-details').locator('summary').click();
            await expect(page.getByTestId('run-summary-notes')).toBeVisible();
            await expect(page.getByTestId('run-summary-unrecorded-branches')).toBeVisible();
            await expect(summary).toHaveCSS('opacity', '1');
            await expectReadableSurface(page, summary);
            if (viewport.width === 375) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/run-summary-375x667.png' });
            }
        } finally {
            await context.close();
        }
    });
}

// 2026-10 Wave 133(원장 §146, 소유자 결정 "위치를 둘째 줄로"): 상태 표시줄 · 기록 창 · 기록 탭 11개 · 상점 · 귀환 브리핑도
//   11px 하한 안이다. 상점의 구매 판단 줄이 9px, 기록 탭 이름이 10px, 기록 창 배지가 8px였다. 상태 표시줄의 위치는 첫 줄에서
//   줄어드는 칸이라 여섯 글자 이상 이름이면 375 · 390px에서 지역 이름이 거의 다 잘렸다 — 이제 둘째 줄이고 줄이지 않는다.
const ARCHIVE_TABS = ['equipment', 'inventory', 'quest', 'achievements', 'skills', 'map', 'stats', 'codex', 'pass', 'graves', 'system'] as const;
const LONG_NAME = '열여섯글자의아주긴모험가이름이다';

for (const viewport of VIEWPORTS) {
    test(`${viewport.width}x${viewport.height} 상태 표시줄 · 기록 창 · 기록 탭 · 상점 · 귀환 브리핑도 읽기 크기와 폭을 지킨다`, async ({ browser, baseURL }) => {
        const context = await browser.newContext({
            ...devices['iPhone 12'],
            baseURL: baseURL || 'http://localhost:4173',
            viewport: { ...viewport },
            screen: { ...viewport },
        });
        const page = await context.newPage();

        try {
            await startE2ERun(page, { name: LONG_NAME });

            const bar = page.getByTestId('persistent-status-bar');
            await expectReadableSurface(page, bar);
            const location = page.getByTestId('status-location');
            await expect(location).toBeVisible();
            const locationFits = await location.evaluate((element) => (
                element.getBoundingClientRect().width > 0 && element.scrollWidth <= element.clientWidth + 0.5
            ));
            expect(locationFits).toBe(true);
            await expect(page.getByTestId('status-context-line').getByTestId('status-location')).toHaveCount(1);
            // 띠는 빠른 칸이 없으면 자리를 쓰지 않는다 — 기록의 입구는 무대 위 단추(44px)다.
            await expectTouchTarget(page.getByTestId('log-sheet-open'));
            // 2026-12 V2: 띠에는 줄이 없다 — 기록 배지는 '지난 소식' 시트에서 읽는다.
            await page.getByTestId('log-sheet-open').click();
            const sheet = page.getByTestId('log-sheet');
            await expect(sheet.getByTestId('log-type-badge').first()).toBeVisible();
            await expectReadableSurface(page, sheet);
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0);

            await page.getByTestId('status-character-chip').click();
            const archive = page.getByTestId('mobile-archive-console');
            for (const tab of ARCHIVE_TABS) {
                await page.getByTestId(`archive-tab-${tab}`).click();
                await expect(page.getByTestId(`archive-tab-${tab}`)).toHaveAttribute('data-active', 'true');
                await expectReadableSurface(page, archive);
            }
            await page.getByTestId('mobile-console-return-log').click();

            await openTownFacilities(page);
            await page.getByTestId('control-market').click();
            const shop = page.getByTestId('shop-panel');
            await expectReadableSurface(page, shop);
            await page.getByTestId('shop-equipment-detail-toggle').click();
            await expect(page.getByTestId('shop-equipment-disclosure')).toHaveAttribute('data-equipment-view', 'full');
            await expectReadableSurface(page, shop);
            await shop.getByRole('button', { name: '판매', exact: true }).first().click();
            await expectReadableSurface(page, shop);
            if (viewport.width === 375) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/shop-sell-375x667.png' });
            }

            await page.evaluate(() => window.__AETHERIA_TEST_API__?.showReturnBriefingScenario?.());
            const briefing = page.getByTestId('return-briefing-card');
            await expect(page.getByTestId('return-briefing-resume')).toBeVisible({ timeout: 8_000 });
            await expectReadableSurface(page, briefing);
            await expectReadableSurface(page, bar);
            if (viewport.width === 375) {
                await page.screenshot({ path: 'playtest-artifacts/mobile-legibility/return-briefing-375x667.png' });
            }

            // 2026-12 화면 다듬기 묶음 D: 전투 중 한 줄 상태 표시줄도 열여섯 글자 이름을 줄이지 않고, 보스의 한 방 숫자가 내 생명 칸을 넘치지 않는다.
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(true));
            await expect(page.getByTestId('combat-player-hp-threat')).toBeVisible({ timeout: 8_000 });
            await expectReadableSurface(page, bar);
            await expect(bar).toHaveAttribute('data-status-surface', 'line');
            await expect(bar.getByText(LONG_NAME, { exact: true })).toBeVisible();
            await expectReadableSurface(page, page.getByTestId('combat-player-vitals'));
        } finally {
            await context.close();
        }
    });
}

test('선명하게 모드는 확대 변형 없이 본문 크기와 행간을 높인다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);

    const bodyText = page.getByTestId('control-expedition-prep').locator('.aether-type-body').first();
    const standard = await bodyText.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
            fontSize: Number.parseFloat(style.fontSize),
            lineHeight: Number.parseFloat(style.lineHeight),
        };
    });

    await page.getByTestId('status-character-chip').click();
    await page.locator('[data-testid$="-tab-system"]').first().click();
    await page.getByTestId('readability-mode-high').click();
    await expect(page.locator('[data-app-shell]')).toHaveAttribute('data-readability-mode', 'high');
    await page.getByTestId('mobile-console-return-log').click();

    const high = await bodyText.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
            fontSize: Number.parseFloat(style.fontSize),
            lineHeight: Number.parseFloat(style.lineHeight),
            transform: style.transform,
        };
    });

    expect(high.fontSize).toBeGreaterThan(standard.fontSize);
    expect(high.lineHeight).toBeGreaterThan(standard.lineHeight);
    expect(high.transform).toBe('none');
    await expectReadableSurface(page, page.getByTestId('control-expedition-prep'));
});
