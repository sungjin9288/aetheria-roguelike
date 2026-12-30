import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { getCaveDarkness, getCaveHeroLightAt, getCaveLights, isCaveTileSeen, planCaveTorches } from '../src/systems/caveTorch.ts';
import { getFieldBiome } from '../src/systems/fieldBiome.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { planFieldSweep, canStepToFieldNode } from '../src/systems/fieldNodeWalk.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { getWalkableFieldTiles } from '../src/systems/fieldTileWalk.ts';
import { buildFieldRoadTilemap, roadTileToCell } from '../src/utils/fieldRoadScene.ts';
import { getFieldNodeViewModel, shadeFieldNode } from '../src/utils/fieldNodeView.ts';
import { CAVE_CELLS_PER_TILE, getCaveLightBox, paintCaveDark } from '../src/utils/caveDarkPaint.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

/**
 * 굴의 어둠과 횃불(2026-12-29, LIVING_LOOP_SPEC §2) — 어둠은 표시만이다. 횃불은 밟은 노드가 켜고, 어둠 속의 것은 그리지도 말하지도 않는다.
 */
const MINE = '버려진 광산';
const CAVES = [MINE, '어둠의 동굴'];
const map = DB.MAPS[MINE];
const layouts = CAVES.flatMap((loc) => Array.from({ length: 200 }, (_, i) => generateFieldNodeMap(loc, deriveSeed(7, 'cave', i), DB.MAPS[loc].level, DB.MAPS[loc].exits ?? [], 'plain')));

const withoutRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('굴은 Math.random을 쓰지 않는다'); };
    try { return run(); } finally { Math.random = original; }
};

test('[땅] 버려진 광산과 어둠의 동굴만 굴이고, 길 잃은 여행에서는 굴이라고 말하지 않는다', () => {
    const caves = Object.keys(DB.MAPS).filter((loc) => getFieldBiome(loc, DB.MAPS[loc]) === 'cave');
    assert.deepEqual(caves.sort(), [...CAVES].sort());
    for (const loc of CAVES) assert.equal(getFieldBiome(loc, DB.MAPS[loc], true), 'ruin');
});

test('[횃불] 층 둘마다 하나씩, 상자가 아닌 노드 곁에 서고 같은 지도면 같은 자리다', () => withoutRandom(() => {
    for (const layout of layouts) {
        const torches = planCaveTorches(layout);
        assert.deepEqual(planCaveTorches(layout), torches);
        assert.ok(torches.length >= Math.floor(layout.rows / BALANCE.FIELD_CAVE.TORCH_FLOORS), `${layout.seed}: ${torches.length}`);
        const bands = torches.map((id) => Math.floor((layout.nodes[id].row - 1) / BALANCE.FIELD_CAVE.TORCH_FLOORS));
        assert.equal(new Set(bands).size, bands.length, '두 층에 하나');
        torches.forEach((id) => assert.ok(['encounter', 'path'].includes(layout.nodes[id].kind)));
    }
}));

test('[횃불] 노드 바로 옆 칸에 서고, 길 · 물 · 소품이 아니며, 그 앞에 닿아야 켜진다(먼저 조우하지 않는다)', () => {
    for (const layout of layouts) {
        const road = generateFieldRoad(layout);
        const tilemap = buildFieldRoadTilemap(road);
        const walkable = getWalkableFieldTiles(road);
        assert.equal(road.torches.length, planCaveTorches(layout).length);
        for (const { nodeId, tile } of road.torches) {
            assert.equal(Math.abs(tile - road.nodeTiles[nodeId]), 1);
            assert.ok(!walkable.has(tile));
            const cell = roadTileToCell(road, tile);
            assert.equal(tilemap.ground[cell], 'grass');
            assert.ok(!tilemap.props.some((prop) => prop.row * tilemap.width + prop.col === cell), '그 칸에는 횃불대뿐이다');
            assert.ok(!Object.values(road.meetTiles).includes(nodeId));
        }
    }
    const forest = DB.MAPS['고요한 숲'];
    assert.equal(generateFieldRoad(generateFieldNodeMap('고요한 숲', 5, forest.level, forest.exits ?? [], 'plain')).torches, undefined, '굴이 아니면 없다');
});

test('[어둠] 밝은 곳은 입구 · 주인공 둘레 · 켠 횃불뿐이고, 횃불은 그 노드를 밟아야 켜진다', () => {
    const road = generateFieldRoad(layouts[0]);
    const [torch] = road.torches;
    const dark = getCaveLights(road, [0]);
    const lit = getCaveLights(road, [0, torch.nodeId]);
    assert.equal(lit.length, dark.length + 1);
    assert.ok(isCaveTileSeen(road, dark, road.nodeTiles[0]), '입구');
    const last = road.torches[road.torches.length - 1];
    assert.ok(!isCaveTileSeen(road, dark, last.tile));
    assert.ok(isCaveTileSeen(road, getCaveLights(road, [0, last.nodeId]), last.tile));
    assert.ok(isCaveTileSeen(road, [getCaveHeroLightAt(road, last.tile)], last.tile), '주인공이 서면 보인다');
    // 빛이 늘어서 어두워지는 곳은 없다
    for (let tile = 0; tile < road.width * road.height; tile += 1) {
        const [x, y] = [(tile % road.width) + 0.5, Math.floor(tile / road.width) + 0.5];
        assert.ok(getCaveDarkness(lit, x, y) <= getCaveDarkness(dark, x, y));
    }
});

