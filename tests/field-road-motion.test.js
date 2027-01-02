// 2026-12-25 걷는 모습(소유자 요청 "자연스러운 무빙 등이 없잖아 / 지도에서도 한칸씩 움직여야지", STEP_WALK_ENCOUNTER_PLAN §9) — 주인공의 자리 · 발 · 화면이
// 한 시계에서 나온다. 2026-12-26(FREE_WALK_PLAN §3 "한칸씩이 아니라 자연스럽게") 모퉁이를 둥글게 돌고 떠날 때 · 설 때만 빠르기가 오르내린다. 이 파일은
// (1) 이어 걷는 동안 모퉁이에서도 빠르기가 같고 자리가 끊기지 않으며 (2) 떠날 때 · 설 때만 부드럽고 (3) 한 칸에 한 걸음, 다음 칸은 반대 발이며 (4) 화면은
// 주인공보다 많이 움직이지 않고 어느 길 칸에 서도 주인공이 보이며 (5) 되돌리는 화면은 지나치지 않는 것을 잡는다. 어디로 걷는지는 field-steer-contract가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { generateFieldRoad, getFieldRoadCameraX, getFieldRoadFocusX } from '../src/systems/fieldRoad.ts';
import {
    NO_DRIFT, ROAD_CORNER_SAVING_TILES, ROAD_STAND_FRAME, advanceRoadWalk, getRoadEaseMs, getRoadStride, getRoadTilePoint, getRoadWalkPoint, isRoadDriftSettled, pushRoadWalk,
    settleRoadDrift, standRoadWalk,
} from '../src/systems/fieldRoadMotion.ts';
import { getWalkableFieldTiles } from '../src/systems/fieldTileWalk.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const STEP = BALANCE.FIELD_ROAD_STEP_MS;
const ROAD = { width: 10, height: 10 };
const maps = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => [0, 1].map((i) => {
    const layout = generateFieldNodeMap(loc, deriveSeed(23, 'road-motion', loc, i), MAPS[loc].level, MAPS[loc].exits ?? [], 'plain');
    return { layout, road: generateFieldRoad(layout), name: `${loc}/${i}` };
}));

/** 칸들을 한꺼번에 이어 붙인 걷기 */
const pushAll = (walk, tiles, ms) => tiles.reduce((current, tile) => pushRoadWalk(current, { tile, ms }), walk);
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('이어 걷는 동안 빠르기가 같다 — 모퉁이도 둥글게, 같은 빠르기로 돌고 떠날 때 · 설 때만 오르내린다', () => {
    // 위 · 위 · 오른쪽 · 위 · 왼쪽 · 왼쪽 · 위 — 곧은 길과 잇따른 모퉁이
    const tiles = [12, 22, 23, 33, 32, 31, 41];
    for (const ms of [STEP, BALANCE.FIELD_ROAD_AUTO_STEP_MS, BALANCE.FIELD_ROAD_AUTO_RUN_STEP_MS]) {
        const ease = getRoadEaseMs(ms);
        let walk = pushAll(standRoadWalk(2), tiles, ms);
        let clock = 0;
        let travelled = 0;
        let cruising = 0;
        let last = 0;
        while (walk.queue.length > 0) {
            const from = getRoadWalkPoint(ROAD, walk);
            walk = advanceRoadWalk(walk, 1);
            const moved = gap(from, getRoadWalkPoint(ROAD, walk));
            clock += 1;
            travelled += moved;
            const rest = walk.queue.length;
            if (clock > ease && (rest > 1 || (rest === 1 && (1 - walk.progress) * ms > ease / 2 + 2))) {
                assert.ok(Math.abs(moved - 1 / ms) < 0.06 / ms, `${ms}ms ${clock}: 빠르기 ${moved * ms}`);
                cruising += 1;
            } else {
                assert.ok(moved <= 1.06 / ms, `${ms}ms ${clock}: 떠날 때 · 설 때 튀었다 ${moved * ms}`);
                if (clock <= ease) assert.ok(moved >= last - 1e-9, '떠날 때는 점점 빨라진다');
            }
            last = moved;
        }
        const corners = 4;
        assert.ok(cruising > ms * 4, `이어 걸은 표본 ${cruising}`);
        assert.ok(Math.abs(travelled - (tiles.length - corners * ROAD_CORNER_SAVING_TILES)) < 0.05, `걸은 길 ${travelled}`);
        assert.ok(clock < ms * (tiles.length - corners * ROAD_CORNER_SAVING_TILES) + ease * 1.7, `${ms}ms: ${clock}ms에 닿았다`);
        assert.deepEqual(walk, standRoadWalk(41, tiles.length));
    }
});

