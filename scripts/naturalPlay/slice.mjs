// 숲 조각 측정(FOREST_SLICE_SPEC §8 · §10) — 숲 조각을 켜고 고요한 숲을 되풀이해 오르며, 같은 씨앗에서 전투 정책만 바꿔 견준다.
//
//   node --import tsx scripts/naturalPlay/slice.mjs --seeds 1-200 --climbs 5 --policy strongest,read,turtle,guard_always_on_heavy \
//     --blessing random --level 1 --job 모험가 [--growth on] [--timing none,slip,clean] [--workers 4] [--out summary.json] [--raw raw.json]
//
// 진행 진단 증빙이 `package.json`을 고정하므로 npm 스크립트를 두지 않는다. 실제 액션 팩토리 · 리듀서를 그대로 돌리고, 전역 `Math.random` · `Date`는
// 씨앗 난수 · 가짜 시계로 바꾼 뒤 되돌린다. 기록 id는 카운터다.
//
// 짝 비교가 되게 하는 장치: 지도 씨앗 · 걷는 길 · 고르는 축복은 (씨앗, 등반, 층)의 도메인 난수라 전투 정책과 무관하다. 노드에 닿을 때마다
// 전역 난수를 (씨앗, 등반, 층)으로 다시 심어 앞 싸움이 쓴 난수 수가 다음 만남을 바꾸지 못한다.
//
// 성장: 기본(`--growth off`)은 등반마다 시작 상태(레벨 · 장비 · 물약)로 되돌린다 — 그 힘에서의 싸움만 잰다. `on`은 한 사람이 이어서 오른다
// (등반 사이 마을 휴식, 죽으면 시작 상태부터).
import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { CLIMB_BLESSINGS, CLIMB_BLESSING_IDS } from '../../src/data/climbBlessings.ts';
import { BALANCE, CONSTANTS } from '../../src/data/constants.ts';
import { DB } from '../../src/data/db.ts';
import { createCombatActions } from '../../src/hooks/useCombatActions.ts';
import { createGameActions } from '../../src/hooks/useGameActions.ts';
import { createInventoryActions } from '../../src/hooks/useInventoryActions.ts';
import { AT } from '../../src/reducers/actionTypes.ts';
import { INITIAL_STATE, gameReducer } from '../../src/reducers/gameReducer.ts';
import { GS } from '../../src/reducers/gameStates.ts';
import { CombatEngine } from '../../src/systems/CombatEngine.ts';
import { hasClimbBlessing } from '../../src/systems/climbBlessing.ts';
import { drawAltarOffer, getAltarOffer } from '../../src/systems/fieldClimb.ts';
import { isGuardianWaiting } from '../../src/systems/fieldGuardian.ts';
import { COMPANIONS } from '../../src/data/companions.ts';
import { getCompanionReach } from '../../src/systems/companionReach.ts';
import { getFieldNodeLayout } from '../../src/systems/fieldNodeState.ts';
import { getPackCompanions, getSweepMult } from '../../src/systems/forestSlice.ts';
import { getEffectiveMaxHp } from '../../src/systems/vitals.ts';
import { hasBranchRule } from '../../src/systems/branchRules.ts';
import { isPotionTurnFree } from '../../src/systems/relicBehaviorCombos.ts';
import { getEnemyIntent } from '../../src/utils/enemyIntent.ts';
import { getJobSkills } from '../../src/utils/gameUtils.ts';
import { createDomainRandom, createSeededRandom, deriveSeed } from '../../src/utils/seededRandom.ts';
import { calculateFullStats } from '../../src/utils/statsCalculator.ts';
import { digestSources, hashSourceFiles, watchSources } from './sourceGuard.mjs';

export const SLICE_DRIVER_VERSION = 4; // 4: 계승이 여는 축복(FOREST_SLICE_SPEC §12)을 읽는다 — 그 축복이 없으면 3과 같다. 3: 반격 자세(때리면 되받아친다)를 읽는다 — 반격 자세가 없는 지역은 2와 같다. 2: 싸움 종류(무리 · 혼자 · 지킴이)와 동료가 준 피해를 따로 센다(정책은 1과 같다)
export const SLICE_POLICIES = Object.freeze(['strongest', 'read', 'turtle', 'guard_always_on_heavy']);
/** `random_all`은 모든 묶음이 열린 제단에서 고른다 — 계승 단계의 적은 그대로다(후보만 넓힌다). */
export const SLICE_BLESSINGS = Object.freeze(['random', 'random_all', 'none', ...CLIMB_BLESSING_IDS]);
const LAST_BLESSING_RANK = Math.max(...CLIMB_BLESSING_IDS.map((id) => CLIMB_BLESSINGS[id].rank));

const FIRST_REGION = BALANCE.FOREST_SLICE.REGIONS[0];
const TOWN = CONSTANTS.START_LOCATION;
const START_MS = Date.UTC(2026, 11, 28, 3, 0, 0);
/** 끝나지 않는 싸움을 잡는 상한 — 레벨이 모자란 성직자가 예고를 읽지 않고 에테르 관문의 보스와 싸우면 84차례까지 간다(읽으면 18). */
const TURN_CAP = 240;
const SETTLE_CAP = 60;
// 모든 정책이 같이 쓰는 생존 규칙 — 전투 정책의 차이만 남기려고 한 곳에 둔다.
const POTION_HP = 0.35;            // 싸움 중 생명이 이 비율 이하이면 물약(있으면)
/** 차례를 쓰지 않는 물약은 이만큼만 줄어도 마신다. */
const FREE_POTION_HP = 0.85;
const REST_POTION_HP = 0.4;        // 걷기 전 생명이 이 비율 이하이면 물약(있으면)
const FLEE_HP = 0.25;              // 지킴이에게서 물러나는 생명 비율(물약이 없을 때)
const GUARDIAN_HP = 0.5;           // 이 비율 이상이면 지킴이에게 도전한다

// ── 화면이 말하는 것 ────────────────────────────────────────────────────────

