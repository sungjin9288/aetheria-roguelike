import { test, expect, type Page } from '@playwright/test';
import { CLIMB_BLESSINGS } from '../../src/data/climbBlessings';
import { BALANCE } from '../../src/data/constants';
import { readGame } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, PIECES, readFaults, readOverlapsWith, setShell } from './worldShellHelpers';

/**
 * E2E: 숲 조각(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §7) — 제단 · 무리 싸움과 막기 · 걸으며 베기 · 꼭대기 지킴이를 실제
 * 화면으로 잰다: 시트가 화면 안인가 · 닫아도 다시 열 수 있는가 · 네 단추와 도주가 44px인가 · 예고와 막기의 숫자가 맞는가 · 벤 순간 전투 화면이
 * 뜨지 않는가. 값 · 문구 · 판정은 tests/forest-slice-screen-contract.test.js가 잡는다.
 */

const VIEWS = [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 430, height: 932 }] as const;
type SeedKind = 'altar' | 'pack' | 'slash' | 'summit';

const seed = async (page: Page, kind: SeedKind) => {
    expect(await page.evaluate((value) => window.__AETHERIA_TEST_API__?.seedForestSliceScenario?.(value), kind)).toBe(true);
    await setShell(page, true);
    await expect(page.getByTestId('field-map')).toBeVisible();
};
const snapshot = (page: Page) => page.evaluate(() => window.__AETHERIA_TEST_API__!.getForestSliceSnapshot());
/** 바로 위의 그 자리로 한 걸음 — 길을 눌러 걷는다. 무리는 지도에 보이지 않는다(그 층의 풀숲은 모두 무리다). */
const stepOnto = async (page: Page, role: 'altar' | 'pack') => {
    const node = page.locator(role === 'pack' ? '[data-node-kind="wild"][data-node-state="next"]' : '[data-node-role="altar"][data-node-state="next"]').first();
    await expect(node).toBeVisible();
    const box = (await node.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
};
const inside = async (page: Page, testId: string) => {
    const box = (await page.getByTestId(testId).boundingBox())!;
    const view = page.viewportSize()!;
    expect(box.x, testId).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width, testId).toBeLessThanOrEqual(view.width + 0.5);
    expect(box.y, testId).toBeGreaterThanOrEqual(-0.5);
    expect(box.y + box.height, testId).toBeLessThanOrEqual(view.height + 0.5);
    return box;
};
const numbersIn = async (page: Page, testId: string) => ((await page.getByTestId(testId).innerText()).match(/\d+/gu) ?? []).map(Number);

