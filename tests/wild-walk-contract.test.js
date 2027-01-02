// 풀숲 랜덤 조우 · 지도 전체 자동 걷기 · 걷는 모습(2026-12-29 소유자 요청, docs/design/overhaul-2026-12/WILD_WALK_PLAN.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import FieldRoadView from '../src/components/field/FieldRoadView.tsx';
import { useFieldMap } from '../src/hooks/useFieldMap.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { gameReducer } from '../src/reducers/gameReducer.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { planClimb } from '../src/systems/fieldClimb.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { createFieldNodeState, getFieldNodeLayout, resolveFieldNodeStep } from '../src/systems/fieldNodeState.ts';
import { planFieldSweep } from '../src/systems/fieldNodeWalk.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { getRoadWalkFacing, pushRoadWalk, standRoadWalk, advanceRoadWalk } from '../src/systems/fieldRoadMotion.ts';
import { confirmFieldArrival, planFieldTilePath, settleFieldArrival, startFieldTileWalk, walkFieldTile } from '../src/systems/fieldTileWalk.ts';
import { getAutoExploreHpStopRatio } from '../src/utils/autoExplore.ts';
import { getEffectiveMaxHp } from '../src/systems/vitals.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';
import { makeClimbState } from './helpers/forestClimb.ts';
import { mountHook } from './helpers/liveHook.mjs';
import { renderStatic } from './helpers/render.ts';

const FOREST = '고요한 숲';
const NOW = 1_800_000_000_000;
const noop = () => {};
const maps = BALANCE.FIELD_MAP_REGIONS.flatMap((loc) => [0, 1, 2].map((i) => {
    const layout = generateFieldNodeMap(loc, deriveSeed(29, 'wild-walk', loc, i), DB.MAPS[loc].level, DB.MAPS[loc].exits ?? [], 'plain');
    return { name: `${loc}/${i}`, layout, road: generateFieldRoad(layout) };
}));
const isWild = ({ kind }) => kind === 'encounter' || kind === 'path';

// ── 1. 랜덤 조우 ────────────────────────────────────────────────────────────

test('풀숲은 조우 자리를 가르지 않는다 — 빈 길 노드도 조우 노드도 풀숲이고, 상자 · 입구 · 마당은 맨길이며, 조우가 없는 길에도 풀숲이 자란다', () => {
    let spread = 0;
    for (const { name, layout, road } of maps) {
        for (const node of layout.nodes) {
            assert.equal(Boolean(road.tiles[road.nodeTiles[node.id]].grass), isWild(node), `${name} 노드 ${node.id}(${node.kind})`);
        }
        const near = new Set(layout.nodes.filter(isWild).flatMap(({ id }) => {
            const tile = road.nodeTiles[id];
            return [tile, tile - 1, tile + 1, tile - road.width, tile + road.width];
        }));
        spread += road.tiles.filter((tile, index) => tile.grass && !near.has(index)).length;
    }
    assert.ok(spread > maps.length * 5, `노드 둘레 밖의 풀숲 ${spread}칸`);
});

test('조우가 터지는 칸은 그 노드로만 가는 길의 풀숲이다 — 지도마다 자리가 다르고, 제단이 서는 층은 앞당기지 않는다', () => {
    let early = 0;
    const offsets = new Set();
    for (const { name, layout, road } of maps) {
        const { altarFloors } = planClimb(layout);
        for (const [key, id] of Object.entries(road.meetTiles)) {
            const tile = Number(key);
            const leads = Object.entries(road.edgeRoutes).filter(([, route]) => route.slice(1, -1).includes(tile)).map(([edge]) => edge);
            assert.ok(road.tiles[tile].grass, `${name} 맨길에서 터진다`);
            assert.ok(leads.length > 0 && leads.every((edge) => Number(edge.split(/\D+/u).at(-1)) === id), `${name} 다른 노드로도 가는 길 ${leads}`);
            assert.ok(isWild(layout.nodes[id]) && !altarFloors.includes(layout.nodes[id].row));
            offsets.add(road.nodeTiles[id] - tile);
            early += 1;
        }
        assert.deepEqual(generateFieldRoad({ ...layout }).meetTiles, road.meetTiles, '같은 지도 = 같은 자리');
    }
    assert.ok(early > maps.length * 5 && offsets.size > 8, `앞당긴 자리 ${early} · 서로 다른 거리 ${offsets.size}`);
});

