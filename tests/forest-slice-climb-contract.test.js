import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { CLIMB_BLESSING_IDS } from '../src/data/climbBlessings.js';
import { BALANCE } from '../src/data/constants.js';
import { DB } from '../src/data/db.js';
import { MSG } from '../src/data/messages.js';
import { AT } from '../src/reducers/actionTypes.js';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.js';
import { GS } from '../src/reducers/gameStates.js';
import { CombatEngine } from '../src/systems/CombatEngine.js';
import { getClimbBlessings } from '../src/systems/climbBlessing.js';
import { readClimbRecord } from '../src/systems/climbRecord.js';
import {
    drawAltarOffer, getActiveClimbRole, getAltarOffer, getClimbNodeRole, getClimbPlan, isQuietClimbStep, isUnusedAltar, planClimb, stampSliceEnemy,
} from '../src/systems/fieldClimb.js';
import { buildClimbGuardian, buildClimbPackLeader, isGuardianWaiting, pickGuardianSpecies } from '../src/systems/fieldGuardian.js';
import { createFieldMapState } from '../src/systems/fieldMapWalk.js';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.js';
import { getFieldMapOmens } from '../src/systems/fieldNodeOmen.js';
import { planFieldSweep } from '../src/systems/fieldNodeWalk.js';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.js';
import { getPackCompanions } from '../src/systems/forestSlice.js';
import { planSlash } from '../src/systems/sliceSlash.js';
import { getEffectiveMaxHp } from '../src/systems/vitals.js';
import { useFieldMap } from '../src/hooks/useFieldMap.js';
import { getClimbSummary } from '../src/utils/climbSummary.js';
import { isEncounterBoss } from '../src/utils/bossPresence.js';
import { migrateData } from '../src/utils/dataMigration.js';
import { spawnEnemy } from '../src/utils/exploreUtils.js';
import { createDomainRandom, deriveSeed } from '../src/utils/seededRandom.js';
import { mountHook } from './helpers/liveHook.mjs';
import { CLIMB_NOW as NOW, climbTrace, createClimbHarness, makeClimbState, walkNode, withFixedWorld } from './helpers/forestClimb.ts';

/**
 * 숲 조각 B단계 — 등반 핵심(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §2 · §5 자리 · §6).
 *
 * 첫 번째 계약은 A단계와 같다: 끄면 지도 · 탐험 · 걸음 · 난수 소비가 지금 게임과 같다. 그다음이 무리 층 · 제단 · 걸으며 베기 · 꼭대기
 * 지킴이 · 등반 기록이다. 모든 판정은 지도 씨앗의 도메인 난수라 `Math.random`을 부르지 않는다.
 */

const RULES = BALANCE.FOREST_SLICE;
const FOREST = RULES.REGIONS[0];
const MAP = DB.MAPS[FOREST];
const ON = { forestSlice: true };

const onState = (overrides = {}) => makeClimbState(FOREST, { settings: ON, ...overrides });
const reduce = (state, type, payload) => gameReducer(state, { type, payload });
const layoutOf = (state) => getFieldNodeLayout(state.player.fieldMap, MAP);
const step = (state, nodeId) => reduce(state, AT.FIELD_STEP, { nodeId, now: NOW });
const withField = (state, patch) => ({ ...state, player: { ...state.player, fieldMap: { ...state.player.fieldMap, ...patch } } });
const withPlayer = (state, patch) => ({ ...state, player: { ...state.player, ...patch } });
const withSeed = (state, seed) => withField(state, { seed, pos: 0, visited: [0] });
const nodesOn = (layout, row, kind = 'encounter') => layout.nodes.filter((node) => node.row === row && node.kind === kind);
/** 그 층에서 일을 맡는 노드 — 상자가 아닌 노드 전부다. */
const roleNodesOn = (layout, row) => layout.nodes.filter((node) => node.row === row && node.kind !== 'chest');
/** 그 노드의 바로 아래까지 밟은 상태. */
const below = (state, node) => {
    const layout = layoutOf(state);
    const path = [];
    for (let at = node; at.row > 0;) { at = layout.nodes.find((one) => one.next.includes(at.id)); path.push(at.id); }
    return withField(state, { pos: path[0], visited: [...path].sort((a, b) => a - b) });
};
/** 조건에 맞는 지도의 상태 — 씨앗은 1부터 센다. */
const findState = (match, base = onState()) => {
    for (let seed = 1; seed < 3000; seed += 1) {
        const state = withSeed(base, seed);
        if (match(layoutOf(state), planClimb(layoutOf(state)))) return state;
    }
    throw new Error('조건에 맞는 지도가 없다');
};
const altarState = (base) => {
    const state = findState((layout, plan) => plan.altarFloors.length === 2 && nodesOn(layout, plan.altarFloors[0]).length === 2, base);
    const [altar, twin] = nodesOn(layoutOf(state), planClimb(layoutOf(state)).altarFloors[0]);
    return { state: below(state, altar), altar, twin };
};
const packState = (base, kind = 'encounter') => {
    const state = findState((layout, plan) => nodesOn(layout, plan.packFloors[0], kind).length > 0 && roleNodesOn(layout, plan.packFloors[0]).length > 1, base);
    const layout = layoutOf(state);
    const row = planClimb(layout).packFloors[0];
    const pack = nodesOn(layout, row, kind)[0];
    return { state: below(state, pack), pack, twin: roleNodesOn(layout, row).find((node) => node.id !== pack.id) };
};
const summitState = (base = onState()) => {
    const layout = layoutOf(base);
    return withField(base, { pos: layout.summit, visited: [0, layout.summit] });
};
const foe = (extra = {}) => ({
    name: '늑대', baseName: '늑대', level: 1, regionLevel: 1, hp: 60, maxHp: 60, atk: 12, def: 0, exp: 20, gold: 18,
    pattern: { guardChance: 0, heavyChance: 0 }, ...extra,
});
/** 무리 노드가 세운 우두머리(`buildClimbPackLeader`의 표시). */
const leader = (extra = {}) => foe({ climbPack: true, ...extra });
const meet = (state, enemy) => reduce(reduce(state, AT.SET_ENEMY, enemy), AT.SET_GAME_STATE, GS.COMBAT);
const act = (state, kind, seed = 11) => reduce(state, AT.RESOLVE_COMBAT_ACTION, { kind, expectedTurn: state.combatTurn, seed, now: NOW });
const slash = (state, seed = 11) => reduce(state, AT.FIELD_SLASH, { seed, now: NOW });
const forbidRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('숲 조각의 등반 판정은 Math.random을 쓰지 않는다'); };
    try { return run(); } finally { Math.random = original; }
};

