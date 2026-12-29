import { test, expect, type Page } from '@playwright/test';
import { BALANCE } from '../../src/data/constants';
import { NO_STEER_MEMORY, steerFieldTile, type FieldSteerVector } from '../../src/systems/fieldSteer';
import {
    findNearestFieldTile, getFieldTileDirection, getFieldTileNode, getFieldTilePath, getWalkableFieldTiles, getWalkableNeighbors, planFieldTilePath,
    type FieldWalkDirection,
} from '../../src/systems/fieldTileWalk';
import { SIZES, openSettings, readFocus, readGame, readRoad, readTile, seedWalk, walkTo } from './fieldRoadHelpers';
import { selectFieldNode, startE2ERun } from './testHelpers';

/**
 * E2E: 길 지도의 걷기 — 2026-12-26 길은 모두 걷는다(FREE_WALK_PLAN §3, 소유자 요청 "길 모양은 전부 다 갈 수 있어야 / 어딜 눌러도 이동 / 한칸씩이 아니라 자연스럽게"): (1) 어디든 짧게 눌러도
 * 가장 가까운 길 칸까지 끝까지 걷고 걷는 중에 다시 누르면 목적지가 바뀐다 (2) 누르고 있으면 손가락을 따라, 밀면 떠오르는 조이스틱 쪽으로 이어 걷고 떼면 선다
 * (3) 방향키 · WASD도 조이스틱과 같다(두 키면 대각선) (4) 온 길을 되돌아가고 옆 갈래로도 걷는다 — 밟은 노드에서는 아무 일도 없다 (5) 꼭대기에서 걸어
 * 내려가면 고르기가 닫히고 다시 밟으면 다시 뜬다 (6) 대화상자 · 설정의 한 글자 단축키 끔을 지킨다. 칸 · 갈림길 · 조향의 정본은
 * tests/field-tile-walk-contract.test.js · field-steer-contract.test.js · field-walk-drivers-contract.test.js다.
 */

type Road = Awaited<ReturnType<typeof readRoad>>;
type Point = { x: number; y: number };

const KEY: Record<FieldWalkDirection, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const PUSH: Record<FieldWalkDirection, FieldSteerVector> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** 지도 틀의 화면 자리와 칸 크기 */
const readTrack = (page: Page) => page.getByTestId('field-map').evaluate((section) => {
    const track = section.querySelector<HTMLElement>('.ae-road-track')!.getBoundingClientRect();
    const frame = section.querySelector<HTMLElement>('[data-testid="field-road-scroll"]')!.getBoundingClientRect();
    const cols = Number(section.querySelector<HTMLElement>('.ae-road-track')!.style.getPropertyValue('--ae-road-cols'));
    return {
        left: track.left, top: track.top, size: track.width / cols,
        frame: { left: frame.left, top: frame.top, right: frame.right, bottom: frame.bottom },
    };
});

/** 화면이 멈춘 뒤의 지도 틀 */
const settledTrack = async (page: Page) => {
    await expect(page.getByTestId('field-road-hero')).toHaveAttribute('data-hero-walking', 'false');
    await expect.poll(async () => (await readFocus(page)).settled, { timeout: 5_000 }).toBe(true);
    return readTrack(page);
};
const toScreen = ({ road }: Pick<Road, 'road'>, track: Awaited<ReturnType<typeof readTrack>>, tile: number): Point => ({
    x: track.left + ((tile % road.width) + 0.5) * track.size,
    y: track.top + (road.height - 0.5 - Math.floor(tile / road.width)) * track.size,
});
/** 손가락으로 누를 수 있는 자리인가 — 지도 위에 덮은 것(칩 · 안내 · 옆 화살표)이 없다 */
const isPressable = (page: Page, point: Point) => page.evaluate(({ x, y }) => (
    Boolean(document.elementFromPoint(x, y)?.closest('[data-testid="field-road-scroll"]'))
), point);

/** 이어 걷는 동안 그 칸에 들어선 순간까지 기다린다 — 한 칸보다 성긴 확인은 그 칸을 놓친다 */
const passTile = (page: Page, tile: number) => page.waitForFunction(
    (want) => document.querySelector<HTMLElement>('[data-testid="field-map"]')?.dataset.fieldTile === want, String(tile), { polling: 'raf', timeout: 8_000 },
);

