import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { Moon, ShoppingBag } from 'lucide-react';

import ControlPanel from '../src/components/ControlPanel.tsx';
import TownStage from '../src/components/town/TownStage.tsx';
import TownFacilityBadges from '../src/components/town/TownFacilityBadges.tsx';
import { TownFacilitySlotContext } from '../src/components/town/townFacilitySlot.ts';
import { getTownFacilityPlacement } from '../src/utils/townActionPresentation.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { MSG } from '../src/data/messages.ts';
import { CONSTANTS } from '../src/data/constants.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

/**
 * 2026-12 살아 있는 마을(컨셉 E) — 마을 시설은 마을 무대 위의 배지 줄이다. 무대가 없거나 접혔으면 조작판의 접히는 묶음이다.
 *   배지는 조작판의 시설 단추(`ControlButton`)를 그대로 그린다 — 같은 testid · 이름 · 동작 · 비활성.
 *   portal은 서버 렌더가 그리지 못하므로 자리 규칙은 `getTownFacilityPlacement`로, 실제 portal은 e2e(town-facilities-design)로 잰다.
 */

const town = () => makePlayerFixture({ name: '용사', loc: CONSTANTS.START_LOCATION, level: 1 });

const noopActions = new Proxy({}, { get: () => () => {} });

const renderTownControl = () => renderStatic(createElement(ControlPanel, {
    gameState: GS.IDLE,
    player: town(),
    enemy: null,
    actions: noopActions,
    setGameState: () => {},
    shopItems: [],
    grave: null,
    isAiThinking: false,
    currentEvent: null,
    stats: null,
    onOpenArchiveConsole: () => {},
    onOpenMirror: () => {},
}));

const countTestId = (html, testId) => html.split(`data-testid="${testId}"`).length - 1;

test('자리 규칙: 시설의 입구는 언제나 한 곳이다 — 보이는 무대면 배지, 아니면 접히는 묶음, 안전지대 밖이면 없음', () => {
    assert.equal(getTownFacilityPlacement(true, true, 6), 'stage');
    assert.equal(getTownFacilityPlacement(true, false, 6), 'drawer', '무대가 없거나 접혔으면 묶음이 대신한다');
    assert.equal(getTownFacilityPlacement(false, true, 6), 'none', '안전지대 밖에는 시설이 없다');
    assert.equal(getTownFacilityPlacement(false, false, 6), 'none');
    assert.equal(getTownFacilityPlacement(true, true, 0), 'none', '시설이 없으면 빈 배지 줄을 그리지 않는다');
});

test('배지는 시설 단추 그대로다 — testid · 이름 · 비활성 · 추천 표시', () => {
    let clicked = 0;
    const buttons = [
        { key: 'rest', testId: 'control-rest', icon: Moon, label: MSG.TOWN_FACILITY_LABELS.rest, onClick: () => { clicked += 1; } },
        { key: 'market', testId: 'control-market', icon: ShoppingBag, label: '상점(긴 이름)', mobileLabel: MSG.TOWN_FACILITY_LABELS.market, onClick: () => {}, disabled: true },
    ];
    const html = renderStatic(createElement(TownFacilityBadges, { buttons, recommendedKey: 'rest' }));

    assert.equal(countTestId(html, 'control-rest'), 1);
    assert.equal(countTestId(html, 'control-market'), 1);
    assert.equal((html.match(/<button type="button"/g) ?? []).length, 2, '모든 배지는 누르는 단추다');
    assert.match(html, /data-testid="control-rest"[^>]*class="ae-town-badge is-recommended"/, '추천 시설은 표시된다');
    assert.match(html, /data-testid="control-market"[^>]*disabled=""/, '비활성 시설은 눌리지 않는다');
    assert.doesNotMatch(html, /data-testid="control-rest"[^>]*disabled=""/);
    assert.match(html, new RegExp(`<span class="ae-town-badge-label">${MSG.TOWN_FACILITY_LABELS.market}</span>`), '좁은 이름(mobileLabel)을 쓴다');
    assert.match(html, new RegExp(`<span class="ae-town-badge-label">${MSG.TOWN_FACILITY_LABELS.rest}</span>`));
    assert.match(html, /<span aria-hidden="true" class="ae-town-badge-icon">/, '아이콘은 낭독하지 않는다(이름이 낭독된다)');
    assert.equal(clicked, 0);
});

test('마을 무대는 배지 자리를 연다 — 자리를 받는 통로가 있을 때만, 이름 있는 묶음으로', () => {
    const player = town();
    const withSlot = renderStatic(createElement(
        TownFacilitySlotContext.Provider,
        { value: { slot: null, setSlot: () => {} } },
        createElement(TownStage, { player }),
    ));
    assert.equal(countTestId(withSlot, 'town-stage-facilities'), 1);
    assert.match(withSlot, new RegExp(`role="group" aria-label="${MSG.TOWN_FACILITIES_TITLE}" data-testid="town-stage-facilities"`));

    const withoutSlot = renderStatic(createElement(TownStage, { player }));
    assert.equal(countTestId(withoutSlot, 'town-stage-facilities'), 0, '데스크톱처럼 통로가 없는 배치에서는 자리를 열지 않는다');
});

test('무대 자리가 없으면 조작판이 접히는 묶음을 그린다 — 시설은 빠짐없이 그 안에 있다', () => {
    const html = renderTownControl();
    assert.equal(countTestId(html, 'control-town-facilities'), 1);
    const drawer = html.slice(html.indexOf('data-testid="control-town-facilities"'));
    for (const testId of ['control-rest', 'control-market', 'control-class', 'control-craft', 'control-mirror', 'control-crystal-exchange']) {
        assert.ok(drawer.includes(`data-testid="${testId}"`), `${testId}가 묶음 안에 있다`);
    }
    assert.equal(countTestId(html, 'town-stage-facilities'), 0);
});
