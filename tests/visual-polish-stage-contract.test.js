/**
 * 2026-12 화면 고도화 2차 — 무대 그림 · 알림 · 중복 글.
 *   마을은 안전지대마다 전경 그림이 있고(인트로 그림을 함께 쓰던 동안 주인공이 둘로 보였다), 전투의 배경은 지역의 큰 그림이며,
 *   '지난 소식' 시트는 기록 창과 같은 줄 서식을 쓰고, 시련 조건의 그림은 조건 글과 같은 순서다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { DB } from '../src/data/db.ts';
import { getTownGateLight, getTownPanorama, TOWN_PANORAMA_SIZE, TOWN_PANORAMAS } from '../src/data/townPanoramas.ts';
import TownStage from '../src/components/town/TownStage.tsx';
import MapNavigator from '../src/components/MapNavigator.tsx';
import ExpeditionPrepStrip from '../src/components/control/ExpeditionPrepStrip.tsx';
import EquipmentPanel from '../src/components/EquipmentPanel.tsx';
import { INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import { getDailyTrialView } from '../src/utils/dailyTrialView.ts';
import { getRelicDisplayName } from '../src/utils/relicPresentation.ts';
import { stripPictographs } from '../src/utils/logText.ts';
import { MSG } from '../src/data/messages.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const safeZones = Object.entries(DB.MAPS).filter(([, map]) => map.type === 'safe').map(([name]) => name);

test('안전지대마다 전경 그림이 하나씩 있고, 목록 = 실제 파일이다', async () => {
    assert.ok(safeZones.length >= 6);
    assert.deepEqual(Object.keys(TOWN_PANORAMAS).sort(), [...safeZones].sort());
    const onDisk = (await readdir(path.join(root, 'public/assets/scenes/town'))).map((name) => `/assets/scenes/town/${name}`);
    assert.deepEqual(onDisk.sort(), Object.values(TOWN_PANORAMAS).sort());
    for (const src of onDisk) {
        const bytes = await readFile(path.join(root, 'public', src));
        assert.equal(bytes.readUInt16LE(26) & 0x3fff, 900, src);
        assert.equal(bytes.readUInt16LE(28) & 0x3fff, 1024, src);
        assert.ok(bytes.length < 200 * 1024, `${src} ${bytes.length}B`);
    }
    assert.equal(getTownPanorama('고요한 숲'), null);
});

test('마을 무대는 그 마을의 전경을 그린다 — 길 잃은 여행이면 그리지 않는다', () => {
    for (const loc of safeZones) {
        const html = renderStatic(createElement(TownStage, { player: makePlayerFixture({ loc }) }));
        assert.ok(html.includes(`src="${TOWN_PANORAMAS[loc]}"`), loc);
    }
    const blind = renderStatic(createElement(TownStage, { player: makePlayerFixture({ loc: safeZones[0], challengeModifiers: ['blindMap'] }) }));
    assert.ok(!blind.includes('town-stage-panorama'));
});

test('언덕 위 돌문의 빛은 시작의 마을에서만 숨 쉰다 — 자리는 그림의 %이고 길 잃은 여행이면 없다', () => {
    const render = (extra) => renderStatic(createElement(TownStage, { player: makePlayerFixture(extra) }));
    const lit = safeZones.filter((loc) => render({ loc }).includes('data-testid="town-gate-glow"'));
    assert.deepEqual(lit, ['시작의 마을']);
    assert.ok(!render({ loc: '시작의 마을', challengeModifiers: ['blindMap'] }).includes('town-gate-glow'), '가린 위치를 빛이 알려 주지 않는다');

    const light = getTownGateLight('시작의 마을');
    const html = render({ loc: '시작의 마을' });
    assert.match(html, /<div[^>]*data-testid="town-gate-glow"[^>]*aria-hidden="true"/);
    assert.ok(html.includes(`left:${light.x}%;top:${light.y}%;width:${light.width}%;height:${light.height}%`), '데이터의 자리 그대로');
    assert.ok(html.includes(`--town-art-ratio:${TOWN_PANORAMA_SIZE.width / TOWN_PANORAMA_SIZE.height}`), '그림과 같은 비율의 칸');
});

test('전경 그림의 실제 크기는 빛이 읽는 크기와 같다 — 다르면 빛이 문에서 벗어난다', async () => {
    for (const [loc, src] of Object.entries(TOWN_PANORAMAS)) {
        const bytes = await readFile(path.join(root, 'public', src));
        assert.equal(bytes.toString('latin1', 12, 16), 'VP8 ', loc);
        assert.deepEqual(
            { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff },
            { ...TOWN_PANORAMA_SIZE },
            loc,
        );
    }
});

test('지도 상세는 고른 지역의 큰 그림을 머리에 둔다 — 길 잃은 여행에서는 없다', () => {
    const render = (extra) => renderStatic(createElement(MapNavigator, {
        player: makePlayerFixture({ loc: '시작의 마을', ...extra }), grave: null, stats: null, actions: {}, now: new Date('2026-12-22T00:00:00Z'),
    }));
    assert.match(render({}), /data-testid="map-selected-scene"[^>]*src="\/assets\/scenes\/region\//);
    assert.ok(!render({ challengeModifiers: ['blindMap'] }).includes('map-selected-scene'));
});

test('장비 탭의 간단히 보기는 끼운 장비마다 그림과 능력치를 보인다', () => {
    const weapon = DB.ITEMS.weapons.find((item) => (item.tier || 1) === 1);
    const player = makePlayerFixture({ level: 1, equip: { weapon: { ...weapon, id: 'w' }, armor: null, offhand: null } });
    const html = renderStatic(createElement(EquipmentPanel, { player, stats: null, actions: {} }));
    assert.match(html, /data-equipment-view="summary"/);
    const row = html.slice(html.indexOf('data-testid="equipment-summary-weapon"'), html.indexOf('data-testid="equipment-summary-armor"'));
    assert.ok(row.includes(weapon.name));
    assert.match(row, /<img|<svg/);
    const armor = html.slice(html.indexOf('data-testid="equipment-summary-armor"'), html.indexOf('data-testid="equipment-summary-offhand"'));
    assert.ok(armor.includes('ae-equip-empty'), '빈 칸은 빈 자리로 보인다');
});

test('원정 준비 카드는 목적지를 두 번 말하지 않는다', () => {
    const render = (goalLabel, label) => renderStatic(createElement(ExpeditionPrepStrip, {
        preparation: { destination: '고요한 숲', goalLabel, readinessLabel: '출발 가능' },
        primary: { kind: 'explore', testId: 'primary', disabled: false, label },
        onPrimaryAction: () => {}, onEditFocus: () => {}, dailyLine: '오늘의 임무 0/3', dailyComplete: false,
    }));
    assert.ok(!render('고요한 숲 탐험 1번', '출발').includes('>목적지<'));
    assert.ok(!render('첫 임무', '고요한 숲으로 출발').includes('>목적지<'));
    assert.ok(render('임무를 고르거나 자유롭게 탐험', '임무 고르기').includes('>목적지<'), '아무 데서도 말하지 않으면 칸이 말한다');
});

test('시련 조건의 그림은 조건 글과 같은 수 · 같은 순서다 (30일)', () => {
    const owner = makePlayerFixture({ name: '여행자', job: '전사' });
    for (let day = 1; day <= 30; day += 1) {
        const view = getDailyTrialView(INITIAL_STATE.player, owner, `2026-12-${String(day).padStart(2, '0')}`);
        for (const row of view.rows.filter((entry) => entry.art)) {
            assert.equal(row.art.length, row.values.length, row.key);
            row.art.forEach((art, index) => {
                const name = art.kind === 'item' ? art.item.name : getRelicDisplayName(art.relic.name);
                assert.ok(row.values[index].startsWith(name), `${row.values[index]} ↔ ${name}`);
            });
        }
        assert.deepEqual(view.rows.filter((row) => row.art).map((row) => row.key), ['gear', 'relics', 'supplies']);
    }
});

test('화면의 기록 글에는 그림 문자가 없다 — 글자 · 숫자 · 기호는 그대로다', () => {
    assert.equal(stripPictographs(MSG.BOSS_THREAT(124, 230, 54, 2)).startsWith('보스의'), true);
    assert.equal(stripPictographs(MSG.ENHANCE_SUCCESS('녹슨 단검', 3)), '[녹슨 단검] +3 강화 성공!');
    assert.equal(stripPictographs('⚔️ 당신의 기세'), '당신의 기세');
    assert.equal(stripPictographs('생명 +50 · 공격력 1.5배 → 2번 (3/5) ×2 — #1'), '생명 +50 · 공격력 1.5배 → 2번 (3/5) ×2 — #1');
    assert.equal(stripPictographs(null), '');
});

test('지난 소식 시트는 기록 창의 줄 서식(ae-chronicle)을 쓴다', async () => {
    // 줄 서식은 `.ae-chronicle` 안에서만 적용된다 — 시트가 이 이름을 잃으면 줄마다 옛 알약 상자가 되살아난다(시트는 포털이라 정적 렌더로 볼 수 없다).
    const source = await readFile(path.join(root, 'src/components/TerminalView.tsx'), 'utf8');
    assert.match(source, /data-testid="log-sheet" className="[^"]*\bae-chronicle\b/);
});