/** 피해 굴림만 고정한 같은 엔진 — 첫 굴림이 분산, 나머지(치명타 · 확률 효과)는 걸리지 않는다. 게임 난수를 읽지 않는다. */
const createProbe = (variance) => Object.create(CombatEngine, {
    calculateDamage: {
        value: (stats, options) => {
            let draws = 0;
            return CombatEngine.calculateDamage(stats, { ...options, rng: () => { draws += 1; return draws === 1 ? variance : BALANCE.AUTO_EXPLORE_PROBE_OTHER_ROLL; } });
        },
    },
});
const MIN_PROBE = createProbe(BALANCE.AUTO_EXPLORE_PROBE_VARIANCE_ROLL);
const MID_PROBE = createProbe(0.5);
const otherRoll = () => BALANCE.AUTO_EXPLORE_PROBE_OTHER_ROLL;

const strike = (engine, player, enemy, stats, skill) => (
    skill ? engine.performSkill(player, enemy, stats, skill, otherRoll) : engine.attack(player, enemy, stats, otherRoll)
);

const describeStrike = (player, enemy, stats, skill) => {
    const low = strike(MIN_PROBE, player, enemy, stats, skill);
    const mid = strike(MID_PROBE, player, enemy, stats, skill);
    if (!low || !mid || low.success === false || mid.success === false) return null;
    return {
        id: skill ? String(skill.name) : 'attack',
        mp: skill ? Number(skill.mp) || 0 : 0,
        cooldown: skill ? Number(skill.cooldown) || 0 : 0,
        min: Number(low.damageDealt) || 0,
        expected: Number(mid.damageDealt) || 0,
        fells: getPackCompanions(enemy) - getPackCompanions(low.updatedEnemy ?? enemy),
        finishes: Boolean(low.isVictory),
        // 강타를 끊을 수 있는 몫 — 기절은 언제나(축복 '자세 무너뜨리기'가 방어 자세를 푸는 것도 기절이다), 피해는 기술만이다.
        stuns: ((low.updatedEnemy?.stunnedTurns) ?? 0) > ((enemy.stunnedTurns) ?? 0)
            || Boolean(enemy.guarding && low.damageDealt > 0 && hasClimbBlessing(player, enemy, 'topple')),
        breakPower: skill ? Number(low.damageDealt) || 0 : 0,
    };
};

const listSupports = (player, enemy, stats) => getJobSkills(player)
    .filter((skill) => !(Number(skill.mult) > 0) && skill.type !== 'escape' && strike(MIN_PROBE, player, enemy, stats, skill)?.success)
    .map((skill) => String(skill.name));

/**
 * 계승이 여는 축복의 설명이 말하는 것 — 가진 축복과 내가 이 싸움에서 한 행동이다(적의 속내가 아니다).
 * `lastKind`는 '물 흐르듯'의 바로 앞 행동, `missingWay`는 '세 갈래 손'에서 하나 남은 행동, `sweeps`는 지금 피해 행동이 동료를 쓸어 내는가다.
 */
const readBlessed = (player, enemy, stats) => {
    const has = (id) => hasClimbBlessing(player, enemy, id);
    const missing = ['attack', 'skill', 'guard'].filter((kind) => !(enemy.slice?.usedKinds ?? []).includes(kind));
    return {
        parry: has('parry'), brace: has('brace'),
        lastKind: has('flow') ? enemy.slice?.lastKind ?? null : null,
        missingWay: has('three_ways') && missing.length === 1 ? missing[0] : null,
        sweeps: getSweepMult(player, enemy) > 1 && !(player.combatFlags?.guardStreak > 0),
        // '몸을 낮춘 채' — 지금 쓸 수 있는 위력 없는 기술(쓰면 막은 것이 된다).
        braces: has('brace') ? listSupports(player, enemy, stats) : [],
    };
};

/**
 * 전투 화면이 플레이어에게 보이는 것만 모은다 — 예고(행동 · 숫자 · 끊는 피해), 동료 수, 적의 자세, 내 생명 · 기력 · 쓸 수 있는 행동과 그 피해,
 * 가진 축복이 이번 차례에 하는 일(축복 설명 그대로다).
 * 적의 확률표(`pattern`) · 예고의 앞뒤(`slice.last` · `sinceHeavy`) · 씨앗은 싣지 않는다. 정책은 이 값만 받는다.
 */
export const readScreen = (state) => {
    const { player, enemy } = state;
    const stats = calculateFullStats(player);
    const maxHp = Math.max(1, getEffectiveMaxHp(player));
    const intent = getEnemyIntent(player, enemy);
    // 쓸 수 있는지는 엔진이 정한다(`describeStrike`가 거부된 기술을 뺀다) — 받아냄 · 물약술로 기력 없이 나가는 기술도 화면에서는 쓸 수 있다.
    const usable = getJobSkills(player).filter((skill) => (Number(skill.mult) || 0) > 0);
    const actions = [describeStrike(player, enemy, stats, null), ...usable.map((skill) => describeStrike(player, enemy, stats, skill))].filter(Boolean);
    return {
        intent: { kind: intent?.kind ?? 'attack', hit: intent?.hit ?? 0, breakDamage: intent?.breakDamage ?? null },
        companions: getPackCompanions(enemy),
        guarding: Boolean(enemy.guarding),
        guardian: Boolean(enemy.climbGuardian),
        foeHp: enemy.hp,
        foeMaxHp: enemy.maxHp,
        hp: player.hp,
        maxHp,
        mp: player.mp || 0,
        maxMp: Math.max(1, stats.maxMp || 1),
        staggerReady: Boolean(player.combatFlags?.guardStagger),
        // 축복 '먼저 베기' — 싸움의 첫 행동이 피해 기술이면 적이 행동하지 않는다.
        freeTurn: !enemy.slice?.opened && hasClimbBlessing(player, enemy, 'first_move'),
        // 조합 '전투 물약술' — 이 소모품은 차례를 쓰지 않는다(칩 · 조합 설명이 말한다).
        freePotion: isPotionTurnFree(player),
        // 갈래 '숨 고르기' — 방어 자세인 적 앞에서 막으면 받아냄을 얻는다(갈래 설명이 말한다).
        guardReady: hasBranchRule(player, enemy, 'guard_ready'),
        guardedLast: (player.combatFlags?.guardStreak ?? 0) > 0,
        blessed: readBlessed(player, enemy, stats),
        potions: (player.inv || []).filter((item) => item.type === 'hp').map((item) => ({ name: item.name, heal: Number(item.val) || 0 })).sort((a, b) => a.heal - b.heal),
        actions,
    };
};

// ── 정책 — 화면만 받는 순수 함수 ────────────────────────────────────────────

