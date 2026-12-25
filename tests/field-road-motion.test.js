// 2026-12-25 걷는 모습(소유자 요청 "자연스러운 무빙 등이 없잖아 / 지도에서도 한칸씩 움직여야지", STEP_WALK_ENCOUNTER_PLAN §9) — 주인공의 자리 · 발 · 화면이
// 한 시계에서 나온다. 이 파일은 (1) 같은 빠르기로 끊김 없이 걷고 (2) 한 칸에 한 걸음, 다음 칸은 반대 발이며 (3) 주인공이 서면 땅도 서고, 화면은 주인공보다
// 많이 움직이지 않으며 (4) 되돌리는 화면은 지나치지 않고 (5) 누르고 있으면 길을 따라 돌되 되돌아가지 않는 것을 실제 지도 전수로 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { generateFieldRoad, getFieldRoadCameraX, getFieldRoadFocusX } from '../src/systems/fieldRoad.ts';
import {
    NO_DRIFT, ROAD_STAND_FRAME, advanceRoadWalk, getRoadStride, getRoadTilePoint, getRoadWalkPoint, getRoadWalkRemainingMs, isRoadDriftSettled, pushRoadWalk,
    settleRoadDrift, standRoadWalk,
} from '../src/systems/fieldRoadMotion.ts';
import {
    FIELD_WALK_DIRECTIONS, getHeldFieldDirection, getOpenFieldDirections, getWalkableFieldTiles, isOppositeFieldDirection, stepFieldTile,
} from '../src/systems/fieldTileWalk.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const STEP = BALANCE.FIELD_ROAD_STEP_MS;
const ROAD = { width: 10, height: 10 };
const maps = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => [0, 1].map((i) => {
    const layout = generateFieldNodeMap(loc, deriveSeed(23, 'road-motion', loc, i), MAPS[loc].level, MAPS[loc].exits ?? [], 'plain');
    return { layout, road: generateFieldRoad(layout), name: `${loc}/${i}` };
}));

test('같은 빠르기로 걷는다 — 그림을 어떻게 나눠도 같은 자리이고, 칸이 이어지면 칸 사이에서 멈칫하지 않는다', () => {
    const path = [12, 22, 23, 33].map((tile) => ({ tile, ms: STEP }));
    const start = pushRoadWalk(standRoadWalk(2), path);
    const total = STEP * path.length;
    const travelled = (walk) => walk.steps + walk.progress;
    for (const frame of [1000 / 120, 1000 / 60, 1000 / 30, 47]) {
        let walk = start;
        let clock = 0;
        while (walk.queue.length > 0) {
            const before = travelled(walk);
            walk = advanceRoadWalk(walk, frame);
            clock += frame;
            if (clock < total) assert.ok(Math.abs(travelled(walk) - before - frame / STEP) < 1e-9, `${frame}ms 그림: ${clock}ms에 걸은 거리`);
        }
        assert.ok(clock >= total && clock - total < frame, `${frame}ms 그림: ${clock}ms에 닿았다`);
        assert.deepEqual([walk.from, walk.steps, walk.progress], [33, 4, 0]);
    }
    assert.equal(getRoadWalkRemainingMs(advanceRoadWalk(start, STEP * 1.5)), STEP * 2.5);
    const half = getRoadWalkPoint(ROAD, advanceRoadWalk(start, STEP * 0.5));
    assert.deepEqual(half, { x: 2.5, y: 9 }, '첫 칸의 절반(위로 가면 화면에서는 y가 준다)');
    assert.deepEqual(getRoadWalkPoint(ROAD, standRoadWalk(33)), getRoadTilePoint(ROAD, 33));
    assert.deepEqual(advanceRoadWalk(standRoadWalk(5), 500), standRoadWalk(5), '서 있으면 시간이 가도 그대로다');
});

test('한 칸에 한 걸음이고 다음 칸은 반대 발이다 — 끊어 걸어도, 빨리 걸어도 같다', () => {
    const strideOf = (walk, share, ms) => getRoadStride(advanceRoadWalk(walk, ms * share)).frame;
    for (const ms of [STEP, BALANCE.FIELD_ROAD_AUTO_STEP_MS, BALANCE.FIELD_ROAD_AUTO_RUN_STEP_MS]) {
        let walk = standRoadWalk(2);
        const feet = [];
        for (const tile of [12, 22, 32, 42]) {
            assert.equal(getRoadStride(walk).frame, ROAD_STAND_FRAME, '칸에 서면 두 발을 모은다');
            const going = pushRoadWalk(walk, [{ tile, ms }]);
            feet.push([strideOf(going, 0.1, ms), strideOf(going, 0.9, ms)]);
            walk = advanceRoadWalk(going, ms);
        }
        assert.deepEqual(feet, [[0, 1], [2, 3], [0, 1], [2, 3]], `${ms}ms`);
    }
    const lifts = Array.from({ length: 21 }, (_, i) => getRoadStride(advanceRoadWalk(pushRoadWalk(standRoadWalk(2), [{ tile: 12, ms: STEP }]), (STEP * i) / 20)).lift);
    assert.deepEqual([lifts[0], lifts.at(-1), Math.max(...lifts)], [0, 0, BALANCE.FIELD_ROAD_LIFT_PX], '한 걸음에 한 번 솟았다 내려온다');
});

