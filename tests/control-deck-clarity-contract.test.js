import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import ControlPanel from '../src/components/ControlPanel.tsx';
import MobileGameLayout from '../src/components/app/MobileGameLayout.tsx';
import DesktopGameLayout from '../src/components/app/desktop/DesktopGameLayout.tsx';
import { FieldMapContext } from '../src/components/field/fieldMapContext.ts';
import FieldAutoButton, { FieldAutoLock } from '../src/components/field/FieldAutoButton.tsx';
import RouteTopology from '../src/components/RouteTopology.tsx';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { getFieldAutoLockText } from '../src/utils/fieldAuto.ts';
import { getMapRequiredLevel } from '../src/utils/mapTopology.ts';
import { getRegionSceneArt } from '../src/utils/sceneArt.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

/**
 * 조작판은 한 가지를 한 번만 말한다(2026-12 소유자 요청 "더 깔끔하고 명료하게, CLI 느낌을 벗어나게" — FREE_WALK_PLAN §5 묶음 A).
 * 이동 판의 '잠김' 두 번, 완료 임무의 '보상 대기 · 마을에서 보상 받기 · 마을에서 받기' 세 번, 게시판으로 가는 단추 둘,
 * 늘 떠 있던 자동 탐험 이유 줄을 되돌리지 않는다. 못 하는 이유 · 레벨 · 보상 같은 판단 정보는 남는다.
 */

const count = (text, needle) => text.split(needle).length - 1;
const textOf = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tagOf = (html, testId) => {
    const at = html.indexOf(`data-testid="${testId}"`);
    assert.ok(at >= 0, `${testId}가 그려졌다`);
    return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
};
const elementOf = (html, testId, close = '</button>') => {
    const at = html.indexOf(`data-testid="${testId}"`);
    assert.ok(at >= 0, `${testId}가 그려졌다`);
    return html.slice(html.lastIndexOf('<', at), html.indexOf(close, at) + close.length);
};

const renderControl = (player, gameState = GS.IDLE) => renderStatic(createElement(ControlPanel, {
    gameState, player, enemy: null, actions: new Proxy({}, { get: () => () => {} }), setGameState: () => {},
    shopItems: [], grave: null, isAiThinking: false, currentEvent: null, stats: null, onOpenArchiveConsole: () => {},
}));

test('이동 판: 길마다 지역 그림이 있고, 막힌 길은 자물쇠 표식 하나와 필요한 레벨만 말하며 눌리지 않는다 — 지역 전수', () => {
    let locked = 0;
    let open = 0;
    for (const [loc, map] of Object.entries(DB.MAPS)) {
        if (!map.exits?.length) continue;
        const player = makePlayerFixture({ name: '용사', loc, level: 12 });
        const html = renderControl(player, GS.MOVING);
        for (const exit of map.exits) {
            const target = DB.MAPS[exit];
            const card = elementOf(html, `control-route-option-${exit}`);
            const text = textOf(card);
            assert.ok(card.includes(`src="${getRegionSceneArt(exit).src}"`), `${loc} → ${exit}: 지역의 큰 그림`);
            assert.ok(text.includes(exit), `${loc} → ${exit}: 이름`);
            const required = getMapRequiredLevel(target, 12);
            if (12 < required) {
                assert.match(card, /disabled=""/, `${loc} → ${exit}: 막힌 길은 눌리지 않는다`);
                assert.equal(text, `${exit} 레벨 ${required}`, `${loc} → ${exit}: 이름 · 필요한 레벨뿐이다`);
                assert.equal(count(card, 'data-pixel-icon="lockSmall"'), 1, `${loc} → ${exit}: 자물쇠 하나`);
                assert.match(card, new RegExp(`aria-label="${exit}, ${MSG.ROUTE_MARKER.locked}, 레벨 ${required}"`), '보조 기술에는 잠김을 말한다');
                locked += 1;
            } else {
                assert.doesNotMatch(card, /disabled=""/);
                assert.equal(count(card, 'data-pixel-icon="lockSmall"'), 0);
                open += 1;
            }
        }
    }
    assert.ok(locked > 10 && open > 10, `막힌 길 ${locked} · 열린 길 ${open}`);
});