// ── 1. 끄면 지금 게임과 같다 ────────────────────────────────────────────────

/** 숲 조각을 넣기 전 커밋(23bdb911)의 소스로 같은 등반 12판을 돌려 얻은 값이다. */
const OFF_CLIMB_DIGEST = '370f9237795eedc78b9e94a8f21b7452a94047083ea9536663b4977c407122ad';

test('끈 숲 — 지도 · 탐험 · 걸음 · 난수 수 · 액션 순서가 숲 조각을 넣기 전과 같다(값 고정)', async () => {
    const rows = [];
    for (let seed = 1; seed <= 12; seed += 1) rows.push(await climbTrace(FOREST, { forestSlice: false }, seed));
    const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
    assert.ok(rows.flat().length > 100, '걸음이 충분해야 한다');
    assert.equal(digest, OFF_CLIMB_DIGEST);
});

test('끈 숲에는 숲 조각의 흔적이 없다 — 표시 · 기록 · 제단 · 베기 액션 · 지킴이', async () => {
    for (let seed = 1; seed <= 6; seed += 1) {
        await withFixedWorld(seed, async () => {
            const harness = createClimbHarness(makeClimbState(FOREST, { settings: { forestSlice: false }, stats: { explores: seed } }), seed);
            const layout = layoutOf(harness.state());
            for (let node = layout.nodes[0]; node.next.length > 0; node = layout.nodes[node.next[0]]) await walkNode(harness, node.next[0], seed);
            const { fieldMap } = harness.state().player;
            for (const key of ['altarOffer', 'climb', 'blessings']) assert.equal(key in (fieldMap ?? {}), false, key);
            assert.equal(harness.types.includes(AT.FIELD_SLASH), false);
            assert.equal(isGuardianWaiting(harness.state().player), false);
        });
    }
    const off = makeClimbState(FOREST, { settings: { forestSlice: false } });
    const enemy = foe();
    assert.equal(stampSliceEnemy(off.player, enemy), enemy, '같은 참조');
    assert.equal(reduce(off, AT.SET_ENEMY, enemy).enemy, enemy);
    const fighting = meet(off, enemy);
    assert.equal(slash(fighting), fighting, '벨 수 없다');
    const top = summitState(off);
    assert.equal(reduce(top, AT.FIELD_SUMMIT, { seq: 1, choice: { kind: 'guardian' }, now: NOW }), top);
});

test('규칙은 사냥 지역 어디서나 서고, 반격 자세는 Lv8 지역부터 섞인다', () => {
    const regionLevel = (loc) => Number([DB.MAPS[loc].level].flat()[0]);
    for (const loc of RULES.REGIONS) {
        const { enemy } = reduce(withPlayer(onState(), { loc, fieldMap: null }), AT.SET_ENEMY, foe());
        assert.equal(Boolean(enemy.slice), true, loc);
        assert.equal(Boolean(enemy.slice.counters), regionLevel(loc) >= RULES.COUNTER_MIN_LEVEL, loc);
    }
    assert.ok(RULES.REGIONS.some((loc) => regionLevel(loc) < RULES.COUNTER_MIN_LEVEL) && RULES.REGIONS.some((loc) => regionLevel(loc) >= RULES.COUNTER_MIN_LEVEL));
});

test('어느 사냥 지역의 지도에서도 제단 둘 · 무리 층 셋 · 지킴이가 선다', () => {
    for (const loc of RULES.REGIONS) for (let seed = 1; seed <= 12; seed += 1) {
        const map = DB.MAPS[loc];
        const plan = planClimb(generateFieldNodeMap(loc, seed, map.level, map.exits));
        assert.deepEqual([plan.altarFloors.length, plan.packFloors.length], [2, RULES.PACK_FLOORS], `${loc} ${seed}`);
        assert.ok(pickGuardianSpecies(map), loc);
    }
});

// ── 2. 자리 — 제단 층 · 무리 층 ─────────────────────────────────────────────

test('등반 계획 — 제단은 ⌊n/3⌋ · ⌊2n/3⌋에 가장 가까운 두 층, 무리는 그 밖의 층 셋이고 같은 지도면 언제나 같다', () => {
    const packRows = new Set();
    for (const loc of [FOREST, '서쪽 평원', '용암 지대', '마왕성']) for (let seed = 1; seed <= 300; seed += 1) {
        const map = DB.MAPS[loc];
        const layout = generateFieldNodeMap(loc, seed, map.level, map.exits);
        const shape = JSON.stringify(layout);
        const plan = forbidRandom(() => planClimb(layout));
        const middle = Array.from({ length: layout.rows }, (_value, index) => index + 1);
        const floors = middle.filter((row) => roleNodesOn(layout, row).length > 0);
        assert.deepEqual(floors, middle, '상자만 있는 층은 없다 — 그래서 제단은 언제나 두 층이다');
        assert.deepEqual([...plan.altarFloors], [Math.floor(layout.rows / 3), Math.floor((layout.rows * 2) / 3)], `${loc} ${seed}`);
        assert.equal(plan.packFloors.length, RULES.PACK_FLOORS, `${loc} ${seed}`);
        assert.equal(new Set(plan.packFloors).size, plan.packFloors.length, '서로 다른 층');
        for (const row of plan.packFloors) {
            assert.ok(floors.includes(row) && !plan.altarFloors.includes(row), '입구 · 꼭대기 · 제단 층은 무리가 아니다');
            packRows.add(row);
        }
        assert.deepEqual(planClimb(generateFieldNodeMap(loc, seed, map.level, map.exits)), plan, '결정론');
        assert.equal(JSON.stringify(layout), shape, '노드 목록 · 종류는 그대로다');
    }
    assert.ok(packRows.size > 4, '무리 층이 한 곳에 몰리지 않는다');
});

test('목표 층에 맡을 노드가 없으면 가장 가까운 다른 층이 제단이다 — 두 제단은 서로 다른 층이다', () => {
    const node = (id, row, kind) => ({ id, row, kind, next: [] });
    const layout = (kinds) => ({ loc: FOREST, seed: 5, rows: kinds.length, nodes: [node(0, 0, 'entrance'), ...kinds.map((kind, index) => node(index + 1, index + 1, kind)), node(99, kinds.length + 1, 'summit')] });
    assert.deepEqual([...planClimb(layout(['path', 'chest', 'path', 'chest', 'path', 'encounter', 'path'])).altarFloors], [1, 3]);
    assert.deepEqual([...planClimb(layout(['chest', 'chest', 'chest', 'chest', 'path', 'path', 'chest'])).altarFloors], [5, 6]);
    assert.deepEqual(planClimb(layout(['chest', 'chest', 'chest'])), { altarFloors: [], packFloors: [] });
});

