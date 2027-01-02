import { test, expect, type Locator } from '@playwright/test';
import { startE2ERun } from './testHelpers';

const findUndersizedText = (root: Locator) => root.locator('*').evaluateAll((elements) => elements.flatMap((element) => {
    const hasOwnText = [...element.childNodes].some((node) => (
        node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())
    ));
    if (!hasOwnText || !(element instanceof HTMLElement) || element.offsetParent === null) return [];
    const fontSize = Number.parseFloat(getComputedStyle(element).fontSize);
    return fontSize < 11 ? [{ text: element.textContent?.trim() || '', fontSize }] : [];
}));

test.describe('Expedition return debrief', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedExpeditionDebriefScenario?.());
    });

    test('첫 귀환 요약을 읽고 닫은 뒤 마을에서 다시 연다', async ({ page }) => {
        const debrief = page.getByTestId('expedition-debrief-card');
        await expect(debrief).toBeVisible({ timeout: 8_000 });
        await expect(debrief).toContainText('원정 귀환');
        await expect(debrief).toContainText('고요한 숲 · 11분');
        await expect(debrief).toContainText('전투');
        await expect(debrief).toContainText('4회');
        await expect(debrief).toContainText('+185');
        await expect(debrief).toContainText('레벨 19 → 20');
        await expect(debrief).toContainText('경험 획득');
        await expect(debrief).toContainText('생명');
        await expect(debrief).not.toContainText(/\b(?:LV|EXP|HP)\b/);
        await expect(page.getByTestId('expedition-debrief-items')).toContainText('초급 회복 물약 x2');
        await expect(page.getByTestId('expedition-debrief-quests')).toContainText('첫 숲길 조사');
        await expect(page.getByTestId('expedition-debrief-story')).toContainText('돌아오는 것도 모험이다');

        // 직업 여정은 접어 둔다 — 펼치면 그대로 읽힌다.
        const journey = page.getByTestId('class-journey-summary');
        await expect(journey).toBeHidden();
        await page.getByTestId('expedition-debrief-journey').locator('summary').click();
        await expect(journey).toBeVisible();
        await expect(journey).toContainText('이 직업으로 남긴 것');
        await expect(journey).toContainText('전사');
        await expect(journey).toContainText('강화 배시');
        await expect(journey).not.toContainText('기절 배시');
        await expect(journey).toContainText('성검 에테르니아');
        await expect(journey).toContainText('고대 호수의 수호신');
        await expect(journey).toContainText('신성한 호수');
        await expect(page.getByTestId('class-journey-encounter')).toHaveText(
            '사건의 흔적 · 뿌리 아래 공명 결계 · 결계의 흐름을 이어 둔다',
        );

        const player = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player);
        expect(player.job).toBe('전사');
        expect(player.level).toBe(20);
        // 2026-10 Wave 58: 전사 패시브 "최대 HP +80"은 직업 세트 배율 뒤에 더한다(703 → 699).
        expect(player.hp).toBe(699);
        expect(player.maxHp).toBe(699);

        const recommendation = page.getByTestId('expedition-return-recommendation');
        // 2026-12 화면 정리 C: 이름표 없이 무엇이 기다리는지만 말한다(할 일은 단추가 말한다).
        await expect(recommendation).not.toContainText('이어서 할 일');
        await expect(recommendation).toContainText('첫 번째 여정의 보상이 기다리고 있습니다.');

        const primaryAction = page.getByTestId('expedition-debrief-primary-action');
        await expect(primaryAction).toHaveAttribute('data-return-action', 'claim_quest');
        await expect(primaryAction).toContainText('임무 보상 받기');

        const bounds = await debrief.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.y).toBeGreaterThanOrEqual(0);
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);

        const widths = await page.evaluate(() => ({
            viewport: window.innerWidth,
            document: document.documentElement.scrollWidth,
        }));
        expect(widths.document).toBeLessThanOrEqual(widths.viewport);
        expect(await findUndersizedText(debrief)).toEqual([]);

        await debrief.screenshot({
            path: 'playtest-artifacts/expedition-return-flow/mobile-return-action.png',
            animations: 'disabled',
        });

        const sequenceBeforeClose = await page.evaluate(() => (
            JSON.parse(window.render_game_to_text?.() || '{}').player.classJourneySequence
        ));

        await primaryAction.click();
        await expect(debrief).toBeHidden();

        const stateAfterClaim = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));
        expect(stateAfterClaim.player.claimedQuestIds).toContain(80);
        expect(stateAfterClaim.player.storyMilestones.seen).toContain('first_safe_return');
        expect(stateAfterClaim.player.storyMilestones.pending).not.toContain('first_safe_return');

        const history = page.getByTestId('control-last-expedition');
        await expect(history).toBeVisible();
        await expect(history).toHaveText('지난 원정');
        await expect(history).toHaveAccessibleName(/지난 원정 · 고요한 숲.*전투 4 · 탐험 6 · 경험 \+185/);
        expect(await findUndersizedText(history)).toEqual([]);

        await history.click();
        await expect(debrief).toBeVisible();
        await expect(page.getByTestId('expedition-debrief-story')).toHaveCount(0);
        await expect(page.getByTestId('expedition-debrief-primary-action')).toHaveAttribute('data-return-action', 'open_quest_board');

        const sequenceAfterReopen = await page.evaluate(() => (
            JSON.parse(window.render_game_to_text?.() || '{}').player.classJourneySequence
        ));
        expect(sequenceAfterReopen).toBe(sequenceBeforeClose);
    });

    test('전직 milestone 이야기를 한 번만 보여 준다', async ({ page }) => {
        await page.getByTestId('expedition-debrief-close-icon').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedMilestoneStoryScenario?.());

        const story = page.getByTestId('milestone-story-card');
        await expect(story).toBeVisible();
        await expect(story).toHaveAttribute('data-story-id', 'first_job_change');
        await expect(story).toContainText('싸우는 방식에 이름이 생겼다');
        expect(await findUndersizedText(story)).toEqual([]);
        await page.waitForTimeout(350);

        await page.screenshot({
            path: 'playtest-artifacts/expedition-return-flow/mobile-job-change-story.png',
            fullPage: false,
        });

        await page.getByTestId('milestone-story-close').click();
        await expect(story).toBeHidden();

        const stateAfterClose = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));
        expect(stateAfterClose.player.storyMilestones.seen).toContain('first_job_change');
        expect(stateAfterClose.player.storyMilestones.pending).not.toContain('first_job_change');
    });

    test('첫 패배 이야기를 확인한 뒤 다시 시작해도 완료 기록을 보존한다', async ({ page }) => {
        await page.getByTestId('expedition-debrief-close-icon').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedFirstDeathStoryScenario?.());

        const story = page.getByTestId('run-summary-milestone-story');
        await expect(story).toBeVisible();
        await expect(story).toHaveAttribute('data-story-id', 'first_death');
        await expect(story).toContainText('끝난 자리에도 무언가는 남는다');
        expect(await findUndersizedText(story)).toEqual([]);
        // 2026-10 Wave 110: 사망 화면의 남는 것 / 새로 시작하는 것(Wave 109 표)도 모바일 가독성 하한 안이다.
        const persistentGrowth = page.getByTestId('run-summary-persistent-growth');
        await expect(page.getByTestId('run-summary-kept')).toContainText('정수로 새긴 영구 성장');
        // 2026-10 Wave 125: 전설 각인 발견은 사망에도 남는다(도감은 새로 시작한다).
        await expect(page.getByTestId('run-summary-kept')).toContainText('전설 각인 수집');
        await expect(page.getByTestId('run-summary-reset')).toContainText('도감');
        expect(await findUndersizedText(persistentGrowth)).toEqual([]);

        await story.scrollIntoViewIfNeeded();
        await page.waitForTimeout(550);
        await page.screenshot({
            path: 'playtest-artifacts/expedition-return-flow/mobile-first-death-story.png',
            fullPage: false,
        });

        await page.getByTestId('run-summary-restart').click();
        await expect(page.getByTestId('intro-start-button')).toBeVisible();

        const stateAfterRestart = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));
        expect(stateAfterRestart.player.storyMilestones.seen).toContain('first_death');
        expect(stateAfterRestart.player.storyMilestones.pending).not.toContain('first_death');
    });

    test('쓰러진 순간 뒤 기록 카드 — 쓰러뜨린 적 · 회차 최고 레벨 · 모은 계승 정수, 거울을 열고 닫아도 기록 카드로 돌아온다', async ({ page }) => {
        await page.getByTestId('expedition-debrief-close-icon').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.());

        // 감사 GF-03: 기록 카드 전에 짧은 순간 — 누르면 곧바로 넘어간다.
        const beat = page.getByTestId('death-beat');
        await expect(beat).toBeVisible();
        await expect(beat).toContainText('쓰러졌습니다');
        await beat.click();
        await expect(beat).toHaveCount(0);

        const card = page.getByTestId('run-summary-card');
        await expect(card).toBeVisible();
        // 감사 CL-04 · CL-11
        // 2026-12 화면 정리 C: 상대의 이름 · 남은 생명은 무대 위 막대이고, 0인 수치 · 자세한 기록은 처음에 보이지 않는다.
        const killer = page.getByTestId('run-summary-killed-by');
        await expect(killer).toBeVisible();
        await expect(killer.getByTestId('run-summary-killer-hp')).toContainText('남은 생명 38%');
        await expect(killer.getByRole('meter')).toHaveCount(1);
        await expect(page.getByTestId('run-summary-notes')).toBeHidden();
        await page.getByTestId('run-summary-details').locator('summary').click();
        await expect(page.getByTestId('run-summary-notes')).toBeVisible();
        await expect(page.getByTestId('run-summary-best-level')).toContainText('이번 회차 최고 레벨 21');
        await expect(page.getByTestId('run-summary-essence-gained')).toContainText('1,240');
        expect(await findUndersizedText(card)).toEqual([]);

        // 감사 CL-02: 사망 화면에서 곧바로 에테르 거울.
        const openMirror = page.getByTestId('run-summary-open-mirror');
        await openMirror.scrollIntoViewIfNeeded();
        // 카드가 들어오는 움직임(크기 0.97 → 1)이 끝난 뒤의 높이를 잰다.
        await expect.poll(async () => (await openMirror.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
        await openMirror.click();
        await expect(page.getByTestId('mirror-panel')).toBeVisible();
        await page.getByTestId('mirror-panel-close').click();
        await expect(page.getByTestId('mirror-panel')).toHaveCount(0);
        await expect(card).toBeVisible();
    });

    test('움직임 줄이기에서는 쓰러진 순간 없이 기록 카드를 바로 보인다', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.getByTestId('expedition-debrief-close-icon').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.());
        await expect(page.getByTestId('run-summary-card')).toBeVisible();
        await expect(page.getByTestId('death-beat')).toHaveCount(0);
    });
});