/** 예고 위에 겹친 것 — 두 번째 줄('끊기 19')까지 언제나 읽혀야 다음 행동을 고를 수 있다. 차례가 지나는 동안 화면이 그려질 때마다 잰다. */
const watchIntent = (page: Page) => page.evaluate(() => {
    const seen = window as Window & { __intentCovers?: Set<string>; __intentFrames?: number; __laneSeen?: boolean };
    seen.__intentCovers = new Set();
    seen.__intentFrames = 0;
    seen.__laneSeen = false;
    const until = performance.now() + 2_600;
    const look = () => {
        const intent = document.querySelector('[data-testid="enemy-intent"]')?.getBoundingClientRect();
        if (document.querySelector('[data-testid="slice-lane"]')) seen.__laneSeen = true;
        if (intent && intent.width > 0) {
            seen.__intentFrames! += 1;
            for (const node of document.querySelectorAll<HTMLElement>('[data-testid="enemy-damage-number"], [data-slice-callout], [data-combat-mark], [data-testid="log-sheet-open"]')) {
                if (Number(getComputedStyle(node).opacity) < 0.05) continue;
                const rect = node.getBoundingClientRect();
                const x = Math.min(intent.right, rect.right) - Math.max(intent.left, rect.left);
                const y = Math.min(intent.bottom, rect.bottom) - Math.max(intent.top, rect.top);
                if (x > 1 && y > 1) seen.__intentCovers!.add(node.dataset.testid ?? node.dataset.sliceCallout ?? node.dataset.combatMark ?? node.className);
            }
        }
        if (performance.now() < until) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
});
const readIntentWatch = async (page: Page) => {
    await page.waitForTimeout(2_700);
    return page.evaluate(() => {
        const seen = window as Window & { __intentCovers?: Set<string>; __intentFrames?: number; __laneSeen?: boolean };
        return { covers: [...seen.__intentCovers!], frames: seen.__intentFrames!, lane: Boolean(seen.__laneSeen) };
    });
};

for (const size of VIEWS) {
    test.describe(`숲 조각 · ${size.width}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize(size);
            await startE2ERun(page);
        });

        test('제단: 시트가 화면 안에 서고, 닫아도 다시 여는 단추가 남으며, 고르면 이름이 지도에 남는다', async ({ page }) => {
            await seed(page, 'altar');
            await stepOnto(page, 'altar');
            const sheet = page.getByTestId('altar-sheet');
            await expect(sheet).toBeVisible({ timeout: 10_000 });
            await page.waitForTimeout(500);
            await inside(page, 'altar-sheet');
            await expect(sheet.locator('[data-testid^="altar-blessing-"]')).toHaveCount(3);
            for (const card of await sheet.locator('[data-testid^="altar-blessing-"]').all()) {
                const box = (await card.boundingBox())!;
                expect(box.height).toBeGreaterThanOrEqual(44);
                expect(box.y + box.height).toBeLessThanOrEqual(size.height);
            }
            await inside(page, 'altar-pass');
            expect(await sheet.locator('[data-variant="primary"]').count()).toBe(0);
            expect(await readFaults(page, '[data-testid="altar-sheet"]')).toEqual(CLEAN);

            // Escape로 닫아도 갇히지 않는다 — 금빛 단추가 다시 연다
            await page.keyboard.press('Escape');
            await expect(sheet).toHaveCount(0);
            await expect(page.getByTestId('altar-reopen')).toBeVisible();
            expect((await snapshot(page)).offer).toHaveLength(3);
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
            await page.getByTestId('altar-reopen').click();
            await expect(sheet).toBeVisible();
            await page.waitForTimeout(500);
            await sheet.locator('[data-testid^="altar-blessing-"]').first().click();
            await expect(sheet).toHaveCount(0);
            await expect(page.getByTestId('climb-blessings-chip')).toBeVisible();
            expect((await snapshot(page)).offer).toBeNull();
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
        });

        test('무리: 예고 · 네 단추 · 모서리의 도주가 화면 안이고, 막기가 말한 만큼만 맞는다', async ({ page }) => {
            await seed(page, 'pack');
            await stepOnto(page, 'pack');
            await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 10_000 });
            await page.waitForTimeout(1_100);
            expect((await snapshot(page)).companions).toBe(BALANCE.FOREST_SLICE.PACK_SIZE);
            await expect(page.getByTestId('combat-stage-companion')).toHaveCount(BALANCE.FOREST_SLICE.PACK_SIZE);
            await expect(page.getByTestId('enemy-cover')).toBeVisible();
            await inside(page, 'enemy-intent');
            // 키 큰 적의 예고도 이름 · 레벨을 덮지 않는다
            const title = (await page.locator('.ae-stage-title').first().boundingBox())!;
            expect((await page.getByTestId('enemy-intent').boundingBox())!.y, '예고는 이름 줄 아래').toBeGreaterThanOrEqual(title.y + title.height - 0.5);
            for (const id of ['combat-action-attack', 'combat-action-skill', 'combat-action-guard', 'combat-action-item', 'combat-action-escape']) {
                const box = await inside(page, id);
                expect(box.width, id).toBeGreaterThanOrEqual(43.5);
                expect(box.height, id).toBeGreaterThanOrEqual(43.5);
            }
            // 동료 한 칸도 기기 화소의 정수배다
            const pixels = await page.getByTestId('combat-stage-companion-pixels').first().evaluate((node) => {
                const canvas = node as HTMLCanvasElement;
                return (Number.parseFloat(getComputedStyle(canvas).width) * window.devicePixelRatio) / canvas.width;
            });
            expect(Math.abs(pixels - Math.round(pixels))).toBeLessThan(0.01);

            const readHp = async () => Number((await readGame(page)).player.hp);
            const before = await readHp();
            const preview = await numbersIn(page, 'combat-guard-preview');
            // 우두머리가 방어 자세여도 동료는 친다 — 어떤 예고든 막기는 두 숫자를 말하고, 그보다 더 맞지 않는다
            expect(preview).toHaveLength(2);
            await page.getByTestId('combat-action-guard').click();
            await expect.poll(readHp).toBeLessThan(before);
            expect(before - (await readHp())).toBeLessThanOrEqual(preview[1]);
            await expect(page.getByTestId('combat-focus-panel')).toBeVisible();
        });

        test('예고는 때리고 막는 동안에도 가려지지 않고, 지나간 차례의 일은 생명 막대 위에 뜬다', async ({ page }) => {
            await seed(page, 'pack');
            await stepOnto(page, 'pack');
            await expect(page.getByTestId('enemy-intent')).toBeVisible({ timeout: 10_000 });
            await page.waitForTimeout(1_100);
            for (const action of ['combat-action-attack', 'combat-action-guard']) {
                await watchIntent(page);
                await page.getByTestId(action).click();
                const { covers, frames, lane } = await readIntentWatch(page);
                expect(covers, action).toEqual([]);
                expect(frames, '예고가 그려진 동안 쟀다').toBeGreaterThan(20);
                if (action === 'combat-action-attack') expect(lane, '동료가 쓰러진 알림이 떴다').toBe(true);
                await inside(page, 'enemy-intent');
                if (await page.getByTestId('enemy-intent').getAttribute('data-intent-kind') === 'guard') {
                    await expect(page.getByTestId('enemy-intent-source')).toBeVisible();
                }
            }
        });

        test('걸으며 베기: 전투 화면 없이 지도에서 끝나고 계속 걸을 수 있다', async ({ page }) => {
            await seed(page, 'slash');
            // 한 번이라도 전투 화면이 섰는지 지켜본다
            await page.evaluate(() => {
                const seen = window as Window & { __combatSeen?: boolean; __slashSeen?: boolean; __pickupOverSlash?: boolean; __looseNumber?: boolean; __lostSeen?: string };
                new MutationObserver(() => {
                    if (document.querySelector('[data-testid="combat-focus-panel"], [data-testid="enemy-status"]')) seen.__combatSeen = true;
                    const slash = document.querySelector('[data-testid="field-slash"]');
                    const pickup = document.querySelector('[data-testid="world-pickup"]');
                    if (slash) seen.__slashSeen = true;
                    if (slash && pickup) seen.__pickupOverSlash = true;
                    if (document.querySelector('[data-testid="damage-number"]')) seen.__looseNumber = true;
                    seen.__lostSeen = document.querySelector('[data-testid="field-slash-lost"]')?.textContent ?? seen.__lostSeen;
                }).observe(document.body, { childList: true, subtree: true });
            });
            const hpBefore = Number((await readGame(page)).player.hp);
            await stepOnto(page, 'pack');
            await expect.poll(async () => (await snapshot(page)).slash !== null, { timeout: 10_000 }).toBe(true);
            const lost = hpBefore - Number((await readGame(page)).player.hp);
            expect(lost).toBeGreaterThan(0);
            await expect.poll(() => page.evaluate(() => (window as Window & { __slashSeen?: boolean }).__slashSeen ?? false)).toBe(true);
            expect(await page.evaluate(() => (window as Window & { __combatSeen?: boolean }).__combatSeen ?? false)).toBe(false);
            // 무리는 베는 동안 맞는다 — 잃은 생명은 주인공 옆에 뜨고, 얻은 것은 베는 모습이 끝난 뒤에 뜬다
            await expect(page.getByTestId('field-slash')).toHaveCount(0, { timeout: 3_000 });
            await expect(page.getByTestId('world-pickup')).toBeAttached();
            expect(await page.evaluate(() => {
                const seen = window as Window & { __pickupOverSlash?: boolean; __looseNumber?: boolean; __lostSeen?: string };
                return { overlapped: seen.__pickupOverSlash ?? false, loose: seen.__looseNumber ?? false, lost: seen.__lostSeen };
            })).toEqual({ overlapped: false, loose: false, lost: `-${lost}` });
            await expect(page.locator('[data-node-state="next"]:not([disabled])').first()).toBeVisible();
        });

        test('꼭대기: 결산이 위에 서고 지킴이에게 도전할 수 있으며, 떠나는 길이 남는다', async ({ page }) => {
            await seed(page, 'summit');
            await expect(page.getByTestId('field-summit-guardian')).toBeVisible();
            await expect(page.getByTestId('field-summit-exit').first()).toBeAttached();
            // 결산은 꼭대기에 선 순간 화면 안에 통째로 보이고, 주인공 · 나가는 길 · 단추를 덮지 않는다
            const summary = page.getByTestId('climb-summary');
            await expect(summary).toBeVisible();
            await expect(summary).toBeInViewport({ ratio: 1 });
            await expect(summary.locator('[data-climb-line]')).toHaveCount(6);
            await page.waitForTimeout(900);
            const covered = await page.evaluate(() => {
                const panel = document.querySelector('[data-testid="climb-summary"]')!;
                const box = panel.getBoundingClientRect();
                const hits = [...document.querySelectorAll<HTMLElement>('[data-testid="field-road-hero"], [data-testid="field-summit-exit"], .ae-road-exit, [data-testid="field-summit-guardian"], [data-testid="field-summit-hint"], [data-world-command]')].filter((node) => {
                    const rect = node.getBoundingClientRect();
                    return rect.width > 0 && Math.min(box.right, rect.right) - Math.max(box.left, rect.left) > 1 && Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top) > 1;
                });
                const clipped = panel.scrollHeight > panel.clientHeight + 1 || [...panel.querySelectorAll('[data-climb-line]')].some((line) => line.getBoundingClientRect().bottom > box.bottom + 0.5);
                return { hits: hits.map((node) => node.dataset.testid ?? node.className), clipped, opacity: Number(getComputedStyle(panel).opacity) };
            });
            expect(covered).toEqual({ hits: [], clipped: false, opacity: 1 });
            expect(await readFaults(page, PIECES)).toEqual(CLEAN);
            await expect.poll(async () => (await readOverlapsWith(page, 'field-road-hero')).length, { timeout: 5_000 }).toBe(0);
            await page.getByTestId('field-summit-guardian').click();
            await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 10_000 });
            await expect(page.getByTestId('enemy-intent')).toBeVisible();
        });
    });
}

test('움직임 줄이기: 벤 자리에는 숫자만 남는다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(VIEWS[1]);
    await startE2ERun(page);
    await seed(page, 'slash');
    await stepOnto(page, 'pack');
    // 1초도 안 되는 순간이라 그림마다 본다(드문드문 보면 놓친다)
    const shown = await page.waitForFunction(() => {
        const damage = document.querySelector<HTMLElement>('[data-testid="field-slash-damage"]');
        const foe = document.querySelector<HTMLElement>('.ae-road-slash-foe');
        return damage && foe ? { damage: damage.getClientRects().length > 0, foe: foe.getClientRects().length > 0 && getComputedStyle(foe).visibility !== 'hidden' } : null;
    }, undefined, { polling: 'raf', timeout: 10_000 });
    expect(await shown.jsonValue()).toEqual({ damage: true, foe: false });
});

test('넓은 지도 화면을 꺼도 걸으며 벤 뒤 결과 카드가 걸음을 멈추지 않는다', async ({ page }) => {
    await page.setViewportSize(VIEWS[1]);
    await startE2ERun(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedForestSliceScenario?.('slash'))).toBe(true);
    await setShell(page, false);
    await expect(page.getByTestId('field-map')).toBeVisible();
    await stepOnto(page, 'pack');
    await expect.poll(async () => (await snapshot(page)).slash !== null, { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(1_200);
    await expect(page.locator('[data-card-mode]')).toHaveCount(0);
    await expect(page.locator('[data-node-state="next"]:not([disabled])').first()).toBeVisible();
});

test('제단: 글꼴이 넓어 설명이 길어져도 지나치기 단추는 화면 안에 있다 (375)', async ({ page }) => {
    await page.setViewportSize(VIEWS[0]);
    await startE2ERun(page);
    await seed(page, 'altar');
    await stepOnto(page, 'altar');
    const sheet = page.getByTestId('altar-sheet');
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    // 한글 글꼴의 폭은 기기마다 다르다(CI의 Linux 글꼴은 macOS보다 넓다) — 가장 긴 설명 셋을 넓은 글자로 채워 어느 기기에서든 같은 조건으로 잰다
    const longest = Object.values(CLIMB_BLESSINGS).map(({ desc }) => desc).sort((a, b) => b.length - a.length).slice(0, 3);
    for (const spacing of ['0.12em', '0.4em']) {
        await page.addStyleTag({ content: `.ae-altar-sheet * { letter-spacing: ${spacing}; }` });
        await sheet.locator('.ae-choice-card-effect').evaluateAll((nodes, texts) => nodes.forEach((node, index) => { node.textContent = texts[index]; }), longest);
        await page.waitForTimeout(300);
        await inside(page, 'altar-sheet');
        await inside(page, 'altar-pass');
        await inside(page, 'altar-close');
    }
    // 넘친 카드는 밀어서 닿는다
    const last = sheet.locator('[data-testid^="altar-blessing-"]').last();
    await last.scrollIntoViewIfNeeded();
    const pass = (await page.getByTestId('altar-pass').boundingBox())!;
    const card = (await last.boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(pass.y + 0.5);
});

test('숲 조각을 끄면 지도와 싸움에 흔적이 없다', async ({ page }) => {
    await page.setViewportSize(VIEWS[1]);
    await startE2ERun(page);
    await seed(page, 'altar');
    await expect(page.locator('[data-node-role]').first(), '켠 동안에는 맡은 일이 보인다').toBeVisible();
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.setForestSliceEnabled?.(false));
    await expect(page.locator('[data-node-role]')).toHaveCount(0);
    await expect(page.getByTestId('climb-blessings-chip')).toHaveCount(0);
    await expect(page.getByTestId('field-map')).toBeVisible();
    // 같은 숲에서 여는 싸움에도 막기 · 확정 예고 · 알림 줄이 없고 도주는 원래 자리의 단추다
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('combat-action-escape')).toBeVisible();
    await expect(page.locator('[data-testid="combat-action-guard"], [data-slice-fight], .ae-slice-intent, .ae-slice-escape')).toHaveCount(0);
});
