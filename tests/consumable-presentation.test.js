import test from 'node:test';
import assert from 'node:assert/strict';

import { createElement } from 'react';
import { DB } from '../src/data/db.js';
import { GS } from '../src/reducers/gameStates.js';
import QuickSlot from '../src/components/QuickSlot.tsx';
import { getConsumableDescription } from '../src/utils/consumablePresentation.js';
import { getItemIconAssetSrc } from '../src/utils/itemVisuals.js';
import { renderStatic } from './helpers/render.ts';

const consumable = (name, id) => ({ ...structuredClone(DB.ITEMS.consumables.find((item) => item.name === name)), id });
const visibleText = (html) => html.replace(/<[^>]*>/g, '').trim();
const ariaLabels = (html) => [...html.matchAll(/aria-label="([^"]*)"/g)].map((match) => match[1]);

test('빠른 칸은 그림과 남은 개수뿐이고, 이름 · 회복량 · 칸 번호는 단추 이름이 말한다 — 소모품 전수', () => {
    for (const base of DB.ITEMS.consumables) {
        const item = { ...structuredClone(base), id: 'slotted' };
        const inventory = [item, { ...item, id: 'spare-1' }, { ...item, id: 'spare-2' }, consumable('하급 체력 물약', 'other')];
        const left = inventory.filter((entry) => entry.name === item.name).length;
        const html = renderStatic(createElement(QuickSlot, { slots: [item, null, null], gameState: GS.IDLE, inventory }));
        assert.ok(html.includes(`src="${getItemIconAssetSrc(item)}"`), `${item.name}: 아이템 그림`);
        assert.equal(visibleText(html), String(left), `${item.name}: 보이는 글은 남은 개수뿐이다`);
        const [label, ...empty] = ariaLabels(html);
        assert.ok(label.includes(item.name) && label.includes(getConsumableDescription(item, { includeTurnCost: true })), label);
        assert.ok(label.includes(`${left}개 남음`) && label.includes('칸 1'), label);
        assert.equal(empty.length, 2, '빈 칸도 이름이 있다');
        assert.ok(empty.every((name) => name.startsWith('빠른 칸')), empty.join(' / '));
    }
});

test('presentation preserves full accessible detail and Korean cure copy without raw effect tokens', () => {
    const cure = { name: '해독제', type: 'cure', effect: 'poison' };
    const detail = getConsumableDescription(cure, { includeTurnCost: true });

    assert.match(detail, /독 해제/);
    assert.doesNotMatch(detail, /poison/);
    assert.match(getConsumableDescription({ name: '분노의 물약', type: 'buff', effect: 'atk_up', val: 1.3, turn: 5 }, { includeTurnCost: true }), /전투 턴 1회/);
});
