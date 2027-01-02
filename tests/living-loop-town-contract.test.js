import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { TOWN_GUESTS, TOWN_LIFE_TEXT, TOWN_MEAL_IDS } from '../src/data/townLife.ts';
import { TOWN_TALK } from '../src/data/townMaps.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { markSliceAction } from '../src/systems/blessingTurn.ts';
import { planCaveTorches } from '../src/systems/caveTorch.ts';
import { CombatEngine } from '../src/systems/CombatEngine.ts';
import { drawAltarOffer, getAltarOffer, getClimbPlan } from '../src/systems/fieldClimb.ts';
import { createFieldMapState, getFieldMapOnArrival } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { getPackCompanions } from '../src/systems/forestSlice.ts';
import { getLostGuest } from '../src/systems/townGuest.ts';
import { getActiveMeal, getMealMenu, getPackedMeal } from '../src/systems/townMeal.ts';
import { getTownSpotAt, getTownWorld } from '../src/systems/townWalk.ts';
import { isBesideTile } from '../src/systems/fieldTileWalk.ts';
import { getTownGuestsHere, getTownLine } from '../src/utils/townPeople.ts';
import { getStageToasts } from '../src/utils/stageToast.ts';
import { getWorldTownSideAction, getWorldTownView } from '../src/utils/worldTownActions.ts';
import { renderStatic } from './helpers/render.ts';

/**
 * 시작의 마을이 여정을 기억한다(2026-12-29, LIVING_LOOP_SPEC §3) — 한 끼는 행동 규칙이고 지도 한 장이며, 데려온 사람은 능력치를 주지 않고,
 * 둘 다 여정 범위다. 새 전투를 끈 플레이어의 전투는 그대로다.
 */
const HOME = CONSTANTS.START_LOCATION;
const MINE = '버려진 광산';
const FOREST = '고요한 숲';
const NOW = 1_780_000_000_000;

const stateOf = (patch = {}) => ({ ...INITIAL_STATE, gameState: GS.IDLE, player: { ...INITIAL_STATE.player, name: '시험', loc: HOME, level: 10, ...patch } });
const eat = (state, mealId) => gameReducer(state, { type: AT.CHOOSE_TOWN_MEAL, payload: { mealId, now: NOW } });
const step = (state, nodeId) => gameReducer(state, { type: AT.FIELD_STEP, payload: { nodeId, now: NOW } });
const arrive = (state, loc) => {
    const player = { ...state.player, loc };
    return { ...state, player: { ...player, fieldMap: getFieldMapOnArrival(player, loc, DB.MAPS[loc]) } };
};
const firstNode = (state) => getFieldNodeLayout(state.player.fieldMap, DB.MAPS[state.player.loc]).nodes[0].next[0];

test('[한 끼] 여관은 들을 것만 내고, 안전지대의 대기 상태에서만 받으며, 떠나기 전에는 바꿀 수 있다', () => {
    const home = stateOf();
    assert.deepEqual(getMealMenu(home.player), ['tea', 'skewer']);
    assert.deepEqual(getMealMenu({ ...home.player, townGuests: ['miner'] }), ['tea', 'skewer', 'lantern']);
    assert.deepEqual(getMealMenu({ ...home.player, settings: { forestSlice: false } }), []);
    assert.deepEqual(getMealMenu({ ...home.player, settings: { forestSlice: false }, townGuests: ['miner'] }), ['lantern']);
    const tea = eat(home, 'tea');
    assert.equal(getPackedMeal(tea.player), 'tea');
    assert.equal(tea.player.gold, home.player.gold, '값이 없다');
    assert.equal(eat(tea, 'tea'), tea);
    assert.equal(getPackedMeal(eat(tea, 'skewer').player), 'skewer');
    assert.equal(eat(home, 'lantern'), home, '광부를 데려오기 전에는 없다');
    assert.equal(eat(home, '없는 것'), home);
    assert.equal(eat({ ...home, gameState: GS.COMBAT }, 'tea').player.meal, home.player.meal);
    const outside = arrive(home, FOREST);
    assert.equal(eat(outside, 'tea'), outside);
});