const act = (action) => ({ kind: action.id === 'attack' ? 'attack' : 'skill', id: action.id });
const GUARD = Object.freeze({ kind: 'guard' });
const strongestOf = (actions) => actions.reduce((best, one) => (one.expected > best.expected ? one : best));
const cheapestOf = (actions) => actions.reduce((best, one) => (one.mp < best.mp || (one.mp === best.mp && one.min > best.min) ? one : best));

/** 모든 정책이 같이 쓰는 생존 규칙 — 물약 · 지킴이에게서 물러나기. 없으면 null. */
const surviveFirst = (screen) => {
    const ratio = screen.hp / screen.maxHp;
    if (ratio <= POTION_HP && screen.potions.length > 0) return { kind: 'item', id: screen.potions[0].name };
    return screen.guardian && ratio <= FLEE_HP ? { kind: 'escape' } : null;
};

/** '세 갈래 손'의 마지막 하나 — 무리나 강타 앞이면 그 행동으로 적의 다음 행동을 지운다. 그 밖에는 지울 것이 작아 차례를 버리지 않는다. */
const playMissingWay = (screen) => {
    const { missingWay } = screen.blessed;
    if (!missingWay || (screen.companions === 0 && screen.intent.kind !== 'heavy')) return null;
    if (missingWay === 'guard') return GUARD;
    const options = screen.actions.filter((one) => (one.id === 'attack') === (missingWay === 'attack'));
    return options.length > 0 ? act(strongestOf(options)) : null;
};

/** '물 흐르듯' — 동료가 남았으면 바로 앞과 다른 행동(공격 ↔ 기술)을 고른다. 바꿀 것이 없으면 null. */
const playOtherKind = (screen) => {
    const { lastKind } = screen.blessed;
    if (screen.companions === 0 || (lastKind !== 'attack' && lastKind !== 'skill')) return null;
    const options = screen.actions.filter((one) => (one.id === 'attack') === (lastKind === 'skill'));
    return options.length > 0 ? act(cheapestOf(options)) : null;
};

/** '몸을 낮춘 채' — 위력 없는 기술 · 마시는 것도 막은 것이다. 채울 생명이 있을 때만 마신다. 쓸 것이 없으면 null. */
const playBrace = (screen) => {
    const { brace, braces } = screen.blessed;
    if (braces.length > 0) return { kind: 'skill', id: braces[0] };
    return brace && screen.potions.length > 0 && screen.hp / screen.maxHp <= FREE_POTION_HP ? { kind: 'item', id: screen.potions[0].name } : null;
};

/** 강타가 아닌 차례 — 받아냄이 있으면 가장 센 행동. 방어 자세 · 동료가 남은 적에게는 기력을 아끼고, 아니면 끊을 기력을 남기는 기술까지 쓴다. */
const playOpenTurn = (screen) => {
    const [attack] = screen.actions;
    if (screen.staggerReady || screen.blessed.sweeps) return act(strongestOf(screen.actions));
    const other = playOtherKind(screen);
    if (other) return other;
    // '몸을 낮춘 채' — 무리 앞에서는 위력 없는 기술(생명이 줄었으면 물약)이 막으면서 동료를 쓰러뜨린다.
    const braced = screen.companions > 0 ? playBrace(screen) : null;
    if (braced) return braced;
    if (screen.blessed.parry && screen.intent.kind === 'attack') return act(attack);
    if (screen.companions > 0) return act(screen.actions.find((one) => one.fells > attack.fells) ?? attack);
    if (screen.guarding) return act(attack);
    const breakNeed = Math.ceil(screen.foeMaxHp * BALANCE.FOREST_SLICE.BREAK_RATIO);
    const breakers = screen.actions.filter((one) => one.breakPower >= breakNeed || one.stuns);
    const reserve = breakers.length > 0 ? cheapestOf(breakers).mp : 0;
    return act(strongestOf(screen.actions.filter((one) => one.mp === 0 || screen.mp - one.mp >= reserve)));
};

const readIntent = (screen, { breaks }) => {
    const finishers = screen.actions.filter((one) => one.finishes);
    if (finishers.length > 0) return act(cheapestOf(finishers));
    const wantsFreePotion = screen.hp / screen.maxHp <= FREE_POTION_HP
        || screen.companions > 0
        || (screen.intent.kind === 'heavy' && !screen.actions.some((one) => one.stuns || one.breakPower >= (screen.intent.breakDamage ?? Infinity)));
    if (screen.freePotion && screen.potions.length > 0 && screen.hp < screen.maxHp && wantsFreePotion) return { kind: 'item', id: screen.potions[0].name };
    const openers = screen.freeTurn ? screen.actions.filter((one) => one.breakPower > 0) : [];
    if (openers.length > 0) return act(strongestOf(openers));
    const third = playMissingWay(screen);
    if (third) return third;
    if (screen.intent.kind === 'heavy') {
        const breakers = breaks ? screen.actions.filter((one) => one.stuns || one.breakPower >= (screen.intent.breakDamage ?? Infinity)) : [];
        if (breakers.length > 0) return act(cheapestOf(breakers));
        return playBrace(screen) ?? GUARD;
    }
    // 반격 자세 — 때리지 않으면 헛돈다.
    if (screen.intent.kind === 'counter') return GUARD;
    if (screen.guarding && screen.guardReady && !screen.staggerReady) return GUARD;
    // 보이는 숫자가 지금 생명 이상이면 살릴 물약을 마시고, 없으면 막는다.
    if (screen.intent.hit >= screen.hp) {
        const saving = screen.potions.find((potion) => Math.min(screen.maxHp, screen.hp + potion.heal) > screen.intent.hit);
        return saving ? { kind: 'item', id: saving.name } : GUARD;
    }
    return playOpenTurn(screen);
};

const POLICY = {
    strongest: (screen) => act(strongestOf(screen.actions)),
    read: (screen) => readIntent(screen, { breaks: true }),
    guard_always_on_heavy: (screen) => readIntent(screen, { breaks: false }),
    turtle: (screen) => (screen.guardedLast ? act(strongestOf(screen.actions)) : GUARD),
};

/** 생존 규칙(물약 · 물러나기)을 뺀 정책의 행동 — 자연 플레이 드라이버는 자기 생존 규칙을 먼저 쓴다. */
export const playScreen = (policy, screen) => POLICY[policy](screen);

const REACH = Object.freeze({ kind: 'reach' });

