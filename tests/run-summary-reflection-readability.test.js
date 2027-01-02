import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getRunSummaryAnalysis, getRunSummaryReflectionStrip } from '../src/utils/outcomeAnalysis.js';
import { MSG } from '../src/data/messages.ts';
import { buildRunSummary } from '../src/utils/gameUtils.ts';
import { createElement } from 'react';
import RunSummaryCard from '../src/components/RunSummaryCard.tsx';
import { makePlayerFixture, renderStatic, sliceElementByTestId } from './helpers/render.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

const buildReflection = (summary) => {
    const analysis = getRunSummaryAnalysis(summary);
    return getRunSummaryReflectionStrip(summary, analysis);
};

test('run summary reflection: high escapes produce a pressure recovery lesson', () => {
    const reflection = buildReflection({
        level: 18,
        kills: 120,
        bossKills: 0,
        relicsFound: 4,
        totalGold: 4200,
        escapes: 12,
        discoveries: 8,
        maxKillStreak: 4,
        primaryBuild: '균형형 성장',
        difficultyLabel: '열세',
        recentWinRate: 42,
    });

    assert.equal(reflection.tone, 'pressure');
    // 2026-12 화면 정리 C: 세 칸('결과' · '배운 점' · '다음 여정')이 두 줄이 됐다 — 판정은 값만 내고 문장은 MSG가 짓는다.
    assert.deepEqual(Object.keys(reflection).sort(), ['cause', 'lesson', 'next', 'tone']);
    assert.equal(reflection.cause, MSG.RUN_REFLECTION.escapes.cause);
    assert.equal(reflection.cause, '도주가 잦았음');
    assert.match(reflection.next, /회복|장비/);
});

test('run summary reflection: boss progress and strong run signals become breakthrough', () => {
    const reflection = buildReflection({
        level: 17,
        kills: 142,
        bossKills: 3,
        relicsFound: 5,
        totalGold: 1842,
        escapes: 2,
        discoveries: 16,
        maxKillStreak: 12,
        primaryBuild: '치명 MP',
        difficultyLabel: '열세',
        recentWinRate: 42,
    });

    assert.equal(reflection.tone, 'breakthrough');
    assert.equal(reflection.cause, MSG.RUN_REFLECTION.breakthrough.causeBoss);
    assert.equal(reflection.cause, '보스 구간에 닿음');
    assert.match(reflection.lesson, /성장|연속 처치|경로/);
});

// 2026-12 화면 정리 C(소유자 iPhone 사용기): 일반 몬스터에게 죽어도 레벨 12 이상 · 보스 처치 0이면 '보스 앞에서 멈춤'이라 말했다.
//   보스를 말하는 문장은 실제로 쓰러뜨린 상대가 보스일 때만이다.
const diedTo = (enemy, overrides = {}) => ({
    ...buildRunSummary(makePlayerFixture({ level: 16, loc: '고요한 숲' }), '고요한 숲', { enemy }),
    level: 16, kills: 120, bossKills: 0, relicsFound: 4, totalGold: 4200, escapes: 0, discoveries: 3, maxKillStreak: 5,
    ...overrides,
});
const spokenText = (summary) => {
    const analysis = getRunSummaryAnalysis(summary);
    const strip = getRunSummaryReflectionStrip(summary, analysis);
    return [analysis.headline, ...analysis.focus, strip.cause, strip.lesson, strip.next].join(' / ');
};

test('일반 몬스터에게 쓰러진 여정은 보스 앞에서 멈췄다고 말하지 않는다 — 보스에게 쓰러졌을 때만 말한다', () => {
    const slime = { name: '초록슬라임', baseName: '초록슬라임', hp: 40, maxHp: 100, isBoss: false };
    const boss = { name: '화염의 군주', baseName: '화염의 군주', hp: 40, maxHp: 100, isBoss: true };
    for (const level of [12, 16, 25, 40]) {
        const spoken = spokenText(diedTo(slime, { level }));
        assert.ok(!spoken.includes(MSG.RUN_REFLECTION.bossGate.cause), `레벨 ${level} · 일반 몬스터: ${spoken}`);
        assert.doesNotMatch(spoken, /보스/u, `레벨 ${level} · 보스를 만난 적 없는 여정에 보스를 말하지 않는다: ${spoken}`);
        assert.ok(spokenText(diedTo(boss, { level })).includes(MSG.RUN_REFLECTION.bossGate.cause), `레벨 ${level} · 보스에게 쓰러졌다`);
    }
    // 정예 · 상대를 모르는 기록(전투가 아닌 종료 · 이전 요약)도 보스라 말하지 않는다.
    assert.doesNotMatch(spokenText(diedTo({ ...slime, name: '정예 초록슬라임', isElite: true })), /보스/u);
    assert.doesNotMatch(spokenText(diedTo(null)), /보스/u);
});

test('쓰러뜨린 상대가 보스인지는 사망 기록이 그 순간의 적에서 남긴다', () => {
    assert.equal(diedTo({ name: '화염의 군주', baseName: '화염의 군주', hp: 1, maxHp: 9, isBoss: true }).killer.isBoss, true);
    assert.equal(diedTo({ name: '초록슬라임', baseName: '초록슬라임', hp: 1, maxHp: 9 }).killer.isBoss, undefined);
});

