import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { AT } from '../src/reducers/actionTypes.js';
import { GS } from '../src/reducers/gameStates.js';
import { CONSTANTS } from '../src/data/constants.js';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.js';
import { makeCombatActionMap } from '../src/reducers/handlers/combatHandlers.js';
import {
    getPostCombatRecommendation,
    getPostCombatVitalsLow,
    isSwiftPostCombat,
} from '../src/utils/outcomeAnalysis.js';
import { getEffectiveMaxHp } from '../src/systems/vitals.js';
import { createElement } from 'react';
import PostCombatCard from '../src/components/PostCombatCard.tsx';
import { MSG } from '../src/data/messages.js';
import { renderStatic } from './helpers/render.ts';

/**
 * 2026-09 D3 — 전투 결과 카드(PostCombatCard)를 실제 승리 흐름에 연결.
 *
 * 기존엔 combatVictory가 승리마다 `SET_POST_COMBAT_RESULT: null`을 넣어 카드가
 * QA 주입(useGameTestApi.injectPostCombatResult)에서만 열렸다. 이 테스트는
 *  ① 실제 승리 전이가 카드가 읽는 필드를 갖춘 결과 객체를 남기는지,
 *  ② 카드를 띄우면 안 되는 상황(유물 선택 대기 / 승천 / 다른 화면 전환)에서는
 *     결과가 남지 않는지를 reducer 전이 수준에서 고정한다.
 */

const actionMap = makeCombatActionMap(INITIAL_STATE.player);

const makeState = (overrides = {}) => ({
    ...structuredClone(INITIAL_STATE),
    player: {
        ...structuredClone(INITIAL_STATE.player),
        name: '리베이아',
        job: '전사',
        loc: '고요한 숲',
        hp: 60,
        maxHp: 100,
        mp: 40,
        maxMp: 50,
        atk: 200,
        def: 20,
    },
    gameState: GS.COMBAT,
    enemy: {
        name: '훈련용 정령',
        baseName: '훈련용 정령',
        level: 1,
        hp: 1,
        maxHp: 1,
        atk: 10,
        def: 0,
        exp: 8,
        gold: 10,
        weakness: '빛',
        resistance: '어둠',
        pattern: { guardChance: 0, heavyChance: 0 },
    },
    combatTurn: 0,
    combatReceipt: null,
    postCombatResult: null,
    ...overrides,
});

const attack = (state, seed = 11, now = 1_700_000_000_000) => actionMap.RESOLVE_COMBAT_ACTION(state, {
    type: AT.RESOLVE_COMBAT_ACTION,
    payload: { kind: 'attack', expectedTurn: state.combatTurn || 0, seed, now },
});

// ── ①-0 생명 · 기력 문턱의 분모는 실효 최대치다 ───────────────────────────
test('①-0 결과 카드의 생명 분모는 실효 최대 생명이다 — 도감 보너스로 늘어난 생명 위에서 낮으면 접지 않는다', () => {
    // 저장 최대 100에 도감 생명 +100 · 직업 패시브가 붙는다. 생명 60은 저장값으로 60%(여유)지만 실효로는 35% 아래(낮음)다.
    const base = makeState();
    const player = { ...base.player, stats: { ...base.player.stats, codexBonusHp: 100 } };
    const effectiveMaxHp = getEffectiveMaxHp(player);
    assert.ok(60 / effectiveMaxHp <= 0.35 && 60 / player.maxHp > 0.35, `전제: 실효 ${effectiveMaxHp}`);
    const result = attack({ ...base, player }).postCombatResult;
    assert.ok(result);
    assert.equal(result.playerMaxHp, effectiveMaxHp, '저장 최대 생명(100)이 아니라 실효 최대 생명이다');
    assert.equal(result.swift, true, '한 행동에 끝난 일반 전투다');
    assert.equal(isSwiftPostCombat(result), false, '실효 생명 30%는 회복 판단 거리라 한 장으로 접지 않는다');
    assert.equal(getPostCombatRecommendation(result).label, '회복 아이템 확인');
});

// ── ① 실제 승리가 카드 결과를 남긴다 ─────────────────────────────────────
test('① 일반 승리는 카드가 읽는 필드를 갖춘 결과를 남긴다', () => {
    const state = makeState();
    const won = attack(state);
    const result = won.postCombatResult;

    assert.ok(result, '승리 후 postCombatResult가 null이면 카드는 프로덕션에서 열리지 않는다');
    assert.equal(won.gameState, GS.IDLE);
    assert.equal(result.enemy, '훈련용 정령');
    assert.equal(result.enemyTier, 'NORMAL');
    assert.equal(result.isBoss, false);
    assert.ok(result.exp > 0, `경험 보상이 카드에 표시돼야 한다: ${result.exp}`);
    assert.ok(result.gold > 0, `골드 보상이 카드에 표시돼야 한다: ${result.gold}`);
    assert.ok(Array.isArray(result.items));
    assert.equal(typeof result.leveledUp, 'boolean');
    assert.equal(typeof result.invFull, 'boolean');
    assert.equal(result.playerHp, won.player.hp);
    assert.ok(result.playerMaxHp > 0);
    assert.equal(result.playerMp, won.player.mp);
    assert.ok(result.playerMaxMp > 0);
    assert.equal(typeof result.primaryBuild, 'string');
    assert.ok(result.primaryBuild.length > 0);
    assert.equal(result.enemyWeakness, '빛');
    assert.equal(result.enemyResistance, '어둠');
    assert.equal(result.bossClearBonus, 0);
    assert.equal(result.bossRewardHint, null);
    // 힌트는 드롭에 따라 null일 수 있으나 키 자체는 항상 존재해야 한다.
    assert.ok('upgradeHint' in result);
    assert.ok('traitHint' in result);
});