test('제단 층 · 무리 층의 상자가 아닌 노드는 모두 그 일을 맡는다 — 상자 · 입구 · 꼭대기 · 그 밖의 층은 그대로다', () => {
    const roles = { altar: new Set(), pack: new Set() };
    for (let seed = 1; seed <= 60; seed += 1) {
        const state = withSeed(onState(), seed);
        const field = state.player.fieldMap;
        const plan = getClimbPlan(field);
        for (const node of layoutOf(state).nodes) {
            const holds = node.kind === 'encounter' || node.kind === 'path';
            const expected = !holds ? null : plan.altarFloors.includes(node.row) ? 'altar' : plan.packFloors.includes(node.row) ? 'pack' : null;
            assert.equal(getClimbNodeRole(field, node.id), expected);
            assert.equal(getActiveClimbRole(state.player, node.id), expected);
            assert.equal(getActiveClimbRole({ ...state.player, settings: { forestSlice: false } }, node.id), null, '끄면 없다');
            if (expected) roles[expected].add(node.kind);
        }
        for (const id of getFieldMapOmens(state.player).keys()) assert.equal(getClimbNodeRole(field, id), null, '제단 · 무리에는 기척을 달지 않는다');
    }
    assert.deepEqual([roles.altar.size, roles.pack.size], [2, 2], '조우 노드도 빈 길도 맡는다');
});

test('무작위로 올라도 제단과 무리를 만난다 — 등반마다 무리 두 번 이상, 상자를 비켜 가면 제단 둘 · 무리 셋이다', () => {
    const climbs = 400;
    const total = { altar: 0, pack: 0, avoidAltar: 0, avoidPack: 0, none: 0 };
    for (let seed = 1; seed <= climbs; seed += 1) {
        const state = withSeed(onState(), seed);
        const layout = layoutOf(state);
        const rng = createDomainRandom(seed, 'random-walk');
        let packs = 0;
        for (let node = layout.nodes[0]; node.next.length > 0;) {
            node = layout.nodes[node.next[Math.floor(rng() * node.next.length)]];
            const role = getClimbNodeRole(state.player.fieldMap, node.id);
            if (role) total[role] += 1;
            if (role === 'pack') packs += 1;
        }
        if (packs === 0) total.none += 1;
        const plan = planClimb(layout);
        total.avoidAltar += plan.altarFloors.length;
        total.avoidPack += plan.packFloors.length;
    }
    assert.ok(total.pack / climbs >= 2 && total.pack / climbs <= 3, `무리 ${total.pack / climbs}`);
    assert.ok(total.altar / climbs >= 1.2, `제단 ${total.altar / climbs}`);
    assert.ok(total.none / climbs < 0.05, `무리를 만나지 않는 등반 ${total.none / climbs}`);
    assert.deepEqual([total.avoidAltar / climbs, total.avoidPack / climbs], [2, 3]);
});

// ── 3. 제단 ─────────────────────────────────────────────────────────────────

test('제단 — 밟으면 탐험하지 않고 아직 없는 축복 셋을 보인다', () => {
    const { state, altar } = altarState();
    const next = forbidRandom(() => step(state, altar.id));
    const field = next.player.fieldMap;
    assert.equal(field.pos, altar.id);
    assert.equal(field.pending, null, '탐험할 일이 남지 않는다');
    assert.equal(field.altarOffer.length, RULES.ALTAR_OFFER_COUNT);
    assert.equal(new Set(field.altarOffer).size, RULES.ALTAR_OFFER_COUNT);
    assert.ok(field.altarOffer.every((id) => CLIMB_BLESSING_IDS.includes(id)));
    assert.deepEqual(getAltarOffer(next.player), field.altarOffer);
    assert.equal(next.logs.at(-1).text, MSG.SLICE_ALTAR_FOUND);
    assert.equal(next.player.stats.explores, state.player.stats.explores);
    const off = withPlayer(state, { settings: { forestSlice: false } });
    assert.deepEqual(step(off, altar.id).player.fieldMap.pending, { kind: 'encounter' }, '끄면 보통 조우다');
    const quiet = findState((layout, plan) => nodesOn(layout, plan.altarFloors[0], 'path').length > 0);
    const path = nodesOn(layoutOf(quiet), planClimb(layoutOf(quiet)).altarFloors[0], 'path')[0];
    assert.equal(step(below(quiet, path), path.id).player.fieldMap.altarOffer.length, RULES.ALTAR_OFFER_COUNT, '빈 길도 제단 층이면 제단이다');
    assert.equal(step(below(withPlayer(quiet, { settings: { forestSlice: false } }), path), path.id).player.fieldMap.altarOffer, undefined);
});

test('축복 후보는 지도 씨앗 · 층이 정한다 — 가진 것은 빠지고 뒤의 것이 그 자리를 채운다', () => {
    const seen = new Set();
    for (let seed = 1; seed <= 200; seed += 1) {
        const field = { loc: FOREST, seed };
        const full = drawAltarOffer(field, 2, []);
        assert.deepEqual(drawAltarOffer(field, 2, []), full);
        seen.add(full.join());
        const rest = drawAltarOffer(field, 2, [full[0]]);
        assert.deepEqual(rest.slice(0, 2), full.slice(1));
        assert.equal(rest.includes(full[0]), false);
        assert.equal(drawAltarOffer(field, 2, CLIMB_BLESSING_IDS.slice(1)).length, 1);
        assert.deepEqual(drawAltarOffer(field, 2, CLIMB_BLESSING_IDS), []);
    }
    assert.ok(seen.size > 60, '지도마다 다르다');
});