/** 버릇이 말하는 때에 다가가는 행동 — 다가갈 것이 없으면 막으며 기다린다(예고 · 상대의 행동 수 · 이어 막기 · 받아냄이 모두 막는 동안 온다). */
const approachReach = (screen, { foeHpAtMost, heroMpAtMost }) => {
    const gentle = screen.actions.filter((one) => !one.finishes || screen.companions > 1);
    if (foeHpAtMost !== undefined && screen.foeHp > screen.foeMaxHp * foeHpAtMost) return gentle.length > 0 ? act(cheapestOf(gentle)) : null;
    const spenders = gentle.filter((one) => one.mp > 0);
    if (heroMpAtMost !== undefined && screen.mp > screen.maxMp * heroMpAtMost && spenders.length > 0) return act(spenders.reduce((best, one) => (one.mp > best.mp ? one : best)));
    return GUARD;
};

/**
 * 손 내밀기 정책(COMPANION_LOOP_SPEC §5) — `open`은 때가 열렸으면 내밀고, `seek`는 그 종의 버릇을 아는 사람처럼 때를 만든다. 자리의 조건(날씨 · 층 …)이
 * 맞지 않아 때가 올 수 없는 싸움 · 생명이 물약 문턱 아래인 차례에는 null이라 원래 정책을 쓴다 — 내 생명이 낮아야 하는 종만 그 아래에서도 내민다.
 */
export const decideReach = (state, screen, mode) => {
    const reach = mode ? getCompanionReach(state.player, state.enemy) : null;
    if (!reach?.possible) return null;
    const { when } = COMPANIONS[reach.name];
    if (screen.hp / screen.maxHp <= POTION_HP && when.heroHpAtMost === undefined) return null;
    if (reach.open) return REACH;
    if (mode !== 'seek' || screen.hp / screen.maxHp <= POTION_HP || (state.enemy.actionCount ?? 0) >= 12) return null;
    return approachReach(screen, when);
};

/** 한 차례의 행동 — 화면(`readScreen`)만 보고 정한다. */
export const decideTurn = (policy, screen) => surviveFirst(screen) ?? POLICY[policy](screen);

// ── 게임 한 벌 ──────────────────────────────────────────────────────────────

const installClock = (clock) => {
    const RealDate = globalThis.Date;
    class SliceDate extends RealDate {
        constructor(...args) {
            if (args.length === 0) super(clock.now);
            else super(...args);
        }
        static now() { return clock.now; }
    }
    globalThis.Date = SliceDate;
    return () => { globalThis.Date = RealDate; };
};

/** 상태 하나를 들고 실제 액션 팩토리로 움직이는 게임. */
const createGame = (clock) => {
    let state = { ...structuredClone(INITIAL_STATE), bootStage: 'ready', logs: [] };
    let logId = 0;
    const listeners = [];
    const dispatch = (action) => {
        const before = state;
        state = gameReducer(state, action);
        for (const listen of listeners) listen(before, action, state);
    };
    const actions = () => {
        const deps = {
            player: state.player, gameState: state.gameState, uid: 'slice', grave: state.grave, currentEvent: state.currentEvent,
            isAiThinking: state.isAiThinking, enemy: state.enemy, liveConfig: null, dispatch,
            addLog: (type, text) => dispatch({ type: AT.ADD_LOG, payload: { id: `slice-${logId++}`, type, text } }),
            addStoryLog: () => {},
            getFullStats: (player) => calculateFullStats(player ?? state.player),
        };
        const combatDeps = {
            ...deps, clearPendingCombat: () => {}, schedulePendingCombat: () => {}, claimCombatItem: () => true, claimCombatAction: () => true,
            combatTurn: state.combatTurn,
        };
        clock.now += 15_000;
        return { ...createGameActions(deps), ...createCombatActions(combatDeps), ...createInventoryActions(deps) };
    };
    return { state: () => state, dispatch, actions, listen: (fn) => listeners.push(fn) };
};

const setPlayer = (game, patch) => game.dispatch({ type: AT.SET_PLAYER, payload: patch });
const raiseLevel = (game, level) => {
    for (let guard = 0; guard < 200 && (game.state().player.level || 1) < level; guard += 1) {
        setPlayer(game, (player) => CombatEngine.applyExpGain(player, (player.nextExp || 0) - (player.exp || 0)).updatedPlayer);
    }
};

/**
 * 자연 플레이가 그 레벨에 실제로 가진 캐릭터(`snapshots.mjs`)를 지역 앞에 세운다 — 장비 · 유물 · 강화 · 기술 · 물약은 그대로이고, 생명 · 기력은 가득,
 * 상태 이상 · 강화 칸 · 걷던 지도 · 원정은 비운다(마을에서 쉬고 나선 모습).
 */
const placeSnapshot = (game, snapshot, region) => {
    setPlayer(game, () => {
        const rested = {
            ...structuredClone(snapshot), loc: region, fieldMap: null, activeExpedition: null, status: [], tempBuff: { atk: 0, def: 0, turn: 0 },
            settings: { ...snapshot.settings, forestSlice: true }, stats: { ...snapshot.stats, firstChestRelic: true },
        };
        return { ...rested, hp: getEffectiveMaxHp(rested), mp: calculateFullStats(rested).maxMp };
    });
    clearScreen(game);
};

/**
 * 시작 상태 — 새 여정의 모험가가 레벨만 올리고 전직한 모습이다. 장비는 시작 장비, 물약은 시작 물약 둘이다(자연 플레이 드라이버가 Lv5 · Lv10에
 * 들고 있는 장비와 같다). 유물 · 임무 보상은 없다.
 */
const startJourney = (game, { level, job, region, player: snapshot }) => {
    game.dispatch({ type: AT.RESET_GAME });
    if (snapshot) {
        placeSnapshot(game, snapshot, region);
        return;
    }
    game.actions().start('측정', 'male', CONSTANTS.DEFAULT_JOB, []);
    const target = DB.CLASSES[job];
    if (job !== CONSTANTS.DEFAULT_JOB) {
        raiseLevel(game, target.reqLv || 1);
        game.actions().jobChange(job);
        if (game.state().player.job !== job) throw new Error(`${job}(으)로 전직하지 못했다`);
    }
    raiseLevel(game, level);
    setPlayer(game, (player) => ({
        ...player, settings: { ...player.settings, forestSlice: true }, stats: { ...player.stats, firstChestRelic: true },
        gold: 5000, status: [], hp: getEffectiveMaxHp(player), mp: calculateFullStats(player).maxMp,
    }));
    clearScreen(game);
};

