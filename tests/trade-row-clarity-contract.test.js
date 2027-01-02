import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import CraftCostList from '../src/components/tabs/crafting/CraftCostList.tsx';
import CraftingPanel from '../src/components/tabs/CraftingPanel.tsx';
import ShopPanel from '../src/components/ShopPanel.tsx';
import ShopOfferRow from '../src/components/shop/ShopOfferRow.tsx';
import SmartInventory from '../src/components/SmartInventory.tsx';
import { CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { getEquipmentComparison } from '../src/utils/equipmentUtils.ts';
import { findItemByName } from '../src/utils/gameUtils.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

/**
 * 2026-12 묶음 B(FREE_WALK_PLAN §5) — 가방 · 상점 · 제작소의 한 줄 계약. 모두 실제 렌더로 잰다.
 *
 *   1. 살 수 없는 · 만들 수 없는 · 낄 수 없는 이유는 줄마다 하나이고, 같은 말을 칩과 단추가 되풀이하지 않는다.
 *   2. 판단에 필요한 것(능력치 증감 · 세트 +N · 값)은 남는다. 값이 없거나 0인 것은 그리지 않는다.
 *   3. 능력치 문장은 상세 보기의 몫이다 — 레벨이 올라도 목록이 저절로 길어지지 않는다.
 *   4. 빠른 칸은 단추 하나다(누르기 전에는 칸을 늘어놓지 않는다).
 */

const noop = () => {};
const item = (name, id = name) => ({ ...findItemByName(name), id });
const count = (html, text) => html.split(text).length - 1;
const rowsOf = (html, testId) => html.split(`data-testid="${testId}"`).slice(1);
const buttonOf = (row) => row.match(/<button[^>]*>(?:<[^>]+>)*([^<]*)/)?.[1];

const renderShop = (player, shopItems) => renderStatic(createElement(ShopPanel, {
    player, shopItems, actions: { market: noop, clearEconomyReceipt: noop, economyReceipt: null }, stats: null,
}));
const fighter = (overrides = {}) => makePlayerFixture({
    job: '전사', level: 40, gold: 99_999, loc: CONSTANTS.START_LOCATION, inv: [],
    equip: { weapon: item('롱소드', 'worn'), armor: null, offhand: null }, ...overrides,
});

test('상점: 살 수 없는 이유는 단추 자리에서 한 번만 말하고, 증감은 남는다', () => {
    const staff = DB.ITEMS.weapons.find((entry) => (entry.tier || 1) === 1 && !entry.jobs?.includes('전사'));
    const [row] = rowsOf(renderShop(fighter(), [{ ...staff, id: 'other-job' }]), 'shop-buy-item');
    assert.equal(buttonOf(row), MSG.SHOP_BLOCK_JOB);
    assert.equal(count(row, MSG.SHOP_BLOCK_JOB), 1, '직업 제한은 한 번');
    const { segments } = getEquipmentComparison(fighter(), staff);
    assert.ok(segments.length > 0);
    for (const { text } of segments) assert.equal(count(row, `>${text}<`), 1, `증감 ${text}`);

    const [poor] = rowsOf(renderShop(fighter({ gold: 0 }), [item('하급 마나 물약')]), 'shop-buy-item');
    assert.equal(buttonOf(poor), MSG.SHOP_BLOCK_GOLD);
    assert.equal(count(poor, '기력 30'), 1, '효과는 한 번만 적는다');
});

test('상점: 살 수 없는 이유와 착용할 수 없는 까닭이 다르면 둘 다 말하고, 양손 무기는 칩 하나로 밝힌다', () => {
    const heavy = DB.ITEMS.weapons.find((entry) => (entry.tier || 1) >= 4 && entry.hands === 2 && entry.jobs?.includes('전사'));
    const beginner = { level: 1, gold: 0 };
    const restriction = getEquipmentComparison(fighter(beginner), heavy).recommendation;
    assert.ok(restriction && restriction !== MSG.SHOP_BLOCK_GOLD, '레벨이 모자란 장비');
    const player = fighter({ ...beginner, inv: [] });
    const [row] = rowsOf(renderStatic(createElement(ShopOfferRow, {
        player, item: { ...heavy, id: 'heavy' }, price: heavy.price, hasRoom: true, showDetails: false, scope: 'list', onBuy: noop, rowTestId: 'offer',
    })), 'offer');
    assert.equal(buttonOf(row), MSG.SHOP_BLOCK_GOLD);
    assert.equal(count(row, restriction), 1, '골드를 모아도 아직 들 수 없다는 것');
    assert.equal(count(row, MSG.CODEX_EQUIP_CARD_TWO_HAND), 1, '양손 칩');
    const [sword] = rowsOf(renderShop(fighter(), [item('롱소드')]), 'shop-buy-item');
    assert.ok(!sword.includes(MSG.CODEX_EQUIP_CARD_TWO_HAND), '한손 무기에는 없다');
});

test('상점: 살 수 있는 장비는 증감 · 세트 기여 · 값을 말하고, 없는 세트 기여는 그리지 않는다', () => {
    const [row] = rowsOf(renderShop(fighter({ equip: { weapon: null, armor: null, offhand: null } }), [item('롱소드')]), 'shop-buy-item');
    assert.equal(buttonOf(row), MSG.SHOP_MODE_BUY);
    assert.match(row, />전사 세트 \+1</);
    assert.match(row, />공격력 \+\d+</);
    assert.match(row, /data-testid="shop-buy-price"[^>]*>150 골드</);
    // 모험가 · 도적용 단검은 전사 세트가 아니다 — 못 사는 까닭도 하나뿐이다.
    assert.doesNotMatch(renderShop(fighter(), [item('녹슨 단검')]), /세트 기여 없음|세트 \+0/);
});

test('가방 · 상점: 자동 설정은 레벨이 올라도 비교 한 줄이고, 상세 설정에서만 능력치 문장을 편다', () => {
    const statLine = /한손 무기 · 공격력/;
    for (const level of [1, 12, 60]) {
        const player = fighter({ level, inv: [item('강철 롱소드')] });
        assert.doesNotMatch(renderStatic(createElement(SmartInventory, { player, actions: { useItem: noop } })), statLine, `가방 Lv${level}`);
        assert.doesNotMatch(renderShop(player, [item('롱소드')]), statLine, `상점 Lv${level}`);
    }
    const full = fighter({ inv: [item('강철 롱소드')], settings: { equipmentDetailMode: 'full' } });
    assert.match(renderStatic(createElement(SmartInventory, { player: full, actions: { useItem: noop } })), statLine);
    assert.match(renderShop(full, [item('롱소드')]), statLine);
});

test('제작소: 못 만드는 이유는 하나, 재료는 그림과 가진 수/필요한 수, 드는 골드가 없으면 골드 칸도 없다', () => {
    const recipe = DB.ITEMS.recipes.find((entry) => entry.name === '강철 롱소드');
    const ore = recipe.inputs[0];
    const render = (player) => rowsOf(renderStatic(createElement(CraftingPanel, { player, actions: { craft: noop } })), `crafting-recipe-${recipe.id}`)[0]
        .split('data-testid="crafting-recipe-r')[0];
    const materials = Array.from({ length: ore.qty }, (_, index) => item(ore.name, `ore-${index}`));

    const short = render(fighter({ inv: materials.slice(1) }));
    assert.equal(buttonOf(short), MSG.CRAFT_BLOCK_INPUT);
    assert.match(short, new RegExp(`data-enough="false"[^>]*>.*?data-item-icon-style=.*?${ore.name}.*?>${ore.qty - 1}/${ore.qty}<`, 's'));

    const poor = render(fighter({ inv: materials, gold: 0 }));
    assert.equal(buttonOf(poor), MSG.CRAFT_BLOCK_GOLD, '재료가 다 있으면 골드가 이유다');
    assert.equal(buttonOf(render(fighter({ inv: materials }))), MSG.CRAFT_ACTION);

    const cells = (gold) => count(renderStatic(createElement(CraftCostList, {
        inputs: [{ name: ore.name, owned: 1, required: 1, enough: true }], gold, hasGold: true,
    })), 'data-testid="craft-cost"');
    assert.equal(cells(100), 2, '재료 + 골드');
    assert.equal(cells(0), 1, '골드가 들지 않으면 재료만');
});

test('빠른 칸: 소모품 줄마다 단추 하나이고, 넣어 둔 물건은 칸 번호를 든다', () => {
    const potion = item('하급 체력 물약', 'potion');
    const render = (quickSlots) => renderStatic(createElement(SmartInventory, {
        player: fighter({ inv: [potion, item('철광석', 'ore')] }), actions: { useItem: noop }, quickSlots, onAssignQuickSlot: noop,
    }));
    const empty = render([null, null, null]);
    assert.equal(count(empty, 'data-testid="quick-slot-toggle"'), 1, '소모품에만 단추 하나');
    assert.ok(empty.includes(`aria-label="${MSG.QUICK_SLOT_CHOOSE_ARIA(potion.name)}"`));
    assert.ok(!empty.includes('quick-slot-assign-'));
    const assigned = render([null, potion, null]);
    assert.ok(assigned.includes(`aria-label="${MSG.QUICK_SLOT_CHANGE_ARIA(potion.name, 2)}"`));
    assert.ok(assigned.includes('data-slot="2"'));
});
