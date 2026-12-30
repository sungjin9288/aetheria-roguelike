import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPANIONS, COMPANION_ELEMENT, COMPANION_ROAD_WORK, COMPANION_TEXT, getCompanionWhenText } from '../src/data/companions.ts';
import { FIELD_ROAD_WEATHER_WEIGHTS, REGION_WEATHER_WEIGHTS } from '../src/data/fieldRoadAtmosphere.ts';
import { TOWN_MAPS } from '../src/data/townMaps.ts';
import { TOWN_GUESTS } from '../src/data/townLife.ts';
import { createElement } from 'react';
import MonsterCodex from '../src/components/codex/MonsterCodex.tsx';
import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { MARK } from '../src/data/combatMarks.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { planCaveTorches } from '../src/systems/caveTorch.ts';
import { resolveCombatActionTurn } from '../src/systems/combatActionTurn.ts';
import { aidByCompanion, canCompanionAid } from '../src/systems/companionAid.ts';
import { getActiveCompanion, getCompanionElement, getCompanionLedger, getMetCompanions, joinCompanion } from '../src/systems/companion.ts';
import { getCompanionReach } from '../src/systems/companionReach.ts';
import { getFieldBiome } from '../src/systems/fieldBiome.ts';
import { getFieldRoadAtmosphere } from '../src/systems/fieldRoadAtmosphere.ts';
import { getPackCompanions } from '../src/systems/forestSlice.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { getTownWorld, toTownTile } from '../src/systems/townWalk.ts';
import { planSlash } from '../src/systems/sliceSlash.ts';
import { getChapterOf } from '../src/utils/chapters.ts';
import { getEffectiveMaxHp, getEffectiveMaxMpFull } from '../src/systems/vitals.ts';
import { pickPermanentPlayerState } from '../src/utils/permanentProgress.ts';
import { getStageToasts } from '../src/utils/stageToast.ts';
import { getPlazaCompanions } from '../src/utils/townPeople.ts';
import { isEncounterBoss } from '../src/utils/bossPresence.ts';
import { getVisibleSky } from '../src/utils/visibleSky.ts';
import { renderStatic } from './helpers/render.ts';

/**
 * 길동무(2026-12-29, COMPANION_LOOP_SPEC) — 데려오는 조건은 몬스터마다 다르고 확률이 있다(소유자 결정). 때가 아니면 차례도 난수도 쓰지 않고,
 * 받아들인 싸움에는 보상이 없으며, 길동무는 여정 범위다. 길의 일은 `companion-road-contract`가 본다.
 */
const HOME = CONSTANTS.START_LOCATION;
const FOREST = '고요한 숲';
const MINE = '버려진 광산';
const NOW = 1_780_000_000_000;
const RULES = BALANCE.FOREST_SLICE;
const NAMES = Object.keys(COMPANIONS);
const REGIONS = RULES.REGIONS;
/** 종마다 사는 사냥 지역 — 보스로 정산되는 몬스터와 미믹은 뺀다 */
const HOMES = new Map();
for (const loc of REGIONS) for (const name of DB.MAPS[loc].monsters) {
    if (!isEncounterBoss(name, DB.MAPS[loc]) && !name.includes('미믹')) HOMES.set(name, [...(HOMES.get(name) ?? []), loc]);
}
const levelOf = (loc) => Number([DB.MAPS[loc].level].flat()[0]);
const biomeOf = (loc) => getFieldBiome(loc, DB.MAPS[loc]);
/** 원소마다 가장 먼저 데려올 수 있는 종 */
const friendOf = (element) => NAMES.filter((name) => getCompanionElement(name) === element && !COMPANIONS[name].when.friend)
    .sort((a, b) => levelOf(HOMES.get(a)[0]) - levelOf(HOMES.get(b)[0]))[0];