const startTouch = async (page: Page, points: readonly Point[]) => {
    const cdp = await page.context().newCDPSession(page);
    const move = (point: Point) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] });
    for (const point of points.slice(1)) await move(point);
    return { move, end: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) };
};

/** 선 노드에서 다른 노드를 밟지 않고 닿는 칸들 — 조우 · 상자가 끼지 않는다 */
const readQuietTiles = ({ road, pos }: Road): number[] => {
    const seen = new Set([road.nodeTiles[pos]]);
    for (const tile of seen) for (const to of getWalkableNeighbors(road, tile)) if ([null, pos].includes(getFieldTileNode(road, to))) seen.add(to);
    return [...seen];
};
/** 화면에 보이는 가장 먼 길 — 다른 노드가 끼지 않는 칸 */
const pickFarTile = async (page: Page, now: Road, from: number) => {
    const track = await settledTrack(page);
    const spots: Array<{ tile: number; at: Point; path: readonly number[] }> = [];
    for (const tile of readQuietTiles(now)) {
        const at = toScreen(now, track, tile);
        const path = getFieldTilePath(now.road, from, tile);
        if (path.length >= 2 && await isPressable(page, at)) spots.push({ tile, at, path });
    }
    const far = spots.sort((a, b) => b.path.length - a.path.length)[0];
    expect(far, '화면에 두 칸 넘게 떨어진 길이 보인다').toBeTruthy();
    return far;
};
/** 한쪽을 계속 밀 때 밟는 칸들 — 다른 노드를 밟기 전까지 */
const readPushPath = ({ road, pos }: Road, from: number, push: FieldSteerVector): number[] => {
    const tiles: number[] = [];
    let memory = NO_STEER_MEMORY;
    for (let tile = from; tiles.length < 60;) {
        const step = steerFieldTile(road, tile, push, memory);
        if (step.next === null || ![null, pos].includes(getFieldTileNode(road, step.next))) break;
        memory = step.memory;
        tile = step.next;
        tiles.push(tile);
    }
    return tiles;
};
/** 방향키를 한 번씩 눌러 칸들을 그대로 밟는다 */
const walkKeys = async (page: Page, { road }: Road, tiles: readonly number[]) => {
    let from = await readTile(page);
    for (const tile of tiles) {
        await page.keyboard.press(KEY[getFieldTileDirection(road, from, tile)!]);
        await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-tile', String(tile));
        from = tile;
    }
};
/** 떼면 선다 — 이미 들어선 칸이나 그다음 칸이다 */
const expectStoppedNear = async (page: Page, tiles: readonly number[], at: number) => {
    await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS * 3);
    const end = await readTile(page);
    expect(tiles.slice(at, at + 2), `${tiles.join(' ')} 중 ${end}`).toContain(end);
    await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS * 2);
    expect(await readTile(page), '선 뒤에는 그대로다').toBe(end);
    await expect(page.getByTestId('field-road-hero')).toHaveAttribute('data-hero-walking', 'false');
    return end;
};

