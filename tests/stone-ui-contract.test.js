import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { STONE_DIR, buildStoneSheets, findStaleStoneSheets } from '../scripts/build_stone_ui.mjs';
import { STONE_SHEETS } from '../scripts/stoneUiArt.mjs';
import PixelIcon from '../src/components/ui/PixelIcon.tsx';
import { PIXEL_ICONS } from '../src/components/ui/pixelIconMaps.ts';

/**
 * 돌 재료(2026-12-28 고도화 설계서 L2) — 전투 화면의 판 · 단추 · 홈 · 꼬리표는 돌기둥과 같은 돌이고, 그림은 코드가 그린 그대로다.
 * 전투 화면이 기준이라 여기의 규칙이 다른 화면으로 넓힐 때의 기준도 된다.
 */
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
const stone = css.slice(css.indexOf('/* === w5:stone === */'), css.indexOf('/* === /w5:stone === */'));
const sheetAt = (name, x, y) => { const s = STONE_SHEETS[name](); return s.px[y * s.w + x]; };
const middle = (name) => { const s = STONE_SHEETS[name](); return sheetAt(name, s.w >> 1, s.h >> 1); };
const token = (name) => stone.match(new RegExp(`--aether-${name}-rgb: (\\d+ \\d+ \\d+);`))?.[1].split(' ').map(Number);

test('저장소의 돌 그림은 생성기가 만든 바이트 그대로이고 목록 밖의 파일이 없다', async () => {
    assert.deepEqual(await findStaleStoneSheets(), []);
});

test('CSS가 부르는 돌 그림은 모두 있고, 만든 그림은 모두 쓰인다', () => {
    const used = [...stone.matchAll(/url\('\.\/assets\/stone\/([a-z-]+\.png)'\)/gu)].map((match) => match[1]);
    assert.ok(used.length > 10, '비공허');
    for (const name of used) assert.ok(fs.existsSync(path.join(ROOT, STONE_DIR, name)), name);
    const unused = Object.keys(buildStoneSheets()).filter((name) => !used.includes(name));
    assert.deepEqual(unused, []);
    for (const name of used) {
        const variable = stone.match(new RegExp(`(--ae-stone-[a-z-]+): url\\('\\./assets/stone/${name.replace('.', '\\.')}'\\)`))[1];
        assert.ok(css.split(`var(${variable})`).length > 1, `${variable}를 쓰는 규칙이 있다`);
    }
});

test('면의 토큰은 그림의 면과 같은 색이다 — 테두리와 바탕이 이어진다', () => {
    const faces = { stone: 'slab', 'stone-sunk': 'socket', 'stone-tablet': 'tablet', 'stone-lit': 'tablet-lit', 'stone-tag': 'tag' };
    for (const [name, sheet] of Object.entries(faces)) assert.deepEqual(token(name), middle(sheet), name);
});

test('9조각의 늘어나는 변에는 길이 방향의 무늬가 없다 — 어떤 폭에서도 칸이 깨지지 않는다', () => {
    const cells = { slab: 4, socket: 1, tablet: 3, 'tablet-lit': 3, tag: 3 };
    for (const name of Object.keys(STONE_SHEETS).filter((key) => key.startsWith('key-'))) cells[name] = { edge: 5, bottom: 6 };
    for (const [name, size] of Object.entries(cells)) {
        const { edge: slice, bottom } = typeof size === 'number' ? { edge: size, bottom: size } : size;
        const { w, h } = STONE_SHEETS[name]();
        for (let depth = 0; depth < slice; depth += 1) {
            for (let along = slice; along < w - slice; along += 1) {
                assert.deepEqual(sheetAt(name, along, depth), sheetAt(name, slice, depth), `${name} 윗변 ${depth}`);
                assert.deepEqual(sheetAt(name, along, h - bottom + depth), sheetAt(name, slice, h - bottom + depth), `${name} 아랫변 ${depth}`);
            }
            for (let along = slice; along < h - bottom; along += 1) {
                assert.deepEqual(sheetAt(name, depth, along), sheetAt(name, depth, slice), `${name} 왼변 ${depth}`);
                assert.deepEqual(sheetAt(name, w - 1 - depth, along), sheetAt(name, w - 1 - depth, slice), `${name} 오른변 ${depth}`);
            }
        }
    }
});

