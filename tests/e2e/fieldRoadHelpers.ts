import { expect, type Page } from '@playwright/test';
import { DB } from '../../src/data/db';
import { getFieldNodeLayout } from '../../src/systems/fieldNodeState';
import { generateFieldRoad } from '../../src/systems/fieldRoad';
import { selectFieldNode } from './testHelpers';

/** 길 지도 e2e(`field-road.spec.ts` · `field-road-walk.spec.ts`)가 같이 쓰는 준비 · 읽기 */

export const SIZES = [
    { label: 'iPhone SE 375×667', width: 375, height: 667 },
    { label: 'iPhone mini 375×812', width: 375, height: 812 },
    { label: 'iPhone 14 390×844', width: 390, height: 844 },
    { label: 'iPhone Pro Max 430×932', width: 430, height: 932 },
];

export const readGame = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}'));

export const openSettings = async (page: Page) => {
    if (!await page.getByTestId('system-tab').isVisible().catch(() => false)) {
        await page.getByTestId('status-character-chip').click();
        await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('system'));
    }
    await expect(page.getByTestId('system-tab')).toBeVisible({ timeout: 8_000 });
};

export const setRoad = async (page: Page, on: boolean) => {
    await openSettings(page);
    const button = page.getByTestId(`field-road-settings-${on ? 'on' : 'off'}`);
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
};

/** 시드가 바꾼 직업 · 레벨의 순간(전직 전체 화면 · 다가가는 화면)이 지나가기를 기다린다 — 그동안은 손가락이 지도에 닿지 않고 자리도 밀려 있다 */
export const settleMoments = async (page: Page) => {
    await expect(page.getByTestId('moment-splash')).toHaveCount(0, { timeout: 4_000 });
    await expect.poll(() => page.evaluate(() => {
        const box = document.querySelector('[data-testid="field-road-scroll"], [data-testid="town-world-scroll"]');
        return box ? getComputedStyle(box).transform : 'none';
    })).toBe('none');
};

export const seedWalk = async (page: Page, shape: 'road' | 'node') => {
    const ok = await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedNodeMapScenario?.('walk'));
    expect(ok).toBe(true);
    const back = page.getByTestId('mobile-console-return-log');
    if (await back.isVisible().catch(() => false)) await back.click();
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-shape', shape, { timeout: 8_000 });
    await settleMoments(page);
};

/** 조우(전투 · 사건)를 끝내고 지도로 돌아온다 */
export const settleToMap = async (page: Page, timeout = 20_000) => {
    const deadline = Date.now() + timeout;
    const tap = (testId: string) => page.getByTestId(testId).click({ timeout: 1_000 }).catch(() => undefined);
    const visible = (testId: string) => page.getByTestId(testId).isVisible().catch(() => false);
    while (Date.now() < deadline) {
        // 결과 카드는 대기 상태 위에 뜬다 — 카드를 먼저 닫고 나서 '돌아왔다'를 판정한다(카드가 열려 있으면 노드를 누를 수 없다)
        if (await visible('combat-action-attack')) await tap('combat-action-attack');
        else if (await visible('post-combat-close')) await tap('post-combat-close');
        else if (await visible('post-combat-primary-action')) await tap('post-combat-primary-action');
        else if (await visible('relic-choice-skip')) await tap('relic-choice-skip');
        // 결과 카드의 주 행동이 가방 · 장비를 여는 갈래가 있다(장비 갱신 · 가방 가득) — 지도로 돌아오려면 그 기록을 닫는다
        else if (await visible('mobile-console-return-log')) await tap('mobile-console-return-log');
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
export const readFocus = (page: Page) => page.getByTestId('field-road-scroll').evaluate(async (box) => {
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

/** 노드 단추로 고르고 그 노드에 설 때까지 기다린다(조우는 끝낸다) */
export const walkTo = async (page: Page, nodeId: string) => {
    const before = (await readGame(page)).player?.fieldMap?.pos;
    await selectFieldNode(page, nodeId);
    await expect.poll(async () => {
        const state = await readGame(page);
        return state.gameState !== 'idle' || state.player?.fieldMap?.pos !== before;
    }, { timeout: 10_000 }).toBe(true);
    await settleToMap(page);
    await expect(page.getByTestId('field-map')).toHaveAttribute('data-field-pos', nodeId, { timeout: 10_000 });
};

type FieldState = { pos: number; visited: number[]; loc: string };

/** 지금 지도의 길 격자 — 화면과 같은 씨앗에서 같은 함수로 다시 만든다 */
export const readRoad = async (page: Page) => {
    const { player } = await readGame(page);
    const field = player.fieldMap as FieldState;
    const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc as keyof typeof DB.MAPS]);
    return { layout, road: generateFieldRoad(layout), pos: field.pos, visited: field.visited };
};
export const readTile = async (page: Page) => Number(await page.getByTestId('field-map').getAttribute('data-field-tile'));
