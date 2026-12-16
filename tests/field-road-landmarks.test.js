// 길 지도의 바이옴 조각(원장 §206) — 지도마다 길가의 키 큰 나무 자리 한두 곳에 그 지역다운 큰 조각을 세운다.
// 표시만이므로 배치 규칙(수 · 줄 · 간격 · 길가 · 윗칸) · 결정론 · 바이옴마다 다른 그림 · 난수 미사용을 잡는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { MAPS } from '../src/data/maps.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { FIELD_BIOMES, getFieldBiome } from '../src/systems/fieldBiome.ts';
import { buildFieldRoadTilemap, LANDMARK_ROWS_PER_PIECE, TALL_PROP_KINDS } from '../src/utils/fieldRoadScene.ts';
import { paintFieldRoad } from '../src/utils/fieldRoadPaint.ts';
import { getFieldRoadLandmarkSprite } from '../src/utils/fieldRoadLandmarks.ts';
import { getFieldRoadPropSprite } from '../src/utils/fieldRoadSprites.ts';
import { FIELD_ROAD_PALETTE } from '../src/data/fieldRoadPalette.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const TRAITS = ['plain', 'elite', 'chest', 'event', 'quiet'];
// 바이옴마다 한 지역 — 지도 크기(레벨 구간)가 다른 지역을 함께 본다
const REGION_BY_BIOME = new Map();
for (const [name, map] of Object.entries(MAPS)) {
    if (map.type === 'safe' || !Array.isArray(map.monsters) || map.monsters.length === 0) continue;
    const biome = getFieldBiome(name);
    if (!REGION_BY_BIOME.has(biome)) REGION_BY_BIOME.set(biome, name);
}

const layouts = () => [...REGION_BY_BIOME.values()].flatMap((name) => TRAITS.flatMap((trait) => Array.from({ length: 8 }, (_, i) => {
    const map = MAPS[name];
    return generateFieldNodeMap(name, deriveSeed(11, 'landmark-test', trait, i), map.level, map.exits ?? [], trait);
})));

const neighbors8 = (width, height, cell) => {
    const col = cell % width;
    const row = Math.floor(cell / width);
    const out = [];
    for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
            if (!dx && !dy) continue;
            const c = col + dx;
            const r = row + dy;
            if (c >= 0 && c < width && r >= 0 && r < height) out.push(r * width + c);
        }
    }
    return out;
};

test('[자리] 바이옴 조각은 지도 높이 14줄마다 하나(최소 하나) · 서로 7줄 이상 떨어지고, 입구 · 꼭대기 3줄 안쪽 · 가장자리 밖 · 길가의 키 큰 나무 자리에만 선다', () => {
    let maps = 0;
    for (const layout of layouts()) {
        const tilemap = buildFieldRoadTilemap(generateFieldRoad(layout));
        const { width, height, ground, props } = tilemap;
        const landmarks = props.filter((prop) => prop.kind === 'landmark');
        const limit = Math.max(1, Math.floor(height / LANDMARK_ROWS_PER_PIECE));
        assert.ok(landmarks.length >= 1 && landmarks.length <= limit, `${layout.loc} ${layout.seed}: 조각 ${landmarks.length}개(한도 ${limit})`);
        const rows = landmarks.map((prop) => prop.row).sort((a, b) => a - b);
        rows.slice(1).forEach((row, i) => assert.ok(row - rows[i] >= 7, `${layout.loc} 조각 줄 간격 ${row - rows[i]}`));
        for (const prop of landmarks) {
            const cell = prop.row * width + prop.col;
            assert.equal(ground[cell], 'grass', '조각은 풀밭에 선다');
            assert.ok(prop.row >= 3 && prop.row < height - 3, `${layout.loc} 조각 줄 ${prop.row} / ${height}`);
            assert.ok(prop.col > 0 && prop.col < width - 1, '가장자리 줄에는 세우지 않는다');
            assert.ok(neighbors8(width, height, cell).some((n) => ground[n] === 'path' || ground[n] === 'tall'), '길가에 선다');
            // 키 큰 나무 자리 규칙 — 윗칸이 길 · 물이면 키 큰 것을 세우지 않는다(길 위의 상자 · 말을 가린다)
            const above = cell - width;
            assert.ok(above < 0 || ground[above] === 'grass', `${layout.loc} 조각 윗칸이 ${ground[above]}`);
            assert.equal(prop.dx, 0);
        }
        // 조각은 다른 자리를 늘리거나 줄이지 않는다 — 키 큰 나무 하나를 바꿔 세울 뿐이다
        assert.equal(new Set(props.map((prop) => `${prop.row},${prop.col}`)).size, props.length);
        maps += 1;
    }
    assert.ok(maps >= 8 * TRAITS.length * 5, '여러 바이옴 · 지도 크기를 보았다');
});

