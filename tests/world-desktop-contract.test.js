// 2026-12 데스크톱의 넓은 지도 화면(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.10) — 휴대폰과 같은 세계 화면이 창의 왼쪽을 쓰고 영웅 화면이 오른쪽에 늘 서 있다.
// 여는 조건(대기 · 이동 중, 고를 것 없음)은 휴대폰의 모험 기록과 같다. 실제 자리 · 크기 · 글쇠는 e2e `world-desktop.spec.ts`가 잰다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import Dashboard from '../src/components/Dashboard.tsx';
import DesktopHeroPanel from '../src/components/app/desktop/DesktopHeroPanel.tsx';
import DesktopWorldFrame from '../src/components/app/desktop/DesktopWorldFrame.tsx';
import { MSG } from '../src/data/messages.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const noop = () => undefined;
const player = makePlayerFixture({ name: '큰 창의 사람', loc: '고요한 숲', level: 12, hp: 80, maxHp: 120, settings: { worldShell: true } });
const engine = { player, grave: null, sideTab: 'inventory', actions: { openArchive: () => true, setSideTab: noop }, quickSlots: [], syncStatus: 'idle', gameState: 'idle', isAiThinking: false };
const panelProps = { engine, fullStats: null, mobileConsoleMode: 'log', setMobileConsoleMode: noop };
const renderPanel = (archiveAvailable) => renderStatic(createElement(DesktopHeroPanel, { ...panelProps, archiveAvailable }));
const renderFrame = (active, bleed = true) => renderStatic(createElement(DesktopWorldFrame, { ...panelProps, active, bleed, archiveAvailable: true }, createElement('p', null, '세계')));

test('틀: 휴대폰이면 자식만 그리고, 데스크톱이면 세계 옆에 칸을 하나 둔다', () => {
    assert.equal(renderFrame(false), '<p>세계</p>');
    const html = renderFrame(true);
    assert.match(html, /data-testid="desktop-world"/u);
    assert.match(html, /ae-desktop-world-view"><p>세계<\/p>/u);
    assert.match(html, /ae-desktop-hero/u);
    assert.match(renderFrame(true, false), /ae-desktop-world-view is-framed/u);
});

test('잠금: 고르거나 싸우는 동안에는 주인공 무대만 남고 이유를 말하며, 탭이 없다', () => {
    const locked = renderPanel(false);
    assert.match(locked, /data-archive-available="false"/u);
    assert.match(locked, /data-testid="hero-stage"/u);
    assert.ok(locked.includes(MSG.SHELL_DESKTOP_ARCHIVE_LOCKED_BODY));
    assert.doesNotMatch(locked, /hero-group-/u);
    const open = renderPanel(true);
    assert.match(open, /data-archive-available="true"/u);
    assert.ok(!open.includes(MSG.SHELL_DESKTOP_ARCHIVE_LOCKED_BODY));
});

test('닫기: 늘 서 있는 칸에는 닫는 단추가 없고, 지도를 볼 때만 있다 — 휴대폰은 언제나 있다', () => {
    const closes = (sideTab, onReturnToLog) => /data-testid="mobile-console-return-log"/u.test(renderStatic(createElement(Dashboard, {
        layout: 'hero', player, sideTab, setSideTab: noop, actions: {}, stats: null, quickSlots: [], onReturnToLog,
    })));
    assert.equal(closes('inventory'), false);
    assert.equal(closes('map'), true);
    assert.equal(closes('inventory', noop), true);
    assert.equal(closes('map', noop), true);
});
