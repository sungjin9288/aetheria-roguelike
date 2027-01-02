// 2026-12 길 필드 시제품(소유자 결정 "C안 숲 시제품", docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 숲길은 노드 지도를 그리는 모양일 뿐이다.
// 이 파일은 (1) 숲길 격자가 노드 그래프를 빠짐없이 · 끊김 없이 옮기는지 (2) 켜지는 조건 (3) 그림을 실제 지역 데이터 × 씨앗 × 성격으로 잡는다.
// 걷기(걸을 수 있는 칸 · 조향 · 도착)는 field-tile-walk-contract · field-steer-contract · field-walk-drivers-contract가 지킨다.
// 걷는 규칙 · 판정은 노드 지도 계약(field-node-map-core · node-map-game-path-contract)이 그대로 지킨다 — 숲길은 리듀서를 바꾸지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import {
    FIELD_ROAD_FOCUS_EDGE_PX,
    FIELD_ROAD_NODE_HALF_PX,
    fieldRoadEdgeKey,
    generateFieldRoad,
    getFieldRoadFocusX,
    getFieldRoadFocusY,
    getFieldRoadHeroFacing,
    getFieldRoadRoute,
    isFieldRoadActive,
} from '../src/systems/fieldRoad.ts';
import { getFieldRoadPalette } from '../src/data/fieldRoadPalette.ts';
import { FIELD_BIOME_ART } from '../src/systems/fieldBiome.ts';
import { FIELD_ROAD_TILE_PX } from '../src/utils/fieldRoadPaint.ts';
import { getFieldRoadMarkLayers, paintFieldRoadMark } from '../src/utils/fieldRoadMarks.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

// 휴대폰 화면 폭에 보이는 칸 수(375 ~ 390px ÷ 칸 48px 남짓) — 지도 크기를 '화면 몇 장'으로 재는 기준이다
const SCREEN_VIEW_TILES = 8;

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

test('숲길: 지도는 화면보다 넓고 높다 — 고요한 숲은 가로 1 ~ 2장 · 세로 1.5 ~ 4장이고, 레벨 구간이 오르면 가로도 넓어진다', async () => {
    const { getFieldRoadWidth } = await import('../src/systems/fieldRoad.ts');
    const view = SCREEN_VIEW_TILES;
    for (const layout of forestLayouts()) {
        const road = generateFieldRoad(layout);
        assert.equal(road.width, getFieldRoadWidth(layout.band));
        const wide = road.width / view;
        const tall = road.height / view / (812 / 375);
        assert.ok(wide > 1 && wide <= 2, `가로 ${wide.toFixed(2)}장`);
        assert.ok(tall >= 1.5 && tall <= 4, `세로 ${tall.toFixed(2)}장`);
        // 노드는 가장자리 한 칸(숲의 벽) 안쪽이고, 같은 층의 노드는 열 순서대로 왼쪽부터다
        const byRow = new Map();
        layout.nodes.forEach((node) => {
            const { x } = xy(road, road.nodeTiles[node.id]);
            assert.ok(x >= 1 && x <= road.width - 2, `${layout.seed} 노드 ${node.id} 가로 ${x}`);
            byRow.set(node.row, [...(byRow.get(node.row) ?? []), { col: node.col, x }]);
        });
        byRow.forEach((nodes) => nodes.sort((p, q) => p.col - q.col).forEach((node, i) => i > 0 && assert.ok(node.x > nodes[i - 1].x)));
    }
    const widths = BALANCE.FIELD_ROAD_WIDTH_BY_BAND;
    widths.forEach((width, band) => {
        assert.ok(width > view, `구간 ${band} 폭 ${width}`);
        if (band > 0) assert.ok(width >= widths[band - 1]);
    });
    assert.ok(widths[widths.length - 1] > widths[0]);
    // 가로로 넓어진 만큼 길이 옆으로 굽이친다 — 노드 자리가 지도 폭의 절반 넘게 퍼진다
    const spread = forestLayouts().map((layout) => {
        const road = generateFieldRoad(layout);
        const xs = road.nodeTiles.map((tile) => xy(road, tile).x);
        return (Math.max(...xs) - Math.min(...xs) + 1) / road.width;
    });
    assert.ok(spread.reduce((sum, v) => sum + v, 0) / spread.length > 0.5);
});

