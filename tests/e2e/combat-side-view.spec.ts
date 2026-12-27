import { test, expect, type Page } from '@playwright/test';
import { stayOnClassicScreen } from './classicScreen';
import { startE2ERun, waitForModeTransition } from './testHelpers';

// 2026-12 전투 무대 옆 시점(컨셉 D, 원장 §205) — 주인공이 무대 왼쪽에서 오른쪽의 적을 본다. 가장 낮은 무대(가로 줄 배치)에는 주인공이 없다.
// 2026-12 다시 그림(STEP_WALK_ENCOUNTER_PLAN §3): 땅 · 두 사람이 한 화소 격자(기기 화소의 정수배)에 찍히고 발이 한 바닥선에 닿으며, 만나는 순간은
// 전투가 시작될 때 한 번뿐이고 입력을 막지 않는다(정본: tests/combat-stage-*.test.js).

const seedCombat = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await startE2ERun(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 8_000 });
    await waitForModeTransition(page);
};

test('넓은 무대에서는 주인공이 왼쪽 · 적이 오른쪽에 같은 땅에 서고, 주인공은 적 쪽을 본다', async ({ page }) => {
    await seedCombat(page, 390, 844);
    const hero = page.getByTestId('combat-stage-hero');
    const foe = page.getByTestId('enemy-portrait');
    await expect(hero).toBeVisible();
    // 동작 시트는 배경 그림이다 — 실제로 불러왔는지는 같은 시트의 숨은 그림이 말한다.
    const sheet = page.getByTestId('combat-stage-hero-sheet');
    await expect(sheet).toBeVisible();
    await expect(hero.locator('img')).toHaveJSProperty('complete', true);
    expect(await hero.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const [heroBox, foeBox, stageBox] = await Promise.all([hero.boundingBox(), foe.boundingBox(), page.getByTestId('enemy-status').boundingBox()]);
    expect(heroBox && foeBox && stageBox).toBeTruthy();
    expect(heroBox!.x + heroBox!.width).toBeLessThanOrEqual(foeBox!.x + 1);
    expect(heroBox!.x).toBeGreaterThanOrEqual(stageBox!.x);
    expect(foeBox!.x + foeBox!.width).toBeLessThanOrEqual(stageBox!.x + stageBox!.width + 1);
    // 발이 같은 땅이다 — 두 칸의 아래 끝 차이가 24px 안이다.
    expect(Math.abs((heroBox!.y + heroBox!.height) - (foeBox!.y + foeBox!.height))).toBeLessThanOrEqual(24);
    // 시트는 오른쪽(적)을 보고 그려져 있다 — 뒤집지 않는다. 뒤집는 한 장짜리 그림은 아래 '시트를 불러오지 못하면'이 본다.
    expect(await sheet.evaluate((node) => getComputedStyle(node).transform)).toBe('none');
});

// '지난 소식' 단추가 무대 위로 옮겨 가 375 × 568 무대도 가로 줄 배치(180px 이하)를 벗어났다 — 주인공이 선다. 더 낮은 화면으로 잰다.
// 2026-12 화면 다듬기 묶음 D: 상태 표시줄이 한 줄이 되고 위협 칩 줄이 없어져 무대가 60px쯤 더 높다 — 510 → 440px로 낮춰 잰다.
test('가장 낮은 무대(375 × 440 가로 줄 배치)에는 주인공이 없고 적은 그대로다', async ({ page }) => {
    await seedCombat(page, 375, 440);
    const stageHeight = await page.locator('.ae-combat-stage-slot').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(stageHeight).toBeLessThanOrEqual(181);
    await expect(page.getByTestId('enemy-portrait')).toBeVisible();
    await expect(page.getByTestId('combat-stage-hero')).toBeHidden();
});

/** 한 화소가 기기 화소 몇 개인가 — 그려진 폭 × 배율 ÷ 캔버스 화소 수 */
const devicePixelsPerCell = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    return (Number.parseFloat(getComputedStyle(canvas).width) * window.devicePixelRatio) / canvas.width;
});

