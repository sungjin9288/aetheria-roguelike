import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';

import { CLASSES } from '../src/data/classes.js';
import { AT } from '../src/reducers/actionTypes.js';
import { getMainGameState } from '../src/reducers/dailyTrial.js';
import { gameReducer, INITIAL_STATE } from '../src/reducers/gameReducer.js';
import { GS } from '../src/reducers/gameStates.js';
import { DUEL_SPECIES, DUEL_TEXT } from '../src/data/duelText.js';
import { buildDuelFoe, buildDuelPlayer, hasMetToday, readDuelLedger, recordDuel } from '../src/systems/duel.js';
import EnemyStatus from '../src/components/combat/EnemyStatus.tsx';
import { getCombatAnnouncement } from '../src/utils/combatPresentation.js';
import { getDuelAct, getDuelStageArt, getDuelStillSrc } from '../src/utils/duelStage.js';
import { FOE_MOTION_IDS } from '../src/data/foeMotion.js';
import { MSG } from '../src/data/messages.js';
import { renderStatic } from './helpers/render.ts';
import { getStageToasts } from '../src/utils/stageToast.js';
import { pickPermanentPlayerState } from '../src/utils/permanentProgress.js';

/** 비무의 계약(docs/design/overhaul-2026-12/DUEL_SPEC.md) — 본편은 기록 하나 말고 바뀌지 않고, 상대의 힘은 남이 쓴 기록에서 오지 않는다. */

const NOW = Date.parse('2026-12-31T12:00:00+09:00');
const FOE = { uid: 'ranker-1', name: '달빛검객', job: '나이트' };
const JOBS = Object.keys(CLASSES).filter((job) => job !== '모험가');

const makeState = (player = {}) => ({
    ...INITIAL_STATE,
    gameState: GS.IDLE,
    player: { ...INITIAL_STATE.player, name: '나', job: '전사', level: 15, gold: 321, exp: 7, hp: 40, loc: '시작의 마을', ...player },
});
const begin = (state, foe = FOE, now = NOW) => gameReducer(state, { type: AT.BEGIN_DUEL, payload: { foe, now } });
const turn = (state, kind, seed) => gameReducer(state, { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind, expectedTurn: state.combatTurn, seed, now: NOW } });
const end = (state) => gameReducer(state, { type: AT.END_DUEL, payload: { now: NOW } });
const fight = (state) => {
    let current = state;
    for (let i = 0; i < 120 && !current.duel.result; i += 1) current = turn(current, 'attack', i + 1);
    return current;
};
const withEnemy = (state, patch) => ({ ...state, enemy: { ...state.enemy, ...patch } });
const withoutDuel = ({ stats: { duel: _duel, ...stats }, ...player }) => ({ ...player, stats });

for (const [label, patch, outcome] of [['이김', { hp: 1, slice: undefined }, 'won'], ['짐', { atk: 99_999, slice: undefined }, 'lost']]) {
    test(`비무에서 ${label} — 본편에는 기록 하나만 남는다`, () => {
        const main = makeState();
        const started = begin(main);
        assert.equal(started.gameState, GS.COMBAT);
        assert.equal(getMainGameState(started), main, '저장 · 업로드가 읽는 상태는 본편이다');
        const done = fight(withEnemy(started, patch));
        assert.equal(done.duel.result?.outcome, outcome);
        assert.equal(done.gameState, GS.TRIAL_RESULT);
        assert.equal(turn(done, 'attack', 9), done, '끝난 판은 더 움직이지 않는다');
        const back = end(done);
        assert.equal(back.duel, null);
        assert.equal(back.gameState, GS.IDLE);
        assert.deepEqual(withoutDuel(back.player), withoutDuel(main.player));
        assert.deepEqual([back.enemy, back.grave, back.pendingRelics, back.postCombatResult, back.runSummary], [null, main.grave, null, null, null]);
        const ledger = readDuelLedger(back.player.stats);
        assert.deepEqual([ledger.wins, ledger.losses, ledger.streak], outcome === 'won' ? [1, 0, 1] : [0, 1, 0]);
    });
}

test('기록은 승부가 난 순간 본편에 적힌다 — 결과 화면에서 앱을 닫아도 화면이 말한 기록이 남는다', () => {
    const main = makeState();
    for (const [patch, wins, losses] of [[{ hp: 1, slice: undefined }, 1, 0], [{ atk: 99_999, slice: undefined }, 0, 1]]) {
        const done = fight(withEnemy(begin(main), patch));
        const saved = getMainGameState(done);
        assert.deepEqual([saved.player.stats.duel.wins, saved.player.stats.duel.losses], [wins, losses]);
        assert.deepEqual(withoutDuel(saved.player), withoutDuel({ ...main.player, stats: { ...main.player.stats } }));
        assert.deepEqual(end(done).player.stats.duel, saved.player.stats.duel, '돌아올 때 두 번 적지 않는다');
    }
});

