import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.js';
import { DB } from '../src/data/db.js';
import { isSignatureItem } from '../src/data/signatureItems.js';
import { getGravePrayerReward } from '../src/systems/gravePrayer.js';
import { buildDimensionGraveEvent, toDimensionGraveCandidate } from '../src/utils/dimensionGrave.js';
import { getEventChoicePreview } from '../src/utils/eventPresentation.js';
import { makePlayerFixture } from './helpers/render.ts';

/**
 * 전설 각인 유품이 든 묘비 — 카드는 이름을 말하지 않는다(2026-12-30: 받는 것은 기도의 추첨이 정하므로 유품을 약속하지 않고,
 * 얻는 방법은 얻은 뒤에만 보인다는 규칙과도 맞는다). 실제로 받는 길은 고급 장비 묶음 하나다.
 */

const SIGNATURE = [...DB.ITEMS.weapons, ...DB.ITEMS.armors].find((item) => isSignatureItem(item));
const refFor = (uid) => ({ uid, playerName: '방랑자', level: 30, place: null, itemName: SIGNATURE.name });

test('카드 · 미리보기는 전설 각인 유품의 이름을 말하지 않는다', () => {
    const event = buildDimensionGraveEvent(refFor('other'));
    for (const text of [event.desc, ...event.choices, getEventChoicePreview(event, 0).text]) assert.ok(!text.includes(SIGNATURE.name), text);
});

test('전설 각인 유품은 고급 장비 묶음에서만, 쓸 수 있는 직업 · 레벨일 때만 나온다', () => {
    const job = SIGNATURE.jobs?.[0] ?? '전사';
    const tally = (player) => {
        const tiers = new Set();
        let rolls = 0;
        for (let i = 0; i < 4_000; i += 1) {
            const reward = getGravePrayerReward(player, refFor(`g${i}`));
            if (reward.items.includes(SIGNATURE.name)) { tiers.add(reward.tier); rolls += 1; }
        }
        return { tiers: [...tiers], rate: rolls / 4_000 };
    };
    const strong = tally(makePlayerFixture({ level: 80, job, loc: '고요한 숲' }));
    assert.deepEqual(strong.tiers, ['fineGear']);
    assert.ok(strong.rate < BALANCE.DIMENSION_GRAVE_PRAYER_CHANCES.fineGear * 2, `${strong.rate}`);
    assert.deepEqual(tally(makePlayerFixture({ level: 1, job, loc: '고요한 숲' })).tiers, []);
});

test('묘비 문서의 전설 각인 사본도 후보 유품으로 남는다 — 바탕 이름으로', () => {
    const candidate = toDimensionGraveCandidate({ uid: 'other', playerName: '방랑자', items: [{ ...SIGNATURE, id: 'copy', val: 1e9 }] });
    assert.deepEqual(candidate.itemNames, [SIGNATURE.name]);
});
