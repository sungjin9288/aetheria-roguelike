// 2026-12 지도에서 줍기(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.4) — 넓은 지도 화면에서 판단할 것이 없는 승리와 연 상자는 카드 대신 그 자리에서 줍는다.
// 판정은 새로 만들지 않는다: 승리는 결과 카드와 같은 판정이고, 상자는 직전 · 지금 플레이어의 차이다. 실제 화면의 자리는 e2e가 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import RoadPickup from '../src/components/field/RoadPickup.tsx';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { isSignatureItem } from '../src/data/signatureItems.ts';
import { WORLD_PICKUP_MS, useWorldPickup } from '../src/hooks/useWorldPickup.ts';
import { PRAYER_MS, usePrayerBeat } from '../src/hooks/usePrayerBeat.ts';
import { getBattlePickup, getChestPickup, getPickupText, getPrayerPickup } from '../src/utils/worldPickup.ts';
import { mountHook } from './helpers/liveHook.mjs';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const [MATERIAL_A, MATERIAL_B, MATERIAL_C] = DB.ITEMS.materials.map(({ name }) => name);
const SIGNATURE = DB.ITEMS.weapons.find((entry) => isSignatureItem(entry)).name;
const RESULT = {
    enemy: '초록슬라임', enemyTier: 'NORMAL', isBoss: false, exp: 12, gold: 30, items: [MATERIAL_A], leveledUp: false,
    playerHp: 90, playerMaxHp: 100, playerMp: 45, playerMaxMp: 50, invFull: false, upgradeHint: null, traitHint: null, bossRewardHint: null, bossClearBonus: 0, swift: true,
};
const FIELD = { loc: '고요한 숲', seed: 7, openedChests: [] };
const makePlayer = (overrides = {}) => makePlayerFixture({ name: '줍는 사람', loc: '고요한 숲', gold: 100, inv: [], fieldMap: FIELD, ...overrides });
const item = (name, id) => ({ ...DB.ITEMS.materials.find((entry) => entry.name === name), id });

test('승리: 판단할 거리가 하나라도 있으면 줍지 않고 결과 카드가 뜬다', () => {
    assert.deepEqual({ ...getBattlePickup(RESULT), loot: getBattlePickup(RESULT).loot.map(({ label }) => label) }, { kind: 'battle', exp: 12, gold: 30, expSize: 1, goldSize: 1, loot: [MATERIAL_A], restCount: 0 });
    const decisions = {
        '적이 행동했다': { swift: false }, 정예: { enemyTier: 'ELITE' }, 보스: { isBoss: true }, '레벨 상승': { leveledUp: true }, '가방 가득': { invFull: true },
        '생명 낮음': { playerHp: 10 }, '기력 낮음': { playerMp: 1 }, '더 좋은 장비': { upgradeHint: { name: '검', summary: '공격력 +3' } }, '성향 공명': { traitHint: { name: '검', summary: '공명' } },
        '보스 보상': { bossRewardHint: '보상' }, '전설 각인': { items: [SIGNATURE] },
    };
    for (const [why, change] of Object.entries(decisions)) assert.equal(getBattlePickup({ ...RESULT, ...change }), null, why);
    assert.equal(getBattlePickup(null), null);
});

test('승리: 이름은 두 묶음까지, 나머지는 개수로 센다', () => {
    const pickup = getBattlePickup({ ...RESULT, items: [MATERIAL_A, MATERIAL_A, MATERIAL_B, MATERIAL_C] });
    assert.deepEqual(pickup.loot.map(({ label }) => label), [MSG.LOOT_STACK(MATERIAL_A, 2), MATERIAL_B]);
    assert.equal(pickup.restCount, 1);
});

