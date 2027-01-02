/**
 * 2026-12 글 흔적 걷어내기 V7 — 기록 탭의 그림.
 * 임무 카드는 목표의 그림(몬스터면 초상, 지역이면 지역 그림)을 든다. 그림이 없는 목표(횟수 · 골드 · 제작)는 그리지 않는다.
 * 유해 카드는 그 지역의 큰 그림(V4) 띠를 든다 — 가린 이름(길 잃은 여행)이면 없다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderStatic, makePlayerFixture } from './helpers/render.ts';
import { DB } from '../src/data/db.ts';
import { QUESTS } from '../src/data/quests.ts';
import { getQuestVisual } from '../src/utils/questVisual.ts';
import { getMonsterVisual } from '../src/utils/monsterVisuals.ts';
import { getStillSrc } from '../src/utils/spriteArt.ts';
import QuestTargetThumb from '../src/components/tabs/QuestTargetThumb.tsx';
import GravePanel from '../src/components/GravePanel.tsx';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('모든 임무의 목표 그림은 실제 파일이다 — 몬스터 목표는 그 종의 초상이다', () => {
    let monster = 0;
    let region = 0;
    for (const quest of QUESTS) {
        const visual = getQuestVisual(quest);
        if (quest.target && Object.hasOwn(DB.MONSTERS, quest.target)) {
            assert.equal(visual?.kind, 'monster', `${quest.id} ${quest.target}`);
            assert.equal(visual.src, getStillSrc('monster', getMonsterVisual(quest.target).src));
            monster += 1;
        } else if (visual) {
            assert.equal(visual.kind, 'region', `${quest.id}`);
            region += 1;
        }
        if (visual) assert.ok(existsSync(path.join(root, 'public', visual.src)), `${quest.id} ${visual.src}`);
    }
    assert.ok(monster > 100, `몬스터 목표 ${monster}`);
    assert.ok(region > 0, `지역 목표 ${region}`);
    assert.equal(getQuestVisual({ target: undefined }), null);
    assert.equal(getQuestVisual({ target: '골드' }), null);
});

test('임무 그림은 장식이고 목표가 없으면 그리지 않는다', () => {
    const quest = QUESTS.find((entry) => entry.target && Object.hasOwn(DB.MONSTERS, entry.target));
    const html = renderStatic(createElement(QuestTargetThumb, { quest }));
    assert.match(html, /data-testid="quest-target-thumb"[^>]*data-quest-visual="monster"/);
    assert.match(html, /aria-hidden="true"/);
    assert.equal(renderStatic(createElement(QuestTargetThumb, { quest: { target: undefined } })), '');
});

test('유해 카드는 그 지역의 큰 그림 띠를 든다 — 길 잃은 여행이면 없다', () => {
    const grave = [{ loc: '수정 동굴', gold: 40, items: [], timestamp: 2, level: 6 }];
    const html = renderStatic(createElement(GravePanel, { player: makePlayerFixture({ loc: '시작의 마을' }), grave, actions: {} }));
    assert.match(html, /data-testid="grave-region-art"[^>]*data-scene-key="crystal-cave"/);
    assert.match(html, /src="\/assets\/scenes\/region\/crystal-cave\.webp"/);
    const blind = renderStatic(createElement(GravePanel, {
        player: makePlayerFixture({ loc: '시작의 마을', challengeModifiers: ['blindMap'] }), grave, actions: {},
    }));
    assert.ok(!blind.includes('grave-region-art'));
});
