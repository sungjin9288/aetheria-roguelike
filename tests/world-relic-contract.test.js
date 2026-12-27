// 2026-12 받침돌 유물 선택(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.3) — 넓은 지도 화면에서는 유물 제안을 지도 위 받침돌로 고른다.
// 표시만 바꾼다: 추천 · 조합 · 대가 · 받는 판정은 유물 화면(`RelicChoicePanel`)과 같은 카드 · 같은 훅이고, 바꿔 받아야 하면 그 화면이 뜬다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import RelicChoicePanel from '../src/components/RelicChoicePanel.tsx';
import WorldRelicSheet from '../src/components/world/WorldRelicSheet.tsx';
import { MSG } from '../src/data/messages.ts';
import { RELICS, RELIC_SYNERGIES } from '../src/data/relics.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { useRelicConfirm } from '../src/hooks/useRelicConfirm.ts';
import { getPrestigeUnlocks } from '../src/systems/prestigeUnlocks.ts';
import { getRelicOffer } from '../src/utils/relicOffer.ts';
import { getPedestalRelics } from '../src/utils/worldShell.ts';
import { mountHook } from './helpers/liveHook.mjs';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const byName = (name) => RELICS.find((relic) => relic.name === name);
const cardsOf = (html) => [...html.matchAll(/<button[^>]*data-testid="relic-choice-\d"[^>]*>.*?<\/button>/gsu)].map(([markup]) => markup);
// 조합마다 마지막 조각이 든 제안 — 완성 · 진행 · 시작 줄이 모두 나온다
const OFFERS = RELIC_SYNERGIES.map(({ requires }) => {
    const pieces = requires.map(byName);
    const fillers = RELICS.filter((relic) => !requires.includes(relic.name)).slice(0, 2);
    return { offer: [fillers[0], pieces.at(-1), fillers[1]], relics: pieces.slice(0, -1) };
});

test('받침돌은 제안 수만큼 서고, 앞에 선 유물의 카드는 유물 화면의 카드와 글자까지 같다 — 처음에는 추천 유물이다', () => {
    for (const { offer, relics } of OFFERS) {
        const player = makePlayerFixture({ relics });
        const sheet = renderStatic(createElement(WorldRelicSheet, { relics: offer, player, stats: null, biome: 'forest', dispatch: () => undefined }));
        const panel = renderStatic(createElement(RelicChoicePanel, { pendingRelics: offer, player, stats: null, dispatch: () => undefined }));
        const { decision } = getRelicOffer(offer, player, null);
        assert.equal(sheet.match(/data-testid="relic-pedestal-\d"/g)?.length, offer.length);
        assert.deepEqual(cardsOf(sheet), [cardsOf(panel)[decision.recommendedIndex]]);
        assert.match(sheet, new RegExp(`<button[^>]*data-testid="relic-pedestal-${decision.recommendedIndex}"[^>]*aria-pressed="true"`));
        assert.equal(sheet.match(/aria-pressed="true"/g)?.length, 1);
        for (const { value } of decision.cells) assert.ok(sheet.includes(value), value);
        assert.equal(sheet.match(/data-variant="primary"/g)?.length, 1);
        assert.ok(sheet.includes(MSG.RELIC_CHOICE_SKIP));
    }
});

test('쓰는 때: 넓은 지도 화면이고 칸이 남았을 때뿐이다 — 바꿔 받아야 하면 유물 화면이 뜬다', () => {
    const offer = RELICS.slice(0, 3);
    for (const prestigeRank of [0, 1, 2, 5]) {
        const { maxRelics } = getPrestigeUnlocks(prestigeRank);
        for (let owned = 0; owned <= maxRelics + 1; owned += 1) {
            const player = makePlayerFixture({ relics: RELICS.slice(10, 10 + owned), meta: { prestigeRank } });
            assert.equal(getPedestalRelics('field', player, offer), owned < maxRelics ? offer : null, `${prestigeRank}단계 ${owned}개`);
        }
    }
    const player = makePlayerFixture({ relics: [] });
    assert.equal(getPedestalRelics(null, player, offer), null);
    assert.equal(getPedestalRelics('town', player, offer), null);
    assert.equal(getPedestalRelics('field', player, null), null);
    assert.equal(getPedestalRelics('field', player, []), null);
});

test('받기: 짧은 빛 뒤에 지금 제안의 유물을 한 번만 받고, 그동안 다른 유물 · 넘기기를 받지 않는다', async () => {
    const offer = RELICS.slice(0, 3);
    const sent = [];
    const dispatch = (action) => sent.push(action);
    const hook = await mountHook(({ pending }) => useRelicConfirm(pending, dispatch), { pending: offer });
    try {
        await hook.run(() => hook.value().take(offer[1]));
        assert.equal(hook.value().confirmingId, offer[1].id);
        await hook.run(() => { hook.value().take(offer[2]); hook.value().decline(); });
        assert.deepEqual(sent, [], '빛나는 동안에는 아무것도 보내지 않는다');
        await new Promise((resolve) => { setTimeout(resolve, 260); });
        assert.deepEqual(sent, [{ type: AT.ADD_RELIC, payload: offer[1] }]);
        assert.equal(hook.value().confirmingId, null);

        // 제안이 바뀌면 지난 제안의 유물을 받지 않는다
        await hook.run(() => hook.value().take(offer[0]));
        await hook.render({ pending: RELICS.slice(5, 8) });
        await new Promise((resolve) => { setTimeout(resolve, 260); });
        assert.equal(sent.length, 1);
        await hook.run(() => hook.value().decline());
        assert.deepEqual(sent.at(-1), { type: AT.DECLINE_RELIC });
    } finally {
        await hook.unmount();
    }
});
