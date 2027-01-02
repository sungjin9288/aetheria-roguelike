// 2026-12-26 길은 모두 걷는다(FREE_WALK_PLAN §2, 소유자 요청 "맵에서 길 모양은 전부 다 갈 수 있어야하는데 멈춰지고") — 길로 그린 칸은 모두 걸을 수 있고,
// 판정은 노드 지도 그대로다(노드의 칸을 밟는 순간 `AT.FIELD_STEP`). 이 파일은 (1) 걸을 수 있는 칸 = 그림이 길로 칠한 칸 전부, 어느 길 칸에서든 이웃 길 칸으로
// 간다 (2) 어떻게 돌아다녀도 노드 걸음은 거부되지 않고 조우 · 상자는 노드마다 한 번이다 (3) 다음 노드까지의 걸음은 다른 노드를 밟지 않는다 (4) 누른 자리까지
// 닿고 닫힌 상자는 비켜 간다 (5) 도착은 밟은 순서대로 한 번씩 알린다를 노드 지도 지역 전부 × 성격 × 씨앗에서 잡는다.
// 오라클은 그림(`paintFieldRoad`가 읽는 바닥 · 길 격자)과 노드 그래프이고, 판정 함수를 다시 쓰지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { createFieldNodeState, resolveFieldNodeStep } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import {
    FIELD_WALK_DIRECTIONS,
    confirmFieldArrival,
    findNearestFieldTile,
    getFieldTileDirection,
    getFieldTileNode,
    getFieldTileWalkKey,
    getNeighborFieldTile,
    getWalkableFieldTiles,
    getWalkableNeighbors,
    isFieldArrivalPending,
    isFieldTileWalkLive,
    planFieldTapPath,
    planFieldTilePath,
    settleFieldArrival,
    startFieldTileWalk,
    walkFieldTile,
} from '../src/systems/fieldTileWalk.ts';
import { isAssistivePointer } from '../src/components/field/useFieldRoadInput.ts';
import { buildFieldRoadTilemap, roadTileToCell } from '../src/utils/fieldRoadScene.ts';
import { resolveFieldWalkKey, resolveGlobalShortcut } from '../src/utils/keyboardShortcuts.ts';
import { createSeededRandom, deriveSeed } from '../src/utils/seededRandom.ts';

const TRAITS = ['plain', 'elite', 'chest', 'event', 'quiet'];
const SEEDS_PER_REGION = 3;

/** 노드 지도 지역 전부 × 성격 × 씨앗의 실제 지도 */
const allMaps = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => TRAITS.flatMap((trait) => Array.from({ length: SEEDS_PER_REGION }, (_, i) => {
    const layout = generateFieldNodeMap(loc, deriveSeed(11, 'tile-walk', loc, trait, i), MAPS[loc].level, MAPS[loc].exits ?? [], trait);
    return { layout, road: generateFieldRoad(layout), name: `${loc}/${trait}/${i}` };
})));
const plainMaps = allMaps.filter(({ name }) => name.includes('/plain/'));

const xy = (road, tile) => [tile % road.width, Math.floor(tile / road.width)];
const isNeighbor = (road, a, b) => {
    const [ax, ay] = xy(road, a);
    const [bx, by] = xy(road, b);
    return Math.abs(ax - bx) + Math.abs(ay - by) === 1;
};
const loud = () => false;

test('걸을 수 있는 칸은 그림이 길로 칠한 칸 전부다 — 모든 노드의 길 · 마당이 들어 있고, 나무 · 물 위는 걷지 않는다', () => {
    let tiles = 0;
    for (const { layout, road, name } of allMaps) {
        const walkable = getWalkableFieldTiles(road);
        const { ground, props } = buildFieldRoadTilemap(road);
        const painted = Array.from({ length: road.width * road.height }, (_, tile) => tile)
            .filter((tile) => !['grass', 'water'].includes(ground[roadTileToCell(road, tile)]));
        assert.deepEqual([...walkable].sort((a, b) => a - b), painted, `${name} 길로 보이는 칸 = 걷는 칸`);
        for (const node of layout.nodes) {
            assert.ok(walkable.has(road.nodeTiles[node.id]), `${name} 노드 ${node.id}`);
            assert.equal(getFieldTileNode(road, road.nodeTiles[node.id]), node.id);
        }
        for (const [key, route] of Object.entries(road.edgeRoutes)) assert.ok(route.every((tile) => walkable.has(tile)), `${name} 오솔길 ${key}`);
        for (const prop of props.filter(({ kind }) => kind !== 'gate')) {
            assert.ok(!walkable.has(roadTileToCell(road, prop.row * road.width + prop.col)), `${name} ${prop.kind} 위를 걷는다`);
        }
        tiles += walkable.size;
    }
    assert.ok(tiles > 50_000, `표본 칸 ${tiles}`);
});

