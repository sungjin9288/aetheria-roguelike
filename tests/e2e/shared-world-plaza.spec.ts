import { expect, test, type Page } from '@playwright/test';
import { DB } from '../../src/data/db';
import { INITIAL_STATE } from '../../src/reducers/gameReducer';
import { createFieldMapState } from '../../src/systems/fieldMapWalk';
import { getFieldNodeLayout } from '../../src/systems/fieldNodeState';
import { generateFieldRoad } from '../../src/systems/fieldRoad';
import { getRoadWanderer } from '../../src/systems/wanderer';
import { buildFieldRoadTilemap, getSolidRoadTiles } from '../../src/utils/fieldRoadScene';
import { SIZES, settleMoments } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, readFaults, setShell } from './worldShellHelpers';

/** 광장의 다른 모험가와 떠돌이(2026-12-30, docs/design/overhaul-2026-12/SHARED_WORLD_PLAN.md §4) */
const ENTRIES = [['u1', '성진', '나이트'], ['u2', 'W'.repeat(20), '아크메이지'], ['u3', '달빛아래홀로걷는나그네의긴이름', '어쌔신']]
    .map(([uid, nickname, job], index) => ({ uid, nickname, job, level: 20, bestLevel: 48, prestigeRank: index, abyssRecord: index * 21, activeTitle: null }));

/** 떠돌이가 선 첫 지도의 탐험 수와, 그 사람과 가장 가까운 노드 — e2e는 '새 전투'를 끄고 시작해 샛길이 없는 길이다 */
const findWandererMap = (loc: string): readonly [explores: number, pos: number] => {
    for (let explores = 0; explores < 40; explores += 1) {
        const player = { ...INITIAL_STATE.player, loc, level: 20, stats: { ...INITIAL_STATE.player.stats, explores } };
        const layout = getFieldNodeLayout(createFieldMapState(player, loc), DB.MAPS[loc]);
        const road = generateFieldRoad(layout);
        const wanderer = getRoadWanderer(player, layout, road, getSolidRoadTiles(road, buildFieldRoadTilemap(road)));
        if (!wanderer) continue;
        const gapOf = (id: number) => Math.abs((road.nodeTiles[id] % road.width) - (wanderer.tile % road.width))
            + Math.abs(Math.floor(road.nodeTiles[id] / road.width) - Math.floor(wanderer.tile / road.width));
        const ids = layout.nodes.map(({ id }) => id).filter((id) => id !== layout.summit);
        return [explores, ids.reduce((best, id) => (gapOf(id) < gapOf(best) ? id : best))];
    }
    throw new Error(`${loc}: 떠돌이가 선 지도가 없다`);
};

const seedPlaza = async (page: Page, loc: string, entries: typeof ENTRIES) => {
    expect(await page.evaluate(([name, list]) => window.__AETHERIA_TEST_API__?.seedPlazaScenario(name, list), [loc, entries] as const)).toBe(true);
    await expect(page.getByTestId('town-visitor').first()).toBeAttached();
    await settleMoments(page);
};
/** 그 사람이 선 땅을 누른다 — 곁으로 걸어가 말을 듣는다 */
const tapFigure = async (page: Page, testId: string, index: number) => {
    const spot = await page.getByTestId(testId).nth(index).boundingBox();
    await page.mouse.click(spot!.x + spot!.width / 2, spot!.y + spot!.height / 2);
};
const expectInside = async (page: Page, testId: string) => {
    await settleMoments(page);
    await expect.poll(async () => {
        const box = await page.getByTestId(testId).boundingBox();
        const { width, height } = page.viewportSize()!;
        return box !== null && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
    }).toBe(true);
};

for (const size of SIZES) {
    test.describe(`광장의 다른 모험가 · ${size.width}×${size.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        test('다른 플레이어 곁에 서면 기록이 말풍선과 알림 줄에 뜬다', async ({ page }) => {
            await seedPlaza(page, '시작의 마을', ENTRIES);
            await expect(page.locator('[data-testid="town-visitor"][data-visitor-kind="ranker"]')).toHaveCount(3);
            await expect(page.locator('[data-testid="town-visitor"][data-visitor-kind="wanderer"]')).toHaveCount(1);
            await tapFigure(page, 'town-visitor', 0);
            await expect(page.getByTestId('town-bubble')).toContainText('명예의 전당', { timeout: 10_000 });
            await expect(page.getByTestId('town-world-status')).toContainText('명예의 전당');
            await expectInside(page, 'town-bubble');
            expect(await readFaults(page, '[data-testid="town-bubble"]')).toEqual(CLEAN);
        });

        test('접속하지 않아도 떠돌이 둘이 서 있다', async ({ page }) => {
            await seedPlaza(page, '여행자의 쉼터', []);
            await expect(page.locator('[data-testid="town-visitor"][data-visitor-kind="wanderer"]')).toHaveCount(2);
            await expect(page.locator('[data-visitor-kind="ranker"]')).toHaveCount(0);
        });

        test('길가의 떠돌이 곁에 멈춰 서면 한마디 한다', async ({ page }) => {
            await page.evaluate(([explores, pos]) => window.__AETHERIA_TEST_API__?.seedWalkedFieldScenario('고요한 숲', explores, pos), findWandererMap('고요한 숲'));
            await expect(page.getByTestId('road-wanderer')).toBeVisible();
            await settleMoments(page);
            await tapFigure(page, 'road-wanderer', 0);
            await expect(page.getByTestId('road-wanderer-bubble')).toBeVisible({ timeout: 10_000 });
            await expect(page.getByTestId('road-wanderer-status')).not.toBeEmpty();
            await expectInside(page, 'road-wanderer-bubble');
            expect(await readFaults(page, '[data-testid="road-wanderer-bubble"]')).toEqual(CLEAN);
        });
    });
}