const makePlayer = (extra = {}) => ({
    ...structuredClone(INITIAL_STATE.player), name: '시험자', job: '모험가', level: 10, hp: 1_000, maxHp: 1_000, mp: 50, maxMp: 100, atk: 58, def: 0, loc: FOREST, ...extra,
});
const makeFoe = (name, slice = {}, extra = {}) => ({
    name, baseName: name, level: 10, hp: 1_000, maxHp: 1_000, atk: 100, def: 0, exp: 10, gold: 10, weakness: DB.MONSTERS[name]?.weakness,
    pattern: { guardChance: 0, heavyChance: 0 }, slice: { sinceHeavy: 0, next: 'attack', ...slice }, ...extra,
});
const packOf = (name, slice = {}, extra = {}) => makeFoe(name, { pack: true, ...slice }, {
    summons: 2, mechanics: { summon: { name: MSG.SLICE_COMPANION_NAME(name), count: RULES.PACK_SIZE, hitMult: RULES.PACK_HIT_MULT } }, ...extra,
});
const counting = (value) => { const rng = () => { rng.calls += 1; return value; }; rng.calls = 0; return rng; };
const turn = (player, enemy, kind, rng) => resolveCombatActionTurn({ player, enemy, kind, initialPlayer: INITIAL_STATE.player, seed: 1, now: NOW, rng });
const dispatch = (state, type, payload) => gameReducer(state, { type, payload });
const stateOf = (player, extra = {}) => ({ ...structuredClone(INITIAL_STATE), player, gameState: GS.IDLE, ...extra });

