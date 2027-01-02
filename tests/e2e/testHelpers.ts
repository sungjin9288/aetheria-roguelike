import { expect, type Page } from '@playwright/test';
import { stayOnClassicScreen } from './classicScreen';

export const startE2ERun = async (
    page: Page,
    options: { openStatusConsole?: boolean; name?: string } = {},
) => {
    // 이 도우미로 시작하는 스펙은 옛 화면에서 출발한다 — 새 화면을 보는 스펙은 `worldShellHelpers`의 `setShell`로 켠다
    await stayOnClassicScreen(page);
    await page.goto('/?e2e=1', { waitUntil: 'domcontentloaded' });

    const statusBar = page.getByTestId('persistent-status-bar');
    const startButton = page.getByTestId('intro-start-button');

    // Locator.isVisible() is an immediate snapshot. Wait for either persisted
    // game state or the intro start action so cold boot timing does not flake.
    const readyState = await Promise.race([
        statusBar.waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'game' as const).catch(() => null),
        startButton.waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'intro' as const).catch(() => null),
    ]);

    if (readyState === 'intro') {
        if (options.name) await page.getByTestId('intro-name-input').fill(options.name);
        await expect(startButton).toBeEnabled({ timeout: 5_000 });
        await startButton.click();
        await expect(page.getByTestId('intro-name-input')).toBeHidden({ timeout: 15_000 });
    }

    await expect(statusBar).toBeVisible({ timeout: 20_000 });

    // 이전 플레이 기록을 불러온 재도전은 시작 유물 선택을 제공할 수 있다.
    // 일반 E2E가 후속 화면을 검증할 수 있도록 있을 때만 선택을 끝낸다.
    const bootRelic = page.getByTestId('relic-choice-0');
    if (await bootRelic.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false)) {
        await bootRelic.click();
        await expect(bootRelic).toBeHidden({ timeout: 10_000 });
    }

    // 옛 화면 · 옛 걷기의 스펙은 탐험의 규칙을 센다(조우 = 탐험 1회). 기본으로 켜진 새 전투의 제단 · 무리는 그 규칙이 아니므로 끄고 시작한다 —
    //   새 전투를 보는 스펙은 자기 시드가 켠다(`forest-slice` · `build-rules` · `living-loop`)
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.setForestSliceEnabled?.(false));

    if (options.openStatusConsole) {
        const statusChip = page.getByTestId('status-character-chip');
        if (await statusChip.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false)) {
            await statusChip.click();
        }
    }
};

/**
 * 2026-12 살아 있는 마을(컨셉 E): 마을 무대가 보이면 시설은 무대 위의 배지 줄(`town-stage-facilities`)이고,
 *   무대가 없거나 접혔으면(이야기 기록 · 데스크톱 · 낮은 칸) 조작판의 접히는 '마을 시설' 묶음이다 — 둘 중 하나가 언제나 보인다.
 */
export const townFacilityEntry = (page: Page) => page.locator(
    '[data-testid="town-stage-facilities"]:not(:empty), [data-testid="control-town-facilities"]',
).first();

export const openTownFacilities = async (page: Page) => {
    const entry = townFacilityEntry(page);
    await expect(entry).toBeVisible({ timeout: 8_000 });
    if (await entry.getAttribute('data-testid') !== 'control-town-facilities') return;
    if (await entry.getAttribute('open') === null) {
        await entry.locator('summary').click();
    }
    await expect(entry).toHaveAttribute('open', '');
};

/**
 * 2026-10 (감사 GF-09): 모드가 바뀌면 조작판 칸이 짧게 들어온다(전투 260ms · 그 밖 180ms, `utils/modeTransition.ts`).
 *   위치를 재는 단언은 그 박자가 끝난 뒤에 잰다 — 박자 중에는 칸이 4 ~ 8px 위에서 내려오는 중이다.
 */
export const waitForModeTransition = async (page: Page) => {
    await expect.poll(() => page.evaluate(() => (
        [...document.querySelectorAll('.animate-combat-start, .aether-mode-enter-a, .aether-mode-enter-b')]
            .every((element) => element.getAnimations().every((animation) => animation.playState !== 'running'))
    )), { timeout: 5_000 }).toBe(true);
};


/* ───────────── 지역 지도 — 사냥 지역에는 탐험 단추가 없고, 노드 지도(2026-12)의 노드를 눌러 올라 조우하면 탐험 1회다 ───────────── */

/** QA 텍스트 상태(`player.fieldNodes`)의 노드 한 개 — 종류는 안개와 상관없는 실제 종류다 */
export interface FieldNodeSnapshot {
    id: number;
    row: number;
    kind: string;
    next: number[];
    chestId?: number;
}