test('이동 판: 추천한 길의 이유 · 귀환은 한 줄로 남고, 길 잃은 여행이면 이름 · 그림 · 레벨을 어디에도 그리지 않는다', () => {
    const loc = '고요한 숲';
    const open = renderControl(makePlayerFixture({ name: '용사', loc, level: 12 }), GS.MOVING);
    const guide = elementOf(open, 'control-route-guide', '</div>');
    assert.ok(Object.values(MSG.ROUTE_REASON).some((reason) => guide.includes(reason)), textOf(guide));
    assert.ok(guide.includes(MSG.ROUTE_RETURN_LABEL));
    for (const reason of Object.values(MSG.ROUTE_REASON)) assert.ok(reason.length <= 24, `한 줄에 드는 이유: ${reason}`);

    const blind = renderControl(makePlayerFixture({ name: '용사', loc, level: 12, challengeModifiers: ['blindMap'] }), GS.MOVING);
    const visible = textOf(blind);
    for (const exit of DB.MAPS[loc].exits) assert.ok(!visible.includes(exit), `${exit}이 보인다: ${visible}`);
    assert.ok(!/<img/.test(blind) && !/레벨 \d/.test(visible), '그림 · 레벨이 없다');
    assert.ok(visible.includes(MSG.BLIND_MAP_ROUTE_CHOICE(1)));
});

test('지도 탭의 갈림길도 막힌 길을 한 번만 말한다 — 지도에서는 막힌 길도 골라 볼 수 있다', () => {
    const html = renderStatic(createElement(RouteTopology, {
        currentName: '고요한 숲',
        routes: [{ name: '잊혀진 폐허', levelLabel: '레벨 20', badge: MSG.ROUTE_MARKER.locked, isLocked: true }],
        routeTestId: () => 'node',
    }));
    const node = elementOf(html, 'node');
    assert.equal(count(textOf(node), MSG.ROUTE_MARKER.locked), 1);
    assert.ok(textOf(node).includes('레벨 20'));
    assert.doesNotMatch(node, /disabled=""/);
});

const autoControl = ({ lock = null, cost = null, unlocked = false } = {}) => ({
    active: true,
    auto: { resumable: false, left: 5, total: BALANCE.FIELD_AUTO_RUNS_PER_DAY, cost, lock, running: false, canStart: lock === null },
    autoWalk: { unlocked, running: false, canStart: unlocked },
    startAuto: () => {}, stopAuto: () => {}, startAutoWalk: () => {}, stopAutoWalk: () => {},
});

test('잠긴 자동 탐험은 작은 자물쇠 단추다 — 이유는 접혀 있고 보조 기술에는 단추 설명으로 늘 닿는다', () => {
    const cost = { currency: 'gold', amount: 6000 };
    for (const [lock, price] of [['uncleared', null], ['no_runs', null], ['no_gold', cost], ['no_crystal', { currency: 'crystal', amount: 20 }]]) {
        const control = autoControl({ lock, cost: price });
        const html = renderStatic(createElement(FieldAutoLock, { control }));
        const button = tagOf(html, 'field-auto-locked');
        assert.match(button, /aria-expanded="false"/);
        assert.doesNotMatch(button, /disabled/, '이유를 보려면 눌려야 한다');
        assert.match(button, new RegExp(`aria-label="[^"]*${MSG.ROUTE_MARKER.locked}"`));
        const reason = tagOf(html, 'field-auto-lock');
        const reasonId = reason.match(/ id="([^"]+)"/)[1];
        assert.ok(button.includes(`aria-describedby="${reasonId}"`), '단추 설명 = 이유 줄');
        assert.match(reason, /class="sr-only"/, '누르기 전에는 화면에 없다');
        assert.ok(html.includes(getFieldAutoLockText(lock, price)), `${lock}: 이유 글`);
        assert.equal(textOf(elementOf(html, 'field-auto-locked')), '', '단추에는 그림뿐이다');
    }
    assert.equal(renderStatic(createElement(FieldAutoLock, { control: autoControl() })), '', '잠기지 않았으면 그리지 않는다');
});