test('상자: 같은 지도에서 연 상자가 늘었을 때 늘어난 골드와 아이템만이다', () => {
    const before = makePlayer();
    const opened = { ...before, gold: 145, inv: [item(MATERIAL_A, 'a'), item(MATERIAL_A, 'b')], fieldMap: { ...FIELD, openedChests: [2] } };
    const pickup = getChestPickup(before, opened);
    assert.equal(pickup.kind, 'chest');
    assert.equal(pickup.gold, 45);
    assert.deepEqual(pickup.loot.map(({ label }) => label), [MSG.LOOT_STACK(MATERIAL_A, 2)]);
    const none = {
        '상자를 열지 않았다': { ...opened, fieldMap: FIELD },
        '다른 지도': { ...opened, fieldMap: { ...FIELD, seed: 8, openedChests: [2] } },
        '다른 지역': { ...opened, fieldMap: { ...FIELD, loc: '서쪽 평원', openedChests: [2] } },
        '나온 것이 없다': { ...before, fieldMap: { ...FIELD, openedChests: [2] } },
    };
    for (const [why, next] of Object.entries(none)) assert.equal(getChestPickup(before, next), null, why);
    assert.equal(getChestPickup(null, opened), null);
});

const HOOK = { active: true, result: null, held: false, epoch: 0, timeScale: 1 };

test('줍는 순간: 결과를 바로 치워 다시 걷고, 얻은 것은 잠깐 머문다', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const player = makePlayer();
    let taken = 0;
    const props = { ...HOOK, player, onTaken: () => { taken += 1; } };
    const hook = await mountHook(useWorldPickup, props);
    try {
        await hook.render({ ...props, result: RESULT, held: true });
        assert.deepEqual([hook.value().moment, hook.value().takesResult, taken], [null, false, 0], '처치 박자가 끝나기 전에는 줍지 않는다');
        await hook.render({ ...props, result: RESULT });
        assert.deepEqual([hook.value().moment.exp, hook.value().takesResult, taken], [12, true, 1]);
        const { serial } = hook.value().moment;
        await hook.render(props);
        assert.deepEqual([hook.value().moment.serial, hook.value().takesResult, taken], [serial, false, 1], '결과를 치운 뒤에도 얻은 것은 떠 있다');
        await hook.render({ ...props, result: { ...RESULT } });
        assert.equal(hook.value().moment.serial, serial + 1, '이어서 이기면 새로 떠오른다');
        await hook.render(props);
        await hook.run(() => t.mock.timers.tick(WORLD_PICKUP_MS));
        assert.equal(hook.value().moment, null);
    } finally {
        await hook.unmount();
    }
});

test('줍지 않는 때: 판단할 결과 · 다른 화면 · 복원으로 바뀐 값', async () => {
    const player = makePlayer();
    const opened = { ...player, gold: 145, fieldMap: { ...FIELD, openedChests: [2] } };
    let taken = 0;
    const props = { ...HOOK, player, onTaken: () => { taken += 1; } };
    const hook = await mountHook(useWorldPickup, props);
    try {
        await hook.render({ ...props, result: { ...RESULT, leveledUp: true } });
        assert.deepEqual([hook.value().moment, hook.value().takesResult], [null, false], '판단할 것이 있는 승리는 카드가 맡는다');
        await hook.render({ ...props, active: false, result: RESULT });
        assert.deepEqual([hook.value().moment, hook.value().takesResult], [null, false], '넓은 지도 화면이 아니면 카드가 맡는다');
        await hook.render({ ...props, player: opened, epoch: 1 });
        assert.equal(hook.value().moment, null, '복원으로 늘어난 값은 주운 것이 아니다');
        assert.equal(taken, 0);
        await hook.render({ ...props, player: { ...opened, gold: 200, fieldMap: { ...FIELD, openedChests: [2, 4] } }, epoch: 1 });
        assert.deepEqual([hook.value().moment.kind, hook.value().moment.gold, taken], ['chest', 55, 0]);
    } finally {
        await hook.unmount();
    }
});

