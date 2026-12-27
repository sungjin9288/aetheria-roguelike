// 2026-12 세계 지도(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.6) — 지역 목록 대신 길로 이어진 땅이다. 자리는 그림일 뿐이고, 길 연결 · 진입 · 이동은 `maps.ts`와
// 지도 탭의 판정 그대로다. 넓은 지도 화면을 켠 플레이어에게만 보이고, 끄면 지금 지도 탭과 글자 하나 다르지 않다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import MapNavigator from '../src/components/MapNavigator.tsx';
import { DB } from '../src/data/db.ts';
import { WORLD_MAP_COLS, WORLD_MAP_PLACES, WORLD_MAP_ROWS } from '../src/data/worldMapLayout.ts';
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
