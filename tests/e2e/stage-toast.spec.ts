import { test, expect, type Page } from '@playwright/test';
import { startE2ERun } from './testHelpers';

/**
 * 2026-12 글 흔적 걷어내기 V1 — 무대 알림층. 얻은 것은
 * 기록 줄이 아니라 무대 위 표식(아이콘 + 종류 + 이름)이 뜨고, 세 폭에서 화면 밖으로 넘치지 않으며 글자는 11px 이상이다.
 * 화면 고도화 2차: 표식은 한 번에 하나이고, 싸우는 동안에는 뜨지 않는다(적 · 생명 막대를 가렸다).
 *
 * 표식은 잠깐 떴다 사라진다 — 뜨는 순간을 페이지 안에서 기록해 놓치지 않는다. 장면은 시드로 만든다(레벨 1의 실제 전투는
 * 첫 승리 전에 쓰러지기도 해서 흔들렸다).
 */
const WIDTHS = [375, 390, 430] as const;

interface SeenToast { kind: string; text: string; left: number; right: number; minFont: number; inCombat: boolean; shown: number }
type ToastWindow = Window & { __seenToasts?: SeenToast[] };

const recordToasts = (page: Page) => page.evaluate(() => {
    const seen: SeenToast[] = [];
    (window as ToastWindow).__seenToasts = seen;
    const known = new WeakSet<Element>();
    const scan = () => {
        const toasts = [...document.querySelectorAll<HTMLElement>('[data-testid="stage-toast"]')];
        for (const toast of toasts) {
            if (known.has(toast)) continue;
            known.add(toast);
            const box = toast.getBoundingClientRect();
            const fonts = [...toast.querySelectorAll('*')]
                .filter((node) => (node.textContent ?? '').trim().length > 0 && node.children.length === 0)
                .map((node) => parseFloat(getComputedStyle(node).fontSize));
            seen.push({
                kind: toast.dataset.stageToast ?? '',
                text: toast.textContent ?? '',
                left: box.left,
                right: box.right,
                minFont: Math.min(...fonts),
                inCombat: document.querySelector('[data-testid="combat-action-attack"]') !== null,
                shown: toasts.length,
            });
        }
    };
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
});

const readToasts = (page: Page) => page.evaluate(() => (window as ToastWindow).__seenToasts ?? []);

for (const width of WIDTHS) {
    test(`업적은 무대 위 표식이고, 싸우는 동안 얻은 칭호는 기다린다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await startE2ERun(page);
        await recordToasts(page);
        const kinds = async () => (await readToasts(page)).map((toast) => toast.kind);

        // 첫 승리 뒤의 마을 — 업적 '첫 번째 피'가 새로 열린다.
        await page.evaluate(() => { window.__AETHERIA_TEST_API__?.seedPostFirstStoryScenario?.(); });
        await expect.poll(kinds, { timeout: 8_000 }).toContain('achievement');
        expect((await readToasts(page)).find((toast) => toast.kind === 'achievement')?.text ?? '').toContain('업적 달성');

        // 정예를 만나는 순간 목격 칭호를 얻지만, 싸우는 동안에는 뜨지 않는다.
        expect(await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedCombatFocusScenario?.(false))).toBe(true);
        await expect(page.getByTestId('combat-action-attack')).toBeVisible({ timeout: 8_000 });
        const titles = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() || '{}').player?.titles ?? []) as string[];
        expect(titles.some((id) => id.startsWith('elite:')), '전제: 목격 칭호를 얻었다').toBe(true);
        await page.waitForTimeout(2_500);
        expect(await kinds()).not.toContain('title');

        for (const toast of await readToasts(page)) {
            expect(toast.left, toast.text).toBeGreaterThanOrEqual(0);
            expect(toast.right, toast.text).toBeLessThanOrEqual(width);
            expect(toast.minFont, toast.text).toBeGreaterThanOrEqual(11);
            expect(toast.inCombat, `${toast.text} — 싸우는 동안에는 뜨지 않는다`).toBe(false);
            expect(toast.shown, '한 번에 하나다(나가는 표식 하나까지)').toBeLessThanOrEqual(2);
        }
    });
}