// 화면 폭(px) — e2e 세 폭과 같은 휴대폰 폭. 칸은 48px다(`.ae-road-track`).
const PHONE_VIEW_TILES = [375, 390, 430].map((px) => px / FIELD_ROAD_TILE_PX);
const NODE_MARGIN_TILES = (FIELD_ROAD_NODE_HALF_PX + FIELD_ROAD_FOCUS_EDGE_PX) / FIELD_ROAD_TILE_PX;

test('길 지도: 가로 초점은 갈 곳이 가장 많이 다 보이는 자리이고, 말은 언제나 화면 안에 남는다', () => {
    const view = SCREEN_VIEW_TILES;
    const road = { width: 18, nodeTiles: [8, 2, 9, 16] };
    // 갈 곳이 없으면(걷는 중 · 마당) 말이 가운데다
    assert.equal(getFieldRoadFocusX(road, 8, [], view), 8.5);
    // 담을 수 있으면 말 + 갈 곳의 가운데 — 둘 다 화면 안이다
    const near = getFieldRoadFocusX(road, 8, [1], view);
    assert.equal(near, (2.5 + 8.5) / 2);
    // 못 담는 갈 곳은 말이 화면 가장자리 한 칸 안쪽에 남는 데까지만 쫓는다
    const far = getFieldRoadFocusX({ width: 18, nodeTiles: [1, 16] }, 1, [1], view);
    assert.equal(far, 1.5 + (view / 2 - 1));
    // 양쪽으로 벌어진 두 갈 곳 — 가운데에 두면 둘 다 반쯤 잘린다. 하나라도 다 보이는 자리로 간다
    const split = { width: 18, nodeTiles: [8, 3, 14] };
    const room = view / 2 - NODE_MARGIN_TILES;
    const seenAt = (focus, xs) => xs.filter((x) => Math.abs(x - focus) <= room + 1e-9).length;
    assert.equal(seenAt((3.5 + 14.5) / 2, [3.5, 14.5]), 0, '예전 가운데 초점은 둘 다 자른다');
    assert.equal(seenAt(getFieldRoadFocusX(split, 8, [1, 2], view), [3.5, 14.5]), 1);
});