test('고르기 전에는 걸음 · 마당 · 자동 탐험을 받지 않는다 — 보인 축복만 고를 수 있고 한 번이다', () => {
    const { state, altar } = altarState(onState({ fieldClearedRegions: [FOREST] }));
    const open = step(state, altar.id);
    const layout = layoutOf(open);
    assert.equal(step(open, altar.next[0]), open);
    assert.equal(step(open, state.player.fieldMap.pos), open, '되돌아가지도 못한다');
    assert.equal(reduce(open, AT.FIELD_AUTO_START, { now: NOW }), open);
    // 마당에서도 같다 — 보인 축복이 남은 채 마당에 설 수는 없지만, 판정은 자리와 무관하게 걸음 판정 하나다.
    assert.equal(reduce(open, AT.FIELD_SUMMIT, { seq: open.player.fieldMap.seq, choice: { kind: 'exit', to: layout.exits[0] }, now: NOW }), open);
    const [first] = open.player.fieldMap.altarOffer;
    const missing = CLIMB_BLESSING_IDS.find((id) => !open.player.fieldMap.altarOffer.includes(id));
    for (const bad of [missing, '없는 축복', undefined]) assert.equal(reduce(open, AT.FIELD_CHOOSE_BLESSING, { blessingId: bad, now: NOW }), open, String(bad));
    const chosen = reduce(open, AT.FIELD_CHOOSE_BLESSING, { blessingId: first, now: NOW });
    assert.deepEqual(getClimbBlessings(chosen.player), [first]);
    assert.equal('altarOffer' in chosen.player.fieldMap, false);
    assert.equal(reduce(chosen, AT.FIELD_CHOOSE_BLESSING, { blessingId: first, now: NOW }), chosen, '연타');
    assert.notEqual(step(chosen, altar.next[0]), chosen, '고른 뒤에는 걷는다');
    const passed = reduce(open, AT.FIELD_CHOOSE_BLESSING, { blessingId: null, now: NOW });
    assert.deepEqual(getClimbBlessings(passed.player), []);
    assert.equal(getAltarOffer(passed.player), null);
    const busy = { ...open, gameState: GS.COMBAT };
    assert.equal(reduce(busy, AT.FIELD_CHOOSE_BLESSING, { blessingId: first, now: NOW }), busy);
});

test('제단은 층마다 한 번이다 — 같은 층의 다른 제단은 고른 뒤에도 지나친 뒤에도 조용한 걸음이다', () => {
    for (const pick of [0, null]) {
        const { state, altar, twin } = altarState();
        const open = step(state, altar.id);
        assert.equal(isUnusedAltar(state.player, altar.id), true);
        assert.equal(isUnusedAltar(state.player, twin.id), true);
        const done = reduce(open, AT.FIELD_CHOOSE_BLESSING, { blessingId: pick === null ? null : open.player.fieldMap.altarOffer[pick], now: NOW });
        assert.equal(isUnusedAltar(done.player, twin.id), false);
        assert.equal(isQuietClimbStep(done.player, done.player.fieldMap, layoutOf(done), twin.id), true);
        const moved = step(done, twin.id);
        assert.equal(moved.player.fieldMap.pos, twin.id);
        assert.equal(moved.player.fieldMap.pending ?? null, null);
        assert.equal(getAltarOffer(moved.player), null);
    }
});

test('둘째 제단은 이미 가진 축복을 보이지 않는다', () => {
    const { state, altar } = altarState();
    const open = step(state, altar.id);
    const chosen = reduce(open, AT.FIELD_CHOOSE_BLESSING, { blessingId: open.player.fieldMap.altarOffer[0], now: NOW });
    const layout = layoutOf(chosen);
    const second = roleNodesOn(layout, planClimb(layout).altarFloors[1])[0];
    const at = below(chosen, second);
    const next = step(withField(at, { visited: [...new Set([...at.player.fieldMap.visited, altar.id])].sort((a, b) => a - b) }), second.id);
    assert.equal(next.player.fieldMap.altarOffer.includes(getClimbBlessings(chosen.player)[0]), false);
    assert.equal(next.player.fieldMap.altarOffer.length, RULES.ALTAR_OFFER_COUNT);
});

test('제단의 세이브 — 다시 불러와도 같은 셋이고, 망가진 값은 걷기를 막지 않는다', () => {
    const { state, altar } = altarState();
    const open = step(state, altar.id);
    const saved = JSON.parse(JSON.stringify({ player: open.player, gameState: GS.IDLE, enemy: null, grave: null, currentEvent: null, quickSlots: [null, null, null], pendingRelics: null }));
    const loaded = reduce(structuredClone(INITIAL_STATE), AT.LOAD_DATA, migrateData(saved, { now: NOW }));
    assert.deepEqual(getAltarOffer(loaded.player), open.player.fieldMap.altarOffer);
    assert.equal(step(loaded, altar.next[0]).player.fieldMap.pos, altar.id, '불러온 뒤에도 걷지 못한다');
    for (const broken of [[], ['모름'], 'sweep', [null], undefined]) {
        const bad = withField(open, { altarOffer: broken });
        assert.equal(getAltarOffer(bad.player), null, JSON.stringify(broken));
        assert.notEqual(step(bad, altar.next[0]), bad);
    }
    assert.deepEqual(getAltarOffer(withField(open, { altarOffer: ['sweep', 'sweep', '모름', 'topple'] }).player), ['sweep', 'topple']);
    assert.deepEqual(getAltarOffer(withField(open, { altarOffer: ['sweep', 'topple'], blessings: ['sweep'] }).player), ['topple']);
    const elsewhere = withField(open, { pos: 0 });
    assert.equal(getAltarOffer(elsewhere.player), null, '제단에 서 있지 않으면 없는 것이다');
    assert.notEqual(step(elsewhere, layoutOf(open).nodes[0].next[0]), elsewhere);
    const off = withPlayer(open, { settings: { forestSlice: false } });
    assert.equal(getAltarOffer(off.player), null, '설정을 끄면 막지 않는다');
    assert.notEqual(step(off, altar.next[0]), off);
});

test('자동 걷기는 제단까지 걸어가고, 축복이 보이는 동안에는 손으로도 자동으로도 걷지 못한다 — 실제 훅', async () => {
    const base = onState({ settings: { forestSlice: true, fieldRoadPrototype: false } });
    let start = null;
    let altar = null;
    for (let seed = 1; seed < 400 && !start; seed += 1) {
        const state = withSeed(base, seed);
        const layout = layoutOf(state);
        for (const node of nodesOn(layout, planClimb(layout).altarFloors[0] ?? -1)) {
            const at = below(state, node);
            // 아래층을 모두 밟았다 — 다음은 이 제단이다
            const swept = withField(at, { visited: layout.nodes.filter(({ row }) => row < node.row).map(({ id }) => id) });
            if (planFieldSweep(layout, swept.player.fieldMap) === node.id) [start, altar] = [swept, node];
        }
    }
    assert.ok(start, '자동 걷기가 제단으로 가는 지도가 있어야 한다');
    const run = async (state) => {
        const steps = [];
        const stops = [];
        const hook = await mountHook(useFieldMap, {
            state, actions: { fieldStepNode: (nodeId) => steps.push(nodeId), combat: () => undefined, processFieldPending: async () => undefined },
            addLog: (_type, text) => stops.push(text), blocked: false, paused: false, timeScale: 0.05, seasonActive: false,
        });
        try {
            const { canWalk, autoWalk } = hook.value();
            await hook.run(() => hook.value().startAutoWalk());
            await hook.run(() => new Promise((resolve) => { setTimeout(resolve, 150); }));
            return { steps, stops, canWalk, canStart: autoWalk.canStart, running: hook.value().autoWalk.running };
        } finally {
            await hook.unmount();
        }
    };
    const walked = await run(start);
    assert.ok(walked.steps.length > 0 && walked.steps.every((id) => id === altar.id), '제단도 지도의 한 곳이다 — 걸어가면 축복이 열린다');
    assert.deepEqual([walked.running, walked.stops], [true, []]);
    const offering = await run(step(start, altar.id));
    assert.deepEqual([offering.steps, offering.canWalk, offering.canStart, offering.running], [[], false, false, true], '고르기를 기다린다');
});

