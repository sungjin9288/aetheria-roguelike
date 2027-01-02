import { devices, expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { stayOnClassicScreen } from './classicScreen';
import { openTownFacilities, startE2ERun } from './testHelpers';

// 2026-10 제품 통합 수용: 같은 소스의 자연 플레이 스냅숏으로 세 폭을 돌며 찾은 배치 결함 다섯 건의 되돌림을 막는다.
//   ① 전투 결과 카드가 하단 고정이 아니었다(`.panel-noise`가 `fixed`를 덮어 12px 밀리고 오른쪽 4px가 잘렸다) · 8 ~ 10px 글자
//   ② 현재 지역 카드의 "추천" 칩 · 지역 이름이 375 · 390px에서 세로로 한 글자씩 꺾였다
//   ③ 375px 상태바에서 두 글자 이름이 "용…"이 됐다
//   ④ 지도 · 이동 버튼 폭 40px, 전투 기록 펼치기 높이 32px
//   ⑤ 한국어가 낱말 안에서 꺾였다("진/행" · "모닥/불")
// 2026-10 Wave 67: 같은 투어가 남긴 기록 탭 관찰(원장 §67.6)의 되돌림도 막는다.
//   ⑥ 기록 탭 조작이 44px보다 작았다(가방 분류 30 · 빠른 칸 24 · 사용 · 강화 보기 38 · 장비 강화 보기 31 · 상세 보기 38 · 세트 목록 32 · 성장 조언 36 · 임무 게시판 42)
//   ⑦ 375px에서 기술 탭 제목이 "나이트 전투 …", 보조 장비 칸이 "양손 무기가 …", 가방 카드 설명 줄이 "한손 무기 · 공…"으로 잘렸다
// 2026-10 Wave 68: ⑧ 375 · 390px 가방 카드에서 버튼 열이 설명 칸을 115px까지 좁혀 무기 설명이 네 줄로 꺾였다
// 2026-10 Wave 69(소유자 결정 B): ⑨ 코드 글꼴의 고정폭 공백 0.6em이 한국어 낱말 사이를 벌렸다 — 2026-12-26부터 코드 글꼴 자체가 없다
// 2026-10 통합 수용 3차(원장 §135): ⑩ 375px 사망 화면 회고 줄이 말줄임으로 "최근 승률: 4…"를 숨겼다
//   ⑪ 겹친 회차 카드의 카드별 미리보기(Wave 126 — 출처 줄이 가장 길다)는 세 폭 어디서도 그려 본 적이 없었다
// 2026-10 통합 수용 4차(원장 §138): ⑫ 게시판 추천 줄이 기본 토벌의 목표를 모두 숨겨, 제목이 대상을 말하지 않는 임무
//   ("호수의 수호자 (0/5)" — 이야기를 여는 임무 · 본편 장 포함 49개)는 수락 전 무엇을 하는지가 없었다. Wave 128의 소문 줄도 여기서 그린다
// 2026-10 통합 감사(town-nav): ⑬ '임무 경로' 칩이 붙은 경로 노드에서 지역 이름이 한 글자씩 세로로 꺾였다(새 여정의 '고요한 숲' —
//   이동 보드 43px · 2줄, 기록 지도 23px · 3줄, UX-02) ⑭ 기록 탭 레일이 11개 중 4개만 보이면서 넘침을 알리지 않았다(UX-08)
//   ⑮ 상점 구매 · 판매 전환이 43x29px이고 고른 쪽을 색으로만 말했다(A11Y-05)
const VIEWPORTS = [
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
] as const;

const SETTINGS_KEY = 'aetheria.device-qa.system-settings.snapshot.v1';

const newMobilePage = async (browser: Browser, baseURL: string | undefined, viewport: { width: number; height: number }) => {
    const context = await browser.newContext({
        ...devices['iPhone 12'],
        baseURL: baseURL || 'http://localhost:4173',
        viewport: { ...viewport },
        screen: { ...viewport },
    });
    return { context, page: await context.newPage() };
};

// 자연 플레이 후반 상태의 모양(두 글자 이름 · 긴 지역 이름 · 6자리 골드)을 격리된 QA 저장소로 불러온다.
// 오버월드 3단계(2026-11-16)부터 사냥 지역은 모두 지도를 걷는다 — 조작판의 추천 경로 줄 · 탐험 단추가 남은 사냥 지역은 혼돈의 심연뿐이다.
const LATE_FIELD = '혼돈의 심연';
const loadLateFieldFixture = async (page: Page) => {
    await stayOnClassicScreen(page);
    await page.goto('/?e2e=1&deviceQa=system-settings', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate((key) => Boolean(localStorage.getItem(key)), SETTINGS_KEY), { timeout: 20_000 }).toBe(true);
    const fixture = await page.evaluate(({ key, LATE_FIELD }) => {
        const saved = JSON.parse(localStorage.getItem(key)!);
        saved.player = { ...saved.player, name: '용사', loc: LATE_FIELD, gold: 858275 };
        saved.gameState = 'idle';
        saved.enemy = null;
        saved.currentEvent = null;
        return JSON.stringify(saved);
    }, { key: SETTINGS_KEY, LATE_FIELD });
    await page.addInitScript(({ key, snapshot }) => localStorage.setItem(key, snapshot), { key: SETTINGS_KEY, snapshot: fixture });
    await page.reload();
    await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player?.loc)).toBe(LATE_FIELD);
};

