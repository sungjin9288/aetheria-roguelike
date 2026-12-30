import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { getCompanionWork, joinCompanion } from '../src/systems/companion.ts';
import { planClimb } from '../src/systems/fieldClimb.ts';
import { getFieldBiome } from '../src/systems/fieldBiome.ts';
import { ICE_BOARDS, LAND_WORK, getFieldLandRule, getFieldLandTiles, planFieldLand } from '../src/systems/fieldLand.ts';
import { getRiftCrossing, getRiftReturn, getSlideTile, isIceTile, isSlickTile } from '../src/systems/fieldLandWalk.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { getFieldRoadAtmosphere } from '../src/systems/fieldRoadAtmosphere.ts';
import { getCacheReward, getCrustSide, withFieldSpurs } from '../src/systems/fieldSpur.ts';
import { getWalkableFieldTiles, getWalkableNeighbors } from '../src/systems/fieldTileWalk.ts';
import { createStickDriver, createTapDriver } from '../src/systems/fieldWalkDrivers.ts';
import { getStageToasts } from '../src/utils/stageToast.ts';
import { buildFieldRoadTilemap, roadTileToCell } from '../src/utils/fieldRoadScene.ts';

/**
 * 땅의 규칙 다섯(2026-12-30, LAND_RULES_SPEC) — 물레 · 열쇠와 문 · 굳은 용암 · 빙판 · 짝 돌기둥. 샛길에만 걸리므로 본길과 노드는 그대로이고, 길동무 없이도
 * 모두 찾을 수 있으며, 어느 칸에서도 본길로 돌아온다.
 */
const NOW = 1_780_000_000_000;
const REGIONS = BALANCE.FIELD_MAP_REGIONS.filter((loc) => getFieldLandRule(loc) !== null);
const SEEDS = Array.from({ length: 20 }, (_, index) => index * 7919 + 3);
const RULES = ['flood', 'door', 'crust', 'ice', 'rift'];
const maps = REGIONS.flatMap((loc) => SEEDS.map((seed) => {
    const layout = generateFieldNodeMap(loc, seed, DB.MAPS[loc].level, DB.MAPS[loc].exits ?? [], 'plain');
    const road = generateFieldRoad(layout);
    return { loc, seed, layout, road, plan: planFieldLand(road, layout) };
}));
const planned = maps.filter(({ plan }) => plan);
const ofRule = (rule) => planned.filter(({ plan }) => plan.rule === rule);

test('[자리] 다섯 규칙이 모두 있고, 규칙이 있는 땅의 지도 대부분에 서며, 같은 씨앗이면 같다', () => {
    assert.deepEqual([...new Set(REGIONS.map(getFieldLandRule))].sort(), [...RULES].sort());
    for (const loc of REGIONS) {
        const count = planned.filter((map) => map.loc === loc).length;
        assert.ok(count >= SEEDS.length * 0.75, `${loc} ${count}/${SEEDS.length}`);
    }
    for (const { road, layout, plan } of planned) assert.deepEqual(planFieldLand({ ...road }, layout), plan);
    for (const loc of ['고요한 숲', '버려진 광산']) assert.equal(getFieldLandRule(loc), null, '숲과 굴에는 새 규칙이 없다');
});

test('[본길] 노드 · 이음 · 본길의 칸은 그대로이고, 땅의 칸은 자기 노드 하나에만 닿는다', () => {
    for (const { road, layout, plan, loc, seed } of planned) {
        const base = getWalkableFieldTiles(road);
        const land = new Set(getFieldLandTiles(plan));
        const nodes = new Map([...plan.spurs, ...(plan.device ? [plan.device] : [])].map((one) => [one.nodeId, one]));
        for (const progress of [{ visited: [] }, { visited: [plan.keyNode ?? 0], sluice: true }]) for (const work of [null, LAND_WORK[plan.rule]]) {
            const open = withFieldSpurs(road, layout, work, progress);
            const walkable = getWalkableFieldTiles(open);
            assert.deepEqual(open.nodeTiles, road.nodeTiles);
            assert.equal(open.edgeRoutes, road.edgeRoutes);
            assert.ok([...base].every((tile) => walkable.has(tile)));
            for (const tile of land) {
                assert.ok(!base.has(tile), `${loc} ${seed}`);
                if (!walkable.has(tile)) continue;
                const touched = getWalkableNeighbors(open, tile).filter((near) => !land.has(near));
                for (const near of touched) assert.ok([...nodes.keys()].some((id) => road.nodeTiles[id] === near), `${loc} ${seed}: 노드가 아닌 길과 닿는다`);
                assert.ok(touched.length <= 1);
            }
        }
    }
});

