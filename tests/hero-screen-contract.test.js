// 2026-12 영웅 화면(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.7) — 넓은 지도 화면에서 모험 기록은 주인공이 선 무대와 다섯 묶음의 탭이다.
// 묶을 뿐 지우지 않는다: 지금 열한 탭이 모두 한 자리씩 있고, 끄면 지금 화면(탭 레일) 그대로다. 실제 화면의 자리 · 크기는 e2e `hero-screen.spec.ts`가 잰다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import Dashboard from '../src/components/Dashboard.tsx';
import { MSG } from '../src/data/messages.ts';
import { CONSTANTS } from '../src/data/constants.ts';
import { HERO_GROUPS, HERO_MAP_TAB, getHeroGroup } from '../src/utils/heroScreen.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const noop = () => undefined;
const player = makePlayerFixture({
    name: '걷는 사람', job: '모험가', loc: '고요한 숲', level: 12, hp: 80, maxHp: 120, mp: 30, maxMp: 40, exp: 5, nextExp: 50, gold: 4321, settings: { worldShell: true },
    equip: { weapon: { id: 'w', name: '녹슨 단검', type: 'weapon', val: 2 }, armor: null, offhand: null },
});
const render = (sideTab, layout, overrides = {}) => renderStatic(createElement(Dashboard, {
    player: { ...player, ...overrides }, sideTab, setSideTab: noop, actions: {}, stats: null, quickSlots: [], onReturnToLog: noop, layout,
}));
const ids = (html, pattern) => [...html.matchAll(new RegExp(`data-testid="(${pattern})"`, 'gu'))].map((match) => match[1]);
const RAIL_TABS = ids(render('inventory', 'sheet'), 'archive-tab-[a-z]+').map((id) => id.replace('archive-tab-', '')).filter((id) => id !== 'rail');

test('지금 탭이 하나도 빠지지 않는다 — 지도는 제 화면이고, 나머지는 한 묶음에만 든다', () => {
    assert.equal(RAIL_TABS.length, 11);
    const grouped = HERO_GROUPS.flatMap(({ tabs }) => tabs);
    assert.deepEqual([...grouped, HERO_MAP_TAB].sort(), [...RAIL_TABS].sort());
    assert.equal(new Set(grouped).size, grouped.length);
    assert.equal(HERO_GROUPS.length, 5);
    assert.equal(getHeroGroup(HERO_MAP_TAB), null);
    for (const { id } of HERO_GROUPS) assert.ok(MSG.HERO_GROUP_LABELS[id], id);
});

test('탭마다: 다섯 묶음이 모두 보이고 그 탭의 묶음이 켜져 있으며, 갈래가 둘 이상이면 그 줄도 보인다', () => {
    for (const tab of RAIL_TABS.filter((id) => id !== HERO_MAP_TAB)) {
        const html = render(tab, 'hero');
        assert.equal(ids(html, 'hero-group-(?:gear|growth|quest|codex|record)').length, HERO_GROUPS.length, tab);
        const group = HERO_GROUPS.find(({ tabs }) => tabs.includes(tab));
        assert.match(html, new RegExp(`data-testid="hero-group-${group.id}" data-active="true"`, 'u'), tab);
        assert.deepEqual(ids(html, 'archive-tab-[a-z]+'), group.tabs.length > 1 ? group.tabs.map((id) => `archive-tab-${id}`) : [], tab);
        assert.equal(ids(html, 'hero-stage').length, 1, tab);
    }
});

test('무대: 이름 · 직업 · 레벨 · 골드 · 세 막대 · 끼운 장비를 한 번씩 말하고, 장비 탭이 같은 인물을 다시 그리지 않는다', () => {
    const html = render('equipment', 'hero');
    for (const text of [player.name, player.job, MSG.SHELL_LEVEL(12), '4321', '80/120', '30/40', '5/50', MSG.HERO_SLOT_ARIA(MSG.HERO_SLOT_WEAPON, '녹슨 단검'), MSG.HERO_SLOT_ARIA(MSG.HERO_SLOT_ARMOR, null)]) {
        assert.ok(html.includes(text), text);
    }
    assert.equal(ids(html, 'equipment-character-preview').length, 0);
    assert.equal(ids(render('equipment', 'sheet'), 'equipment-character-preview').length, 1);
});

test('지도는 무대 · 묶음 없이 세계 지도이고, 길 잃은 여행이면 무대가 어디인지 말하지 않는다', () => {
    const map = render(HERO_MAP_TAB, 'hero');
    assert.equal(ids(map, 'hero-stage').length + ids(map, 'hero-tabs').length, 0);
    assert.ok(map.includes(MSG.WORLD_MAP_ARIA));
    const blind = render('inventory', 'hero', { challengeModifiers: ['blindMap'] });
    assert.ok(CONSTANTS.START_LOCATION);
    assert.ok(!blind.includes('고요한 숲'));
    assert.ok(!blind.includes('ae-hero-stage-scene'));
});

test('오늘의 시련에서는 쓸 수 있는 탭의 묶음만 보인다', () => {
    const html = render('inventory', 'hero', { trialRun: { dayKey: '2026-12-27' } });
    assert.deepEqual(ids(html, 'hero-group-(?:gear|growth|quest|codex|record)'), ['hero-group-gear', 'hero-group-growth']);
});

test('끄면 지금 화면이다 — 탭 레일이고 영웅 화면의 부품이 없다', () => {
    for (const tab of RAIL_TABS) assert.doesNotMatch(render(tab, 'sheet'), /hero-(?:stage|tabs|group)/u, tab);
});
