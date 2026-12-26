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

test.describe('Item investment preview', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
    });

    test('강화 비용을 소비하기 전에 결과와 실패 손실을 확인한다', async ({ page }) => {
        await startE2ERun(page, { openStatusConsole: true });
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({
            gold: 100,
            materialCount: 0,
            weaponEnhance: 0,
        }));

        const panel = page.getByTestId('equipment-panel');
        await expect(panel).toBeVisible();
        if (await panel.getAttribute('data-equipment-view') === 'summary') {
            await page.getByTestId('equipment-detail-toggle').click();
        }

        const openDecision = page.getByTestId('equipment-enhance-weapon');
        await expect(openDecision).toBeEnabled();
        await openDecision.click();

        const decision = page.getByTestId('enhance-decision-card');
        await expect(decision).toBeVisible();
        await expect(decision).toContainText('골드 부족');
        await expect(page.getByTestId('enhance-decision-confirm')).toBeDisabled();
        await page.getByTestId('enhance-decision-cancel').click();

        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({
            gold: 500,
            materialCount: 0,
            weaponEnhance: 0,
        }));
        await expect(openDecision).toBeEnabled();
        await openDecision.click();
        await expect(decision).toContainText('재료 부족');
        await expect(page.getByTestId('enhance-decision-confirm')).toBeDisabled();
        await page.getByTestId('enhance-decision-cancel').click();

        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({
            gold: 500,
            materialCount: 1,
            weaponEnhance: 0,
        }));
        await expect(openDecision).toBeEnabled();
        await openDecision.click();

        await expect(decision).toContainText('+0');
        await expect(decision).toContainText('+1');
        await expect(page.getByTestId('enhance-success-rate')).toHaveText('90%');
        await expect(page.getByTestId('enhance-stat-change')).toContainText('→');
        const statChangeText = await page.getByTestId('enhance-stat-change').innerText();
        const nextStat = statChangeText.match(/→\s*(\d+)/)?.[1];
        expect(nextStat).toBeTruthy();
        await expect(page.getByTestId('enhance-failure-consequence')).toContainText('강화 단계는 그대로');
        await expect(page.getByTestId('enhance-failure-consequence')).toContainText('골드와 강화 재료는 사라집니다');
        expect(await findUndersizedText(decision)).toEqual([]);
        await expect(page.getByTestId('damage-number')).toBeHidden({ timeout: 2_500 });
        await page.waitForTimeout(300);
        await page.screenshot({
            path: 'playtest-artifacts/item-investment-preview/mobile-enhance-decision.png',
            fullPage: false,
        });

        const goldBeforeCancel = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player.gold);
        await page.getByTestId('enhance-decision-cancel').click();
        await expect(decision).toBeHidden();
        const goldAfterCancel = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player.gold);
        expect(goldAfterCancel).toBe(goldBeforeCancel);

        const investmentBeforeEnhance = (await page.evaluate(() => (
            window.__AETHERIA_TEST_API__?.getInvestmentSnapshot?.()
        )))!;
        await openDecision.click();
        await page.evaluate(() => {
            Math.random = () => 0;
            const confirm = document.querySelector<HTMLElement>('[data-testid="enhance-decision-confirm"]');
            confirm?.click();
            confirm?.click();
        });
        await expect(decision).toBeHidden();
        await expect(page.getByTestId('equipment-slot-weapon')).toContainText('+1');
        await expect(page.getByTestId('equipment-slot-weapon')).toContainText(`공격력 +${nextStat}`);
        const goldAfterEnhance = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player.gold);
        expect(goldAfterEnhance).toBe(350);
        const investmentAfterEnhance = (await page.evaluate(() => (
            window.__AETHERIA_TEST_API__?.getInvestmentSnapshot?.()
        )))!;
        expect(investmentAfterEnhance.inventory).toHaveLength(investmentBeforeEnhance.inventory.length - 1);
        const renderSnapshot = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));
        expect(renderSnapshot.logTail.filter((log: { text: string }) => log.text.includes('강화 성공'))).toHaveLength(1);
    });

    // 2026-11 H6: 갈래 단계(+3)로 가는 강화는 갈래 둘 중 하나를 골라야 확정된다 — 기본으로 골라 두지 않고, 갈래마다 실제 수치를 보인다.
    for (const width of [375, 390, 430]) {
        test(`강화 갈래를 골라야 +3 강화가 확정되고 장비에 갈래가 남는다 (${width}px)`, async ({ page }) => {
            await page.setViewportSize({ width, height: 844 });
            await startE2ERun(page, { openStatusConsole: true });
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({
                gold: 100_000,
                materialCount: 3,
                weaponEnhance: 2,
            }));

            const panel = page.getByTestId('equipment-panel');
            await expect(panel).toBeVisible();
            if (await panel.getAttribute('data-equipment-view') === 'summary') {
                await page.getByTestId('equipment-detail-toggle').click();
            }
            await page.getByTestId('equipment-enhance-weapon').click();

            const decision = page.getByTestId('enhance-decision-card');
            await expect(decision).toBeVisible();
            await expect(page.getByTestId('enhance-branch-stage-3')).toBeVisible();
            const edge = page.getByTestId('enhance-branch-option-weapon_edge_3');
            const vital = page.getByTestId('enhance-branch-option-weapon_vital_3');
            await expect(edge).toHaveAttribute('aria-checked', 'false');
            await expect(vital).toHaveAttribute('aria-checked', 'false');
            await expect(page.getByTestId('enhance-decision-confirm')).toBeDisabled();
            await expect(page.getByTestId('enhance-branch-change-weapon_edge_3')).toContainText('→');
            await expect(page.getByTestId('enhance-branch-change-weapon_vital_3')).toContainText('%');

            for (const option of [edge, vital]) {
                const box = await option.boundingBox();
                expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
            }
            expect(await findUndersizedText(decision)).toEqual([]);
            const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflowX).toBe(0);

            await vital.click();
            await expect(vital).toHaveAttribute('aria-checked', 'true');
            await expect(page.getByTestId('enhance-decision-confirm')).toBeEnabled();
            await page.evaluate(() => {
                Math.random = () => 0;
                document.querySelector<HTMLElement>('[data-testid="enhance-decision-confirm"]')?.click();
            });
            await expect(decision).toBeHidden();
            await expect(page.getByTestId('equipment-slot-weapon')).toContainText('+3');
            await expect(page.getByTestId('equipment-enhance-branches-weapon')).toContainText('급소 노리기');
            const snapshot = (await page.evaluate(() => window.__AETHERIA_TEST_API__?.getInvestmentSnapshot?.()))!;
            expect(snapshot.weaponEnhance).toBe(3);
        });
    }

    test('제작과 합성 결과를 아이콘·수치·현재 장비 대비로 비교한다', async ({ page }) => {
        await startE2ERun(page);
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedItemInvestmentScenario?.());

        const craftingPanel = page.getByTestId('crafting-panel');
        await expect(craftingPanel).toBeVisible();

        const recipe = page.getByTestId('crafting-recipe-r1');
        const output = page.getByTestId('crafting-output-r1');
        await expect(recipe).toBeVisible();
        await expect(output).toContainText('강철 롱소드');
        await expect(output).toContainText('2단계 · 한손 무기');
        await expect(output).toContainText('공격력');
        // 2026-12 묶음 B: 못 쓰는 이유 하나와 지금 장비와의 증감이 가방 · 상점과 같은 한 줄이다.
        const comparison = page.getByTestId('crafting-comparison-r1');
        await expect(comparison).toContainText('레벨 10 필요');
        await expect(comparison).toContainText(/공격력 [+-]\d+/);
        await expect(output).not.toContainText('직업 제한');
        await expect(recipe.getByTestId('crafting-recipe-action')).toBeEnabled();
        // 만들 물건 하나 + 재료마다 그림 하나, 재료는 가진 수/필요한 수를 말한다.
        const materials = recipe.getByTestId('craft-cost').filter({ has: page.locator('[data-item-icon-style]') });
        await expect(materials).not.toHaveCount(0);
        for (const material of await materials.all()) await expect(material).toContainText(/\d+\/\d+/);
        await expect(recipe.locator('[data-item-icon-style]')).toHaveCount(1 + await materials.count());
        expect(await findUndersizedText(recipe)).toEqual([]);
        await expect(page.getByTestId('damage-number')).toBeHidden({ timeout: 2_500 });
        await recipe.scrollIntoViewIfNeeded();
        const craftGeometry = await page.locator('[data-app-shell]').evaluate((shell) => ({
            clientWidth: shell.clientWidth,
            scrollWidth: shell.scrollWidth,
            scrollLeft: shell.scrollLeft,
        }));
        expect(craftGeometry.scrollWidth).toBeLessThanOrEqual(craftGeometry.clientWidth);
        expect(craftGeometry.scrollLeft).toBe(0);
        await page.screenshot({
            path: 'playtest-artifacts/item-investment-preview/mobile-craft-preview.png',
            fullPage: false,
        });

        await page.getByTestId('crafting-mode-synth').click();
        for (let index = 0; index < 3; index += 1) {
            await page.getByTestId(`synthesis-input-investment-synth-${index}`).click();
        }

        const synthesisPreview = page.getByTestId('synthesis-investment-preview');
        await expect(synthesisPreview).toBeVisible();
        await expect(synthesisPreview).toContainText('성공률');
        await expect(synthesisPreview).toContainText('3단계 결과 후보');
        await expect(page.getByTestId('synthesis-protection-toggle')).toContainText('보호권 1개 · 보유 1개');
        await expect(page.getByTestId('synthesis-failure-consequence')).toContainText('3개 중 1개만 돌아오고 골드는 사라집니다');

        const firstCandidate = page.getByTestId('synthesis-output-candidate').first();
        await expect(firstCandidate).toBeVisible();
        await expect(firstCandidate.locator('[data-item-icon-style]')).toHaveCount(1);
        await expect(firstCandidate).toContainText(/공격력|방어력/);
        await expect(firstCandidate).toContainText(/레벨 \d+ 필요/);
        await expect(firstCandidate.locator('[data-testid^="synthesis-comparison-"]')).toContainText(/(공격력|방어력) [+-]\d+|변화 없음/);
        expect(await findUndersizedText(synthesisPreview)).toEqual([]);

        const geometry = await page.evaluate(() => ({
            viewportWidth: window.innerWidth,
            documentWidth: document.documentElement.scrollWidth,
        }));
        expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth);

        await synthesisPreview.scrollIntoViewIfNeeded();
        await expect(page.getByTestId('damage-number')).toBeHidden({ timeout: 2_500 });
        await page.waitForTimeout(300);
        await page.screenshot({
            path: 'playtest-artifacts/item-investment-preview/mobile-craft-synthesis-preview.png',
            fullPage: false,
        });
    });
});