test('청록은 되돌림의 빛에만 쓴다 — 새긴 글자와 빛이 든 돌 말고는 청록 그림이 없다', () => {
    const isEther = (cell) => cell && cell[1] - cell[0] > 40 && cell[2] - cell[0] > 40 && Math.abs(cell[1] - cell[2]) < 24;
    const lit = Object.entries(STONE_SHEETS).filter(([, paint]) => paint().px.some(isEther)).map(([name]) => name);
    assert.deepEqual(lit.sort(), ['rune', 'tablet-lit']);
});

const luminance = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
};
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('돌 위의 글자는 읽힌다 — 본문 글자는 어느 면에서도 4.5:1 이상이다', () => {
    const channel = (name) => css.match(new RegExp(`--aether-${name}-rgb: (\\d+ \\d+ \\d+);`))[1].split(' ').map(Number);
    const over = (front, back, alpha) => front.map((value, i) => value * alpha + back[i] * (1 - alpha));
    const ink = channel('ink');
    for (const name of ['slab', 'socket', 'tablet', 'tablet-lit', 'tag', 'key-will', 'key-good', 'key-steel', 'key-plain']) {
        assert.ok(contrast(ink, middle(name)) >= 4.5, `${name} ${contrast(ink, middle(name)).toFixed(2)}`);
        assert.ok(contrast(over(ink, middle(name), 0.86), middle(name)) >= 4.5, `${name} 둘째 줄`);
    }
    assert.ok(contrast(channel('gold-ink'), middle('key-gold')) >= 4.5, '금빛 단추의 글자');
    for (const [tone, face] of [['life', 'socket'], ['will', 'socket'], ['will', 'tablet'], ['will', 'tablet-lit'], ['threat', 'socket'], ['threat', 'tag'], ['good', 'tablet'], ['good', 'tag'], ['stone-glint', 'tag']]) {
        assert.ok(contrast(channel(tone), middle(face)) >= 4.5, `${tone} on ${face} ${contrast(channel(tone), middle(face)).toFixed(2)}`);
    }
});

test('픽셀 아이콘은 정사각 글자 지도이고 네 글자만 쓴다', () => {
    for (const [name, rows] of Object.entries(PIXEL_ICONS)) {
        assert.ok(rows.length === 14 || rows.length === 8, `${name} ${rows.length}줄`);
        for (const row of rows) assert.match(row, new RegExp(`^[.o#%]{${rows.length}}$`, 'u'), name);
        assert.equal(name.endsWith('Small'), rows.length === 8, `${name}: 작은 그림은 이름이 말한다`);
    }
});

test('픽셀 아이콘은 칸의 정수배로만 그리고, 장식이며, 색은 글자색 하나를 받는다', () => {
    for (const scale of [1, 2]) {
        const html = renderToStaticMarkup(createElement(PixelIcon, { name: 'sword', scale }));
        assert.match(html, new RegExp(`viewBox="0 0 16 16" width="${16 * scale}" height="${16 * scale}"`));
        assert.match(html, /shape-rendering="crispEdges"/);
        assert.match(html, /aria-hidden="true"/);
        assert.equal(html.match(/fill="currentColor"/g).length, 1);
        assert.doesNotMatch(html, /#[0-9a-f]{3,8}\b|rgba?\(/iu);
    }
});

test('전투 조작판 · 적 상태는 선 아이콘을 쓰지 않는다 — 한 화면의 그림은 한 재료다', () => {
    const files = ['src/components/tabs/CombatPanel.tsx', ...fs.readdirSync(path.join(ROOT, 'src/components/combat')).map((name) => `src/components/combat/${name}`)];
    assert.ok(files.length > 8, '비공허');
    for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /lucide-react/u, file);
});