test('어느 길 칸에서든 이웃 길 칸으로 갈 수 있고, 입구에서 모든 길 칸에 닿는다 — 벽처럼 막히는 길이 없다', () => {
    let steps = 0;
    for (const { layout, road, name } of allMaps) {
        const walkable = getWalkableFieldTiles(road);
        const start = startFieldTileWalk('k', road, layout.entrance);
        const seen = new Set([start.tile]);
        const queue = [start.tile];
        while (queue.length > 0) {
            const tile = queue.pop();
            for (const direction of FIELD_WALK_DIRECTIONS) {
                const to = getNeighborFieldTile(road, tile, direction);
                const moved = walkFieldTile(road, { ...start, tile, from: tile }, to ?? -1, () => true);
                if (to === null || !walkable.has(to)) {
                    assert.equal(moved.tile, tile, `${name} 길이 아닌 칸으로 걸었다`);
                    continue;
                }
                assert.equal(moved.tile, to, `${name} ${tile} → ${to} 막혔다`);
                steps += 1;
                if (!seen.has(to)) { seen.add(to); queue.push(to); }
            }
        }
        assert.equal(seen.size, walkable.size, `${name} 닿지 못하는 길 칸`);
    }
    assert.ok(steps > 100_000, `표본 걸음 ${steps}`);
    const road = { width: 5, height: 4 };
    assert.equal(getNeighborFieldTile(road, 9, 'right'), null, '오른쪽 끝');
    assert.equal(getNeighborFieldTile(road, 10, 'left'), null, '왼쪽 끝');
    assert.equal(getNeighborFieldTile(road, 2, 'down'), null, '맨 아래');
    assert.equal(getNeighborFieldTile(road, 17, 'up'), null, '맨 위');
    assert.equal(getNeighborFieldTile(road, 7, 'up'), 12, '위는 y + 1이다(입구가 아래)');
});

test('어떻게 돌아다녀도 노드 걸음은 거부되지 않고, 조우 · 상자는 노드마다 한 번이다', () => {
    let revisits = 0;
    let visits = 0;
    for (const { layout, road, name } of plainMaps) {
        const random = createSeededRandom(deriveSeed(5, 'wander', name));
        let field = createFieldNodeState({ loc: layout.loc, seq: 1, seed: layout.seed });
        let walk = startFieldTileWalk('k', road, field.pos);
        const happened = new Set();
        for (let i = 0; i < 2_000; i += 1) {
            // 위로 조금 더 자주 — 아래 · 옆 갈래도 고르게 돌아다닌다
            const options = getWalkableNeighbors(road, walk.tile);
            const up = options.find((tile) => tile > walk.tile + 1);
            walk = walkFieldTile(road, walk, up !== undefined && random() < 0.25 ? up : options[Math.floor(random() * options.length)], loud);
            const settled = settleFieldArrival(walk, true);
            walk = confirmFieldArrival(settled.state, settled.state.pos);
            if (settled.arrived === null) continue;
            const known = field.visited.includes(settled.arrived);
            const { state, outcome } = resolveFieldNodeStep(field, layout, settled.arrived);
            assert.notEqual(outcome.kind, 'blocked', `${name} 걸어서 닿은 노드 ${settled.arrived}(${layout.nodes[settled.arrived].row}층)를 거부했다`);
            if (outcome.kind === 'encounter' || outcome.kind === 'chest') {
                assert.ok(!happened.has(settled.arrived), `${name} 노드 ${settled.arrived}의 ${outcome.kind}가 다시 일어났다`);
                happened.add(settled.arrived);
            }
            if (known) {
                revisits += 1;
                assert.equal(outcome.kind, layout.nodes[settled.arrived].kind === 'summit' ? 'summit' : 'moved');
                assert.deepEqual({ ...state, pos: 0 }, { ...field, pos: 0 }, `${name} 다시 밟으면 자리만 바뀐다`);
            } else visits += 1;
            field = { ...state, pending: null };
        }
        assert.equal(field.openedChests.length, field.visited.filter((id) => layout.nodes[id].kind === 'chest').length);
    }
    assert.ok(revisits > 2_000 && visits > 500, `다시 밟은 표본 ${revisits} · 처음 밟은 표본 ${visits}`);
});

