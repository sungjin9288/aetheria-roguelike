import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { getCompanionWork, joinCompanion } from '../src/systems/companion.ts';
import { isWaryChest } from '../src/systems/companionScent.ts';
import { COMPANION_GAP_TILES, followCompanionTrail, startCompanionTrail } from '../src/systems/companionTrail.ts';
import { isFieldChestMimic } from '../src/systems/fieldChest.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { FIELD_BIOMES } from '../src/systems/fieldBiome.ts';
import { getAltarOfferCount } from '../src/systems/fieldClimb.ts';
import { getSpurMarkLayer, paintFieldRoadMark } from '../src/utils/fieldRoadMarks.ts';
import { getCacheReward, hasFieldSpurs, planFieldSpurs, withFieldSpurs } from '../src/systems/fieldSpur.ts';
import { LAND_WORK, getFieldLandRule, planFieldLand } from '../src/systems/fieldLand.ts';
import { getWalkableFieldTiles, getWalkableNeighbors } from '../src/systems/fieldTileWalk.ts';

/**
 * 길동무가 길에서 하는 일(2026-12-29, COMPANION_LOOP_SPEC §3) — 샛길은 덤이다: 막히는 지도도, 노드를 건너뛰는 길도 만들지 않는다. 찾는 것은 한 번이고,
 * 자리와 내용은 지도 씨앗이 정한다. 경계는 상자를 여는 전이와 같은 판정이다.
 */
const NOW = 1_780_000_000_000;
const REGIONS = BALANCE.FOREST_SLICE.REGIONS;
const SEEDS = Array.from({ length: 40 }, (_, index) => index * 7919 + 3);
const layouts = new Map();
/** 같은 지도는 한 번만 만든다 — 길은 노드 지도 객체마다 캐시된다 */
const layoutOf = (loc, seed) => {
    const key = `${loc}:${seed}`;
    if (!layouts.has(key)) layouts.set(key, generateFieldNodeMap(loc, seed, DB.MAPS[loc].level, DB.MAPS[loc].exits ?? [], 'plain'));
    return layouts.get(key);
};
const makePlayer = (loc, extra = {}) => ({
    ...structuredClone(INITIAL_STATE.player), name: '시험자', level: 20, hp: 500, maxHp: 500, loc, ...extra,
    stats: { ...INITIAL_STATE.player.stats, firstChestRelic: true, ...extra.stats },
});
/** 막은 것마다 여는 길동무와 그 일 */
const OPENER = { thicket: '늑대', boulder: '슬라임', web: '화염 정령', pool: '물의 정령' };
const WORK = { thicket: 'thicket', boulder: 'boulder', web: 'glow', pool: 'freeze' };
const KINDS = Object.keys(OPENER);

test('[샛길] 자리는 같은 씨앗이면 같고, 다른 길과 닿지 않으며, 상자 · 입구 · 꼭대기 곁에는 없다', () => {
    for (const loc of REGIONS) {
        const found = {};
        for (const seed of SEEDS) {
            const layout = layoutOf(loc, seed);
            const road = generateFieldRoad(layout);
            const plan = planFieldSpurs(road, layout);
            assert.deepEqual(planFieldSpurs({ ...road }, layout), plan);
            const paths = new Set(road.tiles.flatMap((tile, index) => (tile.kind === 'path' ? [index] : [])));
            for (const { kind, nodeId, gateTile, cacheTile } of plan) {
                found[kind] = (found[kind] ?? 0) + 1;
                assert.ok(['encounter', 'path'].includes(layout.nodes[nodeId].kind));
                assert.ok(!paths.has(gateTile) && !paths.has(cacheTile));
                const touching = [cacheTile - road.width, cacheTile + road.width, cacheTile - 1, cacheTile + 1].filter((tile) => paths.has(tile));
                assert.deepEqual(touching, [], '끝 칸은 다른 길과 닿지 않는다');
            }
            assert.equal(new Set(plan.flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile])).size, plan.length * 2);
        }
        const counts = Object.values(found);
        assert.equal(counts.length, 2, `${loc}: 땅마다 두 종류다`);
        // 땅의 규칙(LAND_RULES_SPEC)이 먼저 자리를 잡는다 — 작은 지도에서는 남는 자리가 적다
        const [common, rare] = getFieldLandRule(loc) ? [0.4, 0.1] : [0.8, 0.4];
        assert.ok(Math.max(...counts) > SEEDS.length * common, `${loc}: 그 땅에 흔한 샛길이 거의 언제나 있다 (${counts})`);
        assert.ok(Math.min(...counts) > SEEDS.length * rare, `${loc} (${counts})`);
    }
});

