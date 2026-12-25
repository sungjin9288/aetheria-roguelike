import { test, expect, type Page } from '@playwright/test';
import { exploreOnce, readFieldSnapshot, settleFieldInterruption, startE2ERun } from './testHelpers';

/**
 * E2E: 오버월드 3단계(docs/OVERWORLD_WALK_DESIGN_2026-11.md §5 · §7 · §11, 소유자 결정 2026-11-16) — 화면 경로와 세 폭의 배치.
 *   1. 숲이 아닌 바이옴의 지도를 오른다 — 조우 = 탐험 1회, 지도 그림은 그 바이옴이다.
 *   2. 게이지가 찬 지역의 꼭대기 마당에서 보스 문을 고르면 탐험의 도전 카드와 같은 카드가 열리고, 도전하면 그 구역 보스와 싸운다.
 *   3. 자동 걷기(전직 뒤 — 노드 지도에서는 자동 오르기)는 열지 않은 상자 앞이나 꼭대기에서 멈추고 상자를 열지 않는다 — 멈춘 이유가 기록에 남는다.
 * 2026-12 노드 지도 전환으로 문은 칸이 아니라 꼭대기 마당의 단추다(NODE_MAP_RULES §4).
 * 판정의 정본은 tests/overworld-phase3-contract.test.js다. 안전 영역은 기기 값을 변수로 넣어 잰다(field-dock-fit과 같은 방법).
 */

const DEVICES = [
    { label: 'iPhone mini', width: 375, height: 812, top: 50, bottom: 34 },
    { label: 'iPhone 14', width: 390, height: 844, top: 47, bottom: 34 },
    { label: 'iPhone Pro Max', width: 430, height: 932, top: 62, bottom: 34 },
] as const;

type Device = (typeof DEVICES)[number];

const readState = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));

const seed = async (page: Page, kind: 'biome' | 'door' | 'weary') => {
    const ok = await page.evaluate((value) => window.__AETHERIA_TEST_API__?.seedFieldMapScenario?.(value), kind);
    expect(ok, `${kind} 씨앗`).toBe(true);
    await expect(page.getByTestId('field-map')).toBeVisible({ timeout: 8_000 });
};

/** 행동 막대 · 지도 단추 44px, 마지막 줄이 홈 표시줄 위(D14), 가로 넘침 없음, 지도 위 글자 11px 이상 */
const expectFieldFits = async (page: Page, device: Device, step: string) => {
    const geometry = await page.evaluate(() => {
        const shell = document.querySelector<HTMLElement>('[data-app-shell]')!;
        // 누르는 단추는 행동 막대 · 자동 단추다(지도의 노드 · 마당 단추는 node-map.spec.ts가 잰다).
        const controls = [...document.querySelectorAll<HTMLElement>('[data-testid="control-field-actions"] > button, [data-testid^="field-auto-"], [data-testid^="field-walk-"]')]
            .filter((node) => node.tagName === 'BUTTON');
        const rects = controls.map((node) => node.getBoundingClientRect());
        const map = document.querySelector('[data-testid="field-map"]')!;
        const sizes = [...map.querySelectorAll('*')]
            .filter((node) => (node.textContent || '').trim().length > 0 && node.children.length === 0)
            .map((node) => parseFloat(getComputedStyle(node).fontSize));
        return {
            count: rects.length,
            minWidth: Math.min(...rects.map((rect) => rect.width)),
            minHeight: Math.min(...rects.map((rect) => rect.height)),
            lowest: Math.max(...rects.map((rect) => rect.bottom)),
            rightmost: Math.max(...rects.map((rect) => rect.right)),
            smallestText: Math.min(...sizes),
            shellOverflow: shell.scrollHeight - shell.clientHeight,
            pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        };
    });
    expect(geometry.count, `${step}: 행동 막대 · 지도 단추`).toBeGreaterThanOrEqual(5);
    expect(geometry.minWidth, `${step}: 너비 44px`).toBeGreaterThanOrEqual(44);
    expect(geometry.minHeight, `${step}: 높이 44px`).toBeGreaterThanOrEqual(44);
    expect(geometry.lowest, `${step}: 마지막 줄이 홈 표시줄 위에 있다`).toBeLessThanOrEqual(device.height - device.bottom);
    expect(geometry.rightmost, `${step}: 화면 안`).toBeLessThanOrEqual(device.width);
    expect(geometry.smallestText, `${step}: 지도 위 글자 11px 이상`).toBeGreaterThanOrEqual(11);
    expect(geometry.shellOverflow, `${step}: 화면이 넘치지 않는다`).toBeLessThanOrEqual(0);
    expect(geometry.pageOverflow, `${step}: 가로 넘침 없음`).toBeLessThanOrEqual(0);
};