test('길 지도는 몬스터가 있는 자리를 말하지 않는다 — 이름 · 표식 · 데이터 속성 어디에도 조우 · 정예의 기척이 없다', () => {
    let wild = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
        const state = makeClimbState(FOREST, { level: 20 });
        const field = { ...state.player.fieldMap, seed };
        const player = { ...state.player, fieldMap: field };
        const layout = getFieldNodeLayout(field, DB.MAPS[FOREST]);
        const road = generateFieldRoad(layout);
        const html = renderStatic(createElement(FieldRoadView, {
            player, field, layout, road, tile: null, stepMs: 180, canWalk: true, interrupted: false, seasonActive: false, onNodeTap: noop, onDrive: noop, onRelease: noop,
        }));
        assert.doesNotMatch(html, /data-node-kind="(?:encounter|path)"|data-node-omen="elite"/);
        for (const leak of [MSG.FIELD_NODE_KIND_NAME.path, MSG.FIELD_NODE_OMEN_NAME.elite]) assert.ok(!html.includes(leak), leak);
        assert.doesNotMatch(html, new RegExp(`층 ${MSG.FIELD_NODE_KIND_NAME.encounter}`, 'u'));
        wild += (html.match(/data-node-kind="wild"/gu) ?? []).length;
    }
    assert.ok(wild > 12);
});

// ── 2. 지도 전체 자동 걷기 ──────────────────────────────────────────────────

test('자동 걷기의 칸 길은 지도의 모든 노드에 닿는다 — 밟은 노드를 지나 옆 갈래로 돌아가고, 그 밖의 노드를 먼저 밟지 않는다', () => {
    let tiles = 0;
    for (const { name, layout, road } of maps) {
        let arrivals = 0;
        let field = createFieldNodeState({ loc: layout.loc, seq: 1, seed: layout.seed });
        let walk = startFieldTileWalk('k', road, field.pos);
        for (let goal = planFieldSweep(layout, field); goal !== null; goal = planFieldSweep(layout, field)) {
            assert.ok((arrivals += 1) < layout.nodes.length * 4, `${name} 두 곳 사이를 오간다`);
            const before = field;
            for (let guard = 0; field === before; guard += 1) {
                assert.ok(guard < 200, `${name} ${goal}에 닿지 못한다`);
                const [to] = planFieldTilePath(road, field.pos, walk.tile, goal, field.visited);
                assert.notEqual(to, undefined, `${name} ${field.pos} → ${goal} 길이 없다`);
                walk = walkFieldTile(road, walk, to, () => false);
                const settled = settleFieldArrival(walk, true);
                walk = confirmFieldArrival(settled.state, settled.state.pos);
                tiles += 1;
                if (settled.arrived === null || settled.arrived === field.pos) continue;
                const { state, outcome } = resolveFieldNodeStep(field, layout, settled.arrived);
                assert.ok(settled.arrived === goal || field.visited.includes(settled.arrived), `${name} ${goal}로 가다 ${settled.arrived}를 밟았다`);
                assert.notEqual(outcome.kind, 'blocked');
                field = { ...state, pending: null };
            }
        }
        assert.equal(field.visited.length, layout.nodes.length, name);
    }
    assert.ok(tiles > 5_000);
});

const wolf = (extra = {}) => ({
    name: '늑대', baseName: '늑대', level: 1, regionLevel: 1, hp: 60, maxHp: 60, atk: 12, def: 0, exp: 20, gold: 18,
    pattern: { guardChance: 0, heavyChance: 0 }, ...extra,
});
const reduce = (state, type, payload) => gameReducer(state, { type, payload });
const meet = (state, enemy) => reduce(reduce(state, AT.SET_ENEMY, enemy), AT.SET_GAME_STATE, GS.COMBAT);
const fight = (state, auto) => reduce(state, AT.FIELD_SLASH, { seed: 11, now: NOW, ...(auto ? { auto } : {}) });

test('자동 걷기의 싸움: 안전하면 지도 위에서 끝나고, 위험하면 아무 일도 없던 것처럼 전투 화면이 그대로 열린다 — 새 전투를 켜든 끄든', () => {
    for (const settings of [{ forestSlice: false }, { forestSlice: true }]) {
        const base = makeClimbState(FOREST, { settings, atk: 60, hp: 400, maxHp: 400, level: 8 });
        let tough = null;
        for (let hp = 60; hp < 900 && !tough; hp += 20) {
            const met = meet(base, wolf({ hp, maxHp: hp }));
            const ended = fight(met, true);
            if (fight(met, false) === met && ended !== met && ended.combatFeedback.slash.actions > 1) tough = met;
        }
        assert.ok(tough, '한 번에 쓰러지지 않지만 안전한 적이 있어야 한다');
        const won = fight(tough, true);
        assert.equal(won.gameState, GS.IDLE);
        assert.equal(won.enemy, null);
        assert.ok(won.combatFeedback.slash.actions >= 1 && won.combatFeedback.slash.damage >= tough.enemy.maxHp * 0.99, JSON.stringify(won.combatFeedback.slash));
        assert.equal(won.postCombatResult.swift, true);
        const maxHp = getEffectiveMaxHp(tough.player);
        assert.ok(tough.player.hp - won.player.hp <= maxHp * BALANCE.FIELD_AUTO_FIGHT_MAX_LOSS);
        assert.ok(won.player.hp / maxHp > getAutoExploreHpStopRatio(tough.player));

        for (const [label, enemy] of Object.entries({
            '오래 걸리는 적': wolf({ hp: 9_000, maxHp: 9_000 }),
            '세게 때리는 적': wolf({ hp: tough.enemy.maxHp, maxHp: tough.enemy.maxHp, atk: 900 }),
            정예: wolf({ isElite: true, hp: 5, maxHp: 5 }),
            보스: wolf({ isBoss: true, hp: 5, maxHp: 5 }),
            우두머리: wolf({ huntChampion: true, hp: 5, maxHp: 5 }),
            지킴이: wolf({ climbGuardian: true, hp: 5, maxHp: 5 }),
            '이미 행동한 적': wolf({ actionCount: 1, hp: tough.enemy.maxHp, maxHp: tough.enemy.maxHp }),
        })) {
            const met = meet(base, enemy);
            assert.equal(fight(met, true), met, label);
        }
    }
});