// 줄이 바뀐 자리의 앞뒤가 둘 다 한글이면 낱말 안에서 꺾인 것이다.
const countMidWordBreaks = (root: Locator) => root.evaluate((element) => {
    const isHangul = (ch: string) => /[가-힣]/u.test(ch);
    let breaks = 0;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent || '';
        let prevTop: number | null = null;
        for (let i = 0; i < text.length; i += 1) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const rect = range.getClientRects()[0];
            if (!rect) continue;
            if (prevTop !== null && rect.top > prevTop + 2 && isHangul(text[i - 1] || '') && isHangul(text[i])) breaks += 1;
            prevTop = rect.top;
        }
    }
    return breaks;
});

const findUndersizedText = (root: Locator) => root.locator('*').evaluateAll((elements) => elements.flatMap((element) => {
    const hasOwnText = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));
    if (!hasOwnText || !(element instanceof HTMLElement) || element.offsetParent === null) return [];
    const fontSize = Number.parseFloat(getComputedStyle(element).fontSize);
    return fontSize < 11 ? [{ text: element.textContent?.trim() || '', fontSize }] : [];
}));

// 44px 최소 폭은 배치 계산에서 43.99997px로 읽힐 수 있다 — 반 픽셀 아래까지는 같은 크기로 본다(40px 회귀는 잡는다).
const TOUCH_MIN = 44 - 0.5;
// 가방 카드 설명 칸의 최소 폭(10rem) — 같은 반 픽셀 여유.
const BODY_MIN = 160 - 0.5;

const expectTouchTarget = async (target: Locator) => {
    await expect(target).toBeVisible();
    const bounds = await target.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.width).toBeGreaterThanOrEqual(TOUCH_MIN);
    expect(bounds!.height).toBeGreaterThanOrEqual(TOUCH_MIN);
};

// 자연 플레이 스냅숏(나이트 Lv44 계승 3단계, 원장 §67.2)에서 기록 탭 화면을 만드는 부분만 옮겼다 —
// 양손 무기(보조 장비 칸을 함께 쓴다) · 장착 못 하는 무기 · 소모품 · 재료 · 무기 기술 선택.
const LATE_KNIGHT = {
    // 마을에서 연다 — 임무 탭의 "임무 게시판 열기"는 안전지대에서만 그린다.
    name: '용사', job: '나이트', level: 44, loc: '시작의 마을', gold: 858275,
    equip: {
        weapon: { name: '빙원의 장창', type: 'weapon', hands: 2, val: 55, tier: 3, price: 1490, elem: '냉기', jobs: ['전사', '나이트'], desc: '북부 설원의 혹한이 응결된 장창.', desc_stat: 'ATK+55(냉) / 2H', id: 'e2e_w67_spear', baseItemName: '빙원의 장창', enhance: 4 },
        armor: { name: '미스릴 갑옷', type: 'armor', val: 35, tier: 3, price: 1100, jobs: ['전사', '나이트', '드래곤 나이트', '팔라딘'], desc: '가볍고 튼튼한 미스릴 갑옷.', desc_stat: 'DEF+35', id: 'e2e_w67_mithril', baseItemName: '미스릴 갑옷', enhance: 3 },
        offhand: null,
    },
    inv: [
        { name: '세계수의 검', type: 'weapon', val: 192, tier: 5, price: 30500, elem: '자연', jobs: ['전사', '나이트', '팔라딘', '드래곤 나이트'], desc: '세계수 숲의 정수가 깃든 성검. 자연과 빛의 힘이 공명한다.', desc_stat: 'ATK+192(자)', id: 'e2e_w67_worldtree', baseItemName: '세계수의 검' },
        { name: '해독제', type: 'cure', effect: 'poison', price: 50, desc: '중독 상태를 치료', desc_stat: '해독', id: 'e2e_w67_antidote' },
        { name: '상급 체력 물약', type: 'hp', val: 300, price: 150, desc: 'HP 300 회복', desc_stat: 'HP+300', id: 'e2e_w67_potion_a' },
        { name: '상급 체력 물약', type: 'hp', val: 300, price: 150, desc: 'HP 300 회복', desc_stat: 'HP+300', id: 'e2e_w67_potion_b' },
        { name: '천공 결정', type: 'mat', price: 520, desc: '천공 정원에서 채집한 마력 결정', desc_stat: '재료', id: 'e2e_w67_crystal' },
    ],
    skillLoadout: { selected: 7, cooldowns: {} },
};