test('① 카드가 쓰는 막대 · 추천이 실제 결과에서 빈 값 없이 계산된다', () => {
    const result = attack(makeState()).postCombatResult;
    const context = {
        signatureLootCount: 0,
        nonSignatureLootCount: result.items.length,
    };
    assert.ok(getPostCombatRecommendation(result, context).label.length > 0);
    // 원래 카드(판단할 거리가 있는 결과)로 그려 막대가 실제 정산 값을 말하는지 본다.
    const html = renderStatic(createElement(PostCombatCard, { result: { ...result, swift: false }, onClose: () => {}, onExplore: () => {} }));
    assert.ok(html.includes(MSG.POST_COMBAT_TITLE('훈련용 정령')));
    assert.ok(html.includes(MSG.POST_COMBAT_VITAL_VALUE(result.playerHp, result.playerMaxHp)));
    assert.ok(html.includes(MSG.POST_COMBAT_VITAL_VALUE(result.playerMp, result.playerMaxMp)));
    assert.doesNotMatch(html.replace(/<[^>]*>/gu, ' '), /undefined|NaN/, '내부 값이 새지 않는다');
});

test('① 생명 비율이 위험 표시를 나눈다 — 실제 승리가 넘긴 수치로 판정한다', () => {
    // 가득 찬 생명은 실효 최대 생명이다(전사는 직업 패시브로 저장값보다 크다 — 결과 카드의 분모도 실효 최대치다).
    const fullHp = getEffectiveMaxHp({ ...makeState().player, maxHp: 100 });
    const healthy = attack(makeState({
        player: { ...makeState().player, hp: fullHp, maxHp: 100 },
    })).postCombatResult;
    const battered = attack(makeState({
        player: { ...makeState().player, hp: 12, maxHp: 100 },
    })).postCombatResult;

    assert.equal(getPostCombatVitalsLow(healthy).hpLow, false);
    assert.equal(getPostCombatVitalsLow(battered).hpLow, true);
});

// ── ② 보스 / 정예 승리 ───────────────────────────────────────────────────
test('② 구역 보스 첫 토벌은 보스 등급과 첫 토벌 보상을 카드에 넘긴다', () => {
    const state = makeState();
    state.enemy = { ...state.enemy, name: '분노한 숲의 군주', baseName: '숲의 군주', isBoss: true };
    const result = attack(state, 13, 1_500).postCombatResult;

    assert.ok(result, '보스 승리도 카드로 정리할 수 있어야 한다');
    assert.equal(result.enemyTier, 'BOSS');
    assert.equal(result.isBoss, true);
    assert.ok(result.bossClearBonus > 0, '첫 토벌 골드 보너스가 카드에 보여야 한다');
    assert.ok(typeof result.bossRewardHint === 'string' && result.bossRewardHint.length > 0);
});

test('② 정예 승리는 정예로 정산되고 소모품 확인을 권하는 갈래를 탄다', () => {
    const state = makeState();
    state.enemy = { ...state.enemy, name: '정예 숲의 정령', isElite: true };
    const result = attack(state).postCombatResult;

    assert.equal(result.enemyTier, 'ELITE');
    assert.equal(getPostCombatRecommendation({ ...result, items: [], upgradeHint: null, traitHint: null, playerHp: result.playerMaxHp, playerMp: result.playerMaxMp }).label, '소모품 확인');
});

// ── ③ 게이팅 — 다음 판단이 대기 중이면 카드를 띄우지 않는다 ───────────────
test('③ 정예의 흔적 유물 선택이 열리면 카드는 남지 않는다 (카드 dispatch 이후 큐잉)', () => {
    const state = makeState();
    state.enemy = { ...state.enemy, scoutGuaranteedRelic: true };
    const won = attack(state);

    assert.ok(won.pendingRelics?.length, '정찰 보장 유물이 선택 대기로 큐잉돼야 한다');
    assert.equal(won.postCombatResult, null, '유물 선택(z-50)을 전투 카드(z-40)가 덮으면 안 된다');
});

test('③ 심연 층 마일스톤 유물 선택이 열리면 카드는 남지 않는다 (카드 dispatch 이전 큐잉)', () => {
    const state = makeState();
    state.player = {
        ...state.player,
        loc: CONSTANTS.ABYSS_MAP_NAME,
        stats: { ...state.player.stats, abyssFloor: 9 },
    };
    const won = attack(state);

    assert.equal(won.player.stats.abyssFloor, 10);
    assert.ok(won.pendingRelics?.length, '심연 10층 마일스톤은 유물 선택을 제시한다');
    assert.equal(won.postCombatResult, null);
});

