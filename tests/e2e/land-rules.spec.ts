import { expect, test, type Page } from '@playwright/test';
import type { FieldLandPlan } from '../../src/systems/fieldLand';
import { getSlideTile, isIceTile } from '../../src/systems/fieldLandWalk';
import { getFieldNodeLayout } from '../../src/systems/fieldNodeState';
import { generateFieldRoad } from '../../src/systems/fieldRoad';
import { withFieldSpurs } from '../../src/systems/fieldSpur';
import { FIELD_WALK_DIRECTIONS, getFieldTileDirection, getNeighborFieldTile, getWalkableFieldTiles, type FieldWalkDirection } from '../../src/systems/fieldTileWalk';
import type { FieldRoadLayout } from '../../src/types/fieldRoad';
import { DB } from '../../src/data/db';
import { SIZES, readTile, settleMoments, settleToMap } from './fieldRoadHelpers';
import { startE2ERun } from './testHelpers';
import { CLEAN, readFaults, setShell } from './worldShellHelpers';

/** 땅의 규칙 다섯(2026-12-30, docs/design/overhaul-2026-12/LAND_RULES_SPEC.md) — 물길 · 잠긴 방 · 굳은 용암 · 빙판 · 짝 돌기둥과 실내의 땅 */
const KEYS: Readonly<Record<FieldWalkDirection, string>> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const readPlayer = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player);

const seedLand = async (page: Page, loc: string) => {
    const plan = await page.evaluate((name) => window.__AETHERIA_TEST_API__?.seedFieldLandScenario(name), loc);
    if (!plan) throw new Error(`${loc}: 땅의 규칙이 있는 지도가 없다`);
    await expect(page.getByTestId('road-land')).toHaveCount(1);
    await settleMoments(page);
    const { fieldMap } = await readPlayer(page);
    const layout = getFieldNodeLayout(fieldMap, DB.MAPS[loc]);
    return { plan: plan as FieldLandPlan & { pos: number }, road: withFieldSpurs(generateFieldRoad(layout), layout, null) };
};

/** 노드 단추로 그 노드까지 */
const goToNode = async (page: Page, road: FieldRoadLayout, nodeId: number) => {
    if (await readTile(page) === road.nodeTiles[nodeId]) return;
    await page.locator(`[data-node-id="${nodeId}"]`).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => readTile(page), { timeout: 15_000 }).toBe(road.nodeTiles[nodeId]);
};

/** 그쪽 방향키를 짧게 눌러 `to`에 선다 */
const push = async (page: Page, direction: FieldWalkDirection, to: number) => {
    await page.keyboard.down(KEYS[direction]);
    await expect.poll(() => readTile(page), { timeout: 5_000 }).toBe(to);
    await page.keyboard.up(KEYS[direction]);
};
const spurOf = (page: Page, nodeId: number) => page.locator(`[data-testid="road-spur"][data-spur-node="${nodeId}"]`);
const cachesOf = async (page: Page) => (await readPlayer(page)).fieldMap.caches ?? [];

/** 미끄러지며 끝 칸까지 가는 방향들 */
const solveIce = (road: FieldRoadLayout, start: number, goal: number): readonly { direction: FieldWalkDirection; stop: number }[] => {
    const walkable = getWalkableFieldTiles(road);
    const queue: { at: number; moves: readonly { direction: FieldWalkDirection; stop: number }[] }[] = [{ at: start, moves: [] }];
    const seen = new Set([start]);
    for (let head = queue.shift(); head; head = queue.shift()) {
        if (head.at === goal) return head.moves;
        for (const direction of FIELD_WALK_DIRECTIONS) {
            const first = getNeighborFieldTile(road, head.at, direction);
            if (first === null || !walkable.has(first) || !isIceTile(road, first)) continue;
            let [last, at] = [head.at, first];
            for (let next = getSlideTile(road, last, at); next !== null; next = getSlideTile(road, last, at)) [last, at] = [at, next];
            if (seen.has(at)) continue;
            seen.add(at);
            queue.push({ at, moves: [...head.moves, { direction, stop: at }] });
        }
    }
    throw new Error('풀 수 없는 빙판');
};