test('다음 노드까지의 칸 길은 한 칸씩 이어지고 다른 노드를 밟지 않는다 — 그 노드에서 걸어온 어느 칸에서든 있다', () => {
    let planned = 0;
    for (const { layout, road, name } of allMaps) {
        for (const node of layout.nodes) {
            // 그 노드에서 다른 노드를 밟지 않고 갈 수 있는 칸 전부
            const starts = new Set([road.nodeTiles[node.id]]);
            for (const tile of starts) {
                for (const to of getWalkableNeighbors(road, tile)) if ([null, node.id].includes(getFieldTileNode(road, to))) starts.add(to);
            }
            for (const next of node.next) {
                for (const from of starts) {
                    const path = planFieldTilePath(road, node.id, from, next);
                    assert.equal(path.at(-1), road.nodeTiles[next], `${name} ${node.id}→${next} (${from}에서)`);
                    [from, ...path].slice(1).forEach((tile, i) => assert.ok(isNeighbor(road, i === 0 ? from : path[i - 1], tile), `${name} 이웃이 아닌 걸음`));
                    assert.ok(path.slice(0, -1).every((tile) => [null, node.id, next].includes(getFieldTileNode(road, tile))), `${name} 가는 길에 다른 노드를 밟았다`);
                    planned += 1;
                }
            }
        }
    }
    assert.ok(planned > 50_000, `표본 길 ${planned}`);
});

/** 독립 오라클 — 닫힌 상자 칸을 막고 닿을 수 있는가 */
const canReachWithoutChests = (road, layout, visited, from, goal) => {
    const seen = new Set([from]);
    for (const tile of seen) {
        for (const to of getWalkableNeighbors(road, tile)) {
            const node = getFieldTileNode(road, to);
            if (to === goal) return true;
            if (node === null || layout.nodes[node].kind !== 'chest' || visited.includes(node)) seen.add(to);
        }
    }
    return false;
};

test('누른 자리: 가장 가까운 길 칸까지 닿고, 목적지가 아닌 닫힌 상자는 비켜 간다 — 비켜 갈 길이 없을 때만 밟는다', () => {
    let avoided = 0;
    let forced = 0;
    for (const { layout, road, name } of allMaps.filter(({ name: id }) => id.includes('/chest/') || id.includes('/plain/0'))) {
        const walkable = [...getWalkableFieldTiles(road)];
        const random = createSeededRandom(deriveSeed(7, 'tap', name));
        for (let i = 0; i < 60; i += 1) {
            const from = walkable[Math.floor(random() * walkable.length)];
            const point = { x: random() * road.width, y: random() * road.height };
            const goal = findNearestFieldTile(road, point);
            const distance = (tile) => Math.hypot((tile % road.width) + 0.5 - point.x, road.height - 0.5 - Math.floor(tile / road.width) - point.y);
            assert.ok(Math.abs(distance(goal) - Math.min(...walkable.map(distance))) < 1e-9, `${name} 가장 가까운 길 칸`);
            const visited = [layout.entrance];
            const path = planFieldTapPath(road, layout, visited, from, goal);
            if (from === goal) { assert.deepEqual(path, []); continue; }
            assert.equal(path.at(-1), goal, `${name} ${from} → ${goal} 닿지 못했다`);
            path.forEach((tile, at) => assert.ok(isNeighbor(road, at === 0 ? from : path[at - 1], tile), `${name} 이웃이 아닌 걸음`));
            assert.equal(new Set(path).size, path.length, `${name} 같은 칸을 두 번 밟는다`);
            const chests = path.slice(0, -1).filter((tile) => getFieldTileNode(road, tile) !== null && layout.nodes[getFieldTileNode(road, tile)].kind === 'chest');
            const free = canReachWithoutChests(road, layout, visited, from, goal);
            assert.equal(chests.length === 0, free, `${name} ${from} → ${goal}: 밟은 상자 ${chests.length}, 비켜 갈 길 ${free}`);
            if (free) avoided += 1;
            else forced += 1;
            // 연 상자(밟은 노드)는 비켜 가지 않는다 — 가장 짧은 길이다
            const all = layout.nodes.map((node) => node.id);
            assert.ok(planFieldTapPath(road, layout, all, from, goal).length <= path.length, `${name} 연 상자를 비켜 갔다`);
        }
    }
    assert.ok(avoided > 3_000 && forced > 20, `비켜 간 표본 ${avoided} · 밟은 표본 ${forced}`);
});

