import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { MSG } from '../src/data/messages.ts';
import { createExploreActions } from '../src/hooks/gameActions/exploreActions.ts';
import { makeSharedHelpers } from '../src/hooks/gameActions/_shared.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { createFieldMapState, isFieldMapRegion } from '../src/systems/fieldMapWalk.ts';
import {
    FIELD_NODE_OMENS, getActiveFieldNodeOmen, getAvailableFieldNodeOmens, getFieldMapOmens, getFieldNodeOmenEffects, getFieldNodeOmens,
} from '../src/systems/fieldNodeOmen.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { spawnEnemy } from '../src/utils/exploreUtils.ts';
import { getFieldNodeViewModel } from '../src/utils/fieldNodeView.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';
import { calculateFullStats } from '../src/utils/statsCalculator.ts';

// 2026-12 랜드마크 노드(원장 §204, 소유자 결정 "정예 · 모닥불 · 사건 기척", 노드 지도 규칙 §2 (나) 기척 편향).
//   기척은 결과를 고정하지 않고 그 노드에서 하는 탐험 한 번의 이미 있는 문턱만 바꾼다 — 새 추첨이 없다.

const clone = (value) => structuredClone(value);
const REGIONS = BALANCE.FIELD_MAP_REGIONS.filter((loc) => isFieldMapRegion(loc, DB.MAPS[loc]));
const levelOf = (loc) => Number(Array.isArray(DB.MAPS[loc].level) ? DB.MAPS[loc].level[0] : DB.MAPS[loc].level);
const EARLY = REGIONS.filter((loc) => levelOf(loc) <= BALANCE.EARLY_ELITE_LEVEL_CAP);
const LATE = REGIONS.find((loc) => levelOf(loc) >= 20 && DB.MAPS[loc].type === 'dungeon' && !(DB.MAPS[loc].bossMonsters || []).length);
const withThrowingRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('기척은 Math.random을 쓰지 않는다'); };
    try { return run(); } finally { Math.random = original; }
};

const playerAt = (loc, overrides = {}) => {
    const base = {
        ...clone(INITIAL_STATE.player),
        // 새 전투가 없던 게임의 계약이다 — 새 전투(기본 켬)의 계약은 forest-slice-* 시험이 맡는다
        settings: { forestSlice: false },
        name: '걷는 사람', job: '전사', level: 40, loc, hp: 900, maxHp: 900, mp: 100, maxMp: 100, inv: [],
        ...overrides,
        stats: { ...clone(INITIAL_STATE.player.stats), firstChestRelic: true, ...(overrides.stats || {}) },
    };
    return { ...base, fieldMap: createFieldMapState(base, loc) };
};

/** 순번 seq의 지도(씨앗은 해시라 결정론) */
const mapAt = (player, seq) => ({ ...player, fieldMap: { ...player.fieldMap, seq, seed: deriveSeed(seq, player.loc, 'omen-test') } });

/** 그 기척이 붙은 지도에서 그 노드에 선 플레이어 · 같은 지도의 기척 없는 조우 노드에 선 플레이어 */
const standingOn = (base, omen) => {
    for (let seq = 1; seq < 400; seq += 1) {
        const player = mapAt(base, seq);
        const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[player.loc]);
        const omens = getFieldMapOmens(player);
        const at = [...omens].find(([, kind]) => kind === omen)?.[0];
        const plainId = layout.nodes.find((node) => node.kind === 'encounter' && !omens.has(node.id))?.id;
        if (at === undefined || plainId === undefined) continue;
        const place = (id) => ({ ...player, fieldMap: { ...player.fieldMap, pos: id, visited: [0, id] } });
        return { on: place(at), off: place(plainId) };
    }
    throw new Error(`${base.loc}에서 ${omen} 기척을 찾지 못했다`);
};

// ── ① 자리 · 종류 ────────────────────────────────────────────────────────