const loadLateKnightFixture = async (page: Page) => {
    await stayOnClassicScreen(page);
    await page.goto('/?e2e=1&deviceQa=system-settings', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate((key) => Boolean(localStorage.getItem(key)), SETTINGS_KEY), { timeout: 20_000 }).toBe(true);
    const fixture = await page.evaluate(({ key, knight }) => {
        const saved = JSON.parse(localStorage.getItem(key)!);
        saved.player = { ...saved.player, ...knight, stats: { ...saved.player.stats, lastSeenAt: Date.now() } };
        saved.gameState = 'idle';
        saved.enemy = null;
        saved.currentEvent = null;
        return JSON.stringify(saved);
    }, { key: SETTINGS_KEY, knight: LATE_KNIGHT });
    await page.addInitScript(({ key, snapshot }) => localStorage.setItem(key, snapshot), { key: SETTINGS_KEY, snapshot: fixture });
    await page.reload();
    await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player?.job)).toBe('나이트');
    for (const id of ['return-briefing-close', 'milestone-story-close']) {
        const close = page.getByTestId(id);
        if (await close.isVisible().catch(() => false)) await close.click();
    }
};

// 본편 2장(폐허의 진실)을 받아 둔 Lv5 — 게시판 이야기 칸의 추천 줄은 곁가지 이야기를 여는 '호수의 수호자'다(Wave 128).
const EARLY_STORY = {
    name: '용사', job: '모험가', level: 5, exp: 0, loc: '시작의 마을', gold: 640,
    quests: [{ id: 81, progress: 0, isBounty: false }],
    eventChainProgress: { lost_wizard: 1 },
};

const loadEarlyStoryFixture = async (page: Page) => {
    await stayOnClassicScreen(page);
    await page.goto('/?e2e=1&deviceQa=system-settings', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate((key) => Boolean(localStorage.getItem(key)), SETTINGS_KEY), { timeout: 20_000 }).toBe(true);
    const fixture = await page.evaluate(({ key, early }) => {
        const saved = JSON.parse(localStorage.getItem(key)!);
        saved.player = { ...saved.player, ...early, stats: { ...saved.player.stats, claimedQuestIds: [80], lastSeenAt: Date.now() } };
        saved.gameState = 'idle';
        saved.enemy = null;
        saved.currentEvent = null;
        return JSON.stringify(saved);
    }, { key: SETTINGS_KEY, early: EARLY_STORY });
    await page.addInitScript(({ key, snapshot }) => localStorage.setItem(key, snapshot), { key: SETTINGS_KEY, snapshot: fixture });
    await page.reload();
    await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player?.level)).toBe(5);
    for (const id of ['return-briefing-close', 'milestone-story-close']) {
        const close = page.getByTestId(id);
        if (await close.isVisible().catch(() => false)) await close.click();
    }
};

const openArchiveTab = async (page: Page, tab: string) => {
    const content = page.getByTestId('mobile-archive-console-content');
    if (!(await content.isVisible().catch(() => false))) {
        const consoleButton = page.getByTestId('mobile-console-open-archive');
        if (await consoleButton.isVisible().catch(() => false)) await consoleButton.click();
        else await page.getByTestId('status-character-chip').click();
    }
    await page.getByTestId(`archive-tab-${tab}`).click();
    await expect(content).toBeVisible();
    return content;
};

// 상세 보기를 켠 상태로 맞춘다(장비 탭의 강화 보기 · 세트 목록은 상세 보기에서만 그린다).
const showDetails = async (toggle: Locator) => {
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
};

