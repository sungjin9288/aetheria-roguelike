import { test, expect, type Page } from '@playwright/test';
import { BALANCE } from '../../src/data/constants';
import { DB } from '../../src/data/db';
import { MSG } from '../../src/data/messages';
import { getFieldNodeLayout } from '../../src/systems/fieldNodeState';
import { generateFieldRoad } from '../../src/systems/fieldRoad';
import {
    getFieldTileDirection, getHeldFieldDirection, getOpenFieldDirections, planFieldTilePath, stepFieldTile, type FieldWalkDirection,
} from '../../src/systems/fieldTileWalk';
import { selectFieldNode, startE2ERun } from './testHelpers';

/**
 * E2E: 길 지도(2026-12 길 필드, 소유자 결정 "C안 숲 시제품" → "지금 켠다", 기본 켬 — 원장 §202). 설정 '길 지도'가 켜진(기본) 플레이어의 고요한 숲은 노드 지도를
 * 픽셀 숲길로 그린다 — 표시만 바뀌고 걷는 규칙은 노드 지도 그대로다(정본: tests/field-road-prototype.test.js · node-map.spec.ts).
 * 세 폭에서 (1) 새 캐릭터는 길로 그려지고 설정을 끄면 노드 지도로 돌아온다 (2) 배치(노드 단추 44px · 가로 넘침 없음 · 그림이 길 폭을 채운다)
 * (3) 노드 단추(키보드)로 고르면 말이 그 노드까지 한 칸씩 걸어가 서고 지나온 길 · 연 상자가 그림에 남는다.
 * 2026-12 확장: 노드 지도 지역 전부에서 켜지고 색은 지역의 바이옴 팔레트다 — (4) 숲이 아닌 지역도 길로 그려지고 그 지도의 색이 숲과 다르다.
 * 2026-12 초점: (5) 걸음마다 갈 곳 단추가 칸 안에 온전히 보이거나 그쪽에 화살표가 서고, 말이 칸 안이다 — 375×667(지도 칸 약 190 ~ 244px)에서
 * 다음 층이 언제나 위로 잘렸다 (6) 칸 높이가 바뀌면 초점을 다시 맞춘다 (7) 새 지도에서는 곧바로 선다(1,600px 남짓을 굴리는 동안 말이 화면 밖이었다).
 * 2026-12 걷는 모습 · 움직임 줄이기: (8) 한 칸 시간마다 정확히 한 칸이고 다음 노드의 칸을 밟은 뒤에만 걸음이 나간다. 걷는 동안 주인공은 걷는 상태(들썩임 · 발먼지)이고
 * 다 걸으면 선다 — 움직임 줄이기면 걷는 상태 없이 칸마다 곧바로 선다.
 * 2026-12 한 칸 걷기(STEP_WALK_ENCOUNTER_PLAN §2, 소유자 요청 "맵에서 한칸씩 움직여야하고"): (9) 누르기 · 밀기 · 화살표 · 방향키 · WASD가 모두 한 칸이고, 노드 자리를
 * 손가락으로 눌러도 한 칸이다 (10) 누르고 있으면 이어 걷다가 갈림길 · 다음 노드에서 멈추고, 뗐다가 다시 눌러야 걷는다 (11) 막힌 쪽은 부딪히기만 한다
 * (12) 대화상자 · 설정의 한 글자 단축키 끔을 지킨다. 걸을 수 있는 칸 · 갈림길의 정본은 tests/field-tile-walk-contract.test.js다.
 */

const SIZES = [
    { label: 'iPhone SE 375×667', width: 375, height: 667 },
    { label: 'iPhone mini 375×812', width: 375, height: 812 },
    { label: 'iPhone 14 390×844', width: 390, height: 844 },
    { label: 'iPhone Pro Max 430×932', width: 430, height: 932 },
];

const readGame = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));

const openSettings = async (page: Page) => {
    if (!await page.getByTestId('system-tab').isVisible().catch(() => false)) {
        await page.getByTestId('status-character-chip').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('system'));
    }
    await expect(page.getByTestId('system-tab')).toBeVisible({ timeout: 8_000 });
};