/** 광산 지도 — 횃불을 켠 자리 · 켜지 않은 자리 */
const inMine = (lit) => {
    const player = makePlayer({ loc: MINE });
    const field = createFieldMapState(player, MINE);
    const [torch] = planCaveTorches(getFieldNodeLayout(field, DB.MAPS[MINE]));
    return { ...player, fieldMap: { ...field, visited: lit ? [0, torch] : [0] } };
};
/** 자리의 조건을 맞춘(또는 일부러 어긋낸) 지도 — 그 종이 사는 곳에서 씨앗을 바꿔 가며 찾는다 */
const onMap = (name, { weather, time, climb, chest, blessed, friend }) => {
    const loc = HOMES.get(name)[0];
    for (let seed = 1; seed < 900; seed += 1) {
        const base = makePlayer({ loc });
        const field = { ...createFieldMapState(base, loc), seed };
        const sky = getVisibleSky({ ...base, fieldMap: field });
        if ((weather && sky.weather !== weather) || (time && sky.time !== time)) continue;
        const { nodes, rows } = getFieldNodeLayout(field, DB.MAPS[loc]);
        const pos = nodes.find(({ row }) => (climb === 'high' ? row === rows - 2 : row === 1)).id;
        const player = { ...base, fieldMap: { ...field, pos, visited: [0, pos], openedChests: chest === 'opened' ? [0] : [], blessings: blessed === 'some' ? ['sweep'] : [] } };
        return friend && friend !== 'none' ? joinCompanion(player, friendOf(friend)) : player;
    }
    throw new Error(`${name}: ${weather ?? ''} ${time ?? ''} 지도가 없다`);
};
/** 실효 최대치의 몫 — 화면의 막대와 같다 */
const MAX = [getEffectiveMaxHp(makePlayer()), getEffectiveMaxMpFull(makePlayer(), [], 0)];
const vitals = (hp, mp) => ({ hp: MAX[0] * hp, mp: MAX[1] * mp });
/** 종마다 때가 열린 싸움과, 조건 하나만 어긋난 싸움 */
const openFight = (name) => {
    const { when } = COMPANIONS[name];
    const player = {
        ...(DB.MAPS[MINE].monsters.includes(name) ? inMine(when.torches === 'lit') : onMap(name, when)),
        ...vitals(when.heroHpAtMost ?? 1, when.heroMpAtMost ?? 1),
        combatFlags: { ...(when.guarded ? { guardStreak: when.guarded } : {}), ...(when.staggerHeld ? { guardStagger: true } : {}) },
    };
    const enemy = makeFoe(name, { next: when.intent ?? 'attack' }, { hp: when.foeHpAtMost ? Math.floor(1_000 * when.foeHpAtMost) : 1_000, actionCount: when.foeActed ?? 0, ...(when.pack ? packOf(name) : {}) });
    if (when.pack) enemy.slice = { ...enemy.slice, pack: true, next: when.intent ?? 'attack' };
    return { player, enemy };
};
const elsewhere = (key, value) => ({ player, enemy }) => {
    const name = enemy.baseName;
    const moved = onMap(name, { ...COMPANIONS[name].when, [key]: value(COMPANIONS[name].when[key], name) });
    return { player: { ...moved, hp: player.hp, mp: player.mp, combatFlags: player.combatFlags }, enemy };
};
/** 그 지역에서 나오는 다른 날씨 · 시간대 */
const otherSky = (key) => (now, name) => {
    const loc = HOMES.get(name)[0];
    for (let seed = 1; seed < 900; seed += 1) {
        const sky = getFieldRoadAtmosphere({ seed, loc }, biomeOf(loc), getChapterOf(loc));
        if (sky[key] !== now) return sky[key];
    }
    throw new Error(`${name}: 언제나 ${now}`);
};
const flip = (a, b) => (now) => (now === a ? b : a);
const BREAKS = {
    pack: ({ player, enemy }) => ({ player, enemy: { ...enemy, summons: 0 } }),
    heroHpAtMost: ({ player, enemy }) => ({ player: { ...player, hp: player.hp + 1 }, enemy }),
    heroHpAtLeast: ({ player, enemy }, when) => ({ player: { ...player, hp: MAX[0] * when.heroHpAtLeast - 1 }, enemy }),
    heroMpAtMost: ({ player, enemy }) => ({ player: { ...player, mp: player.mp + 1 }, enemy }),
    heroMpAtLeast: ({ player, enemy }, when) => ({ player: { ...player, mp: MAX[1] * when.heroMpAtLeast - 1 }, enemy }),
    weather: elsewhere('weather', otherSky('weather')),
    time: elsewhere('time', otherSky('time')),
    climb: elsewhere('climb', flip('low', 'high')),
    chest: elsewhere('chest', flip('opened', 'unopened')),
    blessed: elsewhere('blessed', flip('some', 'none')),
    friend: elsewhere('friend', (now) => (now === 'none' ? '자연' : 'none')),
    foeHpAtMost: ({ player, enemy }) => ({ player, enemy: { ...enemy, hp: enemy.hp + 1 } }),
    foeUnhurt: ({ player, enemy }) => ({ player, enemy: { ...enemy, hp: enemy.maxHp - 1 } }),
    intent: ({ player, enemy }) => ({ player, enemy: { ...enemy, slice: { ...enemy.slice, next: 'attack' } } }),
    foeActed: ({ player, enemy }) => ({ player, enemy: { ...enemy, actionCount: enemy.actionCount - 1 } }),
    guarded: ({ player, enemy }, when) => ({ player: { ...player, combatFlags: { ...player.combatFlags, guardStreak: when.guarded - 1 } }, enemy }),
    staggerHeld: ({ player, enemy }) => ({ player: { ...player, combatFlags: { ...player.combatFlags, guardStagger: undefined } }, enemy }),
    torches: ({ player, enemy }, when) => ({ player: { ...inMine(when.torches !== 'lit'), combatFlags: player.combatFlags }, enemy }),
};

test('[표] 사냥 지역에 사는 종은 보스 · 미믹만 빼고 모두 표에 있고, 조건은 종마다 다르며, 확률은 0과 1 사이이고, 길에서 할 일이 있다', () => {
    assert.deepEqual([...NAMES].sort(), [...HOMES.keys()].sort());
    const keys = NAMES.map((name) => JSON.stringify(Object.entries(COMPANIONS[name].when).sort()));
    assert.equal(new Set(keys).size, NAMES.length);
    assert.equal(new Set(NAMES.map((name) => COMPANIONS[name].habit)).size, NAMES.length);
    for (const name of NAMES) {
        const { when, chance } = COMPANIONS[name];
        assert.ok(chance > 0 && chance < 1, name);
        assert.ok(Object.keys(when).length > 0, `${name}: 조건이 있다`);
        assert.ok(COMPANION_ROAD_WORK[getCompanionElement(name)], `${name}: 길의 일`);
        assert.ok(DB.MONSTERS[name].resistance in COMPANION_ELEMENT, name);
        assert.equal(getCompanionWhenText(when).split(' · ').length, Object.keys(when).length, `${name}: 문구가 조건을 빠짐없이 말한다`);
    }
    assert.deepEqual(new Set(NAMES.map((name) => COMPANION_ROAD_WORK[getCompanionElement(name)])), new Set(['thicket', 'boulder', 'glow', 'freeze', 'scent', 'altar']));
});