// 화면에 보이는 버튼 중 44px보다 작은 것.
const findUndersizedButtons = (root: Locator) => root.locator('button').evaluateAll((buttons, min) => buttons.flatMap((button) => {
    if (!(button instanceof HTMLElement) || button.offsetParent === null) return [];
    const bounds = button.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return [];
    return bounds.width < min || bounds.height < min
        ? [`${button.dataset.testid || button.textContent?.trim().slice(0, 24)} ${Math.round(bounds.width)}x${Math.round(bounds.height)}`]
        : [];
}), TOUCH_MIN);

// 글자가 자기 칸 밖으로 넘치면(말줄임 · 잘림) 잘린 것이다.
const isClipped = (target: Locator) => target.evaluate((element) => (
    element.scrollWidth > element.clientWidth + 0.5 || element.scrollHeight > element.clientHeight + 0.5
));

// 경로 노드 이름의 폭과 줄 수 — 줄 수는 이름 글자가 놓인 줄 상자의 서로 다른 높이 수다(UX-02).
const ROUTE_NAME_MIN_WIDTH = 64;
const ROUTE_NAME_MAX_LINES = 2;
// 이동 판은 지역 그림 카드(`.ae-route-choice-name`), 지도 탭은 갈림길 그림(`.aether-route-topology-name`)이다 — 같은 기준으로 잰다.
const ROUTE_NAME_SELECTOR = '.ae-route-choice-name, .aether-route-topology-name';
const measureRouteNames = (root: Locator) => root.locator(ROUTE_NAME_SELECTOR).evaluateAll((names) => names.map((name) => {
    const range = document.createRange();
    range.selectNodeContents(name);
    const tops = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
    return { text: name.textContent?.trim() || '', width: name.getBoundingClientRect().width, lines: tops.size };
}));

const expectReadableRouteNames = async (root: Locator) => {
    await expect(root.getByText('임무 경로', { exact: true }).first()).toBeVisible();
    const names = await measureRouteNames(root);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => name.width < ROUTE_NAME_MIN_WIDTH || name.lines > ROUTE_NAME_MAX_LINES)).toEqual([]);
    const nameNodes = root.locator(ROUTE_NAME_SELECTOR);
    for (let index = 0; index < names.length; index += 1) {
        expect(await countMidWordBreaks(nameNodes.nth(index))).toBe(0);
    }
};

// 2026-12-26 소유자 결정: 숫자도 본문 글꼴이다(Wave 69의 Fira Code를 걷었다). 자릿수는 `tabular-nums`로 맞춘다.
const measureFonts = (page: Page) => page.evaluate(() => {
    const width = (className: string, text: string) => {
        const span = document.createElement('span');
        span.className = className;
        span.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:16px';
        span.textContent = text;
        document.body.appendChild(span);
        const value = span.getBoundingClientRect().width;
        span.remove();
        return value;
    };
    const bodyFont = getComputedStyle(document.body).fontFamily;
    return {
        webFonts: [...document.fonts].map((face) => face.family),
        // 화면에 실제로 그려진 요소 가운데 본문과 다른 글꼴을 쓰는 것
        otherFonts: [...new Set([...document.querySelectorAll<HTMLElement>('body *')]
            .filter((element) => element.getClientRects().length > 0)
            .map((element) => getComputedStyle(element).fontFamily)
            .filter((family) => family !== bodyFont))],
        ones: width('tabular-nums', '1111111111'),
        eights: width('tabular-nums', '8888888888'),
    };
});