test('[자리] 지도마다 1 ~ 2개 · 노드 2개 이상인 층의 조우 노드에만 · 한 층에 하나 · 종류는 서로 다르다 — 결정론이고 난수를 쓰지 않는다', () => withThrowingRandom(() => {
    const counts = new Map();
    const kinds = new Map(FIELD_NODE_OMENS.map((omen) => [omen, 0]));
    for (const loc of REGIONS) {
        const base = playerAt(loc);
        const available = getAvailableFieldNodeOmens(base, DB.MAPS[loc]);
        for (let seq = 1; seq <= 24; seq += 1) {
            const player = mapAt(base, seq);
            const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[loc]);
            const omens = getFieldNodeOmens(layout, available);
            assert.deepEqual([...getFieldNodeOmens(layout, available)], [...omens], '같은 지도 = 같은 기척');
            assert.deepEqual([...getFieldMapOmens(player)], [...omens], '화면이 읽는 표와 같다');
            counts.set(omens.size, (counts.get(omens.size) ?? 0) + 1);
            assert.ok(omens.size <= BALANCE.FIELD_NODE_OMENS_MAX, `${loc} ${seq}`);
            const rows = new Set();
            for (const [id, omen] of omens) {
                const node = layout.nodes[id];
                assert.equal(node.kind, 'encounter', `${loc} ${seq} 노드 ${id}`);
                assert.ok(layout.nodes.filter((other) => other.row === node.row).length >= 2, '피해 갈 노드가 같은 층에 있다');
                assert.ok(!rows.has(node.row), '한 층에 하나');
                rows.add(node.row);
                assert.ok(available.includes(omen), `${loc}에 붙을 수 없는 ${omen}`);
                kinds.set(omen, kinds.get(omen) + 1);
                assert.equal('omen' in node, false, '노드 객체에는 싣지 않는다');
            }
            assert.equal(new Set(omens.values()).size, omens.size, '종류는 서로 다르다');
        }
    }
    assert.equal(counts.get(0) ?? 0, 0, `기척이 없는 지도가 없다: ${JSON.stringify([...counts])}`);
    assert.ok((counts.get(1) ?? 0) > 0 && (counts.get(2) ?? 0) > 0, JSON.stringify([...counts]));
    for (const [omen, count] of kinds) assert.ok(count > 0, `${omen}이 실제로 붙는다`);
}));

test('[자리] 정예는 초반 구간 · 강적의 길에 붙지 않고, 모닥불은 던전 지역에만, 오늘의 시련에는 기척이 없다', () => {
    for (const loc of REGIONS) {
        const mapData = DB.MAPS[loc];
        const available = getAvailableFieldNodeOmens(playerAt(loc), mapData);
        assert.equal(available.includes('elite'), levelOf(loc) > BALANCE.EARLY_ELITE_LEVEL_CAP, `${loc} 정예`);
        assert.equal(available.includes('campfire'), mapData.type === 'dungeon', `${loc} 모닥불`);
        assert.ok(available.includes('event'), `${loc} 사건`);
        assert.equal(getAvailableFieldNodeOmens(playerAt(loc, { challengeModifiers: ['eliteOnly'] }), mapData).includes('elite'), false);
        assert.deepEqual(getAvailableFieldNodeOmens(playerAt(loc, { trialRun: { dayKey: '2026-12-16' } }), mapData), []);
    }
    assert.ok(EARLY.length > 0);
});

test('[자리] 기척은 모양 · 종류를 바꾸지 않는다 — 같은 씨앗의 노드 목록은 기척이 없을 때와 같다', () => {
    const base = playerAt(LATE);
    for (let seq = 1; seq <= 12; seq += 1) {
        const player = mapAt(base, seq);
        const layout = getFieldNodeLayout(player.fieldMap, DB.MAPS[LATE]);
        const before = JSON.stringify(layout.nodes);
        getFieldNodeOmens(layout, ['elite', 'campfire', 'event']);
        assert.equal(JSON.stringify(layout.nodes), before);
    }
});

// ── ② 지금 탐험에 걸린 기척 ───────────────────────────────────────────────

