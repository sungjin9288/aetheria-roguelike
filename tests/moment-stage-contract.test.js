/**
 * 2026-12 글 흔적 걷어내기 V6 — 사망 · 계승 · 원정 정리의 무대.
 * 지역 큰 그림(V4) 위에 주인공과 상대를 세운다. 쓰러뜨린 적은 종(baseName)으로 찾는다 —
 * 표시 이름 "…의 망령"으로 찾으면 묘비 주인 이름에 든 다른 몬스터 그림이 나온다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderStatic, makePlayerFixture } from './helpers/render.ts';
import RunSummaryCard from '../src/components/RunSummaryCard.tsx';
import AscensionScreen from '../src/components/AscensionScreen.tsx';
import { DeathBeat } from '../src/components/app/DeathScreen.tsx';
import { getMonsterVisual } from '../src/utils/monsterVisuals.ts';
import { getStillSrc } from '../src/utils/spriteArt.ts';
import { getAvatarSpriteCandidates } from '../src/utils/avatarSpriteCandidates.ts';
import { buildRunSummary } from '../src/utils/gameUtils.ts';
import { MSG } from '../src/data/messages.ts';

const monsterStill = (name) => getStillSrc('monster', getMonsterVisual(name).src);

const tagOf = (html, testId) => {
    const at = html.indexOf(`data-testid="${testId}"`);
    if (at < 0) return '';
    const start = html.lastIndexOf('<', at);
    const end = html.indexOf('</figure>', at);
    return html.slice(start, end);
};

const summary = (overrides = {}) => ({
    level: 17, job: '전사', loc: '수정 동굴', kills: 42, bossKills: 1, relicsFound: 3, totalGold: 2_400,
    prestigeRank: 0, activeTitle: null, primaryBuild: '균형', difficultyLabel: '보통', recentWinRate: 70,
    escapes: 0, discoveries: 2, maxKillStreak: 4, signaturesAcquired: 0, signatureNames: [], runTrackingComplete: true,
    killer: { name: '고블린', hpPercent: 38, baseName: '고블린' }, essenceGained: 1_240, previousBestLevel: 21,
    ...overrides,
});

test('사망 화면 무대: 쓰러진 자리 그림 · 쓰러진 주인공(그 직업) · 쓰러뜨린 적(종으로 찾은 그림)', () => {
    const stage = tagOf(renderStatic(createElement(RunSummaryCard, { runSummary: summary(), onRestart: () => {} })), 'run-summary-stage');
    assert.match(stage, /data-scene-key="crystal-cave"/);
    assert.match(stage, /data-fallen="hero"/);
    assert.ok(stage.includes(`src="${getStillSrc('stance', getAvatarSpriteCandidates({ job: '전사' })[0])}"`), '주인공은 상대를 겨눈 그 직업의 그림');
    assert.ok(stage.includes(`src="${monsterStill('고블린')}"`), '쓰러뜨린 적');
    assert.match(stage, /data-figure="hero" data-figure-fallen="true"/);

    // 망령: 표시 이름에 다른 몬스터 이름이 들어 있어도 종으로 찾는다.
    const wraith = tagOf(renderStatic(createElement(RunSummaryCard, {
        runSummary: summary({ killer: { name: '마왕의 망령', hpPercent: 10, baseName: '고블린' } }), onRestart: () => {},
    })), 'run-summary-stage');
    assert.ok(wraith.includes(monsterStill('고블린')));
    assert.ok(!wraith.includes(monsterStill('마왕')));

    // 쓰러뜨린 적이 없으면 주인공만, 가린 위치(길 잃은 여행)면 무대가 없다.
    const noKiller = tagOf(renderStatic(createElement(RunSummaryCard, { runSummary: summary({ killer: null }), onRestart: () => {} })), 'run-summary-stage');
    assert.ok(noKiller.includes('data-figure="hero"') && !noKiller.includes('data-figure="foe"'));
    const blind = renderStatic(createElement(RunSummaryCard, { runSummary: summary({ loc: '???' }), onRestart: () => {} }));
    assert.ok(!blind.includes('run-summary-stage'));
});

// 2026-12 화면 정리 C: 상대는 이미 그림에 서 있다 — 이름 · 남은 생명은 아래 칸이 아니라 무대 위 막대다.
test('사망 화면의 상대 이름 · 남은 생명은 무대 위 막대 하나다 — 그림을 가린 자리에서는 막대만 남는다', () => {
    const render = (overrides) => renderStatic(createElement(RunSummaryCard, { runSummary: summary(overrides), onRestart: () => {} }));
    const plateText = (html) => {
        const at = html.indexOf('data-testid="run-summary-killed-by"');
        assert.ok(at > 0, '막대');
        return html.slice(html.lastIndexOf('<section', at), html.indexOf('</section>', at));
    };
    const shown = render({});
    const plate = plateText(shown);
    assert.ok(plate.includes('고블린') && plate.includes(MSG.RUN_SUMMARY_KILLER_HP(38)));
    assert.ok(plate.includes(`aria-label="${MSG.RUN_SUMMARY_KILLED_BY_LABEL}"`), '무엇의 이름인지는 읽기 이름이 말한다');
    assert.match(plate, /role="meter"[^>]*aria-valuenow="38"|aria-valuenow="38"[^>]*role="meter"/u);
    assert.doesNotMatch(plate, /\btruncate\b|line-clamp/u, '긴 이름은 줄을 넘긴다');
    // 같은 상대를 화면 글로 두 번 말하지 않는다.
    assert.equal(shown.replace(/<[^>]*>/gu, '|').split('고블린').length - 1, 1);
    assert.ok(shown.indexOf('ae-moment-stage-frame') < shown.indexOf('run-summary-killed-by'), '무대 틀 안이다');

    const blind = render({ loc: '???' });
    assert.ok(!blind.includes('run-summary-stage') && plateText(blind).includes('고블린'), '위치를 가려도 상대 정보는 남는다');
    // 남은 생명을 모르면 막대를 지어내지 않고, 상대가 없으면 칸이 없다.
    const unknown = plateText(render({ killer: { name: '고블린', hpPercent: null, baseName: '고블린' } }));
    assert.ok(unknown.includes('고블린') && !unknown.includes('role="meter"'));
    assert.ok(!render({ killer: null }).includes('run-summary-killed-by'));
});

test('사망 순간(DeathBeat)도 같은 무대를 그린다 — 무대는 따로 받는 청크다', async () => {
    const element = createElement(DeathBeat, {
        killerName: '정예 고블린', location: '수정 동굴', heroJob: '전사', killerSpecies: '고블린', onDone: () => {},
    });
    // 첫 렌더는 무대 청크를 받기 시작한다(사망 화면은 첫 화면 청크라 무대를 lazy로 둔다 — boot-chunk 계약).
    renderStatic(element);
    await import('../src/components/moments/MomentStage.tsx');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const html = renderStatic(element);
    const stage = tagOf(html, 'death-beat-stage');
    assert.match(stage, /data-fallen="hero"/);
    assert.ok(stage.includes(monsterStill('고블린')));
});

test('사망 기록은 쓰러뜨린 적의 종을 남긴다 — 세이브 봉투 밖(사망 화면 상태)이다', () => {
    const player = makePlayerFixture({ loc: '수정 동굴', job: '전사' });
    const run = buildRunSummary(player, '수정 동굴', { enemy: { name: '정예 고블린', baseName: '고블린', hp: 4, maxHp: 10 } });
    assert.deepEqual(run.killer, { name: '정예 고블린', hpPercent: 40, baseName: '고블린' });
    const legacy = buildRunSummary(player, '수정 동굴', { enemy: { name: '고블린', hp: 4, maxHp: 10 } });
    assert.deepEqual(legacy.killer, { name: '고블린', hpPercent: 40 });
});

test('계승 화면 무대: 마왕성 그림 · 선 주인공 · 쓰러진 마왕, 가린 위치면 없다', () => {
    const player = makePlayerFixture({ loc: '마왕성', job: '나이트' });
    const stage = tagOf(renderStatic(createElement(AscensionScreen, { player })), 'ascension-stage');
    assert.match(stage, /data-scene-key="demon-king-castle"/);
    assert.match(stage, /data-fallen="foe"/);
    assert.ok(stage.includes(monsterStill('마왕')));
    assert.match(stage, /data-figure="foe"[^>]*data-figure-fallen="true"/);
    const blind = makePlayerFixture({ loc: '마왕성', job: '나이트', challengeModifiers: ['blindMap'] });
    assert.ok(!renderStatic(createElement(AscensionScreen, { player: blind })).includes('ascension-stage'));
});