test('그림을 어떻게 나눠도 같은 길을 지난다 — 느린 화면에서 모퉁이를 가로지르지 않는다', () => {
    const start = pushAll(standRoadWalk(2), [12, 22, 23, 33], STEP);
    for (const at of [40, 160, 290, 410, 560, 640]) {
        const whole = getRoadWalkPoint(ROAD, advanceRoadWalk(start, at));
        for (const frame of [1000 / 120, 1000 / 60, 1000 / 30]) {
            let walk = start;
            for (let left = at; left > 1e-9; left -= frame) walk = advanceRoadWalk(walk, Math.min(frame, left));
            assert.ok(gap(whole, getRoadWalkPoint(ROAD, walk)) < 0.03, `${at}ms, ${frame}ms 그림`);
        }
    }
    assert.deepEqual(getRoadWalkPoint(ROAD, standRoadWalk(33)), getRoadTilePoint(ROAD, 33));
    assert.deepEqual(advanceRoadWalk(standRoadWalk(5), 500), standRoadWalk(5), '서 있으면 시간이 가도 그대로다');
});

test('늦게 안 모퉁이는 한가운데를 거쳐 꺾는다 — 갈 쪽을 언제 알아도 자리가 튀지 않는다', () => {
    for (const late of [0, 40, 80, 120, 160, 200]) {
        for (const turn of [23, 32, 21, 12]) {
            let walk = advanceRoadWalk(pushAll(standRoadWalk(2), [12, 22], STEP), STEP + late);
            if (walk.queue.length === 0) continue;
            const before = getRoadWalkPoint(ROAD, walk);
            walk = pushRoadWalk(walk, { tile: turn, ms: STEP });
            assert.ok(gap(before, getRoadWalkPoint(ROAD, walk)) < 1e-9, `${late}ms 뒤 ${turn}: 이어 붙이는 순간 튀었다`);
            while (walk.queue.length > 0) {
                const from = getRoadWalkPoint(ROAD, walk);
                walk = advanceRoadWalk(walk, 1);
                assert.ok(gap(from, getRoadWalkPoint(ROAD, walk)) <= 1.1 / STEP + 0.02, `${late}ms 뒤 ${turn}: 한 그림에 튀었다`);
            }
            assert.equal(walk.from, turn);
        }
    }
});

test('한 칸에 한 걸음이고 다음 칸은 반대 발이다 — 빨리 걸으면 두 칸에 한 걸음이라 발이 떨리지 않는다', () => {
    /** 첫 칸의 그만큼을 걸었을 때의 걸음 */
    const strideAt = (walk, share) => {
        let current = walk;
        while (current.queue.length > 0 && current.progress < share) current = advanceRoadWalk(current, 1);
        return getRoadStride(current);
    };
    const LONG = [[0, 0], [1, 1], [2, 2], [3, 3]];
    for (const [ms, strides] of [[STEP, [[0, 1], [2, 3], [0, 1], [2, 3]]], [BALANCE.FIELD_ROAD_AUTO_STEP_MS, LONG], [BALANCE.FIELD_ROAD_AUTO_RUN_STEP_MS, LONG]]) {
        let walk = standRoadWalk(2);
        const feet = [];
        for (const tile of [12, 22, 32, 42]) {
            assert.equal(getRoadStride(walk).frame, ROAD_STAND_FRAME, '칸에 서면 두 발을 모은다');
            const going = pushRoadWalk(walk, { tile, ms });
            feet.push([strideAt(going, 0.1).frame, strideAt(going, 0.9).frame]);
            walk = advanceRoadWalk(going, ms * 2);
        }
        assert.deepEqual(feet, strides, `${ms}ms`);
    }
    const lifts = Array.from({ length: 20 }, (_, i) => strideAt(pushRoadWalk(standRoadWalk(2), { tile: 12, ms: STEP }), i / 20).lift);
    assert.deepEqual([lifts[0], Math.max(...lifts)], [0, BALANCE.FIELD_ROAD_LIFT_PX], '한 걸음에 한 번 솟는다');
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
                for (const tile of getWalkableFieldTiles(road)) {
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