test('[만들 수 있는 때] 예고 · 날씨 · 시간대 · 길동무 · 횃불 조건은 그 종이 사는 모든 곳에서 실제로 온다', () => {
    const skies = (loc, key) => new Set(Array.from({ length: 400 }, (_, seed) => getFieldRoadAtmosphere({ seed: seed * 7919, loc }, biomeOf(loc), getChapterOf(loc))[key]));
    for (const name of NAMES) {
        const { when } = COMPANIONS[name];
        const { guardChance, heavyChance } = DB.MONSTERS[name].pattern ?? { guardChance: 0.2, heavyChance: 0.2 };
        if (when.intent === 'guard') assert.ok(guardChance >= 0.1, `${name}: 방어 자세를 예고한다`);
        for (const loc of HOMES.get(name)) {
            if (when.intent === 'counter') assert.ok(levelOf(loc) >= RULES.COUNTER_MIN_LEVEL && guardChance + heavyChance <= 1 - RULES.COUNTER_CHANCE, `${name}: 반격 자세를 예고한다`);
            if (when.weather) {
                assert.ok((REGION_WEATHER_WEIGHTS[loc] ?? FIELD_ROAD_WEATHER_WEIGHTS[biomeOf(loc)])[when.weather] > 0, `${name}: ${loc}에 ${when.weather}`);
                assert.ok(skies(loc, 'weather').has(when.weather), `${name}: ${loc}`);
            }
            if (when.time) assert.ok(skies(loc, 'time').has(when.time), `${name}: ${loc}에 ${when.time}`);
            if (when.torches) assert.equal(biomeOf(loc), 'cave', name);
            //   그 레벨에 닿은 캐릭터는 싸움 한 번에 생명 · 기력을 거의 잃지 않는다(자연 플레이 Lv40 위: 생명 70% 이하 1% · 기력 60% 이하 10%)
            if (levelOf(loc) >= 40) assert.ok(when.heroHpAtMost === undefined && (when.heroMpAtMost ?? 1) >= 0.6, `${name}: ${loc}에서 그만큼 지치지 않는다`);
            if (when.friend && when.friend !== 'none') assert.ok(levelOf(HOMES.get(friendOf(when.friend))[0]) <= levelOf(loc), `${name}: ${when.friend} 길동무를 먼저 만난다`);
        }
    }
});

test('[위치를 가린 회차] 하늘의 조건은 묻지 않는다 — 가린 땅의 하늘로는 때가 오지 않는다', () => {
    const { player, enemy } = BREAKS.weather(openFight('얼음 정령'));
    assert.equal(getCompanionReach(player, enemy).open, false);
    assert.equal(getCompanionReach({ ...player, challengeModifiers: ['blindMap'] }, enemy).open, true);
});

test('[때] 종마다 조건이 모두 맞을 때만 열리고, 하나라도 어긋나면 닫힌다', () => {
    for (const name of NAMES) {
        const fight = openFight(name);
        assert.equal(getCompanionReach(fight.player, fight.enemy)?.open, true, `${name}: 열린다`);
        for (const key of Object.keys(COMPANIONS[name].when)) {
            const { player, enemy } = BREAKS[key](fight, COMPANIONS[name].when);
            assert.equal(getCompanionReach(player, enemy)?.open, false, `${name}: ${key}`);
        }
    }
});