for (const device of DEVICES) {
    test.describe(`오버월드 3단계 · ${device.label} ${device.width}×${device.height}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.setViewportSize({ width: device.width, height: device.height });
            await startE2ERun(page);
            await page.evaluate(({ top, bottom }) => {
                document.documentElement.style.setProperty('--aether-safe-area-top', `${top}px`);
                document.documentElement.style.setProperty('--aether-safe-area-bottom', `${bottom}px`);
            }, device);
        });

        test('숲이 아닌 바이옴의 지도를 오른다 — 조우는 탐험 1회이고 지도로 돌아온다', async ({ page }) => {
            test.setTimeout(90_000);
            await seed(page, 'biome');
            const map = page.getByTestId('field-map');
            const biome = await map.getAttribute('data-field-biome');
            expect(biome, '바이옴').not.toBeNull();
            expect(biome).not.toBe('forest');
            expect((await readState(page)).player.fieldLayout.biome).toBe(biome);
            await expectFieldFits(page, device, '걷기 전');

            const before = await readState(page);
            await exploreOnce(page);
            const after = await readState(page);
            expect(after.player.explores, '조우 = 탐험 1회').toBe(before.player.explores + 1);
            await settleFieldInterruption(page);
            await expect(map).toHaveAttribute('data-field-biome', biome!);
            await expectFieldFits(page, device, '조우 뒤');
        });

        test('꼭대기 마당의 보스 문을 고르면 도전 카드가 열리고, 도전하면 그 구역 보스와 싸운다', async ({ page }) => {
            await seed(page, 'door');
            const chip = page.getByTestId('field-door-chip');
            await expect(chip).toBeVisible();
            const chipText = (await chip.textContent()) ?? '';
            await expect(page.getByTestId('field-summit-card')).toBeVisible();
            await expectFieldFits(page, device, '마당');

            const state = await readState(page);
            const { fieldLayout: layout, fieldMap } = state.player;
            expect(layout.doorOpen, '문이 열려 있다').toBe(true);
            expect(fieldMap.pos, '꼭대기 마당에 섰다').toBe(layout.summit);
            const door = page.getByTestId('field-summit-door');
            await expect(door).toBeEnabled();
            await door.click();

            await expect(page.getByTestId('event-panel')).toBeVisible({ timeout: 8_000 });
            expect((await readState(page)).player.fieldMap.pos, '마당에 그대로 있다').toBe(layout.summit);
            await page.getByTestId('event-choice-0').click();
            await expect(page.getByTestId('combat-action-attack')).toBeVisible({ timeout: 8_000 });
            const combat = await readState(page);
            expect(combat.gameState).toBe('combat');
            expect(chipText, '칩이 말한 보스와 싸운다').toContain(combat.enemy.baseName ?? combat.enemy.name);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, '전투 화면 가로 넘침 없음').toBeLessThanOrEqual(0);
        });

        test('자동 걷기는 열지 않은 상자 앞이나 꼭대기에서 멈추고 상자를 열지 않는다', async ({ page }) => {
            test.setTimeout(90_000);
            await seed(page, 'biome');
            const start = page.getByTestId('field-walk-start');
            await expect(start).toBeEnabled();
            await expectFieldFits(page, device, '자동 걷기 전');
            const before = await readFieldSnapshot(page);

            // 자동 걷기는 한 번에 쓰러지는 조우도 대신 싸운다. 판단할 일(이벤트 · 접히지 않은 결과 카드)에서 멈추면 정리하고 다시 켠다.
            //   지도 쪽 이유(상자 앞 · 꼭대기)로 멈추면 끝이다 — 멈춘 이유 한 줄이 기록에 남는다.
            const mapStop = /(보물상자 앞이라|꼭대기에 닿아) 자동 걷기를 멈췄습니다/;
            const stopLine = async () => ((await readState(page)).logTail as Array<{ text: string }>)
                .map((log) => log.text).find((text) => mapStop.test(text)) ?? null;
            await start.click();
            const deadline = Date.now() + 60_000;
            while (!(await stopLine())) {
                if (Date.now() > deadline) {
                    const last = ((await readState(page)).logTail as Array<{ text: string }>).at(-1)?.text;
                    throw new Error(`자동 걷기가 지도 쪽 이유로 멈추지 않았다 — 마지막 기록: ${last}`);
                }
                if (!(await page.getByTestId('field-walk-stop').isVisible())) {
                    await settleFieldInterruption(page);
                    if (await stopLine()) break;
                    if (await start.isEnabled()) await start.click();
                }
                await page.waitForTimeout(200);
            }
            await expect(page.getByTestId('field-walk-start')).toBeVisible({ timeout: 8_000 });
            const after = await readFieldSnapshot(page);
            expect(after.pos, '올랐다').not.toBe(before.pos);
            expect(after.opened, '상자는 열지 않는다').toEqual(before.opened);
            const here = after.nodes!.find((node) => node.id === after.pos)!;
            if ((await stopLine())!.startsWith('보물상자')) {
                const besideChest = here.next.some((id) => {
                    const next = after.nodes!.find((node) => node.id === id)!;
                    return next.kind === 'chest' && !after.opened.includes(next.chestId!);
                });
                expect(besideChest, '바로 위 층에 열지 않은 상자가 있다').toBe(true);
            } else {
                expect(after.pos, '꼭대기 마당').toBe(after.layout!.summit);
            }
            await expectFieldFits(page, device, '자동 걷기 뒤');
        });

        // 휴대폰 무대 아래에는 기록 줄이 없다(2026-12 V2) — 이유가 기록에만 남으면 눌러도 아무 일이 없는 것처럼 보인다.
        test('자동 걷기가 곧바로 멈추면 이유가 화면에 뜬다', async ({ page }) => {
            await seed(page, 'weary');
            const before = await readFieldSnapshot(page);
            await page.getByTestId('field-walk-start').click();
            const notice = page.getByTestId('log-notice');
            await expect(notice).toHaveText('생명이 50% 이하라 자동 걷기를 멈췄습니다.', { timeout: 4_000 });
            await expect(notice).toBeInViewport();
            await expect(page.getByTestId('field-walk-start')).toBeEnabled();
            expect((await readFieldSnapshot(page)).pos, '걷지 않았다').toBe(before.pos);
            await expect(notice).toHaveCount(0, { timeout: 5_000 });
        });
    });
}
