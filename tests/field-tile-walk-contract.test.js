// 2026-12 한 칸 걷기(STEP_WALK_ENCOUNTER_PLAN §2, 소유자 요청 "맵에서 한칸씩 움직여야하고") — 길 지도에서 입력 하나는 한 칸이고, 판정은 노드 지도
// 그대로다(다음 노드의 칸을 밟는 순간 `AT.FIELD_STEP`). 이 파일은 (1) 걸을 수 있는 칸 = 이어진 오솔길의 합집합 (2) 어떤 칸 걸음으로도 이어지지 않은
// 노드에 닿을 수 없음 (3) 모든 다음 노드에 한 칸씩 닿음 (4) 누른 자리 → 방향 (5) 도착은 한 번만 알림을
// 노드 지도 지역 전부 × 씨앗 × 성격에서 잡는다. 오라클은 `edgeRoutes`(길 격자)와 노드 그래프이고, 판정 함수를 다시 쓰지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { fieldRoadEdgeKey, generateFieldRoad } from '../src/systems/fieldRoad.ts';
import {
    FIELD_WALK_DIRECTIONS,
    getFieldTileDirection,
    getFieldTileWalkKey,
    getFieldWalkDirection,
    getNeighborFieldTile,
    getOpenFieldDirections,
    getWalkableFieldTiles,
    planFieldTilePath,
    settleFieldArrival,
    startFieldTileWalk,
    stepFieldTile,
    walkFieldTile,
} from '../src/systems/fieldTileWalk.ts';
import { isAssistivePointer } from '../src/components/field/useFieldRoadInput.ts';
import { resolveFieldWalkKey, resolveGlobalShortcut } from '../src/utils/keyboardShortcuts.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const TRAITS = ['plain', 'elite', 'chest', 'event', 'quiet'];
const SEEDS_PER_REGION = 3;

/** 노드 지도 지역 전부 × 성격 × 씨앗의 실제 지도 */
const allMaps = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => TRAITS.flatMap((trait) => Array.from({ length: SEEDS_PER_REGION }, (_, i) => {
    const layout = generateFieldNodeMap(loc, deriveSeed(11, 'tile-walk', loc, trait, i), MAPS[loc].level, MAPS[loc].exits ?? [], trait);
    return { layout, road: generateFieldRoad(layout), name: `${loc}/${trait}/${i}` };
})));

const xy = (road, tile) => [tile % road.width, Math.floor(tile / road.width)];
const isNeighbor = (road, a, b) => {
    const [ax, ay] = xy(road, a);
    const [bx, by] = xy(road, b);
    return Math.abs(ax - bx) + Math.abs(ay - by) === 1;
};
const routesFrom = (road, layout, pos) => layout.nodes[pos].next.map((next) => road.edgeRoutes[fieldRoadEdgeKey(pos, next)]);

test('걸을 수 있는 칸은 지금 노드에서 이어진 다음 노드들로 가는 오솔길의 합집합이다(지역 전부 × 성격 × 씨앗)', () => {
    let nodes = 0;
    for (const { layout, road, name } of allMaps) {
        for (const node of layout.nodes) {
            const expected = new Set([road.nodeTiles[node.id], ...routesFrom(road, layout, node.id).flat()]);
            assert.deepEqual([...getWalkableFieldTiles(road, layout, node.id)].sort((a, b) => a - b), [...expected].sort((a, b) => a - b), `${name} ${node.id}`);
            nodes += 1;
        }
    }
    assert.ok(nodes > 10_000, `표본 노드 ${nodes}`);
});