test('[한 끼] 처음 걷는 지도 한 장에만 듣는다 — 걷지 않고 지나온 지역 · 듣지 않는 지역에서는 줄지 않는다', () => {
    const forest = arrive(eat(stateOf(), 'tea'), FOREST);
    assert.equal(getActiveMeal(forest.player), 'tea');
    const passed = arrive(forest, '서쪽 평원');
    assert.equal(getActiveMeal(passed.player), 'tea', '걷지 않은 지도는 쓰지 않는다');
    const walked = step(passed, firstNode(passed));
    assert.deepEqual(walked.player.meal, { id: 'tea', seq: walked.player.fieldMap.seq });
    assert.equal(getActiveMeal(walked.player), 'tea', '그 지도 동안 이어진다');
    assert.equal(getPackedMeal(walked.player), null);
    assert.equal(getActiveMeal(arrive({ ...walked, gameState: GS.IDLE }, FOREST).player), null, '다음 지도에서는 끝났다');
    const lantern = arrive(eat(stateOf({ townGuests: ['miner'] }), 'lantern'), FOREST);
    assert.equal(getActiveMeal(lantern.player), null);
    const through = step(lantern, firstNode(lantern));
    assert.equal(getPackedMeal(through.player), 'lantern', '굴이 아닌 땅을 걸어도 남는다');
    assert.equal(getActiveMeal(arrive({ ...through, gameState: GS.IDLE }, MINE).player), 'lantern');
});

test('[맑은 차] 제단이 하나 더 보인다 — 앞 셋은 차가 없을 때와 같다', () => {
    let seen = 0;
    for (let explores = 0; explores < 12; explores += 1) {
        const base = stateOf({ stats: { ...INITIAL_STATE.player.stats, explores } });
        const offers = [base, eat(base, 'tea')].map((start) => {
            const at = arrive(start, FOREST);
            const field = at.player.fieldMap;
            const layout = getFieldNodeLayout(field, DB.MAPS[FOREST]);
            const [floor] = getClimbPlan(field).altarFloors;
            const altar = layout.nodes.find((node) => node.row === floor && node.kind !== 'chest');
            const below = layout.nodes.find((node) => node.next.includes(altar.id)).id;
            const standing = { ...at, player: { ...at.player, fieldMap: { ...field, pos: below, visited: [...new Set([0, below])].sort((a, b) => a - b) } } };
            return getAltarOffer(step(standing, altar.id).player);
        });
        if (!offers[0]) continue;
        seen += 1;
        assert.equal(offers[0].length, BALANCE.FOREST_SLICE.ALTAR_OFFER_COUNT);
        assert.equal(offers[1].length, offers[0].length + BALANCE.FOREST_SLICE.EXTRA_OFFERS);
        assert.deepEqual(offers[1].slice(0, offers[0].length), offers[0]);
    }
    assert.ok(seen > 6, `비공허 ${seen}`);
    assert.equal(drawAltarOffer({ loc: FOREST, seed: 3 }, 2, []).length, 3);
});

test('[매운 꼬치] 싸움마다 처음 막을 때만 동료 하나가 쓰러지고, 꼬치가 없거나 새 전투의 적이 아니면 같은 참조다', () => {
    const { player } = arrive(eat(stateOf(), 'skewer'), FOREST);
    const enemy = { name: '슬라임', baseName: '슬라임', hp: 50, maxHp: 50, summons: 3, mechanics: { summon: { name: '동료', count: 3, hitMult: 0.3 } }, slice: { next: 'attack', sinceHeavy: 0, pack: true } };
    const logs = [];
    const first = markSliceAction(player, enemy, enemy, 'guard', 0, logs);
    assert.equal(getPackCompanions(first), 2);
    assert.equal(logs.length, 1);
    assert.equal(getPackCompanions(markSliceAction(player, first, first, 'guard', 0)), 2, '두 번째는 아니다');
    for (const kind of ['attack', 'skill', 'item', null]) assert.equal(getPackCompanions(markSliceAction(player, enemy, enemy, kind, 0)), 3, String(kind));
    assert.equal(markSliceAction({ ...player, meal: null }, enemy, enemy, 'guard', 0), enemy);
    const { slice: _slice, ...plain } = enemy;
    assert.equal(markSliceAction(player, plain, plain, 'guard', 0), plain);
    const alone = markSliceAction(player, { ...enemy, summons: 0 }, { ...enemy, summons: 0 }, 'guard', 0);
    assert.equal(alone.hp, 50, '동료가 없으면 우두머리는 그대로다');
});

/** 광부가 있는 광산과 그 곁까지 걸어온 상태 */
const besideMiner = (patch = {}, explores = 0) => {
    const at = arrive(stateOf({ stats: { ...INITIAL_STATE.player.stats, explores }, ...patch }), MINE);
    const layout = getFieldNodeLayout(at.player.fieldMap, DB.MAPS[MINE]);
    const lost = getLostGuest(stateOf().player, layout);
    const below = layout.nodes.find((node) => node.next.includes(lost.nodeId)).id;
    return { layout, lost, state: { ...at, player: { ...at.player, fieldMap: { ...at.player.fieldMap, pos: below, visited: [...new Set([0, below])].sort((a, b) => a - b) } } } };
};