test('길 지도: 실제 지도 전부 · 휴대폰 세 폭 — 가로 초점은 다 보이는 갈 곳 수의 최댓값이고 예전 초점보다 덜 자른다', () => {
    const regions = BALANCE.FIELD_MAP_REGIONS.filter((loc) => typeof MAPS[loc]?.level === 'number');
    let total = 0;
    let hiddenBefore = 0;
    let hiddenAfter = 0;
    regions.forEach((loc) => Array.from({ length: 6 }, (_, i) => {
        const layout = generateFieldNodeMap(loc, deriveSeed(11, 'focus', loc, i), MAPS[loc].level, MAPS[loc].exits ?? []);
        const road = generateFieldRoad(layout);
        PHONE_VIEW_TILES.forEach((view) => {
            const half = view / 2;
            const room = half - NODE_MARGIN_TILES;
            const mapLo = Math.min(half, road.width / 2);
            const mapHi = Math.max(road.width - half, road.width / 2);
            const clampMap = (x) => Math.min(mapHi, Math.max(mapLo, x));
            layout.nodes.forEach((node) => {
                const heroX = xy(road, road.nodeTiles[node.id]).x + 0.5;
                const xs = node.next.map((to) => xy(road, road.nodeTiles[to]).x + 0.5);
                const focus = getFieldRoadFocusX(road, road.nodeTiles[node.id], node.next, view);
                const where = `${loc} 노드 ${node.id} 폭 ${(view * FIELD_ROAD_TILE_PX).toFixed(0)}px`;
                // 말은 화면 안(그림 반 칸까지)이고, 초점은 스크롤이 닿는 범위 안이다
                assert.ok(Math.abs(heroX - focus) <= half - 0.5 + 1e-9, `${where} 말이 화면 밖`);
                assert.ok(focus >= mapLo - 1e-9 && focus <= mapHi + 1e-9, `${where} 초점이 지도 끝 밖`);
                const seen = (f) => xs.filter((x) => Math.abs(x - f) <= room + 1e-9).length;
                // 독립 신탁: 말이 화면 안에 남는 범위를 촘촘히 훑은 최댓값 이상이다
                const lo = Math.max(heroX - (half - 1), mapLo);
                const hi = Math.min(heroX + (half - 1), mapHi);
                let best = 0;
                for (let f = lo; f <= hi + 1e-9; f += 0.02) best = Math.max(best, seen(f));
                assert.ok(seen(focus) >= best, `${where}: ${seen(focus)} < ${best}`);
                // 예전 초점(말 + 갈 곳의 가운데를 손 닿는 범위로 자른 뒤 스크롤이 지도 끝에서 멈춘 자리)
                const center = xs.length ? (Math.min(heroX, ...xs) + Math.max(heroX, ...xs)) / 2 : heroX;
                const before = clampMap(Math.max(heroX - (half - 1), Math.min(heroX + (half - 1), center)));
                total += xs.length;
                hiddenBefore += xs.length - seen(before);
                hiddenAfter += xs.length - seen(focus);
            });
        });
        return null;
    }));
    assert.ok(hiddenBefore > 0, '넓은 지도에는 예전 초점이 자르는 갈 곳이 있다');
    // 노드마다 최댓값이라는 것은 위 신탁이 잡는다 — 남는 갈 곳은 말을 화면 안에 두는 한 담을 수 없는 거리다(가장자리 화살표가 가리킨다).
    // 2026-12 실측: 3,889 → 2,559 / 26,196(14.8% → 9.8%). 예전 초점보다 늘면 붉다.
    assert.ok(hiddenAfter < hiddenBefore, `다 보이지 않는 갈 곳 ${hiddenBefore}/${total} → ${hiddenAfter}/${total}`);
});