for (const size of [SIZES[0], SIZES[2]]) {
    test.describe(`길 걷기 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await seedWalk(page, 'road');
        });

        test('짧게 눌러도 그 자리까지 끝까지 걷고, 걷는 중에 다시 누르면 목적지가 바뀐다', async ({ page }) => {
            const map = page.getByTestId('field-map');
            const now = await readRoad(page);
            const far = await pickFarTile(page, now, now.road.nodeTiles[now.pos]);
            await page.touchscreen.tap(far.at.x, far.at.y);
            await expect(map).toHaveAttribute('data-field-goal', String(far.tile));
            await expect(page.getByTestId('field-road-goal')).toHaveCount(1);
            await expect(map).toHaveAttribute('data-field-tile', String(far.tile));
            await expect(map, '닿으면 표시가 사라진다').not.toHaveAttribute('data-field-goal', /.*/);
            await expect(page.getByTestId('field-road-goal')).toHaveCount(0);
            await expect(map, '다른 노드를 밟지 않았다').toHaveAttribute('data-field-pos', String(now.pos));

            // 걷는 중에 다시 누르면 바로 그쪽이다
            const away = await pickFarTile(page, now, far.tile);
            await page.touchscreen.tap(away.at.x, away.at.y);
            await expect(map).not.toHaveAttribute('data-field-tile', String(far.tile));
            const again = toScreen(now, await readTrack(page), far.tile);
            await page.touchscreen.tap(again.x, again.y);
            await expect(map).toHaveAttribute('data-field-tile', String(far.tile));
            await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS * 3);
            expect(await readTile(page)).toBe(far.tile);
        });

        test('나무 위를 눌러도 가장 가까운 길까지 걷는다', async ({ page }) => {
            const now = await readRoad(page);
            const start = now.road.nodeTiles[now.pos];
            const quiet = new Set(readQuietTiles(now));
            const walkable = getWalkableFieldTiles(now.road);
            const track = await settledTrack(page);
            const spots: Array<{ at: Point; goal: number }> = [];
            for (let y = track.frame.top + 24; y < track.frame.bottom - 8; y += 24) {
                for (let x = track.frame.left + 24; x < track.frame.right - 8; x += 24) {
                    const point = { x: (x - track.left) / track.size, y: (y - track.top) / track.size };
                    const own = (now.road.height - 1 - Math.floor(point.y)) * now.road.width + Math.floor(point.x);
                    const goal = findNearestFieldTile(now.road, point);
                    if (!walkable.has(own) && quiet.has(goal) && goal !== start && await isPressable(page, { x, y })) spots.push({ at: { x, y }, goal });
                }
            }
            expect(spots.length, '길이 아닌 자리').toBeGreaterThan(0);
            const { at, goal } = spots[Math.floor(spots.length / 2)];
            await page.touchscreen.tap(at.x, at.y);
            await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-tile', String(goal));
        });

        test('밀면 누른 자리에 조이스틱이 뜨고 민 쪽으로 꺾인 길도 이어 걷다가, 떼면 선다', async ({ page }) => {
            const now = await readRoad(page);
            const start = now.road.nodeTiles[now.pos];
            const tiles = readPushPath(now, start, PUSH.up);
            expect(tiles.length, '위로 밀기만 해도 여러 칸이다').toBeGreaterThanOrEqual(2);
            const stick = page.getByTestId('field-road-stick');
            await expect(stick).toBeHidden();
            const { frame } = await settledTrack(page);
            const origin = { x: (frame.left + frame.right) / 2, y: frame.bottom - 30 };
            const finger = await startTouch(page, [0, 12, 24, 36].map((up) => ({ x: origin.x, y: origin.y - up })));
            await expect(stick).toBeVisible();
            const ring = (await stick.boundingBox())!;
            expect(Math.hypot(ring.x + ring.width / 2 - origin.x, ring.y + ring.height / 2 - origin.y), '누른 자리가 한가운데다').toBeLessThanOrEqual(2);
            // 마지막 움직임은 다음 화면 갱신 때 닿는다 — 곧바로 읽으면 그 앞의 자리다
            await expect.poll(async () => {
                const knob = (await stick.locator('span').boundingBox())!;
                return origin.y - (knob.y + knob.height / 2);
            }, { message: '손잡이가 민 쪽으로 간다', intervals: [16] }).toBeGreaterThan(30);
            const stop = tiles.length - 2;
            if (tiles[stop] !== start) await passTile(page, tiles[stop]);
            await finger.end();
            await expect(stick).toBeHidden();
            const end = await expectStoppedNear(page, tiles, stop);
            await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-pos', String(now.pos));

            // 뒤로 밀면 온 길을 되돌아간다
            const down = readPushPath(now, end, PUSH.down);
            const again = await startTouch(page, [0, 12, 24, 36].map((by) => ({ x: origin.x, y: frame.top + 60 + by })));
            await passTile(page, down.at(-1)!);
            await expect(page.getByTestId('field-road-hero'), '그쪽으로 길이 없으면 한 번 부딪힌다').toHaveAttribute('data-hero-bump', 'down', { timeout: 2_000 });
            await again.end();
        });

        test('누르고 있으면 손가락을 따라가고, 떼면 선다', async ({ page }) => {
            const now = await readRoad(page);
            const far = await pickFarTile(page, now, now.road.nodeTiles[now.pos]);
            const finger = await startTouch(page, [far.at]);
            await passTile(page, far.path[0]);
            await finger.end();
            await expect(page.getByTestId('field-road-stick')).toBeHidden();
            await expectStoppedNear(page, [...far.path], 0);
        });

        test('이어 걷는 동안 주인공이 칸 사이에서 멈칫하지 않고, 주인공이 서면 땅도 함께 선다', async ({ page }) => {
            const now = await readRoad(page);
            const tiles = readPushPath(now, now.road.nodeTiles[now.pos], PUSH.up);
            await settledTrack(page);
            await page.evaluate(() => {
                const box = document.querySelector<HTMLElement>('[data-testid="field-road-scroll"]')!;
                const track = document.querySelector<HTMLElement>('.ae-road-track')!;
                const seen: Array<{ t: number; x: number; y: number; left: number; top: number }> = [];
                (window as unknown as { __walk: typeof seen }).__walk = seen;
                const look = (t: number) => {
                    const hero = document.querySelector<HTMLElement>('[data-testid="field-road-hero"]');
                    if (!hero) return;
                    const [at, ground] = [hero.getBoundingClientRect(), track.getBoundingClientRect()];
                    seen.push({ t, x: at.left - ground.left, y: at.top - ground.top, left: box.scrollLeft, top: box.scrollTop });
                    requestAnimationFrame(look);
                };
                requestAnimationFrame(look);
            });
            // 노드에 오르면 화면이 다음 갈 곳을 비추러 옮겨 간다 — 그 앞에서 떼어 걷는 동안만 잰다
            await page.keyboard.down(KEY.up);
            await passTile(page, tiles[tiles.length - 2] ?? tiles[0]);
            await page.keyboard.up(KEY.up);
            const end = await expectStoppedNear(page, tiles, Math.max(0, tiles.length - 2));
            const steps = tiles.indexOf(end) + 1;
            const seen = await page.evaluate(() => (window as unknown as { __walk: Array<{ t: number; x: number; y: number; left: number; top: number }> }).__walk);
            const moves = seen.slice(1).flatMap((now2, i) => (Math.hypot(now2.x - seen[i].x, now2.y - seen[i].y) > 0.3 ? [now2.t] : []));
            const scrolls = seen.slice(1).flatMap((now2, i) => (Math.hypot(now2.left - seen[i].left, now2.top - seen[i].top) > 0.3 ? [now2.t] : []));
            const walked = moves.at(-1)! - moves[0];
            // 그림 간격은 기기마다 다르다 — 칸 사이의 멈칫은 걷는 시간이 칸 수보다 길어지는 것으로 잰다. 떠날 때 · 설 때 느린 만큼만 더 걸린다
            expect(walked, `${steps}칸을 ${walked.toFixed(0)}ms에 걸었다`).toBeLessThan(BALANCE.FIELD_ROAD_STEP_MS * steps + BALANCE.FIELD_ROAD_EASE_MS + 60);
            expect(scrolls.at(-1) ?? 0, '주인공이 선 뒤에 땅이 더 미끄러지지 않는다').toBeLessThanOrEqual(moves.at(-1)! + 20);
        });

        test('온 길을 되돌아가고 옆 갈래로도 걷는다 — 밟은 노드에서는 아무 일도 없다', async ({ page }) => {
            const map = page.getByTestId('field-map');
            const now = await readRoad(page);
            const { layout, road, pos } = now;
            const start = road.nodeTiles[pos];
            const [first, side] = [...layout.nodes[pos].next].sort((a, b) => Number(layout.nodes[a].kind === 'encounter') - Number(layout.nodes[b].kind === 'encounter'));
            expect(side, '입구에서 두 갈래로 갈린다').toBeDefined();
            await walkTo(page, String(first));
            await expect(page.getByTestId(`field-node-${side}`), '노드 단추는 위로 이어진 곳만이다').toBeDisabled();
            const climbed = (await readGame(page)).player;

            // 입구까지 되돌아간다 — 자리만 바뀐다
            await walkKeys(page, now, [...planFieldTilePath(road, first, road.nodeTiles[first], pos)]);
            await expect(map).toHaveAttribute('data-field-pos', String(pos));
            const back = (await readGame(page)).player;
            expect(back.explores, '밟은 노드는 조우가 아니다').toBe(climbed.explores);
            expect(back.fieldMap.visited).toEqual(climbed.fieldMap.visited);
            expect(back.fieldMap.openedChests).toEqual(climbed.fieldMap.openedChests);

            // 옆 갈래 — 예전에는 벽이었다. 그 노드로 오르는 칸(풀숲에서 터질 수도 있다)의 앞까지는 아무 일도 없고, 밟으면 그 노드로 오른다
            const route = planFieldTilePath(road, pos, start, side);
            const path = route.slice(0, route.findIndex((tile) => getFieldTileNode(road, tile) === side) + 1);
            await walkKeys(page, now, path.slice(0, -1));
            await expect(map).toHaveAttribute('data-field-pos', String(pos));
            await page.keyboard.press(KEY[getFieldTileDirection(road, path.at(-2) ?? start, path.at(-1)!)!]);
            await expect.poll(async () => (await readGame(page)).player?.fieldMap?.visited, { timeout: 5_000 }).toContain(side);
        });

        test('밟은 노드는 누르고 있던 입력을 끊지 않는다 — 아무것도 열리지 않으면 이어 걷는다', async ({ page }) => {
            const now = await readRoad(page);
            const { layout, road, pos } = now;
            const first = [...layout.nodes[pos].next].sort((a, b) => Number(layout.nodes[a].kind === 'encounter') - Number(layout.nodes[b].kind === 'encounter'))[0];
            await walkTo(page, String(first));
            const down = planFieldTilePath(road, first, road.nodeTiles[first], pos);
            await walkKeys(page, now, down.slice(0, 1));
            // 노드를 지나 두 칸 넘게 — 위로 밀고 있으면 밟은 노드에서 서지 않고 지나간다
            const over = readPushPath({ ...now, pos: first }, down[0], PUSH.up);
            const passed = over.indexOf(road.nodeTiles[first]);
            expect(passed, '위로 밀면 그 노드를 지난다').toBeGreaterThanOrEqual(0);
            expect(over.length, '그 뒤로도 길이 이어진다').toBeGreaterThan(passed + 1);
            await page.keyboard.down(KEY.up);
            await passTile(page, over[passed + 1]);
            await page.keyboard.up(KEY.up);
        });
    });
}

test('길 걷기: 두 방향키를 함께 누르면 대각선이고, 한 번 누르면 한 칸이다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    const now = await readRoad(page);
    const start = now.road.nodeTiles[now.pos];
    const diagonal = { up: { x: Math.SQRT1_2, y: -Math.SQRT1_2 }, down: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } };
    const [side, push] = readPushPath(now, start, diagonal.up).length >= readPushPath(now, start, diagonal.down).length
        ? ['right', diagonal.up] as const : ['left', diagonal.down] as const;
    const tiles = readPushPath(now, start, push);
    expect(tiles.length).toBeGreaterThanOrEqual(2);
    await settledTrack(page);
    await page.keyboard.press(KEY.up);
    await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS * 3);
    expect(await readTile(page), '한 번 누르면 한 칸').toBe(start + now.road.width);
    await page.keyboard.press(KEY.down);
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-tile', String(start));
    await settledTrack(page);
    await page.keyboard.down(KEY[side]);
    await page.keyboard.down(KEY.up);
    await passTile(page, tiles.at(-1)!);
    await page.keyboard.up(KEY.up);
    await page.keyboard.up(KEY[side]);
});

/** 키를 누르기만 한 입력 — 떼는 신호(keyup)를 놓친 경우를 만든다 */
const pressWithoutRelease = (page: Page, key: string) => page.evaluate((code) => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true, cancelable: true }));
}, key);

test('길 걷기: 떼는 신호를 놓친 키는 Cmd에서 놓이고, 다시 누르면 곧바로 걷는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    const now = await readRoad(page);
    const start = now.road.nodeTiles[now.pos];
    const tiles = readPushPath(now, start, PUSH.up);
    expect(tiles.length, '놓이지 않으면 더 걸을 길이 있다').toBeGreaterThanOrEqual(3);
    await settledTrack(page);
    await pressWithoutRelease(page, KEY.up);
    await pressWithoutRelease(page, 'Meta');
    const end = await expectStoppedNear(page, tiles, 0);
    await pressWithoutRelease(page, KEY.down);
    await pressWithoutRelease(page, 'Meta');
    await expect(page.getByTestId('field-map')).not.toHaveAttribute('data-field-tile', String(end));
});

test('길 걷기: 꼭대기에서 걸어 내려가면 고르기가 닫히고, 다시 밟으면 다시 뜬다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('door'))).toBe(true);
    const back = page.getByTestId('mobile-console-return-log');
    if (await back.isVisible().catch(() => false)) await back.click();
    const map = page.getByTestId('field-map');
    await expect(page.getByTestId('field-summit-card')).toBeVisible({ timeout: 8_000 });
    const { road, pos } = await readRoad(page);
    await page.keyboard.press(KEY.down);
    await expect(page.getByTestId('field-summit-card')).toHaveCount(0);
    await expect(map).toHaveAttribute('data-field-tile', String(road.nodeTiles[pos] - road.width));
    await expect(map, '자리는 아직 꼭대기다').toHaveAttribute('data-field-pos', String(pos));
    await page.keyboard.press(KEY.up);
    await expect(page.getByTestId('field-summit-card')).toBeVisible();
    // 내려와 있을 때 켠 자동 걷기는 마당으로 돌아가 고르기를 다시 연다(더 오를 곳이 없다)
    await page.keyboard.press(KEY.down);
    await expect(page.getByTestId('field-summit-card')).toHaveCount(0);
    await page.getByTestId('field-walk-start').click();
    await expect(page.getByTestId('field-summit-card')).toBeVisible({ timeout: 5_000 });
    await expect(map).toHaveAttribute('data-field-tile', String(road.nodeTiles[pos]));
    // 고르기 안에 초점이 있으면 방향키로 걷지 않는다
    await page.getByTestId('field-summit-card').locator('button:enabled').first().focus();
    await page.keyboard.press(KEY.down);
    await page.waitForTimeout(400);
    await expect(page.getByTestId('field-summit-card')).toBeVisible();
});

test('길 걷기: 노드 단추로 시작한 걷기도 주인공을 누르면 멈춘다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    const { road, pos } = await readRoad(page);
    const nodeId = Number(await page.locator('[data-node-state="next"]:enabled').first().getAttribute('data-node-id'));
    const path = planFieldTilePath(road, pos, road.nodeTiles[pos], nodeId);
    expect(path.length, '멈출 틈이 있다').toBeGreaterThanOrEqual(4);
    await settledTrack(page);
    await selectFieldNode(page, nodeId);
    await passTile(page, path[0]);
    const hero = (await page.getByTestId('field-road-hero').boundingBox())!;
    await page.touchscreen.tap(hero.x + hero.width / 2, hero.y + hero.height / 2);
    await expect(page.getByTestId('field-road-hero')).toHaveAttribute('data-hero-walking', 'false');
    await page.waitForTimeout(600);
    expect(await readTile(page), '고른 노드까지 가지 않는다').not.toBe(road.nodeTiles[nodeId]);
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-pos', String(pos));
});

test('길 걷기: 걷는 동안 지도가 받는 글자 키를 이동 고르기에서는 넘긴다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    await page.evaluate(() => {
        const passed: string[] = [];
        Object.assign(window, { passedKeys: passed });
        window.addEventListener('keydown', (event) => passed.push(event.key));
    });
    const readPassed = () => page.evaluate(() => (window as unknown as { passedKeys: string[] }).passedKeys);
    await page.keyboard.press('w');
    expect(await readPassed(), '지도가 받았다 — 빠른 칸 2의 물약을 쓰지 않는다').toEqual([]);
    await page.getByTestId('control-move').click();
    await expect.poll(async () => (await readGame(page)).gameState).toBe('moving');
    await page.keyboard.press('w');
    expect(await readPassed(), '이동을 고르는 동안에는 빠른 칸 단축키다').toEqual(['w']);
});

test('길 걷기: WASD는 설정의 한 글자 단축키를 따르고, 대화상자가 열려 있으면 방향키도 걷지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    const map = page.getByTestId('field-map');
    const { road, pos } = await readRoad(page);
    const start = road.nodeTiles[pos];
    const up = String(start + road.width);
    await page.keyboard.press('w');
    await expect(map).toHaveAttribute('data-field-tile', up);
    await page.keyboard.press('s');
    await expect(map).toHaveAttribute('data-field-tile', String(start));

    // 지난 소식 시트(대화상자)가 덮으면 걷지 않는다
    await page.getByTestId('log-sheet-open').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('w');
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await readTile(page)).toBe(start);

    // 한 글자 단축키를 끄면 W는 걷지 않고 방향키는 걷는다
    await openSettings(page);
    const off = page.getByTestId('keyboard-shortcut-settings-off');
    await off.scrollIntoViewIfNeeded();
    await off.click();
    await page.getByTestId('mobile-console-return-log').click();
    await expect(map).toBeVisible();
    await page.keyboard.press('w');
    await page.waitForTimeout(400);
    expect(await readTile(page), '한 글자 단축키를 껐다').toBe(start);
    await page.keyboard.press('ArrowUp');
    await expect(map).toHaveAttribute('data-field-tile', up);
});
