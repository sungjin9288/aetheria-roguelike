// 2026-12-26 길 지도의 입력(FREE_WALK_PLAN §3, 소유자 요청 "유저가 어딜 눌러서 이동시키던 전부 이동할 수 있도록") — 누르기 · 누르고 있기 · 조이스틱이 고르는 칸들.
// 이 파일은 (1) 누르면 떼고 나서도 그 자리까지 걷는다 (2) 누르고 있으면 손가락을 따라가되 가만히 있는 손가락 밑에서 오가지 않는다 (3) 조이스틱은 미는 동안
// 이어 걷고, 떼면 서며, 짧게 튕기면 한 칸이다 (4) 막히면 한 번만 부딪히고 미는 쪽이 바뀌면 다시 걷는다 (5) 대기 상태가 아니면(이동 고르기 · 전투 · 사건 …)
// 걷지 않는다를 실제 지도에서 잡는다. 손가락 · 키의 배선은 e2e `field-road.spec.ts`가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { findNearestFieldTile, getFieldTileNode, getWalkableFieldTiles, getWalkableNeighbors } from '../src/systems/fieldTileWalk.ts';
import { createFollowDriver, createStickDriver, createTapDriver } from '../src/systems/fieldWalkDrivers.ts';
import { getFieldWalkGate } from '../src/utils/fieldWalkGate.ts';
import { createSeededRandom, deriveSeed } from '../src/utils/seededRandom.ts';

const maps = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => [0, 1].map((i) => {
    const layout = generateFieldNodeMap(loc, deriveSeed(41, 'drivers', loc, i), MAPS[loc].level, MAPS[loc].exits ?? [], 'plain');
    const road = generateFieldRoad(layout);
    return { layout, road, map: { road, layout, visited: [layout.entrance] }, name: `${loc}/${i}` };
}));
const noop = () => undefined;
const pointOf = (road, tile) => ({ x: (tile % road.width) + 0.5, y: road.height - 0.5 - Math.floor(tile / road.width) });

/** 몰아 걷기 — 갈 칸이 없거나 다 왔을 때까지 밟는 칸들 */
const ride = (road, driver, from, { limit = 500, onStep = noop } = {}) => {
    const tiles = [from];
    for (let i = 0; i < limit; i += 1) {
        const next = driver.next(tiles.at(-1), false);
        if (next === null || next === 'done') return { tiles, end: next };
        assert.ok(getWalkableNeighbors(road, tiles.at(-1)).includes(next), `이웃 길 칸이 아니다 ${tiles.at(-1)} → ${next}`);
        tiles.push(next);
        onStep(next);
    }
    return { tiles, end: 'limit' };
};

test('누르기: 어디를 눌러도 가장 가까운 길 칸까지 끝까지 걷고 거기서 끝난다', () => {
    let taps = 0;
    for (const { road, map, name } of maps) {
        const random = createSeededRandom(deriveSeed(3, 'tap', name));
        const walkable = [...getWalkableFieldTiles(road)];
        for (let i = 0; i < 40; i += 1) {
            const from = walkable[Math.floor(random() * walkable.length)];
            const goal = findNearestFieldTile(road, { x: random() * road.width, y: random() * road.height });
            const { tiles, end } = ride(road, createTapDriver(() => map, goal, noop), from);
            assert.deepEqual([tiles.at(-1), end], [goal, 'done'], `${name} ${from} → ${goal}`);
            taps += 1;
        }
    }
    assert.ok(taps > 3_000);
});

test('누르고 있기: 가만히 있는 손가락을 따라가 서고, 두 칸 사이를 오가지 않는다 — 화면이 주인공을 따라 굴러가도', () => {
    let stood = 0;
    for (const { road, map, name } of maps) {
        const random = createSeededRandom(deriveSeed(3, 'follow', name));
        const walkable = [...getWalkableFieldTiles(road)];
        for (let i = 0; i < 40; i += 1) {
            const from = walkable[Math.floor(random() * walkable.length)];
            // 손가락은 화면의 한 자리다 — 화면이 주인공에 붙어 가므로 지도에서는 주인공과 같은 만큼 움직인다
            const offset = { x: (random() - 0.5) * 8, y: (random() - 0.5) * 12 };
            let at = from;
            const goals = [];
            const driver = createFollowDriver(() => map, () => {
                const hero = pointOf(road, at);
                return findNearestFieldTile(road, { x: hero.x + offset.x, y: hero.y + offset.y });
            }, (goal) => goals.push(goal), noop);
            const { tiles, end } = ride(road, driver, from, { onStep: (tile) => { at = tile; } });
            assert.equal(end, null, `${name} ${from}: 끝나지 않는다 ${tiles.slice(-12)}`);
            assert.equal(driver.next(tiles.at(-1), false), null, '선 뒤에는 그대로 서 있다');
            assert.equal(new Set(goals).size, goals.length, `${name} ${from}: 같은 목적지를 다시 잡았다`);
            stood += 1;
        }
    }
    assert.ok(stood > 3_000);
});