/** 빙판을 막힐 때까지 미끄러진다 — 멈춘 칸 */
const slide = (road, from, tile) => {
    let [last, at] = [from, tile];
    for (let next = getSlideTile(road, last, at); next !== null; next = getSlideTile(road, last, at)) [last, at] = [at, next];
    return at;
};
/** `start`에서 미끄러지며 멈출 수 있는 칸 → 미끄러진 횟수 */
const reach = (road, start) => {
    const seen = new Map([[start, 0]]);
    const queue = [start];
    while (queue.length > 0) {
        const at = queue.shift();
        for (const to of getWalkableNeighbors(road, at)) {
            if (!isIceTile(road, to) && !isIceTile(road, at)) continue;
            const stop = slide(road, at, to);
            if (!seen.has(stop)) {
                seen.set(stop, seen.get(at) + 1);
                queue.push(stop);
            }
        }
    }
    return seen;
};

test('[빙판] 여러 번 미끄러져야 끝에 닿고, 멈추는 어느 칸에서도 어귀로 나온다 — 판마다', () => {
    const boards = new Set();
    for (const { road, layout, plan } of ofRule('ice')) {
        const open = withFieldSpurs(road, layout, null);
        const [{ gateTile, cacheTile }] = plan.spurs;
        const stops = reach(open, gateTile);
        assert.ok(stops.get(cacheTile) >= 2, `한 번에 닿지 않는다 (${stops.get(cacheTile)})`);
        for (const stop of stops.keys()) assert.ok(reach(open, stop).has(gateTile), '나올 수 없는 칸');
        boards.add(`${plan.ice.slick.length}:${plan.ice.rocks.length}`);
        // 화염 길동무가 녹이면 그냥 걷는다
        assert.ok(!isSlickTile(withFieldSpurs(road, layout, 'glow'), plan.ice.slick[0]));
    }
    assert.ok(boards.size >= 3, [...boards].join(' '));
    for (const { rows } of ICE_BOARDS) assert.equal(rows.join('').split('C').length, 2);
});

test('[빙판] 누르면 한 번만 미끄러지고, 밖을 누르면 조심히 걸어 나오며, 조이스틱은 미는 쪽으로만 나선다', () => {
    for (const { road, layout, plan } of ofRule('ice')) {
        const open = withFieldSpurs(road, layout, null);
        const [{ nodeId, gateTile, cacheTile }] = plan.spurs;
        const map = () => ({ road: open, layout, visited: layout.nodes.map(({ id }) => id) });
        const tap = createTapDriver(map, cacheTile, () => {});
        assert.equal(tap.slides(), true);
        const first = tap.next(gateTile);
        assert.ok(isIceTile(open, first));
        assert.equal(tap.next(slide(open, gateTile, first)), 'done');
        const out = createTapDriver(map, open.nodeTiles[nodeId], () => {});
        assert.equal(out.slides(), false);
        let at = plan.ice.slick[0];
        for (let step = 0; step < 12 && at !== open.nodeTiles[nodeId]; step += 1) at = out.next(at);
        assert.equal(at, open.nodeTiles[nodeId]);
        const stick = createStickDriver(() => open, () => {}, () => {});
        assert.equal(stick.slides(), true);
        const corner = [...reach(open, gateTile).keys()].find((tile) => isSlickTile(open, tile));
        for (const vector of [{ x: 1, y: 0 }, { x: -1, y: 0 }]) {
            stick.aim(vector);
            const to = stick.next(corner, false);
            assert.ok(to === null || Math.abs(to - corner) === 1, '옆으로 밀면 옆으로만 간다');
        }
    }
});

test('[돌기둥] 돌기둥에 들어서면 외딴 칸으로 건너가고, 떠나려 하면 돌아온다 — 길동무가 이으면 걸어 다닌다', () => {
    for (const { road, layout, plan } of ofRule('rift')) {
        const open = withFieldSpurs(road, layout, null);
        const [{ gateTile, cacheTile }] = plan.spurs;
        const { nodeId, tile } = plan.device;
        assert.deepEqual(getWalkableNeighbors(open, cacheTile), [], '걸어서는 닿지 못한다');
        assert.equal(getRiftCrossing(open, road.nodeTiles[nodeId], tile), cacheTile);
        assert.equal(getRiftCrossing(open, tile, tile), null, '돌아와 선 돌기둥은 다시 건너지 않는다');
        assert.equal(getRiftReturn(open, cacheTile), tile);
        const bridged = withFieldSpurs(road, layout, 'thicket');
        assert.deepEqual(getWalkableNeighbors(bridged, cacheTile), [gateTile]);
        assert.equal(getRiftReturn(bridged, cacheTile), null);
    }
});

