/**
 * 앱인토스 소개 초안(docs/store/APPS_IN_TOSS_LISTING_DRAFT.md)의 숫자는 지금 데이터에서 다시 센 값이다
 * (완성도 로드맵 단계 0-4 · R5). 초안을 손으로 고치거나 데이터가 바뀌면 이 계약이 어긋난 숫자를 짚는다.
 *
 * - 셈은 게임이 쓰는 원천을 그대로 읽는다: 지역 · 몬스터 · 임무 · 직업 · 전설 각인은 도달 비용 리포트의
 *   catalog(`content-reachability` 계약과 같은 셈), 보스는 몬스터 데이터의 `isBoss`, 본편 장은 `MAIN_STORY_QUEST_IDS`.
 * - 소개 문구(§2의 인용 줄)의 모든 숫자는 아래 표의 값 중 하나여야 한다 — 근거 없는 새 숫자를 넣으면 붉다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createElement } from 'react';

import { DB } from '../src/data/db.ts';
import { BOSS_MONSTERS } from '../src/data/monsters.ts';
import { RELICS, RELIC_SYNERGIES } from '../src/data/relics.ts';
import { MAIN_STORY_QUEST_IDS } from '../src/data/storyChapters.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { BALANCE } from '../src/data/constants.ts';
import {
    STRUCTURED_FALLBACK_TRANSACTIONS,
    STRUCTURED_FALLBACK_HIDDEN_EVENTS,
} from '../src/data/structuredFallbackEvents.ts';
import { buildContentReachabilityReport } from '../src/systems/contentReachability.ts';
import IntroScreen from '../src/components/IntroScreen.tsx';
import { renderStatic } from './helpers/render.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LISTING = path.join(ROOT, 'docs/store/APPS_IN_TOSS_LISTING_DRAFT.md');

const countOf = (collection) => (Array.isArray(collection) ? collection.length : Object.keys(collection).length);

const counts = () => {
    const { catalog } = buildContentReachabilityReport();
    return {
        jobs: catalog.jobs,
        maps: catalog.maps,
        monsters: catalog.monsters,
        bosses: BOSS_MONSTERS.length,
        relics: RELICS.length,
        synergies: RELIC_SYNERGIES.length,
        quests: catalog.quests,
        achievements: DB.ACHIEVEMENTS.length,
        chapters: MAIN_STORY_QUEST_IDS.size,
        chains: countOf(EVENT_CHAINS),
        signatures: catalog.signatures,
        fieldRegions: BALANCE.FIELD_MAP_REGIONS.length,
    };
};

const readListing = () => readFile(LISTING, 'utf8');

test('소개 초안의 수치 기준 줄은 지금 데이터에서 다시 센 값이다', async () => {
    const c = counts();
    const doc = await readListing();
    const line = `직업 ${c.jobs} · 지역 ${c.maps} · 몬스터 ${c.monsters}(보스 ${c.bosses}) · 유물 ${c.relics} · 조합 ${c.synergies}`
        + ` · 임무 ${c.quests} · 업적 ${c.achievements} · 본편 ${c.chapters}장 · 이야기 ${c.chains} · 전설 각인 ${c.signatures}`;
    assert.ok(doc.includes(line), `수치 기준 줄이 데이터와 다르다 — 기대: ${line}`);
});

test('소개 문구의 숫자는 데이터와 같다', async () => {
    const c = counts();
    const doc = await readListing();
    const fragments = [
        `${c.jobs}개 직업, ${c.maps}개 지역`,
        `유물 ${c.relics}종과 조합 ${c.synergies}가지`,
        `갈라지는 ${c.jobs}개 직업`,
        `본편 ${c.chapters}장과 이야기 ${c.chains}개`,
        `임무 ${c.quests}개 · 업적 ${c.achievements}개 · 전설 각인 ${c.signatures}개`,
        `${c.maps}개 지역, 몬스터 ${c.monsters}종(보스 ${c.bosses}종)`,
        `사냥 지역 ${c.fieldRegions}곳`,
    ];
    for (const fragment of fragments) {
        assert.ok(doc.includes(fragment), `소개 초안에 "${fragment}"가 없다 — 문구나 데이터가 바뀌었다`);
    }
});

test('소개 문구(§2 인용 줄 · 한 줄 소개)에는 근거 없는 숫자가 없다', async () => {
    const c = counts();
    const allowed = new Set(Object.values(c).map(String));
    const doc = await readListing();
    const section = doc.slice(doc.indexOf('## 2. 소개 문구 초안'), doc.indexOf('## 3.'));
    const copyLines = section.split('\n').filter((line) => line.startsWith('>') || /^\d+\. /.test(line));
    assert.ok(copyLines.length > 5, '소개 문구 줄을 찾지 못했다 — 초안 구조가 바뀌었다');
    const stray = copyLines.flatMap((line) => {
        // 번호 목록의 번호 · 편집 메모의 결정 날짜는 수치가 아니다.
        const body = line.replace(/^\d+\. /, '').replace(/\d{4}-\d{2}-\d{2}/g, '');
        return [...body.matchAll(/\d+/g)].map((match) => match[0]).filter((value) => !allowed.has(value))
            .map((value) => `${value} — ${line}`);
    });
    assert.deepEqual(stray, [], '소개 문구의 숫자는 데이터에서 센 값이어야 한다');
});

test('등급 신청 참고의 이름 길이 · 도박 이벤트 수는 실제 화면 · 데이터와 같다', async () => {
    const doc = await readListing();
    const html = renderStatic(createElement(IntroScreen, {}));
    const maxLength = Number(/data-testid="intro-name-input"[^>]*maxLength="(\d+)"|maxLength="(\d+)"[^>]*data-testid="intro-name-input"/i
        .exec(html)?.slice(1).find(Boolean));
    assert.equal(maxLength, BALANCE.DIMENSION_GRAVE_NAME_MAX, '이름 입력 상한과 묘비 표시 상한이 같아야 한다');
    assert.ok(doc.includes(`캐릭터 이름(${maxLength}자)`), `등급 신청 참고의 이름 길이가 ${maxLength}자가 아니다`);

    // 게임 골드를 걸고 확률로 정해지는 이벤트: 확률 거래(`chance`)와 숨은 칸 카드 트릭.
    const wagers = [
        ...STRUCTURED_FALLBACK_TRANSACTIONS.filter((tx) => tx.chance).map((tx) => tx.id),
        ...STRUCTURED_FALLBACK_HIDDEN_EVENTS.filter((event) => event.id === 'fallback:three-card-trick:v1').map((event) => event.id),
    ];
    assert.deepEqual(wagers.toSorted(), [
        'fallback:destiny-dice-wager:v1',
        'fallback:suspicious-merchant-wager:v1',
        'fallback:three-card-trick:v1',
    ]);
    assert.ok(doc.includes(`도박 이벤트 ${wagers.length}종`), `등급 신청 참고의 도박 이벤트 수가 ${wagers.length}종이 아니다`);
});