test('어떤 칸 걸음으로도 이어진 바로 위 층 노드가 아닌 노드에 닿을 수 없고, 다음 노드에는 모두 닿는다', () => {
    for (const { layout, road, name } of allMaps) {
        const nodeAt = new Map(road.nodeTiles.map((tile, id) => [tile, id]));
        for (const node of layout.nodes) {
            // 네 방향 걸음만으로 갈 수 있는 칸을 모두 돌며(전수) 밟은 노드를 센다
            const start = road.nodeTiles[node.id];
            const seen = new Set([start]);
            const queue = [start];
            const touched = new Set();
            while (queue.length > 0) {
                const tile = queue.pop();
                for (const direction of FIELD_WALK_DIRECTIONS) {
                    const step = stepFieldTile(road, layout, node.id, tile, direction);
                    if (step.kind === 'blocked') continue;
                    assert.ok(isNeighbor(road, tile, step.tile), `${name} 한 걸음은 이웃 칸이다`);
                    assert.equal(road.tiles[step.tile].kind, 'path', `${name} 나무 · 물을 밟았다`);
                    const id = nodeAt.get(step.tile);
                    assert.equal(step.arrived, id === undefined || id === node.id ? null : id, `${name} 도착 = 그 칸의 노드`);
                    if (id !== undefined && id !== node.id) touched.add(id);
                    if (!seen.has(step.tile)) {
                        seen.add(step.tile);
                        queue.push(step.tile);
                    }
                }
            }
            assert.deepEqual([...touched].sort((a, b) => a - b), [...node.next].sort((a, b) => a - b), `${name} ${node.id}에서 밟을 수 있는 노드`);
        }
    }
});

test('다음 노드까지의 칸 길은 한 칸씩 이어지고, 가는 길에 다른 노드를 밟지 않는다 — 갈림을 되돌아와도 길을 찾는다', () => {
    for (const { layout, road, name } of allMaps) {
        const nodeTiles = new Set(road.nodeTiles);
        for (const node of layout.nodes) {
            const starts = getWalkableFieldTiles(road, layout, node.id);
            for (const next of node.next) {
                for (const from of starts) {
                    // 다른 다음 노드의 칸에는 서 있을 수 없다(밟는 순간 그 노드로 오른다)
                    if (from !== road.nodeTiles[node.id] && nodeTiles.has(from)) continue;
                    const path = planFieldTilePath(road, layout, node.id, from, next);
                    assert.equal(path.at(-1), road.nodeTiles[next], `${name} ${node.id}→${next}`);
                    [from, ...path].slice(1).forEach((tile, i) => {
                        const before = i === 0 ? from : path[i - 1];
                        const direction = getFieldTileDirection(road, before, tile);
                        assert.ok(direction, `${name} 이웃이 아닌 걸음`);
                        const step = stepFieldTile(road, layout, node.id, before, direction);
                        assert.equal(step.kind, 'moved');
                        assert.equal(step.arrived, i === path.length - 1 ? next : null, `${name} 가는 길에 다른 노드를 밟았다`);
                    });
                }
            }
            const unlinked = layout.nodes.find((other) => other.id !== node.id && !node.next.includes(other.id));
            if (unlinked) assert.deepEqual(planFieldTilePath(road, layout, node.id, road.nodeTiles[node.id], unlinked.id), [], `${name} 이어지지 않은 노드`);
        }
    }
});

test('갈 수 있는 이웃 방향 = 걸음이 막히지 않는 방향이고, 지도 끝에서 옆 줄로 넘어가지 않는다', () => {
    for (const { layout, road, name } of allMaps) {
        for (const node of layout.nodes) {
            for (const tile of getWalkableFieldTiles(road, layout, node.id)) {
                const open = getOpenFieldDirections(road, layout, node.id, tile);
                assert.deepEqual(open, FIELD_WALK_DIRECTIONS.filter((direction) => stepFieldTile(road, layout, node.id, tile, direction).kind === 'moved'), name);
            }
        }
    }
    const road = { width: 5, height: 4 };
    assert.equal(getNeighborFieldTile(road, 9, 'right'), null, '오른쪽 끝');
    assert.equal(getNeighborFieldTile(road, 10, 'left'), null, '왼쪽 끝');
    assert.equal(getNeighborFieldTile(road, 2, 'down'), null, '맨 아래');
    assert.equal(getNeighborFieldTile(road, 17, 'up'), null, '맨 위');
    assert.equal(getNeighborFieldTile(road, 7, 'up'), 12, '위는 y + 1이다(입구가 아래)');
});