// ── 4. 숲에서 나타난 적 ─────────────────────────────────────────────────────

test('숲에서 나타난 적은 모두 규칙을 받는다 — 무리 노드가 세운 일반 적에만 동료가 붙고, 갱신은 다시 찍지 않는다', () => {
    const { state, pack } = packState();
    const at = withField(state, { pos: pack.id });
    const met = forbidRandom(() => reduce(at, AT.SET_ENEMY, leader()));
    assert.equal(getPackCompanions(met.enemy), RULES.PACK_SIZE);
    assert.deepEqual(reduce(at, AT.SET_ENEMY, leader()).enemy, met.enemy, '같은 자리 · 같은 종이면 같은 첫 예고');
    // 무리 노드에 서 있어도 무리 싸움이 아니면(정찰 · 사건) 혼자다
    for (const where of [state, at, withField(state, { pos: 0 })]) {
        const plain = reduce(where, AT.SET_ENEMY, foe());
        assert.ok(plain.enemy.slice);
        assert.equal(getPackCompanions(plain.enemy), 0);
    }
    for (const extra of [{ isElite: true }, { isBoss: true }, { phase2: { name: '격노' } }]) {
        const strong = reduce(at, AT.SET_ENEMY, leader(extra)).enemy;
        assert.ok(strong.slice, '정예 · 보스도 예고대로 싸운다');
        assert.equal(getPackCompanions(strong), 0);
    }
    const hurt = reduce(met, AT.SET_ENEMY, (enemy) => ({ ...enemy, hp: 5 }));
    assert.deepEqual(hurt.enemy.slice, met.enemy.slice);
    assert.equal(reduce(met, AT.SET_ENEMY, null).enemy, null);
    assert.equal('slice' in reduce(withPlayer(at, { loc: '혼돈의 심연' }), AT.SET_ENEMY, foe()).enemy, false);
});

// ── 5. 걸으며 베기 ──────────────────────────────────────────────────────────

test('걸으며 베기는 같은 씨앗의 공격 한 번과 같은 플레이어를 남긴다', () => {
    let slashed = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
        const fighting = meet(onState({ atk: 400 }), foe({ hp: 40, maxHp: 40 }));
        const tapped = act(fighting, 'attack', seed);
        const walked = slash(fighting, seed);
        assert.equal(walked.gameState, GS.IDLE);
        const { climb: walkedClimb, ...walkedField } = walked.player.fieldMap;
        const { climb: tappedClimb, ...tappedField } = tapped.player.fieldMap;
        assert.deepEqual({ ...walked.player, fieldMap: walkedField }, { ...tapped.player, fieldMap: tappedField });
        assert.deepEqual(walked.postCombatResult, tapped.postCombatResult);
        assert.deepEqual(walked.logs, tapped.logs);
        assert.equal(walked.combatTurn, tapped.combatTurn);
        assert.deepEqual([walkedClimb.slashes, walkedClimb.fights, tappedClimb.slashes, tappedClimb.fights], [1, 0, 0, 1]);
        const { slash: signal, ...feedback } = walked.combatFeedback;
        assert.deepEqual(feedback, tapped.combatFeedback);
        assert.equal(signal.baseName, '늑대');
        assert.equal(signal.actions, 1);
        assert.equal(signal.pack, false);
        assert.equal(signal.damage, tapped.combatFeedback.slice.dealt);
        assert.equal(signal.lost, 0, '한 번에 쓰러뜨리면 맞지 않는다');
        slashed += 1;
    }
    assert.equal(slashed, 40);
});

test('고른 기술로만 한 번에 쓰러지면 그 기술로 벤다', () => {
    const base = onState({ job: '마법사', atk: 60, level: 10, mp: 300, maxMp: 300 });
    let found = null;
    for (let hp = 20; hp < 600 && !found; hp += 5) {
        const fighting = meet(base, foe({ hp, maxHp: hp }));
        if (planSlash(fighting)?.kind === 'skill') found = fighting;
    }
    assert.ok(found, '기술로만 끝나는 적이 있어야 한다');
    const { climb: _a, ...walked } = slash(found, 5).player.fieldMap;
    const { climb: _b, ...tapped } = act(found, 'skill', 5).player.fieldMap;
    assert.deepEqual(walked, tapped);
    assert.equal(slash(found, 5).player.mp, act(found, 'skill', 5).player.mp);
});

test('베지 않는 싸움은 그대로 열린다 — 한 번에 못 이기는 적 · 정예 · 보스 · 지킴이 · 이미 행동한 적 · 흐트러진 플레이어', () => {
    const strong = onState({ atk: 400 });
    const cases = {
        '한 번에 못 이김': meet(onState({ atk: 5 }), foe({ hp: 5000, maxHp: 5000 })),
        정예: meet(strong, foe({ isElite: true, hp: 10, maxHp: 10 })),
        보스: meet(strong, foe({ isBoss: true, hp: 10, maxHp: 10 })),
        지킴이: meet(strong, foe({ climbGuardian: true, hp: 10, maxHp: 10 })),
        '레벨 차이가 큰 지킴이': meet(withPlayer(strong, { level: 30 }), foe({ climbGuardian: true, hp: 10, maxHp: 10 })),
        미믹: meet(strong, foe({ phase2: { name: '격노' }, hp: 10, maxHp: 10 })),
        '이미 행동함': meet(strong, foe({ actionCount: 1, hp: 10, maxHp: 10 })),
        기절: meet(withPlayer(strong, { status: ['stun'] }), foe({ hp: 10, maxHp: 10 })),
        '대기 상태': reduce(strong, AT.SET_ENEMY, foe({ hp: 10, maxHp: 10 })),
    };
    for (const [label, state] of Object.entries(cases)) assert.equal(slash(state), state, label);
    const open = meet(strong, foe({ hp: 10, maxHp: 10 }));
    for (const seed of [undefined, NaN, 'x']) assert.equal(reduce(open, AT.FIELD_SLASH, { seed, now: NOW }), open, `씨앗 ${seed}`);
});