for (const viewport of VIEWPORTS) {
    test(`${viewport.width}px 첫 원정 준비의 목표는 낱말 단위로 줄바꿈한다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await startE2ERun(page);
            const prep = page.getByTestId('control-expedition-prep');
            await expect(prep).toBeVisible();
            expect(await page.evaluate(() => {
                const style = getComputedStyle(document.body);
                return [style.wordBreak, style.overflowWrap];
            })).toEqual(['keep-all', 'anywhere']);
            expect(await countMidWordBreaks(prep)).toBe(0);
        } finally {
            await context.close();
        }
    });

    test(`${viewport.width}px 화면의 글과 숫자는 모두 본문 글꼴이고, 숫자는 자릿수마다 폭이 같다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await startE2ERun(page);
            const fonts = await measureFonts(page);
            expect(fonts.webFonts).toEqual([]);
            expect(fonts.otherFonts).toEqual([]);
            // 숫자가 바뀌어도 자리가 흔들리지 않는다.
            expect(Math.abs(fonts.ones - fonts.eights)).toBeLessThanOrEqual(0.5);
        } finally {
            await context.close();
        }
    });

    test(`${viewport.width}px 후반 상태의 상태바 · 현재 지역 · 전투 결과 카드가 폭과 읽기 크기를 지킨다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await loadLateFieldFixture(page);

            // ③ 두 글자 이름은 잘리지 않는다 — 위치는 둘째 줄이라 함께 줄지 않는다(Wave 133).
            const name = page.getByTestId('status-player-summary').locator('span').first();
            await expect(name).toHaveText('용사');
            expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

            // ② "추천" 칩과 추천 지역 이름이 낱말 안에서 꺾이지 않는다.
            const routeStrip = page.getByTestId('control-map-signal');
            await expect(routeStrip).toBeVisible();
            expect(await countMidWordBreaks(routeStrip)).toBe(0);
            // ④ 지도 · 이동 · 가방 버튼은 44px 터치 영역이다. 2026-10 통합 감사(town-nav UX-03 · UX-07): 이동은 조작판의 하나뿐이고
            //   (지도 신호 줄의 두 번째 '이동'은 없다), 원정 중 가방(기록의 가방 탭)으로 가는 단추가 이름과 함께 보인다.
            await expectTouchTarget(page.getByTestId('control-map-open'));
            await expect(page.getByTestId('control-route-open')).toHaveCount(0);
            await expect(page.getByTestId('control-move')).toHaveCount(1);
            await expectTouchTarget(page.getByTestId('control-move'));
            await expectTouchTarget(page.getByTestId('control-open-bag'));
            await expect(page.getByTestId('control-open-bag')).toHaveAccessibleName(/가방/);

            // ① 전투 결과 카드는 화면 하단에 고정된, 가운데 정렬된 오버레이다.
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectPostCombatResult?.());
            const card = page.getByTestId('post-combat-card');
            await expect(card).toBeVisible({ timeout: 8_000 });
            await expect(card).toHaveCSS('transform', 'none', { timeout: 4_000 });
            const geometry = await card.evaluate((element) => {
                const bounds = element.getBoundingClientRect();
                return {
                    position: getComputedStyle(element).position,
                    leftGap: bounds.left,
                    rightGap: window.innerWidth - bounds.right,
                    bottomGap: window.innerHeight - bounds.bottom,
                    top: bounds.top,
                };
            });
            expect(geometry.position).toBe('fixed');
            expect(geometry.leftGap).toBeGreaterThanOrEqual(0);
            expect(geometry.rightGap).toBeGreaterThanOrEqual(0);
            expect(Math.abs(geometry.leftGap - geometry.rightGap)).toBeLessThanOrEqual(1);
            expect(geometry.bottomGap).toBeGreaterThanOrEqual(0);
            expect(geometry.top).toBeGreaterThanOrEqual(0);
            expect(await findUndersizedText(card)).toEqual([]);
            expect(await countMidWordBreaks(card)).toBe(0);
            // Wave 127(소유자 결정): 승리 카드에는 고를 것이 없다 — 회복 · 강화는 낮은 확률의 이벤트로만 나온다.
            await expect(page.getByTestId('post-combat-choice')).toHaveCount(0);
            await expectTouchTarget(page.getByTestId('post-combat-primary-action'));
            await page.getByTestId('post-combat-close').click();
            await expect(card).toBeHidden({ timeout: 8_000 });

            // ④ 전투 기록의 입구('지난 소식' — 2026-11 화면 B안, 무대 아래 기록은 한 줄 소식)도 44px 높이다.
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false));
            await expect(page.getByTestId('combat-log-toggle')).toHaveCount(0);
            await expectTouchTarget(page.getByTestId('log-sheet-open'));
            await expect(page.getByTestId('log-ticker')).toHaveCount(0);
        } finally {
            await context.close();
        }
    });

    test(`${viewport.width}px 사망 화면의 회고 줄 · 남는 것 · 새로 시작하는 것이 잘리지 않는다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await startE2ERun(page);
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.());
            // ⑩ 성장 방향 · 난이도 · 최근 승률은 줄을 넘긴다 — 말줄임으로 마지막 값을 숨기지 않는다.
            //   2026-12 화면 정리 C: 이 줄은 '자세한 기록' 안이다 — 펼쳐서 잰다.
            await expect(page.getByTestId('run-summary-card')).toBeVisible({ timeout: 8_000 });
            await page.getByTestId('run-summary-details').locator('summary').click();
            const notes = page.getByTestId('run-summary-notes');
            await expect(notes).toBeVisible();
            await expect(notes).toContainText('최근 승률');
            expect(await isClipped(notes)).toBe(false);
            expect(await countMidWordBreaks(notes)).toBe(0);
            for (const id of ['run-summary-kept', 'run-summary-reset']) {
                const line = page.getByTestId(id);
                expect(await isClipped(line)).toBe(false);
                expect(await countMidWordBreaks(line)).toBe(0);
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        } finally {
            await context.close();
        }
    });

    test(`${viewport.width}px 겹친 회차 카드의 카드별 미리보기가 폭과 읽기 크기를 지킨다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await startE2ERun(page);
            // 기본 여섯을 모두 정복한 6 → 7단계 계승: 이 영수증의 패는 거절할 수 있는 겹친 카드 셋이다(원장 §135).
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedAscensionJourneyScenario?.(6, 'e2e-stacked', false, true));
            await expect(page.getByTestId('ascension-screen')).toBeVisible({ timeout: 8_000 });
            const offer = page.getByTestId('ascension-rule-offer');
            await offer.scrollIntoViewIfNeeded();
            const ids = await offer.locator('[data-testid^="ascension-rule-card-stacked_"]')
                .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')!));
            expect(ids).toHaveLength(3);
            const outlook = page.getByTestId('ascension-ascension-rule-outlook');
            for (const id of ids) {
                await page.getByTestId(id).click();
                await expect(outlook).toBeVisible();
                await outlook.scrollIntoViewIfNeeded();
                await expect(outlook).toContainText('이 두 비틀기 카드 받아들임');
                expect(await findUndersizedText(outlook)).toEqual([]);
                expect(await countMidWordBreaks(outlook)).toBe(0);
                expect(await outlook.evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        } finally {
            await context.close();
        }
    });

    test(`${viewport.width}px 게시판 이야기 칸의 추천 줄은 목표와 소문을 잘리지 않게 그리고 추천 셋이 첫 화면에 든다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await loadEarlyStoryFixture(page);
            if (!(await page.getByTestId('control-quests').isVisible().catch(() => false))) await openTownFacilities(page);
            await page.getByTestId('control-quests').click();
            const featured = page.getByTestId('quest-featured-list');
            await expect(featured).toBeVisible({ timeout: 8_000 });
            const rows = featured.getByTestId('quest-decision-row');
            await expect(rows).toHaveCount(3);
            // ⑫ 제목이 대상을 말하지 않는 임무는 목표를 그린다 — 소문(Wave 128)과 함께.
            const storyRow = rows.first();
            await expect(storyRow).toContainText('호수의 수호자 (0/5)');
            const objective = storyRow.getByTestId('quest-featured-objective');
            await expect(objective).toHaveText('물의 정령 5마리 처치');
            const hook = storyRow.getByTestId('quest-story-hook');
            await expect(hook).toBeVisible();
            expect(await isClipped(objective)).toBe(false);
            expect(await isClipped(hook)).toBe(false);
            // 제목이 곧 목표인 기본 토벌은 목표 줄을 생략한다(진행도가 제목에 있다).
            await expect(rows.filter({ hasText: '머맨 토벌 (0/8)' }).getByTestId('quest-featured-objective')).toHaveCount(0);
            expect(await countMidWordBreaks(featured)).toBe(0);
            expect(await findUndersizedText(featured)).toEqual([]);
            expect(await findUndersizedButtons(featured)).toEqual([]);
            // 보이는 끝은 화면이 아니라 목록이 스크롤되는 칸의 아래다(375×667에서 645px). CI의 Linux 글꼴은 넓다 —
            // macOS에서 재현하려면 Noto Sans CJK KR에 자간 0.08em을 준다.
            const visibleBottom = await featured.evaluate((node) => Math.min(window.innerHeight, node.parentElement!.getBoundingClientRect().bottom));
            const bottoms = await rows.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().bottom));
            expect(bottoms.filter((bottom) => bottom > visibleBottom + 0.5)).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        } finally {
            await context.close();
        }
    });

    test(`${viewport.width}px 후반 기록 탭의 조작은 44px이고 제목 · 칸 이름 · 설명 줄이 잘리지 않는다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await loadLateKnightFixture(page);

            // 2026-10 통합 감사(town-nav A11Y-05): 상점 판매 줄의 판매 단추도 44px이다(40px였다) — 팔 물건이 있는 후반 가방에서 잰다.
            await openTownFacilities(page);
            await page.getByTestId('control-market').click();
            await page.getByTestId('shop-mode-sell').click();
            await expect(page.getByTestId('shop-sell-row').first()).toBeVisible();
            expect(await findUndersizedButtons(page.getByTestId('shop-panel'))).toEqual([]);
            await page.getByTestId('shop-close').click();
            await expect(page.getByTestId('shop-panel')).toHaveCount(0);

            // 장비: 상세 보기 · 강화 보기 · 세트 목록이 44px이고, 양손 무기가 쓰는 보조 장비 칸 이름이 잘리지 않는다.
            let content = await openArchiveTab(page, 'equipment');
            await showDetails(page.getByTestId('equipment-detail-toggle'));
            await expect(page.getByTestId('equipment-enhance-weapon')).toBeVisible();
            await expect(page.getByTestId('job-set-catalog-toggle')).toBeVisible();
            expect(await findUndersizedButtons(content)).toEqual([]);
            const twoHandSlot = page.getByTestId('equipment-panel').getByText('양손 무기가 함께 사용', { exact: true });
            await expect(twoHandSlot).toBeVisible();
            expect(await isClipped(twoHandSlot)).toBe(false);
            expect(await countMidWordBreaks(twoHandSlot)).toBe(0);

            // 가방: 분류 · 빠른 칸(단추와 펼친 칸 고르기) · 사용 · 강화가 44px이고, 무기 설명 줄이 잘리지 않는다.
            content = await openArchiveTab(page, 'inventory');
            await showDetails(page.getByTestId('inventory-detail-toggle'));
            await page.getByTestId('quick-slot-toggle').first().click();
            await expect(page.getByTestId('quick-slot-assign-0')).toBeVisible();
            await expect(page.getByTestId('inventory-enhance-e2e_w67_worldtree')).toBeVisible();
            expect(await findUndersizedButtons(content)).toEqual([]);
            const statLine = content.getByText(/^한손 무기 · 공격력/).first();
            await expect(statLine).toBeVisible();
            expect(await isClipped(statLine)).toBe(false);
            // Wave 68: 가방 카드 설명 칸은 10rem 아래로 줄지 않는다 — 버튼 열이 옆에서 칸을 좁히면 다음 줄로 내려간다(원장 §70).
            const bodyWidths = await content.getByTestId('inventory-item-body').evaluateAll((bodies) => bodies.map((body) => body.getBoundingClientRect().width));
            expect(bodyWidths.length).toBeGreaterThan(0);
            expect(bodyWidths.filter((width) => width < BODY_MIN)).toEqual([]);

            // 기술: 제목 "나이트 전투 기술"이 잘리지 않는다(길면 "현재 선택"이 다음 줄로 내려간다).
            await openArchiveTab(page, 'skills');
            const skillTitle = page.getByTestId('skill-tree-preview').locator('h2').first();
            await expect(skillTitle).toHaveText('나이트 전투 기술');
            expect(await isClipped(skillTitle)).toBe(false);

            // 임무 · 지도: 임무 게시판 열기 · 성장 조언을 포함한 모든 조작이 44px이다.
            content = await openArchiveTab(page, 'quest');
            await expect(page.getByTestId('quest-tab-open-board')).toBeVisible();
            expect(await findUndersizedButtons(content)).toEqual([]);
            content = await openArchiveTab(page, 'map');
            await expect(content.getByRole('button', { name: /성장 조언/ })).toBeVisible();
            expect(await findUndersizedButtons(content)).toEqual([]);
        } finally {
            await context.close();
        }
    });

    test(`${viewport.width}px 새 여정의 경로 노드 이름 · 기록 탭 레일 · 상점 전환이 읽히고 눌린다`, async ({ browser, baseURL }) => {
        const { context, page } = await newMobilePage(browser, baseURL, viewport);
        try {
            await startE2ERun(page);

            // ⑬ 마을 이동 보드: 첫 임무의 목적지(임무 경로 칩)가 꺾이지 않는다.
            await page.getByTestId('control-move').click();
            const routeBoard = page.getByTestId('control-route-topology');
            await expect(routeBoard).toBeVisible();
            await expectReadableRouteNames(routeBoard);
            for (const choice of await routeBoard.locator('.ae-route-choice').all()) await expectTouchTarget(choice);
            // 이동을 눌러도 서 있던 마을 무대는 그대로다 — 다만 무대 위의 누르기는 받지 않는다. 뒤로 단추는 화면 안이다.
            await expect(page.getByTestId('town-stage')).toBeVisible();
            expect(await page.getByTestId('town-stage').evaluate((stage) => Boolean(stage.closest('[inert]')))).toBe(true);
            await expect(page.getByTestId('control-move-cancel')).toBeInViewport({ ratio: 1 });
            await page.getByTestId('control-move-cancel').click();
            await expect(routeBoard).toHaveCount(0);

            // ⑮ 상점 구매 · 판매 전환은 44px이고 고른 쪽을 aria-pressed로 알린다.
            await openTownFacilities(page);
            await page.getByTestId('control-market').click();
            const buy = page.getByTestId('shop-mode-buy');
            const sell = page.getByTestId('shop-mode-sell');
            await expectTouchTarget(buy);
            await expectTouchTarget(sell);
            await expect(buy).toHaveAttribute('aria-pressed', 'true');
            await expect(sell).toHaveAttribute('aria-pressed', 'false');
            // 오늘의 할인 구매 단추도 44px이다 — 글자 폭만큼 줄던 단추였다.
            const dailyBuys = page.getByTestId('shop-daily-buy');
            await expect(dailyBuys).toHaveCount(3);
            for (const dailyBuy of await dailyBuys.all()) await expectTouchTarget(dailyBuy);
            // 구매 화면의 모든 단추가 44px이다 — 간단 · 상세 보기 모두(판매 줄은 팔 물건이 있는 후반 기록 탭 테스트가 잰다).
            const shopPanel = page.getByTestId('shop-panel');
            await expect(page.getByTestId('shop-buy-inline').first()).toBeVisible();
            expect(await findUndersizedButtons(shopPanel)).toEqual([]);
            await showDetails(page.getByTestId('shop-equipment-detail-toggle'));
            expect(await findUndersizedButtons(shopPanel)).toEqual([]);
            await sell.click();
            await expect(sell).toHaveAttribute('aria-pressed', 'true');
            await expect(buy).toHaveAttribute('aria-pressed', 'false');
            await page.getByTestId('shop-close').click();
            await expect(page.getByTestId('shop-panel')).toHaveCount(0);

            // ⑬ 기록 지도 탭: 같은 노드가 칸을 나눠 쓰는 폭에서도 꺾이지 않는다.
            const content = await openArchiveTab(page, 'map');
            const mapTopology = content.getByTestId('map-topology');
            await expect(mapTopology).toBeVisible();
            await expectReadableRouteNames(mapTopology);

            // ⑭ 레일이 넘치면 가장자리 흐림 · 진행 막대 · 다음 탭 단추(44px)가 넘침을 알리고, 탭 열한 개와 순서는 그대로다.
            const frame = page.getByTestId('archive-tab-rail-frame');
            const rail = page.getByTestId('archive-tab-rail');
            await expect(rail.locator('button')).toHaveCount(11);
            await expect(frame).toHaveAttribute('data-overflow', 'true');
            await expect(page.getByTestId('archive-tab-rail-progress')).toBeVisible();
            expect(await rail.evaluate((element) => getComputedStyle(element).maskImage || getComputedStyle(element).webkitMaskImage)).not.toBe('none');
            const more = page.getByTestId('archive-tab-rail-more');
            await expectTouchTarget(more);
            await expect(more).toHaveAttribute('aria-controls', 'archive-tab-rail');
            // 지도 탭은 가운데로 맞춰진다 — 끝에 닿아 있으면 단추가 처음으로 돌아간다(이름도 그렇게 바뀐다).
            const before = await rail.evaluate((element) => element.scrollLeft);
            const atEnd = (await frame.getAttribute('data-at-end')) === 'true';
            await expect(more).toHaveAccessibleName(atEnd ? '처음 기록 탭 보기' : '다음 기록 탭 보기');
            await more.click();
            if (atEnd) await expect.poll(() => rail.evaluate((element) => element.scrollLeft)).toBeLessThan(before);
            else await expect.poll(() => rail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before);

            // ⑯ 상태 표시줄의 크리스탈은 이름 있는 44px 단추이고 에테르 교환소를 연다(닫기는 하나).
            await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCrystalExchangeScenario?.(80));
            const crystal = page.getByTestId('status-crystal');
            await expectTouchTarget(crystal);
            await expect(crystal).toHaveAccessibleName(/크리스탈 80개/);
            await crystal.click();
            const exchange = page.getByTestId('premium-shop');
            await expect(exchange).toBeVisible();
            const exchangeClose = page.getByTestId('premium-shop-close');
            await expect(exchangeClose).toHaveAccessibleName('에테르 교환소 닫기');
            await exchangeClose.click();
            await expect(exchange).toHaveCount(0);
        } finally {
            await context.close();
        }
    });
}
