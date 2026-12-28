// 2026-12 세계 지도(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.6) — 지역 목록 대신 길로 이어진 땅이다. 자리는 그림일 뿐이고, 길 연결 · 진입 · 이동은 `maps.ts`와
// 지도 탭의 판정 그대로다. 넓은 지도 화면을 켠 플레이어에게만 보이고, 끄면 지금 지도 탭과 글자 하나 다르지 않다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import MapNavigator from '../src/components/MapNavigator.tsx';
import { DB } from '../src/data/db.ts';
import { WORLD_MAP_COLS, WORLD_MAP_LANDMARKS, WORLD_MAP_PLACES, WORLD_MAP_ROWS } from '../src/data/worldMapLayout.ts';
import { FIELD_BIOMES, getFieldBiome } from '../src/systems/fieldBiome.ts';
import { LANDMARK_SIZE, getWorldLandmarkSprite } from '../src/utils/worldMapLandmarks.ts';
import { WORLD_MAP_CELL, paintWorldMap, roadPoints } from '../src/utils/worldMapTerrain.ts';
import { WORLD_MAP_HEIGHT_PX, WORLD_MAP_ROADS, WORLD_MAP_ROW_PX, getWorldMapPoint } from '../src/utils/worldMapView.ts';
import { getMapRequiredLevel } from '../src/utils/mapTopology.ts';
import { makePlayerFixture, renderStatic, sliceElementByTestId } from './helpers/render.ts';

const NARROW_PX = 375 - 32;
const at = (name) => { const { x, y } = getWorldMapPoint(name); return { x: x / 100 * NARROW_PX, y }; };

test('자리: 모든 지역이 한 자리씩 있고, 좁은 휴대폰에서도 그림끼리 겹치지 않으며 지도 밖으로 나가지 않는다', () => {
    assert.deepEqual(Object.keys(WORLD_MAP_PLACES).sort(), Object.keys(DB.MAPS).sort());
    const names = Object.keys(DB.MAPS);
    for (const [index, name] of names.entries()) {
        const [col, row] = WORLD_MAP_PLACES[name];
        assert.ok(col >= 0 && col < WORLD_MAP_COLS && row >= 1 && row <= WORLD_MAP_ROWS, name);
        const point = at(name);
        assert.ok(point.x >= 24 && point.x <= NARROW_PX - 24, `${name} x ${point.x}`);
        assert.ok(point.y >= 40 && point.y <= WORLD_MAP_HEIGHT_PX - 50, `${name} y ${point.y}`);
        for (const other of names.slice(index + 1)) {
            const to = at(other);
            assert.ok(Math.abs(point.y - to.y) >= WORLD_MAP_ROW_PX || Math.abs(point.x - to.x) >= 60, `${name} · ${other}`);
        }
    }
    assert.equal(getWorldMapPoint('constructor'), null);
});

test('길: maps.ts의 연결이 빠짐없이 한 번씩이고, 엇갈리는 곳이 적다', () => {
    const wanted = new Set(Object.entries(DB.MAPS).flatMap(([from, map]) => map.exits.map((to) => [from, to].sort().join('|'))));
    assert.deepEqual(WORLD_MAP_ROADS.map(({ from, to }) => [from, to].sort().join('|')).sort(), [...wanted].sort());
    const side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    let crossings = 0;
    WORLD_MAP_ROADS.forEach((one, index) => WORLD_MAP_ROADS.slice(index + 1).forEach((two) => {
        if (new Set([one.from, one.to, two.from, two.to]).size < 4) return;
        const [a, b, c, d] = [one.from, one.to, two.from, two.to].map(at);
        if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) crossings += 1;
    }));
    assert.ok(crossings <= 20, `엇갈림 ${crossings}`);
});

