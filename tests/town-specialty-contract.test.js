import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import TownMealSheet from '../src/components/world/TownMealSheet.tsx';
import { MEAL_PIXEL } from '../src/components/ui/pixelIconNames.ts';
import { PIXEL_ICONS } from '../src/components/ui/pixelIconMaps.ts';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { TOWN_GUESTS, TOWN_GUEST_IDS, TOWN_LIFE_TEXT, TOWN_MEALS, TOWN_MEAL_IDS } from '../src/data/townLife.ts';
import { TOWN_MAPS } from '../src/data/townMaps.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { CombatEngine } from '../src/systems/CombatEngine.ts';
import { markSliceAction } from '../src/systems/blessingTurn.ts';
import { getWaryText, isWaryChest } from '../src/systems/companionScent.ts';
import { isFieldChestMimic } from '../src/systems/fieldChest.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { findOpenSpur, planFieldSpurs, withFieldSpurs } from '../src/systems/fieldSpur.ts';
import { getWalkableFieldTiles } from '../src/systems/fieldTileWalk.ts';
import { getPackCompanions } from '../src/systems/forestSlice.ts';
import { raiseGuard } from '../src/systems/sliceGuard.ts';
import { calculateFullStats } from '../src/utils/statsCalculator.ts';
import { settleSliceAction } from '../src/systems/sliceTurn.ts';
import { getLostGuest } from '../src/systems/townGuest.ts';
import { bindMeal, getMealMenu, isMealActive, isMerchantInvited } from '../src/systems/townMeal.ts';
import { getTownSpotAt, getTownWorld } from '../src/systems/townWalk.ts';
import { buildFieldRoadTilemap, clearStandingTile, getSolidRoadTiles } from '../src/utils/fieldRoadScene.ts';
import { getTownGuestsHere } from '../src/utils/townPeople.ts';
import { getMerchantRoll, shouldMeetMerchant, startMerchantVisit } from '../src/utils/wanderingMerchant.ts';
import { renderStatic } from './helpers/render.ts';

/** 마을 다섯의 특기와 데려올 사람(2026-12-31, LIVING_LOOP_SPEC §6) — 능력치를 주지 않고, 지도 한 장이며, 듣지 않으면 게임이 그대로다. */
const NOW = 1_780_000_000_000;
const FOREST = '고요한 숲';
const TOWNS = Object.keys(TOWN_MAPS);
const SPECIALTIES = TOWN_MEAL_IDS.filter((id) => TOWN_MEALS[id].town);
const GUESTS = TOWN_GUEST_IDS.filter((id) => id !== 'miner');
const makePlayer = (extra = {}) => ({ ...structuredClone(INITIAL_STATE.player), name: '시험자', level: 40, hp: 900, maxHp: 900, ...extra });
const stateOf = (player) => ({ ...structuredClone(INITIAL_STATE), player, gameState: GS.IDLE, logs: [] });
const onMap = (loc, extra = {}, seed = null) => {
    const base = makePlayer({ loc, ...extra });
    const field = createFieldMapState(base, loc);
    return { ...base, fieldMap: seed === null ? field : { ...field, seed } };
};
const layoutOf = (player) => getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc]);

test('[특기] 시작의 마을 말고 안전지대마다 특기가 하나이고, 그 마을에서만 내다가 데려온 사람이 퍼뜨린 뒤에는 어디서나 낸다', () => {
    assert.deepEqual(SPECIALTIES.map((id) => TOWN_MEALS[id].town).sort(), TOWNS.filter((loc) => loc !== '시작의 마을').sort());
    for (const id of SPECIALTIES) {
        const { town, guest } = TOWN_MEALS[id];
        assert.equal(TOWN_GUESTS[guest].home, town, id);
        for (const loc of TOWNS) {
            assert.equal(getMealMenu(makePlayer({ loc })).includes(id), loc === town, `${id} ${loc}`);
            assert.ok(getMealMenu(makePlayer({ loc, townGuests: [guest] })).includes(id), `${id} ${loc}`);
        }
        assert.ok(!getMealMenu(makePlayer({ loc: town, challengeModifiers: ['blindMap'] })).includes(id), '차림표가 어디인지를 말한다');
        assert.deepEqual(getMealMenu(makePlayer({ loc: town, trialRun: { day: 'x' } })), []);
        const chosen = gameReducer(stateOf(makePlayer({ loc: town })), { type: AT.CHOOSE_TOWN_MEAL, payload: { mealId: id, now: NOW } });
        assert.equal(chosen.player.meal.id, id);
        const elsewhere = stateOf(makePlayer({ loc: '시작의 마을' }));
        assert.equal(gameReducer(elsewhere, { type: AT.CHOOSE_TOWN_MEAL, payload: { mealId: id, now: NOW } }), elsewhere);
    }
    // 새 전투를 끈 플레이어에게는 새 전투에서 듣는 것이 없다
    const off = SPECIALTIES.filter((id) => getMealMenu(makePlayer({ loc: TOWN_MEALS[id].town, settings: { forestSlice: false } })).includes(id));
    assert.deepEqual(off, SPECIALTIES.filter((id) => TOWN_MEALS[id].place !== 'slice'));
});