test('길 지도: 세로 초점 — 칸이 짧으면 말을 내려 다음 층 단추를 다 보이게 하고, 넉넉하면 비율 자리다', () => {
    const tile = FIELD_ROAD_TILE_PX;
    const riseY = BALANCE.FIELD_ROAD_FOCUS_ROWS * tile;
    const heroY = 1200;
    const screen = (viewHeight, rise = riseY) => heroY - getFieldRoadFocusY({ viewHeight, heroY, riseY: rise, ratio: 0.62 });
    const nextTop = (s) => s - riseY - FIELD_ROAD_NODE_HALF_PX;
    const ringBottom = (s) => s + FIELD_ROAD_NODE_HALF_PX;
    // 375×667의 길 지도 칸(223 ~ 231px) — 비율 자리(62%)에서는 다음 층이 위로 잘렸다
    for (const viewHeight of [223, 227, 231]) {
        assert.ok(nextTop(viewHeight * 0.62) < 0, `${viewHeight}px: 예전 자리는 다음 층을 자른다`);
        const s = screen(viewHeight);
        assert.ok(nextTop(s) >= FIELD_ROAD_FOCUS_EDGE_PX, `${viewHeight}px: 다음 층 위끝 ${nextTop(s)}`);
        assert.ok(ringBottom(s) <= viewHeight - FIELD_ROAD_FOCUS_EDGE_PX, `${viewHeight}px: 지금 노드 아래끝 ${ringBottom(s)}`);
    }
    // 넉넉한 칸은 비율 자리 그대로다
    assert.equal(screen(450), 450 * 0.62);
    // 마당(위로 갈 곳 없음)도 비율 자리다
    assert.equal(screen(227, 0), 227 * 0.62);
    // 가로 화면처럼 둘 다 담지 못하면 갈 곳이 먼저다 — 다음 층 단추가 위끝에 붙고 말이 아래로 잘린다
    const landscape = screen(150);
    assert.equal(nextTop(landscape), FIELD_ROAD_FOCUS_EDGE_PX);
    assert.ok(ringBottom(landscape) > 150);
    // 지도 맨 위에서는 0보다 위로 굴리지 않는다
    assert.equal(getFieldRoadFocusY({ viewHeight: 227, heroY: 60, riseY, ratio: 0.62 }), 0);

    // 칸 위 칩 줄 · 아래 첫 걸음 안내가 덮는 띠(375×667 입구 실측 + 틈 4px) — 갈 곳은 칩 줄 아래, 말은 안내 줄 위에 선다
    const covered = (viewHeight, topInset, bottomInset) => heroY - getFieldRoadFocusY({ viewHeight, heroY, riseY, ratio: 0.62, topInset, bottomInset });
    const roomy = covered(360, 34, 41);
    assert.ok(nextTop(roomy) >= 34, `넉넉한 칸: 다음 층 위끝 ${nextTop(roomy)}`);
    assert.ok(ringBottom(roomy) <= 360 - 41, `넉넉한 칸: 지금 노드 아래끝 ${ringBottom(roomy)}`);
    // 칩 줄만 있으면(첫 걸음 뒤) 375×667의 칸(231px)도 둘 다 담는다 — 예전 고정 틈 8px로는 224px 칸에서 칩 줄에 걸쳤다
    const afterFirst = covered(231, 34, FIELD_ROAD_FOCUS_EDGE_PX);
    assert.ok(nextTop(afterFirst) >= 34, `첫 걸음 뒤 231px: 다음 층 위끝 ${nextTop(afterFirst)}`);
    assert.ok(ringBottom(afterFirst) <= 231 - FIELD_ROAD_FOCUS_EDGE_PX);
    assert.ok(nextTop(screen(224)) < 34, '덮개를 모르면 다음 층이 칩 줄에 걸친다');
    // 칩 34 + 한 층 144 + 고리 44 = 222px — 224px 칸은 칩 줄과 아래 틈을 함께 비우지 못한다. 지금 노드가 칸 안인 것이 칩 줄보다 먼저다
    const tight = covered(224, 34, FIELD_ROAD_FOCUS_EDGE_PX);
    assert.equal(ringBottom(tight), 224 - FIELD_ROAD_FOCUS_EDGE_PX);
    assert.ok(nextTop(tight) >= FIELD_ROAD_FOCUS_EDGE_PX && nextTop(tight) < 34);
    // 안내 줄이 뜬 짧은 칸(375×667 입구 244px) — 갈 곳은 칩 줄 아래, 말은 안내 줄에 가리는 만큼 가장 위다
    const entrance = covered(244, 34, 41);
    assert.equal(nextTop(entrance), 34);
    assert.ok(ringBottom(entrance) <= 244 - FIELD_ROAD_FOCUS_EDGE_PX);
    // 소식 띠가 늘어 칸이 178px까지 줄면 둘 다 담지 못한다 — 갈 곳 단추가 칸 안(위끝 틈)이고, 말을 칩 줄 때문에 칸 밖으로 밀지 않는다
    const shrunk = covered(178, 34, FIELD_ROAD_FOCUS_EDGE_PX);
    assert.equal(nextTop(shrunk), FIELD_ROAD_FOCUS_EDGE_PX);
    assert.ok(ringBottom(shrunk) - 2 * FIELD_ROAD_NODE_HALF_PX < 178, `178px: 지금 노드 고리 위끝 ${ringBottom(shrunk) - 2 * FIELD_ROAD_NODE_HALF_PX}`);
});

test('길 지도: 노드의 칸마다 다음 노드까지 적어도 층 간격만큼 걷는다 — 노드 하나가 한 칸 걸음이 되지 않는다', () => {
    for (const layout of forestLayouts()) {
        const road = generateFieldRoad(layout);
        layout.nodes.forEach((node) => node.next.forEach((to) => {
            const tiles = getFieldRoadRoute(road, node.id, to).length - 1;
            assert.ok(tiles >= BALANCE.FIELD_ROAD_ROW_STRIDE, `${node.id}→${to} ${tiles}칸`);
        }));
        assert.deepEqual(getFieldRoadRoute(road, layout.summit, layout.entrance), [], '이어지지 않은 두 노드');
    }
    assert.equal(fieldRoadEdgeKey(1, 4), '1-4');
});

