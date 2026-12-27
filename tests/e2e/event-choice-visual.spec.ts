import { test, expect, type Locator } from '@playwright/test';
import { stayOnClassicScreen } from './classicScreen';
import { startE2ERun, exploreOnce } from './testHelpers';

// 이야기 카드의 줄은 카드 본문(스크롤 칸) 안에서 온전히 보여야 한다. chromium DPR3 에뮬레이션은 분수 레이아웃을 만들어
//   스크롤 칸 끝의 마지막 줄이 0.03px 잘린 것으로 재진다(CI Linux 글꼴에서 비율 0.9987) — 다른 넘침 검사와 같은
//   1px 허용치(서브픽셀은 가시 잘림이 아니다, system-settings-design.spec.ts)로 칸 · 화면 안을 본다.
async function expectStoryLineFullyVisible(line: Locator): Promise<void> {
    await line.scrollIntoViewIfNeeded();
    const box = await line.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const clip = node.closest('.ae-town-story-card-body')?.getBoundingClientRect();
        return {
            top: rect.top,
            bottom: rect.bottom,
            clipTop: Math.max(clip?.top ?? 0, 0),
            clipBottom: Math.min(clip?.bottom ?? window.innerHeight, window.innerHeight),
        };
    });
    expect(box.top).toBeGreaterThanOrEqual(box.clipTop - 1);
    expect(box.bottom).toBeLessThanOrEqual(box.clipBottom + 1);
}