test('[헛쓰지 않기] 길 지도를 끄면 주먹밥이 나오지 않고, 구름떡은 미믹이 없는 땅에서 줄지 않는다', () => {
    const shelter = TOWN_MEALS.riceball.town;
    assert.ok(getMealMenu(makePlayer({ loc: shelter })).includes('riceball'));
    const off = { fieldRoadPrototype: false };
    assert.ok(!getMealMenu(makePlayer({ loc: shelter, settings: off })).includes('riceball'));
    const packed = onMap(FOREST, { settings: off, meal: { id: 'riceball' } });
    assert.equal(bindMeal(packed), packed);
    const early = onMap(FOREST, { meal: { id: 'cloudcake' } });
    assert.equal(bindMeal(early), early);
    assert.equal(bindMeal(onMap('천공 정원', { meal: { id: 'cloudcake' } })).meal.seq, 1);
});

test('[길손의 주먹밥] 길동무가 여는 샛길만 모두 열고, 땅의 규칙과 본길은 그대로다', () => {
    let opened = 0;
    for (const loc of BALANCE.FOREST_SLICE.REGIONS) {
        const plain = onMap(loc);
        const layout = layoutOf(plain);
        const road = generateFieldRoad(layout);
        const [before, after] = [false, true].map((freed) => withFieldSpurs(road, layout, null, { visited: [] }, freed));
        const planned = new Set(planFieldSpurs(road, layout).map(({ nodeId }) => nodeId));
        for (const [index, spur] of after.spurs.entries()) assert.equal(spur.open, planned.has(spur.nodeId) || before.spurs[index].open, `${loc} ${spur.kind}`);
        for (const { nodeId, gateTile, cacheTile } of planFieldSpurs(road, layout)) {
            opened += 1;
            assert.ok(getWalkableFieldTiles(after).has(gateTile) && getWalkableFieldTiles(after).has(cacheTile));
            const at = { ...plain, fieldMap: { ...plain.fieldMap, pos: nodeId, visited: [0, nodeId].sort((a, b) => a - b) } };
            assert.equal(findOpenSpur(at, at.fieldMap, road, layout, nodeId), null, loc);
            const fed = { ...at, meal: { id: 'riceball' } };
            assert.ok(findOpenSpur(fed, fed.fieldMap, road, layout, nodeId), loc);
            const found = gameReducer(stateOf(fed), { type: AT.FIELD_OPEN_CACHE, payload: { nodeId, now: NOW } });
            assert.deepEqual(found.player.fieldMap.caches, [nodeId]);
            assert.ok(!found.logs[0].text.includes('연 샛길'), found.logs[0].text);
        }
    }
    assert.ok(opened > 45, String(opened));
});