test('누른 자리 → 방향: 큰 축을 따르고, 막혔을 때만 열린 작은 축이다 — 주인공 칸과 손가락 떨림은 방향이 아니다', () => {
    const all = FIELD_WALK_DIRECTIONS;
    assert.equal(getFieldWalkDirection(0.4, -5, all), 'up', '화면 위쪽(y가 작은 쪽)이 위');
    assert.equal(getFieldWalkDirection(0.4, 5, all), 'down');
    assert.equal(getFieldWalkDirection(-3, 2, all), 'left');
    assert.equal(getFieldWalkDirection(3, 2, all), 'right');
    assert.equal(getFieldWalkDirection(3, -2, ['up', 'left']), 'up', '큰 축이 막혔고 작은 축이 열렸다');
    assert.equal(getFieldWalkDirection(-2, -3, ['left']), 'left');
    assert.equal(getFieldWalkDirection(3, -2, ['down', 'left']), 'right', '둘 다 막혔으면 누른 큰 축 — 그쪽으로 부딪힌다');
    assert.equal(getFieldWalkDirection(BALANCE.FIELD_ROAD_PRESS_MINOR_TILES / 2, -2, ['right']), 'up', '떨림만큼의 작은 축으로는 돌지 않는다');
    const inside = BALANCE.FIELD_ROAD_PRESS_DEAD_TILES * 0.9;
    assert.equal(getFieldWalkDirection(inside, -inside, all), null, '주인공이 선 칸');
});

const forkNode = () => {
    for (const { layout, road } of allMaps) {
        const node = layout.nodes.find((candidate) => candidate.next.length >= 2);
        if (node) return { layout, road, pos: node.id, next: node.next };
    }
    throw new Error('갈림이 있는 지도가 없다');
};

/** `useFieldTileWalk`와 같은 순서로 걸음 · 도착을 부른다 — 이미 정한 도착이 있는 동안의 연타를 섞는다 */
const walkPath = ({ layout, road, pos }, path, { mash = 1, settles = 1, allowed = true } = {}) => {
    let state = startFieldTileWalk(getFieldTileWalkKey(layout, 1, pos), road, pos);
    const reports = [];
    for (const tile of path) {
        const direction = getFieldTileDirection(road, state.tile, tile);
        state = walkFieldTile(road, layout, pos, state, direction).state;
        if (state.arriving === null) continue;
        for (let i = 0; i < mash; i += 1) {
            for (const again of FIELD_WALK_DIRECTIONS) {
                const pressed = walkFieldTile(road, layout, pos, state, again);
                assert.equal(pressed.step.kind, 'waiting', '도착을 알리기 전에는 걷지 않는다');
                assert.equal(pressed.state, state);
            }
        }
        for (let i = 0; i < settles; i += 1) {
            const settled = settleFieldArrival(state, allowed);
            state = settled.state;
            if (settled.arrived !== null) reports.push(settled.arrived);
        }
    }
    return { state, reports };
};

test('도착 보고: 다음 노드의 칸을 밟으면 정확히 한 번 — 연타 · 이중 호출에도 한 번이고, 노드 사이의 칸에서는 0번이다', () => {
    const at = forkNode();
    for (const next of at.next) {
        const path = planFieldTilePath(at.road, at.layout, at.pos, at.road.nodeTiles[at.pos], next);
        assert.deepEqual(walkPath(at, path, { mash: 5, settles: 3 }).reports, [next]);
        assert.deepEqual(walkPath(at, path.slice(0, -1), { mash: 5, settles: 3 }).reports, [], '한 칸 앞에서는 알리지 않는다');
    }
});

test('도착 보고: 걷는 사이 대화상자가 덮었으면 알리지 않고 한 칸 물러난다 — 다시 밟으면 그때 알린다', () => {
    const at = forkNode();
    const [next] = at.next;
    const path = planFieldTilePath(at.road, at.layout, at.pos, at.road.nodeTiles[at.pos], next);
    const covered = walkPath(at, path, { settles: 2, allowed: false });
    assert.deepEqual(covered.reports, []);
    assert.equal(covered.state.tile, path.at(-2), '밟지 않은 칸으로 돌아왔다');
    const again = walkFieldTile(at.road, at.layout, at.pos, covered.state, getFieldTileDirection(at.road, path.at(-2), path.at(-1)));
    assert.equal(settleFieldArrival(again.state, true).arrived, next);
});

