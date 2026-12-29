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
import { BLESSING_PIXEL } from '../src/components/ui/pixelIconNames.ts';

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
    for (const name of ['slab', 'socket', 'tablet', 'tablet-lit', 'tag', 'key-will', 'key-good', 'key-steel', 'key-plain', 'key-peril']) {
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

test('지도 위의 늘 보이는 표시와 제단 · 순간 알림도 선 아이콘을 쓰지 않는다', () => {
    const world = fs.readdirSync(path.join(ROOT, 'src/components/world')).filter((name) => name.endsWith('.tsx') && !['HeroStage.tsx', 'HeroTabs.tsx'].includes(name));
    const files = [
        ...world.map((name) => `src/components/world/${name}`),
        ...['TownWorldPieces', 'TownStoryCard', 'TownFacilityBadges'].map((name) => `src/components/town/${name}.tsx`),
        ...['AltarSheet', 'FieldAltarOverlay', 'ClimbBlessingChip', 'RoadExits', 'RoadPickup', 'FieldAutoButton'].map((name) => `src/components/field/${name}.tsx`),
        ...['FocusPanelHeader', 'OverlayCloseButton', 'MomentBanners', 'LevelUpBanner', 'AscensionBlessings', 'moments/StageToastStack', 'moments/MomentCloseButton'].map((name) => `src/components/${name}.tsx`),
    ];
    assert.ok(files.length > 25, '비공허');
    for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /lucide-react/u, file);
});

test('축복마다 그림이 다르다 — 어느 화면에서나 같은 표를 읽는다', () => {
    const icons = Object.values(BLESSING_PIXEL);
    assert.equal(new Set(icons).size, icons.length);
    for (const name of icons) assert.ok(PIXEL_ICONS[name], name);
});