const makeState = (loc, extra = {}) => {
    const base = { ...structuredClone(INITIAL_STATE.player), name: '시험자', level: 20, hp: 500, maxHp: 500, loc, ...extra };
    const player = { ...base, stats: { ...base.stats, firstChestRelic: true } };
    for (let explores = 0; explores < 60; explores += 1) {
        const field = createFieldMapState({ ...player, stats: { ...player.stats, explores } }, loc);
        const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
        const plan = planFieldLand(generateFieldRoad(layout), layout);
        if (plan) return { state: { ...INITIAL_STATE, player: { ...player, fieldMap: field } }, plan, layout, field };
    }
    throw new Error(`${loc}: 땅의 규칙이 선 지도가 없다`);
};
const withField = (state, patch) => ({ ...state, player: { ...state.player, fieldMap: { ...state.player.fieldMap, ...patch } } });
const find = (state, nodeId) => gameReducer(state, { type: AT.FIELD_OPEN_CACHE, payload: { nodeId, now: NOW } });
const turn = (state) => gameReducer(state, { type: AT.FIELD_TURN_SLUICE, payload: { seq: state.player.fieldMap.seq, now: NOW } });

test('[물레] 돌릴 때마다 마른 샛길과 잠긴 샛길이 바뀌고, 두 곳을 모두 찾을 수 있다', () => {
    const { state, plan } = makeState('신성한 호수');
    const [first, second] = plan.spurs.map(({ nodeId }) => nodeId);
    assert.equal(turn(state), state, '물레 곁 노드를 밟기 전에는 돌지 않는다');
    const ready = withField(state, { visited: [0, first, second, plan.device.nodeId] });
    assert.equal(find(ready, second), ready);
    const one = find(ready, first);
    assert.deepEqual(one.player.fieldMap.caches, [first]);
    const turned = turn(one);
    assert.equal(turned.player.fieldMap.sluice, true);
    assert.deepEqual(find(turned, second).player.fieldMap.caches, [first, second]);
    const back = turn(turned);
    assert.ok(!('sluice' in back.player.fieldMap));
    const told = (from, to) => getStageToasts(from.player, to.player).map(({ kind }) => kind);
    assert.deepEqual([told(one, turned), told(turned, back), told(turned, turned)], [['waterwheel'], ['waterwheel'], []]);
    assert.equal(find(back, second), back);
    const other = gameReducer(ready, { type: AT.FIELD_TURN_SLUICE, payload: { seq: -1, now: NOW } });
    assert.equal(other, ready, '다른 지도의 물레다');
});

test('[문] 열쇠의 조우를 지나면 한 번 알리고 문이 열린다 — 그 전에는 잠겨 있다', () => {
    const { state, plan, layout } = makeState('고대 마법 탑');
    const [{ nodeId }] = plan.spurs;
    const key = plan.keyNode;
    assert.notEqual(key, nodeId);
    assert.equal(layout.nodes[key].kind, 'encounter');
    for (const map of ofRule('door')) assert.ok(!planClimb(map.layout).altarFloors.includes(map.layout.nodes[map.plan.keyNode].row), '제단 층에는 열쇠가 없다');
    const near = withField(state, { visited: layout.nodes.map(({ id }) => id).filter((id) => id !== key && id !== layout.summit), pos: 0 });
    assert.equal(find(near, nodeId), near);
    const passed = gameReducer(near, { type: AT.FIELD_STEP, payload: { nodeId: key, now: NOW } });
    const told = (one) => one.logs.filter(({ text }) => text.includes('열쇠')).length;
    assert.equal(told(passed) - told(near), 1);
    assert.deepEqual(getStageToasts(near.player, passed.player).filter(({ kind }) => kind === 'key').length, 1, '줄이 없는 휴대폰 화면에서도 열쇠가 보인다');
    const opened = find({ ...withField(passed, { pending: null }), gameState: near.gameState }, nodeId);
    assert.deepEqual(opened.player.fieldMap.caches, [nodeId]);
});