test('레벨 차이가 큰 무리만 벤다 — 같은 공격을 이길 때까지 되풀이하고 결과 카드는 접힌 카드다', () => {
    const { state, pack } = packState(onState({ atk: 300, level: 1 + RULES.OUTLEVEL_GAP }));
    const at = withField(state, { pos: pack.id });
    const fighting = meet(at, leader());
    assert.equal(getPackCompanions(fighting.enemy), RULES.PACK_SIZE);
    const walked = slash(fighting, 21);
    assert.equal(walked.gameState, GS.IDLE);
    assert.equal(walked.combatFeedback.slash.pack, true);
    assert.equal(walked.combatFeedback.slash.actions, RULES.PACK_SIZE);
    assert.ok(walked.combatFeedback.slash.lost > 0, '무리는 베는 동안 맞는다');
    assert.equal(walked.combatFeedback.slash.lost, fighting.player.hp - walked.player.hp, '지도의 숫자는 실제로 잃은 생명이다');
    assert.equal(walked.postCombatResult.swift, true);
    let tapped = act(fighting, 'attack', 21);
    for (let nth = 1; nth < RULES.PACK_SIZE; nth += 1) tapped = act(tapped, 'attack', deriveSeed(21, 'slash', nth));
    const strip = ({ fieldMap: { climb: _climb, ...field }, ...player }) => ({ ...player, fieldMap: field });
    assert.deepEqual(strip(walked.player), strip(tapped.player), '수동으로 같은 수만큼 누른 것과 같다');
    const record = readClimbRecord(walked.player.fieldMap);
    assert.deepEqual([record.fights, record.slashes, record.packs], [0, 1, 1]);
    for (const [label, other] of Object.entries({
        '레벨 차이 부족': meet(withPlayer(at, { level: RULES.OUTLEVEL_GAP }), leader()),
        '생명이 문턱 아래': meet(withPlayer(at, { hp: 100 }), leader()),
        '수 안에 못 이김': meet(at, leader({ hp: 50_000, maxHp: 50_000 })),
    })) assert.equal(slash(other), other, label);
});

test('무리 노드 — 처음 밟으면 탐험이 아니라 무리와의 싸움이고, 같은 층의 다른 무리도 따로 싸운다', () => {
    for (const kind of ['encounter', 'path']) {
        const { state, pack, twin } = packState(undefined, kind);
        const next = forbidRandom(() => step(state, pack.id));
        assert.deepEqual(next.player.fieldMap.pending, { kind: 'pack' }, kind);
        assert.equal(isQuietClimbStep(state.player, state.player.fieldMap, layoutOf(state), pack.id), false);
        const cleared = reduce(next, AT.FIELD_CLEAR_PENDING, { kind: 'pack' });
        assert.equal(cleared.player.fieldMap.pending, null);
        assert.deepEqual(step(cleared, twin.id).player.fieldMap.pending, { kind: 'pack' }, '옆 노드는 다른 무리다');
        const back = step(cleared, state.player.fieldMap.pos);
        assert.equal(step(back, pack.id).player.fieldMap.pending ?? null, null, '이미 밟은 노드는 조용하다');
        const off = step(withPlayer(state, { settings: { forestSlice: false } }), pack.id).player.fieldMap.pending ?? null;
        assert.deepEqual(off, kind === 'encounter' ? { kind: 'encounter' } : null, '끄면 그 노드의 종류 그대로다');
    }
});

test('무리의 우두머리는 그 지역의 일반 종 하나다 — 지도 씨앗 · 노드가 정하고 접두어 · 정예 · 보스가 없다', () => {
    const species = new Set();
    for (let seed = 1; seed <= 200; seed += 1) {
        const { player } = withField(withSeed(onState(), seed), { pos: 1 + (seed % 9) });
        const leader = forbidRandom(() => buildClimbPackLeader(player));
        assert.deepEqual(buildClimbPackLeader(player), leader);
        assert.ok(MAP.monsters.includes(leader.baseName) && !isEncounterBoss(leader.baseName, MAP));
        assert.equal(leader.name, leader.baseName, '접두어가 없다');
        assert.equal(Boolean(leader.isElite) || Boolean(leader.isBoss) || Boolean(leader.phase2), false);
        assert.equal(leader.level, MAP.level);
        species.add(leader.baseName);
    }
    assert.equal(species.size, MAP.monsters.filter((name) => !isEncounterBoss(name, MAP)).length, '모든 일반 종이 나온다');
});

test('실제 조우 — 무리 노드는 언제나 무리와의 싸움을 열고 탐험 난수 · 탐험 수를 쓰지 않으며, 레벨 차이가 크면 화면 없이 끝난다', async () => {
    for (let seed = 1; seed <= 40; seed += 1) {
        await withFixedWorld(seed, async () => {
            for (const [level, atk] of [[1, 8], [30, 900]]) {
                const { state, pack } = packState(onState({ level, atk, stats: { explores: seed } }), seed % 2 ? 'encounter' : 'path');
                const harness = createClimbHarness(state, seed);
                harness.actions().fieldStepNode(pack.id);
                await harness.actions().processFieldPending();
                const after = harness.state();
                assert.equal(harness.draws(), 0, '탐험 난수를 쓰지 않는다');
                assert.equal(after.player.stats.explores, seed, '탐험이 아니다');
                if (level === 30) {
                    assert.equal(after.combatFeedback?.slash?.pack, true, `벤 무리 ${seed}`);
                    assert.equal(after.gameState, GS.IDLE);
                    continue;
                }
                assert.equal(after.gameState, GS.COMBAT, `무리와의 싸움 ${seed}`);
                assert.equal(getPackCompanions(after.enemy), RULES.PACK_SIZE);
            }
        });
    }
});

test('지나간 무리 노드에 서서 만난 적은 혼자이고, 등반 기록의 무리 수도 늘지 않는다', async () => {
    let fights = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
        await withFixedWorld(seed, async () => {
            const { state, pack } = packState(onState({ atk: 8, level: 1, stats: { explores: seed } }), seed % 2 ? 'encounter' : 'path');
            const cleared = withField(state, { pos: pack.id, visited: [...state.player.fieldMap.visited, pack.id], pending: null });
            const harness = createClimbHarness(cleared, seed);
            await harness.actions().explore();
            const after = harness.state();
            assert.equal(readClimbRecord(after.player.fieldMap).packs, 0, `무리 수 ${seed}`);
            if (after.gameState !== GS.COMBAT) return;
            fights += 1;
            assert.ok(after.enemy.slice);
            assert.equal(getPackCompanions(after.enemy), 0, `혼자 ${seed}`);
        });
    }
    assert.ok(fights > 5, `싸움이 열린 판이 있어야 이 시험이 뜻이 있다(${fights})`);
});

