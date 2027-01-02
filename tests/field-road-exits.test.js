// 2026-12 걸어 나가는 출구(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.5) — 넓은 지도 화면의 꼭대기 마당은 카드 대신 위로 난 길이다.
// 길만 더한다: 지금 칸 · 노드의 번호와 걷는 규칙은 그대로이고, 떠나는 판정은 리듀서(`AT.FIELD_SUMMIT`)다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { useFieldMap } from '../src/hooks/useFieldMap.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad, getFieldRoadFocusX, getFieldRoadFocusY, FIELD_ROAD_NODE_HALF_PX } from '../src/systems/fieldRoad.ts';
import { MAX_ROAD_EXITS, getRoadExitAt, openFieldRoad } from '../src/systems/fieldRoadExits.ts';
import { getFieldTileNode, getFieldTilePath, getWalkableFieldTiles, getWalkableNeighbors } from '../src/systems/fieldTileWalk.ts';
import { createTapDriver } from '../src/systems/fieldWalkDrivers.ts';
import { TALL_PROP_KINDS, buildFieldRoadTilemap, roadTileToCell } from '../src/utils/fieldRoadScene.ts';
import { WORLD_SKIRT_TOP_ROWS, extendRoadTilemap } from '../src/utils/worldRoadScene.ts';
import { mountHook } from './helpers/liveHook.mjs';
import { makePlayerFixture } from './helpers/render.ts';

const SEEDS = [1, 2, 3, 4, 5, 6];
/** 지역 × 씨앗의 모든 지도 — [이름, 지도, 원래 길, 출구를 이은 길] */
const EVERY = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => SEEDS.map((seed) => {
    const field = { ...createFieldMapState(makePlayerFixture({ loc }), loc), seed };
    const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
    const road = generateFieldRoad(layout);
    // 숲길 캐시가 작다 — 여기서 함께 만들어 둔다
    return { name: `${loc}#${seed}`, layout, road, open: openFieldRoad(road, layout) };
}));
const rowOf = (road, tile) => Math.floor(tile / road.width);

test('출구마다 길이 하나씩이고, 원래 지도의 칸 · 노드 · 길은 그대로다 — 지도 지역 전부', () => {
    for (const { name, layout, road, open } of EVERY) {
        assert.ok(layout.exits.length <= MAX_ROAD_EXITS, `${name}: 출구 ${layout.exits.length}개`);
        assert.deepEqual(open.exits.map(({ to }) => to), layout.exits, name);
        assert.equal(new Set(open.exits.map(({ tile }) => tile)).size, layout.exits.length, `${name}: 끝 칸이 겹치지 않는다`);
        assert.equal(openFieldRoad(road, layout), open, '같은 길이면 같은 객체');
        assert.deepEqual([open.width, open.nodeTiles, open.edgeRoutes], [road.width, road.nodeTiles, road.edgeRoutes], name);
        assert.equal(road.exits, undefined, '원래 길을 고치지 않는다');
        const before = getWalkableFieldTiles(road);
        const after = getWalkableFieldTiles(open);
        for (const tile of before) assert.ok(after.has(tile), `${name}: 걷던 칸 ${tile}`);
        const summitRow = rowOf(road, road.nodeTiles[layout.summit]);
        for (const tile of after) if (!before.has(tile)) assert.ok(rowOf(road, tile) > summitRow, `${name}: 새 칸은 마당 위쪽 줄뿐이다`);
    }
});

test('마당을 밟지 않고는 출구에 닿지 못하고, 마당에서는 다른 출구를 지나지 않고 닿는다', () => {
    for (const { name, layout, open } of EVERY) {
        const summit = open.nodeTiles[layout.summit];
        for (const { to, tile } of open.exits) {
            const label = `${name} → ${to}`;
            const path = getFieldTilePath(open, summit, tile);
            assert.ok(path.length > 0 && path.at(-1) === tile, label);
            assert.deepEqual(path.slice(0, -1).filter((step) => getRoadExitAt(open, step)), [], label);
            assert.equal(getWalkableNeighbors(open, tile).length, 1, `${label}: 길의 끝이다`);
            assert.equal(getFieldTileNode(open, tile), null, label);
            const climb = getFieldTilePath(open, open.nodeTiles[layout.entrance], tile);
            assert.ok(climb.some((step) => getFieldTileNode(open, step) === layout.summit), `${label}: 마당을 거친다`);
            assert.equal(getRoadExitAt(open, tile), to);
        }
        assert.equal(getRoadExitAt(open, summit), null);
    }
});

