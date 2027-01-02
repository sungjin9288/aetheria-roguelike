// 2026-12-31 지역의 얼굴들(docs/design/overhaul-2026-12/COMPANION_LOOP_SPEC.md §7.1) — 그 지역에 사는 종을 모두 만나면 세계 지도에 표시가 선다. 저장 · 보상 · 난수가 없고,
// 몇이 남았는지 · 누구를 못 만났는지 말하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import MapNavigator from '../src/components/MapNavigator.tsx';
import StageToastStack from '../src/components/moments/StageToastStack.tsx';
import { BALANCE } from '../src/data/constants.ts';
import { COMPANIONS } from '../src/data/companionRoster.ts';
import { DB } from '../src/data/db.ts';
import { areAllFacesMet, getMetFaces, getNewlyMetRegions, getRegionFaces } from '../src/systems/regionFaces.ts';
import { isEncounterBoss } from '../src/utils/bossPresence.ts';
import { registerCodex } from '../src/utils/gameUtils.ts';
import { joinCompanion } from '../src/systems/companion.ts';
import { getStageToasts } from '../src/utils/stageToast.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const LOC = '고요한 숲';
const fell = (player, names) => names.reduce((next, name) => registerCodex(next, 'monsters', name), player);
const base = (overrides = {}) => makePlayerFixture({ loc: LOC, settings: { worldShell: true }, ...overrides });

test('얼굴: 사냥 지역마다 있고, 길동무 표에 있는 그 지역의 종뿐이다(보스 · 미믹 없음)', () => {
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const faces = getRegionFaces(loc);
        assert.ok(faces.length >= 2, `${loc} ${faces.length}`);
        for (const name of faces) assert.ok(Object.hasOwn(COMPANIONS, name) && DB.MAPS[loc].monsters.includes(name) && !isEncounterBoss(name, DB.MAPS[loc]), `${loc} ${name}`);
    }
    assert.deepEqual(getRegionFaces('시작의 마을'), []);
    assert.deepEqual(getRegionFaces('없는 곳'), []);
    assert.equal(areAllFacesMet(base(), '시작의 마을'), false, '사는 종이 없는 곳에는 표시가 없다');
});

test('만남: 쓰러뜨리거나 데려온 것이고, 마지막 하나까지 만나야 표시가 선다', () => {
    const faces = getRegionFaces(LOC);
    const [last, ...rest] = faces;
    const almost = fell(base(), rest);
    assert.deepEqual(getMetFaces(almost, LOC), faces.filter((name) => name !== last));
    assert.equal(areAllFacesMet(almost, LOC), false);
    assert.equal(areAllFacesMet(fell(almost, [last]), LOC), true);
    assert.equal(areAllFacesMet(joinCompanion(almost, last), LOC), true, '데려온 종도 만난 것이다');
});

test('알림: 마지막 얼굴을 만난 그 순간 한 번이고, 도감이 그대로면 다시 뜨지 않는다', () => {
    const [last, ...rest] = getRegionFaces(LOC);
    const almost = fell(base(), rest);
    const done = fell(almost, [last]);
    assert.ok(getNewlyMetRegions(almost, done).includes(LOC));
    assert.ok(getStageToasts(almost, done).some(({ kind, name }) => kind === 'faces' && name === LOC));
    assert.deepEqual(getNewlyMetRegions(base(), almost), []);
    assert.deepEqual(getNewlyMetRegions(done, { ...done, gold: 9 }), []);
    assert.ok(!getStageToasts(done, joinCompanion(done, last)).some(({ kind }) => kind === 'faces'), '이미 선 표시는 다시 알리지 않는다');
    const html = renderStatic(createElement(StageToastStack, { toasts: [{ kind: 'faces', key: 'faces', name: LOC, serial: 1 }] }));
    assert.match(html, /data-stage-toast="faces"/);
    assert.match(html, /얼굴을 모두 만난 곳/);
});

test('길 잃은 여행 · 오늘의 시련에는 없다 — 지역 이름을 말하지 않는다', () => {
    const [last, ...rest] = getRegionFaces(LOC);
    for (const overrides of [{ challengeModifiers: ['blindMap'] }, { trialRun: { dayKey: '2026-12-31' } }]) {
        const almost = fell(base(overrides), rest);
        assert.equal(areAllFacesMet(fell(almost, [last]), LOC), false);
        assert.ok(!getStageToasts(almost, fell(almost, [last])).some(({ kind }) => kind === 'faces'));
    }
});

const render = (player) => renderStatic(createElement(MapNavigator, { player, grave: null, stats: null, actions: { move: () => undefined }, now: 0 }));
const placeOf = (html, name) => html.match(new RegExp(`<button[^>]*data-place="${name}"[^>]*>`, 'u'))[0];

test('화면: 표시는 다 만난 지역에만 서고, 상세에는 만난 얼굴만 서며 남은 수를 말하지 않는다', () => {
    const faces = getRegionFaces(LOC);
    const [last, ...rest] = faces;
    const almost = render(fell(base(), rest));
    assert.doesNotMatch(placeOf(almost, LOC), /얼굴을 모두/);
    const row = almost.slice(almost.indexOf('data-testid="map-region-faces"')).split('</ul>')[0];
    assert.deepEqual([...row.matchAll(/data-face="([^"]+)"/gu)].map(([, name]) => name), faces.filter((name) => name !== last));
    assert.doesNotMatch(row, new RegExp(`${last}|\\d+\\s*/\\s*\\d+|남은|\\?`, 'u'));
    const done = render(fell(base(), faces));
    assert.match(placeOf(done, LOC), /얼굴을 모두 만난 곳/);
    assert.equal(done.match(/얼굴을 모두 만난 곳/gu).length, 1);
    assert.doesNotMatch(render(base()), /map-region-faces/, '아무도 만나지 않았으면 없다');
});