test('[샛길] 맞는 길동무일 때만 두 칸이 걷는 칸이 되고, 노드 칸 사이를 잇는 새 길은 생기지 않는다', () => {
    for (const loc of REGIONS) for (const seed of SEEDS.slice(0, 20)) {
        const layout = layoutOf(loc, seed);
        const road = generateFieldRoad(layout);
        // 땅의 규칙(LAND_RULES_SPEC)이 여는 칸은 길동무와 무관하게 있다 — 그것까지가 기준이다
        const before = getWalkableFieldTiles(withFieldSpurs(road, layout, null));
        const landRule = planFieldLand(road, layout)?.rule;
        for (const work of [null, 'scent', 'altar']) assert.deepEqual(getWalkableFieldTiles(withFieldSpurs(road, layout, work)), before);
        for (const opens of KINDS) {
            if (landRule && LAND_WORK[landRule] === WORK[opens]) continue;
            const open = withFieldSpurs(road, layout, WORK[opens]);
            const after = getWalkableFieldTiles(open);
            const added = [...after].filter((tile) => !before.has(tile));
            const mine = planFieldSpurs(road, layout).filter(({ kind }) => kind === opens);
            assert.deepEqual(new Set(added), new Set(mine.flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile])));
            assert.ok([...before].every((tile) => after.has(tile)));
            for (const { cacheTile, gateTile } of mine) {
                assert.deepEqual(getWalkableNeighbors(open, cacheTile), [gateTile], '끝은 막다른 칸이다');
                assert.deepEqual(getWalkableNeighbors(open, gateTile).filter((tile) => tile !== cacheTile).length, 1, '들어가는 곳은 하나다');
            }
            assert.deepEqual(open.nodeTiles, road.nodeTiles);
        }
    }
});

/** 샛길이 있는 지도에서 그 곁 노드를 밟은 상태 */
const besideSpur = (loc, kind, companion = OPENER[kind]) => {
    for (let explores = 0; explores < 60; explores += 1) {
        const player = joinCompanion(makePlayer(loc, { stats: { explores } }), companion);
        const field = createFieldMapState(player, loc);
        const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
        const spur = planFieldSpurs(generateFieldRoad(layout), layout).find((one) => one.kind === kind);
        if (spur) return { spur, state: { ...structuredClone(INITIAL_STATE), gameState: GS.IDLE, player: { ...player, fieldMap: { ...field, pos: spur.nodeId, visited: [0, spur.nodeId] } } } };
    }
    throw new Error(`${loc} ${kind} 샛길이 없다`);
};
const open = (state, nodeId) => gameReducer(state, { type: AT.FIELD_OPEN_CACHE, payload: { nodeId, now: NOW } });

test('[찾기] 맞는 길동무와 곁 노드를 밟았을 때 한 번이고, 그 밖에는 같은 상태다', () => {
    for (const [loc, kind] of [['고요한 숲', 'thicket'], ['고요한 숲', 'boulder'], ['버려진 광산', 'boulder'], ['버려진 광산', 'thicket'], ['신성한 호수', 'pool'], ['화염의 협곡', 'pool'], ['북부 설원', 'web'], ['공허의 회랑', 'web'], ['마왕성', 'pool']]) {
        const { spur, state } = besideSpur(loc, kind);
        const once = open(state, spur.nodeId);
        const reward = getCacheReward(state.player.fieldMap, spur.nodeId);
        assert.deepEqual(once.player.fieldMap.caches, [spur.nodeId]);
        assert.equal(once.player.gold, state.player.gold + reward.gold);
        assert.equal(once.player.inv.length, state.player.inv.length + reward.items.length);
        assert.equal(once.player.exp, state.player.exp);
        assert.equal(open(once, spur.nodeId), once, '두 번 찾지 않는다');
        const { player } = state;
        const changed = (patch) => ({ ...state, player: { ...player, ...patch } });
        for (const other of [
            changed({ companions: undefined }),
            joinedAs(state, kind === 'thicket' ? '슬라임' : '늑대'),
            changed({ fieldMap: { ...player.fieldMap, pos: 0, visited: [0] } }),
            changed({ settings: { ...player.settings, forestSlice: false } }),
            changed({ settings: { ...player.settings, fieldRoadPrototype: false } }),
            changed({ challengeModifiers: ['blindMap'] }),
            { ...state, gameState: GS.COMBAT },
        ]) assert.equal(open(other, spur.nodeId), other);
        assert.equal(open(state, -1), state);
    }
});
const joinedAs = (state, name) => ({ ...state, player: joinCompanion(state.player, name) });

test('[자리] 새 전투가 서는 사냥 지역마다 있고, 새 전투를 끈 게임 · 심연 · 마을에는 없다', () => {
    for (const loc of REGIONS) assert.equal(hasFieldSpurs(makePlayer(loc)), true, loc);
    for (const loc of ['시작의 마을', '혼돈의 심연']) assert.equal(hasFieldSpurs(makePlayer(loc)), false, loc);
    assert.equal(hasFieldSpurs(makePlayer('고요한 숲', { settings: { forestSlice: false } })), false);
});

