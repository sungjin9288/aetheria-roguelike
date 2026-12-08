// 2026-12 길 필드 시제품(소유자 결정 "C안 숲 시제품", docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 숲길은 노드 지도를 그리는 모양일 뿐이다.
// 이 파일은 (1) 숲길 격자가 노드 그래프를 빠짐없이 · 끊김 없이 옮기는지 (2) 켜지는 조건 (3) 걷는 연출 시간을 실제 지역 데이터 × 씨앗 × 성격으로 잡는다.
// 걷는 규칙 · 판정은 노드 지도 계약(field-node-map-core · node-map-game-path-contract)이 그대로 지킨다 — 숲길은 리듀서를 바꾸지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import {
    fieldRoadEdgeKey,
    generateFieldRoad,
    getFieldRoadRoute,
    getFieldRoadShadowMonster,
    getFieldRoadWalkMs,
    isFieldRoadActive,
} from '../src/systems/fieldRoad.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const FOREST = '고요한 숲';
const TRAITS = ['plain', 'elite', 'chest', 'event', 'quiet'];
const SEEDS = 24;

const forestLayouts = () => TRAITS.flatMap((trait) => Array.from({ length: SEEDS }, (_, i) => {
    const map = MAPS[FOREST];
    return generateFieldNodeMap(FOREST, deriveSeed(7, 'road-test', trait, i), map.level, map.exits ?? [], trait);
}));

const xy = (road, index) => ({ x: index % road.width, y: Math.floor(index / road.width) });

test('숲길: 모든 노드는 서로 다른 길 칸이고, 층 높이의 길 칸은 노드 칸뿐이다', () => {
    for (const layout of forestLayouts()) {
        const road = generateFieldRoad(layout);
        assert.equal(road.tiles.length, road.width * road.height);
        assert.equal(new Set(road.nodeTiles).size, layout.nodes.length, `${layout.seed} 노드 칸 겹침`);
        road.nodeTiles.forEach((tile) => assert.equal(road.tiles[tile].kind, 'path'));
        const nodeTiles = new Set(road.nodeTiles);
        const rowYs = new Set(road.nodeTiles.map((tile) => xy(road, tile).y));
        road.tiles.forEach((tile, index) => {
            if (tile.kind !== 'path' || !rowYs.has(xy(road, index).y)) return;
            assert.ok(nodeTiles.has(index), `${layout.seed} 층 칸 ${index}가 노드가 아닌 길이다`);
        });
    }
});

test('숲길: 연결마다 오솔길이 하나이고, 두 노드 칸을 잇는 끊김 없는 길이다', () => {
    for (const layout of forestLayouts()) {
        const road = generateFieldRoad(layout);
        const edges = layout.nodes.flatMap((node) => node.next.map((to) => [node.id, to]));
        assert.equal(Object.keys(road.edgeRoutes).length, edges.length);
        for (const [from, to] of edges) {
            const route = getFieldRoadRoute(road, from, to);
            assert.equal(route[0], road.nodeTiles[from]);
            assert.equal(route[route.length - 1], road.nodeTiles[to]);
            for (let i = 1; i < route.length; i += 1) {
                const a = xy(road, route[i - 1]);
                const b = xy(road, route[i]);
                assert.equal(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 1, `${layout.seed} ${from}→${to} 끊김`);
                assert.equal(road.tiles[route[i]].kind, 'path');
                assert.ok(b.y >= a.y, '오솔길은 내려가지 않는다');
            }
            // 오솔길은 다른 노드 칸을 지나지 않는다 — 노드에 닿을 때만 그 노드의 일이 일어난다.
            const others = new Set(road.nodeTiles.filter((_, id) => id !== from && id !== to));
            route.forEach((tile) => assert.ok(!others.has(tile), `${layout.seed} ${from}→${to}가 다른 노드를 지난다`));
        }
        assert.deepEqual(getFieldRoadRoute(road, layout.summit, layout.entrance), []);
    }
});

test('숲길: 같은 노드 지도면 같은 길이다(씨앗에서 다시 만든다)', () => {
    const map = MAPS[FOREST];
    const seed = deriveSeed(3, 'road-determinism');
    const a = generateFieldRoad(generateFieldNodeMap(FOREST, seed, map.level, map.exits ?? [], 'plain'));
    // 캐시를 지나치도록 다른 지도를 여러 장 만든 뒤 다시 만든다.
    forestLayouts().slice(0, 8).forEach((layout) => generateFieldRoad(layout));
    const b = generateFieldRoad(generateFieldNodeMap(FOREST, seed, map.level, map.exits ?? [], 'plain'));
    assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
});

test('숲길: 고요한 숲은 휴대폰 화면 2 ~ 4장 높이다(칸 폭 = 화면 폭 ÷ 칸 수)', () => {
    for (const layout of forestLayouts()) {
        const road = generateFieldRoad(layout);
        const screens = road.height / road.width / (812 / 375);
        assert.ok(screens >= 1.5 && screens <= 4, `화면 ${screens.toFixed(2)}장`);
    }
});

test('숲길: 걷는 연출 시간 = 칸 수 × 한 칸 시간 × 전투 속도, 연결이 없으면 노드 지도 간격', () => {
    const layout = forestLayouts()[0];
    const road = generateFieldRoad(layout);
    const to = layout.nodes[layout.entrance].next[0];
    const tiles = getFieldRoadRoute(road, layout.entrance, to).length - 1;
    assert.ok(tiles >= BALANCE.FIELD_ROAD_ROW_STRIDE);
    assert.equal(getFieldRoadWalkMs(road, layout.entrance, to), tiles * BALANCE.FIELD_ROAD_STEP_MS);
    assert.equal(getFieldRoadWalkMs(road, layout.entrance, to, 0.5), tiles * BALANCE.FIELD_ROAD_STEP_MS * 0.5);
    assert.equal(getFieldRoadWalkMs(road, layout.summit, layout.entrance), BALANCE.FIELD_WALK_REPEAT_MS);
    assert.equal(fieldRoadEdgeKey(1, 4), '1-4');
});

test('숲길: 설정에서 켠 플레이어의 시제품 지역에서만, 오늘의 시련은 아니다', () => {
    const on = { settings: { fieldRoadPrototype: true } };
    assert.equal(isFieldRoadActive(on, FOREST), true);
    assert.equal(isFieldRoadActive(on, '서쪽 평원'), false);
    assert.equal(isFieldRoadActive({ settings: {} }, FOREST), false, '기본은 끔');
    assert.equal(isFieldRoadActive({ settings: { fieldRoadPrototype: false } }, FOREST), false);
    assert.equal(isFieldRoadActive({ ...on, trialRun: { day: 'x' } }, FOREST), false);
    assert.equal(isFieldRoadActive(null, FOREST), false);
    BALANCE.FIELD_ROAD_PROTOTYPE_REGIONS.forEach((loc) => assert.ok(MAPS[loc], `${loc}는 실제 지역이다`));
});

test('숲길: 조우 그림자는 이 지역의 보스가 아닌 몬스터이고 노드마다 정해져 있다', () => {
    const map = MAPS[FOREST];
    const bosses = new Set(map.bossMonsters ?? []);
    for (const layout of forestLayouts().slice(0, 20)) {
        layout.nodes.forEach((node) => {
            const name = getFieldRoadShadowMonster(layout, map, node.id);
            assert.ok(name && map.monsters.includes(name) && !bosses.has(name));
            assert.equal(getFieldRoadShadowMonster(layout, map, node.id), name);
        });
    }
    assert.equal(getFieldRoadShadowMonster(forestLayouts()[0], { monsters: [] }, 1), null);
});