for (const size of SIZES) {
    test.describe(`땅의 규칙 · ${size.width}×${size.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await setShell(page, true);
        });

        for (const [loc, biome] of [['신성한 호수', 'water'], ['고대 하수도', 'hall']]) test(`물레를 밟으면 물길이 바뀌어 막힌 샛길이 열린다 — ${loc}`, async ({ page }) => {
            const { plan, road } = await seedLand(page, loc);
            await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-biome', biome);
            const { nodeId, tile } = plan.device!;
            const before = await page.getByTestId('road-spur').evaluateAll((all) => all.map((one) => one.getAttribute('data-spur-open')));
            await goToNode(page, road, nodeId);
            await push(page, getFieldTileDirection(road, road.nodeTiles[nodeId], tile)!, tile);
            await expect(page.getByTestId('road-land')).toHaveAttribute('data-land-turned', 'true');
            await expect(page.getByTestId('log-notice')).toContainText('물길');
            const after = await page.getByTestId('road-spur').evaluateAll((all) => all.map((one) => one.getAttribute('data-spur-open')));
            expect(after).not.toEqual(before);
            expect(await readFaults(page, '[data-testid="world-shell"]')).toEqual(CLEAN);
            await page.screenshot({ path: test.info().outputPath('land.png') });
        });

        test('잠긴 방은 열쇠를 줍기 전에는 막혀 있고, 열쇠의 노드를 지나면 열린다', async ({ page }) => {
            const { plan, road } = await seedLand(page, '지하 미궁');
            await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-biome', 'hall');
            const [{ nodeId, gateTile, cacheTile }] = plan.spurs;
            const nodeTile = road.nodeTiles[nodeId];
            await goToNode(page, road, nodeId);
            await expect(spurOf(page, nodeId)).toHaveAttribute('data-spur-open', 'false');
            const toward = getFieldTileDirection(road, nodeTile, gateTile)!;
            await page.keyboard.down(KEYS[toward]);
            await page.waitForTimeout(600);
            await page.keyboard.up(KEYS[toward]);
            expect(await readTile(page)).not.toBe(gateTile);
            await page.screenshot({ path: test.info().outputPath('land.png') });
            await page.locator(`[data-node-id="${plan.keyNode}"]`).focus();
            await page.keyboard.press('Enter');
            await expect.poll(async () => (await readPlayer(page)).fieldMap.visited.includes(plan.keyNode), { timeout: 20_000 }).toBe(true);
            await settleToMap(page);
            await expect(spurOf(page, nodeId)).toHaveAttribute('data-spur-open', 'true');
            await goToNode(page, road, nodeId);
            await push(page, toward, cacheTile);
            await expect.poll(() => cachesOf(page)).toContain(nodeId);
        });

        test('굳은 용암은 한쪽만 건널 수 있다 — 한쪽을 찾으면 다른 쪽이 무너진다', async ({ page }) => {
            const { plan, road } = await seedLand(page, '화염의 사원');
            const [gold, goods] = plan.spurs;
            const before = (await readPlayer(page)).gold;
            await page.screenshot({ path: test.info().outputPath('land.png') });
            await goToNode(page, road, gold.nodeId);
            await push(page, getFieldTileDirection(road, road.nodeTiles[gold.nodeId], gold.gateTile)!, gold.cacheTile);
            await expect.poll(() => cachesOf(page)).toEqual([gold.nodeId]);
            expect((await readPlayer(page)).gold).toBeGreaterThan(before);
            await expect(spurOf(page, goods.nodeId)).toHaveAttribute('data-spur-open', 'false');
        });

        test('빙판은 막힐 때까지 미끄러지고, 순서를 찾으면 끝의 보따리에 닿는다', async ({ page }) => {
            const { plan, road } = await seedLand(page, '북부 설원');
            const [{ nodeId, gateTile, cacheTile }] = plan.spurs;
            await goToNode(page, road, nodeId);
            const [first, ...rest] = solveIce(road, gateTile, cacheTile);
            await page.screenshot({ path: test.info().outputPath('land.png') });
            // 어귀는 눈이라 거기서 선다 — 짧게 한 칸만 누른다
            await push(page, getFieldTileDirection(road, road.nodeTiles[nodeId], gateTile)!, gateTile);
            for (const { direction, stop } of [first, ...rest]) {
                if (await readTile(page) !== stop) {
                    await page.keyboard.press(KEYS[direction]);
                    await expect.poll(() => readTile(page), { timeout: 5_000 }).toBe(stop);
                }
                await page.waitForTimeout(300);
            }
            await expect.poll(() => cachesOf(page)).toContain(nodeId);
        });

        test('짝 돌기둥에 들어서면 외딴 칸으로 건너가고, 떠나려 하면 돌아온다', async ({ page }) => {
            const { plan, road } = await seedLand(page, '바람의 고원');
            const { nodeId, tile } = plan.device!;
            const [{ nodeId: far, cacheTile }] = plan.spurs;
            await goToNode(page, road, nodeId);
            await page.screenshot({ path: test.info().outputPath('land.png') });
            await push(page, getFieldTileDirection(road, road.nodeTiles[nodeId], tile)!, cacheTile);
            await expect.poll(() => cachesOf(page)).toContain(far);
            await page.waitForTimeout(500);
            await page.screenshot({ path: test.info().outputPath('crossed.png') });
            await page.keyboard.press('ArrowDown');
            await expect.poll(async () => [tile, road.nodeTiles[nodeId]].includes(await readTile(page)), { timeout: 5_000 }).toBe(true);
        });
    });
}