test('실제 훅: 위험한 싸움이면 꺼지지 않고 한 번 알린 뒤 기다리고, 싸움이 끝나면 이어 걷는다 — 생명이 낮으면 꺼진다', async () => {
    const start = makeClimbState(FOREST, { settings: { fieldRoadPrototype: false }, job: '전사', level: 10, hp: 500, maxHp: 500 });
    const steps = [];
    const lines = [];
    const fights = [];
    let closed = 0;
    const props = (state, more = {}) => ({
        state, actions: { fieldEnter: noop, fieldStepNode: (nodeId) => steps.push(nodeId), combat: (kind) => fights.push(kind), processFieldPending: noop, clearPostCombat: () => { closed += 1; } },
        addLog: (type, text) => lines.push([type, text]), blocked: false, paused: false, timeScale: 0.05, seasonActive: false, epoch: 0, ...more,
    });
    const hook = await mountHook(useFieldMap, props(start));
    const wait = () => hook.run(() => new Promise((resolve) => { setTimeout(resolve, 80); }));
    try {
        await hook.run(() => hook.value().startAutoWalk());
        await wait();
        assert.ok(steps.length > 0);
        await hook.render(props(meet(start, wolf({ isElite: true, hp: 900, maxHp: 900 }))));
        await wait();
        await wait();
        assert.equal(hook.value().autoWalk.running, true, '켜진 채 기다린다');
        assert.deepEqual(lines, [['warn', MSG.FIELD_AUTO_HELD(MSG.FIELD_AUTO_HELD_REASON.elite)]], '한 번만 알린다');
        assert.deepEqual(fights, [], '대신 싸우지 않는다');
        // 레벨이 오른 승리 — 접히지 않는 카드다
        const card = { ...start, postCombatResult: { enemy: '늑대', items: [], exp: 10, gold: 10, levelUp: true, leveledUp: true, hpLow: false, mpLow: false, swift: true } };
        steps.length = 0;
        await hook.render(props(card));
        await wait();
        await wait();
        assert.deepEqual([closed, steps], [0, []], '직접 싸운 결과는 닫을 때까지 기다린다');
        await hook.render(props(start));
        await hook.render(props(card));
        await wait();
        await wait();
        assert.ok(closed > 0, '자동이 끝낸 싸움의 카드는 잠깐 보이고 닫힌다');
        steps.length = 0;
        await hook.render(props(start, { blocked: true }));
        await wait();
        assert.deepEqual([steps, hook.value().autoWalk.running], [[], true], '덮은 화면이 닫히기를 기다린다');
        await hook.render(props(start));
        await wait();
        assert.ok(steps.length > 0, '이어 걷는다');
        await hook.render(props({ ...start, player: { ...start.player, hp: 20 } }));
        await wait();
        assert.equal(hook.value().autoWalk.running, false);
        assert.equal(lines.length, 2);
    } finally {
        await hook.unmount();
    }
});

// ── 3. 걷는 모습 ────────────────────────────────────────────────────────────

test('비스듬히 오르는 길에서는 고개를 돌리지 않고, 같은 쪽으로 이어 걸으면 돌아보며, 되돌아서면 곧바로 돈다', () => {
    const road = { width: 10, height: 10 };
    /** 칸을 차례로 걷는 동안 본 쪽 — 바뀔 때만 적는다 */
    const look = (tiles, first) => {
        let walk = tiles.slice(1).reduce((at, tile) => pushRoadWalk(at, { tile, ms: 180 }), standRoadWalk(tiles[0]));
        let facing = first;
        const seen = [];
        while (walk.queue.length > 0) {
            facing = getRoadWalkFacing(road, walk, facing);
            if (seen.at(-1) !== facing) seen.push(facing);
            walk = advanceRoadWalk(walk, 8);
        }
        return seen;
    };
    assert.deepEqual(look([2, 12, 13, 23, 24, 34, 35, 45], 'up'), ['up'], '계단 길');
    assert.deepEqual(look([2, 12, 13, 14, 15, 25, 35], 'up'), ['up', 'right', 'up'], '옆으로 이어 걷기');
    assert.deepEqual(look([25, 15], 'up'), ['down'], '되돌아서기');
    assert.deepEqual(look([12, 13], 'up'), ['right'], '선 자리에서 떠나기');
});
