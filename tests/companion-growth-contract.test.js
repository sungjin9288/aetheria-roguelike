import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import TownCompanionSheet from '../src/components/world/TownCompanionSheet.tsx';
import { COMPANIONS } from '../src/data/companions.ts';
import { COMPANION_GROWTH, COMPANION_NAMES, GROWTH_TEXT } from '../src/data/companionLife.ts';
import { ROAD_COMPANION_SIZE } from '../src/data/combatStage.ts';
import { CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { getActiveCompanion, joinCompanion } from '../src/systems/companion.ts';
import {
    getCompanionCall, getCompanionClimbs, getCompanionGrowth, getCompanionName, getCompanionLook, getCompanionStage,
} from '../src/systems/companionGrowth.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { calculateFullStats } from '../src/utils/statsCalculator.ts';
import { getStageCellPx, getStageMonsterArt, growSize, placeStageFigure } from '../src/utils/combatStageLayout.ts';
import { pickPermanentPlayerState } from '../src/utils/permanentProgress.ts';
import { getStageToasts } from '../src/utils/stageToast.ts';
import { renderStatic } from './helpers/render.ts';

/** 길동무의 자람(2026-12-31, COMPANION_LOOP_SPEC §7.2) — 함께 꼭대기에 닿은 지도를 세고, 이름과 크기만 달라진다. 능력치 · 난수는 그대로다. */
const FOREST = '고요한 숲';
const NOW = 1_780_000_000_000;
const NAMES = Object.keys(COMPANIONS);
const [FIRST, SECOND] = COMPANION_GROWTH.map(({ climbs }) => climbs);

const makePlayer = (extra = {}) => {
    const base = structuredClone(INITIAL_STATE.player);
    return { ...base, name: '시험자', level: 10, loc: FOREST, fieldClearedRegions: [FOREST], stats: { ...base.stats, currentRun: { startedAt: NOW } }, ...extra };
};
const withClimbs = (count, species = '늑대', player = makePlayer()) => {
    const joined = joinCompanion(player, species);
    return { ...joined, companions: { ...joined.companions, climbs: { ...joined.companions.climbs, [species]: count } } };
};
const stateOf = (player) => ({ ...structuredClone(INITIAL_STATE), player, gameState: GS.IDLE, logs: [] });
/** 꼭대기 바로 아래에 선 지도 */
const belowSummit = (player) => {
    const field = createFieldMapState(player, FOREST);
    const layout = getFieldNodeLayout(field, DB.MAPS[FOREST]);
    const summit = layout.nodes.find(({ kind }) => kind === 'summit');
    const below = layout.nodes.find(({ next }) => next.includes(summit.id));
    return { state: stateOf({ ...player, fieldMap: { ...field, pos: below.id, visited: [0, below.id].sort((a, b) => a - b) } }), summit: summit.id, below: below.id };
};
const step = (state, nodeId) => gameReducer(state, { type: AT.FIELD_STEP, payload: { nodeId, now: NOW } });

test('[세기] 함께 꼭대기에 처음 닿을 때 한 번이고, 같은 지도에서 내려갔다 올라와도 그대로다', () => {
    const { state, summit, below } = belowSummit(withClimbs(0));
    const once = step(state, summit);
    assert.equal(getCompanionClimbs(once.player, '늑대'), 1);
    const again = step(step(once, below), summit);
    assert.equal(again.player.fieldMap.pos, summit);
    assert.equal(getCompanionClimbs(again.player, '늑대'), 1);
});

test('[세기] 함께 걷는 종만 세고, 길동무가 없으면 꼭대기의 결과가 이전과 같다', () => {
    const two = joinCompanion(withClimbs(2, '늑대'), '슬라임');
    const { state, summit } = belowSummit(two);
    const after = step(state, summit).player;
    assert.deepEqual([getCompanionClimbs(after, '늑대'), getCompanionClimbs(after, '슬라임')], [2, 1]);
    const alone = belowSummit(makePlayer());
    const reached = step(alone.state, alone.summit);
    assert.equal(Object.hasOwn(reached.player, 'companions') && Boolean(reached.player.companions), false);
    assert.equal(reached.logs.length, 0);
});

test('[단계] 셋이면 이름을 얻고 조금 커지며, 여덟이면 한 번 더 커진다 — 능력치는 그대로다', () => {
    const stats = calculateFullStats(withClimbs(0));
    const seen = [];
    for (let count = 0; count <= SECOND + 1; count += 1) {
        const player = withClimbs(count);
        seen.push(getCompanionStage(player, '늑대'));
        assert.equal(getCompanionName(player, '늑대') !== null, count >= FIRST, String(count));
        assert.deepEqual(calculateFullStats(player), stats, String(count));
    }
    assert.deepEqual(seen, [0, 0, 0, 1, 1, 1, 1, 1, 2, 2]);
    const cell = getStageCellPx(1, 3);
    for (const species of NAMES) {
        const sizes = [0, FIRST, SECOND].map((count) => {
            const { height, width } = placeStageFigure(getStageMonsterArt(species), growSize(ROAD_COMPANION_SIZE, getCompanionLook(withClimbs(count, species), species).scale), cell);
            return height * width;
        });
        assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2], `${species} ${sizes}`);
        assert.ok(Math.sqrt(sizes[2]) < 60, `${species}: 지도의 주인공보다 크다`);
    }
});