test('[대추야자 절임] 그 지도에서 행상인이 한 번 오고, 없으면 만남의 판정이 이전과 같다', () => {
    const map = DB.MAPS[FOREST];
    for (let explores = 0; explores < 300; explores += 1) {
        const plain = onMap(FOREST, { stats: { ...INITIAL_STATE.player.stats, explores } });
        assert.equal(shouldMeetMerchant(plain, map, FOREST), getMerchantRoll(plain, FOREST) < BALANCE.WANDERING_MERCHANT_CHANCE);
    }
    const fed = onMap(FOREST, { meal: { id: 'dates' } });
    assert.equal(shouldMeetMerchant(fed, map, FOREST), true);
    const met = startMerchantVisit(fed, FOREST, []);
    assert.deepEqual(met.meal, { id: 'dates', met: true });
    assert.equal(isMerchantInvited(met), false);
    assert.equal(shouldMeetMerchant({ ...met, merchantVisit: undefined }, map, FOREST), getMerchantRoll(met, FOREST) < BALANCE.WANDERING_MERCHANT_CHANCE);
    const other = onMap(FOREST, { meal: { id: 'tea' } });
    assert.equal(startMerchantVisit(other, FOREST, []).meal, other.meal);
    assert.equal(shouldMeetMerchant({ ...fed, loc: '시작의 마을' }, DB.MAPS['시작의 마을'], '시작의 마을'), false);
});

const packFoe = (next, extra = {}) => ({
    name: '슬라임', baseName: '슬라임', level: 5, hp: 100, maxHp: 100, atk: 10, def: 0, summons: 3,
    mechanics: { summon: { name: '무리', count: 3, hitMult: 0.3 } }, slice: { next, sinceHeavy: 0, pack: true, last: 'attack' }, ...extra,
});

test('[훈제 육포] 강타를 막아 낸 적만 다음 행동을 잃는다 — 읽지 않고 치는 행동은 얻는 것이 없다', () => {
    const [plain, fed] = [null, { id: 'jerky' }].map((meal) => onMap(FOREST, { meal, job: '전사' }));
    const takeTurn = (player, next, guarded) => CombatEngine.enemyAttack(guarded ? raiseGuard(player) : player, packFoe(next, { hp: 5_000, maxHp: 5_000 }), calculateFullStats(player), () => 0.5);
    const [without, blocked] = [plain, fed].map((player) => takeTurn(player, 'heavy', true));
    assert.equal(blocked.guardedHeavy, true);
    assert.equal(blocked.updatedEnemy.stunnedTurns, 1);
    assert.equal(without.updatedEnemy.stunnedTurns ?? 0, 0);
    assert.equal(blocked.damage, without.damage);
    assert.equal(blocked.logs.filter(({ text }) => text.includes('훈제 육포')).length, 1);
    for (const [next, guarded] of [['heavy', false], ['attack', true], ['attack', false], ['guard', false]]) {
        assert.deepEqual(takeTurn(plain, next, guarded).updatedEnemy, takeTurn(fed, next, guarded).updatedEnemy, `${next} ${guarded}`);
    }
    for (const damage of [1, 60]) {
        const [a, b] = [plain, fed].map((player) => {
            const before = packFoe('heavy');
            return settleSliceAction({ player, before, after: { ...before, hp: before.hp - damage }, dealt: damage, kind: 'skill', staggered: false, effectiveMaxHp: 900, effectiveMaxMp: 200 });
        });
        assert.deepEqual(a.enemy, b.enemy, `끊기 ${damage}`);
    }
});

test('[구름떡] 미믹이 든 열지 않은 상자에만 표시가 서고, 말은 길동무가 아니라 기척이다', () => {
    const loc = '천공 정원';
    let mimics = 0;
    for (let seed = 1; seed < 80; seed += 1) {
        const plain = onMap(loc, { stats: { ...INITIAL_STATE.player.stats, deaths: 1 } }, seed);
        const fed = { ...plain, meal: { id: 'cloudcake' } };
        for (const { chestId } of layoutOf(plain).nodes.filter(({ kind }) => kind === 'chest')) {
            const mimic = isFieldChestMimic(loc, seed, chestId);
            mimics += Number(mimic);
            assert.equal(isWaryChest(plain, chestId), false);
            assert.equal(isWaryChest(fed, chestId), mimic);
            assert.equal(isWaryChest({ ...fed, fieldMap: { ...fed.fieldMap, openedChests: [chestId] } }, chestId), false);
        }
        assert.equal(getWaryText(fed), TOWN_LIFE_TEXT.MIMIC_NEAR);
    }
    assert.ok(mimics > 5, String(mimics));
});

test('[황금 만찬] 맑은 차와 매운 꼬치가 함께 듣고, 다른 것은 듣지 않는다', () => {
    const fed = onMap(FOREST, { meal: { id: 'feast' } });
    for (const id of TOWN_MEAL_IDS) assert.equal(isMealActive(fed, id), ['feast', 'tea', 'skewer'].includes(id), id);
    assert.equal(getPackCompanions(markSliceAction(fed, packFoe('attack'), packFoe('attack'), 'guard', 0)), 2);
});

