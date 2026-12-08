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

test('숲길: 설정에서 켠 플레이어의 노드 지도 지역 전부에서, 오늘의 시련은 아니다', () => {
    const on = { settings: { fieldRoadPrototype: true } };
    BALANCE.FIELD_MAP_REGIONS.forEach((loc) => {
        assert.ok(MAPS[loc], `${loc}는 실제 지역이다`);
        assert.equal(isFieldRoadActive(on, loc), true, loc);
    });
    assert.equal(isFieldRoadActive(on, '시작의 마을'), false, '안전지대는 지도가 없다');
    assert.equal(isFieldRoadActive(on, '혼돈의 심연'), false, '심연은 노드 지도 지역이 아니다');
    assert.equal(isFieldRoadActive({ settings: {} }, FOREST), false, '기본은 끔');
    assert.equal(isFieldRoadActive({ settings: { fieldRoadPrototype: false } }, FOREST), false);
    assert.equal(isFieldRoadActive({ ...on, trialRun: { day: 'x' } }, FOREST), false);
    assert.equal(isFieldRoadActive(null, FOREST), false);
});

test('숲길: 노드 지도 지역 전부에서 길이 노드 그래프를 끊김 없이 옮긴다(지역 × 씨앗)', () => {
    BALANCE.FIELD_MAP_REGIONS.forEach((loc) => {
        const map = MAPS[loc];
        for (let i = 0; i < 4; i += 1) {
            const layout = generateFieldNodeMap(loc, deriveSeed(11, 'road-region', loc, i), map.level, map.exits ?? [], 'plain');
            const road = generateFieldRoad(layout);
            assert.equal(new Set(road.nodeTiles).size, layout.nodes.length, `${loc} 노드 칸이 겹치지 않는다`);
            layout.nodes.forEach((node) => node.next.forEach((nextId) => {
                const route = getFieldRoadRoute(road, node.id, nextId);
                assert.equal(route[0], road.nodeTiles[node.id], `${loc} ${node.id}→${nextId} 시작`);
                assert.equal(route[route.length - 1], road.nodeTiles[nextId], `${loc} ${node.id}→${nextId} 끝`);
                route.forEach((index, step) => {
                    assert.equal(road.tiles[index].kind, 'path', `${loc} 길 칸`);
                    if (step === 0) return;
                    const a = xy(road, route[step - 1]);
                    const b = xy(road, index);
                    assert.equal(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 1, `${loc} ${node.id}→${nextId} 끊김 없음`);
                });
            }));
        }
    });
});

test('길 지도 팔레트: 바이옴 8종이 같은 key를 모두 갖고, 바꾸는 것은 바닥 · 수관 · 줄기 · 물 · 꽃 · 반딧불뿐이다', async () => {
    const { FIELD_ROAD_PALETTE, FIELD_ROAD_PALETTES, getFieldRoadPalette } = await import('../src/data/fieldRoadPalette.ts');
    const { FIELD_BIOMES } = await import('../src/systems/fieldBiome.ts');
    const keys = Object.keys(FIELD_ROAD_PALETTE).sort();
    const shared = ['outline', 'rockDeep', 'rockDark', 'rockMid', 'rockLight', 'rockGlint', 'wood', 'woodLight', 'woodDark', 'gold', 'goldLight', 'stone', 'stoneLight', 'void'];
    assert.deepEqual(Object.keys(FIELD_ROAD_PALETTES).sort(), [...FIELD_BIOMES].sort());
    assert.equal(getFieldRoadPalette('forest'), FIELD_ROAD_PALETTE, '숲은 원래 팔레트 그대로다');
    FIELD_BIOMES.forEach((biome) => {
        const palette = getFieldRoadPalette(biome);
        assert.deepEqual(Object.keys(palette).sort(), keys, `${biome} key`);
        Object.entries(palette).forEach(([key, rgb]) => {
            assert.equal(rgb.length, 3, `${biome}.${key}`);
            rgb.forEach((v) => assert.ok(Number.isInteger(v) && v >= 0 && v <= 255, `${biome}.${key} ${v}`));
        });
        shared.forEach((key) => assert.deepEqual(palette[key], FIELD_ROAD_PALETTE[key], `${biome}.${key}는 어느 지역에서나 같다`));
        if (biome === 'forest') return;
        // 바닥 · 길 · 물이 숲과 다르고, 길은 바닥과 구별된다(말이 걷는 길이 읽힌다)
        ['grassA', 'dirt', 'leafMid', 'water'].forEach((key) => assert.notDeepEqual(palette[key], FIELD_ROAD_PALETTE[key], `${biome}.${key}`));
        const gap = palette.grassA.reduce((sum, v, i) => sum + Math.abs(v - palette.dirt[i]), 0);
        assert.ok(gap >= 90, `${biome} 바닥과 길의 색 차이 ${gap}`);
    });
});