test('[순간] 이름을 얻을 때와 더 자랄 때 기록 한 줄과 무대 알림 한 번이고, 이름과 종을 함께 말한다', () => {
    for (const [count, kind] of [[FIRST - 1, 'named'], [FIRST, null], [SECOND - 1, 'grown'], [SECOND, null]]) {
        const { state, summit } = belowSummit(withClimbs(count));
        const next = step(state, summit);
        const toasts = getStageToasts(state.player, next.player).filter((toast) => ['named', 'grown'].includes(toast.kind));
        assert.deepEqual(toasts.map((toast) => toast.kind), kind ? [kind] : [], String(count));
        assert.equal(next.logs.length, kind ? 1 : 0, String(count));
        const call = getCompanionCall(next.player, '늑대');
        assert.match(call, /^늑대 \S+$/);
        if (kind) assert.equal(toasts[0].name, call);
        if (kind) assert.ok(next.logs[0].text.includes('늑대') && next.logs[0].text.includes(getCompanionName(next.player, '늑대')));
    }
    assert.deepEqual(getCompanionGrowth(withClimbs(FIRST), withClimbs(FIRST)), []);
});

test('[이름] 여정 안에서 바뀌지도 겹치지도 않고, 여정이 다르면 다시 고르며, 종 · 물건의 이름과 다르다', () => {
    const all = NAMES.slice(0, COMPANION_NAMES.length).reduce((player, species) => withClimbs(FIRST, species, player), makePlayer());
    const names = all.companions.met.map((species) => getCompanionName(all, species));
    assert.equal(new Set(names).size, COMPANION_NAMES.length);
    const few = NAMES.slice(0, 5).reduce((player, species) => withClimbs(FIRST, species, player), makePlayer());
    for (const species of few.companions.met) assert.equal(getCompanionName(few, species), getCompanionName(all, species), species);
    const over = NAMES.reduce((player, species) => withClimbs(FIRST, species, player), makePlayer());
    assert.ok(over.companions.met.every((species) => getCompanionName(over, species)));
    const journeys = new Set(Array.from({ length: 20 }, (_, index) => getCompanionName(withClimbs(FIRST, '늑대', makePlayer({ stats: { currentRun: { startedAt: NOW + index * 1_000 } } })), '늑대')));
    assert.ok(journeys.size > 5, String(journeys.size));
    const items = Object.values(DB.ITEMS).flat().map((item) => item?.name);
    for (const name of COMPANION_NAMES) assert.ok(!DB.MONSTERS[name] && !items.includes(name), name);
    assert.equal(new Set(COMPANION_NAMES).size, COMPANION_NAMES.length);
});

test('[남는 것] 새 길동무를 데려오거나 광장에서 바꿔도 자란 것은 남고, 사망 · 계승이면 함께 떠난다', () => {
    const grown = withClimbs(FIRST);
    assert.equal(getCompanionClimbs(joinCompanion(grown, '슬라임'), '늑대'), FIRST);
    const home = stateOf({ ...joinCompanion(grown, '슬라임'), loc: CONSTANTS.START_LOCATION });
    const back = gameReducer(home, { type: AT.CHOOSE_COMPANION, payload: { name: '늑대', now: NOW } });
    assert.equal(getActiveCompanion(back.player), '늑대');
    assert.equal(getCompanionClimbs(back.player, '늑대'), FIRST);
    assert.ok(back.logs.at(-1).text.includes(getCompanionCall(grown, '늑대')));
    for (const kind of ['death', 'ascension']) assert.equal(pickPermanentPlayerState(grown, INITIAL_STATE.player, kind).companions, undefined, kind);
});

test('[저장] 깨진 값은 0으로 읽는다', () => {
    for (const climbs of [null, 3, [], { 늑대: -1 }, { 늑대: 1.5 }, { 늑대: '3' }, { 늑대: Number.NaN }, undefined]) {
        const player = makePlayer({ companions: { active: '늑대', met: ['늑대'], climbs } });
        assert.equal(getCompanionClimbs(player, '늑대'), 0, JSON.stringify(climbs));
        assert.equal(getCompanionCall(player, '늑대'), '늑대');
    }
});

test('[화면] 광장의 고르기는 이름과 종, 함께 오른 지도 수를 보인다(0이면 없다)', () => {
    const player = joinCompanion(withClimbs(FIRST), '슬라임');
    const html = renderStatic(createElement(TownCompanionSheet, { player, met: player.companions.met, active: '슬라임', onChoose: () => {}, onClose: () => {} }));
    assert.ok(html.includes(getCompanionCall(player, '늑대')));
    assert.ok(html.includes(GROWTH_TEXT.CLIMBS(FIRST)));
    assert.equal(html.includes(GROWTH_TEXT.CLIMBS(0)), false);
});