test('[굳은 용암] 한쪽을 찾으면 다른 쪽이 무너진다 — 하나는 골드, 하나는 재료이고 냉기 길동무는 둘 다 건넌다', () => {
    const { state, plan, layout } = makeState('용암 지대');
    const [gold, materials] = plan.spurs.map(({ nodeId }) => nodeId);
    const road = generateFieldRoad(layout);
    const ready = withField(state, { visited: [0, gold, materials] });
    for (const [mine, other] of [[gold, materials], [materials, gold]]) {
        const found = find(ready, mine);
        assert.deepEqual(found.player.fieldMap.caches, [mine]);
        assert.equal(find(found, other), found);
        assert.ok(getWalkableFieldTiles(withFieldSpurs(road, layout, null, found.player.fieldMap)).has(plan.spurs.find(({ nodeId }) => nodeId === mine).gateTile), '돌아갈 길은 남는다');
    }
    for (const loc of REGIONS.filter((one) => getFieldLandRule(one) === 'crust')) assert.equal(getCacheReward({ loc, seed: 7 }, 3, 'materials').items.length, 2, `${loc}: 재료 쪽이 빈손이다`);
    const field = ready.player.fieldMap;
    const reward = (nodeId) => getCacheReward(field, nodeId, getCrustSide(road, layout, nodeId));
    assert.deepEqual([reward(gold).items.length, reward(materials).items.length, reward(materials).gold], [0, 2, 0]);
    assert.equal(reward(gold).gold, getCacheReward(field, gold).gold * 2);
    const name = Object.keys(DB.MONSTERS).find((one) => getCompanionWork(one) === 'freeze');
    const friend = { ...ready, player: { ...ready.player, ...joinCompanion(ready.player, name) } };
    assert.equal(find(find(friend, gold), materials).player.fieldMap.caches.length, 2);
});

test('[없는 곳] 새 전투를 껐거나 길 지도를 껐거나 길 잃은 여행이면 땅의 규칙이 듣지 않는다', () => {
    for (const patch of [{ settings: { forestSlice: false } }, { settings: { fieldRoadPrototype: false } }, { challengeModifiers: ['blindMap'] }]) {
        const { state, plan } = makeState('신성한 호수', patch);
        const ready = withField(state, { visited: [0, ...plan.spurs.map(({ nodeId }) => nodeId), plan.device.nodeId] });
        assert.equal(turn(ready), ready);
        assert.equal(find(ready, plan.spurs[0].nodeId), ready);
    }
});

test('[실내] 여섯 곳은 돌바닥이고 횃불 · 하루의 빛 · 비가 없으며, 길 잃은 여행에서는 다른 곳과 같다', () => {
    const { REGIONS } = BALANCE.FIELD_HALL;
    assert.deepEqual(Object.keys(DB.MAPS).filter((loc) => getFieldBiome(loc, DB.MAPS[loc]) === 'hall').sort(), [...REGIONS].sort());
    for (const loc of REGIONS) {
        assert.ok(BALANCE.FIELD_MAP_REGIONS.includes(loc), loc);
        assert.equal(getFieldBiome(loc, DB.MAPS[loc], true), 'ruin', loc);
        for (let seed = 1; seed <= 40; seed += 1) {
            for (const chapter of [null, 1, 5, 8]) {
                const sky = getFieldRoadAtmosphere({ seed, loc }, 'hall', chapter);
                assert.equal(sky.time, 'day', `${loc} ${chapter}장`);
                assert.ok(['clear', 'motes'].includes(sky.weather), `${loc} ${sky.weather}`);
            }
        }
        const layout = generateFieldNodeMap(loc, 1, DB.MAPS[loc].level, DB.MAPS[loc].exits ?? [], 'plain');
        assert.equal(generateFieldRoad(layout).torches?.length ?? 0, 0, loc);
    }
});

test('[그림] 빙판 · 바위 · 물레 · 돌기둥이 놓이는 칸에는 나무도 연못도 없다', () => {
    for (const rule of ['flood', 'ice', 'rift']) {
        for (const { road, layout } of ofRule(rule)) {
            const open = withFieldSpurs(road, layout, null);
            const map = buildFieldRoadTilemap(open);
            const placed = new Set(map.props.map(({ col, row }) => row * map.width + col));
            const { slick, rocks, device } = open.land;
            for (const tile of [...slick, ...rocks, ...(device ? [device.tile] : [])]) {
                const cell = roadTileToCell(open, tile);
                assert.ok(!placed.has(cell), `${layout.loc} ${rule}: 겹친 조각`);
                assert.notEqual(map.ground[cell], 'water', `${layout.loc} ${rule}: 연못`);
            }
        }
    }
});
