// 2026-12 노드 지도 화면(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §2 · §4 · §7, 작업 단위 4) — 뷰모델 · 렌더 계약.
// 화면은 표시만 한다: 무엇이 보이고(안개) 무엇을 누를 수 있는지(바로 위 · 닿을 수 있는 노드)와 꼭대기 마당의 고르기(출구 잠금 문구 ·
// 열린/닫힌 보스 문 · 다시 오르기)가 리듀서와 같은 판정 함수를 읽는지 잡는다. 실제 걸음 · 고르기 전이는 node-map-game-path-contract가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout, setFieldMapShapeOverride } from '../src/systems/fieldNodeState.ts';
import { canReachFieldNode, planNodeChestRoute } from '../src/systems/fieldNodeWalk.ts';
import { getAreaBossName } from '../src/utils/bossGauge.ts';
import { getMapAccess } from '../src/utils/mapAccess.ts';
import { getFieldNodeViewModel } from '../src/utils/fieldNodeView.ts';
import NodeMapView from '../src/components/field/NodeMapView.tsx';
import { renderStatic, sliceElementByTestId } from './helpers/render.ts';

const LOC = BALANCE.FIELD_MAP_REGIONS[0];
const DOOR_LOC = BALANCE.FIELD_MAP_REGIONS.find((loc) => getAreaBossName(DB.MAPS[loc]) && DB.MAPS[loc].level !== 'infinite');
const OPTIONS = { canWalk: true, seasonActive: false };

/** 노드 단추의 여는 태그(속성) — `sliceElementByTestId`는 안쪽 내용을 돌려주므로 속성은 여기서 읽는다 */
const nodeTag = (html, id) => {
    const match = html.match(new RegExp(`<button[^>]*data-testid="field-node-${id}"[^>]*>`));
    assert.ok(match, `노드 ${id} 단추`);
    return match[0];
};

const withNodeShape = (run) => {
    setFieldMapShapeOverride('node');
    try {
        return run();
    } finally {
        setFieldMapShapeOverride(null);
    }
};

const makePlayer = (loc = LOC, overrides = {}) => withNodeShape(() => {
    const player = {
        ...structuredClone(INITIAL_STATE.player),
        name: '오르는 사람', job: '전사', level: 10, loc, hp: 500, maxHp: 500, mp: 100, maxMp: 100, inv: [],
        ...overrides,
    };
    player.stats = { ...player.stats, firstChestRelic: true, ...(overrides.stats ?? {}) };
    return { ...player, fieldMap: createFieldMapState(player, loc, DB.MAPS[loc]) };
});

const layoutOf = (player) => getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc]);

/** 상자가 가장 많은 길로 꼭대기까지 올라선 지도 */
const climbToSummit = (player) => {
    const layout = layoutOf(player);
    const route = planNodeChestRoute(layout, layout.entrance);
    return {
        ...player,
        fieldMap: { ...player.fieldMap, pos: layout.summit, visited: [layout.entrance, ...route].sort((a, b) => a - b) },
    };
};

test('입구에서: 위치 · 길은 모두 보이고 종류는 지금 층 + 안개 층 수까지만 보인다', () => {
    const player = makePlayer();
    const layout = layoutOf(player);
    const view = getFieldNodeViewModel(player, player.fieldMap, layout, OPTIONS);
    assert.equal(view.nodes.length, layout.nodes.length);
    assert.equal(view.edges.length, layout.nodes.reduce((sum, node) => sum + node.next.length, 0));
    for (const node of view.nodes) {
        const source = layout.nodes[node.id];
        const shown = source.kind === 'entrance' || source.kind === 'summit' || source.row <= BALANCE.FIELD_NODE_FOG_ROWS;
        assert.equal(node.kind, shown ? source.kind : 'fog', `노드 ${node.id}(층 ${source.row})`);
        // 안개 속 노드의 이름은 종류를 새지 않는다
        if (!shown) assert.ok(node.label.includes(MSG.FIELD_NODE_KIND_NAME.fog), node.label);
    }
    assert.ok(view.nodes.some((node) => node.kind === 'fog'), '입구에서 안개 속 노드가 있어야 계약이 공허하지 않다');
});

test('누를 수 있는 노드: 위로 닿을 수 있는 노드뿐이고, 걸을 수 없으면 하나도 없다', () => {
    const player = makePlayer();
    const layout = layoutOf(player);
    const pos = layout.nodes[layout.entrance].next[0];
    const walked = { ...player.fieldMap, pos, visited: [layout.entrance, pos] };
    const view = getFieldNodeViewModel(player, walked, layout, OPTIONS);
    for (const node of view.nodes) {
        const reachable = node.id !== pos && canReachFieldNode(layout, pos, node.id);
        assert.equal(node.tappable, reachable, `노드 ${node.id}`);
        if (node.id === pos) assert.equal(node.state, 'current');
        else if (node.id === layout.entrance) assert.equal(node.state, 'visited');
        else if (layout.nodes[pos].next.includes(node.id)) assert.equal(node.state, 'next');
        else assert.equal(node.state, reachable ? 'ahead' : 'closed');
    }
    assert.ok(view.nodes.some((node) => node.state === 'closed'), '두 번째 층에서 닿을 수 없는 노드가 있어야 계약이 공허하지 않다');
    const blocked = getFieldNodeViewModel(player, walked, layout, { ...OPTIONS, canWalk: false });
    assert.equal(blocked.nodes.filter((node) => node.tappable).length, 0);
    // 지나온 길은 두 끝을 모두 밟은 길이다
    assert.deepEqual(view.edges.filter((edge) => edge.walked), [{ from: layout.entrance, to: pos, walked: true }]);
});

