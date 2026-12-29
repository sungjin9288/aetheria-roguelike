import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPANIONS, COMPANION_ROAD_WORK, COMPANION_TEXT, getCompanionWhenText } from '../src/data/companions.ts';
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
import { aidByCompanion, canCompanionAid, getActiveCompanion, getCompanionElement, getCompanionLedger, getMetCompanions, joinCompanion } from '../src/systems/companion.ts';
import { getCompanionReach } from '../src/systems/companionReach.ts';
import { getPackCompanions } from '../src/systems/forestSlice.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { getTownWorld } from '../src/systems/townWalk.ts';
import { planSlash } from '../src/systems/sliceSlash.ts';
import { pickPermanentPlayerState } from '../src/utils/permanentProgress.ts';
import { getStageToasts } from '../src/utils/stageToast.ts';
import { getPlazaCompanions } from '../src/utils/townPeople.ts';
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
/** 종마다 때가 열린 싸움과, 조건 하나만 어긋난 싸움 */
const openFight = (name) => {
    const { when } = COMPANIONS[name];
    const player = {
        ...(DB.MAPS[MINE].monsters.includes(name) ? inMine(when.torches === 'lit') : makePlayer()),
        combatFlags: { ...(when.guarded ? { guardStreak: when.guarded } : {}), ...(when.staggerHeld ? { guardStagger: true } : {}) },
    };
    const enemy = makeFoe(name, { next: when.intent ?? 'attack' }, { hp: when.foeHpAtMost ? Math.floor(1_000 * when.foeHpAtMost) : 1_000, actionCount: when.foeActed ?? 0 });
    return { player, enemy };
};
const BREAKS = {
    foeHpAtMost: ({ player, enemy }) => ({ player, enemy: { ...enemy, hp: enemy.hp + 1 } }),
    foeUnhurt: ({ player, enemy }) => ({ player, enemy: { ...enemy, hp: enemy.maxHp - 1 } }),
    intent: ({ player, enemy }) => ({ player, enemy: { ...enemy, slice: { ...enemy.slice, next: 'attack' } } }),
    foeActed: ({ player, enemy }) => ({ player, enemy: { ...enemy, actionCount: enemy.actionCount - 1 } }),
    guarded: ({ player, enemy }) => ({ player: { ...player, combatFlags: { guardStreak: 1 } }, enemy }),
    staggerHeld: ({ player, enemy }) => ({ player: { ...player, combatFlags: {} }, enemy }),
    torches: ({ player, enemy }, when) => ({ player: { ...inMine(when.torches !== 'lit'), combatFlags: player.combatFlags }, enemy }),
};

test('[표] 데려오는 조건은 종마다 다르고, 확률은 0과 1 사이이며, 표의 종은 모두 첫 조각의 두 지역에 살고 길에서 할 일이 있다', () => {
    const keys = NAMES.map((name) => JSON.stringify(Object.entries(COMPANIONS[name].when).sort()));
    assert.equal(new Set(keys).size, NAMES.length);
    assert.equal(new Set(NAMES.map((name) => COMPANIONS[name].habit)).size, NAMES.length);
    const residents = new Set([...DB.MAPS[FOREST].monsters, ...DB.MAPS[MINE].monsters]);
    for (const name of NAMES) {
        const { when, chance } = COMPANIONS[name];
        assert.ok(chance > 0 && chance < 1, name);
        assert.ok(Object.keys(when).length > 0, `${name}: 조건이 있다`);
        assert.ok(residents.has(name), name);
        assert.ok(COMPANION_ROAD_WORK[getCompanionElement(name)], `${name}: 길의 일`);
        assert.ok(getCompanionWhenText(when).length > 0);
    }
    assert.deepEqual(new Set(NAMES.map((name) => COMPANION_ROAD_WORK[getCompanionElement(name)])), new Set(['thicket', 'boulder', 'glow', 'scent']));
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
        assert.deepEqual(refused.player.companions, { active: null, met: [] });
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

test('[베기] 한 번도 손을 내밀지 않은 여정은 그대로 베고, 내민 뒤에는 아직 데려오지 않은 종을 베지 않는다 — 자동은 벤다', () => {
    const strong = makePlayer({ level: 40, atk: 900 });
    const enemy = makeFoe('슬라임', {}, { level: 1, hp: 20, maxHp: 20, atk: 1 });
    const slash = (player, auto = false) => planSlash({ ...stateOf(player), gameState: GS.COMBAT, enemy }, { auto }) !== null;
    assert.equal(slash(strong), true);
    assert.equal(slash({ ...strong, companions: { active: null, met: [] } }), false);
    assert.equal(slash({ ...strong, companions: { active: null, met: [] } }, true), true);
    assert.equal(slash(joinCompanion(strong, '슬라임')), true);
});

test('[광장] 시작의 마을의 대기 상태에서, 데려온 종만 바꿔 데리고 나간다', () => {
    const player = joinCompanion(joinCompanion(makePlayer({ loc: HOME }), '늑대'), '슬라임');
    const home = stateOf(player);
    const choose = (state, name) => dispatch(state, AT.CHOOSE_COMPANION, { name, now: NOW });
    assert.equal(getActiveCompanion(choose(home, '늑대').player), '늑대');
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