for (const [width, height] of [[390, 844], [375, 667]] as const) {
    test(`땅과 적이 같은 정수 화소로 그려지고 바닥선이 무대 아래쪽이다 (${width}×${height})`, async ({ page }) => {
        await seedCombat(page, width, height);
        const foePixels = page.getByTestId('combat-stage-foe-pixels');
        await expect.poll(() => foePixels.evaluate((node) => (node as HTMLCanvasElement).width)).toBeGreaterThan(40);
        const ground = await devicePixelsPerCell(page, '[data-testid="combat-stage-ground"]');
        const foe = await devicePixelsPerCell(page, '[data-testid="combat-stage-foe-pixels"]');
        expect(Math.abs(ground - Math.round(ground)), `땅 ${ground}`).toBeLessThan(0.02);
        expect(ground).toBeGreaterThanOrEqual(1);
        expect(foe, '두 그림의 화소 크기가 같다').toBeCloseTo(ground, 2);
        expect(await foePixels.evaluate((node) => getComputedStyle(node).imageRendering)).toBe('pixelated');

        const stage = (await page.getByTestId('enemy-status').boundingBox())!;
        const hero = (await page.getByTestId('combat-stage-hero').boundingBox())!;
        const floor = (hero.y + hero.height - stage.y) / stage.height;
        expect(floor).toBeGreaterThanOrEqual(0.6);
        expect(floor).toBeLessThanOrEqual(0.8);
        // 이름 옆 배지 · 예고 칩은 바탕이 차 있다 — 키 큰 적이 뒤에 겹쳐도 글자가 읽힌다.
        for (const chip of [page.getByTestId('enemy-level-badge'), page.getByTestId('enemy-intent')]) {
            const alpha = await chip.evaluate((node) => Number(getComputedStyle(node).backgroundColor.match(/^rgba\(.*,\s*([\d.]+)\)$/)?.[1] ?? 1));
            expect(alpha).toBeGreaterThanOrEqual(0.8);
        }
        // 땅 그림이 무대를 가득 채운다 — 가장자리가 드러나지 않는다.
        const box = (await page.getByTestId('combat-stage-ground').boundingBox())!;
        expect(box.x).toBeLessThanOrEqual(stage.x);
        expect(box.y).toBeLessThanOrEqual(stage.y);
        expect(box.x + box.width).toBeGreaterThanOrEqual(stage.x + stage.width);
        expect(box.y + box.height).toBeGreaterThanOrEqual(stage.y + stage.height);
    });
}

/** 무대가 만나는 순간을 몇 번 켰는지 센다(짧은 연출이라 화면을 보고 있으면 놓친다) */
const watchMeetings = (page: Page) => page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __stageMeetings: string[] }).__stageMeetings = seen;
    let last = '';
    new MutationObserver(() => {
        const now = document.querySelector<HTMLElement>('.ae-combat-stage')?.dataset.stageMeeting ?? '';
        if (now && now !== last) seen.push(now);
        last = now;
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-stage-meeting'] });
});
const readMeetings = (page: Page) => page.evaluate(() => (window as unknown as { __stageMeetings: string[] }).__stageMeetings);

test('만나는 순간은 한 번이고 끝나면 제 배율이다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await watchMeetings(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    await expect(page.getByTestId('combat-focus-panel')).toBeVisible({ timeout: 8_000 });
    await expect.poll(() => readMeetings(page)).toEqual(['heavy']);
    await expect(page.locator('.ae-combat-stage[data-stage-meeting]')).toHaveCount(0, { timeout: 3_000 });
    const transforms = await page.locator('.ae-stage-layer').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).transform));
    expect(transforms).toEqual(transforms.map(() => 'none'));
    // 싸우는 동안에는 다시 나오지 않는다.
    await waitForModeTransition(page);
    await page.getByTestId('combat-action-attack').click();
    await page.waitForTimeout(700);
    expect(await readMeetings(page)).toHaveLength(1);
});

test('만나는 순간에도 공격이 먹고, 공격하면 연출은 바로 끝난다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    // 짧은 연출이라 화면 안에서 기다렸다가 누른다 — 누른 순간 연출 중이었고 단추가 다른 층에 가리지 않았는지를 함께 돌려준다.
    const pressed = await page.evaluate(() => new Promise<{ meeting: boolean; reachable: boolean; before: string }>((resolve) => {
        const started = performance.now();
        const tick = () => {
            const button = document.querySelector<HTMLButtonElement>('[data-testid="combat-action-attack"]');
            const stage = document.querySelector<HTMLElement>('.ae-combat-stage[data-stage-meeting]');
            if ((!button || !stage) && performance.now() - started < 8_000) { requestAnimationFrame(tick); return; }
            const box = button!.getBoundingClientRect();
            const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            const before = document.querySelector('[data-testid="enemy-health-value"]')?.textContent ?? '';
            const result = { meeting: Boolean(stage), reachable: Boolean(top && button!.contains(top)), before };
            button!.click();
            resolve(result);
        };
        tick();
    }));
    expect(pressed.meeting).toBe(true);
    expect(pressed.reachable, '연출이 단추를 가린다').toBe(true);
    await expect(page.getByTestId('enemy-health-value')).not.toHaveText(pressed.before);
    await expect(page.locator('.ae-combat-stage[data-stage-meeting]')).toHaveCount(0, { timeout: 300 });
});