test('화면은 주인공보다 많이 움직이지 않는다 — 노드에서 고른 자리에 머물다 가장자리에서만 함께 가고, 주인공은 늘 화면 안이다', () => {
    let stayed = 0;
    let followed = 0;
    for (const view of [375, 390, 430].map((px) => px / 48)) {
        for (const { layout, road, name } of maps) {
            for (const node of layout.nodes.filter(({ next }) => next.length > 0)) {
                const anchor = (road.nodeTiles[node.id] % road.width) + 0.5;
                const focus = getFieldRoadFocusX(road, road.nodeTiles[node.id], node.next, view);
                const cameraAt = (x) => getFieldRoadCameraX(road, focus, anchor, x, view);
                assert.ok(Math.abs(cameraAt(anchor) - focus) < 1e-9, `${name} ${node.id}: 노드에 서면 고른 자리 그대로다`);
                for (const tile of getWalkableFieldTiles(road, layout, node.id)) {
                    const x = (tile % road.width) + 0.5;
                    const at = cameraAt(x);
                    assert.ok(Math.abs(x - at) <= view / 2 - 0.5 + 1e-9, `${name} ${node.id} 칸 ${tile}: 주인공이 화면 안이다`);
                    for (const side of [-0.1, 0.1]) {
                        const moved = Math.abs(cameraAt(x + side) - at);
                        assert.ok(moved <= 0.1 + 1e-9, `${name} ${node.id}: 화면이 주인공보다 ${moved} 더 갔다`);
                        if (moved < 1e-9) stayed += 1;
                        else followed += 1;
                    }
                }
            }
        }
    }
    assert.ok(stayed > 10_000 && followed > 1_000, `머문 표본 ${stayed} · 따라간 표본 ${followed}`);
});

test('어긋난 화면은 지나치지 않고 되돌아온다 — 천천히 떠나고, 걷는 도중에 목표가 바뀌어도 빠르기가 끊기지 않는다', () => {
    for (const from of [101, -60, 7]) {
        let drift = { at: from, speed: 0 };
        let last = Math.abs(from);
        let peak = 0;
        let ms = 0;
        while (!isRoadDriftSettled(drift, 0)) {
            const next = settleRoadDrift(drift, 0, 1000 / 60);
            assert.ok(Math.sign(next.at) === Math.sign(from) || next.at === 0, `${from}: 지나쳤다 ${next.at}`);
            assert.ok(Math.abs(next.at) <= last + 1e-9, `${from}: 되돌아가다 멀어졌다`);
            peak = Math.max(peak, last - Math.abs(next.at));
            last = Math.abs(next.at);
            drift = next;
            ms += 1000 / 60;
        }
        assert.ok(ms < 900, `${from}: ${ms}ms`);
        assert.ok(Math.abs(from) - Math.abs(settleRoadDrift({ at: from, speed: 0 }, 0, 1000 / 60).at) < peak, `${from}: 첫 그림이 가장 빠르지 않다`);
    }
    assert.deepEqual(settleRoadDrift(NO_DRIFT, 0, 16), NO_DRIFT);
    const mid = settleRoadDrift({ at: 80, speed: 0 }, 0, 100);
    const turned = settleRoadDrift(mid, 40, 1);
    assert.ok(Math.abs((turned.at - mid.at) - mid.speed) < 0.05, '목표가 바뀐 바로 다음 1ms도 같은 빠르기다');
});

test('누르고 있으면 길을 따라 돈다 — 열린 쪽이면 그쪽, 하나로 꺾이면 꺾고, 갈래가 둘이거나 막다르면 누른 쪽(막힘)이며 되돌아가지 않는다', () => {
    assert.equal(getHeldFieldDirection('up', null, ['left']), 'up', '첫 걸음은 누른 쪽이다 — 막힌 쪽을 눌렀는데 옆으로 걷지 않는다');
    assert.equal(getHeldFieldDirection('up', 'up', ['up', 'left', 'right']), 'up');
    assert.equal(getHeldFieldDirection('up', 'up', ['down', 'left']), 'left', '하나로 꺾인다');
    assert.equal(getHeldFieldDirection('up', 'left', ['left', 'right']), 'left', '꺾인 길을 계속 간다');
    assert.equal(getHeldFieldDirection('up', 'up', ['down', 'left', 'right']), 'up', '갈래가 둘이면 플레이어가 고른다');
    assert.equal(getHeldFieldDirection('right', 'up', ['down', 'left']), 'right', '누른 쪽의 반대로는 가지 않는다');
    let turned = 0;
    let climbed = 0;
    for (const { layout, road, name } of maps) {
        for (const node of layout.nodes.filter(({ next }) => next.length > 0)) {
            for (const held of FIELD_WALK_DIRECTIONS) {
                let tile = road.nodeTiles[node.id];
                let last = null;
                const seen = new Set([tile]);
                for (let i = 0; i < 80; i += 1) {
                    const direction = getHeldFieldDirection(held, last, getOpenFieldDirections(road, layout, node.id, tile));
                    const step = stepFieldTile(road, layout, node.id, tile, direction);
                    if (step.kind === 'blocked') break;
                    assert.ok(last === null || !isOppositeFieldDirection(last, direction), `${name} ${node.id} ${held}: 되돌아갔다`);
                    assert.ok(!seen.has(step.tile), `${name} ${node.id} ${held}: 같은 칸을 맴돈다`);
                    if (direction !== held) turned += 1;
                    seen.add(step.tile);
                    tile = step.tile;
                    last = direction;
                    if (step.arrived !== null) { if (held === 'up') climbed += 1; break; }
                }
            }
        }
    }
    assert.ok(turned > 200, `꺾인 표본 ${turned}`);
    assert.ok(climbed > 100, `위를 누르고만 있어도 다음 노드에 닿는 표본 ${climbed}`);
});