test('[결정론] 같은 노드 지도면 같은 조각 자리이고, 배치 · 그림은 난수를 쓰지 않는다', () => {
    const sample = layouts().slice(0, 12);
    const spots = (layout) => buildFieldRoadTilemap(generateFieldRoad(layout)).props
        .filter((prop) => prop.kind === 'landmark').map((prop) => `${prop.row},${prop.col},${prop.variant}`);
    const first = sample.map(spots);
    const original = Math.random;
    Math.random = () => { throw new Error('바이옴 조각은 Math.random을 쓰지 않는다'); };
    try {
        const again = sample.map((layout) => {
            const map = MAPS[layout.loc];
            const fresh = generateFieldNodeMap(layout.loc, layout.seed, map.level, map.exits ?? [], layout.trait ?? 'plain');
            const tilemap = buildFieldRoadTilemap(generateFieldRoad(fresh));
            FIELD_BIOMES.forEach((biome) => paintFieldRoad(tilemap, { biome }));
            return tilemap.props.filter((prop) => prop.kind === 'landmark').map((prop) => `${prop.row},${prop.col},${prop.variant}`);
        });
        assert.deepEqual(again, first);
    } finally {
        Math.random = original;
    }
});

test('[그림] 바이옴마다 조각 그림 두 장이 있고, 팔레트 key만 쓰며, 키 큰 자리 조각이고, 바이옴끼리 · 숲 나무와 다르다', () => {
    const tallFloor = Math.min(...TALL_PROP_KINDS.filter((kind) => kind !== 'landmark').map((kind) => getFieldRoadPropSprite(kind, 0).h)) * 0.6;
    const signature = (sprite) => `${sprite.w}x${sprite.h}:${sprite.px.join(',')}`;
    const seen = new Map();
    for (const biome of FIELD_BIOMES) {
        for (const variant of [0, 1]) {
            const sprite = getFieldRoadLandmarkSprite(biome, variant);
            assert.equal(sprite.px.length, sprite.w * sprite.h);
            sprite.px.forEach((key) => assert.ok(key === null || key in FIELD_ROAD_PALETTE, `${biome} 팔레트 밖의 key ${key}`));
            assert.ok(sprite.px.filter((key) => key !== null).length > sprite.w * sprite.h * 0.15, `${biome} ${variant} 조각이 거의 비었다`);
            assert.ok(sprite.h >= tallFloor, `${biome} 조각이 낮다(${sprite.h})`);
            for (const kind of ['oak', 'pine']) assert.notEqual(signature(sprite), signature(getFieldRoadPropSprite(kind, variant)));
            const key = signature(sprite);
            assert.ok(!seen.has(key), `${biome} ${variant} 조각이 ${seen.get(key)}와 같다`);
            seen.set(key, `${biome} ${variant}`);
        }
    }
});

test('[칠] 칠한 지도에서 조각 자리는 그 자리를 나무로 둔 지도와 다르다 — 모든 바이옴에서 조각이 실제로 그려진다', () => {
    const tilemap = buildFieldRoadTilemap(generateFieldRoad(layouts()[0]));
    const landmark = tilemap.props.find((prop) => prop.kind === 'landmark');
    assert.ok(landmark);
    const asTree = { ...tilemap, props: tilemap.props.map((prop) => (prop === landmark ? { ...prop, kind: 'oak' } : prop)) };
    for (const biome of FIELD_BIOMES) {
        const a = paintFieldRoad(tilemap, { biome }).data;
        const b = paintFieldRoad(asTree, { biome }).data;
        let changed = 0;
        for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) changed += 1;
        assert.ok(changed > 400, `${biome}: 조각 자리가 나무와 ${changed}픽셀만 다르다`);
    }
});