test('이긴 순간에도 진짜가 아닌 칭호 · 업적 · 정수를 말하지 않는다', () => {
    for (const level of [5, 30, 60]) {
        const started = withEnemy(begin(makeState({ level })), { hp: 1, slice: undefined });
        const done = fight(started);
        assert.equal(done.duel.result.outcome, 'won');
        assert.deepEqual(getStageToasts(started.player, done.player, { includeItems: true }), []);
        assert.deepEqual([done.player.titles, done.player.stats, done.player.meta], [started.player.titles, started.player.stats, started.player.meta]);
        assert.deepEqual(done.logs.filter(({ text }) => /칭호|정수/u.test(text)), []);
    }
});

test('반드시 달아나는 기술을 쓰면 비무를 떠난 것이다 — 결과 없이 싸움만 사라지지 않는다', () => {
    const fleeing = JOBS.flatMap((job) => CLASSES[job].skills.map((skill, index) => ({ job, skill, index })))
        .filter(({ skill }) => JSON.stringify(skill).includes('escape') || /공허의 문|순간 이동/u.test(skill.name));
    assert.ok(fleeing.length >= 2);
    for (const { job, index, skill } of fleeing) {
        const started = begin(makeState({ job, level: 48, skillLoadout: { selected: index, cooldowns: {} } }));
        const ready = gameReducer(started, { type: AT.SET_PLAYER, payload: (player) => ({ ...player, skillLoadout: { selected: index, cooldowns: {} } }) });
        const done = turn(ready, 'skill', 5);
        assert.equal(done.gameState, GS.TRIAL_RESULT, `${job} ${skill.name}`);
        assert.equal(done.duel.result.outcome, 'left');
        assert.equal(end(done).duel, null);
    }
});

test('거부된 기술은 주고받은 차례가 아니다', () => {
    const drained = gameReducer(begin(makeState()), { type: AT.SET_PLAYER, payload: (player) => ({ ...player, mp: 0 }) });
    let state = drained;
    for (let i = 0; i < 3; i += 1) state = turn(state, 'skill', i + 1);
    assert.equal(state.combatReceipt.kind, 'rejected');
    assert.equal(state.duel.turns, 0);
    assert.equal(turn(state, 'attack', 9).duel.turns, 1);
});

test('기권하면 확률 없이 끝나고 진 것으로 적는다', () => {
    const done = turn(begin(makeState()), 'escape', 3);
    assert.equal(done.duel.result?.outcome, 'left');
    assert.equal(readDuelLedger(end(done).player.stats).losses, 1);
});

test('같은 사람과는 하루 한 번이고, 기록은 사망 · 계승을 넘는다', () => {
    const back = end(turn(begin(makeState()), 'escape', 3));
    assert.equal(begin(back), back);
    assert.ok(begin(back, { ...FOE, uid: 'ranker-2' }).duel);
    assert.ok(begin(back, FOE, NOW + 24 * 3600 * 1000).duel);
    for (const kind of ['death', 'ascension']) {
        assert.deepEqual(pickPermanentPlayerState(back.player, INITIAL_STATE.player, kind).stats.duel, back.player.stats.duel);
    }
    const twice = recordDuel(recordDuel(readDuelLedger({}), 'a', 'x', { outcome: 'won', turns: 5 }), 'b', 'y', { outcome: 'won', turns: 5 });
    assert.deepEqual([twice.streak, twice.best, twice.met.length, hasMetToday(twice, 'b', 'y'), hasMetToday(twice, 'b', 'x')], [2, 2, 1, true, false]);
    assert.ok(!JSON.stringify(back.player.stats.duel).includes(FOE.uid), '세이브에 남의 계정 식별자를 남기지 않는다');
    assert.ok(!Object.values(back.player.stats.duel).includes(undefined), '클라우드 저장은 undefined에서 실패한다');
});

test('청할 수 없는 자리에서는 같은 참조다', () => {
    for (const state of [makeState({ job: '모험가' }), makeState({ loc: '고요한 숲' }), { ...makeState(), gameState: GS.SHOP }]) assert.equal(begin(state), state);
    const state = makeState();
    assert.equal(begin(state, { ...FOE, job: '없는 직업' }), state);
});