const setRoad = async (page: Page, on: boolean) => {
    await openSettings(page);
    const button = page.getByTestId(`field-road-settings-${on ? 'on' : 'off'}`);
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
};

const seedWalk = async (page: Page, shape: 'road' | 'node') => {
    const ok = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('walk'));
    expect(ok).toBe(true);
    const back = page.getByTestId('mobile-console-return-log');
    if (await back.isVisible().catch(() => false)) await back.click();
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-shape', shape, { timeout: 8_000 });
};

/** 조우(전투 · 사건)를 끝내고 지도로 돌아온다 */
const settleToMap = async (page: Page, timeout = 20_000) => {
    const deadline = Date.now() + timeout;
    const tap = (testId: string) => page.getByTestId(testId).click({ timeout: 1_000 }).catch(() => undefined);
    const visible = (testId: string) => page.getByTestId(testId).isVisible().catch(() => false);
    while (Date.now() < deadline) {
        // 결과 카드는 대기 상태 위에 뜬다 — 카드를 먼저 닫고 나서 '돌아왔다'를 판정한다(카드가 열려 있으면 노드를 누를 수 없다)
        if (await visible('combat-action-attack')) await tap('combat-action-attack');
        else if (await visible('post-combat-close')) await tap('post-combat-close');
        else if (await visible('post-combat-primary-action')) await tap('post-combat-primary-action');
        else if (await visible('relic-choice-skip')) await tap('relic-choice-skip');
        else if (await visible('event-panel')) {
            await page.locator('[data-testid^="event-choice-"]').last().click({ timeout: 1_000 }).catch(() => undefined);
        } else if ((await readGame(page)).gameState === 'idle' && await visible('field-map')) {
            // 결과 카드는 대기 상태가 된 조금 뒤에 뜬다 — 상태만 보면 카드가 뜨기 전에 '돌아왔다'로 읽는다. 누를 수 있는 다음 노드(또는 마당)가 있을 때가 돌아온 것이다.
            const map = page.getByTestId('field-map');
            const walkable = await map.locator('[data-node-state="next"]:enabled').count();
            if (walkable > 0 || await map.getAttribute('data-field-summit') === 'open') return;
        }
        await page.waitForTimeout(150);
    }
    throw new Error('지도로 돌아오지 못했다');
};

/**
 * 초점 판정 — 갈 곳 단추는 칸 안에 온전히 보이거나(위아래는 언제나, 옆은 그쪽에 화살표가 서면 된다) 말 그림의 중심이 칸 안이다.
 * 굴림이 멈춘 뒤에 잰다(두 번 읽어 스크롤 자리가 같을 때). 기기 화소 반올림 1px은 잘린 것으로 세지 않는다.
 */
const readFocus = (page: Page) => page.getByTestId('field-road-scroll').evaluate(async (box) => {
    const read = () => {
        const frame = box.getBoundingClientRect();
        const hero = box.querySelector('[data-testid="field-road-hero"]')!.getBoundingClientRect();
        const next = Array.from(box.querySelectorAll('[data-node-state="next"]')).map((node) => {
            const rect = node.getBoundingClientRect();
            return {
                id: node.getAttribute('data-node-id'),
                top: rect.top - frame.top,
                bottom: rect.bottom - frame.top,
                left: rect.left - frame.left,
                right: rect.right - frame.left,
            };
        });
        return {
            scroll: `${Math.round(box.scrollLeft)}:${Math.round(box.scrollTop)}`,
            height: frame.height,
            width: frame.width,
            heroX: hero.left + hero.width / 2 - frame.left,
            heroY: hero.top + hero.height / 2 - frame.top,
            next,
            arrowLeft: Boolean(document.querySelector('[data-testid="field-road-more-left"]')),
            arrowRight: Boolean(document.querySelector('[data-testid="field-road-more-right"]')),
        };
    };
    const first = read();
    await new Promise((resolve) => { setTimeout(resolve, 120); });
    const second = read();
    return { ...second, settled: first.scroll === second.scroll };
});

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