/** 사건 · 유물 · 결과 카드를 정해진 방법으로 닫는다 — 유물은 받지 않는다(힘을 고정한다). 전투면 멈춘다. */
const clearScreen = (game) => {
    for (let guard = 0; guard < SETTLE_CAP; guard += 1) {
        const state = game.state();
        if (state.gameState === GS.COMBAT || state.gameState === GS.DEAD) return;
        if (state.pendingRelics) game.dispatch({ type: AT.DECLINE_RELIC });
        else if (state.gameState === GS.EVENT) answerEvent(game);
        else if (state.postCombatResult) game.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
        else if (state.gameState !== GS.IDLE) game.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        else return;
    }
    throw new Error('화면을 닫지 못했다');
};

const answerEvent = (game) => {
    const event = game.state().currentEvent;
    const count = Array.isArray(event?.choices) ? event.choices.length : 0;
    for (let index = 0; index < count; index += 1) {
        game.actions().handleEventChoice(index);
        if (game.state().gameState !== GS.EVENT || game.state().currentEvent?.id !== event.id) return;
    }
    game.dispatch({ type: AT.SET_EVENT, payload: null });
    game.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
};

// ── 싸움 한 번 ──────────────────────────────────────────────────────────────

const FIGHT_KINDS = ['pack', 'single', 'guardian'];
const newTally = () => ({
    climbs: 0, completed: 0, deaths: 0, steps: 0, altars: 0, blessings: 0, fights: 0, packs: 0, elites: 0, slashes: 0, lossPct: 0, turns: 0,
    guardian: { won: 0, fled: 0, lost: 0, skipped: 0 }, heavies: 0, heavyHits: 0, breaks: 0, counters: 0, countered: 0, guards: 0, heavyGuards: 0, wastedGuards: 0, items: 0, stuck: 0, reaches: 0, joined: [],
    fightTurns: [], fightLoss: [],
    kinds: Object.fromEntries(FIGHT_KINDS.map((kind) => [kind, { fights: 0, lossPct: 0, companionPct: 0, turns: 0 }])),
});

const performTurn = (game, choice, timing = null) => {
    if (choice.kind === 'item') {
        const item = game.state().player.inv.find((one) => one.name === choice.id);
        game.actions().combatUseItem(item);
        return;
    }
    if (choice.kind === 'skill') game.actions().selectSkill(choice.id);
    // 맞춰 막기(TIMED_GUARD_SPEC §6) — 언제나 같은 정도로 맞추는 손. 고리가 뜨지 않는 차례의 값은 턴 해석기가 버린다
    game.actions().combat(choice.kind, choice.kind === 'guard' ? timing : null);
};

/** 이 차례에 받은 피해 — 물약으로 채운 몫을 되돌려 센다. */
const getTurnLoss = (screen, choice, delta) => {
    const heal = choice.kind === 'item' ? screen.potions.find((one) => one.name === choice.id)?.heal ?? 0 : 0;
    return Math.max(0, Math.min(screen.maxHp - screen.hp, heal) - delta);
};

const countTurn = (tally, screen, choice, feedback) => {
    const heavy = screen.intent.kind === 'heavy';
    if (heavy) tally.heavies += 1;
    if (feedback.slice?.heavyBroken) tally.breaks += 1;
    if (heavy && feedback.enemyHeavy) tally.heavyHits += 1;
    if (screen.intent.kind === 'counter') tally.counters += 1;
    if (feedback.slice?.countered) tally.countered += 1;
    if (choice.kind === 'item') tally.items += 1;
    if (choice.kind !== 'guard') return;
    tally.guards += 1;
    if (feedback.slice?.heavyGuarded) tally.heavyGuards += 1;
    if ((screen.intent.hit ?? 0) <= 0 && screen.intent.kind !== 'counter') tally.wastedGuards += 1;
};

const COMPANION_HIT = /함께 공격! (\d+) 피해/;
/** 이 차례에 동료가 준 피해 — 엔진이 남긴 기록 줄의 숫자다(`MSG.ENEMY_SUMMON_HIT`). */
const getCompanionLoss = (before, after) => {
    const seen = new Set(before.logs.map((log) => log.id));
    return after.logs.filter((log) => !seen.has(log.id)).reduce((sum, log) => sum + Number(COMPANION_HIT.exec(log.text)?.[1] ?? 0), 0);
};

const fightKindOf = (enemy) => {
    if (enemy.climbGuardian) return 'guardian';
    return getPackCompanions(enemy) > 0 ? 'pack' : 'single';
};

/** 열린 싸움을 정책대로 끝낸다 — 반환값은 끝난 모양(`victory` · `escape` · `defeat`)이다. */
const playFight = (game, policy, tally, { observe = null, reach = null, timing = null } = {}) => {
    const { enemy } = game.state();
    let turns = 0;
    let loss = 0;
    let companionLoss = 0;
    let ended = null;
    while (game.state().gameState === GS.COMBAT && turns < TURN_CAP) {
        const before = game.state();
        observe?.(before);
        const screen = readScreen(before);
        const choice = decideReach(before, screen, reach) ?? decideTurn(policy, screen);
        if (choice.kind === 'reach') tally.reaches += 1;
        performTurn(game, choice, timing);
        const feedback = game.state().combatFeedback;
        if (!feedback || feedback.key === before.combatFeedback?.key) throw new Error(`차례가 지나가지 않았다: ${JSON.stringify(choice)}`);
        turns += 1;
        loss += getTurnLoss(screen, choice, feedback.playerHpDelta) / screen.maxHp;
        companionLoss += getCompanionLoss(before, game.state()) / screen.maxHp;
        countTurn(tally, screen, choice, feedback);
        ended = feedback.kind;
    }
    if (game.state().gameState === GS.COMBAT) {
        tally.stuck += 1;
        throw new Error(`${TURN_CAP}차례 안에 끝나지 않은 싸움: ${enemy.name}`);
    }
    if (ended === 'joined') tally.joined.push(enemy.baseName);
    tally.fights += 1;
    tally.turns += turns;
    tally.lossPct += loss * 100;
    const kind = tally.kinds[fightKindOf(enemy)];
    kind.fights += 1;
    kind.turns += turns;
    kind.lossPct += loss * 100;
    kind.companionPct += companionLoss * 100;
    tally.fightTurns.push(turns);
    tally.fightLoss.push(Number((loss * 100).toFixed(1)));
    if (enemy.isElite) tally.elites += 1;
    if (enemy.climbGuardian) tally.guardian[ended === 'victory' ? 'won' : ended === 'escape' ? 'fled' : 'lost'] += 1;
    return ended;
};