test('비무 중에는 본편을 바꾸는 전이가 막히고, 동기화는 보관한 본편에 닿는다', () => {
    const started = begin(makeState());
    for (const type of Object.values(AT)) {
        if ([AT.RESOLVE_COMBAT_ACTION, AT.SET_PLAYER, AT.SET_VISUAL_EFFECT, AT.ADD_LOG, AT.UPDATE_LOG, AT.END_DUEL, AT.LOAD_DATA, AT.SET_BOOT_STAGE, AT.SET_UID, AT.SET_LIVE_CONFIG, AT.SET_LEADERBOARD, AT.SET_SYNC_STATUS].includes(type)) continue;
        assert.equal(gameReducer(started, { type, payload: {} }), started, type);
    }
    const synced = gameReducer(started, { type: AT.SET_UID, payload: 'me' });
    assert.deepEqual([synced.uid, synced.duel.main.uid], ['me', 'me']);
});

test('상대는 모든 직업 · 레벨에서 유한한 힘으로 서고, 이름 · 기록이 힘이나 정산을 바꾸지 않는다', () => {
    for (const level of [5, 15, 30, 48, 70]) {
        const me = buildDuelPlayer(INITIAL_STATE.player, makeState({ level }).player);
        for (const job of JOBS) {
            const foe = buildDuelFoe(INITIAL_STATE.player, me, { ...FOE, job }, { day: '2026-12-31', counters: true });
            for (const key of ['hp', 'maxHp', 'atk', 'def']) assert.ok(Number.isFinite(foe[key]) && foe[key] > 0, `${job} ${level} ${key}`);
            assert.deepEqual([foe.level, foe.baseName, foe.duelJob, foe.exp, foe.gold, foe.isBoss], [level, DUEL_SPECIES, job, 0, 0, false]);
        }
    }
    const me = buildDuelPlayer(INITIAL_STATE.player, makeState().player);
    const build = (foe) => buildDuelFoe(INITIAL_STATE.player, me, foe, { day: '2026-12-31', counters: null });
    const plain = build(FOE);
    assert.deepEqual({ ...build({ ...FOE, name: '마왕', level: 999, prestigeRank: 999 }), name: '' }, { ...plain, name: '' });
    assert.deepEqual(build({ ...FOE, figure: { weapon: '없는 검', armor: '없는 갑옷', offhand: null, skill: '없는 기술' } }).maxHp, plain.maxHp);
});

test('비무에 선 나는 유물 · 영구 능력치 · 소모품을 내려놓고 장비와 기술만 든다', () => {
    const base = makeState().player;
    const rich = { ...base, relics: [{ id: 'x', effect: 'atk_mult', val: 9 }], meta: { ...base.meta, bonusAtk: 999, bonusHp: 999 }, inv: [{ id: 'p', name: '하급 체력 물약', type: 'hp' }] };
    const [a, b] = [buildDuelPlayer(INITIAL_STATE.player, base), buildDuelPlayer(INITIAL_STATE.player, rich)];
    assert.deepEqual([b.maxHp, b.atk, b.relics, b.inv, b.meta?.bonusAtk], [a.maxHp, a.atk, [], [], a.meta?.bonusAtk]);
    assert.equal(b.hp, a.hp);
});

test('화면: 상대는 그 직업의 모습으로 나를 보고 서며, 이긴 순간은 처치가 아니라 승부다', () => {
    const me = buildDuelPlayer(INITIAL_STATE.player, makeState().player);
    for (const job of JOBS) {
        const foe = buildDuelFoe(INITIAL_STATE.player, me, { ...FOE, job }, { day: '2026-12-31', counters: true });
        const art = getDuelStageArt(foe);
        assert.deepEqual([art.flip, art.natural], [true, true], job);
        for (const heavy of [false, true]) assert.ok(FOE_MOTION_IDS.includes(getDuelAct(foe, heavy).motion), `${job} ${heavy}`);
        assert.ok(renderStatic(createElement(EnemyStatus, { enemy: foe, enemyHitCrit: false })).includes(getDuelStillSrc(job)), job);
    }
    assert.equal(getDuelStageArt({ name: '슬라임' }), null);
    const started = withEnemy(begin(makeState()), { hp: 1, slice: undefined });
    const { combatFeedback } = fight(started);
    assert.equal(combatFeedback.defeatedEnemy.duelJob, FOE.job);
    const heard = getCombatAnnouncement(combatFeedback);
    assert.ok(heard.includes(DUEL_TEXT.WON_ARIA(FOE.name)) && !heard.includes(MSG.COMBAT_DEFEATED_STAMP), heard);
    const html = renderStatic(createElement(EnemyStatus, { enemy: combatFeedback.defeatedEnemy, enemyHitCrit: false, defeated: true }));
    assert.ok(html.includes(`>${DUEL_TEXT.STAMP}<`) && !html.includes(`>${MSG.COMBAT_DEFEATED_STAMP}<`));
});