test('꼭대기 마당: 처리할 일이 없을 때만 열리고, 출구 잠금 문구는 이동 규칙과 같다', () => {
    const player = climbToSummit(makePlayer(LOC, { level: 1 }));
    const layout = layoutOf(player);
    const view = getFieldNodeViewModel(player, player.fieldMap, layout, OPTIONS);
    assert.equal(view.summit.open, true);
    assert.equal(view.summit.reclimb, true);
    assert.deepEqual(view.summit.exits.map((exit) => exit.to), layout.exits);
    for (const exit of view.summit.exits) {
        const access = getMapAccess(DB.MAPS, LOC, exit.to, 1, false);
        if (!access.reason) assert.equal(exit.blockedText, null, exit.to);
        else if (access.reason === 'level') assert.equal(exit.blockedText, MSG.MOVE_LEVEL_REQUIRED(access.requiredLevel), exit.to);
        else assert.ok(exit.blockedText, exit.to);
    }
    const pending = { ...player.fieldMap, pending: { kind: 'encounter' } };
    assert.equal(getFieldNodeViewModel(player, pending, layout, OPTIONS).summit.open, false);
    const below = { ...player.fieldMap, pos: layout.entrance };
    assert.equal(getFieldNodeViewModel(player, below, layout, OPTIONS).summit.open, false);
});

test('보스 문: 게이지가 차면 열리고, 차지 않았으면 닫힌 문과 게이지를 보인다', () => {
    assert.ok(DOOR_LOC, '구역 보스가 있는 지도 지역이 있어야 한다');
    const boss = getAreaBossName(DB.MAPS[DOOR_LOC]);
    const full = climbToSummit(makePlayer(DOOR_LOC, { stats: { bossGauge: { [DOOR_LOC]: 1 } } }));
    assert.deepEqual(getFieldNodeViewModel(full, full.fieldMap, layoutOf(full), OPTIONS).summit.door, { state: 'open', bossName: boss });
    const half = climbToSummit(makePlayer(DOOR_LOC, { stats: { bossGauge: { [DOOR_LOC]: 0.5 } } }));
    assert.deepEqual(getFieldNodeViewModel(half, half.fieldMap, layoutOf(half), OPTIONS).summit.door, { state: 'closed', bossName: boss, gaugePct: 50 });
});

test('오늘의 시련: 출구 이름은 "다음 지도"이고 다시 오르기 · 닫힌 문이 없다', () => {
    const player = climbToSummit(makePlayer(DOOR_LOC, { trialRun: { day: '2026-12-03' }, stats: { bossGauge: { [DOOR_LOC]: 0.5 } } }));
    const view = getFieldNodeViewModel(player, player.fieldMap, layoutOf(player), OPTIONS);
    assert.equal(view.summit.reclimb, false);
    assert.equal(view.summit.door.state, 'none');
    for (const exit of view.summit.exits) {
        assert.equal(exit.name, MSG.FIELD_SUMMIT_TRIAL_NEXT);
        assert.equal(exit.blockedText, null);
    }
});

test('렌더: 노드마다 이름 있는 단추 하나, 누를 손이 없으면 모두 꺼지고 마당 카드는 꼭대기에서만', () => {
    const player = makePlayer();
    const layout = layoutOf(player);
    const html = renderStatic(createElement(NodeMapView, { player, field: player.fieldMap, layout, canWalk: true, seasonActive: false }));
    assert.match(html, /data-field-shape="node"/);
    assert.equal((html.match(/data-node-id="/g) || []).length, layout.nodes.length);
    assert.equal((html.match(/<button[^>]*data-node-id="[^"]*"[^>]*disabled=""/g) || []).length, layout.nodes.length);
    for (const node of layout.nodes) {
        assert.match(nodeTag(html, node.id), /aria-label="[^"]+"/, `노드 ${node.id}의 이름`);
    }
    assert.equal(html.includes('data-testid="field-summit-card"'), false);
    // 한글은 MSG에서만 — 안내 한 줄도 MSG 그대로다(누를 손이 없으면 안내도 없다)
    assert.equal(html.includes(MSG.FIELD_NODE_TAP_HINT), false);

    const tappable = renderStatic(createElement(NodeMapView, {
        player, field: player.fieldMap, layout, canWalk: true, seasonActive: false, onNodeTap: () => {}, onSummitChoose: () => {},
    }));
    assert.ok(tappable.includes(MSG.FIELD_NODE_TAP_HINT));
    const nextIds = layout.nodes[layout.entrance].next;
    for (const id of nextIds) {
        assert.equal(nodeTag(tappable, id).includes('disabled'), false, `바로 위 노드 ${id}는 누를 수 있다`);
    }
    // 지금 자리(입구)와 닿을 수 없는 노드는 누를 손이 있어도 꺼져 있다
    assert.ok(nodeTag(tappable, layout.entrance).includes('disabled'));

    const summit = climbToSummit(player);
    const summitHtml = renderStatic(createElement(NodeMapView, {
        player: summit, field: summit.fieldMap, layout, canWalk: true, seasonActive: false, onNodeTap: () => {}, onSummitChoose: () => {},
    }));
    const card = sliceElementByTestId(summitHtml, 'field-summit-card');
    assert.ok(card.includes(MSG.FIELD_SUMMIT_RECLIMB));
    assert.equal((card.match(/data-testid="field-summit-exit"/g) || []).length, layout.exits.length);
});