test('움직임 줄이기에서는 만나는 순간 없이 곧바로 선 무대다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await watchMeetings(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
    await expect(page.getByTestId('combat-stage-hero')).toBeVisible({ timeout: 8_000 });
    await page.waitForTimeout(400);
    expect(await readMeetings(page)).toEqual([]);
});

// 2026-12-25: 처치 순간 상태가 먼저 대기로 바뀌면서 조작판의 순서 지정이 빠져, 쓰러지는 장면 동안 조작판이 무대 위로 튀어 올랐다.
test('쓰러뜨리는 순간에도 조작판은 무대 아래에 그대로 있다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    // 한 번에 쓰러지는 전투는 사냥 지역에서 시작한다(마을에서는 시드가 거절된다).
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('walk'))).toBe(true);
    await expect(page.getByTestId('control-move')).toBeVisible({ timeout: 8_000 });
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedSwiftVictoryScenario?.())).toBe(true);
    await expect(page.getByTestId('combat-stage-hero')).toBeVisible({ timeout: 8_000 });
    await waitForModeTransition(page);
    const frames = await page.evaluate(() => new Promise<{ held: number; flipped: number }>((resolve) => {
        const seen = { held: 0, flipped: 0 };
        const started = performance.now();
        const tick = () => {
            const stage = document.querySelector('[data-testid="combat-stage"]');
            const dock = document.querySelector('[data-testid="control-move"]');
            if (stage && dock) {
                seen.held += 1;
                if (dock.getBoundingClientRect().top < stage.getBoundingClientRect().bottom) seen.flipped += 1;
            }
            if (performance.now() - started < 2_000) requestAnimationFrame(tick);
            else resolve(seen);
        };
        document.querySelector<HTMLButtonElement>('[data-testid="combat-action-attack"]')!.click();
        requestAnimationFrame(tick);
    }));
    expect(frames.held, '처치 순간의 무대와 대기 조작판이 함께 보인 그림이 없다(검사가 비었다)').toBeGreaterThan(0);
    expect(frames.flipped).toBe(0);
});

// 2026-12-25 동작 그림: 시트가 있는 직업 · 종은 한 장짜리 그림을 밀고 당기지 않고 자세를 바꾼다(시간표 정본: tests/sprite-sheet-contract.test.js).
const seedMatchup = async (page: Page, enemyHp: number) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    expect(await page.evaluate((hp) => window.__AETHERIA_TEST_API__?.seedStageMatchupScenario?.('전사', '늑대', '고요한 숲', 'normal', hp), enemyHp)).toBe(true);
    await expect(page.getByTestId('combat-stage-hero-sheet')).toBeVisible({ timeout: 8_000 });
    await expect(page.locator('.ae-combat-stage[data-stage-meeting]')).toHaveCount(0, { timeout: 3_000 });
    await waitForModeTransition(page);
};

/** 공격을 누르고 그동안 지나간 자세 · 무대 높이를 그림마다 적는다 */
const attackAndWatch = (page: Page, watchMs: number) => page.evaluate((ms) => new Promise<{ hero: string[]; enemy: string[]; heights: number[] }>((resolve) => {
    const seen = { hero: [] as string[], enemy: [] as string[], heights: [] as number[] };
    const add = <T,>(list: T[], value: T | undefined) => { if (value !== undefined && list.at(-1) !== value) list.push(value); };
    const started = performance.now();
    const tick = () => {
        const stage = document.querySelector<HTMLElement>('.ae-combat-stage');
        add(seen.hero, document.querySelector<HTMLElement>('[data-hero-pose]')?.dataset.heroPose);
        add(seen.enemy, document.querySelector<HTMLElement>('[data-enemy-pose]')?.dataset.enemyPose);
        if (stage) add(seen.heights, Math.round(stage.getBoundingClientRect().height));
        if (performance.now() - started < ms) requestAnimationFrame(tick);
        else resolve(seen);
    };
    document.querySelector<HTMLButtonElement>('[data-testid="combat-action-attack"]')!.click();
    requestAnimationFrame(tick);
}), watchMs);