// ── 등반 한 판 ──────────────────────────────────────────────────────────────

const layoutOf = (game, region) => getFieldNodeLayout(game.state().player.fieldMap, DB.MAPS[region]);

/** 다음 층의 노드 — 상자를 비켜 간다(이어진 노드 먼저, 모두 상자면 같은 층의 다른 노드). 고르기는 (씨앗, 등반, 층)이 정한다. */
const pickNextNode = (layout, at, rng) => {
    const row = layout.nodes[at].row + 1;
    if (row > layout.rows) return layout.summit;
    const linked = layout.nodes[at].next.map((id) => layout.nodes[id]).filter((node) => node.kind !== 'chest');
    const pool = linked.length > 0 ? linked : layout.nodes.filter((node) => node.row === row && node.kind !== 'chest');
    return pool[Math.floor(rng() * pool.length)].id;
};

/** 제단에서 고른다 — `random`은 보인 것 가운데 하나, `none`은 지나치기, 축복 하나를 정했으면 없을 때 그것을 내놓게 하고 받는다. */
const visitAltar = (game, blessing, rng, tally) => {
    let offer = getAltarOffer(game.state().player);
    if (!offer) return;
    tally.altars += 1;
    let pick = null;
    if (blessing === 'random_all') {
        const { fieldMap } = game.state().player;
        const row = getFieldNodeLayout(fieldMap, DB.MAPS[fieldMap.loc]).nodes[fieldMap.pos].row;
        const wide = drawAltarOffer(fieldMap, row, fieldMap.blessings ?? [], LAST_BLESSING_RANK);
        setPlayer(game, (player) => ({ ...player, fieldMap: { ...player.fieldMap, altarOffer: wide } }));
        offer = getAltarOffer(game.state().player);
    }
    if (blessing.startsWith('random')) pick = offer[Math.floor(rng() * offer.length)];
    else if (blessing !== 'none' && !(game.state().player.fieldMap.blessings ?? []).includes(blessing)) {
        setPlayer(game, (player) => ({ ...player, fieldMap: { ...player.fieldMap, altarOffer: [blessing] } }));
        offer = getAltarOffer(game.state().player);
        pick = offer?.[0] ?? null;
    }
    game.actions().fieldChooseBlessing(pick);
    if (pick) tally.blessings += 1;
};

const drinkBeforeWalking = (game, tally) => {
    for (let guard = 0; guard < 5; guard += 1) {
        const { player } = game.state();
        const potion = (player.inv || []).filter((item) => item.type === 'hp').sort((a, b) => (a.val || 0) - (b.val || 0))[0];
        if (!potion || player.hp / Math.max(1, getEffectiveMaxHp(player)) > REST_POTION_HP) return;
        game.actions().useItem(potion);
        tally.items += 1;
    }
};

/** 노드의 일(탐험 · 무리)을 끝낸다 — 죽었으면 false. */
const settleNode = async (game, options, tally) => {
    for (let guard = 0; guard < SETTLE_CAP; guard += 1) {
        const state = game.state();
        if (state.gameState === GS.COMBAT) {
            if (getPackCompanions(state.enemy) > 0 && !state.enemy.climbGuardian) tally.packs += 1;
            if (playFight(game, options.policy, tally, options) === 'defeat') return false;
        }
        clearScreen(game);
        if (game.state().gameState === GS.COMBAT) continue;
        if (!game.state().player.fieldMap?.pending) return true;
        await game.actions().processFieldPending();
    }
    throw new Error('노드의 일이 끝나지 않는다');
};

const meetGuardian = async (game, options, tally) => {
    const { player } = game.state();
    if (!isGuardianWaiting(player)) return true;
    if (player.hp / Math.max(1, getEffectiveMaxHp(player)) < GUARDIAN_HP) {
        tally.guardian.skipped += 1;
        return true;
    }
    game.actions().fieldChallengeGuardian();
    return settleNode(game, options, tally);
};

/** 숲에 들어가 꼭대기까지 오른다 — 살아서 끝냈으면 true. */
const climbOnce = async (game, climb, options, tally) => {
    const { seed, region } = options;
    const reseed = (row) => { Math.random = createSeededRandom(deriveSeed(seed, 'slice-roll', climb, row)); };
    reseed(-1);
    if (game.state().player.loc !== region) game.actions().move(region);
    clearScreen(game);
    if (game.state().player.loc !== region) throw new Error(`${region}에 들어가지 못했다`);
    if (!game.state().player.fieldMap) game.dispatch({ type: AT.FIELD_ENTER });
    setPlayer(game, (player) => ({ ...player, fieldMap: { ...player.fieldMap, seed: deriveSeed(seed, 'slice-map', climb), pos: 0, visited: [0] }, ...(options.meal ? { meal: { id: options.meal } } : {}) }));
    const layout = layoutOf(game, region);
    const rng = createDomainRandom(seed, 'slice-walk', climb);
    for (let at = layout.entrance; at !== layout.summit;) {
        at = pickNextNode(layout, at, rng);
        const pickRoll = createDomainRandom(seed, 'slice-altar', climb, layout.nodes[at].row);
        reseed(layout.nodes[at].row);
        drinkBeforeWalking(game, tally);
        game.actions().fieldStepNode(at);
        if (game.state().player.fieldMap?.pos !== at) throw new Error('걷지 못했다');
        tally.steps += 1;
        visitAltar(game, options.blessing, pickRoll, tally);
        if (!await settleNode(game, options, tally)) return false;
    }
    drinkBeforeWalking(game, tally);
    return meetGuardian(game, options, tally);
};

const restInTown = async (game) => {
    const { seq } = game.state().player.fieldMap;
    game.actions().fieldSummit(seq, { kind: 'exit', to: TOWN });
    await game.actions().processFieldPending();
    clearScreen(game);
    if (game.state().player.loc !== TOWN) throw new Error('마을로 돌아오지 못했다');
    game.actions().rest();
};