test('길 지도 그림: 바이옴은 색만 바꾼다 — 숲은 기본과 같은 픽셀이고, 다른 바이옴은 그 팔레트의 색으로만 칠한다', async () => {
    const { buildFieldRoadTilemap } = await import('../src/utils/fieldRoadScene.ts');
    const { paintFieldRoad } = await import('../src/utils/fieldRoadPaint.ts');
    const { FIELD_ROAD_PALETTES } = await import('../src/data/fieldRoadPalette.ts');
    const { FIELD_BIOMES } = await import('../src/systems/fieldBiome.ts');
    const map = buildFieldRoadTilemap(generateFieldRoad(forestLayouts()[0]));
    const chests = [{ cell: map.nodeCells[1], open: false }];
    const base = paintFieldRoad(map, { chests });
    assert.deepEqual(paintFieldRoad(map, { chests, biome: 'forest' }).data, base.data);
    const colorIndex = (biome) => new Map(Object.entries(FIELD_ROAD_PALETTES[biome]).map(([key, rgb]) => [rgb.join(','), key]));
    const forestKeys = colorIndex('forest');
    FIELD_BIOMES.filter((biome) => biome !== 'forest').forEach((biome) => {
        const pixels = paintFieldRoad(map, { chests, biome });
        const allowed = colorIndex(biome);
        const target = FIELD_ROAD_PALETTES[biome];
        let changed = 0;
        for (let i = 0; i < pixels.data.length; i += 4) {
            const rgb = `${pixels.data[i]},${pixels.data[i + 1]},${pixels.data[i + 2]}`;
            assert.ok(allowed.has(rgb), `${biome} 팔레트 밖의 색 ${rgb}`);
            assert.equal(pixels.data[i + 3], 255);
            // 같은 자리는 숲에서 찍은 key의 이 바이옴 색이다(배치 · 붓질이 같다)
            const key = forestKeys.get(`${base.data[i]},${base.data[i + 1]},${base.data[i + 2]}`);
            if (i % 1028 === 0) assert.equal(rgb, target[key].join(','), `${biome} 픽셀 ${i / 4}`);
            if (rgb !== `${base.data[i]},${base.data[i + 1]},${base.data[i + 2]}`) changed += 1;
        }
        assert.ok(changed > pixels.data.length / 4 / 2, `${biome}은 지도의 절반 넘게 숲과 다른 색이다`);
    });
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

// 숲길 지도(utils/fieldRoadScene.ts 배치 + utils/fieldRoadPaint.ts 그림) — 칸 격자를 픽셀 타일 지도로 옮긴다. 표시만 하므로
// 그림이 길 · 노드를 가리지 않는지, 같은 지도가 같은 그림인지만 잡는다.
// 칸당 픽셀 — 캐릭터 · 몬스터 그림과 같은 밀도(화가의 FIELD_ROAD_TILE_PX와 같아야 한다)
const TILE_PX = 48;
// 노드 칸 한가운데(칸의 가운데 3/8) — 서 있는 것이 덮지 않아야 하는 범위
const NODE_CORE_FROM = Math.round(TILE_PX * 5 / 16);
const NODE_CORE_TO = Math.round(TILE_PX * 11 / 16);
const rgbAt = (pixels, x, y) => Array.from(pixels.data.slice((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 3)).join(',');

test('숲길 지도: 노드 · 오솔길 칸은 모두 걷는 바닥(흙길 · 풀숲)이고, 같은 숲길이면 같은 지도다', async () => {
    const { buildFieldRoadTilemap, roadTileToCell } = await import('../src/utils/fieldRoadScene.ts');
    for (const layout of forestLayouts()) {
        const road = generateFieldRoad(layout);
        const map = buildFieldRoadTilemap(road);
        assert.equal(layout.entrance, 0, '입구는 첫 노드다(지도가 푯말을 노드 0 아래에 세운다)');
        assert.equal(layout.summit, layout.nodes.length - 1, '꼭대기 마당은 마지막 노드다(지도가 공터 · 돌문을 그 위에 둔다)');
        assert.equal(map.ground.length, road.width * road.height);
        const walkable = (cell) => map.ground[cell] === 'path' || map.ground[cell] === 'tall';
        layout.nodes.forEach((node) => {
            assert.equal(map.nodeCells[node.id], roadTileToCell(road, road.nodeTiles[node.id]));
            assert.ok(walkable(map.nodeCells[node.id]), `${layout.seed} 노드 ${node.id} 바닥 ${map.ground[map.nodeCells[node.id]]}`);
            node.next.forEach((to) => {
                const cells = map.routeCells[fieldRoadEdgeKey(node.id, to)];
                assert.ok(cells?.length >= 2, `${layout.seed} ${node.id}→${to} 길이 없다`);
                cells.forEach((cell) => assert.ok(walkable(cell), `${layout.seed} ${node.id}→${to} 칸 ${cell} 바닥 ${map.ground[cell]}`));
            });
        });
        road.tiles.forEach((tile, index) => {
            if (tile.kind === 'path') assert.ok(walkable(roadTileToCell(road, index)), `${layout.seed} 길 칸 ${index}이 걷는 바닥이 아니다`);
        });
        assert.equal(buildFieldRoadTilemap(road), map, '같은 숲길이면 같은 지도다');
    }
});

test('숲길 지도: 나무 · 바위는 잔디 칸에만 서고, 길 · 물 바로 아래 칸에는 키 큰 나무가 없다', async () => {
    const { buildFieldRoadTilemap, TALL_PROP_KINDS } = await import('../src/utils/fieldRoadScene.ts');
    for (const layout of forestLayouts()) {
        const map = buildFieldRoadTilemap(generateFieldRoad(layout));
        assert.ok(map.props.length > map.width * 4, `${layout.seed} 숲이 비었다`);
        const seen = new Set();
        map.props.forEach((prop, i) => {
            const cell = prop.row * map.width + prop.col;
            assert.ok(!seen.has(cell), `${layout.seed} 칸 ${cell}에 둘이 섰다`);
            seen.add(cell);
            if (prop.kind === 'gate') assert.ok(map.plaza.includes(cell), '돌문은 마당 공터에 선다');
            else assert.equal(map.ground[cell], 'grass', `${layout.seed} ${prop.kind}이 ${map.ground[cell]} 칸에 섰다`);
            if (TALL_PROP_KINDS.includes(prop.kind) && prop.row > 0) {
                assert.equal(map.ground[cell - map.width], 'grass', `${layout.seed} 키 큰 ${prop.kind}이 길 · 물(${cell - map.width})을 가린다`);
            }
            if (i > 0) assert.ok(map.props[i - 1].row <= prop.row, '위에서 아래 순서로 그린다(아래 나무가 위 나무를 덮는다)');
        });
        assert.equal(map.props.filter((prop) => prop.kind === 'gate').length, 1);
        map.plaza.forEach((cell) => assert.equal(map.ground[cell], 'path', '마당 공터는 흙바닥이다'));
        const water = map.ground.filter((kind) => kind === 'water').length;
        assert.ok(water % 2 === 0, '연못은 두 줄짜리 덩어리다');
    }
});

test('숲길 지도: 길뿐인 격자에는 아무것도 서지 않는다(돌문만)', async () => {
    const { buildFieldRoadTilemap } = await import('../src/utils/fieldRoadScene.ts');
    const road = generateFieldRoad(forestLayouts()[0]);
    const allPath = { ...road, tiles: road.tiles.map(() => ({ kind: 'path' })) };
    assert.deepEqual(buildFieldRoadTilemap(allPath).props.map((prop) => prop.kind), ['gate']);
});

test('숲길 그림: 칸당 48픽셀로 빈 곳 없이 칠하고, 같은 지도면 같은 픽셀이다', async () => {
    const { buildFieldRoadTilemap } = await import('../src/utils/fieldRoadScene.ts');
    const { paintFieldRoad, FIELD_ROAD_TILE_PX } = await import('../src/utils/fieldRoadPaint.ts');
    assert.equal(FIELD_ROAD_TILE_PX, TILE_PX);
    for (const layout of forestLayouts().slice(0, 12)) {
        const map = buildFieldRoadTilemap(generateFieldRoad(layout));
        const pixels = paintFieldRoad(map);
        assert.equal(pixels.width, map.width * TILE_PX);
        assert.equal(pixels.height, map.height * TILE_PX);
        assert.equal(pixels.data.length, pixels.width * pixels.height * 4);
        for (let i = 3; i < pixels.data.length; i += 4) assert.equal(pixels.data[i], 255, `${layout.seed} 비친 픽셀 ${i / 4}`);
        assert.deepEqual(paintFieldRoad(map).data, pixels.data);
    }
});

test('숲길 그림: 노드 칸 한가운데는 바닥 색이다(나무가 노드를 덮지 않는다)', async () => {
    const { buildFieldRoadTilemap } = await import('../src/utils/fieldRoadScene.ts');
    const { paintFieldRoad } = await import('../src/utils/fieldRoadPaint.ts');
    const { FIELD_ROAD_PALETTE: P } = await import('../src/data/fieldRoadPalette.ts');
    const floor = new Set(['dirt', 'dirtLight', 'dirtDark', 'dirtEdge', 'grassShadow', 'tallBase', 'tallMid', 'tallTip'].map((key) => P[key].join(',')));
    // 배치 규칙(나무는 잔디 칸에만 · 키 큰 나무는 길 아래에 없다)은 위 테스트가 지도 120장 전부로 잡는다 — 픽셀은 성격마다 8장씩 본다(한 장 칠하는 데 약 0.1초).
    for (const layout of forestLayouts().filter((_, i) => i % 3 === 0)) {
        const map = buildFieldRoadTilemap(generateFieldRoad(layout));
        const pixels = paintFieldRoad(map);
        map.nodeCells.forEach((cell, id) => {
            const ox = (cell % map.width) * TILE_PX;
            const oy = Math.floor(cell / map.width) * TILE_PX;
            for (let y = NODE_CORE_FROM; y < NODE_CORE_TO; y += 1) {
                for (let x = NODE_CORE_FROM; x < NODE_CORE_TO; x += 1) {
                    assert.ok(floor.has(rgbAt(pixels, ox + x, oy + y)), `${layout.seed} 노드 ${id} (${x}, ${y}) 색 ${rgbAt(pixels, ox + x, oy + y)}`);
                }
            }
        });
    }
});

test('숲길 그림: 발자국 · 상자는 그 칸만 바꾸고, 연 상자는 닫힌 상자와 다르게 그린다', async () => {
    const { buildFieldRoadTilemap } = await import('../src/utils/fieldRoadScene.ts');
    const { paintFieldRoad } = await import('../src/utils/fieldRoadPaint.ts');
    const layout = forestLayouts()[0];
    const map = buildFieldRoadTilemap(generateFieldRoad(layout));
    const base = paintFieldRoad(map);
    const changedCells = (pixels) => {
        const cells = new Set();
        for (let i = 0; i < pixels.data.length; i += 4) {
            if (pixels.data[i] !== base.data[i] || pixels.data[i + 1] !== base.data[i + 1] || pixels.data[i + 2] !== base.data[i + 2]) {
                const p = i / 4;
                cells.add(Math.floor(Math.floor(p / pixels.width) / TILE_PX) * map.width + Math.floor((p % pixels.width) / TILE_PX));
            }
        }
        return cells;
    };
    const route = Object.values(map.routeCells).find((cells) => cells.some((cell) => map.ground[cell] === 'path'));
    const walked = changedCells(paintFieldRoad(map, { walked: [route] }));
    assert.ok(walked.size > 0, '발자국이 찍히지 않았다');
    walked.forEach((cell) => assert.ok(route.includes(cell) && map.ground[cell] === 'path', `발자국이 길 밖 칸 ${cell}에 찍혔다`));

    const cell = map.nodeCells[1];
    const closed = paintFieldRoad(map, { chests: [{ cell, open: false }] });
    const open = paintFieldRoad(map, { chests: [{ cell, open: true }] });
    assert.deepEqual([...changedCells(closed)], [cell]);
    assert.deepEqual([...changedCells(open)], [cell]);
    assert.notDeepEqual(closed.data, open.data);
});