test('누르고 있기: 화면이 노드마다 다른 곳을 비춰 손가락 밑의 칸이 번갈아 바뀌어도 오가지 않는다', () => {
    const { road, map, layout } = maps[0];
    const [entrance, up] = [layout.entrance, layout.nodes[layout.entrance].next[0]].map((id) => road.nodeTiles[id]);
    let at = entrance;
    const driver = createFollowDriver(() => map, () => (at === entrance ? up : entrance), noop, noop);
    const { tiles, end } = ride(road, driver, entrance, { onStep: (tile) => { at = tile; } });
    assert.deepEqual([tiles.at(-1), end], [up, null]);
    assert.equal(new Set(tiles).size, tiles.length);
});

test('누르고 있기: 손가락을 옮기면 가던 길에서 바로 목적지가 바뀐다', () => {
    const { road, map, layout } = maps[0];
    let finger = road.nodeTiles[layout.summit];
    const goals = [];
    const driver = createFollowDriver(() => map, () => finger, (goal) => goals.push(goal), noop);
    const start = road.nodeTiles[layout.entrance];
    let tile = start;
    for (let i = 0; i < 4; i += 1) tile = driver.next(tile, false);
    finger = start;
    driver.moved();
    const { tiles } = ride(road, driver, tile);
    assert.equal(tiles.at(-1), start);
    assert.equal(tiles.length, 5, '온 길을 그대로 되돌아간다');
    assert.deepEqual(goals, [road.nodeTiles[layout.summit], start]);
});

test('조이스틱: 위로 밀고 있으면 꼭대기까지 이어 걷고, 떼면 그 자리에서 끝난다', () => {
    for (const { road, layout, name } of maps) {
        const bumps = [];
        const driver = createStickDriver(() => road, (direction) => bumps.push(direction), noop);
        driver.aim({ x: 0, y: -1 });
        const { tiles, end } = ride(road, driver, road.nodeTiles[layout.entrance]);
        assert.ok(tiles.some((tile) => getFieldTileNode(road, tile) === layout.summit), name);
        assert.deepEqual([end, bumps], [null, ['up']], '꼭대기에서 한 번 부딪히고 기다린다');
        assert.equal(driver.next(tiles.at(-1), false), null);
        assert.deepEqual(bumps, ['up'], '밀고 있는 동안 다시 부딪히지 않는다');
        driver.aim({ x: 0, y: 1 });
        assert.equal(typeof driver.next(tiles.at(-1), false), 'number', '뒤로 밀면 다시 걷는다');
        assert.equal(driver.letGo(), true, '걸은 뒤에 떼면 곧바로 놓는다');
        assert.equal(driver.next(tiles.at(-1), false), 'done');
    }
});

test('조이스틱: 짧게 튕기면 한 칸이고, 한가운데로 돌아오면 서며, 걷는 도중에는 부딪히지 않는다', () => {
    const { road, layout } = maps[0];
    const entrance = road.nodeTiles[layout.entrance];
    const bumps = [];
    const make = () => createStickDriver(() => road, (direction) => bumps.push(direction), noop);
    const flick = make();
    flick.aim({ x: 0, y: -1 });
    assert.equal(flick.letGo(), false, '아직 한 칸도 못 걸었다');
    assert.deepEqual(ride(road, flick, entrance).tiles.length, 2);

    const centre = make();
    centre.aim({ x: 0, y: -1 });
    const first = centre.next(entrance, false);
    centre.aim(null);
    assert.equal(centre.next(first, false), null);
    assert.equal(make().letGo(), true, '민 적이 없으면 곧바로 놓는다');

    const blocked = make();
    blocked.aim({ x: 0, y: 1 });
    const bottom = ride(road, blocked, entrance).tiles.at(-1);
    bumps.length = 0;
    const rolling = make();
    rolling.aim({ x: 0, y: 1 });
    assert.equal(rolling.next(bottom, true), null);
    assert.deepEqual(bumps, [], '앞 칸을 걷는 중이다');
    assert.equal(rolling.next(bottom, false), null);
    assert.deepEqual(bumps, ['down']);
});

test('걷기는 대기 상태에서만이다 — 이동 고르기에서는 지도가 뒤에 남아도 받지 않고, 조우를 넘기는 동안은 걷지 않되 누르던 입력은 이어진다', () => {
    const clear = { postCombatResult: null, pendingRelics: null, currentEvent: null };
    const open = { hasMap: true, pending: false, looping: false, blocked: false };
    for (const gameState of Object.values(GS)) {
        const gate = getFieldWalkGate({ ...clear, gameState }, open);
        const idle = gameState === GS.IDLE;
        assert.deepEqual(gate, { idle, canWalk: idle, interrupted: !idle }, gameState);
    }
    const idle = { ...clear, gameState: GS.IDLE };
    for (const key of Object.keys(clear)) assert.equal(getFieldWalkGate({ ...idle, [key]: {} }, open).interrupted, true, key);
    for (const key of ['looping', 'blocked']) assert.deepEqual(getFieldWalkGate(idle, { ...open, [key]: true }), { idle: true, canWalk: false, interrupted: true }, key);
    assert.equal(getFieldWalkGate(idle, { ...open, hasMap: false }).canWalk, false);
    assert.deepEqual(getFieldWalkGate(idle, { ...open, pending: true }), { idle: true, canWalk: false, interrupted: false });
});