test('이동을 눌러도 서 있던 무대(마을 · 지도 · 심연)는 그대로다 — 다만 보기만 한다(inert), 갈림길은 무대 밖이라 눌린다', () => {
    const render = (Layout, player, gameState, fieldMap = null) => renderStatic(createElement(
        FieldMapContext.Provider,
        { value: fieldMap },
        createElement(Layout, {
            engine: {
                gameState, player, uid: 'u', grave: null, sideTab: 'inventory', actions: new Proxy({}, { get: () => () => undefined }),
                quickSlots: [], syncStatus: 'idle', isAiThinking: false, logs: [], handleCommand: () => {}, enemy: null, shopItems: [], currentEvent: null,
            },
            fullStats: null, isPanelFocusState: false, mobileArchiveDockVisible: false, handleQuickSlotUse: () => {},
            damageFlash: false, healFlash: false, statusBar: null, banners: null, mobileConsoleMode: 'log', setMobileConsoleMode: () => {},
            onOpenMirror: () => {}, onOpenCrystalExchange: () => {},
        }),
    ));
    const forest = makePlayerFixture({ name: '용사', loc: '고요한 숲', level: 5 });
    forest.fieldMap = createFieldMapState(forest, '고요한 숲');
    const fieldMap = {
        ...autoControl(),
        canWalk: false,
        interrupted: true,
        node: {
            field: forest.fieldMap, layout: getFieldNodeLayout(forest.fieldMap, DB.MAPS['고요한 숲']), road: null, tile: null, target: null,
            seasonActive: false, stepMs: 200, walkTo: () => {}, chooseSummit: () => {}, drive: () => {}, release: () => {},
        },
    };
    const cases = [
        [MobileGameLayout, makePlayerFixture({ name: '용사', loc: '시작의 마을', level: 5 }), 'town-stage', null],
        [MobileGameLayout, forest, 'field-map', fieldMap],
        [MobileGameLayout, makePlayerFixture({ name: '용사', loc: '혼돈의 심연', level: 60 }), 'field-stage', null],
        [DesktopGameLayout, forest, 'field-map', fieldMap],
    ];
    for (const [Layout, player, stage, control] of cases) {
        const label = `${Layout.name} ${player.loc}`;
        const idle = render(Layout, player, GS.IDLE, control);
        const moving = render(Layout, player, GS.MOVING, control);
        const stageOpen = (html) => {
            const at = html.indexOf(`data-testid="${stage}"`);
            assert.ok(at >= 0, `${label}: ${stage}`);
            const slot = html.lastIndexOf('class="ae-field-', at);
            return html.slice(html.lastIndexOf('<', slot), html.indexOf('>', slot) + 1);
        };
        assert.doesNotMatch(stageOpen(idle), /inert/, `${label}: 대기에서는 눌린다`);
        assert.match(stageOpen(moving), / inert=""/, `${label}: 이동 중에는 보기만 한다`);
        assert.ok(moving.includes('data-testid="control-route-board"'), `${label}: 갈림길`);
        assert.ok(moving.indexOf(`data-testid="${stage}"`) < moving.indexOf('data-testid="control-route-board"'), `${label}: 갈림길은 무대 아래`);
    }
});

test('열린 자동 탐험은 횟수 · 값을 말하는 단추이고, 잠겨도 자동 걷기는 넓게 남는다', () => {
    const open = renderStatic(createElement(FieldAutoButton, { control: autoControl({ unlocked: true }) }));
    assert.ok(open.includes('data-testid="field-auto-start"') && textOf(open).includes('5/5'));
    assert.ok(!open.includes('field-auto-lock'));
    const locked = renderStatic(createElement(FieldAutoButton, { control: autoControl({ lock: 'uncleared', unlocked: true }) }));
    assert.ok(locked.includes('data-testid="field-auto-locked"') && locked.includes('data-testid="field-walk-start"'));
    assert.ok(!locked.includes('data-testid="field-auto-start"'));
});