// 2026-11 B1 · B6 (명세 docs/CHAPTER_RECAP_DEATH_LORE_SPEC_2026-11.md §4.2): 원정 정리 시트의 장 결산 · 사망 화면의 돌기둥의 증언.
const findClippedText = (root: Locator) => root.locator('*').evaluateAll((elements) => elements.flatMap((element) => {
    if (!(element instanceof HTMLElement) || element.offsetParent === null) return [];
    const hasOwnText = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));
    if (!hasOwnText) return [];
    const style = getComputedStyle(element);
    const clipsX = element.scrollWidth > element.clientWidth + 1 && style.overflowX !== 'visible';
    const clipsY = element.scrollHeight > element.clientHeight + 1 && style.overflowY !== 'visible';
    const ellipsis = style.textOverflow === 'ellipsis' && element.scrollWidth > element.clientWidth + 1;
    return clipsX || clipsY || ellipsis ? [element.textContent?.trim() || ''] : [];
}));

const countGoldPrimary = (root: Locator) => root.evaluate((node) => node.querySelectorAll('[data-variant="primary"]').length);

for (const width of [375, 390, 430]) {
    test.describe(`Chapter recap · death lore @${width}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width, height: 844 });
            await startE2ERun(page);
        });

        test('원정 정리 시트 맨 위에 그 원정의 장 결산 — 최신 2칸 + 외 1장, 넘침 · 잘림 0, 11px 이상, 금빛 주 행동 1개', async ({ page }) => {
            expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedChapterRecapScenario?.())).toBe(true);
            const debrief = page.getByTestId('expedition-debrief-card');
            await expect(debrief).toBeVisible({ timeout: 8_000 });
            const recap = page.getByTestId('debrief-chapter-recap');
            await expect(recap).toBeVisible();
            const cards = page.getByTestId('debrief-chapter-recap-card');
            await expect(cards).toHaveCount(2);
            await expect(cards.first()).toContainText('3장');
            await expect(cards.nth(1)).toContainText('2장');
            await expect(page.getByTestId('debrief-chapter-recap-more')).toBeVisible();
            await expect(recap).toContainText('전사');
            await expect(recap).not.toContainText(/\b(?:LV|Lv|EXP|HP)\b/);

            const widths = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
            expect(widths.document).toBeLessThanOrEqual(widths.viewport);
            expect(await findUndersizedText(recap)).toEqual([]);
            expect(await findClippedText(recap)).toEqual([]);
            expect(await countGoldPrimary(debrief)).toBe(1);

            await debrief.screenshot({ path: `playtest-artifacts/expedition-return-flow/chapter-recap-${width}.png`, animations: 'disabled' });
        });

        for (const lore of ['new', 'known'] as const) {
            test(`사망 화면의 돌기둥의 증언 — ${lore === 'new' ? '새 증언' : '이미 들은 증언'}, 잘림 0 · 11px 이상`, async ({ page }) => {
                await page.emulateMedia({ reducedMotion: 'reduce' });
                await page.evaluate((state) => window.__AETHERIA_TEST_API__?.injectRunSummary?.(state), lore);
                const card = page.getByTestId('run-summary-card');
                await expect(card).toBeVisible();
                const panel = page.getByTestId('run-summary-death-lore');
                await expect(panel).toBeVisible();
                await expect(panel).toHaveAttribute('data-lore-new', lore === 'new' ? 'true' : 'false');
                await expect(panel).toContainText(lore === 'new' ? '새 증언' : '이미 들은 증언');
                await expect(page.getByTestId('run-summary-death-lore-count')).toHaveText(/^\d+\/\d+$/);
                expect(await findUndersizedText(panel)).toEqual([]);
                expect(await findClippedText(panel)).toEqual([]);
                const widths = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
                expect(widths.document).toBeLessThanOrEqual(widths.viewport);
                await panel.scrollIntoViewIfNeeded();
                await panel.screenshot({ path: `playtest-artifacts/expedition-return-flow/death-lore-${lore}-${width}.png`, animations: 'disabled' });
            });
        }

        test('증언이 없는 사망 요약에는 칸을 그리지 않는다', async ({ page }) => {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.('none'));
            await expect(page.getByTestId('run-summary-card')).toBeVisible();
            await expect(page.getByTestId('run-summary-death-lore')).toHaveCount(0);
        });
    });
}

test.describe('Class Journey encounter discovery', () => {
    test('지역 사건 선택을 안전 귀환 뒤 직업 여정에 한 번 기록한다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);

        expect(await page.evaluate(() => (
            window.__AETHERIA_TEST_API__?.seedBoundedEncounterScenario?.(
                '고요한 숲',
                'forest-root-resonance',
            )
        ))).toBe(true);

        const before = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));
        await page.getByTestId('event-choice-list').getByRole('button').nth(0).click();
        await page.getByTestId('control-move').click();
        await page.getByTestId('control-route-option-시작의 마을').click();

        const discovery = page.getByTestId('class-journey-encounter');
        await expect(discovery).toHaveText(
            '사건의 흔적 · 뿌리 아래 공명 결계 · 결계의 흐름을 이어 둔다',
        );
        await expect(discovery).toHaveCount(1);

        const returned = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));
        expect(returned.player.classJourneySequence).toBe(
            (before.player.classJourneySequence || 0) + 1,
        );

        await page.evaluate(({ expeditionId }) => {
            window.__AETHERIA_TEST_API__?.resolveBoundedEncounterChoice?.(
                'forest-root-resonance',
                'anchor-root-ward',
                expeditionId,
                1,
            );
        }, { expeditionId: before.player.activeExpeditionId });
        expect(await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'))).toEqual(returned);

        await expect(page.getByTestId('expedition-debrief-primary-action')).toBeVisible();
        await page.getByTestId('expedition-debrief-close-icon').click();
        await page.getByTestId('control-last-expedition').click();
        await expect(page.getByTestId('class-journey-encounter')).toHaveCount(1);

        const widths = await page.evaluate(() => ({
            viewport: window.innerWidth,
            document: document.documentElement.scrollWidth,
        }));
        expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    });
});