test('노드 사이의 칸은 그 지도 · 순번 · 노드의 것이다 — 하나라도 바뀌면 열쇠가 바뀌어 새 노드의 칸에서 선다', () => {
    const { layout, road, pos, next } = forkNode();
    const keys = [
        getFieldTileWalkKey(layout, 1, pos),
        getFieldTileWalkKey(layout, 2, pos),
        getFieldTileWalkKey(layout, 1, next[0]),
        getFieldTileWalkKey({ ...layout, seed: layout.seed + 1 }, 1, pos),
    ];
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(startFieldTileWalk(keys[2], road, next[0]).tile, road.nodeTiles[next[0]]);
});

test('걷는 키: 방향키 · WASD는 자리(code)로 읽고, 대화상자 · 입력 칸 · 조합 중 · 브라우저 단축키에서는 걷지 않는다', () => {
    const on = { modalOpen: false, shortcutsEnabled: true };
    const walk = (input, context = on) => resolveFieldWalkKey({ key: '', ...input }, context)?.direction ?? null;
    assert.deepEqual(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].map((code) => walk({ code, key: code })), ['up', 'down', 'left', 'right']);
    assert.deepEqual(['KeyW', 'KeyS', 'KeyA', 'KeyD'].map((code) => walk({ code, key: 'ㅈ' })), ['up', 'down', 'left', 'right'], '한글 입력 상태');
    assert.equal(walk({ code: 'KeyQ', key: 'q' }), null);
    for (const code of ['ArrowUp', 'KeyW']) {
        assert.equal(walk({ code }, { ...on, modalOpen: true }), null, '대화상자');
        assert.equal(walk({ code, targetTagName: 'input' }), null, '입력 칸');
        assert.equal(walk({ code, targetIsContentEditable: true }), null);
        assert.equal(walk({ code, isComposing: true }), null);
        assert.equal(walk({ code, metaKey: true }), null);
    }
    const off = { ...on, shortcutsEnabled: false };
    assert.equal(walk({ code: 'KeyW' }, off), null, '한 글자 단축키를 껐다');
    assert.equal(walk({ code: 'ArrowUp' }, off), 'up', '방향키는 글자가 아니다');
    // 지도가 없는 화면에서 W는 그대로 빠른 칸이다
    assert.deepEqual(resolveGlobalShortcut({ key: 'w', code: 'KeyW' }, { inCombat: true, modalOpen: false, shortcutsEnabled: true }), { kind: 'quickSlot', index: 1 });
});

test('화면 읽기의 가짜 손가락은 걷기가 아니라 단추의 클릭이다 — 실제 손가락 · 마우스는 걷는다', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
    const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)';
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
    assert.equal(isAssistivePointer({ width: 0, height: 0, pressure: 0, pointerType: 'touch' }, iphone), true, 'VoiceOver');
    assert.equal(isAssistivePointer({ width: 1, height: 1, pressure: 0, pointerType: 'mouse' }, android), true, 'TalkBack');
    assert.equal(isAssistivePointer({ width: 42, height: 42, pressure: 0, pointerType: 'touch' }, iphone), false, '아이폰 손가락(압력을 알리지 않는다)');
    assert.equal(isAssistivePointer({ width: 24, height: 24, pressure: 1, pointerType: 'touch' }, android), false, '안드로이드 손가락');
    assert.equal(isAssistivePointer({ width: 1, height: 1, pressure: 0.5, pointerType: 'mouse' }, mac), false, '마우스');
    assert.equal(isAssistivePointer({ width: 1, height: 1, pressure: 0, pointerType: 'mouse' }, mac), false, '압력을 알리지 않는 데스크톱 마우스');
});
