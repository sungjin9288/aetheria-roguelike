import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import MobileGameLayout from '../src/components/app/MobileGameLayout.tsx';
import EnemyStatus from '../src/components/combat/EnemyStatus.tsx';
import AltarSheet from '../src/components/field/AltarSheet.tsx';
import FieldRoadView from '../src/components/field/FieldRoadView.tsx';
import NodeMapView from '../src/components/field/NodeMapView.tsx';
import DamageNumber from '../src/components/DamageNumber.tsx';
import { FieldMapContext } from '../src/components/field/fieldMapContext.ts';
import { useAltarSheet } from '../src/components/field/useAltarSheet.ts';
import CombatPanel from '../src/components/tabs/CombatPanel.tsx';
import SystemTab from '../src/components/tabs/SystemTab.tsx';
import WorldShell from '../src/components/world/WorldShell.tsx';
import { CLIMB_BLESSINGS, CLIMB_BLESSING_IDS } from '../src/data/climbBlessings.ts';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { FIELD_ROAD_PALETTES, getFieldRoadPalette } from '../src/data/fieldRoadPalette.ts';
import { MSG } from '../src/data/messages.ts';
import { useCombatFeedbackBeats } from '../src/hooks/useCombatFeedbackBeats.ts';
import { buildFieldQaClimbedSummit } from '../src/hooks/fieldQaSeeds.ts';
import { useWorldPickup } from '../src/hooks/useWorldPickup.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { gameReducer } from '../src/reducers/gameReducer.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { getAltarOffer, planClimb } from '../src/systems/fieldClimb.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { openFieldRoad } from '../src/systems/fieldRoadExits.ts';
import { getSliceBreakDamage } from '../src/systems/forestSlice.ts';
import { getCombatStageLayout, getStageCompanions, getStageMonsterArt } from '../src/utils/combatStageLayout.ts';
import { getClimbSummary } from '../src/utils/climbSummary.ts';
import { getCombatStageSetting } from '../src/utils/combatStageSetting.ts';
import { getEnemyIntent } from '../src/utils/enemyIntent.ts';
import { getFieldNodeViewModel } from '../src/utils/fieldNodeView.ts';
import { paintFieldRoadMark } from '../src/utils/fieldRoadMarks.ts';
import { getScoutAvailability } from '../src/utils/scoutEvents.ts';
import { SLICE_LANE_MAX, getSliceCallouts, getSliceIntentView, getSliceLane } from '../src/utils/sliceCombatView.ts';
import { calculateFullStats } from '../src/utils/statsCalculator.ts';
import { getWorldFieldActions } from '../src/utils/worldContextAction.ts';
import { CLIMB_NOW, makeClimbState } from './helpers/forestClimb.ts';
import { mountHook } from './helpers/liveHook.mjs';
import { makePlayerFixture, renderStatic, sliceElementByTestId } from './helpers/render.ts';

/**
 * 숲 조각 D단계 — 화면(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §7).
 *
 * 화면은 규칙이 이미 정한 값을 그리기만 한다: 예고 · 막기 · 끊기의 숫자는 엔진의 판정과 같아야 하고, 숲 조각이 아닌 싸움 · 지도에는 아무 흔적도
 * 없어야 한다. 자리 · 크기 · 겹침은 e2e(forest-slice.spec.ts)가 실제 화면으로 잰다.
 */

const RULES = BALANCE.FOREST_SLICE;
const FOREST = RULES.REGIONS[0];
const MAP = DB.MAPS[FOREST];
const ON = { forestSlice: true };
const noop = () => undefined;
const ACTIONS = new Proxy({}, { get: () => noop });
const SLICE_TRACE = /slice|altar|climb-|data-node-role|is-role-/;
const ADVICE = /하세요|하십시오|추천|좋습니다|막아야|끊어야|피해야/u;