/** 노드 단추로 고르고 그 노드에 설 때까지 기다린다(조우는 끝낸다) */
const walkTo = async (page: Page, nodeId: string) => {
    const before = (await readGame(page)).player?.fieldMap?.pos;
    await selectFieldNode(page, nodeId);
    await expect.poll(async () => {
        const state = await readGame(page);
        return state.gameState !== 'idle' || state.player?.fieldMap?.pos !== before;
    }, { timeout: 10_000 }).toBe(true);
    await settleToMap(page);
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-pos', nodeId, { timeout: 10_000 });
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

type FieldState = { pos: number; visited: number[]; loc: string };

/** 지금 지도의 길 격자 — 화면과 같은 씨앗에서 같은 함수로 다시 만든다 */
const readRoad = async (page: Page) => {
    const { player } = await readGame(page);
    const field = player.fieldMap as FieldState;
    const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc as keyof typeof DB.MAPS]);
    return { layout, road: generateFieldRoad(layout), pos: field.pos, visited: field.visited };
};
const readTile = async (page: Page) => Number(await page.getByTestId('field-map').getAttribute('data-field-tile'));

const FRAME_MS = 17;

// 걸음 타이머는 게임 시계로만 잰다 — 페이지 시계를 멈춘 채 노드를 고르고, 한 칸 시간씩만 흘린다.
for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test.describe(`숲길 지도 · 움직임 줄이기 ${reducedMotion}`, () => {
        test('노드를 고르면 한 칸 시간마다 정확히 한 칸이고, 그 노드의 칸을 밟은 뒤에만 걸음이 나간다', async ({ page }) => {
            await page.emulateMedia({ reducedMotion });
            await page.clock.install();
            await page.setViewportSize({ width: 390, height: 844 });
            await startE2ERun(page);
            await setRoad(page, true);
            await seedWalk(page, 'road');
            const map = page.getByTestId('field-map');
            const { layout, road, pos } = await readRoad(page);
            const [nextId] = layout.nodes[pos].next;
            const path = planFieldTilePath(road, layout, pos, road.nodeTiles[pos], nextId);
            expect(path.length, '층 사이는 적어도 층 간격만큼의 칸이다').toBeGreaterThanOrEqual(BALANCE.FIELD_ROAD_ROW_STRIDE);
            const stepped = async () => {
                const state = await readGame(page);
                return state.gameState !== 'idle' || state.player?.fieldMap?.pos !== pos;
            };

            await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
            await selectFieldNode(page, nextId);
            const hero = page.getByTestId('field-road-hero');
            await page.clock.runFor(1);
            // 다음 칸은 앞 칸이 끝나기 조금 전에 정한다(이어 걷기) — 움직임 줄이기면 걷는 동작이 없어 한 칸 시간마다다
            const lead = reducedMotion === 'reduce' ? 0 : BALANCE.FIELD_ROAD_STEP_LEAD_MS;
            for (const [index, tile] of path.entries()) {
                // 움직임 줄이기면 마지막 칸(그 노드)에 서는 것이 곧 걸음이다 — 칸 사이를 걷기를 기다리지 않는다
                if (reducedMotion === 'reduce' && index === path.length - 1) break;
                // 렌더 · 효과(다음 칸 예약)는 페이지 시계와 무관하게 끝난다 — 실제 시간으로 기다려도 다음 칸으로 넘어가지 않는다
                await page.waitForTimeout(80);
                await expect(map, `${index + 1}번째 칸`).toHaveAttribute('data-field-tile', String(tile));
                // 앞 칸을 마저 걷고 이 칸으로 들어선다
                if (index > 0) await page.clock.runFor(lead + FRAME_MS);
                await page.waitForTimeout(40);
                await expect(hero).toHaveAttribute('data-hero-tile', String(tile));
                expect(await stepped(), `${index + 1}번째 칸을 걷는 동안에는 걸음이 나가지 않는다`).toBe(false);
                await expect(hero, reducedMotion === 'reduce' ? '움직임 줄이기: 걷는 모습 없음' : '칸 사이를 걷는 중')
                    .toHaveAttribute('data-hero-walking', reducedMotion === 'reduce' ? 'false' : 'true');
                if (reducedMotion !== 'reduce') expect(await map.locator('.ae-road-hero-dust').count(), '걷는 동안 떠나온 칸의 발먼지').toBe(1);
                if (index === path.length - 1) break;
                await page.clock.runFor(BALANCE.FIELD_ROAD_STEP_MS - (index > 0 ? lead + FRAME_MS : lead));
            }
            await page.clock.runFor(BALANCE.FIELD_ROAD_STEP_MS);
            await expect.poll(stepped, { timeout: 3_000, message: '그 노드의 칸을 다 밟은 뒤에 걸음이 나간다' }).toBe(true);
            await page.clock.runFor(BALANCE.FIELD_ROAD_STEP_SETTLE_MS * 2);
            // 다 걸으면 선다 — 닿은 노드가 조우면 지도가 전투로 바뀌어 주인공이 사라진다(그것도 걷지 않는 것이다)
            await expect.poll(async () => ((await hero.count()) ? await hero.getAttribute('data-hero-walking') : 'false'),
                { timeout: 3_000, message: '다 걸으면 선다' }).toBe('false');
        });
    });
}