export interface FieldSnapshot {
    gameState: string;
    explores: number;
    pos: number | null;
    pending: string | null;
    visited: number[];
    opened: number[];
    nodes: FieldNodeSnapshot[] | null;
    layout: { entrance: number; summit: number; exits: string[]; doorOpen: boolean; biome: string } | null;
}

export const readFieldSnapshot = (page: Page): Promise<FieldSnapshot> => page.evaluate(() => {
    const state = JSON.parse(window.render_game_to_text?.() || '{}');
    const field = state.player?.fieldMap ?? null;
    return {
        gameState: state.gameState ?? state.mode ?? '',
        explores: state.player?.explores ?? 0,
        pos: field ? field.pos : null,
        pending: field?.pending?.kind ?? null,
        visited: field?.visited ?? [],
        opened: field?.openedChests ?? [],
        nodes: state.player?.fieldNodes ?? null,
        layout: state.player?.fieldLayout ?? null,
    };
});

/**
 * 지도의 지금 누를 수 있는 오를 노드(조우 · 유물 선택 · 덮개 중에는 노드가 보여도 비활성이다) — 길 지도(기본, 원장 §202)와
 * 노드 지도(설정에서 끔)가 같은 노드 단추(`field-node-N` · `data-node-state`)를 그린다.
 */
const nodeMapNext = (page: Page) => page.locator('[data-field-shape] [data-node-state="next"]:enabled');

/**
 * 노드 단추로 그곳까지 오른다(키보드 Enter) — 길 지도의 노드 단추는 키보드 · 화면 읽기의 것이고, 손가락 · 마우스로 그 자리를 누르면
 * 길을 찾아 그 칸까지 걷는다(가는 길의 노드도 밟는다). 두 지도(길 · 노드)가 같은 단추로 같은 일을 한다.
 */
export const selectFieldNode = async (page: Page, nodeId: number | string) => {
    const node = page.getByTestId(`field-node-${nodeId}`);
    await expect(node, `노드 ${nodeId}에 오를 수 있다`).toBeEnabled({ timeout: 5_000 });
    await node.press('Enter');
};

/** 지도에서 지금 누를 수 있는 것 — 오를 노드, 또는 꼭대기 마당의 단추 */
const fieldMapActions = (page: Page) => page.locator(
    '[data-field-shape] [data-node-state="next"]:enabled, [data-testid="field-summit-card"] button:enabled',
);

/** 지도로 돌아왔다 — 대기 상태 · 처리할 일 없음이고 노드나 마당 단추를 누를 수 있다(조우 · 연출 · 덮개 중에는 거짓). */
const isFieldMapReady = async (page: Page) => {
    if ((await fieldMapActions(page).count()) === 0) return false;
    const snapshot = await readFieldSnapshot(page);
    return snapshot.gameState === 'idle' && snapshot.pending === null;
};

/** 탐험할 수 있는 표면이 보인다 — 탐험 단추, 또는 노드 지도의 오를 노드 */
export const expectExploreReady = async (page: Page, timeout = 8_000) => {
    await expect(page.getByTestId('control-explore').or(nodeMapNext(page).first())).toBeVisible({ timeout });
};

/** pos에서 위로 올라 닿는 열지 않은 상자 중 가장 낮은 층의 노드(같은 층이면 번호가 작은 쪽) — 없으면 null */
export const findReachableChest = (snapshot: FieldSnapshot): FieldNodeSnapshot | null => {
    const { nodes, pos } = snapshot;
    if (!nodes || pos === null) return null;
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const seen = new Set<number>();
    const stack = [...(byId.get(pos)?.next ?? [])];
    const found: FieldNodeSnapshot[] = [];
    while (stack.length > 0) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        const node = byId.get(id)!;
        if (node.kind === 'chest' && node.chestId !== undefined && !snapshot.opened.includes(node.chestId)) found.push(node);
        stack.push(...node.next);
    }
    return found.sort((a, b) => a.row - b.row || a.id - b.id)[0] ?? null;
};

/**
 * 노드 지도에서 다음 노드 하나를 고른다 — 꼭대기까지 상자를 가장 적게 지나고(상자는 미믹 · 첫 상자 유물 선택으로 시험을 흔든다),
 * 그 가운데 조우가 가장 많은 길의 첫 노드다. 노드 · 길은 QA 텍스트 상태(`fieldNodes`)에서 읽는다.
 */