const tag = (html, testId) => html.match(new RegExp(`<[a-z0-9]+[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
const count = (html, testId) => html.split(`data-testid="${testId}"`).length - 1;
const text = (html) => html.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ').trim();

// ── 싸움 ────────────────────────────────────────────────────────────────────

const fighter = (overrides = {}) => makePlayerFixture({
    name: '오르는 사람', job: '전사', level: 10, hp: 180, maxHp: 260, mp: 40, maxMp: 90, atk: 40, loc: FOREST, settings: ON, ...overrides,
});
const wolf = (overrides = {}) => ({
    name: '늑대', baseName: '늑대', level: 6, hp: 160, maxHp: 200, atk: 52, def: 4, exp: 20, gold: 18, pattern: { guardChance: 0, heavyChance: 0 }, ...overrides,
});
const sliced = (next, slice = {}, overrides = {}) => wolf({ slice: { sinceHeavy: 0, next, ...slice }, ...overrides });
const pack = (next, left = RULES.PACK_SIZE) => sliced(next, { pack: true }, {
    summons: left, mechanics: { summon: { name: '늑대 동료', count: RULES.PACK_SIZE, hitMult: RULES.PACK_HIT_MULT } },
});

const panel = (player, enemy) => renderStatic(createElement(CombatPanel, {
    player, enemy, stats: calculateFullStats(player), isAiThinking: false, mobile: true,
    actions: { getSelectedSkill: () => null, selectSkill: noop, combat: noop, combatUseItem: noop, useItem: noop },
}));
const stage = (player, enemy, props = {}) => renderStatic(createElement(EnemyStatus, {
    enemy, layout: 'stage', intent: getEnemyIntent(player, enemy), hero: { src: '/assets/avatars/canonical/warrior-male.png', hit: false }, ...props,
}));

test('설정: "새 전투"는 켜진 채 시작하고, 하는 일을 한 줄로 말한다', () => {
    const row = (settings) => sliceElementByTestId(renderStatic(createElement(SystemTab, {
        player: makePlayerFixture({ name: '시험', settings }), actions: ACTIONS, stats: null, runtime: { platform: 'web' },
    })), 'forest-slice-settings');
    assert.ok(row({}).includes(MSG.SYSTEM_FOREST_SLICE_TITLE) && row({}).includes(MSG.SYSTEM_FOREST_SLICE_DESC));
    // 켜는 단추가 눌려 있으면 켬이다 — 끈 플레이어만 끔이다(2026-12-29, LIVING_LOOP_SPEC §1)
    assert.equal(row({}), row(ON));
    assert.notEqual(row({}), row({ forestSlice: false }));
});

test('숲 조각이 아닌 싸움: 조작판 · 무대에 아무 흔적이 없고 도주는 원래 자리의 네 번째 단추다', () => {
    const player = fighter({ settings: { forestSlice: false } });
    const html = panel(player, wolf());
    assert.doesNotMatch(html, SLICE_TRACE);
    assert.doesNotMatch(stage(player, wolf()), SLICE_TRACE);
    const order = [...html.matchAll(/data-combat-action="([a-z]+)"/gu)].map((match) => match[1]);
    assert.deepEqual(order, ['attack', 'skill', 'item', 'escape']);
});

test('예고: 세 가지가 이름 · 모양 · 숫자로 갈리고 숫자는 엔진의 예고와 같다', () => {
    const player = fighter();
    const marks = new Set();
    for (const kind of ['attack', 'heavy', 'guard']) {
        const enemy = sliced(kind);
        const intent = getEnemyIntent(player, enemy);
        const html = stage(player, enemy);
        const sign = sliceElementByTestId(html, 'enemy-intent');
        assert.match(tag(html, 'enemy-intent'), new RegExp(`data-intent-kind="${kind}"`));
        assert.equal(text(sliceElementByTestId(html, 'enemy-intent-label')), MSG.SLICE_INTENT_NAME[kind]);
        assert.equal(count(sign, 'enemy-intent-hit'), kind === 'guard' ? 0 : 1);
        if (kind !== 'guard') assert.equal(text(sliceElementByTestId(html, 'enemy-intent-hit')), String(intent.hit));
        assert.equal(count(html, 'enemy-intent-break'), kind === 'heavy' ? 1 : 0, '끊기 숫자는 강타에만 있다');
        marks.add(sign.match(/data-pixel-icon="[a-zA-Z]+"/u)?.[0]);
        assert.doesNotMatch(text(html), ADVICE);
    }
    assert.equal(marks.size, 3, '그림이 종류마다 다르다 — 색만으로 가르지 않는다');
    const heavy = sliced('heavy');
    assert.ok(sliceElementByTestId(stage(player, heavy), 'enemy-intent-break').includes(String(getSliceBreakDamage(heavy))));
    assert.equal(count(stage(player, heavy), 'enemy-break-notch'), 1, '생명 막대에 끊기까지의 눈금이 선다');
    assert.equal(getSliceIntentView(wolf(), getEnemyIntent(player, wolf())), null);
});

test('예고: 방어 자세의 피해는 동료의 것이라고 말한다 — 공격 · 강타는 합계 하나다', () => {
    const player = fighter();
    for (const kind of ['attack', 'heavy', 'guard']) {
        const enemy = pack(kind);
        const { hit } = getEnemyIntent(player, enemy);
        const html = stage(player, enemy);
        const says = text(sliceElementByTestId(html, 'enemy-intent')).replace(/\s*끊기.*$/u, '');
        const { aria } = getSliceIntentView(enemy, getEnemyIntent(player, enemy));
        assert.ok(tag(html, 'enemy-intent').includes(aria));
        if (kind === 'guard') {
            assert.equal(says, `${MSG.SLICE_INTENT_NAME.guard} · ${MSG.SLICE_INTENT_FROM_PACK} ${hit}`);
            assert.ok(aria.includes(`${MSG.SLICE_INTENT_FROM_PACK}에게 받을 피해 ${hit}`), aria);
        } else {
            assert.equal(says, `${MSG.SLICE_INTENT_NAME[kind]} ${hit}`);
            assert.ok(!aria.includes(MSG.SLICE_INTENT_FROM_PACK), aria);
        }
    }
    // 우두머리가 기절했거나 강타가 끊겨도 동료는 친다 — 예고와 막기 단추가 그 피해를 말한다
    const idle = (slice, extra) => { const base = pack('heavy'); return { ...base, ...extra, slice: { ...base.slice, ...slice } }; };
    for (const [kind, enemy] of [['stunned', idle({}, { stunnedTurns: 2 })], ['broken', idle({ broken: true }, {})]]) {
        const { hit } = getEnemyIntent(player, enemy);
        assert.ok(hit > 0, kind);
        const html = stage(player, enemy);
        assert.equal(text(sliceElementByTestId(html, 'enemy-intent')), `${MSG.SLICE_INTENT_NAME[kind]} · ${MSG.SLICE_INTENT_FROM_PACK} ${hit}`);
        assert.equal(count(html, 'enemy-break-notch'), 0, '끊을 강타가 없다');
        assert.equal(Number(text(sliceElementByTestId(panel(player, enemy), 'combat-guard-preview')).match(/\d+/u)[0]), hit);
    }
    const dazed = stage(player, sliced('heavy', {}, { stunnedTurns: 1 }));
    assert.doesNotMatch(dazed, /ae-slice-intent/, '혼자 기절한 적은 지금까지의 칩이다');
    assert.equal(count(dazed, 'enemy-intent-hit'), 0);
    const alone = stage(player, sliced('guard'));
    assert.equal(count(alone, 'enemy-intent-source') + count(alone, 'enemy-intent-hit'), 0, '혼자인 방어 자세에는 숫자가 없다');
});

test('알림 줄: 지나간 차례의 일은 생명 막대 위에만 서고 예고 위에는 아무것도 없다', () => {
    const player = fighter();
    const events = { dealt: 40, felled: 2, heavyBroken: true, heavyGuarded: false };
    const marks = [{ id: 'poison', target: 'enemy' }, { id: 'evade', target: 'hero' }, { id: 'relic', target: 'hero' }, { id: 'power-up', target: 'hero' }];
    const html = stage(player, pack('heavy', 1), { events, marks });
    const lane = html.slice(html.indexOf('data-testid="slice-lane"'));
    assert.match(tag(html, 'enemy-status'), /data-slice-fight="true"/, '피해 숫자의 자리(CSS)가 이것을 읽는다');
    for (const id of ['slice-callouts-enemy', 'combat-marks-hero']) {
        assert.equal(count(html, id), 1);
        assert.ok(lane.includes(`data-testid="${id}"`), `${id}은 알림 줄 안이다`);
    }
    assert.ok(html.indexOf('data-testid="enemy-health-value"') < html.indexOf('data-testid="slice-lane"'), '생명 막대의 칸 안에 선다');
    assert.equal(count(html, 'combat-marks-enemy'), 0, '적 쪽은 알림 둘로 이미 찼다');
    const full = getSliceLane(events, marks, 'heavy');
    for (const side of ['hero', 'enemy']) {
        const shown = [...full.callouts, ...full.marks].filter(({ target }) => target === side).length;
        assert.ok(shown <= SLICE_LANE_MAX, `${side} ${shown}`);
    }
    // 예고가 이미 말하는 표식은 되풀이하지 않는다 — 다른 예고가 떠 있으면 지금 자세를 알려야 하므로 남는다
    const guard = [{ id: 'guard', target: 'enemy' }];
    assert.deepEqual(getSliceLane(null, guard, 'guard').marks, []);
    assert.deepEqual(getSliceLane(null, guard, 'heavy').marks, guard);
    assert.deepEqual(getSliceLane(null, [{ id: 'guard', target: 'hero' }], 'guard').marks.length, 1, '내 표식은 적의 예고와 상관없다');
    // 숲 조각이 아닌 싸움의 표식은 지금 자리 그대로다
    const plain = stage(fighter({ settings: { forestSlice: false } }), wolf(), { marks });
    assert.equal(count(plain, 'slice-lane'), 0);
    assert.equal(count(plain, 'combat-marks-enemy'), 1);
});

test('조작판: 공격 · 기술 · 막기 · 소모품이 네 단추이고 도주는 모서리의 작은 단추다', () => {
    const player = fighter();
    const enemy = sliced('heavy');
    const html = panel(player, enemy);
    const order = [...html.matchAll(/data-combat-action="([a-z]+)"/gu)].map((match) => match[1]);
    assert.deepEqual([...order].sort(), ['attack', 'escape', 'guard', 'item', 'reach', 'skill']);
    //   손 내밀기는 데려올 수 있는 적 앞에서만 도주 옆 모서리에 선다(2026-12-29, COMPANION_LOOP_SPEC §2)
    assert.doesNotMatch(panel(player, { ...enemy, isElite: true }), /data-combat-action="reach"/);
    assert.deepEqual(order.filter((action) => action !== 'escape' && action !== 'reach'), ['attack', 'skill', 'guard', 'item']);
    assert.match(tag(html, 'combat-action-escape'), /ae-slice-escape/);
    const before = getEnemyIntent(player, enemy).hit;
    const preview = text(sliceElementByTestId(html, 'combat-guard-preview'));
    const [from, to] = preview.match(/\d+/gu).map(Number);
    assert.equal(from, before);
    assert.ok(to < before, `막으면 줄어든다 (${preview})`);
    assert.doesNotMatch(text(html), ADVICE);
    assert.match(text(sliceElementByTestId(panel(player, sliced('guard')), 'combat-guard-preview')), /^기력 \+\d+$/u, '맞을 것이 없으면 되찾는 기력이다');
});

test('기술: 끊기에 닿는지는 강타일 때만 사실로 적는다', () => {
    const player = fighter({ mp: 90 });
    const facts = [...panel(player, sliced('heavy')).matchAll(/data-testid="combat-skill-chip-break"[^>]*/gu)].map((match) => match[0]);
    assert.ok(facts.length > 0);
    assert.ok(facts.every((fact) => /data-breaks="(true|false)"/.test(fact)));
    assert.equal(count(panel(player, sliced('attack')), 'combat-skill-chip-break'), 0);
    // '뒤섞인 기술' 회차는 고른 기술이 아니라 다른 기술이 나간다 — 어느 칸도 끊는다고 말하지 않는다
    assert.equal(count(panel({ ...player, challengeModifiers: ['randomSkills'] }, sliced('heavy')), 'combat-skill-chip-break'), 0);
    // 끊는 데 드는 피해는 최대 생명에 비례한다 — 작은 적은 위력 기술의 최소 피해로 닿고, 큰 적은 피해로는 닿지 않는다(기절은 그대로 끊는다)
    const byDamage = (enemy) => [...panel(player, enemy).matchAll(/data-testid="combat-skill-chip-break"[^>]*>.*?<\/span>/gu)]
        .some(([full]) => full.includes('data-breaks="true"') && /\d/u.test(text(`<b ${full}`)));
    assert.equal(byDamage(sliced('heavy', {}, { hp: 40, maxHp: 40, def: 0 })), true);
    assert.equal(byDamage(sliced('heavy', {}, { hp: 9_000, maxHp: 9_000 })), false);
});

test('무리: 동료가 우두머리 옆에 정수 배율로 서고, 하나씩 쓰러지며, 감싸는 동안을 알린다', () => {
    const player = fighter();
    const html = stage(player, pack('attack'));
    assert.equal(count(html, 'combat-stage-companion'), RULES.PACK_SIZE);
    assert.equal(count(html, 'enemy-cover'), 1);
    assert.ok(html.includes(MSG.SLICE_COVER_ARIA(RULES.PACK_SIZE)));
    const events = { dealt: 30, felled: 1, heavyBroken: false, heavyGuarded: false };
    const felled = stage(player, pack('attack', RULES.PACK_SIZE - 1), { events, scene: { setting: { biome: 'forest', seed: 1 }, meeting: false, feedback: { key: 't1', slice: events }, epoch: 0, timeScale: 1, playerMaxHp: 260 } });
    assert.equal(count(felled, 'combat-stage-companion'), RULES.PACK_SIZE, '쓰러지는 동료도 그 순간에는 서 있다');
    assert.equal((felled.match(/data-companion-felled="true"/gu) ?? []).length, 1);
    assert.ok(felled.includes(MSG.SLICE_CALLOUT_FELLED(1)));
    assert.equal(count(stage(player, sliced('attack')), 'enemy-cover'), 0);
    const layout = getCombatStageLayout({ width: 375, height: 320, dpr: 3, rank: 'normal', hero: null, enemy: getStageMonsterArt('늑대') });
    for (const box of getStageCompanions(layout, getStageMonsterArt('늑대'), 375)) {
        assert.ok(Math.abs(box.width / layout.cell - Math.round(box.width / layout.cell)) < 1e-6, '칸 수가 정수다');
        assert.ok(box.width < layout.enemy.width, '우두머리보다 작다');
        assert.ok(box.centerX - box.width / 2 >= 0 && box.centerX + box.width / 2 <= 375, '무대 안이다');
    }
});

test('짧은 알림: 강타를 끊음 · 받아냄 · 동료 쓰러짐이 자기 쪽에 뜨고, 없으면 아무것도 없다', () => {
    const all = getSliceCallouts({ dealt: 40, felled: 2, heavyBroken: true, heavyGuarded: true });
    assert.deepEqual(all.map(({ id, target }) => `${id}:${target}`), ['broken:enemy', 'felled:enemy', 'guarded:hero']);
    assert.deepEqual(getSliceCallouts(null), []);
    const ready = panel(fighter({ combatFlags: { guardStagger: true } }), sliced('attack'));
    assert.equal(count(ready, 'combat-stagger-chip'), 1);
    assert.equal(count(panel(fighter(), sliced('attack')), 'combat-stagger-chip'), 0);
});

// ── 등반 ────────────────────────────────────────────────────────────────────

const withField = (player, patch) => ({ ...player, fieldMap: { ...player.fieldMap, ...patch } });
const climber = (settings = ON, overrides = {}) => makeClimbState(FOREST, { settings, ...overrides }).player;
const layoutOf = (player) => getFieldNodeLayout(player.fieldMap, MAP);
const roleNode = (player, floors) => layoutOf(player).nodes.find((node) => node.row === floors[0] && node.kind !== 'chest');
/** 그 노드의 바로 아래까지 밟은 플레이어 */
const below = (player, node) => {
    const { nodes } = layoutOf(player);
    const path = [];
    for (let at = node; at.row > 0;) { at = nodes.find((one) => one.next.includes(at.id)); path.push(at.id); }
    return withField(player, { pos: path[0], visited: [...path].sort((a, b) => a - b) });
};
const beside = (role, settings = ON) => {
    const player = climber(settings);
    const plan = planClimb(layoutOf(player));
    const node = roleNode(player, role === 'altar' ? plan.altarFloors : plan.packFloors);
    return { player: below(player, node), node };
};
const atAltar = () => {
    const { player, node } = beside('altar');
    const state = gameReducer({ ...makeClimbState(FOREST), player }, { type: AT.FIELD_STEP, payload: { nodeId: node.id, now: CLIMB_NOW } });
    assert.equal(getAltarOffer(state.player)?.length, 3, '제단을 밟으면 셋을 보인다');
    return { player: state.player, node };
};
const atSummit = (patch = {}) => {
    const player = climber();
    const layout = layoutOf(player);
    return withField(player, { pos: layout.summit, visited: [0, layout.summit], ...patch });
};

const mapProps = (player) => {
    const layout = layoutOf(player);
    return { player, field: player.fieldMap, layout, canWalk: true, seasonActive: false, onNodeTap: noop, onSummitChoose: noop };
};
const roadOf = (player) => { const layout = layoutOf(player); return openFieldRoad(generateFieldRoad(layout), layout); };
const nodeMap = (player, props = {}) => renderStatic(createElement(NodeMapView, { ...mapProps(player), ...props }));
const roadMap = (player, props = {}) => renderStatic(createElement(FieldRoadView, { ...mapProps(player), road: roadOf(player), ...props }));
const control = (player, node = {}) => ({
    active: true, canWalk: true, interrupted: false,
    auto: { resumable: false, left: 5, total: 5, cost: null, lock: 'uncleared', running: false, canStart: false },
    autoWalk: { unlocked: false, running: false, canStart: false },
    startAuto: noop, stopAuto: noop, startAutoWalk: noop, stopAutoWalk: noop,
    node: {
        field: player.fieldMap, layout: layoutOf(player), road: roadOf(player), tile: null, target: null, seasonActive: false, stepMs: 180,
        walkTo: noop, chooseSummit: noop, drive: noop, release: noop, ...node,
    },
});
const shell = (player, props = {}) => {
    const fieldMap = control(player);
    return renderStatic(createElement(WorldShell, {
        player, stats: null, grave: null, gameState: GS.IDLE, actions: ACTIONS, fieldMap, node: fieldMap.node, epoch: 0, onOpenArchive: noop, sheet: null, event: null, ...props,
    }));
};
const framed = (player, node = {}) => renderStatic(createElement(FieldMapContext.Provider, { value: control(player, node) }, createElement(MobileGameLayout, {
    engine: {
        gameState: GS.IDLE, player, uid: 'u', grave: null, sideTab: 'inventory', actions: ACTIONS, quickSlots: [], syncStatus: 'idle', presentationEpoch: 0,
        isAiThinking: false, logs: [], handleCommand: noop, enemy: null, shopItems: [], currentEvent: null,
    },
    fullStats: null, isPanelFocusState: false, mobileArchiveDockVisible: false, handleQuickSlotUse: noop, damageFlash: false, healFlash: false,
    mobileConsoleMode: 'log', setMobileConsoleMode: noop, onOpenMirror: noop, onOpenCrystalExchange: noop, onOpenDailyTrial: noop,
})));

test('지도: 제단은 돌기둥이고 이름이 읽힌다, 무리는 노드 지도에만 보인다 — 끈 지도에는 없다', () => {
    for (const role of ['altar', 'pack']) {
        const { player, node } = beside(role);
        for (const [name, html] of [['길 지도', roadMap(player)], ['노드 지도', nodeMap(player)]]) {
            const button = tag(html, `field-node-${node.id}`);
            assert.doesNotMatch(button, /data-node-omen/, '맡은 일이 있는 노드에는 기척이 없다');
            if (role === 'pack' && name === '길 지도') {
                // 몬스터가 있는 자리를 말하지 않는다(WILD_WALK_PLAN §1)
                assert.doesNotMatch(button, /data-node-role/, name);
                assert.ok(button.includes(MSG.FIELD_NODE_KIND_NAME.wild) && !button.includes(MSG.SLICE_NODE_ROLE_NAME.pack), `${name}: ${button}`);
                continue;
            }
            assert.match(button, new RegExp(`data-node-role="${role}"`), name);
            assert.ok(button.includes(MSG.SLICE_NODE_ROLE_NAME[role]), `${name}: ${button}`);
        }
        const marks = sliceElementByTestId(roadMap(player), `field-node-${node.id}`).match(/<canvas/gu) ?? [];
        assert.equal(marks.length, role === 'altar' ? 1 : 0, `${role}의 표식 겹`);
        const off = beside(role, { forestSlice: false }).player;
        assert.doesNotMatch(roadMap(off), SLICE_TRACE);
        assert.doesNotMatch(nodeMap(off), SLICE_TRACE);
    }
});

test('기척이 겹칠 자리라도 제단 · 무리에는 기척을 그리지 않는다', () => {
    let overlaps = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
        const player = withField(climber(), { seed });
        const layout = layoutOf(player);
        const plain = getFieldNodeViewModel({ ...player, settings: { forestSlice: false } }, player.fieldMap, layout, { canWalk: true, seasonActive: false }).nodes;
        const { nodes } = getFieldNodeViewModel(player, player.fieldMap, layout, { canWalk: true, seasonActive: false });
        nodes.forEach((node, at) => {
            if (!node.role) return assert.equal(node.omen, plain[at].omen, '맡은 일이 없는 노드의 기척은 그대로다');
            assert.equal(node.omen, null);
            overlaps += plain[at].omen ? 1 : 0;
            return undefined;
        });
    }
    assert.ok(overlaps > 0, '겹치는 지도가 있어야 이 시험이 뜻이 있다');
});

test('표식: 제단은 칸 위로 솟고 쓰면 빛이 꺼진다', () => {
    const lit = paintFieldRoadMark('altar', 'forest');
    const spent = paintFieldRoadMark('altarSpent', 'forest');
    assert.equal(lit.height, lit.width * 2);
    const { aether } = getFieldRoadPalette('forest');
    const has = ({ data }, [r, g, b]) => { for (let i = 0; i < data.length; i += 4) if (data[i + 3] && data[i] === r && data[i + 1] === g && data[i + 2] === b) return true; return false; };
    assert.equal(has(lit, aether), true);
    assert.equal(has(spent, aether), false);
});

test('제단 시트: 카드 셋은 이름과 하는 일 한 줄이고 같은 무게다 — 추천 · 처음 고름 · 금빛 단추가 없다', () => {
    for (let at = 0; at < CLIMB_BLESSING_IDS.length; at += 3) {
        const offer = CLIMB_BLESSING_IDS.slice(at, at + 3);
        const html = renderStatic(createElement(AltarSheet, { offer, onChoose: noop, onClose: noop }));
        for (const id of offer) {
            const card = sliceElementByTestId(html, `altar-blessing-${id}`);
            assert.ok(card.includes(CLIMB_BLESSINGS[id].name) && card.includes(CLIMB_BLESSINGS[id].desc), id);
            assert.doesNotMatch(tag(html, `altar-blessing-${id}`), /data-choice-emphasis="(?:recommended|selected|target)"/);
        }
        assert.ok(sliceElementByTestId(html, 'altar-pass').includes(MSG.SLICE_ALTAR_PASS));
        assert.ok(tag(html, 'altar-close').includes(MSG.SLICE_ALTAR_CLOSE_ARIA));
        assert.doesNotMatch(html, /data-action-variant="primary"|ae-btn-primary/);
        assert.doesNotMatch(text(html), ADVICE);
    }
});

test('제단: 세계 위에 시트가 서고, 닫으면 다시 여는 금빛 단추가 언제나 남는다', async () => {
    const { player } = atAltar();
    const open = shell(player);
    assert.equal(count(open, 'altar-sheet'), 1);
    assert.match(tag(open, 'world-shell'), /data-world-mode="altar"/);
    assert.equal(count(framed(player), 'altar-sheet'), 1, '틀 안의 지도에도 선다');
    assert.equal(count(framed(player, { road: null }), 'altar-sheet'), 1, '노드 지도에도 선다');

    const input = { hasGrave: false, encounterAhead: false, scout: getScoutAvailability(player), summit: null, busy: true, ascensionDeferred: false, altarWaiting: true };
    const { context } = getWorldFieldActions(input);
    assert.deepEqual([context?.id, context?.testId, context?.label], ['altar', 'altar-reopen', MSG.SLICE_ALTAR_REOPEN], '걷기가 막혀 바쁜 동안에도 선다');
    assert.notEqual(getWorldFieldActions({ ...input, altarWaiting: false }).context?.id, 'altar');

    const hook = await mountHook(({ who }) => useAltarSheet(who), { who: player });
    try {
        assert.deepEqual([hook.value().open, hook.value().offer?.length], [true, 3]);
        await hook.run(() => hook.value().close());
        assert.deepEqual([hook.value().open, hook.value().offer?.length], [false, 3], '닫아도 고르기는 남는다');
        await hook.render({ who: { ...player, hp: player.hp - 1 } });
        assert.equal(hook.value().open, false, '다른 상태가 바뀌어도 닫힌 채다');
        await hook.run(() => hook.value().reopen());
        assert.equal(hook.value().open, true);
        await hook.render({ who: beside('altar').player });
        assert.deepEqual([hook.value().open, hook.value().offer], [false, null]);
    } finally {
        await hook.unmount();
    }
});

test('꼭대기: 결산이 고르기의 맨 위에 서고 지킴이를 고를 수 있으며 떠날 수 있다', () => {
    const player = atSummit({ blessings: ['refill', 'riposte'] });
    const html = nodeMap(player);
    const card = sliceElementByTestId(html, 'field-summit-card');
    assert.ok(card.indexOf('data-testid="climb-summary"') > 0 && card.indexOf('data-testid="climb-summary"') < card.indexOf('data-testid="field-summit-guardian"'));
    assert.ok(card.includes(CLIMB_BLESSINGS.refill.name) && card.includes(CLIMB_BLESSINGS.riposte.name));
    assert.ok(card.includes(MSG.SLICE_GUARDIAN_CHOICE));
    assert.match(card, /data-testid="field-summit-exit"/, '떠나는 길이 함께 있다');
    const world = shell(player);
    assert.equal(count(world, 'climb-summary'), 1);
    assert.equal(count(world, 'field-summit-guardian'), 1);
    // QA 시드의 꼭대기는 싸운 등반이다 — 기록이 없는 등반은 결산이 그려지지 않아 화면을 볼 수 없다
    const bare = climber();
    const seeded = { ...bare, fieldMap: buildFieldQaClimbedSummit(bare.fieldMap, layoutOf(bare)) };
    const lines = getClimbSummary(seeded).map(({ id }) => id);
    assert.deepEqual(lines, ['blessings', 'worst', 'broken', 'guarded', 'fights', 'slashes']);
    for (const screen of [shell(seeded), nodeMap(seeded)]) for (const { text: line } of getClimbSummary(seeded)) assert.ok(screen.includes(line), line);
    const off = atSummit();
    const plain = { ...off, settings: { forestSlice: false } };
    assert.doesNotMatch(nodeMap(plain), SLICE_TRACE);
    assert.doesNotMatch(shell(plain), /data-testid="(?:climb-|altar|field-summit-guardian)/);
});

test('축복: 지도와 싸움에 이름만 작게 보인다', () => {
    const blessed = withField(climber(), { blessings: ['sweep'] });
    for (const html of [shell(blessed), roadMap(blessed), nodeMap(blessed)]) {
        assert.equal(count(html, 'climb-blessings-chip'), 1);
        assert.ok(sliceElementByTestId(html, 'climb-blessings-chip').includes(CLIMB_BLESSINGS.sweep.name));
    }
    assert.equal(count(shell(climber()), 'climb-blessings-chip'), 0);
    assert.equal(count(panel(fighter({ fieldMap: blessed.fieldMap }), sliced('attack')), 'combat-blessings-chip'), 1);
    assert.equal(count(panel(fighter(), sliced('attack')), 'combat-blessings-chip'), 0);
});

// ── 걸으며 베기 · 색 ─────────────────────────────────────────────────────────

const SLASH = { key: 's1', name: '늑대', baseName: '늑대', damage: 37, lost: 0, actions: 1, pack: false };

test('걸으며 베기: 지도 위에서 적이 튀고 숫자가 뜨며 주인공이 내딛는다 — 전투 박자는 하나도 울리지 않는다', async () => {
    const player = climber();
    for (const html of [roadMap(player, { slash: SLASH }), nodeMap(player, { slash: SLASH }), shell(player, { slash: SLASH })]) {
        assert.equal(count(html, 'field-slash'), 1);
        assert.match(tag(html, 'field-slash'), /aria-hidden="true"/);
        assert.ok(text(sliceElementByTestId(html, 'field-slash-damage')).includes('37'));
    }
    assert.match(roadMap(player, { slash: SLASH }), /is-slash-(?:up|left|right)/);
    assert.doesNotMatch(roadMap(player), /is-slash-|field-slash/);
    // 베는 동안 잃은 생명은 지도의 주인공 옆에만 뜬다 — 화면 가운데의 숫자는 그 몫을 다시 띄우지 않는다. 잃지 않았으면 없다.
    for (const map of [roadMap, nodeMap]) {
        assert.equal(text(sliceElementByTestId(map(player, { slash: { ...SLASH, lost: 9 } }), 'field-slash-lost')).trim(), '-9');
        assert.equal(count(map(player, { slash: SLASH }), 'field-slash-lost'), 0);
    }
    const amount = (props) => count(renderStatic(createElement(DamageNumber, props)), 'damage-number');
    assert.deepEqual([
        amount({ amount: { value: 9, isHeal: false }, claimed: true }),
        amount({ amount: { value: 9, isHeal: false } }),
        amount({ amount: { value: 9, isHeal: true }, claimed: true }),
    ], [0, 1, 1]);
    // 전투 화면이 번쩍이지 않는다 — 처치 순간 · 비네트 · 표식 · 공격 걸음이 모두 접히고 지도의 베기만 남는다
    const { key, ...signal } = SLASH;
    const feedback = {
        key, playerCrit: true, enemyHeavy: false, strikeDamage: 37, enemyDamage: 37, playerDamage: 0, playerHeal: 0,
        defeatedEnemy: { name: '늑대', baseName: '늑대' }, marks: [{ id: 'crit', target: 'enemy' }], slash: signal,
    };
    const hook = await mountHook(({ now }) => useCombatFeedbackBeats(now, 0), { now: null });
    try {
        await hook.render({ now: feedback });
        const beats = hook.value();
        assert.deepEqual(beats.slash, SLASH);
        assert.deepEqual([beats.defeatedEnemy, beats.critPulse, beats.heavyPulse, beats.shake, beats.heroAttack, beats.slice, beats.marks.length], [null, false, false, false, false, null, 0]);
        assert.ok(beats.announcement.includes('37'), beats.announcement);
    } finally {
        await hook.unmount();
    }
});

test('걸으며 베기: 넓은 지도 화면을 꺼도 카드 없이 줍고, 상자는 지금처럼 알림이 맡는다', async () => {
    const player = climber();
    const result = { enemy: '늑대', exp: 12, gold: 8, items: [], leveledUp: false, swift: true, hpLow: false, mpLow: false, inventoryFull: false };
    let taken = 0;
    const props = { active: true, chests: false, player, result: null, held: false, epoch: 0, timeScale: 1, onTaken: () => { taken += 1; } };
    const hook = await mountHook(useWorldPickup, props);
    try {
        const opened = { ...player, gold: (player.gold ?? 0) + 50, fieldMap: { ...player.fieldMap, openedChests: [0] } };
        await hook.render({ ...props, player: opened });
        assert.equal(hook.value().moment, null, '상자는 줍지 않는다');
        await hook.render({ ...props, player: opened, result });
        assert.deepEqual([hook.value().takesResult, hook.value().moment?.exp, taken], [true, 12, 1]);
        const { moment } = hook.value();
        // 베는 모습이 끝난 뒤에 줍는다 — 벤 숫자와 얻은 것이 같은 자리에 겹치지 않는다
        for (const map of [roadMap, nodeMap]) assert.deepEqual([count(map(player, { slash: SLASH, pickup: moment }), 'world-pickup'), count(map(player, { pickup: moment }), 'world-pickup')], [0, 1]);
    } finally {
        await hook.unmount();
    }
});

test('색: 숲 조각이 서면 땅 · 나무만 한 단계 가라앉고 상자 · 돌기둥 · 에테르는 그대로다', () => {
    const base = FIELD_ROAD_PALETTES.forest;
    const toned = getFieldRoadPalette('forest', true);
    const light = ([r, g, b]) => r * 0.3 + g * 0.59 + b * 0.11;
    for (const key of Object.keys(base)) {
        const sinks = /^(?:grass|tall|dirt|leaf|pine|trunk|petal|water|shore)/.test(key);
        if (sinks) assert.ok(light(toned[key]) < light(base[key]) || light(base[key]) < 2, key);
        else assert.deepEqual(toned[key], base[key], key);
    }
    assert.equal(getFieldRoadPalette('forest'), base, '끈 지도의 색은 그대로다');
    assert.equal(getFieldRoadPalette('forest', true), toned, '한 번만 만든다');
    // 싸움터도 같은 색이고, 쓰러뜨린 순간의 적에는 숲 조각 표시가 없어도 색이 바뀌지 않는다(자리가 정한다)
    assert.equal(getCombatStageSetting(climber()).toned, true);
    assert.equal('toned' in getCombatStageSetting(climber({ forestSlice: false })), false);
    assert.equal('toned' in getCombatStageSetting(climber(ON, { challengeModifiers: ['blindMap'] })), false);
});