/** 한 노드에서 두 층 위까지 이어진 자리 */
const climbRoute = () => {
    const { layout, road } = plainMaps[0];
    const first = layout.nodes[layout.entrance].next[0];
    const second = layout.nodes[first].next[0];
    const path = [
        ...planFieldTilePath(road, layout.entrance, road.nodeTiles[layout.entrance], first),
        ...planFieldTilePath(road, first, road.nodeTiles[first], second),
    ];
    return { layout, road, first, second, path };
};

test('도착 보고: 밟은 순서대로 한 번씩이다 — 결과를 볼 노드에서는 알릴 때까지 서고, 아무 일이 없는 노드는 지나가며 알린다', () => {
    const { layout, road, first, second, path } = climbRoute();
    let walk = startFieldTileWalk(getFieldTileWalkKey(layout, 1), road, layout.entrance);
    for (const tile of path) walk = walkFieldTile(road, walk, tile, loud);
    assert.equal(walk.tile, road.nodeTiles[first], '첫 노드에서 선다');
    assert.equal(isFieldArrivalPending(walk), true);
    assert.equal(walkFieldTile(road, walk, walk.from, loud), walk, '알리기 전에는 걷지 않는다');
    const settled = settleFieldArrival(walk, true);
    assert.equal(settled.arrived, first);
    assert.equal(settleFieldArrival(settled.state, true).arrived, null, '두 번째는 없다');

    let quiet = startFieldTileWalk(getFieldTileWalkKey(layout, 1), road, layout.entrance);
    for (const tile of path) quiet = walkFieldTile(road, quiet, tile, () => true);
    assert.equal(quiet.tile, road.nodeTiles[second], '기다리지 않고 이어 걷는다');
    const one = settleFieldArrival(quiet, true);
    const two = settleFieldArrival(one.state, true);
    assert.deepEqual([one.arrived, two.arrived, settleFieldArrival(two.state, true).arrived], [first, second, null]);
    // 선 노드의 칸을 떠났다 돌아와도 다시 알리지 않는다
    const back = walkFieldTile(road, walkFieldTile(road, two.state, two.state.from, loud), two.state.tile, loud);
    assert.deepEqual(back.arrivals, []);
});

test('도착 보고: 걷는 사이 대화상자가 덮었으면 알리지 않고 밟기 전 칸으로 물러난다 — 다시 밟으면 그때 알린다', () => {
    const { layout, road, first, path } = climbRoute();
    let walk = startFieldTileWalk('k', road, layout.entrance);
    for (const tile of path) walk = walkFieldTile(road, walk, tile, loud);
    const covered = settleFieldArrival(walk, false);
    assert.equal(covered.arrived, null);
    assert.equal(covered.state.tile, walk.from);
    assert.equal(settleFieldArrival(walkFieldTile(road, covered.state, road.nodeTiles[first], loud), true).arrived, first);
});

test('선 칸은 그 지도 · 순번 · 알린 노드의 것이다 — 세이브를 되돌리면 끝나고, 리듀서가 받기 전에는 앞 노드도 맞다', () => {
    const { layout, road, first } = climbRoute();
    const key = getFieldTileWalkKey(layout, 1);
    assert.equal(new Set([key, getFieldTileWalkKey(layout, 2), getFieldTileWalkKey({ ...layout, seed: layout.seed + 1 }, 1)]).size, 3);
    const { entrance } = layout;
    const told = settleFieldArrival({ ...startFieldTileWalk(key, road, entrance), arrivals: [{ nodeId: first, back: 0, stop: true }] }, true).state;
    assert.equal(isFieldTileWalkLive(told, key, entrance), true, '아직 받기 전');
    assert.equal(isFieldTileWalkLive(told, key, first), true);
    const confirmed = confirmFieldArrival(told, first);
    assert.equal(isFieldTileWalkLive(confirmed, key, entrance), false, '받은 뒤 앞 노드로 되돌아간 지도는 다른 지도다');
    assert.equal(confirmFieldArrival(told, entrance), told);
    assert.equal(isFieldTileWalkLive(confirmed, getFieldTileWalkKey(layout, 2), first), false);
    assert.equal(getFieldTileDirection(road, 0, 2), null, '이웃이 아니면 방향이 없다');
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