/**
 * 한 씨앗을 돈다.
 * @param {{ seed: number, climbs?: number, policy?: string, blessing?: string, level?: number, job?: string, growth?: boolean, meal?: string | null }} input — `meal`은 등반마다 들고 가는 여관의 한 끼(LIVING_LOOP_SPEC §3), `observe(state)`는 차례마다 고르기 앞의 상태를 받고 `onDispatch`는 모든 전이를 본다(측정용)
 */
export const runSlice = async (input) => {
    const options = { climbs: 5, policy: 'read', blessing: 'random', level: 1, job: CONSTANTS.DEFAULT_JOB, growth: false, region: FIRST_REGION, player: null, meal: null, reach: null, observe: null, onDispatch: null, timing: null, ...input };
    if (!SLICE_POLICIES.includes(options.policy)) throw new Error(`unknown policy ${options.policy}`);
    if (!SLICE_BLESSINGS.includes(options.blessing)) throw new Error(`unknown blessing ${options.blessing}`);
    if (!BALANCE.FOREST_SLICE.REGIONS.includes(options.region)) throw new Error(`unknown region ${options.region}`);
    if (options.player && options.growth) throw new Error('unknown growth for a snapshot player');
    if (!DB.CLASSES[options.job]) throw new Error(`unknown job ${options.job}`);
    const clock = { now: START_MS };
    const restoreDate = installClock(clock);
    const realRandom = Math.random;
    try {
        Math.random = createSeededRandom(deriveSeed(options.seed, 'slice'));
        const game = createGame(clock);
        const tally = newTally();
        if (options.onDispatch) game.listen(options.onDispatch);
        game.listen((before, action, after) => {
            if (action.type === AT.FIELD_SLASH && after !== before) tally.slashes += 1;
        });
        let alive = false;
        for (let climb = 1; climb <= options.climbs; climb += 1) {
            if (!alive || !options.growth) startJourney(game, options);
            tally.climbs += 1;
            alive = await climbOnce(game, climb, options, tally);
            if (alive) tally.completed += 1;
            else tally.deaths += 1;
            if (alive && options.growth) await restInTown(game);
        }
        const { player: _player, observe: _observe, onDispatch: _onDispatch, ...echoed } = options;
        return { version: SLICE_DRIVER_VERSION, ...echoed, endLevel: game.state().player.level, ...tally };
    } finally {
        Math.random = realRandom;
        restoreDate();
    }
};

// ── 요약 ────────────────────────────────────────────────────────────────────

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
export const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length === 0 ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const round = (value, digits = 2) => Number(value.toFixed(digits));

/** 씨앗 하나의 값 — 짝 비교는 이 값들의 차이로 한다. */
export const SEED_METRICS = {
    lossPerFight: (run) => run.lossPct / Math.max(1, run.fights),
    turnsPerFight: (run) => run.turns / Math.max(1, run.fights),
    completedRate: (run) => run.completed / run.climbs,
    guardianWinRate: (run) => run.guardian.won / run.climbs,
    lossPerClimb: (run) => run.lossPct / run.climbs,
    packLoss: (run) => run.kinds.pack.lossPct / Math.max(1, run.kinds.pack.fights),
};

/** 짝 차이(왼쪽 − 오른쪽)의 평균 · 표준오차 · z. */
export const comparePaired = (left, right, metric) => {
    const byseed = new Map(right.map((run) => [run.seed, run]));
    const diffs = left.filter((run) => byseed.has(run.seed)).map((run) => SEED_METRICS[metric](run) - SEED_METRICS[metric](byseed.get(run.seed)));
    const average = mean(diffs);
    const se = Math.sqrt(diffs.reduce((sum, diff) => sum + (diff - average) ** 2, 0) / Math.max(1, diffs.length - 1) / Math.max(1, diffs.length));
    return { n: diffs.length, diff: round(average, 3), z: se > 0 ? round(average / se, 1) : average === 0 ? 0 : Infinity };
};

// 지배를 가르는 세 값과 좋은 쪽의 부호 — 잃은 생명 · 차례는 적을수록, 완등은 많을수록 좋다.
const DOMINANCE = [['lossPerFight', -1], ['turnsPerFight', -1], ['completedRate', 1]];
const SIGNIFICANT_Z = 2;

/** 왼쪽이 오른쪽을 지배하는가 — 세 값 가운데 유의하게(|z| ≥ 2) 나쁜 것이 없고 유의하게 나은 것이 하나 이상이다. */
export const dominates = (left, right) => {
    const scores = DOMINANCE.map(([metric, sign]) => comparePaired(left, right, metric).z * sign);
    return scores.every((z) => z > -SIGNIFICANT_Z) && scores.some((z) => z >= SIGNIFICANT_Z);
};

const SUM_KEYS = ['fights', 'packs', 'elites', 'slashes', 'altars', 'blessings', 'steps', 'heavies', 'heavyHits', 'breaks', 'counters', 'countered', 'guards', 'heavyGuards', 'wastedGuards', 'items'];

/** 싸움 종류마다 등반당 수 · 싸움당 잃은 생명 · 그 가운데 동료의 몫 · 턴. */
const summarizeKinds = (runs) => Object.fromEntries(FIGHT_KINDS.map((kind) => {
    const total = (key) => runs.reduce((sum, run) => sum + run.kinds[kind][key], 0);
    const fights = Math.max(1, total('fights'));
    return [kind, {
        fights: total('fights'), lossPerFight: round(total('lossPct') / fights), turnsMean: round(total('turns') / fights),
        companionShare: round(total('companionPct') / Math.max(1e-9, total('lossPct')), 3),
    }];
}));

export const summarizeRuns = (runs) => {
    const climbs = runs.reduce((sum, run) => sum + run.climbs, 0);
    const total = (key) => runs.reduce((sum, run) => sum + run[key], 0);
    const fights = Math.max(1, total('fights'));
    const guardian = (key) => runs.reduce((sum, run) => sum + run.guardian[key], 0);
    const turns = runs.flatMap((run) => run.fightTurns);
    return {
        seeds: runs.length, climbs,
        lossPerFight: round(mean(runs.map(SEED_METRICS.lossPerFight))), lossPerFightMedian: median(runs.flatMap((run) => run.fightLoss)),
        turnsMedian: median(turns), turnsMean: round(total('turns') / fights), turnsUpTo2: round(turns.filter((count) => count <= 2).length / Math.max(1, turns.length)),
        turnsOver6: round(turns.filter((count) => count > 6).length / Math.max(1, turns.length)),
        completed: round(total('completed') / climbs, 3), deaths: total('deaths'),
        guardian: Object.fromEntries(['won', 'fled', 'lost', 'skipped'].map((key) => [key, round(guardian(key) / climbs, 3)])),
        perClimb: Object.fromEntries(SUM_KEYS.map((key) => [key, round(total(key) / climbs)])),
        kinds: summarizeKinds(runs),
        endLevel: round(mean(runs.map((run) => run.endLevel))),
    };
};