test('[때] 데려올 수 없는 적 앞에는 없다 — 새 전투가 아닌 싸움 · 보스 · 정예 · 우두머리 · 지킴이 · 이미 데려온 종 · 표 밖 · 시련', () => {
    const { player, enemy } = openFight('슬라임');
    const { slice: _slice, ...legacy } = enemy;
    for (const foe of [legacy, { ...enemy, isBoss: true }, { ...enemy, isElite: true }, { ...enemy, huntChampion: true }, { ...enemy, climbGuardian: true }, { ...enemy, hp: 0 }, makeFoe('없는 종')]) {
        assert.equal(getCompanionReach(player, foe), null);
    }
    assert.equal(getCompanionReach(joinCompanion(player, '슬라임'), enemy), null);
    assert.equal(getCompanionReach({ ...player, trialRun: true }, enemy), null);
});

test('[차례] 때가 아니면 난수도 차례도 쓰지 않고 버릇만 보인다', () => {
    const fight = BREAKS.foeHpAtMost(openFight('슬라임'));
    const rng = counting(0);
    const result = turn(fight.player, fight.enemy, 'reach', rng);
    assert.equal(result.kind, 'rejected');
    assert.equal(rng.calls, 0);
    assert.equal(result.player, fight.player);
    assert.equal(result.enemy, fight.enemy);
    assert.deepEqual(result.logs.map(({ text }) => text), [COMPANION_TEXT.HABIT('슬라임', COMPANIONS['슬라임'].habit)]);
    const state = { ...stateOf(fight.player), gameState: GS.COMBAT, enemy: fight.enemy, combatTurn: 3 };
    const next = dispatch(state, AT.RESOLVE_COMBAT_ACTION, { kind: 'reach', expectedTurn: 3, seed: 5, now: NOW });
    assert.equal(next.player.hp, fight.player.hp, '적이 행동하지 않는다');
    assert.deepEqual(next.enemy, fight.enemy);
});

test('[확률] 굴림이 그 종의 확률 아래면 받아들이고, 그 이상이면 뿌리치며 적이 행동한다', () => {
    for (const name of NAMES) {
        const { player, enemy } = openFight(name);
        const { chance } = COMPANIONS[name];
        const taken = counting(chance - 0.001);
        const joined = turn(player, enemy, 'reach', taken);
        assert.equal(joined.kind, 'joined', name);
        assert.equal(taken.calls, 1, '굴림은 한 번이다');
        assert.equal(joined.enemy, null);
        assert.equal(getActiveCompanion(joined.player), name);
        const refused = turn(player, enemy, 'reach', counting(chance));
        assert.equal(refused.kind, 'continue', name);
        assert.equal(refused.enemy.actionCount, (enemy.actionCount ?? 0) + 1, `${name}: 적의 차례가 지나간다`);
        assert.deepEqual(refused.player.companions, player.companions ?? { active: null, met: [] });
        assert.deepEqual(refused.logs.find(({ text }) => text === COMPANION_TEXT.REFUSED(name)).mark, MARK.enemyEvade, '무대가 보인다');
    }
});

test('[정산] 받아들인 싸움은 경험 · 골드 · 전리품 · 처치 수가 없고 대기로 돌아간다', () => {
    const { player, enemy } = openFight('숲의 정령');
    const state = { ...stateOf(player), gameState: GS.COMBAT, enemy, combatTurn: 0 };
    let next = null;
    for (let seed = 1; seed < 60 && next?.gameState !== GS.IDLE; seed += 1) next = dispatch(state, AT.RESOLVE_COMBAT_ACTION, { kind: 'reach', expectedTurn: 0, seed, now: NOW });
    assert.equal(next.gameState, GS.IDLE);
    assert.equal(next.enemy, null);
    assert.equal(next.postCombatResult ?? null, null);
    for (const key of ['exp', 'gold', 'level']) assert.equal(next.player[key], player[key], key);
    assert.deepEqual(next.player.inv, player.inv);
    assert.equal(next.player.stats.kills, player.stats.kills);
    assert.deepEqual(getCompanionLedger(next.player), ['숲의 정령']);
    assert.ok(getStageToasts(player, next.player).some(({ kind, name }) => kind === 'companion' && name === '숲의 정령'));
});