test('공용 부품은 돌이다 — 둥근 모서리 토큰은 0이고 카드 · 시트 · 칩 · 단추 · 막대가 돌 그림을 쓴다', () => {
    const radii = [...css.matchAll(/--aether-r-[a-z]+: ([^;]+);/gu)].map((match) => match[1].trim());
    assert.ok(radii.length >= 5, '비공허');
    assert.deepEqual(radii.filter((value) => value !== '0'), []);
    const materialOf = (selector) => [...stone.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
        .filter(([, selectors]) => selectors.replace(/\/\*[\s\S]*?\*\//gu, '').split(',').map((part) => part.trim()).includes(selector))
        .some(([, , body]) => /border-image(?:-source)?: var\((?:--ae-key, var\()?--ae-stone-/u.test(body));
    for (const selector of ['.ae-card', '.ae-sheet', '.ae-ornate', '.ae-well', '.ae-chip', '.ae-btn:not(.ae-btn-ghost)', '.ae-btn-ghost', '.ae-choice-card', '.ae-town-pill', '.ae-world-icon', '.ae-world-pill', '.ae-moment-close', '.ae-moment-pill.ae-moment-pill',
        '.ae-status-shell.aether-status-shell:not([data-status-surface="line"])', '.ae-mission-card', '.ae-log-notice', '.ae-item-icon', '.ae-avatar-frame', '.ae-event-scene-art', '.ae-quest-thumb', '.ab-field', '.ab-notice',
        '.ab-tile:not(.is-undiscovered)', '.ae-town-badge-icon', '.ae-node', '.ae-quick-slot:not(.is-empty)', '.ae-loot-chip', '.ae-field-map-chips', '.aether-lock-note']) {
        assert.ok(materialOf(selector), selector);
    }
});

/** 주석을 걷은 규칙들 — `@media` 안까지 센다 */
const readRules = (source) => [...source.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/([^{};]+)\{([^{}]*)\}/gu)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
/** 세계 그림 위의 빛 · 그림자와 움직이는 것 — 판의 재질이 아니다 */
const SCENE_LIGHT = /\.ae-(?:road-|field-mote|relic-slot-pip|ending|intro|boot|world-night|node-dot|choice-.*pulse)|\.ab-(?:chronicle|node)|^(?:from|to|\d+%)/u;
const splitLayers = (value) => value.split(/,(?![^(]*\))/u).map((layer) => layer.trim());
/** 번지는 그림자(흐림 1px 이상)인 층 */
const isBlurred = (layer) => {
    const lengths = layer.replace(/(?:rgba?|var|calc)\((?:[^()]|\([^()]*\))*\)/gu, '').match(/-?\d*\.?\d+(?:px)?/gu) ?? [];
    return lengths.length >= 3 && parseFloat(lengths[2]) > 0;
};

test('옛 유리 재질이 없다 — 유리 토큰 · 흐린 바탕 · 번지는 그림자 · 1px 테두리(부재 불변식)', () => {
    assert.doesNotMatch(css, /--aether-(?:e[123]|rim|rim-ether|hairline|glow-ether|glow-gold|gold-fill|shadow-gold)\b/u);
    assert.doesNotMatch(css, /backdrop-filter/u);
    const rules = readRules(css).filter(({ selector }) => !SCENE_LIGHT.test(selector));
    assert.ok(rules.length > 800, '비공허');
    const faults = rules.flatMap(({ selector, body }) => {
        const shadows = [...body.matchAll(/box-shadow:\s*([^;]+)/gu)].flatMap(([, value]) => splitLayers(value)).filter(isBlurred);
        const lines = [...body.matchAll(/(?:^|;)\s*border(?:-[a-z]+)?:\s*(1(?:\.5)?px solid[^;]*)/gu)].map((match) => match[1]);
        return [...shadows, ...lines].map((fault) => `${selector.split('\n').pop()} { ${fault} }`);
    });
    assert.deepEqual(faults, []);
    // 판별: 옛 재질을 실제로 잡는다
    assert.ok(isBlurred('0 10px 28px rgba(0, 0, 0, 0.34)') && isBlurred('inset 0 1px 2px rgb(var(--x) / 0.6)'));
    assert.ok(!isBlurred('0 0 0 2px rgb(var(--x) / 0.6)') && !isBlurred('inset 0 -2px 0 var(--x)'));
});

test('재료는 돌 블록 한 곳이 준다 — 앞의 묶음은 부품의 자리만 정한다', () => {
    const parts = /\.(?:ae-card|ae-well|ae-sheet|ae-chip|ae-btn|ae-status-shell|ae-prep-card|ae-mission-card|ae-chronicle|ae-quick-slot|ae-choice-card|ae-moment-(?:stat|tile|signal|advice)|ab-(?:tile|segment|rail|field|notice)|ae-item-icon|ae-node)$/u;
    const before = css.slice(css.indexOf('/* === w3:combat === */'), css.indexOf('/* === w5:stone === */'));
    const owners = readRules(before).filter(({ selector, body }) => selector.split(',').some((part) => parts.test(part.trim())) && /(?:^|;)\s*(?:background(?:-color|-image)?|border|box-shadow):/u.test(body));
    assert.deepEqual(owners.map(({ selector }) => selector), []);
});

test('화면 코드는 재질을 직접 그리지 않는다 — 가는 선 · 번지는 그림자 · 흐림 · 광택 그라데이션이 없다', () => {
    const files = [];
    const walk = (dir) => { for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) { const rel = `${dir}/${entry.name}`; if (entry.isDirectory()) walk(rel); else if (rel.endsWith('.tsx')) files.push(rel); } };
    walk('src/components');
    assert.ok(files.length > 150, '비공허');
    const banned = /\bshadow-(?:ae-|\[)|\bbackdrop-blur|\bblur-(?:\[|\d?xl|sm|md|lg)|\bdrop-shadow-\[|\bbg-gradient-|\bring-1\b|\bborder(?:-[tblrxy])? border-|linear-gradient\((?!to right, \$\{start\})/u;
    for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), banned, file);
});