test('공격하면 돌진 · 베기 자세가 이어지고 맞은 적은 피격 자세가 됐다가 둘 다 대기로 돌아온다', async ({ page }) => {
    await seedMatchup(page, 400);
    const sheet = await page.getByTestId('combat-stage-hero-sheet').evaluate((node) => getComputedStyle(node).backgroundImage);
    expect(sheet).toContain('/assets/sprites/battle/warrior.png');
    const seen = await attackAndWatch(page, 1_200);
    const strike = seen.hero.indexOf('strike');
    expect(strike, seen.hero.join(' → ')).toBeGreaterThan(0);
    expect(seen.hero.slice(0, strike)).toContain('dash');
    expect(seen.enemy, seen.enemy.join(' → ')).toContain('hurt');
    expect(seen.hero.at(-1)).toBe('ready');
    expect(seen.enemy.at(-1)).toBe('ready');
});

test('마지막 일격 — 적은 피격 자세로 쓰러지고 그동안 무대의 높이 · 땅이 그대로다', async ({ page }) => {
    await seedMatchup(page, 1);
    const ground = () => page.getByTestId('combat-stage-ground').evaluate((node) => {
        const canvas = node as HTMLCanvasElement;
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        return data.reduce((sum, value, i) => (sum * 31 + value + i) % 1_000_000_007, 7);
    });
    const before = await ground();
    const watching = attackAndWatch(page, 520);
    await expect(page.locator('.ae-combat-stage[data-defeated="true"]')).toBeVisible();
    expect(await ground(), '쓰러지는 동안 땅이 다른 곳으로 바뀌었다').toBe(before);
    const seen = await watching;
    expect(seen.enemy.at(-1), seen.enemy.join(' → ')).toBe('hurt');
    expect(seen.heights, '조작판의 높이가 달라져 무대가 튀었다').toHaveLength(1);
});

test('움직임 줄이기에서도 쓰러뜨린 적 위에 처치 도장이 보인다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedMatchup(page, 1);
    const opacities = await page.evaluate(() => new Promise<string[]>((resolve) => {
        const seen: string[] = [];
        const started = performance.now();
        const tick = () => {
            const stamp = document.querySelector('[data-testid="enemy-defeated-stamp"]');
            if (stamp) seen.push(getComputedStyle(stamp).opacity);
            if (performance.now() - started < 600) requestAnimationFrame(tick);
            else resolve(seen);
        };
        document.querySelector<HTMLButtonElement>('[data-testid="combat-action-attack"]')!.click();
        requestAnimationFrame(tick);
    }));
    expect(opacities.length, '처치 순간이 그려지지 않았다(검사가 비었다)').toBeGreaterThan(0);
    expect(opacities).toEqual(opacities.map(() => '1'));
});

test('마왕을 쓰러뜨린 자리에 곧바로 선 진 보스도 만나는 순간을 거쳐 대기 자세로 선다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stayOnClassicScreen(page);
    await page.goto('/?e2e=1&deviceQa=true-ending-journey', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('combat-stage-hero')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.ae-combat-stage[data-stage-meeting]')).toHaveCount(0, { timeout: 3_000 });
    await waitForModeTransition(page);
    await watchMeetings(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.armNextCombatSeed?.(1))).toBe(true);
    await page.getByTestId('combat-action-attack').click();
    await expect.poll(() => page.evaluate(() => window.__AETHERIA_TEST_API__?.getTrueEndingJourneySnapshot?.()?.enemy?.baseName)).toBe('원시의 신');
    await expect.poll(() => readMeetings(page)).toEqual(['heavy']);
    await expect(page.locator('.ae-combat-stage[data-stage-meeting]')).toHaveCount(0, { timeout: 3_000 });
    await expect(page.locator('[data-enemy-pose]')).toHaveAttribute('data-enemy-pose', 'ready');
});

test.describe('그림 불러오기 실패', () => {
    // 서비스 워커가 대신 받아 오면 아래의 막기가 닿지 않는다.
    test.use({ serviceWorkers: 'block' });

    test('주인공의 동작 시트를 불러오지 못하면 한 장짜리 그림이 적을 보고 선다', async ({ page }) => {
        await page.route('**/assets/sprites/battle/**', (route) => route.abort());
        await seedCombat(page, 390, 844);
        const sprite = page.locator('.ae-stage-hero-sprite');
        await expect(sprite).toBeVisible();
        await expect(sprite).toHaveAttribute('src', /^\/assets\/avatars\/combat\//);
        await expect.poll(() => sprite.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        expect((await sprite.evaluate((img) => getComputedStyle(img).transform)).startsWith('matrix(-1')).toBe(true);
    });
});