test('사망 화면은 돌아보기 두 줄을 이름표 없이 그리고, 공유 · 새 여정 단추는 그대로다', () => {
    const summary = diedTo({ name: '화염의 군주', baseName: '화염의 군주', hp: 40, maxHp: 100, isBoss: true });
    const reflection = buildReflection(summary);
    const html = renderStatic(createElement(RunSummaryCard, { runSummary: summary, onRestart: () => {} }));
    const strip = sliceElementByTestId(html, 'run-summary-reflection-strip');
    const lines = strip.match(/<p\b[^>]*>[\s\S]*?<\/p>/gu) || [];
    assert.deepEqual(lines.map((line) => line.replace(/<[^>]*>/gu, '')), [
        MSG.RUN_REFLECTION_LINE(reflection.cause, reflection.lesson),
        MSG.RUN_REFLECTION_NEXT(reflection.next),
    ]);
    assert.equal(MSG.RUN_REFLECTION_NEXT('x'), '다음 여정 · x');
    for (const line of lines) {
        assert.match(line, /break-keep/u);
        assert.doesNotMatch(line, /\btruncate\b|line-clamp/u);
    }
    assert.ok(html.includes(`data-run-tone="${reflection.tone}"`));
    assert.ok(html.includes(`aria-label="${MSG.RUN_SUMMARY_REFLECTION_ARIA}"`), '구역의 읽기 이름');
    assert.doesNotMatch(html.replace(/<[^>]*>/gu, '|'), /배운 점|\|결과\||다음 여정 추천/u);
    // 통합 수용 6차(원장 §144): 한 판의 이름은 '여정'이다 — 대화상자 이름 · 종료 줄은 MSG가 소유한다.
    assert.equal(MSG.RUN_SUMMARY_EYEBROW, '이번 여정 기록');
    assert.ok(html.includes(`aria-label="${MSG.RUN_SUMMARY_EYEBROW}"`));
    assert.equal(MSG.RUN_SUMMARY_ENDED_AT('북부 요새'), '북부 요새에서 여정 종료');
    assert.ok(html.includes(MSG.RUN_SUMMARY_ENDED_AT(summary.loc)));
    assert.doesNotMatch(html, /Memorial Ledger|Run Ended|Prestige/);
    // 긴 카드는 화면 안에서 스크롤하고 단추는 발치에 남는다.
    assert.ok(html.includes('max-h-[calc(100svh-1rem)]') && html.includes('overflow-y-auto'));
    assert.ok(html.includes('data-testid="run-summary-share"') && html.includes('data-testid="run-summary-restart"'));
});

test('0인 수치는 칸을 만들지 않고, 자세한 기록은 접혀 있되 글은 모두 들어 있다', () => {
    const render = (overrides) => renderStatic(createElement(RunSummaryCard, { runSummary: { ...diedTo(null), ...overrides }, onRestart: () => {} }));
    const ids = ['kills', 'bosses', 'relics', 'gold', 'streak', 'discovery', 'escape'];
    const shownIds = (html) => ids.filter((id) => html.includes(`data-testid="run-summary-${id}"`));
    const none = { kills: 0, bossKills: 0, relicsFound: 0, totalGold: 0, maxKillStreak: 0, discoveries: 0, escapes: 0 };
    assert.deepEqual(shownIds(render(none)), []);
    assert.ok(!render(none).includes('run-summary-stats'), '모두 0이면 묶음도 없다');
    assert.deepEqual(shownIds(render({ ...none, kills: 3 })), ['kills']);
    assert.deepEqual(shownIds(render({ kills: 3, bossKills: 1, relicsFound: 2, totalGold: 40, maxKillStreak: 2, discoveries: 1, escapes: 1 })), ids);

    const html = render({});
    const analysis = getRunSummaryAnalysis(diedTo(null));
    const details = sliceElementByTestId(html, 'run-summary-details');
    assert.match(html, /<details[^>]*data-testid="run-summary-details"/u);
    assert.doesNotMatch(html.match(/<details[^>]*data-testid="run-summary-details"[^>]*>/u)[0], /\bopen\b/u);
    for (const text of [MSG.RUN_SUMMARY_DETAILS_LABEL, analysis.headline, analysis.focus[0], ...analysis.notes]) {
        assert.ok(details.includes(text), text);
    }
});

test('smoke coverage captures deterministic run summary reflection output', async () => {
    const smoke = await readSrc('scripts/smoke-gameplay.mjs');
    const testApi = await readSrc('src/hooks/useGameTestApi.ts');

    assert.match(smoke, /verifyRunSummaryReflectionStrip/);
    assert.match(smoke, /run-summary-reflection-strip/);
    assert.match(smoke, /02f-run-summary-reflection-strip/);
    assert.match(smoke, /injectRunSummary/);
    assert.match(smoke, /data-run-tone/);
    assert.match(testApi, /maxKillStreak:\s*12/);
    assert.match(testApi, /discoveries:\s*16/);
});

test('run summary reflection styling participates in high readability mode', async () => {
    const css = await readSrc('src/index.css');

    // 화면이 붙이는 클래스가 `ae-moment-advice`다 — 옛 클래스(`aether-run-reflection-*`)의 규칙은 아무 요소에도 닿지 않아 지웠다.
    for (const tone of ['pressure', 'growth', 'breakthrough']) {
        assert.match(css, new RegExp(`\\.ae-moment-advice\\[data-run-tone="${tone}"\\]`, 'u'));
    }
    assert.match(css, /\[data-readability-mode="high"\] :is\([^)]*\.ae-moment-advice[^)]*\) \{\s*--ae-tint: transparent;/);
    assert.doesNotMatch(css, /aether-run-reflection/);
});
