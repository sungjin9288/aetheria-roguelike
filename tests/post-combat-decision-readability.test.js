import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createElement } from 'react';

import PostCombatCard from '../src/components/PostCombatCard.tsx';
import { MSG } from '../src/data/messages.ts';
import { getPostCombatRecommendation, getPostCombatVitalsLow } from '../src/utils/outcomeAnalysis.js';
import { renderStatic, sliceElementByTestId } from './helpers/render.ts';

/**
 * 2026-12 화면 정리 C — 전투 결과 긴 카드는 한 가지를 한 번만 말한다.
 * '추천: 장비 확인'과 단추 '장비 확인', '전리품 2개'와 전리품 칸, '골렘 처치'와 '완승 · 골렘에게 이겼습니다'가 겹쳤다.
 * 판단의 근거(생명 · 기력)는 낱말이 아니라 막대이고, 할 일은 단추가 말한다.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');
const visibleText = (html) => html.replace(/<[^>]*>/gu, '|').replace(/\|+/gu, '|');
const countOf = (text, needle) => text.split(needle).length - 1;

const baseResult = (overrides = {}) => ({
    enemy: '테스트 골렘', enemyTier: 'NORMAL', isBoss: false, exp: 22, gold: 18, items: ['룬 마도서', '강철 롱소드'],
    leveledUp: false, invFull: false, playerHp: 82, playerMaxHp: 100, playerMp: 42, playerMaxMp: 60, swift: false,
    upgradeHint: { name: '강철 롱소드', summary: '공격력 +4' }, traitHint: null, bossRewardHint: null, bossClearBonus: 0,
    ...overrides,
});
const renderCard = (overrides = {}, props = {}) => renderStatic(createElement(PostCombatCard, {
    result: baseResult(overrides), onClose: () => {}, onOpenInventory: () => {}, onExplore: () => {}, ...props,
}));

test('긴 카드는 같은 말을 두 번 하지 않는다 — 추천은 단추 하나, 처치는 제목 하나, 전리품은 칸 하나', () => {
    const html = renderCard();
    const text = visibleText(html);
    const { label } = getPostCombatRecommendation(baseResult(), { signatureLootCount: 0, nonSignatureLootCount: 2 });
    assert.equal(label, '장비 확인');
    assert.equal(countOf(text, label), 1, '추천은 단추에만 있다');
    assert.equal(countOf(text, '테스트 골렘'), 1, '쓰러뜨린 적은 제목에만 있다');
    assert.equal(countOf(text, '룬 마도서'), 1);
    assert.doesNotMatch(text, /전리품 \d+개|완승|안정 승리|아슬아슬|붕괴 직전|무난한 승리|\|추천\||\|상태\|/u);
    // 비공허 가드: 보상 · 전리품 · 장비 갱신은 그대로 보인다.
    assert.ok(text.includes(MSG.POST_COMBAT_EXP(22)) && text.includes(MSG.POST_COMBAT_GOLD(18)));
    assert.ok(html.includes('data-testid="post-combat-loot-chips"'));
    assert.ok(text.includes(MSG.POST_COMBAT_SIGNAL_UPGRADE) && text.includes('공격력 +4'));
});

test('생명 · 기력은 막대와 수치로 보이고, 추천과 같은 문턱에서 위험 색이 된다', () => {
    const healthy = renderCard();
    assert.equal(countOf(healthy, 'role="meter"'), 2);
    const hp = sliceElementByTestId(healthy, 'post-combat-vital-hp');
    assert.ok(hp.includes(MSG.POST_COMBAT_VITAL_LABELS.hp) && hp.includes(MSG.POST_COMBAT_VITAL_VALUE(82, 100)));
    assert.match(hp, /aria-valuenow="82"/u);
    assert.doesNotMatch(healthy, /data-low="true"/u);

    const hurtResult = baseResult({ playerHp: 20 });
    assert.deepEqual(getPostCombatVitalsLow(hurtResult), { hpLow: true, mpLow: false });
    const hurt = renderCard({ playerHp: 20 });
    assert.match(hurt, /data-testid="post-combat-vital-hp" data-low="true"/u);
    assert.doesNotMatch(hurt, /data-testid="post-combat-vital-mp" data-low/u);
    assert.ok(visibleText(hurt).includes('회복 아이템 확인'), '낮은 생명의 다음 행동은 단추가 말한다');

    const drained = renderCard({ playerMp: 3 });
    assert.match(drained, /data-testid="post-combat-vital-mp" data-low="true"/u);
    // 수치가 없는 결과(옛 픽스처)에는 막대를 지어내지 않는다.
    assert.ok(!renderCard({ playerHp: undefined, playerMaxHp: undefined, playerMp: undefined, playerMaxMp: undefined }).includes('post-combat-vitals'));
});

test('보스 처치 · 레벨 상승 · 전직 가능은 그 일이 있을 때만 머리에 나온다', () => {
    const plain = renderCard();
    for (const label of [MSG.POST_COMBAT_BOSS_LABEL, MSG.POST_COMBAT_LEVEL_UP, MSG.POST_COMBAT_CLASS_CHANGE_READY]) {
        assert.ok(!visibleText(plain).includes(label), label);
    }
    const grown = visibleText(renderCard({ isBoss: true, enemyTier: 'BOSS', leveledUp: true, classChangeReady: true }));
    for (const label of [MSG.POST_COMBAT_BOSS_LABEL, MSG.POST_COMBAT_LEVEL_UP, MSG.POST_COMBAT_CLASS_CHANGE_READY]) {
        assert.ok(grown.includes(label), label);
    }
});

test('추천은 실행할 수 있는 가방 분류로 이어진다', async () => {
    const source = await readSrc('src/components/PostCombatCard.tsx');
    const rootSource = await readSrc('src/components/app/GameRoot.tsx');
    assert.equal(getPostCombatRecommendation(baseResult({ playerHp: 20 })).label, '회복 아이템 확인');
    assert.equal(getPostCombatRecommendation(baseResult({ invFull: true })).label, '가방 정리');
    // 2026-11: 가방은 추천이 고른 분류로 열린다 — 동작은 tests/inventory-filter-request-contract.test.js가 렌더로 잡는다.
    assert.match(rootSource, /onOpenInventory=\{handleOpenInventory\}/);
    assert.match(rootSource, /handleOpenArchiveTab\('inventory'\)/);
    assert.doesNotMatch(source, /onRest|휴식 우선|>MP 회복 점검<|>인벤 정리/);
});

test('스모크는 승리 뒤 결과 카드의 막대 · 보상 · 주 행동을 확인한다', async () => {
    const source = await readSrc('scripts/smoke-gameplay.mjs');
    assert.match(source, /verifyPostCombatCard/);
    assert.match(source, /post-combat-vitals/);
    assert.match(source, /post-combat-reward-summary/);
    assert.match(source, /post-combat-primary-action/);
});

test('부재 불변식: 옛 판단 칸 · 등급 판정과 그 모양은 되돌아오지 않는다', async () => {
    const [card, outcome, css] = await Promise.all([
        readSrc('src/components/PostCombatCard.tsx'), readSrc('src/utils/outcomeAnalysis.ts'), readSrc('src/index.css'),
    ]);
    for (const source of [card, outcome]) assert.doesNotMatch(source, /getPostCombat(Analysis|DecisionStrip)|post-combat-decision-strip/);
    assert.doesNotMatch(css, /aether-result-(strip|cell)/);
});
