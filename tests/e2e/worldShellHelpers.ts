import { expect, type Page } from '@playwright/test';
import './classicScreen';

/** 넓은 지도 화면의 두 화면(길 지도 `world-shell.spec.ts` · 걷는 마을 `world-town.spec.ts`)이 같은 자로 잰다 */

/** 지도 위에 뜬 것 가운데 눈에 보이는 조각 — 비어 있는 자리(누르기가 지나간다)는 세지 않는다 */
export const PIECES = [
    '[data-testid="world-hud-portrait"]', '.ae-world-bars', '.ae-world-pill', '.ae-world-chip', '[data-testid="log-sheet-open"]',
    '[data-world-command]', '[data-world-context]', '.ae-field-log-strip.is-world .ae-quick-slot:not(.is-empty)', '[data-testid="field-summit-card"]',
    '[data-testid="world-route-sheet"]', '[data-testid="world-facility-sheet"]', '.ae-world-bottom .ae-town-story-card', '[data-testid="world-town-hint"]',
].join(', ');

export const setShell = async (page: Page, on: boolean) => {
    await page.evaluate((value) => { window.__keepWorldShell = value; window.__AETHERIA_TEST_API__?.setWorldShellEnabled?.(value); }, on);
    await expect(page.getByTestId('world-shell')).toHaveCount(on ? 1 : 0);
};
/** 이 이름표의 그림(주인공)과 겹친 조각 — 부르는 쪽이 움직임이 멈춘 뒤에 잰다 */
export const readOverlapsWith = (page: Page, testId: string) => page.evaluate(({ selector, hero: heroId }) => {
    const hero = document.querySelector(`[data-testid="${heroId}"]`)!.getBoundingClientRect();
    return Array.from(document.querySelectorAll<HTMLElement>(selector)).flatMap((piece) => {
        const rect = piece.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return [];
        const x = Math.min(hero.right, rect.right) - Math.max(hero.left, rect.left);
        const y = Math.min(hero.bottom, rect.bottom) - Math.max(hero.top, rect.top);
        return x > 1 && y > 1 ? [`${piece.dataset.testid ?? piece.className} ${Math.round(x)}×${Math.round(y)}`] : [];
    });
}, { selector: PIECES, hero: testId });
/** 서로 겹친 조각 — 담는 것과 담긴 것은 세지 않는다 */
export const readPieceOverlaps = (page: Page) => page.evaluate((selector) => {
    const pieces = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((piece) => piece.getBoundingClientRect().width > 0);
    return pieces.flatMap((a, i) => pieces.slice(i + 1).flatMap((b) => {
        if (a.contains(b) || b.contains(a)) return [];
        const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
        const x = Math.min(p.right, q.right) - Math.max(p.left, q.left);
        const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        return x > 1 && y > 1 ? [`${a.dataset.testid ?? a.className} ↔ ${b.dataset.testid ?? b.className}`] : [];
    }));
}, PIECES);
/** 44px보다 작은 단추(지도 노드 제외)와 11px보다 작은 글자, 화면 밖으로 나간 조각 */
export const readFaults = (page: Page, selector: string) => page.evaluate((pieces) => {
    const shell = document.querySelector('[data-testid="world-stage-column"]')!;
    const shown = (element: Element) => { const rect = element.getBoundingClientRect(); return rect.width > 1 && rect.height > 1; };
    const small = Array.from(shell.querySelectorAll('button')).filter((button) => shown(button) && !button.dataset.nodeId).flatMap((button) => {
        const { width, height } = button.getBoundingClientRect();
        return width < 43.5 || height < 43.5 ? [`${button.dataset.testid} ${Math.round(width)}×${Math.round(height)}`] : [];
    });
    const tiny = Array.from(shell.querySelectorAll('*')).filter((element) => (
        shown(element) && Array.from(element.childNodes).some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())
    )).flatMap((element) => (parseFloat(getComputedStyle(element).fontSize) < 11 ? [element.textContent ?? ''] : []));
    const outside = Array.from(document.querySelectorAll<HTMLElement>(pieces)).filter(shown).flatMap((piece) => {
        const rect = piece.getBoundingClientRect();
        return rect.left < -0.5 || rect.right > innerWidth + 0.5 || rect.top < -0.5 || rect.bottom > innerHeight + 0.5 ? [piece.dataset.testid ?? piece.className] : [];
    });
    return { small, tiny, outside, overflowX: document.documentElement.scrollWidth - innerWidth };
}, selector);
export const CLEAN = { small: [], tiny: [], outside: [], overflowX: 0 };