test.describe('Event choice location continuity', () => {
    // 2026-10 Wave 127(소유자 결정 "처음 숲에서 이벤트로 새 길을 발견하는 기능 삭제 — 퀘스트를 통해 자동으로 알게"):
    //   첫 탐험은 이야기 화면을 띄우지 않고, 사라진 마법사의 단서는 첫 임무를 수령할 때 기록으로 이어진다.
    //   2026-11(원장 §162): 수령은 수정 동굴을 바로 알리지 않고 숲을 더 돌아다니라는 단서를 남긴다 — 동굴은 숲의 확률 이벤트가 알린다.
    test('첫 임무 수령이 연 이야기 단서가 짧은 기록에서도 화면 안에 이어진다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        await page.getByTestId('control-expedition-start').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextExploreSeed?.(8));
        await exploreOnce(page);
        await expect(page.getByTestId('event-panel')).toBeHidden();
        await page.getByTestId('control-move').click();
        await page.getByTestId('control-route-option-시작의 마을').click();
        await page.getByTestId('expedition-debrief-close-icon').click();
        await page.getByTestId('control-claim-quest-reward').click();
        // 2026-12 글 흔적 걷어내기 V3: 마을 무대는 비켜서지 않고 무대 위 이야기 카드가 단서를 보인다.
        await expect(page.getByTestId('town-stage')).toBeVisible();
        const lead = page.getByTestId('town-story-card').locator('p').filter({ hasText: '고요한 숲을 더 돌아다니면 그 흔적의 주인을 알 수 있을지도 모릅니다.' });
        await expect(lead).toHaveCount(1);
        await expectStoryLineFullyVisible(lead);
    });

    test('첫 이야기 보상 수령은 고유한 서사와 다시 읽을 기록으로 이어진다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await startE2ERun(page);
        await page.getByTestId('control-expedition-start').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextExploreSeed?.(8));
        await exploreOnce(page);
        await page.getByTestId('control-move').click();
        await page.getByTestId('control-route-option-시작의 마을').click();
        await page.getByTestId('expedition-debrief-close-icon').click();
        const claim = page.getByTestId('control-claim-quest-reward');
        await expect(claim).toBeEnabled();
        await claim.evaluate((button) => { (button as HTMLElement).click(); (button as HTMLElement).click(); });
        const story = page.getByTestId('town-story-card').locator('[data-story-line-type="story"]').filter({ hasText: '마법전쟁이 남긴 변이' });
        await expect(story).toHaveCount(1);
        await expectStoryLineFullyVisible(story);
        await page.getByTestId('mobile-console-open-archive').click();
        await page.getByTestId('archive-tab-quest').click();
        const journal = page.getByTestId('story-journal');
        await expect(journal).toContainText('고요한 숲');
        await expect(journal).toContainText('폐허의 진실');
        await expect(journal).toContainText('수락 조건 레벨 5');
        await expect(journal).not.toContainText('제국 연구자들의 봉인 기록을 찾아냈다');
        await expect(page.getByTestId('story-journal-latest')).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: 'output/playwright/product-20260928/05-story-journal.png' });
    });

    test('저장된 이야기 기록은 재실행 후에도 유지되고 좁은 화면에서 읽을 수 있다', async ({ page }) => {
        await stayOnClassicScreen(page);
        await page.goto('/?e2e=1&deviceQa=system-settings');
        await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player?.level), { timeout: 20_000 }).toBe(18);
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario());
        const saveKey = 'aetheria.device-qa.system-settings.snapshot.v1';
        await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}').player?.stats?.claimedQuestIds, saveKey)).toEqual([80]);
        await page.reload();
        await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player?.claimedQuestIds)).toEqual([80]);
        if (await page.getByTestId('mobile-console-return-log').isVisible()) await page.getByTestId('mobile-console-return-log').click();
        await page.getByTestId('mobile-console-open-archive').click();
        await page.getByTestId('archive-tab-quest').click();
        for (const width of [375, 390, 430]) {
            await page.setViewportSize({ width, height: 844 });
            const latest = page.getByTestId('story-journal-latest');
            await latest.scrollIntoViewIfNeeded();
            await expect(latest).toBeInViewport({ ratio: 1 });
            await expect(latest).toContainText('첫 탐험의 흔적을 기록하며');
            await expect(page.getByTestId('story-journal')).not.toContainText('제국 연구자들의 봉인 기록을 찾아냈다');
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
            expect(overflow).toBe(false);
            await page.screenshot({ path: `output/playwright/product-20260928/story-reload-${width}.png` });
        }
    });

    // 2026-12 글 흔적 걷어내기 V4: 사건 화면 위쪽은 지역의 큰 그림이다(이야기 단계는 그 장면). 선택지는 그 아래에 있고,
    //   390 × 844 · 430 × 932에서는 스크롤 없이 첫 선택지가 보인다. 그림은 24dvh로 묶고, 375 × 667에서는 선택지가 스크롤로 닿는다.
    for (const [width, height] of [[375, 667], [390, 844], [430, 932]] as const) {
        test(`사건 화면 위쪽에 지역 큰 그림을 그리고 선택지는 그 아래다 (${width}px)`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await startE2ERun(page);

            await page.getByTestId('control-expedition-start').click();
            // 2026-11 A2: 필드에서는 지역 그림을 기록 창 머리가 아니라 위쪽 필드 무대의 배경이 그린다(그림은 화면에 하나).
            await expect(page.getByTestId('terminal-location-visual')).toHaveCount(0);
            await expect(page.getByTestId('field-map')).toBeVisible();

            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectEvent?.());
            const panel = page.getByTestId('event-panel');
            const art = page.getByTestId('event-scene-art');
            const situation = page.getByTestId('event-situation');
            const firstChoice = page.getByTestId('event-choice-0');

            await expect(panel).toBeVisible({ timeout: 8_000 });
            // 2026-12 화면 정리 C: 이름표는 화면에 없고 카드의 읽기 이름이 말한다. 결과는 칩으로 보인다.
            await expect(panel).not.toContainText(/지금 상황|예상 결과|선택 \d|탐험 중 마주친 일/);
            await expect(firstChoice).toHaveAccessibleName(/^선택 1 · 봉인을 조사한다 · 예상 결과 · /);
            await expect(page.getByTestId('event-choice-preview-0')).toBeVisible();
            await expect(art).toHaveAttribute('data-scene-kind', 'region');
            await expect(art).toHaveAttribute('data-scene-key', 'quiet-forest');
            await expect.poll(() => art.locator('img').evaluate((image) => (
                image instanceof HTMLImageElement && image.complete
                && image.naturalWidth === 640 && image.naturalHeight === 427
            ))).toBe(true);

            const [panelBox, artBox, situationBox, choiceBox] = await Promise.all([
                panel.boundingBox(), art.boundingBox(), situation.boundingBox(), firstChoice.boundingBox(),
            ]);
            // 그림은 패널 폭 안에서 본문 · 선택지 위다.
            expect(artBox!.x).toBeGreaterThanOrEqual(panelBox!.x - 0.5);
            expect(artBox!.x + artBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width + 0.5);
            expect(artBox!.width).toBeGreaterThan(panelBox!.width * 0.85);
            expect(artBox!.height).toBeGreaterThanOrEqual(120);
            expect(artBox!.height).toBeLessThanOrEqual(height * 0.24 + 1);
            expect(artBox!.y + artBox!.height).toBeLessThanOrEqual(situationBox!.y + 0.5);
            expect(situationBox!.y + situationBox!.height).toBeLessThanOrEqual(choiceBox!.y + 0.5);
            expect(choiceBox!.height).toBeGreaterThanOrEqual(72);
            if (height >= 844) await expect(firstChoice).toBeInViewport({ ratio: 1 });
            else {
                await firstChoice.scrollIntoViewIfNeeded();
                // 패널 아래 둥근 끝이 1px 남짓 덮는다.
                await expect(firstChoice).toBeInViewport({ ratio: 0.95 });
            }

            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            expect(await panel.evaluate((root) => getComputedStyle(root).overflowX)).toBe('hidden');
            await page.evaluate(() => window.scrollTo(0, 0));
            await panel.evaluate((root) => root.scrollTo(0, 0));
            await page.screenshot({ path: `output/playwright/visual-first/event-scene-${width}.png` });
        });
    }
});