test('원정 중 다 한 임무는 선물 그림과 한 줄이다 — 받을 수 없는 단추를 그리지 않는다', () => {
    const html = renderControl(makePlayerFixture({ name: '용사', loc: '고요한 숲', level: 10, quests: [{ id: 1, progress: 3 }] }));
    const card = elementOf(html, 'control-mission-tracker', '</section>');
    const text = textOf(card);
    assert.match(card, /data-tracker-kind="claimable"/);
    assert.equal(count(card, 'data-pixel-icon="gift"'), 1);
    assert.equal(count(text, '보상'), 1, text);
    assert.ok(text.includes('마을에서 보상 받기') && text.includes('슬라임 소탕'), text);
    assert.doesNotMatch(card, /<button/);
});

test('마을 조작판: 목표 한 줄 · 금빛 주 행동 하나 · 게시판으로 가는 단추 하나, 주 단추가 말한 상태는 되풀이하지 않는다', () => {
    const town = (overrides) => makePlayerFixture({ name: '용사', job: '전사', loc: '시작의 마을', level: 10, gold: 5000, ...overrides });
    const cases = [
        ['진행 중인 임무', town({ quests: [{ id: 1, progress: 0 }] }), 'open_move'],
        ['받을 보상', town({ quests: [{ id: 1, progress: 3 }] }), 'claim_quest'],
        ['임무 없음', town({ quests: [] }), 'open_quest_board'],
    ];
    for (const [label, player, kind] of cases) {
        const subject = { ...player, stats: { ...player.stats, kills: 50, explores: 80 } };
        const html = renderControl(subject);
        assert.ok(html.includes(`data-town-primary-kind="${kind}"`), `${label}: ${kind}`);
        assert.equal(count(html, 'data-variant="primary"'), 1, `${label}: 금빛 하나`);
        assert.equal(count(html, 'data-testid="control-quests"'), 1, `${label}: 게시판 단추 하나`);
        assert.ok(!html.includes('control-edit-expedition-focus'), label);
        const card = elementOf(html, 'control-expedition-prep', '</section>');
        assert.ok(!textOf(card).includes('출발 가능') && !textOf(card).includes('보상 대기'), `${label}: ${textOf(card)}`);
        if (kind === 'claim_quest') {
            assert.equal(count(textOf(card), '보상'), 1, textOf(card));
            assert.ok(textOf(card).includes('슬라임 소탕'), '무엇의 보상인지 말한다');
            assert.equal(count(card, 'data-pixel-icon="gift"'), 1, '보상은 선물 그림이다');
        }
    }
    const tired = town({ quests: [{ id: 1, progress: 0 }], equip: { weapon: null, armor: null, offhand: null } });
    assert.ok(textOf(elementOf(renderControl(tired), 'control-expedition-prep', '</section>')).includes('무기 필요'), '주 단추가 말하지 않는 준비 상태는 남는다');
});

test('지난 원정은 빠른 행동 줄의 낮은 단추다 — 지역 · 전투 · 탐험 · 경험은 단추 이름이 말하고, 길 잃은 여행이면 지역을 가린다', () => {
    const summary = { destination: '고요한 숲', battles: 4, explores: 6, expGained: 185 };
    const render = (challengeModifiers) => renderControl(makePlayerFixture({
        name: '용사', loc: '시작의 마을', level: 3, lastExpeditionSummary: summary, challengeModifiers,
    }));
    const html = render([]);
    const button = elementOf(html, 'control-last-expedition');
    assert.equal(textOf(button), MSG.LAST_EXPEDITION_LABEL);
    assert.ok(button.includes(`${MSG.LAST_EXPEDITION_TITLE('고요한 숲')} — ${MSG.LAST_EXPEDITION_SUMMARY_LINE(4, 6, 185)}`), button);
    assert.match(button, /data-variant="ghost"/);
    assert.ok(html.indexOf('control-town-quick-actions') < html.indexOf('control-last-expedition'), '빠른 행동 줄 안이다');
    assert.ok(!elementOf(render(['blindMap']), 'control-last-expedition').includes('고요한 숲'));
});