test('[그림] 막은 것마다 그림이 다르고, 설원의 거미줄은 눈벽이며, 언 웅덩이는 물이 아니다', () => {
    const paint = (layer, biome) => Buffer.from(paintFieldRoadMark(layer, biome).data).toString('base64');
    for (const biome of FIELD_BIOMES) {
        const all = [...KINDS.map((kind) => getSpurMarkLayer({ kind, open: false }, biome)), 'poolIce'].map((layer) => paint(layer, biome));
        assert.equal(new Set(all).size, all.length, biome);
        assert.equal(getSpurMarkLayer({ kind: 'web', open: false }, biome), biome === 'frost' ? 'snowWall' : 'web');
    }
});

test('[원소] 드문 원소는 가까운 원소의 일을 한다 — 바람은 자연, 에테르는 빛, 물리는 대지', () => {
    assert.deepEqual(['바람 드레이크', '살아있는 마법서', '돌 거인'].map((name) => [DB.MONSTERS[name].resistance, getCompanionWork(name)]), [['바람', 'thicket'], ['에테르', 'altar'], ['물리', 'boulder']]);
});

test('[제단] 빛의 길동무와 오르면 축복이 하나 더 보이고, 맑은 차와 겹치지 않는다', () => {
    const { ALTAR_OFFER_COUNT, EXTRA_OFFERS } = BALANCE.FOREST_SLICE;
    const alone = makePlayer('신성한 호수');
    const withMeal = (player) => ({ ...player, meal: { id: 'tea', mapSeed: 1 }, fieldMap: { ...createFieldMapState(player, player.loc), seed: 1 } });
    const light = joinCompanion(alone, '성스러운 물고기');
    assert.equal(getAltarOfferCount(alone), ALTAR_OFFER_COUNT);
    assert.equal(getAltarOfferCount(joinCompanion(alone, '늑대')), ALTAR_OFFER_COUNT);
    assert.equal(getAltarOfferCount(light), ALTAR_OFFER_COUNT + EXTRA_OFFERS);
    assert.equal(getAltarOfferCount(withMeal(light)), ALTAR_OFFER_COUNT + EXTRA_OFFERS);
});

test('[경계] 어둠의 길동무만, 열지 않은 미믹 상자 앞에서만 경계한다', () => {
    const loc = '신성한 호수';
    let mimics = 0;
    for (let explores = 0; explores < 80; explores += 1) {
        const player = joinCompanion(makePlayer(loc, { stats: { explores } }), '광산 박쥐');
        const field = createFieldMapState(player, loc);
        const on = { ...player, fieldMap: field };
        for (const { chestId } of getFieldNodeLayout(field, DB.MAPS[loc]).nodes) {
            if (chestId === undefined) continue;
            const mimic = isFieldChestMimic(loc, field.seed, chestId);
            mimics += mimic ? 1 : 0;
            assert.equal(isWaryChest(on, chestId), mimic);
            assert.equal(isWaryChest(joinCompanion(on, '늑대'), chestId), false);
            assert.equal(isWaryChest({ ...on, fieldMap: { ...field, openedChests: [chestId] } }, chestId), false);
        }
    }
    assert.ok(mimics > 0, '미믹이 있는 표본이다');
});

test('[따라 걷기] 언제나 한 칸 안쪽 뒤에 서고, 주인공이 멀리 뛰면 곁에 다시 선다', () => {
    const layout = layoutOf('고요한 숲', 3);
    const road = generateFieldRoad(layout);
    let trail = startCompanionTrail(road, road.nodeTiles[0]);
    const hero = trail.points.at(-1);
    for (let i = 1; i <= 80; i += 1) {
        const here = i <= 40 ? { x: hero.x, y: hero.y - i * 0.1 } : { x: hero.x + (i - 40) * 0.1, y: hero.y - 4 };
        trail = followCompanionTrail(trail, here);
        const gap = Math.hypot(trail.at.x - here.x, trail.at.y - here.y);
        assert.ok(gap <= COMPANION_GAP_TILES + 1e-6 && gap > 0.6, `${i}: ${gap}`);
        assert.ok(trail.points.length < 20, '자취가 쌓이지 않는다');
    }
    assert.equal(trail.facing, 'right');
    const jumped = followCompanionTrail(trail, { x: hero.x + 9, y: hero.y + 9 });
    assert.ok(Math.hypot(jumped.at.x - hero.x - 9, jumped.at.y - hero.y - 9) <= COMPANION_GAP_TILES + 1e-6);
});