// ── 명령줄 ──────────────────────────────────────────────────────────────────

const parseSeeds = (text) => {
    const [from, to = from] = text.split('-').map(Number);
    return Array.from({ length: to - from + 1 }, (_value, index) => from + index);
};

const runCells = async (cells) => {
    const runs = [];
    for (const cell of cells) runs.push(await runSlice(cell));
    return runs;
};

/** 셀을 나눠 자식 프로세스로 돌린다 — 소스가 바뀌면 멈춘다(섞인 코드의 결과를 남기지 않는다). */
export const runParallel = async (cells, workers) => {
    const file = fileURLToPath(import.meta.url);
    const repoRoot = path.resolve(path.dirname(file), '../..');
    const hashes = hashSourceFiles(repoRoot);
    const children = [];
    const stopWatch = watchSources(repoRoot, hashes, (rel) => {
        for (const child of children) child.kill();
        console.error(`측정 중에 소스가 바뀌었다: ${rel}`);
        process.exit(1);
    });
    try {
        const shards = Array.from({ length: workers }, (_value, index) => cells.filter((_cell, at) => at % workers === index));
        const parts = await Promise.all(shards.map((shard) => new Promise((resolve, reject) => {
            const child = fork(file, ['--shard'], { execArgv: ['--import', 'tsx'] });
            children.push(child);
            child.on('message', (message) => { resolve(message); child.disconnect(); });
            child.on('exit', (code) => { if (code) reject(new Error(`자식 프로세스가 ${code}로 끝났다`)); });
            child.send(shard);
        })));
        return { runs: parts.flat(), source: digestSources(hashes) };
    } finally {
        stopWatch();
    }
};

const printSummary = (label, summary) => {
    const { guardian: g, perClimb: c } = summary;
    console.log(`${label} · 싸움당 생명 ${summary.lossPerFight}% (중앙 ${summary.lossPerFightMedian}) · 차례 중앙 ${summary.turnsMedian} 평균 ${summary.turnsMean} (≤2 ${summary.turnsUpTo2}, >6 ${summary.turnsOver6})`
        + ` · 완등 ${summary.completed} · 지킴이 승 ${g.won} 물러남 ${g.fled} 패 ${g.lost} 안 함 ${g.skipped}`
        + ` · 등반마다 싸움 ${c.fights} 벤 ${c.slashes} 무리 ${c.packs} 제단 ${c.altars} 강타 ${c.heavies} 끊음 ${c.breaks} 막은 강타 ${c.heavyGuards} 막기 ${c.guards} 헛막기 ${c.wastedGuards} 물약 ${c.items} · 끝 레벨 ${summary.endLevel}`);
};

const nameOf = ({ policy, blessing, timing }) => `${policy}/${blessing}${timing ? `/${timing}` : ''}`;

const main = async () => {
    const args = process.argv.slice(2);
    const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
    const list = (name, fallback) => flag(name, fallback).split(',');
    const base = { climbs: Number(flag('--climbs', '5')), level: Number(flag('--level', '1')), job: flag('--job', CONSTANTS.DEFAULT_JOB), growth: flag('--growth', 'off') === 'on' };
    const variants = list('--policy', SLICE_POLICIES.join(',')).flatMap((policy) => list('--blessing', 'random').flatMap((blessing) => list('--timing', 'none').map((timing) => ({ policy, blessing, timing: timing === 'none' ? null : timing }))));
    const cells = variants.flatMap((variant) => parseSeeds(flag('--seeds', '1-200')).map((seed) => ({ ...base, ...variant, seed })));
    const { runs, source } = await runParallel(cells, Math.max(1, Math.min(4, Number(flag('--workers', '4')))));
    const groups = variants.map((variant) => ({ ...variant, runs: runs.filter((run) => run.policy === variant.policy && run.blessing === variant.blessing && run.timing === variant.timing).sort((a, b) => a.seed - b.seed) }));
    console.log(`Lv${base.level} ${base.job} · 씨앗 ${flag('--seeds', '1-200')} × 등반 ${base.climbs} · 성장 ${base.growth ? '이어짐' : '고정'} · 소스 ${source.slice(0, 12)}`);
    const reference = groups.find((group) => group.blessing === 'none' && groups.some((one) => one.blessing !== 'none' && one.policy === group.policy))
        ?? groups.find((group) => group.policy === 'read') ?? groups[0];
    const rows = groups.map((group) => {
        const summary = summarizeRuns(group.runs);
        const paired = group === reference ? null : Object.fromEntries(Object.keys(SEED_METRICS).map((metric) => [metric, comparePaired(group.runs, reference.runs, metric)]));
        printSummary(nameOf(group), summary);
        if (paired) console.log(`   − ${nameOf(reference)}: ${Object.entries(paired).map(([metric, one]) => `${metric} ${one.diff > 0 ? '+' : ''}${one.diff} (z ${one.z})`).join(' · ')}`);
        const beats = groups.filter((other) => other !== group && dominates(group.runs, other.runs)).map(nameOf);
        console.log(`   지배하는 것: ${beats.join(', ') || '없음'}`);
        return { policy: group.policy, blessing: group.blessing, timing: group.timing, summary, paired, dominates: beats };
    });
    if (args.includes('--out')) fs.writeFileSync(flag('--out'), `${JSON.stringify({ ...base, seeds: flag('--seeds', '1-200'), source, reference: `${reference.policy}/${reference.blessing}`, rows })}\n`);
    if (args.includes('--raw')) fs.writeFileSync(flag('--raw'), `${JSON.stringify(runs)}\n`);
};

// 다른 측정 도구가 이 파일을 불러 쓴다 — 자식 프로세스의 메시지도 자기 파일로 떴을 때만 받는다.
const isEntry = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry && process.argv[2] === '--shard' && process.send) process.once('message', async (cells) => process.send(await runCells(cells)));
else if (isEntry) await main();