test('무리의 처리할 일은 다시 불러와도 남는다 — 설정을 꺼도 싸움은 열리고 규칙만 없다', async () => {
    const { state, pack } = packState(onState({ atk: 8, level: 1 }));
    const waiting = step(state, pack.id);
    const saved = JSON.parse(JSON.stringify({ player: waiting.player, gameState: GS.IDLE, enemy: null, grave: null, currentEvent: null, quickSlots: [null, null, null], pendingRelics: null }));
    const loaded = reduce(structuredClone(INITIAL_STATE), AT.LOAD_DATA, migrateData(saved, { now: NOW }));
    assert.deepEqual(loaded.player.fieldMap.pending, { kind: 'pack' });
    for (const [settings, companions] of [[ON, RULES.PACK_SIZE], [{ forestSlice: false }, 0]]) {
        const harness = createClimbHarness(withPlayer(waiting, { settings }), 4);
        await withFixedWorld(4, async () => harness.actions().processFieldPending());
        assert.equal(harness.state().gameState, GS.COMBAT);
        assert.equal(getPackCompanions(harness.state().enemy), companions);
        assert.equal('slice' in harness.state().enemy, companions > 0);
    }
});

// ── 6. 꼭대기 지킴이 ────────────────────────────────────────────────────────

test('지킴이는 그 지역에서 가장 강한 일반 종이고 보스 · 정예가 아니다', () => {
    const species = pickGuardianSpecies(MAP);
    const power = (name) => (DB.MONSTERS[name].hpMult || 1) * (DB.MONSTERS[name].atkMult || 1);
    for (const name of MAP.monsters) assert.ok(isEncounterBoss(name, MAP) || power(species) >= power(name), name);
    assert.equal(isEncounterBoss(species, MAP), false);
    const { player } = summitState();
    const guardian = forbidRandom(() => buildClimbGuardian(player));
    assert.deepEqual(buildClimbGuardian(player), guardian);
    assert.equal(guardian.baseName, species);
    assert.equal(Boolean(guardian.isBoss) || Boolean(guardian.isElite) || Boolean(guardian.huntChampion), false);
    const stamped = stampSliceEnemy(player, guardian);
    assert.equal(getPackCompanions(stamped), RULES.PACK_SIZE);
    assert.equal(stamped.atk, guardian.atk);
    assert.equal(guardian.hp, guardian.maxHp);
});

const openGuardian = async (state, seed = 3) => {
    const harness = createClimbHarness(state, seed);
    await withFixedWorld(seed, async () => {
        harness.actions().fieldChallengeGuardian();
        await harness.actions().processFieldPending();
    });
    return harness;
};

test('지킴이는 등반마다 한 번 — 도전은 처리할 일로 남고, 물러나도 이겨도 다시 나오지 않는다', async () => {
    const top = summitState(onState({ atk: 900 }));
    assert.equal(isGuardianWaiting(top.player), true);
    assert.equal(isGuardianWaiting(onState().player), false, '마당이 아니면 없다');
    const choice = { seq: top.player.fieldMap.seq, choice: { kind: 'guardian' }, now: NOW };
    const challenged = reduce(top, AT.FIELD_SUMMIT, choice);
    assert.deepEqual(challenged.player.fieldMap.pending, { kind: 'guardian' });
    assert.equal(reduce(challenged, AT.FIELD_SUMMIT, choice), challenged, '연타');
    assert.equal(reduce(top, AT.FIELD_SUMMIT, { ...choice, seq: 99 }), top);

    const fled = await openGuardian(top);
    assert.equal(fled.state().gameState, GS.COMBAT);
    assert.equal(fled.state().enemy.climbGuardian, true);
    assert.equal(getPackCompanions(fled.state().enemy), RULES.PACK_SIZE);
    for (let seed = 1; seed <= 30; seed += 1) assert.equal(act(fled.state(), 'escape', seed).gameState, GS.IDLE, '언제나 물러날 수 있다');
    const away = act(fled.state(), 'escape', 1);
    assert.equal(away.player.hp, fled.state().player.hp);
    assert.equal(readClimbRecord(away.player.fieldMap).guardian, 'fled');
    assert.equal(isGuardianWaiting(away.player), false);
    assert.equal(reduce(away, AT.FIELD_SUMMIT, choice), away, '등반마다 한 번');
    const left = reduce(away, AT.FIELD_SUMMIT, { ...choice, choice: { kind: 'exit', to: MAP.exits[0] } });
    assert.deepEqual(left.player.fieldMap.pending, { kind: 'exit', to: MAP.exits[0] }, '싸우지 않아도 · 물러나도 떠날 수 있다');
    assert.deepEqual(reduce(top, AT.FIELD_SUMMIT, { ...choice, choice: { kind: 'exit', to: MAP.exits[0] } }).player.fieldMap.pending, { kind: 'exit', to: MAP.exits[0] });

    let won = fled.state();
    for (let turn = 0; turn < 20 && won.gameState === GS.COMBAT; turn += 1) won = act(won, 'attack', 100 + turn);
    assert.equal(readClimbRecord(won.player.fieldMap).guardian, 'won');
    assert.equal(isGuardianWaiting({ ...won.player }), false);
    const again = reduce({ ...won, postCombatResult: null, pendingRelics: null }, AT.FIELD_SUMMIT, { ...choice, choice: { kind: 'reclimb' } });
    assert.equal('climb' in again.player.fieldMap, false, '다시 오르면 새 등반이다');
});

test('지킴이의 도주도 굴림은 한 번 쓴다', () => {
    const calls = (enemy) => { let count = 0; CombatEngine.attemptEscape(enemy, { def: 0 }, () => { count += 1; return 0; }); return count; };
    assert.equal(calls(foe({ climbGuardian: true })), 1);
    assert.equal(calls(foe()), 1);
    assert.equal(CombatEngine.attemptEscape(foe({ climbGuardian: true }), { def: 0 }, () => 0).success, true);
    assert.equal(CombatEngine.attemptEscape(foe(), { def: 0 }, () => 0).success, false);
});