test('[광부] 위쪽 절반 횃불 하나에 언제나 있고, 그 횃불을 켜면 함께 돌아온다 — 능력치는 그대로다', () => {
    for (let explores = 0; explores < 60; explores += 1) {
        const { layout, lost } = besideMiner({}, explores);
        assert.ok(planCaveTorches(layout).includes(lost.nodeId));
        assert.ok(layout.nodes[lost.nodeId].row > layout.rows / 2);
        assert.deepEqual(getLostGuest(stateOf().player, layout), lost);
    }
    const { layout, lost, state } = besideMiner();
    const other = layout.nodes[state.player.fieldMap.pos].next.find((id) => id !== lost.nodeId);
    if (other !== undefined) assert.equal(step(state, other).player.townGuests, undefined);
    const after = step(state, lost.nodeId);
    assert.deepEqual(after.player.townGuests, ['miner']);
    assert.equal(after.logs.filter(({ text }) => text === TOWN_GUESTS.miner.found).length, 1);
    for (const key of ['atk', 'def', 'maxHp', 'maxMp', 'hp', 'gold', 'exp']) assert.equal(after.player[key], state.player[key], key);
    assert.equal(getLostGuest(after.player, layout), null, '다시 나타나지 않는다');
    assert.deepEqual(getStageToasts(state.player, after.player).filter(({ kind }) => kind === 'guest').map(({ name }) => name), [TOWN_GUESTS.miner.name]);
    for (const patch of [{ challengeModifiers: ['blindMap'] }, { trialRun: { day: 'x' } }]) assert.equal(getLostGuest({ ...state.player, ...patch }, layout), null);
    const forest = getFieldNodeLayout(createFieldMapState(state.player, FOREST), DB.MAPS[FOREST]);
    assert.equal(getLostGuest(state.player, forest), null);
});

test('[광부] 시작의 마을에만 자리를 잡고, 그 앞 칸은 어느 문 앞도 아니며 걸어 닿는다', () => {
    const player = { ...stateOf().player, townGuests: ['miner', 'miner', '모르는 사람'] };
    const world = getTownWorld(HOME);
    const [guest, ...rest] = getTownGuestsHere(player, world);
    assert.equal(rest.length, 0);
    assert.ok(world.road.walkTiles.includes(guest.tile));
    assert.equal(getTownSpotAt(world, guest.tile), null);
    assert.deepEqual(getTownGuestsHere(player, getTownWorld('북부 요새')), []);
    assert.deepEqual(getTownGuestsHere(stateOf().player, world), []);
});

test('[광부] 곁의 여덟 칸에서 말하고 두 칸 밖이나 줄 끝의 건너편에서는 말하지 않는다', () => {
    const width = 10;
    const beside = Array.from({ length: 100 }, (_, tile) => tile).filter((tile) => isBesideTile(width, 45, tile));
    assert.deepEqual(beside, [34, 35, 36, 44, 45, 46, 54, 55, 56]);
    assert.equal(isBesideTile(width, 49, 50), false, '줄이 바뀌면 곁이 아니다');
});

test('[여정 범위] 사망 · 계승 · 다시 시작에서 한 끼와 데려온 사람이 비워진다', () => {
    const player = { ...stateOf().player, meal: { id: 'tea' }, townGuests: ['miner'], level: 50 };
    const dead = CombatEngine.handleDefeat(player, INITIAL_STATE.player, () => 0.5, () => NOW).updatedPlayer;
    const ascended = gameReducer({ ...stateOf(), gameState: GS.ASCENSION, player: { ...player, meta: { ...player.meta, endgame: { lastEndgameReceiptKey: 'k' } } } }, { type: AT.ASCEND, payload: { expectedPrestigeRank: player.meta?.prestigeRank ?? 0, sourceReceiptKey: 'k', seed: 1, challengeModifiers: [] } }).player;
    assert.equal(ascended.meta.prestigeRank, (player.meta?.prestigeRank ?? 0) + 1, '계승했다');
    const reset = gameReducer({ ...stateOf(), player }, { type: AT.RESET_GAME }).player;
    for (const [name, next] of Object.entries({ dead, ascended, reset })) {
        assert.equal(getPackedMeal(next), null, name);
        assert.ok(!(next.townGuests?.length > 0), name);
    }
});

