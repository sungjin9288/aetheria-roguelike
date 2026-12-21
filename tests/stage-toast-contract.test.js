import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import StageToastStack from '../src/components/moments/StageToastStack.tsx';
import { MSG } from '../src/data/messages.ts';
import { QUESTS } from '../src/data/quests.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { isSignatureItem } from '../src/data/signatureItems.ts';
import { DB } from '../src/data/db.ts';
import { getTitleLabel } from '../src/utils/gameUtils.ts';
import { getLootChips } from '../src/utils/lootSummary.ts';
import { getStageToasts, STAGE_TOAST_MAX } from '../src/utils/stageToast.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

/**
 * 2026-12 글 흔적 걷어내기 V1 — 무대 알림층(설계 VISUAL_FIRST_PLAN §3).
 * 표식은 직전 · 지금 플레이어의 비교에서만 나온다: 얻은 것 · 끝난 임무 · 칭호 · 업적 · 이야기 진행.
 * 기록 글을 읽지 않고 기록 줄을 더하지 않는다.
 */

const items = [...DB.ITEMS.consumables, ...DB.ITEMS.weapons, ...DB.ITEMS.armors, ...DB.ITEMS.materials];
const potion = items.find((item) => item.type === 'hp' || item.type === 'consumable') ?? items[0];
const weapons = items.filter((item) => item.type === 'weapon' && !isSignatureItem(item));
const signature = items.find((item) => isSignatureItem(item));

const kinds = (toasts) => toasts.map((toast) => toast.kind);

test('같은 플레이어 · 없는 플레이어는 표식이 없다', () => {
    const player = makePlayerFixture();
    assert.deepEqual(getStageToasts(player, player), []);
    assert.deepEqual(getStageToasts(null, player), []);
    assert.deepEqual(getStageToasts(player, null), []);
});

test('가방에 새로 들어온 아이템은 이름 · 수와 함께 하나의 표식이다', () => {
    const prev = makePlayerFixture({ inv: [] });
    const next = { ...prev, inv: [{ ...potion }, { ...potion }] };
    const toasts = getStageToasts(prev, next);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].kind, 'item');
    assert.equal(toasts[0].name, potion.name);
    assert.equal(toasts[0].count, 2);
    assert.equal(toasts[0].item.name, potion.name);
});

test('장비를 바꿔 끼우면 얻은 것이 아니다 — 가방 · 장착 사이를 옮겼을 뿐', () => {
    const [a, b] = weapons;
    const prev = makePlayerFixture({ inv: [{ ...a }], equip: { weapon: { ...b }, armor: null, offhand: null } });
    const next = { ...prev, inv: [{ ...b }], equip: { weapon: { ...a }, armor: null, offhand: null } };
    assert.deepEqual(getStageToasts(prev, next), []);
});

test('그 화면이 이미 보이면(전투 결과 · 상점) 아이템을 알리지 않고, 전설 각인은 늘 빠진다', () => {
    const prev = makePlayerFixture({ inv: [] });
    assert.deepEqual(getStageToasts(prev, { ...prev, inv: [{ ...potion }] }, { suppressItems: true }), []);
    assert.ok(signature, '전설 각인 아이템이 카탈로그에 있다');
    assert.deepEqual(getStageToasts(prev, { ...prev, inv: [{ ...signature }] }), []);
});

test('새 칭호는 칭호 이름의 표식이다', () => {
    const prev = makePlayerFixture({ titles: [] });
    const next = { ...prev, titles: ['first_blood'] };
    const toasts = getStageToasts(prev, next);
    assert.deepEqual(kinds(toasts), ['title']);
    assert.equal(toasts[0].name, getTitleLabel('first_blood'));
});

test('목표에 닿은 임무는 "임무 완료" 표식이다 — 이미 닿아 있던 임무는 다시 알리지 않는다', () => {
    const quest = QUESTS.find((entry) => Number(entry.goal) > 1 && !entry.type);
    const prev = makePlayerFixture({ quests: [{ id: quest.id, progress: Number(quest.goal) - 1 }] });
    const next = { ...prev, quests: [{ id: quest.id, progress: Number(quest.goal) }] };
    const toasts = getStageToasts(prev, next);
    assert.deepEqual(kinds(toasts), ['quest']);
    assert.equal(toasts[0].name, quest.title);
    const again = { ...next, quests: [{ id: quest.id, progress: Number(quest.goal) }] };
    assert.deepEqual(getStageToasts(next, again), []);
});

test('이야기는 열리거나 한 단계 나아갈 때 표식이고, 실패는 알리지 않는다', () => {
    const chain = EVENT_CHAINS[0];
    const prev = makePlayerFixture({ eventChainProgress: {} });
    const opened = { ...prev, eventChainProgress: { [chain.id]: 1 } };
    assert.deepEqual(getStageToasts(prev, opened).map((toast) => [toast.kind, toast.name]), [['story', chain.label]]);
    const advanced = { ...opened, eventChainProgress: { [chain.id]: 2 } };
    assert.deepEqual(kinds(getStageToasts(opened, advanced)), ['story']);
    // 단계가 그대로인 다른 변화(골드 · 생명)는 이야기를 다시 알리지 않는다.
    assert.deepEqual(getStageToasts(advanced, { ...advanced, gold: (advanced.gold ?? 0) + 10 }), []);
    const failed = { ...opened, eventChainProgress: { [chain.id]: 'failed' } };
    assert.deepEqual(getStageToasts(opened, failed), []);
});

test(`한 순간의 표식은 최대 ${STAGE_TOAST_MAX}개이고 무거운 것(이야기 · 임무 · 칭호)이 먼저다`, () => {
    const chain = EVENT_CHAINS[0];
    const prev = makePlayerFixture({ inv: [], titles: [], eventChainProgress: {} });
    const next = {
        ...prev,
        eventChainProgress: { [chain.id]: 1 },
        titles: ['first_blood'],
        inv: weapons.slice(0, 4).map((item) => ({ ...item })),
    };
    const toasts = getStageToasts(prev, next);
    assert.equal(toasts.length, STAGE_TOAST_MAX);
    assert.deepEqual(kinds(toasts).slice(0, 2), ['story', 'title']);
});

test('표식은 종류 이름 · 이름 · 수를 그린다(11px 이상)', () => {
    const toasts = [
        { kind: 'item', key: 'item:a', name: potion.name, item: potion, count: 3, serial: 1 },
        { kind: 'quest', key: 'quest:1', name: '임무 이름', serial: 2 },
    ];
    const html = renderStatic(createElement(StageToastStack, { toasts }));
    assert.match(html, new RegExp(MSG.STAGE_TOAST_LABELS.item));
    assert.match(html, new RegExp(MSG.STAGE_TOAST_LABELS.quest));
    assert.ok(html.includes(potion.name));
    assert.ok(html.includes(MSG.STAGE_TOAST_COUNT(3)));
    assert.equal(/text-\[(?:[0-9]|10)px\]/.test(html), false);
});

test('전투 결과의 전리품 칸은 카탈로그 아이템(아이콘)을 함께 든다', () => {
    const { chips } = getLootChips([potion.name, '카탈로그에 없는 이름']);
    assert.equal(chips[0].item?.name, potion.name);
    assert.equal(chips[1].item, undefined);
});
