// 2026-12-26 조이스틱 걷기(FREE_WALK_PLAN §3, 소유자 요청 "플레이어가 이동을 선택하는 조이스틱 느낌 / 한칸씩이 아니라 자연스럽게") — 민 각도에서 다음 칸을 고른다.
// 노드 지도 지역 전부 × 씨앗 × 24각도에서 (1) 한 걸음은 이웃 길 칸이고, 같은 쪽을 미는 한 온 칸으로 되돌아가거나 맴돌지 않는다 (2) 위로 밀고만 있어도 어느 길 칸에서든
// 꼭대기 마당에 닿는다(살짝 기울여 밀어도) (3) 서는 것은 그쪽으로 길이 없을 때뿐이다 (4) 민 쪽이 열려 있으면 그쪽이고 뒤로 밀면 되돌아간다를 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { NO_STEER_MEMORY, steerFieldTile, toFieldSteerVector } from '../src/systems/fieldSteer.ts';
import { getFieldTileNode, getWalkableFieldTiles, getWalkableNeighbors } from '../src/systems/fieldTileWalk.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const ANGLES = Array.from({ length: 24 }, (_, i) => i * 15);
/** 0도 = 위, 시계 방향 — 화면은 아래가 +다 */
const toVector = (degree) => ({ x: Math.sin((degree * Math.PI) / 180), y: -Math.cos((degree * Math.PI) / 180) });
const maps = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => [0, 1].map((i) => {
    const layout = generateFieldNodeMap(loc, deriveSeed(31, 'steer', loc, i), MAPS[loc].level, MAPS[loc].exits ?? [], 'plain');
    return { layout, road: generateFieldRoad(layout), name: `${loc}/${i}` };
}));
const gain = (road, from, to, { x, y }) => ((to % road.width) - (from % road.width)) * x - (Math.floor(to / road.width) - Math.floor(from / road.width)) * y;

/** 같은 쪽을 계속 밀 때 밟는 칸들 */
const push = (road, from, vector, limit = 400) => {
    const tiles = [from];
    let memory = NO_STEER_MEMORY;
    for (let i = 0; i < limit; i += 1) {
        const step = steerFieldTile(road, tiles.at(-1), vector, memory);
        if (step.next === null) return { tiles, memory: step.memory, ended: true };
        memory = step.memory;
        tiles.push(step.next);
    }
    return { tiles, memory, ended: false };
};

/** 독립 오라클 — 온 칸을 거치지 않고 민 쪽의 정반대로도 걷지 않으며, 민 쪽으로 난 걸음이나 민 쪽으로 나아간 칸에 닿는가 */
const hasWayOn = (road, tile, left, vector) => {
    let front = new Set([tile]);
    const seen = new Set([tile, left]);
    for (let step = 0; step < BALANCE.FIELD_ROAD_STEER_LOOKAHEAD; step += 1) {
        const next = new Set();
        for (const at of front) {
            for (const to of getWalkableNeighbors(road, at)) {
                if (seen.has(to) || gain(road, at, to, vector) <= -BALANCE.FIELD_ROAD_STEER_ALIGN) continue;
                if (gain(road, at, to, vector) >= BALANCE.FIELD_ROAD_STEER_ALIGN || gain(road, tile, to, vector) >= BALANCE.FIELD_ROAD_STEER_GAIN_TILES) return true;
                seen.add(to);
                next.add(to);
            }
        }
        front = next;
    }
    return false;
};

test('같은 쪽을 미는 동안 되돌아가거나 맴돌지 않고, 서는 것은 정말로 그쪽으로 길이 없을 때뿐이다 — 24각도 × 지역 전부 × 길 칸 전부', () => {
    let walks = 0;
    let steps = 0;
    // 지역마다 한 장 — 각도를 촘촘히 재는 대신이다(나머지 시험은 두 장씩)
    for (const { road, name } of maps.filter((_, i) => i % 2 === 0)) {
        for (const from of getWalkableFieldTiles(road)) {
            for (const degree of ANGLES) {
                const { tiles, ended } = push(road, from, toVector(degree));
                assert.ok(ended, `${name} ${from} ${degree}도: 끝나지 않는다`);
                assert.equal(new Set(tiles).size, tiles.length, `${name} ${from} ${degree}도: 같은 칸을 다시 밟았다 ${tiles}`);
                tiles.slice(1).forEach((tile, i) => assert.ok(getWalkableNeighbors(road, tiles[i]).includes(tile), `${name} 이웃 길 칸이 아니다`));
                assert.equal(
                    hasWayOn(road, tiles.at(-1), tiles.length > 1 ? tiles.at(-2) : null, toVector(degree)), false,
                    `${name} ${from} ${degree}도: ${tiles.at(-1)}에서 섰는데 갈 길이 있다`,
                );
                walks += 1;
                steps += tiles.length - 1;
            }
        }
    }
    assert.ok(walks > 100_000 && steps > walks, `밀기 ${walks}번 · ${steps}걸음`);
});