test('[기억] 할 일이 있는 말이 먼저이고, 없으면 이번 여정의 일을 말한다 — 길 잃은 여행에서는 지역도 보스도 말하지 않는다', () => {
    const boss = DB.MAPS[MINE].boss ?? Object.values(DB.MAPS).find((map) => typeof map.boss === 'string').boss;
    const player = {
        ...stateOf().player, job: '전사', firstVisitRewardMaps: [FOREST, MINE, '여행자의 쉼터'],
        stats: { ...INITIAL_STATE.player.stats, deaths: 1, areaBossDefeated: { [boss]: true } },
    };
    const open = { available: true, ready: false };
    assert.equal(getTownLine(player, 'market', open), TOWN_TALK.MARKET_VISITED(MINE));
    assert.equal(getTownLine(player, 'class', open), TOWN_TALK.CLASS_JOB('전사'));
    assert.equal(getTownLine(player, 'class', { available: true, ready: true }), TOWN_TALK.CLASS);
    assert.equal(getTownLine(player, 'craft', open), TOWN_TALK.CRAFT_BOSS(boss));
    assert.equal(getTownLine(player, 'craft', { available: true, ready: true }), TOWN_TALK.CRAFT_READY);
    assert.equal(getTownLine(player, 'story', undefined, MINE), TOWN_TALK.STORY_GRAVE(MINE));
    assert.equal(getTownLine(player, 'story'), TOWN_TALK.STORY_DEATHS);
    const blind = { ...player, challengeModifiers: ['blindMap'] };
    const said = ['market', 'craft', 'story'].map((id) => getTownLine(blind, id, open, MINE)).join(' ');
    [MINE, FOREST, boss].forEach((word) => assert.ok(!said.includes(word), said));
    const fresh = stateOf().player;
    assert.deepEqual(['market', 'class', 'craft'].map((id) => getTownLine(fresh, id, open)), [TOWN_TALK.MARKET, TOWN_TALK.CLASS_WAIT, TOWN_TALK.CRAFT]);
});

test('[화면] 여관 문 앞에만 한 끼 단추가 서고, 시트는 규칙만 말하며, 굴의 광부는 어둠 아래에 그려진다', async () => {
    const view = (player) => getWorldTownView({ player, stats: null, grave: null, gameState: GS.IDLE, now: new Date(NOW) });
    const { player } = stateOf();
    assert.equal(getWorldTownSideAction(view(player), 'rest')?.testId, 'town-meal');
    assert.equal(getWorldTownSideAction(view(player), 'market'), null);
    assert.equal(getWorldTownSideAction(view({ ...player, settings: { forestSlice: false } }), 'rest'), null);
    const { default: TownMealSheet } = await import('../src/components/world/TownMealSheet.tsx');
    const sheet = renderStatic(createElement(TownMealSheet, { menu: [...TOWN_MEAL_IDS], packed: 'tea', onChoose: () => {}, onClose: () => {} }));
    assert.equal(sheet.match(/aria-pressed="true"/g).length, 1);
    assert.doesNotMatch(sheet, /추천|유리/);
    const { default: FieldRoadView } = await import('../src/components/field/FieldRoadView.tsx');
    const { generateFieldRoad } = await import('../src/systems/fieldRoad.ts');
    const { layout, state } = besideMiner();
    const draw = (who) => renderStatic(createElement(FieldRoadView, {
        player: who, field: who.fieldMap, layout, road: generateFieldRoad(layout), canWalk: true, seasonActive: false, onNodeTap: () => {},
    }));
    const html = draw(state.player);
    assert.ok(html.indexOf('data-testid="lost-guest"') < html.indexOf('data-testid="cave-dark"') && html.includes('data-testid="lost-guest"'));
    assert.doesNotMatch(draw({ ...state.player, townGuests: ['miner'] }), /lost-guest/);
});

test('[화면] 듣고 있는 한 끼만 지도 위의 칩으로 남는다', async () => {
    const { default: ClimbBlessingChip } = await import('../src/components/field/ClimbBlessingChip.tsx');
    const draw = (player) => renderStatic(createElement(ClimbBlessingChip, { player }));
    const forest = arrive(eat(stateOf(), 'tea'), FOREST);
    assert.match(draw(forest.player), /data-testid="town-meal-chip".*맑은 차/);
    assert.equal(draw(stateOf().player), '');
    const lantern = arrive(eat(stateOf({ townGuests: ['miner'] }), 'lantern'), FOREST);
    assert.equal(draw(lantern.player), '', '듣지 않는 땅에서는 없다');
});