test('③ 마왕 격파로 승천 화면에 들어가면 카드는 남지 않는다', () => {
    const state = makeState();
    state.enemy = { ...state.enemy, name: '마왕', baseName: '마왕', isBoss: true };
    const won = attack(state);

    assert.equal(won.gameState, GS.ASCENSION);
    assert.equal(won.postCombatResult, null, '승천 선택 화면을 전투 카드가 가리면 안 된다');
});

test('③ 진엔딩 전이에서도 카드는 남지 않는다', () => {
    const state = makeState();
    state.enemy = { ...state.enemy, name: '원시의 신', baseName: '원시의 신', isBoss: true };
    const won = attack(state);

    assert.equal(won.gameState, GS.TRUE_ENDING);
    assert.equal(won.postCombatResult, null);
});

test('③ 다른 화면으로 넘어가면 지난 전투 카드는 내려간다', () => {
    const won = attack(makeState());
    assert.ok(won.postCombatResult);

    const idle = gameReducer(won, { type: AT.SET_GAME_STATE, payload: GS.IDLE });
    assert.ok(idle.postCombatResult, '탐험 대기 상태에서는 카드가 유지된다');

    for (const next of [GS.COMBAT, GS.EVENT, GS.SHOP, GS.MOVING]) {
        const moved = gameReducer(won, { type: AT.SET_GAME_STATE, payload: next });
        assert.equal(moved.postCombatResult, null, `${next} 화면에서는 전투 카드가 남으면 안 된다`);
    }
});

test('③ 탐험 중 유물 발견이 열리면 열려 있던 전투 카드는 내려간다', () => {
    const won = attack(makeState());
    const relicQueued = gameReducer(won, {
        type: AT.SET_PENDING_RELICS,
        payload: [{ id: 'test_relic', name: '시험용 유물', desc: '테스트', rarity: 'rare', effect: 'skill_mult' }],
    });

    assert.ok(relicQueued.pendingRelics?.length);
    assert.equal(relicQueued.postCombatResult, null);

    const cleared = gameReducer(relicQueued, { type: AT.SET_PENDING_RELICS, payload: null });
    assert.equal(cleared.pendingRelics, null);
});

// ── ④ 승리 요약 로그는 그대로 유지된다 ───────────────────────────────────
test('④ 카드와 별개로 전투 정리 digest 로그는 유지된다', () => {
    const won = attack(makeState());
    assert.ok(
        won.logs.some((log) => log.text.includes('전투 정리')),
        '카드 연결이 digest 로그를 대체하면 안 된다',
    );
});

// ── ⑤ 소비처 계약 (정적 가드) ─────────────────────────────────────────────
test('⑤ combatVictory는 더 이상 카드 결과를 null로 비우지 않는다', async () => {
    const source = await readFile(new URL('../src/hooks/combatActions/combatVictory.ts', import.meta.url), 'utf8');

    assert.ok(
        !/SET_POST_COMBAT_RESULT, payload: null/.test(source),
        '승리 경로에서 payload: null을 다시 넣으면 카드가 프로덕션에서 사라진다',
    );
    assert.match(source, /type: AT\.SET_POST_COMBAT_RESULT/);
    assert.match(source, /addCombatDigestLogs/);
});

test('⑤ 카드 표시 판단은 reducer 트랜잭션 끝에서 한 번만 한다', async () => {
    const handler = await readFile(new URL('../src/reducers/handlers/combatHandlers.ts', import.meta.url), 'utf8');

    assert.match(handler, /draft\.postCombatResult && \(draft\.pendingRelics \|\| draft\.gameState !== GS\.IDLE\)/);
});

test('⑤ 카드는 닫기/계속 CTA로 항상 해제할 수 있다', async () => {
    const card = await readFile(new URL('../src/components/PostCombatCard.tsx', import.meta.url), 'utf8');

    assert.match(card, /data-testid="post-combat-close"/);
    assert.match(card, /data-testid="post-combat-primary-action"/);
    assert.match(card, /data-testid="post-combat-continue"/);
    // 주 행동은 추천이 인벤토리든 계속 탐험이든 항상 카드를 닫는다.
    assert.match(card, /const handlePrimaryAction = \(\) => \{[\s\S]*?handleClose\(\);/);
});

test('⑤ 스모크는 실제 승리 카드를 CTA로 닫는다', async () => {
    const smoke = await readFile(new URL('../scripts/smoke-gameplay.mjs', import.meta.url), 'utf8');

    assert.match(smoke, /dismissPostCombatCardIfPresent/);
    // 2026-10 (감사 UX-10): '계속 탐험'은 탐험을 바로 부르므로 스모크는 '닫기'를 먼저 누른다.
    assert.match(smoke, /'post-combat-close', 'post-combat-continue'/);
});
