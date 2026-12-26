import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import EnemyStatus from '../src/components/combat/EnemyStatus.tsx';
import { FIELD_BIOMES, getFieldBiome } from '../src/systems/fieldBiome.ts';
import { getVisibleFieldRoadAtmosphere } from '../src/systems/fieldRoadAtmosphere.ts';
import { getFieldRoadPalette } from '../src/data/fieldRoadPalette.ts';
import { DB } from '../src/data/db.ts';
import { getCombatStageSetting } from '../src/utils/combatStageSetting.ts';
import { paintCombatStageScene } from '../src/utils/combatStageScene.ts';
import { makePlayerFixture, renderStatic } from './helpers/render.ts';

/** 2026-12 조우 무대의 땅 — 걷던 지도와 같은 바이옴 · 하늘이고, 같은 자리에서 만나면 같은 그림이다. 게임 난수를 쓰지 않는다. */
const SIZE = { width: 256, center: 150, above: 192, below: 80 };
const paint = (biome, seed = 7) => paintCombatStageScene({ biome, seed, ...SIZE });
const same = (a, b) => Buffer.from(a.data.buffer).equals(Buffer.from(b.data.buffer));

const withoutRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('무대는 게임 난수를 쓰지 않는다'); };
    try { return run(); } finally { Math.random = original; }
};

test('[땅] 같은 씨앗은 같은 그림, 다른 씨앗은 다른 그림이고 Math.random을 쓰지 않는다', () => withoutRandom(() => {
    assert.ok(same(paint('forest').back, paint('forest').back));
    assert.ok(same(paint('forest').front, paint('forest').front));
    assert.equal(same(paint('forest', 7).back, paint('forest', 8).back), false);
}));

test('[땅] 바이옴 여덟 곳 모두 뒤 그림은 빈틈이 없고, 두 사람의 몸 높이에는 앞 그림이 없다', () => {
    const seen = new Set();
    for (const biome of FIELD_BIOMES) {
        const { back, front } = paint(biome);
        for (let i = 3; i < back.data.length; i += 4) assert.equal(back.data[i], 255, `${biome} 빈 칸 ${i >> 2}`);
        for (let y = 0; y < SIZE.above - 8; y += 1) {
            for (let x = 0; x < SIZE.width; x += 1) assert.equal(front.data[(y * SIZE.width + x) * 4 + 3], 0, `${biome} ${x},${y}: 몸을 가린다`);
        }
        let covered = 0;
        for (let x = 0; x < SIZE.width; x += 1) if (front.data[((SIZE.above + 50) * SIZE.width + x) * 4 + 3]) covered += 1;
        assert.ok(covered > SIZE.width * 0.9, `${biome}: 앞의 풀숲`);
        seen.add(Buffer.from(back.data.buffer).toString('base64').slice(-4000));
    }
    assert.equal(seen.size, FIELD_BIOMES.length, '바이옴마다 다른 땅');
});

test('[땅] 두 사람이 서는 길은 지도의 흙길 색 그대로다(그늘을 얹지 않는다)', () => {
    for (const biome of FIELD_BIOMES) {
        const palette = getFieldRoadPalette(biome);
        const colors = new Set(Object.values(palette).map((color) => color.join()));
        const { back } = paint(biome);
        const row = SIZE.above - 6;
        for (let x = SIZE.center - 40; x < SIZE.center + 40; x += 1) {
            const i = (row * SIZE.width + x) * 4;
            assert.ok(colors.has([...back.data.slice(i, i + 3)].join()), `${biome} ${x}: 팔레트 밖의 색`);
        }
    }
});

test('[하늘] 지도에서 만나면 길 지도와 같은 하늘이고, 노드마다 자리가 다르다', () => withoutRandom(() => {
    const loc = '고요한 숲';
    const at = (pos, extra = {}) => makePlayerFixture({ loc, fieldMap: { shape: 'node', loc, seq: 1, seed: 4242, pos, visited: [0], openedChests: [] }, ...extra });
    const setting = getCombatStageSetting(at(2));
    const biome = getFieldBiome(loc, DB.MAPS[loc]);
    const { time, weather } = getVisibleFieldRoadAtmosphere(at(2), { seed: 4242, loc }, biome);
    assert.deepEqual({ biome: setting.biome, time: setting.time, weather: setting.weather }, { biome, time, weather });
    assert.deepEqual(getCombatStageSetting(at(2)), setting, '다시 불러와도 같은 자리');
    assert.notEqual(getCombatStageSetting(at(3)).seed, setting.seed);
}));

test('[하늘] 지도가 없는 곳은 그 지역의 바이옴, 위치를 가린 회차는 어디인지 말하지 않는 땅이다', () => {
    for (const loc of ['혼돈의 심연', '황금 왕국', '얼음 성채']) {
        assert.ok(DB.MAPS[loc], loc);
        assert.equal(getCombatStageSetting(makePlayerFixture({ loc })).biome, getFieldBiome(loc, DB.MAPS[loc]), loc);
        assert.equal(getCombatStageSetting(makePlayerFixture({ loc, challengeModifiers: ['blindMap'] })).biome, 'ruin', `${loc} 가림`);
    }
    // 다른 지역의 지도가 남아 있어도 지금 지역의 땅이다.
    const stale = makePlayerFixture({ loc: '얼음 성채', fieldMap: { shape: 'node', loc: '고요한 숲', seq: 1, seed: 9, pos: 0, visited: [0], openedChests: [] } });
    assert.equal(getCombatStageSetting(stale).biome, getFieldBiome('얼음 성채', DB.MAPS['얼음 성채']));
});

test('[렌더] 무대는 땅 · 하늘 · 두 사람을 한 장면에 그리고 장면은 화면 낭독기가 읽지 않는다', () => {
    const html = renderStatic(createElement(EnemyStatus, {
        enemy: { name: '늑대', baseName: '늑대', hp: 5, maxHp: 10 },
        layout: 'stage',
        hero: { src: '/assets/avatars/canonical/warrior.png', hit: false },
        scene: { setting: { biome: 'frost', seed: 3, time: 'night', weather: 'snow' }, meeting: true, feedback: null, epoch: 0, timeScale: 1, playerMaxHp: 10 },
    }));
    assert.match(html, /data-stage-biome="frost"/);
    assert.match(html, /data-stage-meeting="normal"/);
    assert.match(html, /data-road-time="night" data-road-weather="snow"/, '길 지도와 같은 하늘 층');
    assert.match(html, /class="ae-road-weather"/);
    assert.match(html, /<div class="ae-stage-world"[^>]*aria-hidden="true"/);
    assert.match(html, /data-hero-pose="ready"[^>]*url\(\/assets\/sprites\/battle\/warrior\.png\)/, '주인공 동작 시트의 대기 자세');
    assert.match(html, /data-enemy-pose="ready"/);
    assert.doesNotMatch(html, /\/assets\/scenes\//, '바닥 없는 풍경화를 깔지 않는다');
});