test('[걸림] 기척 노드에 서 있을 때만 그 기척이고, 다른 지역 · 지도 없음이면 없다', () => {
    const { on, off } = standingOn(playerAt(LATE), 'event');
    assert.equal(getActiveFieldNodeOmen(on), 'event');
    assert.equal(getActiveFieldNodeOmen(off), null);
    assert.equal(getActiveFieldNodeOmen({ ...on, loc: '시작의 마을' }), null, '떠난 지역의 지도');
    assert.equal(getActiveFieldNodeOmen({ ...on, fieldMap: null }), null);
    assert.deepEqual(getFieldNodeOmenEffects(null), { eliteChance: 0, campfireChance: 0, events: 1 });
    for (const omen of FIELD_NODE_OMENS) {
        const fx = getFieldNodeOmenEffects(omen);
        const moved = [fx.eliteChance > 0, fx.campfireChance > 0, fx.events > 1].filter(Boolean).length;
        assert.equal(moved, 1, `${omen}은 문턱 하나만 기울인다`);
    }
});

// ── ③ 정예 기척 — 같은 추첨의 문턱만 ─────────────────────────────────────

const spawnWith = (player, script) => {
    let draws = 0;
    const rng = () => { const value = script[draws] ?? 0.99; draws += 1; return value; };
    const { mStats } = spawnEnemy(DB.MAPS[player.loc], player, [], { addLog: () => {} }, { rng });
    return { mStats, draws };
};

test('[정예] 정예 기척 노드의 탐험은 정예 추첨 문턱만 올린다 — 추첨 수는 같고 바뀌는 추첨은 하나다', () => {
    const { on, off } = standingOn(playerAt(LATE), 'elite');
    const bonus = getFieldNodeOmenEffects('elite').eliteChance;
    const length = spawnWith(off, []).draws;
    assert.equal(spawnWith(on, []).draws, length, '정예가 아니면 추첨 수가 같다');
    const flips = [];
    for (let index = 0; index < length; index += 1) {
        const script = Array.from({ length }, (_, i) => (i === index ? bonus - 1e-6 : 0.99));
        const plain = spawnWith(off, script);
        const omen = spawnWith(on, script);
        if (JSON.stringify(omen.mStats) !== JSON.stringify(plain.mStats)) flips.push({ index, omen, plain });
    }
    assert.equal(flips.length, 1, '바뀌는 추첨은 하나다');
    assert.equal(Boolean(flips[0].plain.mStats.isElite), false);
    assert.equal(Boolean(flips[0].omen.mStats.isElite), true);
    const just = Array.from({ length }, (_, i) => (i === flips[0].index ? bonus : 0.99));
    assert.deepEqual(spawnWith(on, just).mStats, spawnWith(off, just).mStats, '문턱 바로 위는 기척 없는 노드와 같다');
});

// ── ④ 모닥불 · 사건 기척 — 탐험 실경로 ───────────────────────────────────

const ALL_CHAINS_DONE = Object.fromEntries(EVENT_CHAINS.map((chain) => [chain.id, chain.steps.length]));
const exploreAs = async (player, script) => {
    let current = { ...clone(INITIAL_STATE), bootStage: 'ready', gameState: GS.IDLE, player: { ...player, activeExpedition: undefined } };
    let draws = 0;
    const rng = () => { const value = script[draws] ?? 0.99; draws += 1; return value; };
    const dispatched = [];
    const dispatch = (action) => { dispatched.push(action.type); current = gameReducer(current, action); };
    const addLog = (type, text) => dispatch({ type: AT.ADD_LOG, payload: { type, text } });
    await createExploreActions({
        player: current.player, gameState: current.gameState, uid: 'me', dispatch, addLog, addStoryLog: () => {},
        getFullStats: () => calculateFullStats(current.player), rng, liveConfig: null,
    }, makeSharedHelpers({ player: current.player, dispatch, addLog })).explore();
    const event = current.currentEvent;
    const kind = dispatched.includes(AT.BEGIN_AI_EVENT) ? 'narrative'
        : current.gameState === GS.EVENT
            ? (event?.isCampfire || String(event?.id ?? '').includes('campfire') ? 'campfire'
                : event?.isScout || String(event?.id ?? '').includes('scout') ? 'scout' : 'event')
            : current.gameState;
    return { kind, draws };
};

const explorer = (omen) => {
    const base = playerAt(LATE, {
        eventChainProgress: ALL_CHAINS_DONE,
        stats: { visitedMaps: [LATE], explores: 5, exploreState: { sinceNarrativeEvent: 3 } },
    });
    return standingOn(base, omen);
};

