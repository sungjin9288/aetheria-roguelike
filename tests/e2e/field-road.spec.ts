import { test, expect, type Page } from '@playwright/test';
import { BALANCE } from '../../src/data/constants';
import { ROAD_CORNER_SAVING_TILES } from '../../src/systems/fieldRoadMotion';
import { planFieldTilePath } from '../../src/systems/fieldTileWalk';
import { SIZES, readFocus, readGame, readRoad, readTile, seedWalk, setRoad, walkTo } from './fieldRoadHelpers';
import { selectFieldNode, startE2ERun } from './testHelpers';

/**
 * E2E: 길 지도(2026-12 길 필드, 소유자 결정 "C안 숲 시제품" → "지금 켠다", 기본 켬 — 원장 §202). 설정 '길 지도'가 켜진(기본) 플레이어의 고요한 숲은 노드 지도를
 * 픽셀 숲길로 그린다 — 표시만 바뀌고 걷는 규칙은 노드 지도 그대로다(정본: tests/field-road-prototype.test.js · node-map.spec.ts).
 * 세 폭에서 (1) 새 캐릭터는 길로 그려지고 설정을 끄면 노드 지도로 돌아온다 (2) 배치(노드 단추 44px · 가로 넘침 없음 · 그림이 길 폭을 채운다)
 * (3) 노드 단추(키보드)로 고르면 말이 그 노드까지 걸어가 서고 지나온 길 · 연 상자가 그림에 남는다.
 * 2026-12 확장: 노드 지도 지역 전부에서 켜지고 색은 지역의 바이옴 팔레트다 — (4) 숲이 아닌 지역도 길로 그려지고 그 지도의 색이 숲과 다르다.
 * 2026-12 초점: (5) 걸음마다 갈 곳 단추가 칸 안에 온전히 보이거나 그쪽에 화살표가 서고, 말이 칸 안이다 — 375×667(지도 칸 약 190 ~ 244px)에서
 * 다음 층이 언제나 위로 잘렸다 (6) 칸 높이가 바뀌면 초점을 다시 맞춘다 (7) 새 지도에서는 곧바로 선다(1,600px 남짓을 굴리는 동안 말이 화면 밖이었다).
 * 2026-12 걷는 모습 · 움직임 줄이기: (8) 칸마다 같은 시간이 걸리고(모퉁이는 둥글게 도는 만큼 짧다) 다음 노드의 칸을 밟은 뒤에만 걸음이 나간다. 걷는 동안 주인공은 걷는 상태(들썩임 · 발먼지)이고
 * 다 걸으면 선다 — 움직임 줄이기면 걷는 상태 없이 칸마다 곧바로 선다.
 * 어디든 누르고 · 밀고 · 방향키로 걷는 것은 field-road-walk.spec.ts가 잡는다.
 */

const focusProblems = (focus: Awaited<ReturnType<typeof readFocus>>): string[] => {
    const problems: string[] = [];
    if (!focus.settled) problems.push('굴리는 중');
    if (focus.heroX < 0 || focus.heroX > focus.width || focus.heroY < 0 || focus.heroY > focus.height) {
        problems.push(`말 ${Math.round(focus.heroX)},${Math.round(focus.heroY)} / 칸 ${Math.round(focus.width)}×${Math.round(focus.height)}`);
    }
    focus.next.forEach((node) => {
        if (node.top < -1 || node.bottom > focus.height + 1) problems.push(`갈 곳 ${node.id} 위아래 ${Math.round(node.top)}~${Math.round(node.bottom)}`);
        if (node.left < -1 && !focus.arrowLeft) problems.push(`갈 곳 ${node.id} 왼쪽으로 잘림(화살표 없음)`);
        if (node.right > focus.width + 1 && !focus.arrowRight) problems.push(`갈 곳 ${node.id} 오른쪽으로 잘림(화살표 없음)`);
    });
    return problems;
};

const expectFocused = async (page: Page, where: string) => {
    await expect.poll(async () => focusProblems(await readFocus(page)).join(' · '), { timeout: 6_000, message: where }).toBe('');
};