test('길 지도: 기본 켬이고(원장 §202) 노드 지도 지역 전부 · 오늘의 시련에서도 그린다 — 끈 플레이어(false)만 끔', () => {
    const on = { settings: { fieldRoadPrototype: true } };
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        assert.equal(isFieldRoadActive(on, loc), true, loc);
        assert.equal(isFieldRoadActive({ settings: {} }, loc), true, `${loc}: 값이 없으면 켬`);
    }
    assert.equal(isFieldRoadActive(on, '시작의 마을'), false, '안전지대는 지도가 없다');
    assert.equal(isFieldRoadActive(on, '혼돈의 심연'), false, '심연은 노드 지도 지역이 아니다');
    assert.equal(isFieldRoadActive({}, FOREST), true, '설정이 없는 이전 세이브도 켬');
    assert.equal(isFieldRoadActive({ settings: { fieldRoadPrototype: false } }, FOREST), false, '끈 플레이어는 끔');
    assert.equal(isFieldRoadActive({ settings: {}, trialRun: { day: 'x' } }, FOREST), true, '시련도 본편 설정을 따른다');
    assert.equal(isFieldRoadActive({ settings: { fieldRoadPrototype: false }, trialRun: { day: 'x' } }, FOREST), false);
    assert.equal(isFieldRoadActive(null, FOREST), false, '플레이어가 없으면 그리지 않는다');
    assert.equal(isFieldRoadActive(INITIAL_STATE.player, FOREST), true, '새 캐릭터는 켬');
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

test('길 지도 팔레트: 바이옴마다 같은 key를 모두 갖고, 바꾸는 것은 바닥 · 수관 · 줄기 · 물 · 꽃 · 반딧불뿐이다', async () => {
    const { FIELD_ROAD_PALETTE, FIELD_ROAD_PALETTES, getFieldRoadPalette } = await import('../src/data/fieldRoadPalette.ts');
    const { FIELD_BIOMES } = await import('../src/systems/fieldBiome.ts');
    const keys = Object.keys(FIELD_ROAD_PALETTE).sort();
    const shared = ['outline', 'rockDeep', 'rockDark', 'rockMid', 'rockLight', 'rockGlint', 'wood', 'woodLight', 'woodDark', 'gold', 'goldLight', 'stone', 'stoneLight', 'aetherDeep', 'aether', 'aetherLight', 'void'];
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

test('길 지도 그림: 숲은 기본과 같은 픽셀이고, 다른 바이옴은 그 팔레트의 색으로만 칠한다 — 바닥의 배치 · 붓질은 바이옴과 무관하다', async () => {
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
    const { FIELD_ROAD_LILY_BIOMES } = await import('../src/utils/fieldRoadBiomeSprites.ts');
    const bare = { ...map, props: [] };
    const bareBase = paintFieldRoad(bare);
    FIELD_BIOMES.filter((biome) => biome !== 'forest').forEach((biome) => {
        const pixels = paintFieldRoad(map, { chests, biome });
        const groundOnly = paintFieldRoad(bare, { biome });
        const allowed = colorIndex(biome);
        const target = FIELD_ROAD_PALETTES[biome];
        let changed = 0;
        for (let i = 0; i < pixels.data.length; i += 4) {
            const rgb = `${pixels.data[i]},${pixels.data[i + 1]},${pixels.data[i + 2]}`;
            assert.ok(allowed.has(rgb), `${biome} 팔레트 밖의 색 ${rgb}`);
            assert.equal(pixels.data[i + 3], 255);
            // 서 있는 것이 없는 바닥은 같은 자리가 숲에서 찍은 key의 이 바이옴 색이다(배치 · 붓질이 같다) — 연잎을 띄우지 않는 바이옴은 그 자리만 물이다
            const key = forestKeys.get(`${bareBase.data[i]},${bareBase.data[i + 1]},${bareBase.data[i + 2]}`);
            const ground = `${groundOnly.data[i]},${groundOnly.data[i + 1]},${groundOnly.data[i + 2]}`;
            // 굴의 풀숲 자리는 풀 포기 대신 버섯밭이다 — 포기의 모양만 다르다
            const isTuft = biome === 'cave' && [key, allowed.get(ground)].some((name) => /^(tall|grassShadow)/.test(name));
            // 실내의 바닥은 깔린 돌이고(잔디의 붓질이 아니다) 풀숲 자리는 먼지 더미다
            const isFloor = biome === 'hall' && [key, allowed.get(ground)].some((name) => /^(grass|tall)/.test(name));
            if (i % 1028 === 0 && !isTuft && !isFloor && ground !== target[key].join(',')) {
                assert.ok(!FIELD_ROAD_LILY_BIOMES.includes(biome) && allowed.get(ground).startsWith('water'), `${biome} 픽셀 ${i / 4}`);
            }
            if (rgb !== `${base.data[i]},${base.data[i + 1]},${base.data[i + 2]}`) changed += 1;
        }
        assert.ok(changed > pixels.data.length / 4 / 2, `${biome}은 지도의 절반 넘게 숲과 다른 색이다`);
    });
});

test('길 지도 그림: 바이옴마다 서 있는 조각이 다르다 — 숲은 그대로이고, 키 큰 자리는 키 큰 것으로 · 낮은 자리는 낮은 것으로만 바꾼다', async () => {
    const { TALL_PROP_KINDS } = await import('../src/utils/fieldRoadScene.ts');
    const { getFieldRoadPropSprite } = await import('../src/utils/fieldRoadSprites.ts');
    const { getFieldRoadBiomePropSprite } = await import('../src/utils/fieldRoadBiomeSprites.ts');
    const { FIELD_ROAD_PALETTE } = await import('../src/data/fieldRoadPalette.ts');
    const { FIELD_BIOMES } = await import('../src/systems/fieldBiome.ts');
    const kinds = ['oak', 'pine', 'bush', 'rock', 'stump', 'sign', 'gate'];
    // 바이옴 조각(landmark) · 제국 돌기둥(pillar)은 소품 그림이 아니라 따로 그린다(tests/field-road-landmarks.test.js)
    const tallFloor = Math.min(...TALL_PROP_KINDS.filter((kind) => kind !== 'landmark' && kind !== 'pillar').map((kind) => getFieldRoadPropSprite(kind, 0).h)) * 0.6;
    const same = (a, b) => a.w === b.w && a.h === b.h && a.px.every((key, i) => key === b.px[i]);
    for (const biome of FIELD_BIOMES) {
        let swappedTall = 0;
        for (const kind of kinds) {
            for (const variant of [0, 1]) {
                const sprite = getFieldRoadBiomePropSprite(biome, kind, variant);
                const forest = getFieldRoadPropSprite(kind, variant);
                assert.equal(sprite.px.length, sprite.w * sprite.h);
                sprite.px.forEach((key) => assert.ok(key === null || key in FIELD_ROAD_PALETTE, `${biome} ${kind} 팔레트 밖의 key ${key}`));
                assert.ok(sprite.px.some((key) => key !== null), `${biome} ${kind} 빈 조각`);
                if (biome === 'forest') assert.equal(sprite, forest);
                const tall = TALL_PROP_KINDS.includes(kind);
                if (tall) assert.ok(sprite.h >= tallFloor, `${biome} ${kind} 키 큰 자리에 낮은 조각(${sprite.h})`);
                else assert.ok(sprite.h <= Math.max(forest.h, 40), `${biome} ${kind} 낮은 자리에 키 큰 조각(${sprite.h})`);
                if (tall && !same(sprite, forest)) swappedTall += 1;
            }
        }
        if (biome !== 'forest') assert.ok(swappedTall >= 2, `${biome}의 키 큰 조각이 숲과 같다`);
    }
});

test('길 지도: 조우 노드는 종을 그리지 않는다 — 결과는 닿았을 때 탐험이 정하므로 그림이 결과를 약속하지 않는다(원장 §202)', async () => {
    const { readFile } = await import('node:fs/promises');
    const view = await readFile(new URL('../src/components/field/FieldRoadView.tsx', import.meta.url), 'utf8');
    const road = await readFile(new URL('../src/systems/fieldRoad.ts', import.meta.url), 'utf8');
    // 부재 불변식: 지도 씨앗으로 종을 고르던 함수 · 몬스터 그림 조회가 되돌아오지 않는다.
    assert.doesNotMatch(road, /getFieldRoadShadowMonster/);
    assert.doesNotMatch(view, /getFieldRoadShadowMonster|getMonsterVisual/);
    const node = await readFile(new URL('../src/components/field/RoadNode.tsx', import.meta.url), 'utf8');
    const marks = await readFile(new URL('../src/utils/fieldRoadMarks.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(`${node}${marks}`, /getMonsterVisual|assets\/monsters/);
});

test('길 위의 표식: 모닥불 · 선돌만 풀숲에 놓이고, 밟으면 풀이 눕고 물건만 남는다', () => {
    for (const omen of ['campfire', 'event']) {
        const layers = getFieldRoadMarkLayers(omen);
        assert.ok(layers.includes(omen), `${omen} 물건`);
        assert.equal(layers[0], 'grassBack');
        assert.equal(layers.at(-1), 'grassLow', '물건을 가리지 않는 아랫줄 풀');
        assert.deepEqual(getFieldRoadMarkLayers(omen, true), [omen]);
    }
    // 겹마다 칸 하나 크기이고, 바이옴 팔레트의 색만 쓴다(빈 곳은 비친다)
    for (const biome of Object.keys(FIELD_BIOME_ART)) {
        const colors = new Set(Object.values(getFieldRoadPalette(biome)).map((rgb) => rgb.join(',')));
        for (const layer of ['grassBack', 'grassLow', 'campfire', 'flame', 'event']) {
            const pixels = paintFieldRoadMark(layer, biome);
            assert.deepEqual([pixels.width, pixels.height], [FIELD_ROAD_TILE_PX, FIELD_ROAD_TILE_PX]);
            let filled = 0;
            for (let i = 0; i < pixels.data.length; i += 4) {
                if (pixels.data[i + 3] === 0) continue;
                filled += 1;
                assert.ok(colors.has(`${pixels.data[i]},${pixels.data[i + 1]},${pixels.data[i + 2]}`), `${biome} ${layer} 팔레트 밖의 색`);
            }
            assert.ok(filled > 80 && filled < FIELD_ROAD_TILE_PX ** 2 * 0.8, `${biome} ${layer} 칠한 픽셀 ${filled}`);
        }
    }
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

test('걷는 모습: 주인공은 네 방향 모두 움직인 쪽을 보고, 제자리면 보던 쪽 그대로다 — 실제 오솔길 전수', () => {
    const road = { width: 10 };
    assert.equal(getFieldRoadHeroFacing(road, 15, 14, 'right'), 'left');
    assert.equal(getFieldRoadHeroFacing(road, 14, 15, 'left'), 'right');
    assert.equal(getFieldRoadHeroFacing(road, 15, 25, 'left'), 'up', '칸 번호는 입구(아래)에서 위로 커진다');
    assert.equal(getFieldRoadHeroFacing(road, 15, 5, 'right'), 'down');
    assert.equal(getFieldRoadHeroFacing(road, 15, 15, 'left'), 'left', '제자리 — 그대로');
    assert.equal(getFieldRoadHeroFacing(road, 19, 20, 'right'), 'left', '줄 끝에서 다음 줄 첫 칸은 왼쪽으로 간 것이다(칸 번호가 아니라 열로 잰다)');
    let horizontal = 0;
    for (const layout of forestLayouts().slice(0, 12)) {
        const built = generateFieldRoad(layout);
        for (const route of Object.values(built.edgeRoutes)) {
            let facing = 'right';
            for (let i = 1; i < route.length; i += 1) {
                const dx = (route[i] % built.width) - (route[i - 1] % built.width);
                const next = getFieldRoadHeroFacing(built, route[i - 1], route[i], facing);
                if (dx !== 0) {
                    horizontal += 1;
                    assert.equal(next, dx < 0 ? 'left' : 'right');
                } else assert.equal(next, route[i] > route[i - 1] ? 'up' : 'down');
                facing = next;
            }
        }
    }
    assert.ok(horizontal > 0, '오솔길에 가로 걸음이 있다(공허참 방지)');
});