/** 한 자리씩 값을 바꿔 기척 노드와 기척 없는 노드의 결과가 갈리는 자리를 모은다. */
const flipsOf = async (on, off, values) => {
    const quiet = await exploreAs(off, []);
    assert.deepEqual(await exploreAs(on, []), quiet, '걸리지 않은 탐험은 같은 결과 · 같은 추첨 수다');
    const changed = [];
    for (let index = 0; index < quiet.draws; index += 1) {
        for (const value of values) {
            const script = Array.from({ length: quiet.draws }, (_, i) => (i === index ? value : 0.99));
            const plain = await exploreAs(off, script);
            const omen = await exploreAs(on, script);
            if (omen.kind !== plain.kind) changed.push({ index, value, from: plain.kind, to: omen.kind });
        }
    }
    return changed;
};

test('[모닥불] 모닥불 기척 노드의 탐험은 모닥불 문턱만 올린다', async () => {
    const { on, off } = explorer('campfire');
    const add = getFieldNodeOmenEffects('campfire').campfireChance;
    const changed = await flipsOf(on, off, [BALANCE.CAMPFIRE_CHANCE + 0.01, BALANCE.CAMPFIRE_CHANCE + add / 2, BALANCE.CAMPFIRE_CHANCE + add - 0.01]);
    assert.ok(changed.length > 0, '문턱이 실제로 결과를 바꾼다');
    assert.ok(changed.every((entry) => entry.to === 'campfire'), JSON.stringify(changed));
    assert.equal(new Set(changed.map((entry) => entry.index)).size, 1, `바뀌는 추첨은 모닥불 하나다: ${JSON.stringify(changed)}`);
});

test('[사건] 사건 기척 노드의 탐험은 사건 · 정찰 문턱만 배율로 올린다', async () => {
    const { on, off } = explorer('event');
    const changed = await flipsOf(on, off, [0.05, 0.1, BALANCE.SCOUT_CHANCE + 0.01, 0.25, 0.4]);
    assert.ok(changed.length > 0, '배율이 실제로 결과를 바꾼다');
    assert.ok(changed.every((entry) => ['narrative', 'event', 'scout'].includes(entry.to)), JSON.stringify(changed));
    assert.ok(changed.some((entry) => entry.to === 'narrative') && changed.some((entry) => entry.to !== 'narrative'), JSON.stringify(changed));
    assert.equal(new Set(changed.map((entry) => entry.index)).size, 2, `바뀌는 추첨은 사건 · 정찰 둘뿐이다: ${JSON.stringify(changed)}`);
});

// ── ⑤ 화면 ────────────────────────────────────────────────────────────────

test('[화면] 종류가 보이는 조우 노드에만 기척을 싣고, 이름이 기척을 말한다 — 안개 속이면 숨긴다', () => {
    const { off } = standingOn(playerAt(LATE), 'elite');
    const entrance = { ...off, fieldMap: { ...off.fieldMap, pos: 0, visited: [0] } };
    const layout = getFieldNodeLayout(entrance.fieldMap, DB.MAPS[LATE]);
    const omens = getFieldMapOmens(entrance);
    const view = getFieldNodeViewModel(entrance, entrance.fieldMap, layout, { canWalk: true, seasonActive: false });
    let shown = 0;
    let hidden = 0;
    for (const node of view.nodes) {
        const omen = omens.get(node.id) ?? null;
        if (node.kind === 'fog') {
            assert.equal(node.omen, null, '안개 속');
            if (omen) hidden += 1;
            continue;
        }
        assert.equal(node.omen, omen, `노드 ${node.id}`);
        if (omen) {
            shown += 1;
            assert.ok(node.label.includes(MSG.FIELD_NODE_OMEN_NAME[omen]), node.label);
        }
    }
    const walked = layout.nodes.map((node) => node.id);
    const clear = getFieldNodeViewModel(entrance, { ...entrance.fieldMap, visited: walked }, layout, { canWalk: false, seasonActive: false });
    assert.equal(clear.nodes.filter((node) => node.omen).length, omens.size, '밟은 노드는 기척이 보인다');
    assert.ok(shown + hidden === omens.size);
});