test('[교대] 새 길동무가 오면 앞서 걷던 길동무는 마을로 돌아가고 광장에 선다', () => {
    const { player, enemy } = openFight('숲의 정령');
    const result = turn(joinCompanion(player, '늑대'), enemy, 'reach', counting(0));
    assert.equal(getActiveCompanion(result.player), '숲의 정령');
    assert.deepEqual(getMetCompanions(result.player), ['늑대', '숲의 정령']);
    assert.ok(result.logs.some(({ text }) => text === COMPANION_TEXT.WENT_HOME('늑대')));
    assert.deepEqual(getPlazaCompanions({ ...result.player, loc: HOME }, getTownWorld(HOME)).map(({ name }) => name), ['늑대']);
    assert.deepEqual(getPlazaCompanions({ ...result.player, loc: HOME, challengeModifiers: ['blindMap'] }, getTownWorld(HOME)), []);
});

test('[싸움] 원소가 약점일 때 처음 막으면 동료 하나가 한 번만 물러난다 — 능력치는 그대로다', () => {
    const foe = packOf('슬라임', {}, { weakness: '자연' });
    const friend = joinCompanion(makePlayer(), '늑대');
    const once = turn(friend, foe, 'guard', counting(0.5));
    const alone = turn(makePlayer(), foe, 'guard', counting(0.5));
    assert.equal(getPackCompanions(once.enemy), getPackCompanions(alone.enemy) - 1);
    const twice = turn(once.player, once.enemy, 'guard', counting(0.5));
    assert.equal(getPackCompanions(twice.enemy), getPackCompanions(once.enemy), '싸움마다 한 번이다');
    const other = packOf('슬라임', {}, { weakness: '화염' });
    assert.equal(canCompanionAid(friend, other), false);
    assert.equal(aidByCompanion(friend, other, []), other);
    assert.equal(turn(friend, foe, 'attack', counting(0.5)).enemy.slice.aided ?? false, false, '공격만으로는 돕지 않는다');
});

test('[베기] 한 번도 손을 내밀지 않은 여정은 그대로 베고, 내민 뒤에는 때가 올 수 있는 종을 베지 않는다 — 자동은 벤다', () => {
    const strong = makePlayer({ level: 40, atk: 900 });
    const enemy = makeFoe('슬라임', {}, { level: 1, hp: 20, maxHp: 20, atk: 1 });
    const slash = (player, auto = false) => planSlash({ ...stateOf(player), gameState: GS.COMBAT, enemy }, { auto }) !== null;
    assert.equal(slash(strong), true);
    assert.equal(slash({ ...strong, companions: { active: null, met: [] } }), false);
    assert.equal(slash({ ...strong, companions: { active: null, met: [] } }, true), true);
    assert.equal(slash(joinCompanion(strong, '슬라임')), true);
    // 자리의 조건이 어긋난 싸움에서는 때가 오지 않으니 평소처럼 벤다
    for (const right of [true, false]) {
        const fight = right ? openFight('얼음 정령') : BREAKS.weather(openFight('얼음 정령'));
        const walker = { ...fight.player, level: 40, atk: 900, companions: { active: null, met: [] } };
        const weak = makeFoe('얼음 정령', {}, { level: 1, hp: 20, maxHp: 20, atk: 1 });
        assert.equal(planSlash({ ...stateOf(walker), gameState: GS.COMBAT, enemy: weak }) !== null, !right);
    }
});

test('[광장] 안전지대마다 있고, 기다리는 자리는 서로 다른 걷는 칸이며 문 앞 · 손님 · 들고 나는 칸을 비켜 간다', () => {
    const met = NAMES.slice(0, 9);
    for (const [loc, map] of Object.entries(TOWN_MAPS)) {
        assert.equal(DB.MAPS[loc].type, 'safe');
        const world = getTownWorld(loc);
        const tiles = map.plaza.map((spot) => toTownTile(map, ...spot));
        const taken = new Set([...world.places.map(({ door }) => door), world.entrance, world.exit,
            ...Object.values(TOWN_GUESTS).filter(({ home }) => home === loc).map(({ stand }) => toTownTile(map, ...stand))]);
        assert.ok(tiles.length >= 6 && new Set(tiles).size === tiles.length, loc);
        for (const tile of tiles) assert.ok(world.road.walkTiles.includes(tile) && !taken.has(tile), `${loc}: ${tile}`);
        assert.equal(getPlazaCompanions(makePlayer({ loc, companions: { active: met[0], met } }), world).length, map.plaza.length, loc);
    }
});

