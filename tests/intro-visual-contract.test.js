import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import IntroScreen from '../src/components/IntroScreen.tsx';
import { MSG } from '../src/data/messages.ts';
import { isReturningJourney } from '../src/utils/appScreen.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const readSource = (relativePath) => readFile(path.join(ROOT, relativePath), 'utf8');

test('first journey art keeps its portrait source and optimized runtime asset', async () => {
    const sourcePath = path.join(ROOT, 'scripts/art_sources/intro/aetheria-starting-village-master.png');
    const runtimePath = path.join(ROOT, 'public/assets/intro/aetheria-starting-village.webp');
    const source = await readFile(sourcePath);
    const runtime = await stat(runtimePath);

    assert.equal(source.toString('ascii', 1, 4), 'PNG');
    assert.equal(source.readUInt32BE(16), 941);
    assert.equal(source.readUInt32BE(20), 1672);
    assert.ok(runtime.size > 100_000, 'runtime art must retain enough detail for a phone display');
    assert.ok(runtime.size < 300_000, 'runtime art must stay lightweight for first launch');
});

test('intro uses one immersive scene and keeps advanced rules optional', async () => {
    const app = await readSource('src/App.tsx');
    const intro = await readSource('src/components/IntroScreen.tsx');

    assert.match(app, /<MainLayout visualEffect=\{null\} immersive>/);
    assert.match(intro, /aetheria-starting-village\.webp/);
    assert.match(intro, /data-testid="intro-location"/);
    // 2026-10 에테르 유리 3차(shell): 첫 장소 이름은 데이터(CONSTANTS.START_LOCATION)에서 읽는다 — 렌더 결과로 확인한다.
    // 2026-10 Wave 58: 도전 규칙 선택은 계승 화면과 함께 쓰는 ChallengeModifierPicker가 그린다 — 렌더 결과로 확인한다.
    const html = renderToStaticMarkup(createElement(IntroScreen, { onStart: () => {} }));
    assert.match(html, /data-testid="intro-location"[^>]*>시작의 마을</);
    assert.match(html, /data-testid="intro-challenge-settings"/);
    assert.doesNotMatch(html, /<details[^>]*open/);
});

test('시작 화면의 머리 글 — 첫 여정과 다시 눈을 뜬 여정(한 번이라도 쓰러졌거나 계승한 뒤)이 다르다', () => {
    const render = (props) => renderToStaticMarkup(createElement(IntroScreen, { onStart: () => {}, ...props }));
    const read = (html, testId) => html.match(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`))?.[1];
    const first = [MSG.SHELL_INTRO_EYEBROW, MSG.SHELL_INTRO_LEAD];
    const returning = [MSG.SHELL_INTRO_EYEBROW_RETURNING, MSG.SHELL_INTRO_LEAD_RETURNING];
    const cases = [
        ['새 계정', {}, first],
        ['사망 0 · 계승 0', { deaths: 0, prestigeRank: 0 }, first],
        ['한 번 쓰러진 뒤', { deaths: 1, prestigeRank: 0 }, returning],
        ['쓰러지지 않고 계승한 뒤', { deaths: 0, prestigeRank: 1 }, returning],
    ];
    for (const [label, props, expected] of cases) {
        const html = render(props);
        assert.deepEqual([read(html, 'intro-eyebrow'), read(html, 'intro-lead')], expected, label);
        assert.ok(html.includes(MSG.SHELL_INTRO_TAGLINE), `${label}: 주제 한 줄은 늘 같다`);
        assert.equal(isReturningJourney(props.deaths, props.prestigeRank), expected === returning, label);
    }
});

test('시작 화면의 에테르 입자는 그림과 가림막 사이의 장식이다 — 글자 · 입력 칸보다 먼저 그린다', () => {
    const html = renderToStaticMarkup(createElement(IntroScreen, { onStart: () => {} }));
    const layer = html.match(/<div[^>]*data-testid="ambient-motes"[^>]*>/)?.[0];
    assert.ok(layer, '입자 층');
    assert.match(layer, /aria-hidden="true"/);
    assert.match(layer, /class="ae-field-motes ae-intro-motes"/, '필드 · 마을 무대와 같은 입자 층(누르기 없음 · 움직임 줄이기 규칙 공유)');
    const order = ['data-testid="intro-background"', 'data-testid="ambient-motes"', 'ae-intro-scrim', 'data-testid="intro-location"'].map((mark) => html.indexOf(mark));
    assert.ok(order.every((at) => at >= 0));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('intro root paints at full opacity immediately, only the background image fades', async () => {
    const intro = await readSource('src/components/IntroScreen.tsx');

    const rootTagMatch = intro.match(/<[A-Za-z.]+\s+data-testid="intro-screen"[\s\S]*?>/);
    assert.ok(rootTagMatch, 'intro-screen root element not found');
    assert.doesNotMatch(
        rootTagMatch[0],
        /initial=\{\{\s*opacity:\s*0/,
        'root must not start at opacity:0 — Chromium will not count paints inside it toward FCP',
    );

    const backgroundTagMatch = intro.match(/<[A-Za-z.]+\s+data-testid="intro-background"[\s\S]*?\/?>/);
    assert.ok(backgroundTagMatch, 'intro-background element not found');
    assert.match(backgroundTagMatch[0], /initial=\{\{\s*opacity:\s*0/);
    assert.match(backgroundTagMatch[0], /animate=\{\{\s*opacity:\s*1/);
});

test('performance guard keeps working after the visible terminal is removed', async () => {
    const perfGuard = await readSource('scripts/perf-guard.mjs');

    assert.match(perfGuard, /if \(!await input\.count\(\)\) \{\s*await sendGameCommand\(page, command\);\s*return;/);
    assert.match(perfGuard, /await revealTownMarket\(page\);\s*const marketButton/);
});