test('[말하지 않기] 어둠 속 노드는 종류 · 기척 · 제단을 감추고 누를 수 있는지는 그대로다', () => {
    for (const layout of layouts.slice(0, 40)) {
        const field = { shape: 'node', loc: MINE, seq: 1, seed: layout.seed, pos: 0, visited: [0], openedChests: [] };
        const player = makePlayerFixture({ loc: MINE, level: 8, fieldMap: field });
        const { nodes } = getFieldNodeViewModel(player, field, getFieldNodeLayout(field, map), { canWalk: true, seasonActive: false, hideMonsters: true });
        for (const node of nodes) {
            const shaded = shadeFieldNode(node);
            if (node.state === 'current' || node.state === 'visited') { assert.equal(shaded, node); continue; }
            assert.deepEqual([shaded.kind, shaded.omen, shaded.role, shaded.tappable], ['fog', null, null, node.tappable]);
            assert.ok(shaded.label.includes(MSG.FIELD_NODE_DARK));
            ['chest', 'summit', 'encounter'].forEach((kind) => assert.ok(!shaded.label.includes(MSG.FIELD_NODE_KIND_NAME[kind]), shaded.label));
        }
    }
});

test('[걷기] 어둠이 있어도 자동 걷기는 광산 지도 전부를 끝까지 돈다', () => {
    for (const layout of layouts) {
        let field = { pos: 0, visited: [0] };
        for (let guard = 0; guard <= layout.nodes.length; guard += 1) {
            const next = planFieldSweep(layout, field);
            if (next === null) break;
            assert.ok(canStepToFieldNode(layout, field, next));
            field = { pos: next, visited: [...new Set([...field.visited, next])] };
        }
        assert.equal(field.visited.length, layout.nodes.length);
        assert.ok(planCaveTorches(layout).every((id) => field.visited.includes(id)), '다 돌면 횃불이 모두 켜진다');
    }
});

test('[그림] 빛의 가운데는 비치고 멀면 덮이며, 바뀐 자리만 다시 칠해도 전체를 칠한 것과 같다', () => {
    const road = generateFieldRoad(layouts[1]);
    const [cols, rows] = [road.width * CAVE_CELLS_PER_TILE, road.height * CAVE_CELLS_PER_TILE];
    const fixed = getCaveLights(road, [0]);
    const before = getCaveHeroLightAt(road, road.nodeTiles[0]);
    const after = getCaveHeroLightAt(road, road.nodeTiles[0] + road.width);
    const whole = { x0: 0, y0: 0, x1: cols, y1: rows };
    const partial = new Uint8ClampedArray(cols * rows * 4);
    paintCaveDark(partial, cols, whole, [...fixed, before]);
    const [a, b] = [getCaveLightBox(before, cols, rows), getCaveLightBox(after, cols, rows)];
    paintCaveDark(partial, cols, { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }, [...fixed, after]);
    const full = new Uint8ClampedArray(cols * rows * 4);
    paintCaveDark(full, cols, whole, [...fixed, after]);
    assert.deepEqual(partial, full);
    const alphaAt = (x, y) => full[(Math.floor(y * CAVE_CELLS_PER_TILE) * cols + Math.floor(x * CAVE_CELLS_PER_TILE)) * 4 + 3];
    assert.equal(alphaAt(after.x, after.y), 0);
    assert.ok(alphaAt(0.5, 0.5) >= 245);
});

test('[렌더] 광산에는 어둠 한 장과 횃불대가 있고 닫힌 상자를 말하지 않는다 — 가린 회차 · 다른 지역에는 어둠이 없다', async () => {
    const { default: FieldRoadView } = await import('../src/components/field/FieldRoadView.tsx');
    const draw = (loc, extra = {}) => {
        const base = makePlayerFixture({ loc, level: 8, settings: {}, ...extra });
        const field = createFieldMapState(base, loc);
        const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
        return renderStatic(createElement(FieldRoadView, {
            player: { ...base, fieldMap: field }, field, layout, road: generateFieldRoad(layout), canWalk: true, seasonActive: false, onNodeTap: () => {},
        }));
    };
    const mine = draw(MINE);
    assert.match(mine, /data-testid="cave-dark"/);
    assert.match(mine, /data-testid="cave-torch"[^>]*data-torch-lit="false"/);
    assert.doesNotMatch(mine, /data-torch-lit="true"/);
    assert.doesNotMatch(mine, /data-node-kind="chest"[^>]*data-node-state="ahead"/);
    for (const html of [draw(MINE, { challengeModifiers: ['blindMap'] }), draw('고요한 숲')]) {
        assert.doesNotMatch(html, /cave-dark|cave-torch|어둠 속/);
    }
});
