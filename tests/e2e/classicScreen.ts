import type { Page } from '@playwright/test';

declare global {
    interface Window {
        /** 넓은 지도 화면을 보는 스펙이 세운다 — 옛 화면으로 되돌리지 않는다 */
        __keepWorldShell?: boolean;
    }
}

/**
 * 2026-12 넓은 지도 화면(ONE_WORLD_PLAN §6)은 기본으로 켜진다. 옛 화면(기록 띠 · 조작판 · 데스크톱 세 칸)을 재는 스펙은 이것을 부르고 시작한다 —
 * 새 화면이 서는 순간 설정에서 끈다. 다시 불러와도(reload) 그대로 이어진다. 옛 화면을 지울 때 이 파일과 부르는 곳을 함께 지운다.
 */
export const stayOnClassicScreen = (page: Page) => page.addInitScript(() => {
    const isWorld = () => document.querySelector('[data-testid="world-shell"], [data-testid="desktop-world"], .ae-world-combat, .ae-hero-screen');
    window.setInterval(() => {
        if (!window.__keepWorldShell && isWorld()) window.__AETHERIA_TEST_API__?.setWorldShellEnabled?.(false);
    }, 20);
});
