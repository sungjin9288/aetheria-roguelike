import { expect, test, type Page } from '@playwright/test';
import { getRegionFaces } from '../../src/systems/regionFaces';
import { SIZES, readTile, settleMoments } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, readFaults, setShell } from './worldShellHelpers';

/** 길동무 3단계(2026-12-31, docs/design/overhaul-2026-12/COMPANION_LOOP_SPEC.md §7) — 지역의 얼굴들 · 자람 · 흔들리는 풀숲 */
const FOREST = '고요한 숲';
const api = (page: Page, name: string, ...args: unknown[]) => page.evaluate(
    ([key, list]) => (window.__AETHERIA_TEST_API__ as unknown as Record<string, (...rest: unknown[]) => unknown>)[key as string](...(list as unknown[])),
    [name, args] as const,
);
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const readBody = async (page: Page, id: string) => (await page.getByTestId(id).locator('.ae-companion-body').boundingBox())!;

for (const size of SIZES) {
    test.describe(`길동무의 기다림 · ${size.width}×${size.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('마지막 얼굴을 만나면 무대 알림이 한 번 뜨고, 세계 지도의 그 지역에 발자국이 서며, 상세에 만난 얼굴이 선다', async ({ page }) => {
            const faces = getRegionFaces(FOREST);
            await api(page, 'seedCompanionScenario', FOREST, faces[0], faces.slice(0, -1));
            await page.waitForTimeout(300);
            await api(page, 'seedCompanionScenario', FOREST, faces[0], faces);
            await expect(page.locator('[data-stage-toast="faces"]')).toContainText(FOREST, { timeout: 15_000 });
            await page.getByTestId('world-map').click();
            await page.getByTestId('control-map-open').click();
            const place = page.locator(`[data-place="${FOREST}"]`);
            await expect(place).toHaveAccessibleName(/얼굴을 모두 만난 곳/);
            await place.click();
            const list = page.getByTestId('map-region-faces');
            await list.scrollIntoViewIfNeeded();
            await expect(list.locator('[data-face]')).toHaveCount(faces.length);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
            await shot(page, 'faces');
        });

        test('길동무가 자라면 알림이 이름과 종을 말하고, 길 위의 그림이 커지며, 광장의 고르기에 이름이 선다', async ({ page }) => {
            await api(page, 'seedCompanionScenario', FOREST, '늑대', ['늑대'], 20, 3);
            await api(page, 'setCompanions', '늑대', ['늑대'], { climbs: { 늑대: 2 } });
            await expect(page.getByTestId('road-companion')).toHaveAttribute('data-companion-scale', '1');
            const small = await readBody(page, 'road-companion');
            await api(page, 'setCompanions', '늑대', ['늑대'], { climbs: { 늑대: 3 } });
            await expect(page.locator('[data-stage-toast="named"]')).toContainText(/늑대 \S+/, { timeout: 15_000 });
            await shot(page, 'named');
            await api(page, 'setCompanions', '늑대', ['늑대'], { climbs: { 늑대: 8 } });
            await expect(page.locator('[data-stage-toast="grown"]')).toContainText(/늑대 \S+/, { timeout: 15_000 });
            const large = await readBody(page, 'road-companion');
            expect(large.height).toBeGreaterThan(small.height * 1.15);
            await shot(page, 'grown');

            // 가장 긴 이름의 종도 광장 단추 · 카드 안에 든다
            const met = ['늑대', '슬라임', '차원 분열체', '종말의 마법사'];
            await api(page, 'seedCompanionScenario', '시작의 마을', '종말의 마법사', met);
            await api(page, 'setCompanions', '종말의 마법사', met, { climbs: { 늑대: 8, '차원 분열체': 3, '종말의 마법사': 12 }, tinted: ['늑대', '차원 분열체'] });
            const spot = (await page.locator('[data-testid="town-companion-figure"][data-companion="늑대"]').locator('.ae-companion-body').boundingBox())!;
            await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height * 0.8);
            const open = page.getByTestId('town-companion');
            await expect(open).toBeVisible({ timeout: 10_000 });
            await expect(open).toContainText('종말의 마법사');
            await shot(page, 'plaza');
            expect(await readFaults(page, '[data-testid="town-companion"]')).toEqual(CLEAN);
            await open.click();
            const card = page.locator('[data-testid="town-companion-card"][data-companion="늑대"]');
            await expect(card).toContainText('함께 오른 지도 8');
            await expect(card).toContainText('색이 다릅니다');
            await expect.poll(() => readFaults(page, '[data-testid="town-companion-sheet"]'), { timeout: 3_000 }).toEqual(CLEAN);
            await shot(page, 'sheet');
        });

        test('흔들리는 풀숲을 밟으면 색이 다른 몬스터가 나오고, 그 뒤에는 흔들리지 않는다', async ({ page }) => {
            const spot = await api(page, 'seedRustleScenario', FOREST) as { tile: number; nodeId: number };
            const rustle = page.getByTestId('road-rustle');
            await expect(rustle).toHaveAttribute('data-rustle-tile', String(spot.tile));
            await expect(page.locator(`[data-node-id="${spot.nodeId}"]`)).toHaveAccessibleName(/풀숲이 흔들립니다/);
            await shot(page, 'rustle');
            // 조우는 빈손 · 정예 · 유물일 수도 있다(셋에 하나) — 일반 적이 나오는 씨앗으로 고정한다
            await page.evaluate(() => { document.documentElement.dataset.aetheriaExploreSeed = '2'; });
            const before = await readTile(page);
            const box = (await rustle.boundingBox())!;
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            await expect.poll(() => readTile(page), { timeout: 5_000 }).not.toBe(before);
            await expect(rustle).toHaveCount(0, { timeout: 10_000 });
            const foe = page.locator('[class*="is-tint-"]').first();
            await expect(foe).toBeAttached({ timeout: 10_000 });
            await page.waitForTimeout(150);
            await shot(page, 'tinted');
        });
    });
}

for (const loc of [FOREST, '북부 설원', '용암 지대']) test(`흔들리는 풀숲은 ${loc}에서도 옆의 풀숲과 다르고, 움직임 줄이기에서는 옆으로 누운 채 선다`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await startE2ERun(page);
    await setShell(page, true);
    await api(page, 'seedRustleScenario', loc);
    await settleMoments(page);
    const rustle = page.getByTestId('road-rustle');
    const style = await rustle.locator('.ae-road-mark').first().evaluate((node) => {
        const { animationName, transform } = getComputedStyle(node);
        return { animationName, transform };
    });
    expect(style.animationName).toBe('none');
    expect(style.transform).not.toBe('none');
    const box = (await rustle.boundingBox())!;
    const clip = { x: Math.max(0, box.x - 72), y: Math.max(0, box.y - 72), width: 192, height: 192 };
    const still = await page.screenshot({ path: test.info().outputPath('rustle-still.png'), clip });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(async () => (await page.screenshot({ path: test.info().outputPath('rustle-moving.png'), clip })).equals(still)).toBe(false);
});