/** 주인공 칸의 화면 중심(px)과 칸 크기 — 지도 틀에서 잰다(그림은 칸 중심보다 위로 솟아 있다) */
const readHeroTile = (page: Page) => page.getByTestId('field-map').evaluate((section) => {
    const track = section.querySelector<HTMLElement>('.ae-road-track')!;
    const rect = track.getBoundingClientRect();
    const cols = Number(track.style.getPropertyValue('--ae-road-cols'));
    const size = rect.width / cols;
    const rows = Math.round(rect.height / size);
    const tile = Number((section as HTMLElement).dataset.fieldTile);
    return { x: rect.left + ((tile % cols) + 0.5) * size, y: rect.top + (rows - 1 - Math.floor(tile / cols) + 0.5) * size, size };
});

const DELTA: Record<FieldWalkDirection, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPPOSITE: Record<FieldWalkDirection, FieldWalkDirection> = { up: 'down', down: 'up', left: 'right', right: 'left' };
const KEY: Record<FieldWalkDirection, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

/** 주인공이 그 칸으로 들어섰다 — 앞 칸을 걷는 동안 받는 입력은 두 칸까지만 줄을 선다 */
const expectHeroAt = (page: Page, tile: number) => expect(page.getByTestId('field-road-hero')).toHaveAttribute('data-hero-tile', String(tile));

/** 이어 걷는 동안 그 칸에 들어선 순간까지 기다린다 — 한 칸(220ms)보다 성긴 확인은 그 칸을 놓친다 */
const passTile = (page: Page, tile: number) => page.waitForFunction(
    (want) => document.querySelector<HTMLElement>('[data-testid="field-map"]')?.dataset.fieldTile === want, String(tile), { polling: 'raf', timeout: 5_000 },
);

/** 화면이 멈춘 뒤 주인공 칸 */
const settledHeroTile = async (page: Page) => {
    await expect.poll(async () => (await readFocus(page)).settled, { timeout: 5_000 }).toBe(true);
    return readHeroTile(page);
};

const touchHold = async (page: Page, points: Array<{ x: number; y: number }>, holdMs: number) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] });
    for (const point of points.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    await page.waitForTimeout(holdMs);
    return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};

/** 입구에 선 지도 — 고요한 숲의 시나리오 지도는 입구에서 여러 갈래로 갈린다 */
const readEntrance = async (page: Page) => {
    const { layout, road, pos } = await readRoad(page);
    return { layout, road, pos, start: road.nodeTiles[pos] };
};

/** 한 방향을 계속 누르고 있을 때 밟는 칸들 — 막히거나 다음 노드를 밟으면 끝이다 */
const holdPath = ({ road, layout, pos }: Pick<Awaited<ReturnType<typeof readRoad>>, 'road' | 'layout' | 'pos'>, from: number, held: FieldWalkDirection) => {
    const tiles: number[] = [];
    let tile = from;
    let last: FieldWalkDirection | null = null;
    for (;;) {
        const direction = getHeldFieldDirection(held, last, getOpenFieldDirections(road, layout, pos, tile));
        const step = stepFieldTile(road, layout, pos, tile, direction);
        if (step.kind === 'blocked') return { tiles, arrived: null };
        tile = step.tile;
        last = direction;
        tiles.push(tile);
        if (step.arrived !== null) return { tiles, arrived: step.arrived };
    }
};