const render = (overrides, props = {}) => renderStatic(createElement(MapNavigator, { player: makePlayerFixture({ settings: { worldShell: true }, ...overrides }), grave: null, stats: null, actions: { move: () => undefined }, now: 0, ...props }));
const placesOf = (html) => new Map([...html.matchAll(/<button[^>]*data-place="([^"]+)"[^>]*>/gu)].map(([tag, name]) => [name, tag]));

test('화면: 지금 자리에 주인공이 서고, 걸어갈 수 있는 이웃 · 막힌 이웃이 이동 규칙 그대로 갈린다', () => {
    for (const [loc, level] of [['시작의 마을', 1], ['고요한 숲', 1], ['암흑 성', 40], ['황금 왕국', 60]]) {
        const html = render({ loc, level });
        const places = placesOf(html);
        assert.equal(places.size, Object.keys(DB.MAPS).length, loc);
        for (const [name, tag] of places) {
            const exit = /data-place-exit="(\w+)"/.exec(tag)?.[1] ?? null;
            const wanted = DB.MAPS[loc].exits.includes(name) ? (level < getMapRequiredLevel(DB.MAPS[name], level) ? 'locked' : 'open') : null;
            assert.equal(exit, wanted, `${loc} → ${name}`);
            assert.equal(tag.includes('aria-current="location"'), name === loc, name);
        }
        assert.equal(html.match(/data-testid="world-region-hero"/g)?.length, 1);
        assert.doesNotMatch(html, /data-testid="map-topology"|data-testid="map-world-list"/);
        // 고른 곳으로 가는 단추는 하나이고, 상세 카드까지 굴리지 않아도 보이게 지도 틀 안에 있다
        assert.equal(html.match(/data-testid="map-move-selected"/g)?.length, 1);
        assert.ok(sliceElementByTestId(html, 'world-region-map').includes('data-testid="map-move-selected"'));
    }
});

test('끄면 지금 지도 탭 그대로이고, 길 잃은 여행에서는 세계 지도를 그리지 않는다', () => {
    const off = render({ loc: '고요한 숲', settings: { worldShell: false } });
    assert.match(off, /data-testid="map-topology"/);
    assert.match(off, /data-testid="map-world-list"/);
    assert.doesNotMatch(off, /world-region-map|ae-world/);
    const blind = render({ loc: '고요한 숲', challengeModifiers: ['blindMap'] });
    assert.doesNotMatch(blind, /world-region-map/);
    assert.match(blind, /data-testid="map-topology"/);
});

// ── 땅 그림(2026-12-28, GAME_OVERHAUL_PLAN §5 L5) ───────────────────────────
const CELLS = Math.ceil(NARROW_PX / WORLD_MAP_CELL);
const NOBODY = { width: CELLS, lit: new Set(), current: null, open: new Set() };
const pixelAt = ({ data, width }, x, y) => { const i = (y * width + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
const cellOf = (name) => { const { x, y } = getWorldMapPoint(name); return { x: Math.round(x / 100 * CELLS), y: Math.round(y / WORLD_MAP_CELL) }; };
/** 지역 둘레의 평균 색 — 이름 자리와 표지를 조금씩 함께 담는다 */
const around = (pixels, name) => {
    const { x, y } = cellOf(name);
    const all = [];
    for (let dy = -14; dy <= 14; dy += 1) for (let dx = -14; dx <= 14; dx += 1) if (x + dx >= 6 && x + dx < CELLS - 6) all.push(pixelAt(pixels, x + dx, y + dy));
    return [0, 1, 2].map((channel) => all.reduce((sum, color) => sum + color[channel], 0) / all.length);
};
const brightness = (color) => color[0] * 0.3 + color[1] * 0.59 + color[2] * 0.11;

test('표지: 지역마다 하나씩 있고, 종류마다 그림이 다르며, 밑변이 바닥에 닿는다', () => {
    assert.deepEqual(Object.keys(WORLD_MAP_LANDMARKS).sort(), Object.keys(DB.MAPS).sort());
    const kinds = [...new Set(Object.values(WORLD_MAP_LANDMARKS))];
    assert.ok(kinds.length >= 25, `종류 ${kinds.length}`);
    const drawings = new Set(kinds.map((kind) => {
        const sprite = getWorldLandmarkSprite(kind);
        assert.deepEqual([sprite.w, sprite.h], [LANDMARK_SIZE, LANDMARK_SIZE], kind);
        const filled = sprite.px.filter(Boolean).length;
        assert.ok(filled > 130, `${kind} ${filled}칸`);
        assert.ok(sprite.px.slice(-3 * LANDMARK_SIZE).some(Boolean), `${kind} 바닥`);
        return JSON.stringify(sprite.px);
    }));
    assert.equal(drawings.size, kinds.length);
    // 바로 옆에 선 두 곳은 색이나 그림이 다르다 — 같은 표지 · 같은 바이옴이 나란히 서지 않는다
    for (const { from, to } of WORLD_MAP_ROADS) {
        const [a, b] = [from, to].map((name) => `${WORLD_MAP_LANDMARKS[name]}/${getFieldBiome(name, DB.MAPS[name])}`);
        assert.notEqual(a, b, `${from} · ${to}`);
    }
});

test('땅: 난수 없이 같은 상태는 같은 그림이고, 밝힌 땅은 밝고 가 보지 않은 땅은 어둡되 바이옴의 색은 남는다', () => {
    const random = Math.random;
    Math.random = () => { throw new Error('지도 그림은 난수를 쓰지 않는다'); };
    try {
        const dark = paintWorldMap(NOBODY);
        assert.deepEqual(paintWorldMap(NOBODY).data, dark.data);
        const lit = paintWorldMap({ ...NOBODY, lit: new Set(Object.keys(DB.MAPS)) });
        for (const name of Object.keys(DB.MAPS)) assert.ok(brightness(around(lit, name)) > brightness(around(dark, name)) * 1.2, name);
        // 하나만 밝히면 그 땅만 바뀐다
        const one = paintWorldMap({ ...NOBODY, lit: new Set(['고요한 숲']) });
        assert.ok(brightness(around(one, '고요한 숲')) > brightness(around(dark, '고요한 숲')) * 1.2);
        assert.deepEqual(around(one, '마왕성'), around(dark, '마왕성'));
        // 안개 속에서도 불의 땅은 붉고 숲은 푸르며 설원은 희다
        const landOf = (biome) => {
            const soil = Object.keys(DB.MAPS).filter((name) => getFieldBiome(name, DB.MAPS[name]) === biome).map((name) => around(dark, name));
            return [0, 1, 2].map((channel) => soil.reduce((sum, color) => sum + color[channel], 0) / soil.length);
        };
        const lands = new Map(FIELD_BIOMES.map((biome) => [biome, landOf(biome)]));
        const topBy = (score) => [...lands].sort(([, a], [, b]) => score(b) - score(a))[0][0];
        const share = (channel) => (color) => color[channel] / (color[0] + color[1] + color[2]);
        assert.equal(topBy(share(0)), 'ember');
        assert.equal(topBy(share(1)), 'forest');
        assert.equal(topBy(share(2)), 'arcane');
        assert.equal(topBy(brightness), 'frost');
    } finally {
        Math.random = random;
    }
});

test('길: 걸어갈 수 있는 이웃으로 가는 길만 금빛 점이 놓인다', () => {
    const lit = new Set(Object.keys(DB.MAPS));
    const plain = paintWorldMap({ ...NOBODY, lit, current: '고요한 숲' });
    const open = paintWorldMap({ ...NOBODY, lit, current: '고요한 숲', open: new Set(['시작의 마을']) });
    const changed = [];
    for (let i = 0; i < plain.data.length; i += 4) if (plain.data[i] !== open.data[i] || plain.data[i + 1] !== open.data[i + 1] || plain.data[i + 2] !== open.data[i + 2]) changed.push(i / 4);
    assert.ok(changed.length > 10, `금빛 ${changed.length}칸`);
    const [from, to] = [cellOf('고요한 숲'), cellOf('시작의 마을')];
    for (const i of changed) {
        const [x, y] = [i % CELLS, Math.floor(i / CELLS)];
        assert.ok(x >= Math.min(from.x, to.x) - 8 && x <= Math.max(from.x, to.x) + 8 && y >= from.y - 12 && y <= to.y + 14, `${x},${y}`);
        assert.ok(open.data[i * 4] > 240 && open.data[i * 4 + 2] < 140);
    }
});

test('길: 어느 쪽 끝에 서 있어도 금빛은 땅의 길과 같은 점을 지난다', () => {
    const site = (name) => ({ name, ...cellOf(name) });
    for (const { from, to } of WORLD_MAP_ROADS) {
        const [a, b] = [site(from), site(to)];
        const there = roadPoints(a, b);
        assert.deepEqual(roadPoints(b, a), [...there].reverse(), `${from} · ${to}`);
        // 부른 쪽에서 출발한다 — 금빛 점은 지금 자리 둘레를 비우고 센다
        assert.deepEqual([there[0], there.at(-1)], [[a.x, a.y + 5], [b.x, b.y + 5]], `${from} · ${to}`);
    }
});
