import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createElement } from 'react';

import EnemyStatus from '../src/components/combat/EnemyStatus.tsx';
import { renderStatic, sliceElementByTestId } from './helpers/render.ts';

// 2026-12 전투 무대 옆 시점(컨셉 D, 원장 §205) — 휴대폰 전투 무대에서 주인공이 왼쪽, 적이 오른쪽에 마주 선다. 표시만이다.

const enemy = (overrides = {}) => ({
    name: '정예 숲의 정령', baseName: '숲의 정령', hp: 80, maxHp: 134, atk: 12, def: 2, level: 2, exp: 10, gold: 10,
    isElite: true, ...overrides,
});
const HERO = { src: '/assets/avatars/canonical/warrior-male.png', hit: false };
const stage = (props = {}) => renderStatic(createElement(EnemyStatus, { enemy: enemy(), layout: 'stage', ...props }));
const openingTag = (html, testId) => html.match(new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';

test('[무대] 주인공을 넘기면 무대 왼쪽에 서고, 적 초상 · 피해 숫자는 오른쪽 칸에 있다', () => {
    const html = stage({ hero: HERO });
    const arena = sliceElementByTestId(html, 'combat-stage-arena');
    assert.match(openingTag(html, 'combat-stage-arena'), /has-hero/);
    const heroAt = arena.indexOf('data-testid="combat-stage-hero"');
    const foeAt = arena.indexOf('class="ae-stage-foe');
    assert.ok(heroAt > 0 && foeAt > heroAt, '주인공 → 적 순서(왼쪽 → 오른쪽)');
    const hero = sliceElementByTestId(html, 'combat-stage-hero');
    assert.match(hero, /aria-hidden="true"/, '장식 — 화면 낭독기는 내 상태 영역이 읽는다');
    assert.match(hero, new RegExp(`src="${HERO.src}"`));
    assert.match(hero, /class="ae-stage-hero-sprite"/);
    assert.equal(openingTag(html, 'combat-stage-hero').includes('data-hero-hit'), false, '맞지 않았으면 번쩍임이 없다');
    assert.match(openingTag(stage({ hero: { ...HERO, hit: true } }), 'combat-stage-hero'), /data-hero-hit="true"/);
    assert.ok(arena.slice(foeAt).includes('data-testid="enemy-portrait"'), '적 초상은 오른쪽 칸');
});

test('[무대] 적은 뒤집히지 않고 서며(시트가 이미 왼쪽을 본다), 다른 몬스터의 이름이 든 망령도 제 종의 그림이다', () => {
    for (const name of ['늑대', '마왕의 망령', '[12층] 격노한 늑대']) {
        const html = stage({ hero: HERO, enemy: enemy({ name, baseName: '늑대' }) });
        const foe = html.slice(html.indexOf('class="ae-stage-foe'), html.indexOf('data-testid="enemy-status-label"'));
        assert.match(foe, /data-monster-key="wolf"/, name);
        assert.match(foe, /src="\/assets\/sprites\/still\/monster\/wolf\.png"/, name);
        assert.equal(foe.includes('scaleX(-1)'), false, `${name}: 화면에서 한 번 더 뒤집었다`);
    }
});

test('[무대] 주인공이 없으면 지금 무대 그대로다 — 카드 배치(데스크톱)에는 주인공이 없다', () => {
    const html = stage();
    assert.equal(html.includes('combat-stage-hero'), false);
    assert.equal(openingTag(html, 'combat-stage-arena').includes('has-hero'), false);
    const card = renderStatic(createElement(EnemyStatus, { enemy: enemy(), layout: 'card', hero: HERO }));
    assert.equal(card.includes('combat-stage-hero'), false);
});

test('[CSS] 주인공은 정식 초상화를 뒤집어 적을 보고, 가장 낮은 무대(가로 줄 배치)에서는 그리지 않는다', () => {
    const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
    // 묶음 선택자(`.a, .ae-stage-hero-sprite {`)는 건너뛴다 — 앞이 규칙의 끝이나 주석인 것만 본다.
    const rule = (selector) => {
        const at = css.search(new RegExp(`(?<=[}/]\\n)${selector.replace('.', '\\.')} \\{`, 'mu'));
        return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
    };
    assert.match(rule('.ae-stage-hero-sprite'), /transform:\s*scaleX\(-1\)/, '보는 사람 기준 왼쪽을 보는 그림을 뒤집는다');
    const compact = css.slice(css.indexOf('@container ae-stage (max-height: 180px)'));
    const block = compact.slice(0, compact.indexOf('\n}\n'));
    assert.match(block, /\.ae-stage-hero\s*\{\s*display:\s*none;\s*\}/, '가로 줄 배치에는 주인공이 없다');
    assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.ae-stage-hero\[data-hero-hit\] \.ae-stage-pose\s*\{\s*animation:\s*none;/, '움직임 줄이기');
});