for (const size of SIZES) {
    test.describe(`숲길 지도 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
        });

        test('새 캐릭터는 설정을 건드리지 않아도 고요한 숲이 길로 그려지고, 배치가 화면 안이다', async ({ page }) => {
            await seedWalk(page, 'road');
            const map = page.getByTestId('field-map');
            await expect(page.getByTestId('field-map-tap-hint')).toBeVisible();

            const sizes = await map.locator('[data-node-id]').evaluateAll((nodes) => nodes.map((node) => {
                const rect = node.getBoundingClientRect();
                return { id: node.getAttribute('data-node-id'), width: rect.width, height: rect.height };
            }));
            expect(sizes.length).toBeGreaterThan(5);
            for (const node of sizes) {
                expect(node.width, `노드 ${node.id} 너비`).toBeGreaterThanOrEqual(44);
                expect(node.height, `노드 ${node.id} 높이`).toBeGreaterThanOrEqual(44);
            }
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, '가로 넘침 없음').toBeLessThanOrEqual(0);

            // 그림은 길 폭을 채우고 실제로 칠해져 있다(빈 캔버스가 아니다)
            const scene = await page.getByTestId('field-road-scene').evaluate((node) => {
                const canvas = node as HTMLCanvasElement;
                const rect = canvas.getBoundingClientRect();
                const track = canvas.parentElement!.getBoundingClientRect();
                const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, Math.min(canvas.height, 96)).data;
                const colors = new Set<string>();
                let transparent = 0;
                for (let i = 0; i < data.length; i += 4) {
                    colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
                    if (data[i + 3] !== 255) transparent += 1;
                }
                return { width: rect.width, trackWidth: track.width, colors: colors.size, transparent };
            });
            expect(Math.abs(scene.width - scene.trackWidth), '그림이 길 폭을 채운다').toBeLessThanOrEqual(1);
            expect(scene.colors, '그림에 여러 색이 칠해져 있다').toBeGreaterThan(6);
            expect(scene.transparent, '비친 픽셀 없음').toBe(0);

            // 지도는 화면보다 넓어 옆으로 굴리고(문서는 넘치지 않는다), 말과 지금 갈 수 있는 곳은 화면 안이거나 그쪽 가장자리에 화살표가 선다
            const wide = await page.getByTestId('field-road-scroll').evaluate((box) => {
                const frame = box.getBoundingClientRect();
                const inside = (node: Element) => {
                    const rect = node.getBoundingClientRect();
                    const center = rect.left + rect.width / 2;
                    return center >= frame.left && center <= frame.right;
                };
                const next = Array.from(box.querySelectorAll('[data-node-state="next"]'));
                return {
                    scrollWidth: box.scrollWidth,
                    clientWidth: box.clientWidth,
                    // 손가락이 닿는 요소의 touch-action은 굴리는 칸까지의 조상과 겹쳐 정해진다 — 칸이 none이면 그 안 어디서도 굴리지 않는다
                    touchAction: getComputedStyle(box).touchAction,
                    overscroll: getComputedStyle(box).overscrollBehaviorY,
                    hero: inside(box.querySelector('[data-testid="field-road-hero"]')!),
                    next: next.length,
                    hidden: next.filter((node) => !inside(node)).length,
                    arrows: document.querySelectorAll('[data-testid^="field-road-more-"]').length,
                };
            });
            expect(wide.scrollWidth, '지도가 화면보다 넓다').toBeGreaterThan(wide.clientWidth + 48);
            expect(wide.touchAction, '손가락은 지도를 굴리지 않고 걷는다').toBe('none');
            expect(wide.overscroll, '화면을 당기지 않는다').toBe('contain');
            expect(wide.hero, '말이 화면 안').toBe(true);
            expect(wide.next).toBeGreaterThan(0);
            expect(wide.hidden === 0 || wide.arrows > 0, `화면 밖 갈 곳 ${wide.hidden} · 화살표 ${wide.arrows}`).toBe(true);

            // 옆으로 굴려 갈 곳을 화면 밖으로 밀면 화살표가 서고, 누르면 그곳이 다시 보인다
            await page.getByTestId('field-road-scroll').evaluate((box) => box.scrollTo({ left: box.scrollWidth, behavior: 'auto' }));
            const arrow = page.getByTestId('field-road-more-left');
            if (await arrow.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true).catch(() => false)) {
                const box = await arrow.boundingBox();
                expect(box!.width).toBeGreaterThanOrEqual(44);
                expect(box!.height).toBeGreaterThanOrEqual(44);
                await arrow.click();
                await expect(arrow).toBeHidden({ timeout: 5_000 });
            }
            await page.getByTestId('field-road-scroll').evaluate((box, left) => box.scrollTo({ left, behavior: 'auto' }), 0);

            // 말은 입구 노드 위에 서 있다
            const gap = await page.getByTestId('field-road-hero').evaluate((node) => {
                // 화면이 따라가는 중일 수 있다 — 두 자리를 한 순간에 잰다
                const centerX = (element: Element) => element.getBoundingClientRect().left + element.getBoundingClientRect().width / 2;
                return Math.abs(centerX(node) - centerX(document.querySelector('[data-testid="field-node-0"]')!));
            });
            expect(gap, '말의 가로 자리').toBeLessThanOrEqual(4);
        });

        test('노드를 고르면 말이 그 노드까지 걸어가 서고, 상자를 열면 그림이 바뀐다', async ({ page }) => {
            await setRoad(page, true);
            await seedWalk(page, 'road');
            const map = page.getByTestId('field-map');
            const scene = page.getByTestId('field-road-scene');
            await expect(scene).toHaveAttribute('data-walked', '0');

            const next = map.locator('[data-node-state="next"]').first();
            const nextId = (await next.getAttribute('data-node-id'))!;
            await walkTo(page, nextId);
            await expect(page.getByTestId(`field-node-${nextId}`)).toHaveAttribute('data-node-state', 'current');
            await expect(scene, '지나온 오솔길 하나').toHaveAttribute('data-walked', '1');
            const node = await page.getByTestId(`field-node-${nextId}`).boundingBox();
            await expect.poll(async () => {
                const box = await page.getByTestId('field-road-hero').boundingBox();
                return Math.abs((box!.x + box!.width / 2) - (node!.x + node!.width / 2));
            }, { timeout: 5_000, message: '말이 그 노드에 선다' }).toBeLessThanOrEqual(4);

            // 이어진 상자가 있으면 열어 본다 — 상자 수가 오르고 걷는 규칙은 노드 지도와 같다
            const chest = map.locator('[data-node-state="next"][data-node-kind="chest"]').first();
            if (await chest.count()) {
                const chestId = (await chest.getAttribute('data-node-id'))!;
                const opened = (await map.getAttribute('data-field-chests'))!;
                await walkTo(page, chestId);
                await expect(map).not.toHaveAttribute('data-field-chests', opened);
            }
        });

        test('숲이 아닌 지역도 길로 그려지고, 그 바이옴의 색으로 칠한다', async ({ page }) => {
            await setRoad(page, true);
            const ok = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('door'));
            expect(ok).toBe(true);
            const back = page.getByTestId('mobile-console-return-log');
            if (await back.isVisible().catch(() => false)) await back.click();
            const map = page.getByTestId('field-map');
            await expect(map).toHaveAttribute('data-field-shape', 'road', { timeout: 8_000 });
            const biome = await map.getAttribute('data-field-biome');
            expect(biome, '숲이 아닌 바이옴').not.toBe('forest');
            expect((await readGame(page)).player?.loc, '고요한 숲이 아닌 지역').not.toBe('고요한 숲');

            // 가장 많이 칠한 색(바닥)이 초록이 아니다 — 숲 팔레트로 칠하면 초록이 가장 많다
            const scene = await page.getByTestId('field-road-scene').evaluate((node) => {
                const canvas = node as HTMLCanvasElement;
                const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
                const counts = new Map<string, number>();
                let transparent = 0;
                for (let i = 0; i < data.length; i += 4) {
                    const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
                    counts.set(key, (counts.get(key) ?? 0) + 1);
                    if (data[i + 3] !== 255) transparent += 1;
                }
                const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([key]) => key);
                return { top, transparent };
            });
            expect(scene.transparent, '비친 픽셀 없음').toBe(0);
            // 숲 팔레트의 바닥 · 풀숲 색(data/fieldRoadPalette.ts)
            const forestGround = ['62,116,54', '54,104,52', '30,74,46', '28,58,44'];
            expect(scene.top.filter((key) => forestGround.includes(key)), `많이 칠한 색 ${scene.top.join(' / ')}`).toEqual([]);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, '가로 넘침 없음').toBeLessThanOrEqual(0);
            await expect(page.getByTestId('field-road-hero')).toBeVisible();
        });

        test('걸음마다 갈 곳 단추가 칸 안에 온전히 보이거나 그쪽에 화살표가 서고, 말이 칸 안이다', async ({ page }) => {
            await setRoad(page, true);
            await seedWalk(page, 'road');
            const map = page.getByTestId('field-map');
            await expectFocused(page, '입구');
            for (let step = 1; step <= 4; step += 1) {
                const next = map.locator('[data-node-state="next"]:enabled').first();
                if (!await next.count()) break;
                await walkTo(page, (await next.getAttribute('data-node-id'))!);
                await expectFocused(page, `${step}걸음 뒤`);
            }
        });

        test('설정을 끄면 같은 지도가 노드 지도로 돌아온다', async ({ page }) => {
            await setRoad(page, true);
            await setRoad(page, false);
            await seedWalk(page, 'node');
            await expect(page.getByTestId('field-road-scene')).toHaveCount(0);
        });
    });
}

test.describe('숲길 지도 초점 · 칸 크기 · 새 지도', () => {
    test('화면 높이가 줄면 초점을 다시 맞춰 갈 곳 · 말이 칸 안에 남는다', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await startE2ERun(page);
        await setRoad(page, true);
        await seedWalk(page, 'road');
        const map = page.getByTestId('field-map');
        await walkTo(page, (await map.locator('[data-node-state="next"]:enabled').first().getAttribute('data-node-id'))!);
        await expectFocused(page, '375×812');
        const tall = await readFocus(page);
        // 같은 폭에서 높이만 줄인다(가로로 돌린 화면 · 아래 띠가 늘어난 칸) — 예전에는 스크롤이 그대로라 말 · 갈 곳이 칸 밖에 남았다
        await page.setViewportSize({ width: 375, height: 667 });
        await expect.poll(async () => (await readFocus(page)).height, { timeout: 4_000 }).toBeLessThan(tall.height);
        await expectFocused(page, '375×667로 줄인 뒤');
    });

    test('새 지도로 바뀌면 굴리지 않고 곧바로 말 자리에 선다', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 667 });
        await startE2ERun(page);
        await setRoad(page, true);
        await seedWalk(page, 'road');
        await expectFocused(page, '숲 입구');
        const before = await page.getByTestId('field-map').getAttribute('data-field-biome');
        // 다른 지역의 꼭대기 마당 — 입구(지도 맨 아래)에서 꼭대기(맨 위)로 지도가 바뀐다
        const ok = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('door'));
        expect(ok).toBe(true);
        const back = page.getByTestId('mobile-console-return-log');
        if (await back.isVisible().catch(() => false)) await back.click();
        const map = page.getByTestId('field-map');
        await expect(map).toHaveAttribute('data-field-summit', 'open', { timeout: 8_000 });
        await expect(map).toBeVisible();
        expect(await map.getAttribute('data-field-biome'), '다른 지도').not.toBe(before);
        // 부드럽게 굴리면 1초 남짓 말이 칸 밖이다 — 곧바로 서면 바뀐 직후부터 칸 안이다
        const focus = await readFocus(page);
        // 마당 카드가 열리면 지도 칸은 카드 위 띠다(`.ae-field-map[data-field-summit="open"] > .ae-node-map-scroll`의 최소 높이 88px)
        expect(focus.height, '지도 칸이 보인다').toBeGreaterThanOrEqual(88);
        expect(focus.settled, '굴리지 않는다').toBe(true);
        expect(focus.heroY, `말 ${Math.round(focus.heroY)} / 칸 ${Math.round(focus.height)}`).toBeGreaterThanOrEqual(0);
        expect(focus.heroY).toBeLessThanOrEqual(focus.height);
    });
});

const TICK_MS = 20;

// 걸음 타이머는 게임 시계로만 잰다 — 페이지 시계를 멈춘 채 노드를 고르고, 조금씩만 흘린다.
for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test.describe(`숲길 지도 · 움직임 줄이기 ${reducedMotion}`, () => {
        test('노드를 고르면 같은 빠르기로 칸을 이어 걷고, 그 노드의 칸을 다 밟은 뒤에만 걸음이 나간다', async ({ page }) => {
            const still = reducedMotion === 'reduce';
            await page.emulateMedia({ reducedMotion });
            await page.clock.install();
            await page.setViewportSize({ width: 390, height: 844 });
            await startE2ERun(page);
            await setRoad(page, true);
            await seedWalk(page, 'road');
            const { layout, road, pos } = await readRoad(page);
            const [nextId] = layout.nodes[pos].next;
            const path = planFieldTilePath(road, pos, road.nodeTiles[pos], nextId);
            expect(path.length, '층 사이는 적어도 층 간격만큼의 칸이다').toBeGreaterThanOrEqual(BALANCE.FIELD_ROAD_ROW_STRIDE);
            const stepped = async () => {
                const state = await readGame(page);
                return state.gameState !== 'idle' || state.player?.fieldMap?.pos !== pos;
            };

            await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
            await selectFieldNode(page, nextId);
            const hero = page.getByTestId('field-road-hero');
            const seen: Array<{ at: number; tile: number }> = [];
            const walking = new Set<string | null>();
            const dust = new Set<number>();
            const { FIELD_ROAD_STEP_MS: stepMs, FIELD_ROAD_EASE_MS: easeMs } = BALANCE;
            let arrivedAt = -1;
            for (let at = 0; at < stepMs * (path.length + 3) && arrivedAt < 0; at += TICK_MS) {
                // 렌더 · 효과(다음 칸 예약)는 페이지 시계와 무관하게 끝난다 — 실제 시간으로 기다려도 다음 칸으로 넘어가지 않는다
                await page.waitForTimeout(30);
                if (await stepped()) {
                    arrivedAt = at;
                    break;
                }
                const tile = await readTile(page);
                if (tile !== (seen.at(-1)?.tile ?? road.nodeTiles[pos])) seen.push({ at, tile });
                if (seen.length > 1 && seen.length < path.length) {
                    walking.add(await hero.getAttribute('data-hero-walking'));
                    dust.add(await page.locator('.ae-road-hero-dust').count());
                }
                await page.clock.runFor(TICK_MS);
            }
            expect(seen.map(({ tile }) => tile), '길을 따라 한 칸도 건너뛰지 않는다').toEqual(path);
            expect([...walking], still ? '움직임 줄이기: 걷는 모습 없음' : '칸 사이에서 멈칫하지 않는다').toEqual([still ? 'false' : 'true']);
            if (!still) expect([...dust], '걷는 동안 떠나온 칸의 발먼지').toEqual([1]);
            // 첫 칸은 누른 즉시 떠나고, 둘째 칸은 첫 칸의 절반 전에 정한다 — 그 뒤로는 칸마다 같은 시간이다
            const gaps = seen.slice(2).map(({ at }, i) => at - seen[i + 1].at);
            for (const gap of gaps) {
                expect(gap).toBeLessThanOrEqual(stepMs + TICK_MS * 2);
                expect(gap).toBeGreaterThanOrEqual(stepMs * (1 - ROAD_CORNER_SAVING_TILES) - TICK_MS * 2);
            }
            const last = seen.at(-1)!.at;
            expect(arrivedAt, '그 노드의 칸을 다 밟은 뒤에 걸음이 나간다').toBeGreaterThanOrEqual(still ? last : last + stepMs);
            expect(arrivedAt).toBeLessThanOrEqual(last + stepMs * 1.5 + BALANCE.FIELD_ROAD_STEP_LEAD_MS + easeMs + TICK_MS * 3);
            await page.clock.runFor(BALANCE.FIELD_ROAD_STEP_SETTLE_MS * 4);
            // 다 걸으면 선다 — 닿은 노드가 조우면 지도가 전투로 바뀌어 주인공이 사라진다(그것도 걷지 않는 것이다)
            await expect.poll(async () => ((await hero.count()) ? await hero.getAttribute('data-hero-walking') : 'false'),
                { timeout: 3_000, message: '다 걸으면 선다' }).toBe('false');
        });
    });
}

/**
 * 2026-12 날씨 · 시간대 빛(원장 §209). 하늘은 지도 씨앗이 고르므로(정본 tests/field-road-atmosphere.test.js) 여기서는 시나리오 지도의 하늘을
 * 그대로 확인한 뒤, 같은 칸에 하늘을 바꿔 끼워 CSS가 시간대 · 날씨마다 실제로 그리는지와 노드가 여전히 맨 위에서 눌리는지 본다.
 * 움직임 줄이기면 날씨는 멈춘 그림이다.
 */
for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test(`숲길 지도 · 날씨 · 시간대 빛 · 움직임 줄이기 ${reducedMotion}`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion });
        await startE2ERun(page);
        await seedWalk(page, 'road');
        const map = page.getByTestId('field-map');
        const time = await map.getAttribute('data-road-time');
        const weather = await map.getAttribute('data-road-weather');
        expect(['dawn', 'day', 'dusk', 'night']).toContain(time);
        expect(await page.getByTestId('field-road-light').count(), '낮이 아니면 빛 층').toBe(time === 'day' ? 0 : 1);
        expect(await page.getByTestId('field-road-weather').count(), '맑지 않으면 날씨 층').toBe(weather === 'clear' ? 0 : 1);

        const skies: Array<[string, string]> = [['dawn', 'mist'], ['dusk', 'leaves'], ['night', 'rain'], ['night', 'snow'], ['dusk', 'embers'], ['night', 'motes'], ['day', 'dust'], ['day', 'ash']];
        for (const [t, w] of skies) {
            const probe = await page.evaluate(([nextTime, nextWeather]) => {
                const section = document.querySelector('[data-testid="field-map"]') as HTMLElement;
                section.dataset.roadTime = nextTime;
                section.dataset.roadWeather = nextWeather;
                const track = section.querySelector('.ae-road-track')!;
                let light = track.querySelector('.ae-road-light') as HTMLElement | null;
                if (!light) {
                    light = document.createElement('div');
                    light.className = 'ae-road-light';
                    track.querySelector('canvas')!.after(light);
                }
                let sky = section.querySelector('.ae-road-weather') as HTMLElement | null;
                if (!sky) {
                    sky = document.createElement('div');
                    sky.className = 'ae-road-weather';
                    section.querySelector('.ae-road-vignette')!.before(sky);
                }
                const after = getComputedStyle(sky, '::before');
                const hero = document.querySelector('.ae-road-hero');
                const next = [...section.querySelectorAll<HTMLElement>('[data-node-state="next"]')]
                    .map((node) => node.getBoundingClientRect())
                    .find((rect) => rect.top >= 0 && rect.bottom <= window.innerHeight);
                const top = next ? document.elementFromPoint(next.left + next.width / 2, next.top + next.height / 2) : null;
                // 빛 층은 노드 아래에 칠해진다 — 누르기를 받게 해 두고 그 자리의 맨 위가 여전히 노드인지 본다(누르기를 받지 않는 층은 elementFromPoint가 건너뛴다)
                light.style.pointerEvents = 'auto';
                const topOverLight = next ? document.elementFromPoint(next.left + next.width / 2, next.top + next.height / 2) : null;
                light.style.pointerEvents = '';
                return {
                    light: getComputedStyle(light).backgroundImage,
                    weather: after.backgroundImage,
                    animation: after.animationName,
                    pointer: getComputedStyle(sky).pointerEvents,
                    lantern: hero ? getComputedStyle(hero, '::before').backgroundImage : 'none',
                    nextOnTop: top ? Boolean(top.closest('[data-node-state="next"]')) : null,
                    nextAboveLight: topOverLight ? Boolean(topOverLight.closest('[data-node-state="next"]')) : null,
                };
            }, [t, w]);
            if (t === 'day') expect(probe.light, `${t} — 낮은 빛을 칠하지 않는다`).toBe('none');
            else expect(probe.light, `${t} 빛`).not.toBe('none');
            expect(probe.weather, `${w} 날씨`).not.toBe('none');
            expect(probe.pointer, '날씨는 누르기를 막지 않는다').toBe('none');
            expect(probe.animation, `${w} — 움직임 줄이기면 멈춘다`).toEqual(reducedMotion === 'reduce' ? 'none' : expect.stringContaining('ae-road-'));
            expect(probe.lantern === 'none', `${t} — 등불은 밤에만`).toBe(t !== 'night');
            expect(probe.nextOnTop, `${t} · ${w} — 갈 곳 노드가 맨 위에서 눌린다`).toBe(true);
            expect(probe.nextAboveLight, `${t} — 빛은 노드 아래에 칠한다(노드 · 말은 시간대와 무관하게 읽힌다)`).toBe(true);
        }
    });
}

// 2026-12-25: 지도 그림을 화면에 나온 뒤에 칠하던 동안, 전투에서 돌아올 때 뒤의 어두운 풍경이 한순간 번쩍였다.
test('길 지도는 처음 보이는 그림부터 칠해져 있다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await page.evaluate(() => {
        const seen: boolean[] = [];
        (window as unknown as { __roadPainted: boolean[] }).__roadPainted = seen;
        new MutationObserver(() => {
            const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="field-road-scene"]:not([data-seen])');
            if (!canvas) return;
            canvas.dataset.seen = '1';
            const pixel = canvas.getContext('2d')!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
            seen.push(pixel[3] > 0);
        }).observe(document.body, { childList: true, subtree: true });
    });
    await seedWalk(page, 'road');
    const painted = await page.evaluate(() => (window as unknown as { __roadPainted: boolean[] }).__roadPainted);
    expect(painted.length).toBeGreaterThan(0);
    expect(painted).not.toContain(false);
});
