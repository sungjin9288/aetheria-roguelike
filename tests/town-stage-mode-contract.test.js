import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { DB } from '../src/data/db.ts';
import { MSG } from '../src/data/messages.ts';
import { GS } from '../src/reducers/gameStates.ts';
import TownStage from '../src/components/town/TownStage.tsx';
import {
    isTownStageMode,
    READ_FIRST_LOG_TYPES,
    selectTownStoryLines,
    TOWN_STORY_CARD_MAX_LINES,
} from '../src/utils/fieldStage.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

/**
 * 마을 무대(2026-11) + 마을 이야기 카드(2026-12 글 흔적 걷어내기 V3).
 * 안전지대의 대기 화면은 언제나 무대(마을 그림 · 주인공 · 시설 배지)다 — 이야기 · 사건 줄이 와도 비켜서지 않는다.
 * 그 묶음은 무대 위 이야기 카드가 보이고, 닫거나 다음 행동의 줄이 오면 그림 창 · 주인공이 돌아온다.
 * 비켜서던 동안(통합 수용 9차 ~ 2026-12) 임무를 받을 때마다 마을이 글 화면으로 바뀌었다.
 */

const SAFE_LOCS = Object.entries(DB.MAPS).filter(([, map]) => map.type === 'safe').map(([loc]) => loc);
const FIELD_LOC = Object.entries(DB.MAPS).find(([, map]) => map.type !== 'safe')?.[0];
let serial = 0;
const log = (type, text = '기록') => ({ id: `${type}-${(serial += 1)}`, type, text });

test('안전지대 대기 화면은 언제나 무대를 세운다 — 마지막 줄이 이야기 · 사건이어도', () => {
    assert.ok(SAFE_LOCS.length > 1, '안전지대가 여럿이다');
    for (const loc of SAFE_LOCS) {
        assert.equal(isTownStageMode({ loc }, GS.IDLE), true, `${loc}`);
    }
});

test('대기가 아니거나 안전지대가 아니면 마을 무대가 아니다', () => {
    const loc = SAFE_LOCS[0];
    for (const mode of Object.values(GS)) {
        if (mode === GS.IDLE) continue;
        assert.equal(isTownStageMode({ loc }, mode), false, `${loc}: ${mode}`);
    }
    assert.ok(FIELD_LOC);
    assert.equal(isTownStageMode({ loc: FIELD_LOC }, GS.IDLE), false, '사냥 지역');
    assert.equal(isTownStageMode(null, GS.IDLE), false, '플레이어 없음');
});

test('이야기 카드 줄은 기록 끝에 이어진 이야기 · 사건 묶음이다 — 기록 창 묶음 맞춤과 같은 종류 목록', () => {
    assert.deepEqual([...READ_FIRST_LOG_TYPES].sort(), ['event', 'story']);
    assert.deepEqual(selectTownStoryLines([]), []);
    const system = log('system');
    const clue = log('event', '단서');
    const body = log('story', '본문');
    assert.deepEqual(selectTownStoryLines([log('story'), system, clue, body]), [clue, body], '앞 행동의 줄에서 끊긴다');
    assert.deepEqual(selectTownStoryLines([clue, body, log('system')]), [], '다음 행동의 줄이 오면 카드가 없다');
    const many = Array.from({ length: TOWN_STORY_CARD_MAX_LINES + 2 }, (_, i) => log('story', `줄${i}`));
    assert.deepEqual(selectTownStoryLines(many), many.slice(-TOWN_STORY_CARD_MAX_LINES), '최대 줄 수 · 오래된 것부터');
});

test('[렌더] 이야기 줄이 오면 무대 위에 카드가 뜨고 그림 창 대신 카드가 그 자리를 쓴다 — 닫은 카드는 다시 뜨지 않는다', () => {
    const player = makePlayerFixture({ loc: '시작의 마을' });
    const clue = log('event', '고요한 숲을 더 돌아다니면');
    const body = log('story', '마법전쟁이 남긴 변이');
    const open = renderStatic(createElement(TownStage, { player, logs: [log('system'), clue, body] }));
    assert.match(open, /data-town-story="open"/u);
    assert.match(open, /data-testid="town-story-card"/u);
    assert.ok(open.includes(clue.text) && open.includes(body.text));
    assert.ok(open.indexOf(clue.text) < open.indexOf(body.text), '오래된 줄부터');
    assert.ok(open.includes(`aria-label="${MSG.TOWN_STORY_CARD_CLOSE_ARIA}"`));
    assert.doesNotMatch(open, /text-\[(?:[0-9]|10)px\]/u, '11px 하한');

    const closed = renderStatic(createElement(TownStage, { player, logs: [clue, body], dismissedStoryId: body.id }));
    assert.doesNotMatch(closed, /town-story-card/u);
    assert.doesNotMatch(closed, /data-town-story=/u);

    const after = renderStatic(createElement(TownStage, { player, logs: [clue, body, log('system')] }));
    assert.doesNotMatch(after, /town-story-card/u, '다음 행동의 줄');
});