test('위로 밀고만 있어도 어느 길 칸에서든 꼭대기 마당에 닿는다 — 40도까지 기울여도 꺾인 길 · 갈래에서 서지 않는다', () => {
    for (const { layout, road, name } of maps) {
        for (const from of getWalkableFieldTiles(road)) {
            for (const degree of [-40, -20, -3, 0, 3, 20, 40]) {
                const { tiles } = push(road, from, toVector(degree));
                assert.ok(tiles.some((tile) => getFieldTileNode(road, tile) === layout.summit), `${name} ${from} ${degree}도: ${tiles.at(-1)}에서 섰다`);
            }
        }
    }
});

test('아래로 밀면 입구까지 되돌아간다', () => {
    for (const { layout, road, name } of maps) {
        for (const from of getWalkableFieldTiles(road)) {
            const { tiles } = push(road, from, toVector(180));
            assert.ok(Math.floor(tiles.at(-1) / road.width) <= 1, `${name} ${from}: ${tiles.at(-1)}에서 섰다(입구 ${road.nodeTiles[layout.entrance]})`);
        }
    }
});

test('손이 흔들려도(±20도) 앞뒤로 오가지 않고 꼭대기까지 오른다', () => {
    for (const { layout, road, name } of maps) {
        for (const from of getWalkableFieldTiles(road)) {
            const tiles = [from];
            let memory = NO_STEER_MEMORY;
            for (let i = 0; i < 400 && getFieldTileNode(road, tiles.at(-1)) !== layout.summit; i += 1) {
                const step = steerFieldTile(road, tiles.at(-1), toVector(i % 2 === 0 ? -20 : 20), memory);
                assert.notEqual(step.next, null, `${name} ${from}: ${tiles.at(-1)}에서 섰다`);
                assert.notEqual(step.next, tiles.at(-2), `${name} ${from}: ${tiles.slice(-3)}에서 되돌아갔다`);
                memory = step.memory;
                tiles.push(step.next);
            }
            assert.equal(getFieldTileNode(road, tiles.at(-1)), layout.summit, `${name} ${from}`);
        }
    }
});

test('갈림길을 지나친 뒤에 미는 쪽을 바꾸면 되돌아가서라도 그쪽으로 간다 — 앞에 길이 있으면 앞으로 간다', () => {
    let returned = 0;
    for (const { road, name } of maps) {
        for (const from of getWalkableFieldTiles(road)) {
            for (const degree of [0, 90, 180, 270]) {
                const first = steerFieldTile(road, from, toVector(degree), NO_STEER_MEMORY);
                if (first.next === null) continue;
                for (const turn of [degree + 90, degree - 90].map(toVector)) {
                    const step = steerFieldTile(road, first.next, turn, first.memory);
                    // 돌아가던 중이면 떠나온 칸이 곧 민 쪽일 수 있다 — 그때는 뒤로 민 것이다
                    if (gain(road, first.next, from, turn) > 0.5) {
                        assert.equal(step.next, from);
                        continue;
                    }
                    const ahead = hasWayOn(road, first.next, from, turn);
                    if (ahead) assert.notEqual(step.next, from, `${name} ${from} → ${first.next}: 앞에 길이 있는데 되돌아갔다`);
                    else if (hasWayOn(road, first.next, null, turn)) {
                        assert.equal(step.next, from, `${name} ${from} → ${first.next}: 한 칸 뒤에 길이 있는데 섰다`);
                        returned += 1;
                    } else assert.equal(step.next, null);
                }
            }
        }
    }
    assert.ok(returned > 100, `되돌아간 표본 ${returned}`);
});

test('민 쪽이 열려 있으면 그쪽이고, 뒤로 밀면 온 길을 되돌아가며, 민 쪽이 바뀌면 바로 따른다', () => {
    let turned = 0;
    for (const { road, name } of maps) {
        for (const tile of getWalkableFieldTiles(road)) {
            for (const to of getWalkableNeighbors(road, tile)) {
                const straight = [0, 90, 180, 270].map(toVector).find((vector) => gain(road, tile, to, vector) > 0.99);
                assert.equal(steerFieldTile(road, tile, straight, NO_STEER_MEMORY).next, to, `${name} ${tile}: 열린 쪽`);
                // 그 칸으로 간 뒤 반대로 밀면 돌아온다
                const { memory } = steerFieldTile(road, tile, straight, NO_STEER_MEMORY);
                assert.equal(steerFieldTile(road, to, { x: -straight.x, y: -straight.y }, memory).next, tile, `${name} ${to}: 뒤로 밀었다`);
                turned += 1;
            }
        }
    }
    assert.ok(turned > 10_000);
    assert.equal(toFieldSteerVector(3, 4, BALANCE.FIELD_ROAD_STICK_DEAD_PX), null, '고리 한가운데는 미는 쪽이 없다');
    assert.deepEqual(toFieldSteerVector(30, -40, BALANCE.FIELD_ROAD_STICK_DEAD_PX), { x: 0.6, y: -0.8 });
});