const climbNodeOnce = async (page: Page) => {
    await expect(nodeMapNext(page).first(), '누를 수 있는 오를 노드').toBeVisible({ timeout: 8_000 });
    const { nodes } = await readFieldSnapshot(page);
    const nextIds = await nodeMapNext(page).evaluateAll((elements) => elements.map((element) => Number(element.getAttribute('data-node-id'))));
    if (!nodes || nextIds.length === 0) throw new Error('노드 지도에서 오를 노드가 없다');
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const memo = new Map<number, { chests: number; encounters: number }>();
    const best = (id: number): { chests: number; encounters: number } => {
        const cached = memo.get(id);
        if (cached) return cached;
        const node = byId.get(id)!;
        const own = { chests: node.kind === 'chest' ? 1 : 0, encounters: node.kind === 'encounter' ? 1 : 0 };
        const tails = node.next.map(best);
        const tail = tails.sort((a, b) => a.chests - b.chests || b.encounters - a.encounters)[0] ?? { chests: 0, encounters: 0 };
        const value = { chests: own.chests + tail.chests, encounters: own.encounters + tail.encounters };
        memo.set(id, value);
        return value;
    };
    const [pick] = [...nextIds].sort((a, b) => best(a).chests - best(b).chests || best(b).encounters - best(a).encounters || a - b);
    await selectFieldNode(page, pick);
};

/** 누른 뒤 무언가 일어났다 — 자리가 바뀌었거나 처리할 일이 생겼거나 화면 상태가 바뀌었다 */
const waitForFieldMove = async (page: Page, before: FieldSnapshot) => {
    await expect.poll(async () => {
        const after = await readFieldSnapshot(page);
        return after.pos !== before.pos || after.pending !== null || after.explores > before.explores || after.gameState !== before.gameState;
    }, { timeout: 8_000 }).toBe(true);
};

/**
 * 탐험 1회 — 탐험 단추가 있으면 누르고, 지도 지역이면 노드를 눌러 올라 조우(= `explore()` 1회)가 일어날 때까지 간다.
 * 조우 결과(전투 · 이벤트 · 아무 일 없음)는 탐험 단추를 누른 것과 같다(오르기는 난수를 쓰지 않는다).
 */
export const exploreOnce = async (page: Page, options: { maxSteps?: number } = {}) => {
    await expectExploreReady(page);
    const button = page.getByTestId('control-explore');
    if (await button.isVisible()) {
        await button.click();
        return;
    }
    const start = await readFieldSnapshot(page);
    const maxSteps = options.maxSteps ?? 60;
    for (let step = 0; step < maxSteps; step += 1) {
        const snapshot = await readFieldSnapshot(page);
        if (snapshot.explores > start.explores || snapshot.gameState !== start.gameState) return;
        if (snapshot.pending) {
            await page.waitForTimeout(50);
            continue;
        }
        // 조우 노드를 누르면 탐험 1회다(길 노드는 조용히 오른다).
        await climbNodeOnce(page);
        await waitForFieldMove(page, snapshot);
    }
    // 마지막 조우의 탐험이 끝나기를 기다린다.
    await expect.poll(async () => (await readFieldSnapshot(page)).explores, { timeout: 5_000 }).toBeGreaterThan(start.explores);
};

/** 자동 걷기 · 자동 탐험이 켜진 채 기다리는 것 하나에 답한다 — 싸우고, 넘기고, 닫는다 */
export const answerFieldInterruption = async (page: Page) => {
    for (const testId of ['combat-action-attack', 'post-combat-close', 'post-combat-primary-action', 'relic-choice-skip', 'mobile-console-return-log']) {
        const button = page.getByTestId(testId);
        if (await button.isVisible().catch(() => false)) {
            await button.click({ timeout: 1_000 }).catch(() => undefined);
            return;
        }
    }
    if (await page.getByTestId('event-panel').isVisible().catch(() => false)) {
        await page.locator('[data-testid^="event-choice-"]').last().click({ timeout: 1_000 }).catch(() => undefined);
    }
};

/**
 * 지도 오르기 중 끼어든 화면을 정리한다 — 전투는 공격, 결과 카드는 주 행동(지도 지역은 '닫기'), 유물 선택은 넘기기,
 * 지도 갈래는 고르지 않기, 이벤트는 마지막 선택지(지나친다). 오를 노드나 꼭대기 마당의 단추를 다시 누를 수 있으면 끝난다.
 */