const HOLD_SETTLE_MS = BALANCE.FIELD_ROAD_PRESS_MS + BALANCE.FIELD_ROAD_STEP_MS * 6;

for (const size of [SIZES[0], SIZES[2]]) {
    test.describe(`한 칸 걷기 · ${size.label}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: size.width, height: size.height });
            await startE2ERun(page);
            await seedWalk(page, 'road');
        });

        test('누르기 · 밀기 · 화살표는 한 칸이고, 노드 자리를 손가락으로 눌러도 한 칸이다', async ({ page }) => {
            const map = page.getByTestId('field-map');
            const { road, layout, pos, start } = await readEntrance(page);
            const up = start + road.width;
            const frame = (await page.getByTestId('field-road-scroll').boundingBox())!;

            // 먼 위쪽을 눌러도 한 칸 — 노드 지도의 자리는 그대로다
            const hero = await settledHeroTile(page);
            await page.touchscreen.tap(hero.x, frame.y + 70);
            await expect(map).toHaveAttribute('data-field-tile', String(up));
            await page.waitForTimeout(500);
            expect(await readTile(page), '한 번 눌러 한 칸').toBe(up);
            await expect(map).toHaveAttribute('data-field-pos', String(pos));

            // 화살표는 갈 수 있는 이웃 칸마다 하나이고 44px · 이름이 있다. 누르면 그쪽으로 한 칸이다
            const open = getOpenFieldDirections(road, layout, pos, up);
            const arrows = page.locator('[data-testid^="field-road-step-"]');
            await expect(arrows).toHaveCount(open.length);
            for (const direction of open) {
                const arrow = page.getByTestId(`field-road-step-${direction}`);
                await expect(arrow).toHaveAttribute('aria-label', MSG.FIELD_ROAD_STEP_ARIA[direction]);
                const box = (await arrow.boundingBox())!;
                expect(Math.min(box.width, box.height), `${direction} 화살표`).toBeGreaterThanOrEqual(44);
            }
            await page.getByTestId('field-road-step-down').click();
            await expect(map).toHaveAttribute('data-field-tile', String(start));

            // 밀기 한 번에 한 칸 — 손가락을 대고 있어도 더 걷지 않고, 지도가 굴러가지도 않는다
            const at = await settledHeroTile(page);
            const release = await touchHold(page, [0, 20, 40, 60, 80].map((d) => ({ x: at.x + 30, y: at.y - 10 - d })), HOLD_SETTLE_MS);
            expect(await readTile(page), '밀고 있어도 한 칸').toBe(up);
            await release();
            await page.waitForTimeout(200);
            expect(await readTile(page)).toBe(up);

            // 다음 노드의 자리를 손가락으로 눌러도 그쪽으로 한 칸이다(노드 단추의 목적지 걷기는 키보드 · 화면 읽기의 것이다)
            const visibleNext = await page.locator('[data-node-state="next"]').evaluateAll((nodes) => nodes.flatMap((node) => {
                const rect = node.getBoundingClientRect();
                const inside = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                return inside && node.contains(inside) ? [{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }] : [];
            }));
            expect(visibleNext.length, '화면에 보이는 다음 노드').toBeGreaterThan(0);
            await page.touchscreen.tap(visibleNext[0].x, visibleNext[0].y);
            await page.waitForTimeout(700);
            const moved = await readTile(page);
            expect(getFieldTileDirection(road, up, moved), '이웃 칸으로 한 칸').not.toBeNull();
            await expect(map).toHaveAttribute('data-field-pos', String(pos));
            await expect(map).not.toHaveAttribute('data-field-target', /.*/);
        });

        test('걷기 시작한 순간부터 화살표가 다음 칸 자리에 남지 않는다', async ({ page }) => {
            const { start, road } = await readEntrance(page);
            await settledHeroTile(page);
            // 선 칸이 바뀐 그림부터 한 칸 시간의 절반까지, 그림마다 가장 진한 화살표를 잰다
            await page.evaluate(([from, watchMs]) => {
                const seen: number[] = [];
                (window as unknown as { __stepArrows: number[] }).__stepArrows = seen;
                let movedAt = 0;
                const look = (now: number) => {
                    const tile = document.querySelector<HTMLElement>('[data-testid="field-map"]')?.dataset.fieldTile;
                    if (!movedAt && tile !== String(from)) movedAt = now;
                    if (movedAt) seen.push(Math.max(0, ...[...document.querySelectorAll('.ae-road-step')].map((node) => Number(getComputedStyle(node).opacity))));
                    if (!movedAt || now - movedAt < watchMs) requestAnimationFrame(look);
                };
                requestAnimationFrame(look);
            }, [start, BALANCE.FIELD_ROAD_STEP_MS / 2] as const);
            await page.keyboard.press(KEY.up);
            await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-tile', String(start + road.width));
            await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS);
            const seen = await page.evaluate(() => (window as unknown as { __stepArrows: number[] }).__stepArrows);
            expect(seen.length, '걷는 동안의 그림을 쟀다').toBeGreaterThanOrEqual(2);
            expect(Math.max(...seen), `그림마다 ${seen.join(' ')}`).toBe(0);
        });

        test('누르고 있으면 길을 따라 이어 걷고, 막히거나 떼면 그 칸에서 멈춘다 — 막힌 쪽은 부딪히기만 한다', async ({ page }) => {
            const { road, layout, pos, start } = await readEntrance(page);
            const map = page.getByTestId('field-map');
            const hero = page.getByTestId('field-road-hero');
            const { tiles, arrived } = holdPath({ road, layout, pos }, start, 'up');
            // 다음 노드를 밟으면 조우가 시작될 수 있다 — 그 앞 칸까지만 본다
            const stop = arrived === null ? tiles.length - 1 : tiles.length - 2;
            expect(stop, '누르고만 있어도 노드 앞까지 여러 칸을 걷는 자리다').toBeGreaterThanOrEqual(1);
            await settledHeroTile(page);

            // 떼면 그 칸에서 멈춘다 — 짧게 눌러도(손가락이 조금 오래 머물러도) 한 칸이다
            const frame = (await page.getByTestId('field-road-scroll').boundingBox())!;
            const at = await readHeroTile(page);
            const tap = await touchHold(page, [{ x: at.x, y: frame.y + 60 }], BALANCE.FIELD_ROAD_PRESS_MS + 40);
            await tap();
            await expect(map).toHaveAttribute('data-field-tile', String(tiles[0]));
            await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS * 2);
            expect(await readTile(page), '조금 오래 눌러도 한 칸').toBe(tiles[0]);
            await page.keyboard.press(KEY[getFieldTileDirection(road, tiles[0], start)!]);
            await expect(map).toHaveAttribute('data-field-tile', String(start));
            await expect(hero).toHaveAttribute('data-hero-walking', 'false');

            // 누르고 있으면 이어 걷고, 떼면 그 칸(이미 들어선 칸이면 그 칸)에서 멈춘다
            await page.keyboard.down(KEY.up);
            await passTile(page, tiles[stop]);
            await page.keyboard.up(KEY.up);
            await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS * 3);
            const end = await readTile(page);
            expect(end, '떼면 멈춘다').toBe(tiles[stop]);

            // 막힌 쪽 — 부딪히는 동작만 하고 칸은 그대로다
            const blocked = (['up', 'left', 'right', 'down'] as const).find((direction) => !getOpenFieldDirections(road, layout, pos, end).includes(direction))!;
            const near = await settledHeroTile(page);
            await page.touchscreen.tap(near.x + DELTA[blocked][0] * near.size, near.y + DELTA[blocked][1] * near.size);
            await expect(hero).toHaveAttribute('data-hero-bump', blocked, { timeout: 1_000 });
            await expect(hero).not.toHaveAttribute('data-hero-bump', /.*/);
            expect(await readTile(page)).toBe(end);
        });

        test('이어 걷는 동안 주인공이 칸 사이에서 멈칫하지 않고, 주인공이 서면 땅도 함께 선다', async ({ page }) => {
            const { road, layout, pos, start } = await readEntrance(page);
            const { tiles: all, arrived } = holdPath({ road, layout, pos }, start, 'up');
            // 노드에 오르면 화면이 다음 갈 곳을 비추러 옮겨 간다 — 그 앞 칸까지 걸어 걷는 동안만 잰다
            const tiles = arrived === null ? all : all.slice(0, -1);
            await settledHeroTile(page);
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
            await page.keyboard.down(KEY.up);
            await passTile(page, tiles.at(-1)!);
            await page.keyboard.up(KEY.up);
            await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS * 4);
            expect(await readTile(page)).toBe(tiles.at(-1));
            const seen = await page.evaluate(() => (window as unknown as { __walk: Array<{ t: number; x: number; y: number; left: number; top: number }> }).__walk);
            const moves = seen.slice(1).flatMap((now, i) => (Math.hypot(now.x - seen[i].x, now.y - seen[i].y) > 0.3 ? [now.t] : []));
            const scrolls = seen.slice(1).flatMap((now, i) => (Math.hypot(now.left - seen[i].left, now.top - seen[i].top) > 0.3 ? [now.t] : []));
            const walked = moves.at(-1)! - moves[0];
            // 그림 간격은 기기마다 다르다 — 칸 사이의 멈칫은 걷는 시간이 칸 수보다 길어지는 것으로 잰다(고치기 전에는 칸마다 42ms)
            expect(walked, `${tiles.length}칸을 ${walked.toFixed(0)}ms에 걸었다`).toBeLessThan(BALANCE.FIELD_ROAD_STEP_MS * tiles.length + 60);
            expect(scrolls.at(-1) ?? 0, '주인공이 선 뒤에 땅이 더 미끄러지지 않는다').toBeLessThanOrEqual(moves.at(-1)! + 20);
        });

        test('방향키로 다음 노드까지 걸어 들어가면 그 칸을 밟은 순간 한 걸음이다 — 누르고 있던 키는 거기서 무효다', async ({ page }) => {
            const { road, layout, pos } = await readEntrance(page);
            const before = await readGame(page);
            // 조우가 끼지 않는 길 노드가 있으면 그쪽 — 밟은 뒤에도 지도에 남아 누르던 키가 이어지는지 본다
            const nextId = layout.nodes[pos].next.find((id) => layout.nodes[id].kind === 'path') ?? layout.nodes[pos].next[0];
            const path = planFieldTilePath(road, layout, pos, road.nodeTiles[pos], nextId);
            for (const [index, tile] of path.entries()) {
                const from = index === 0 ? road.nodeTiles[pos] : path[index - 1];
                const key = KEY[getFieldTileDirection(road, from, tile)!];
                if (index < path.length - 1) {
                    await page.keyboard.press(key);
                    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-tile', String(tile));
                    await expectHeroAt(page, tile);
                    continue;
                }
                await page.keyboard.down(key);
            }
            await expect.poll(async () => (await readGame(page)).player?.fieldMap?.visited, { timeout: 5_000 }).toEqual([...before.player.fieldMap.visited, nextId]);
            if (layout.nodes[nextId].kind === 'path') {
                // 누르고 있는 키의 반복 입력도 걷지 않는다
                for (let i = 0; i < 6; i += 1) {
                    await page.keyboard.down(KEY.up);
                    await page.waitForTimeout(BALANCE.FIELD_ROAD_STEP_MS);
                }
                expect(await readTile(page), '노드를 밟으면 멈춘다').toBe(road.nodeTiles[nextId]);
                await page.keyboard.up(KEY.up);
                await page.keyboard.press(KEY.up);
                await expect(page.getByTestId('field-map')).not.toHaveAttribute('data-field-tile', String(road.nodeTiles[nextId]));
            }
        });
    });
}

/** 키를 누르기만 한 입력 — 떼는 신호(keyup)를 놓친 경우를 만든다 */
const pressWithoutRelease = (page: Page, key: string) => page.evaluate((code) => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true, cancelable: true }));
}, key);

test('한 칸 걷기: 떼는 신호를 놓친 키는 Cmd에서 놓이고, 다시 누르면 곧바로 걷는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    const map = page.getByTestId('field-map');
    // 같은 쪽으로 두 칸 넘게 이어지고 뒤가 막힌 자리 — 놓이지 않으면 첫 칸을 지나 더 걷는다
    const { road, layout, pos } = await readRoad(page);
    const run = layout.nodes[pos].next.flatMap((id) => {
        const tiles = [road.nodeTiles[pos], ...planFieldTilePath(road, layout, pos, road.nodeTiles[pos], id)];
        const directions = tiles.slice(1).map((tile, i) => getFieldTileDirection(road, tiles[i], tile)!);
        const at = directions.findIndex((direction, i) => direction === directions[i + 1]
            && !getOpenFieldDirections(road, layout, pos, tiles[i]).includes(OPPOSITE[direction]));
        return at < 0 ? [] : [{ tiles, directions, at }];
    })[0];
    expect(run, '시나리오 지도에 곧게 이어지는 길이 있다').toBeTruthy();
    const ahead = run.directions[run.at];
    const back = OPPOSITE[ahead];
    const [origin, first] = [run.tiles[run.at], run.tiles[run.at + 1]];
    for (const [i, direction] of run.directions.slice(0, run.at).entries()) {
        await page.keyboard.press(KEY[direction]);
        await expect(map).toHaveAttribute('data-field-tile', String(run.tiles[i + 1]));
    }
    await pressWithoutRelease(page, KEY[ahead]);
    await pressWithoutRelease(page, 'Meta');
    await page.waitForTimeout(HOLD_SETTLE_MS);
    expect(await readTile(page), 'Cmd에서 놓인다').toBe(first);
    // 놓이지 않은 채 남은 키도 새로 누르면 한 칸이다
    await pressWithoutRelease(page, KEY[back]);
    await expect(map).toHaveAttribute('data-field-tile', String(origin));
    // 같은 키가 눌린 채로 남아 있어도(이어 걷기는 막혀서 끝났다) 새 누르기를 무시하지 않는다 — 막힌 쪽이라 부딪힌다
    const hero = page.getByTestId('field-road-hero');
    await page.waitForTimeout(HOLD_SETTLE_MS);
    await expect(hero).not.toHaveAttribute('data-hero-bump', /.*/);
    await pressWithoutRelease(page, KEY[back]);
    await expect(hero).toHaveAttribute('data-hero-bump', back, { timeout: 1_000 });
    await expect(map).toHaveAttribute('data-field-tile', String(origin));
});

test('한 칸 걷기: 화살표 단추에서 Enter를 누르고 있어도 한 칸이고, 노드를 밟은 뒤에도 초점이 화살표에 남는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    const map = page.getByTestId('field-map');
    const { road, layout, pos, start } = await readEntrance(page);
    const focusedArrow = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
    await page.getByTestId('field-road-step-up').focus();
    for (let i = 0; i < 5; i += 1) {
        await page.keyboard.down('Enter');
        await page.waitForTimeout(60);
    }
    await page.keyboard.up('Enter');
    await expect(map).toHaveAttribute('data-field-tile', String(start + road.width));

    // 조우가 끼지 않는 노드까지 화살표로만 걸어 들어간다
    const nextId = layout.nodes[pos].next.find((id) => layout.nodes[id].kind !== 'encounter')!;
    expect(nextId, '밟아도 지도에 남는 다음 노드가 있다').toBeDefined();
    let tile = start + road.width;
    for (const next of planFieldTilePath(road, layout, pos, tile, nextId)) {
        const arrow = page.getByTestId(`field-road-step-${getFieldTileDirection(road, tile, next)}`);
        await arrow.focus();
        await page.keyboard.press('Enter');
        await expect(map).toHaveAttribute('data-field-tile', String(next));
        await expectHeroAt(page, next);
        tile = next;
    }
    await expect(map).toHaveAttribute('data-field-pos', String(nextId));
    await expect.poll(focusedArrow, { message: '도착해서 화살표가 바뀐 뒤에도 초점이 남는다' }).toMatch(/^field-road-step-/);
});

test('한 칸 걷기: WASD는 설정의 한 글자 단축키를 따르고, 대화상자가 열려 있으면 방향키도 걷지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startE2ERun(page);
    await seedWalk(page, 'road');
    const map = page.getByTestId('field-map');
    const { road, start } = await readEntrance(page);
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