test('그림: 얻은 것이 한 줄씩이고 낭독은 한 문장이다 — 그림은 낭독에서 빠진다', () => {
    const pickup = getBattlePickup({ ...RESULT, items: [MATERIAL_A, MATERIAL_B, MATERIAL_C] });
    const html = renderStatic(createElement(RoadPickup, { moment: { ...pickup, serial: 1 } }));
    assert.match(html, /aria-hidden="true"[^>]*data-testid="world-pickup"/u);
    const lines = [MSG.POST_COMBAT_EXP(12), MSG.POST_COMBAT_GOLD(30), MATERIAL_A, MATERIAL_B, MSG.WORLD_PICKUP_REST(1)];
    for (const line of lines) assert.ok(html.includes(line), line);
    assert.equal(getPickupText(pickup), MSG.WORLD_PICKUP_ARIA('battle', lines));
});

test('기도: 기도한 수가 늘었을 때 받은 것만이고, 전설 각인뿐이면 줄 없이 기도하는 모습만 보인다', () => {
    const before = makePlayer({ stats: { gravePrayers: 1 } });
    const prayed = { ...before, gold: 460, stats: { gravePrayers: 2 } };
    const pickup = getPrayerPickup(before, prayed);
    assert.deepEqual([pickup.kind, pickup.gold, pickup.loot.length], ['prayer', 360, 0]);
    assert.equal(getPickupText(pickup), MSG.WORLD_PICKUP_ARIA('prayer', [MSG.POST_COMBAT_GOLD(360)]));
    const signature = { ...before, inv: [{ ...DB.ITEMS.weapons.find((entry) => entry.name === SIGNATURE), id: 's' }], stats: { gravePrayers: 2 } };
    assert.deepEqual([getPrayerPickup(before, signature).loot.length, getPrayerPickup(before, signature).restCount], [0, 0]);
    assert.equal(getPrayerPickup(before, { ...before, gold: 460 }), null, '기도하지 않았다');
    assert.equal(getPrayerPickup(before, { ...prayed, stats: {} }), null, '새 여정');
    const html = renderStatic(createElement(RoadPickup, { moment: { ...pickup, serial: 1 } }));
    assert.ok(html.includes('ae-road-prayer-mote') && html.includes('data-pickup-kind="prayer"'));
});

test('기도: 틀 안의 지도에서도 보이고, 상자는 여전히 넓은 지도만이다', async () => {
    const player = makePlayer({ stats: {} });
    const props = { ...HOOK, active: false, chests: false, prayers: true, player, onTaken: () => {} };
    const hook = await mountHook(useWorldPickup, props);
    try {
        await hook.render({ ...props, player: { ...player, gold: 145, fieldMap: { ...FIELD, openedChests: [2] } } });
        assert.equal(hook.value().moment, null);
        await hook.render({ ...props, player: { ...player, gold: 505, stats: { gravePrayers: 1 } } });
        assert.equal(hook.value().moment.kind, 'prayer');
        await hook.render({ ...props, prayers: false, player: { ...player, gold: 505, stats: { gravePrayers: 1 } } });
        assert.equal(hook.value().moment, null, '지도가 없는 화면');
    } finally {
        await hook.unmount();
    }
});

test('기도하는 박자: 기도한 순간부터 정해진 시간만 참이고, 복원 · 새 여정은 기도가 아니다', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const at = (gravePrayers) => makePlayer({ stats: { gravePrayers } });
    // 도우미는 한 값만 넘긴다 — 인자를 묶어 부른다
    const useBeat = ({ player, epoch }) => usePrayerBeat(player, epoch, 1);
    const hook = await mountHook(useBeat, { player: at(1), epoch: 0 });
    try {
        assert.equal(hook.value(), false);
        await hook.render({ player: at(2), epoch: 0 });
        assert.equal(hook.value(), true);
        await hook.run(() => t.mock.timers.tick(PRAYER_MS));
        assert.equal(hook.value(), false);
        await hook.render({ player: at(5), epoch: 1 });
        assert.equal(hook.value(), false, '복원');
        await hook.render({ player: at(undefined), epoch: 1 });
        assert.equal(hook.value(), false, '새 여정');
    } finally {
        await hook.unmount();
    }
});