export const settleFieldInterruption = async (page: Page, timeout = 20_000) => {
    const deadline = Date.now() + timeout;
    // 클릭은 짧게 기다린다 — 기본값(시험 끝까지)이면 누를 수 없는 단추 하나가 시한을 삼킨다.
    const tap = (testId: string) => page.getByTestId(testId).click({ timeout: 1_000 }).catch(() => undefined);
    const visible = (testId: string) => page.getByTestId(testId).isVisible().catch(() => false);
    while (Date.now() < deadline) {
        if (await isFieldMapReady(page)) return;
        // 시련 결과(쓰러짐 · 그만둠)는 지도로 돌아오는 길이 없다 — 시한을 다 쓰지 않고 바로 알린다.
        if (await visible('daily-trial-result')) throw new Error('시련이 끝나 지도로 돌아올 수 없다(결과 화면)');
        if (await visible('combat-action-attack')) {
            await tap('combat-action-attack');
        } else if (await visible('post-combat-close')) {
            // 결과 카드는 닫는다 — 주 행동이 '가방 정리'면 기록 창이 열린다.
            await tap('post-combat-close');
        } else if (await visible('post-combat-primary-action')) {
            await tap('post-combat-primary-action');
        } else if (await visible('relic-choice-skip')) {
            await tap('relic-choice-skip');
        } else if (await visible('field-trait-skip')) {
            // 클리어한 지역의 새 지도 — 성격을 고르지 않고 보통 지도로 오른다.
            await tap('field-trait-skip');
        } else if (await visible('event-panel')) {
            await page.locator('[data-testid^="event-choice-"]').last().click({ timeout: 1_000 }).catch(() => undefined);
        } else if (await visible('mobile-console-return-log')) {
            // 기록 창(가방 등)이 지도를 덮고 있으면 닫는다.
            await tap('mobile-console-return-log');
        }
        await page.waitForTimeout(150);
    }
    throw new Error('지도로 돌아오지 못했다');
};

/**
 * 지도의 한 노드까지 오른다 — 그 노드를 고르면 화면이 한 걸음씩(길 지도는 길을 따라 걸어) 오르고(가는 길의 다른 상자는 밟지 않는다), 조우가 끼어들면
 * `settleFieldInterruption`으로 정리하고 다시 누른다. 목표 노드(상자면 그 상자를 연 자리)에 서면 끝난다 — 그 뒤의 화면은 정리하지 않는다.
 */
export const climbFieldTo = async (page: Page, target: number, options: { maxSteps?: number } = {}) => {
    const maxSteps = options.maxSteps ?? 40;
    for (let step = 0; step < maxSteps; step += 1) {
        const snapshot = await readFieldSnapshot(page);
        if (snapshot.pos === target) return;
        if (!(await isFieldMapReady(page))) {
            await settleFieldInterruption(page);
            continue;
        }
        // 이미 누른 목표로 걷는 중이면(목표 표시가 남아 있다) 다시 누르지 않고 다음 걸음을 기다린다 — 길 지도는 걸음마다 초점을
        //   옮겨 단추가 움직이므로, 걷는 중에 다시 누르면 기다리는 사이 도착해 단추가 비활성이 되고 클릭이 시한까지 멈췄다(원장 §202).
        if ((await page.locator('[data-node-target="true"]').count()) > 0) {
            await waitForFieldMove(page, snapshot);
            continue;
        }
        await selectFieldNode(page, target);
        await waitForFieldMove(page, snapshot);
    }
    throw new Error(`노드 ${target}까지 ${maxSteps}번 안에 오르지 못했다`);
};

/** 꼭대기 마당까지 오른다(상자를 가장 적게 지나는 길) — 마당의 단추를 누를 수 있으면 끝난다. */
export const climbFieldToSummit = async (page: Page, options: { maxSteps?: number } = {}) => {
    const maxSteps = options.maxSteps ?? 40;
    for (let step = 0; step < maxSteps; step += 1) {
        const snapshot = await readFieldSnapshot(page);
        const ready = await isFieldMapReady(page);
        if (ready && snapshot.layout && snapshot.pos === snapshot.layout.summit) return;
        if (!ready) {
            await settleFieldInterruption(page);
            continue;
        }
        await climbNodeOnce(page);
        await waitForFieldMove(page, snapshot);
    }
    throw new Error(`꼭대기 마당까지 ${maxSteps}번 안에 오르지 못했다`);
};

/** 가방 탭에서 첫 소모품을 빠른 칸 1에 넣는다 — '빠른 칸' 단추를 누르면 칸 고르기가 열리고, 고르면 닫힌다(2026-12 묶음 B). */
export const assignFirstQuickSlot = async (page: Page) => {
    const toggle = page.getByTestId('quick-slot-toggle').first();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await page.getByTestId('quick-slot-assign-0').click();
    await expect(page.getByTestId('quick-slot-assign-0')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('data-slot', '1');
};