test('[광장] 안전지대의 대기 상태에서, 데려온 종만 바꿔 데리고 나간다', () => {
    const player = joinCompanion(joinCompanion(makePlayer({ loc: HOME }), '늑대'), '슬라임');
    const home = stateOf(player);
    const choose = (state, name) => dispatch(state, AT.CHOOSE_COMPANION, { name, now: NOW });
    assert.equal(getActiveCompanion(choose(home, '늑대').player), '늑대');
    assert.equal(getActiveCompanion(choose(stateOf({ ...player, loc: '북부 요새' }), '늑대').player), '늑대');
    assert.equal(getActiveCompanion(choose(home, null).player), null);
    assert.deepEqual(getMetCompanions(choose(home, null).player), ['늑대', '슬라임']);
    for (const [state, name] of [
        [home, '슬라임'], [home, '숲의 정령'], [home, '없는 종'],
        [{ ...home, gameState: GS.COMBAT }, '늑대'], [stateOf({ ...player, loc: FOREST }), '늑대'], [stateOf({ ...player, challengeModifiers: ['blindMap'] }), '늑대'],
    ]) assert.equal(choose(state, name), state, String(name));
});

test('[여정] 사망 · 계승이면 길동무는 떠나고, 데려온 적 있는 종만 계정에 남는다 — 데려온 적 없으면 칸도 없다', () => {
    const player = joinCompanion(makePlayer(), '늑대');
    for (const kind of ['death', 'ascension']) {
        const kept = pickPermanentPlayerState(player, INITIAL_STATE.player, kind);
        assert.equal(kept.companions, undefined, kind);
        assert.deepEqual(kept.stats.companionLedger, ['늑대'], kind);
        assert.equal(Object.hasOwn(pickPermanentPlayerState(makePlayer(), INITIAL_STATE.player, kind).stats, 'companionLedger'), false, kind);
    }
});

test('[저장] 깨진 값은 없는 것으로 읽는다', () => {
    for (const companions of [null, {}, { active: '늑대', met: null }, { active: '늑대', met: ['슬라임'] }, { active: 'constructor', met: ['constructor'] }]) {
        assert.equal(getActiveCompanion(makePlayer({ companions })), null);
    }
    assert.deepEqual(getMetCompanions(makePlayer({ companions: { active: null, met: ['늑대', '늑대', 3, '없는 종'] } })), ['늑대']);
});

test('[화면] 뿌리친 차례에는 적 위에 표식이 서고, 도감은 데려온 적 있는 종의 조건과 확률만 적는다', () => {
    const { player, enemy } = openFight('숲의 정령');
    const state = { ...stateOf(player), gameState: GS.COMBAT, enemy, combatTurn: 0 };
    const turns = Array.from({ length: 40 }, (_, seed) => dispatch(state, AT.RESOLVE_COMBAT_ACTION, { kind: 'reach', expectedTurn: 0, seed: seed + 1, now: NOW }));
    const refused = turns.filter(({ gameState }) => gameState === GS.COMBAT);
    assert.ok(refused.length > 5 && refused.length < 35, `확률이 갈린다 (${refused.length}/40)`);
    for (const { combatFeedback } of refused) assert.ok(combatFeedback.marks.some(({ id, target }) => id === 'evade' && target === 'enemy'));

    const codex = (who) => renderStatic(createElement(MonsterCodex, { player: { ...who, stats: { ...who.stats, killRegistry: { 늑대: 3 } } }, initialSelectedMonster: '늑대' }));
    assert.doesNotMatch(codex(makePlayer()), /codex-monster-companion/);
    const html = codex(joinCompanion(makePlayer(), '늑대'));
    assert.match(html, /codex-monster-companion/);
    assert.ok(html.includes(COMPANION_TEXT.CODEX(COMPANIONS['늑대'])));
});