test('[데려올 사람] 위쪽 절반의 노드 바로 옆 빈 칸에 있고, 그 노드를 밟으면 함께 돌아온다 — 능력치는 그대로다', () => {
    for (const id of GUESTS) {
        const { lostIn, found, home } = TOWN_GUESTS[id];
        assert.ok(DB.MAPS[home].exits.includes(lostIn), `${id}: 그 마을에서 한 걸음이다`);
        let [seen, upper] = [0, 0];
        for (let seed = 1; seed <= 60; seed += 1) {
            const player = onMap(lostIn, {}, seed * 101);
            const layout = layoutOf(player);
            const road = generateFieldRoad(layout);
            const lost = getLostGuest(player, layout);
            if (!lost) continue;
            seen += 1;
            assert.equal(lost.id, id);
            assert.deepEqual(getLostGuest(player, layout), lost);
            assert.equal(getLostGuest({ ...player, challengeModifiers: ['blindMap'] }, layout), null);
            assert.equal(getLostGuest({ ...player, trialRun: { day: 'x' } }, layout), null);
            upper += Number(layout.nodes[lost.nodeId].row > layout.rows / 2);
            assert.equal(Math.abs(lost.tile - road.nodeTiles[lost.nodeId]), 1);
            const open = withFieldSpurs(road, layout, null, { visited: [] }, true);
            assert.ok(!getWalkableFieldTiles(open).has(lost.tile), `${id} ${seed}`);
            const drawn = clearStandingTile(open, buildFieldRoadTilemap(open), lost.tile);
            assert.ok(!getSolidRoadTiles(open, drawn).has(lost.tile), `${id} ${seed}: 나무 · 물 위에 서지 않는다`);
            assert.ok(!open.spurs.some(({ gateTile, cacheTile }) => [gateTile, cacheTile].includes(lost.tile)));
            if (seed > 6) continue;
            const below = layout.nodes.find(({ next }) => next.includes(lost.nodeId)).id;
            const state = stateOf({ ...player, fieldMap: { ...player.fieldMap, pos: below, visited: [...new Set([0, below])].sort((a, b) => a - b) } });
            const after = gameReducer(state, { type: AT.FIELD_STEP, payload: { nodeId: lost.nodeId, now: NOW } });
            assert.deepEqual(after.player.townGuests, [id]);
            assert.equal(after.logs.filter(({ text }) => text === found).length, 1);
            for (const key of ['atk', 'def', 'maxHp', 'maxMp', 'hp', 'gold', 'exp']) assert.equal(after.player[key], state.player[key], key);
            assert.equal(getLostGuest(after.player, layout), null);
        }
        assert.ok(seen >= 55 && upper >= 38, `${id}: ${seen}/60 · 위쪽 ${upper}`);
    }
});

test('[자리] 돌아온 사람은 자기 마을의 걷는 칸 앞에 서고, 문 앞이 아니다', () => {
    for (const id of TOWN_GUEST_IDS) {
        const world = getTownWorld(TOWN_GUESTS[id].home);
        const [guest, ...rest] = getTownGuestsHere(makePlayer({ townGuests: [...TOWN_GUEST_IDS] }), world);
        assert.equal(guest.id, id);
        assert.equal(rest.length, 0);
        assert.ok(world.road.walkTiles.includes(guest.tile), id);
        assert.equal(getTownSpotAt(world, guest.tile), null, id);
    }
});

test('[화면] 한 끼마다 그림이 다르고, 시트는 규칙만 말한다', () => {
    assert.equal(new Set(TOWN_MEAL_IDS.map((id) => MEAL_PIXEL[id])).size, TOWN_MEAL_IDS.length);
    for (const id of TOWN_MEAL_IDS) assert.ok(PIXEL_ICONS[MEAL_PIXEL[id]], id);
    const html = renderStatic(createElement(TownMealSheet, { menu: [...TOWN_MEAL_IDS], packed: null, onChoose: () => {}, onClose: () => {} }));
    for (const id of TOWN_MEAL_IDS) assert.ok(html.includes(TOWN_MEALS[id].name) && html.includes(TOWN_MEALS[id].desc), id);
});