test('그림: 출구마다 푯말이 잔디에 서고, 위로 난 길은 숲 속으로 이어지며, 길 위에는 아무것도 서지 않는다', () => {
    for (const { name, open } of EVERY) {
        const tilemap = buildFieldRoadTilemap(open);
        const wide = extendRoadTilemap(tilemap);
        for (const { to, tile, signTile } of open.exits) {
            const sign = roadTileToCell(open, signTile);
            assert.equal(tilemap.ground[sign], 'grass', `${name} → ${to}`);
            assert.ok(tilemap.props.some((prop) => prop.kind === 'sign' && prop.row * open.width + prop.col === sign), `${name} → ${to}: 푯말`);
            assert.ok(!tilemap.props.some((prop) => TALL_PROP_KINDS.includes(prop.kind) && prop.row * open.width + prop.col === sign + open.width), `${name} → ${to}: 푯말 앞에 나무가 없다`);
            const cell = roadTileToCell(open, tile);
            if (cell >= open.width) continue;
            for (let row = 0; row < WORLD_SKIRT_TOP_ROWS; row += 1) assert.equal(wide.ground[row * open.width + cell], 'path', `${name} → ${to}`);
        }
        for (const prop of tilemap.props) if (prop.kind !== 'gate') assert.equal(tilemap.ground[prop.row * open.width + prop.col], 'grass', name);
    }
});

test('좁은 휴대폰(375 × 667)의 마당에서 출구가 모두 화면 안이다', () => {
    const [viewWidth, viewHeight, size, topInset, bottomInset] = [375, 667, 48, 120, 150];
    for (const { name, layout, open } of EVERY) {
        const summit = open.nodeTiles[layout.summit];
        const viewTiles = viewWidth / size;
        const left = getFieldRoadFocusX(open, summit, [], viewTiles, 0.5) - viewTiles / 2;
        const heroY = (WORLD_SKIRT_TOP_ROWS + open.height - 1 - rowOf(open, summit) + 0.5) * size;
        const rise = open.height - 1 - rowOf(open, summit);
        const top = getFieldRoadFocusY({ viewHeight, heroY, riseY: rise * size, ratio: 0.62, topInset, bottomInset });
        assert.ok(heroY - top + FIELD_ROAD_NODE_HALF_PX <= viewHeight - bottomInset, `${name}: 주인공`);
        for (const { to, tile } of open.exits) {
            const x = (tile % open.width) + 0.5 - left;
            assert.ok(x >= 0.5 && x <= viewTiles - 0.5, `${name} → ${to}: 가로 ${x}`);
            const y = heroY - (rowOf(open, tile) - rowOf(open, summit)) * size - top;
            assert.ok(y - FIELD_ROAD_NODE_HALF_PX >= topInset, `${name} → ${to}: 세로 ${y}`);
        }
    }
});

const LOC = '고요한 숲';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('길 끝까지 걸어 나가면 한 번 떠나고, 마당 안을 걷거나 돌아서면 떠나지 않는다', async () => {
    const player = makePlayerFixture({ name: '걷는 사람', loc: LOC, level: 12, hp: 80, maxHp: 120 });
    const fresh = createFieldMapState(player, LOC);
    const layout = getFieldNodeLayout(fresh, DB.MAPS[LOC]);
    const field = { ...fresh, pos: layout.summit, visited: layout.nodes.map(({ id }) => id) };
    const choices = [];
    const props = {
        state: { gameState: GS.IDLE, player: { ...player, fieldMap: field }, enemy: null, currentEvent: null, pendingRelics: null, postCombatResult: null, isAiThinking: false },
        actions: { fieldEnter() {}, fieldStepNode() {}, fieldSummit: (seq, choice) => choices.push([seq, choice]), fieldStartAuto() {}, processFieldPending: async () => {}, combat() {}, clearPostCombat() {} },
        addLog() {}, blocked: false, paused: false, seasonActive: false, walkOut: true,
        // 한 칸 9ms
        timeScale: 0.05,
    };
    const hook = await mountHook(useFieldMap, props);
    try {
        const { road } = hook.value().node;
        const [exit] = road.exits;
        const walkTo = (goal) => hook.run(() => hook.value().node.drive(createTapDriver(() => ({ road, layout, visited: field.visited }), goal, () => undefined)));
        const path = getFieldTilePath(road, road.nodeTiles[layout.summit], exit.tile);
        await walkTo(path.at(-2));
        await hook.run(() => wait(250));
        assert.equal(hook.value().node.tile, path.at(-2));
        assert.deepEqual(choices, [], '끝 칸 앞에서는 떠나지 않는다');
        await walkTo(exit.tile);
        await hook.run(() => wait(250));
        assert.deepEqual(choices, [[field.seq, { kind: 'exit', to: exit.to }]]);
        // 거부된 채(들어갈 수 없는 지역) 서 있어도 다시 묻지 않고, 돌아서 걸어 나올 수 있다
        await hook.render({ ...props, state: { ...props.state } });
        await walkTo(road.nodeTiles[layout.summit]);
        await hook.run(() => wait(250));
        assert.equal(hook.value().node.tile, road.nodeTiles[layout.summit]);
        assert.equal(choices.length, 1);
        // 넓은 지도 화면을 끄면 없어진 길 위에 남지 않는다
        await walkTo(path.at(-2));
        await hook.run(() => wait(250));
        await hook.render({ ...props, walkOut: false });
        assert.equal(hook.value().node.road.exits, undefined);
        assert.equal(hook.value().node.tile, road.nodeTiles[layout.summit]);
    } finally {
        await hook.unmount();
    }
});