test('지킴이를 쓰러뜨려도 보스 · 정예의 기록은 움직이지 않고, 경험 · 골드는 그 종의 2.5배다', async () => {
    const harness = await openGuardian(summitState(onState({ atk: 900 })));
    const before = harness.state();
    let won = before;
    for (let turn = 0; turn < 20 && won.gameState === GS.COMBAT; turn += 1) won = act(won, 'attack', 200 + turn);
    assert.equal(won.postCombatResult?.isBoss ?? false, false);
    assert.equal(won.player.stats.bossKills ?? 0, before.player.stats.bossKills ?? 0);
    assert.deepEqual(won.player.stats.areaBossDefeated ?? {}, before.player.stats.areaBossDefeated ?? {});
    assert.deepEqual((won.player.titles || []).filter((title) => String(title).startsWith('elite:')), []);
    assert.deepEqual(won.player.huntContracts ?? {}, before.player.huntContracts ?? {});
    const { player } = summitState(onState({ atk: 900 }));
    const { mStats: plain } = spawnEnemy(MAP, player, [], { addLog: () => undefined }, {
        storyMonster: pickGuardianSpecies(MAP), rng: createDomainRandom(player.fieldMap.seed, FOREST, 'climb-guardian'),
    });
    assert.deepEqual(
        [before.enemy.maxHp, before.enemy.atk, before.enemy.exp, before.enemy.gold],
        [Math.floor(plain.maxHp * RULES.GUARDIAN_HP_MULT), plain.atk, Math.floor(plain.exp * 2.5), Math.floor(plain.gold * 2.5)],
    );
    assert.equal(won.player.stats.kills, (before.player.stats.kills ?? 0) + 1, '처치는 하나다');
});

// ── 7. 등반 기록 · 결산 ─────────────────────────────────────────────────────

test('등반 기록 — 싸움 · 끊은 강타 · 막은 강타 · 가장 위험했던 순간을 전투 전이 하나가 적는다', () => {
    const base = onState({ atk: 10, hp: 500, maxHp: 500 });
    const heavyFoe = foe({ hp: 100, maxHp: 100, atk: 200, slice: { sinceHeavy: 0, next: 'heavy' } });
    const guarded = act(meet(base, heavyFoe), 'guard');
    const record = readClimbRecord(guarded.player.fieldMap);
    assert.equal(record.guarded, 1);
    assert.equal(record.fights, 0, '끝나지 않은 싸움은 세지 않는다');
    assert.equal(record.worst.foe, '늑대');
    assert.ok(guarded.player.hp < 500, '막아도 조금은 맞는다');
    assert.equal(record.worst.hpPct, Math.floor((guarded.player.hp / getEffectiveMaxHp(base.player)) * 100));

    const broken = act(meet(withPlayer(base, { atk: 60 }), foe({ hp: 400, maxHp: 400, atk: 1, slice: { sinceHeavy: 0, next: 'heavy' } })), 'skill');
    assert.equal(readClimbRecord(broken.player.fieldMap).broken, 1);

    const better = withField(guarded, { climb: { ...record, worst: { hpPct: 5, foe: '슬라임' } } });
    assert.deepEqual(readClimbRecord(act(better, 'attack').player.fieldMap).worst, { hpPct: 5, foe: '슬라임' }, '더 낮은 순간만 바꾼다');

    const outside = makeClimbState(FOREST, { settings: { forestSlice: false }, atk: 400 });
    const plain = act(meet(outside, foe({ hp: 10, maxHp: 10 })), 'attack');
    assert.equal('climb' in plain.player.fieldMap, false, '끈 싸움은 적지 않는다');
});

test('결산은 0이 아닌 줄만 만든다', () => {
    const state = onState();
    assert.deepEqual(getClimbSummary(state.player), []);
    const climb = { fights: 3, slashes: 0, packs: 2, broken: 1, guarded: 0, worst: { hpPct: 12, foe: '늑대' }, guardian: 'won' };
    const full = withField(state, { climb, blessings: ['sweep', 'topple'] });
    assert.deepEqual(getClimbSummary(full.player).map((line) => line.id), ['blessings', 'worst', 'broken', 'fights', 'guardian']);
    assert.ok(getClimbSummary(full.player).every((line) => line.text.length > 0 && !/undefined|NaN/.test(line.text)));
    assert.deepEqual(getClimbSummary({ ...full.player, settings: { forestSlice: false } }), []);
    assert.deepEqual(getClimbSummary({ ...full.player, loc: '시작의 마을' }), [], '떠나면 없다');
    assert.deepEqual(readClimbRecord({ climb: { fights: '많이', worst: { hpPct: -3 } } }), { fights: 0, slashes: 0, packs: 0, broken: 0, guarded: 0 });
});

// ── 8. 사라지는 것 · 시련 ───────────────────────────────────────────────────

test('사망 · 계승 · 새 지도에는 축복 · 제단 · 기록이 남지 않는다', () => {
    const loaded = withField(onState(), { blessings: ['sweep'], altarOffer: ['topple'], climb: { fights: 4, slashes: 1, packs: 1, broken: 1, guarded: 1 } });
    const dead = CombatEngine.handleDefeat(loaded.player, structuredClone(INITIAL_STATE.player), () => 0.5, () => NOW).updatedPlayer;
    const reset = reduce(loaded, AT.RESET_GAME).player;
    const fresh = createFieldMapState(loaded.player, FOREST);
    for (const field of [dead.fieldMap, reset.fieldMap, fresh]) for (const key of ['blessings', 'altarOffer', 'climb']) assert.equal(key in (field ?? {}), false, key);
    const dying = meet(withPlayer(loaded, { hp: 1 }), foe({ atk: 5000, hp: 5000, maxHp: 5000, slice: { sinceHeavy: 0, next: 'attack' } }));
    const fallen = act(dying, 'attack');
    assert.equal(fallen.gameState, GS.DEAD);
    assert.equal('climb' in (fallen.player.fieldMap ?? {}), false);
});

test('오늘의 시련은 숲에서도 그대로다 — 제단 · 무리 · 베기 · 지킴이가 없다', () => {
    const { state, altar } = altarState();
    const trial = withPlayer(state, { trialRun: { day: '2026-12-28', map: 1 } });
    assert.deepEqual(step(trial, altar.id).player.fieldMap.pending, { kind: 'encounter' });
    assert.equal(getAltarOffer(withField(trial, { altarOffer: ['sweep'], pos: altar.id }).player), null);
    const enemy = foe();
    assert.equal(stampSliceEnemy(trial.player, enemy), enemy);
    assert.equal(isGuardianWaiting(summitState(trial).player), false);
});
