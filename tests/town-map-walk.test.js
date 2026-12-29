import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createElement } from 'react';

import TownWorldView from '../src/components/town/TownWorldView.tsx';
import { buildControlButtons } from '../src/components/control/controlButtons.ts';
import { useTownVisits } from '../src/components/town/useTownVisits.ts';
import { useTownWalk } from '../src/components/town/useTownWalk.ts';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { FIELD_ROAD_PALETTE } from '../src/data/fieldRoadPalette.ts';
import { MSG } from '../src/data/messages.ts';
import { TOWN_MAPS, TOWN_TALK, TOWN_WORLD_TEXT } from '../src/data/townMaps.ts';
import { getFieldBiome } from '../src/systems/fieldBiome.ts';
import { generateFieldNodeMap } from '../src/systems/fieldNodeMapGen.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { getFieldTileNode, getWalkableFieldTiles, getWalkableNeighbors } from '../src/systems/fieldTileWalk.ts';
import { createStickDriver, createTapDriver } from '../src/systems/fieldWalkDrivers.ts';
import { getEffectiveMaxHp } from '../src/systems/vitals.ts';
import {
    TOWN_WALK_MARKS, findTownPlaceAt, getTownMark, getTownSpotAt, getTownSpotTile, getTownWalkDistances, getTownWorld, getVisibleTownWorld, toTownTile,
} from '../src/systems/townWalk.ts';
import { buildChainJournal } from '../src/utils/chainJournal.ts';
import { paintFieldRoad } from '../src/utils/fieldRoadPaint.ts';
import { FIELD_ROAD_TILE_PX, buildFieldRoadTilemap } from '../src/utils/fieldRoadScene.ts';
import { getTownHouseSprite } from '../src/utils/townHouses.ts';
import { getSpriteSheet } from '../src/utils/spriteArt.ts';
import { getTownLine } from '../src/utils/townPeople.ts';
import { buildTownTilemap, paintTown } from '../src/utils/townScene.ts';
import { WORLD_SKIRT_BOTTOM_ROWS, WORLD_SKIRT_TOP_ROWS, extendRoadTilemap } from '../src/utils/worldRoadScene.ts';
import { mountHook } from './helpers/liveHook.mjs';
import { makePlayerFixture, renderStatic, sliceElementByTestId } from './helpers/render.ts';

/**
 * 걷는 마을(2026-12, ONE_WORLD_PLAN.md 4단계) — 손으로 짠 마을이 길 지도와 같은 걷기 · 같은 화가로 서고, 모든 시설이 가깝고, 걸어가 닿으면 한 번 열린다.
 * 필드의 걷기 · 그림은 마을 때문에 바뀌지 않는다(아래 두 해시는 필드의 길을 일부러 바꿀 때만 다시 고정한다 — 2026-12-29 풀숲 · 굽은 길).
 */

const HOME = '시작의 마을';
const WORLDS = Object.keys(TOWN_MAPS).map((loc) => getTownWorld(loc));
const MAX_WALK_MS = 3000;
const FACILITIES = ['rest', 'quests', 'market', 'class', 'craft', 'mirror', 'crystal', 'trial'];
const openAll = (overrides = {}) => ({ ...Object.fromEntries(FACILITIES.map((id) => [id, { available: true }])), ...overrides });
const townPlayer = (overrides = {}) => makePlayerFixture({ loc: HOME, name: '시험', job: '모험가', ...overrides });
const everySpot = (world) => [...world.places.map(({ spot }) => spot.id), 'leave'];

/** 모는 것을 끝까지 돌린다 — 밟은 칸을 차례로 */
const walkWith = (world, driver, from, limit = 60) => {
    const walked = [from];
    for (let step = 0; step < limit; step += 1) {
        const next = driver.next(walked.at(-1), false);
        if (next === 'done' || next === null) return walked;
        assert.ok(getWalkableNeighbors(world.road, walked.at(-1)).includes(next), `걸을 수 없는 칸으로 간다: ${walked.at(-1)} → ${next}`);
        walked.push(next);
    }
    throw new Error('걷기가 끝나지 않는다');
};

for (const world of WORLDS) {
    const { map, road } = world;

    test(`${map.loc}: 격자는 네모이고, 시설마다 건물 자리와 겹치지 않는 문 앞 칸이 있다`, () => {
        assert.deepEqual([...new Set(map.rows.map((row) => row.length))], [road.width]);
        const doors = world.places.map(({ door }) => door);
        assert.equal(new Set([...doors, world.entrance, world.exit]).size, doors.length + 2, '문 앞 · 입구 · 나가는 칸이 모두 다르다');
        const walkable = getWalkableFieldTiles(road);
        for (const tile of [...doors, world.entrance, world.exit]) assert.ok(walkable.has(tile), `${tile}은 걷는 칸이다`);
        for (const { spot, footprint: { col, row, w, h } } of world.places) {
            for (let y = row; y < row + h; y += 1) {
                for (let x = col; x < col + w; x += 1) {
                    assert.equal(getTownMark(map, x, y), spot.mark, `${spot.name}의 자리는 빈틈없는 네모다`);
                    assert.ok(!walkable.has(toTownTile(map, x, y)), `${spot.name} 건물 안은 걷지 못한다`);
                }
            }
        }
    });

    test(`${map.loc}: 걷는 칸은 흙길 · 돌바닥뿐이다 — 나무 · 물 · 건물로 들어가지 않는다`, () => {
        const walkable = getWalkableFieldTiles(road);
        map.rows.forEach((line, row) => [...line].forEach((mark, col) => {
            assert.equal(walkable.has(toTownTile(map, col, row)), TOWN_WALK_MARKS.includes(mark), `(${col}, ${row}) '${mark}'`);
        }));
    });

    test(`${map.loc}: 입구에서 모든 시설 · 돌문 · 남쪽 길이 닿고 3초를 넘지 않는다`, () => {
        const distances = getTownWalkDistances(world);
        assert.deepEqual(distances.map(({ id }) => id), everySpot(world));
        for (const { id, tiles, ms } of distances) {
            assert.ok(tiles > 0, `${id}에 닿는다`);
            assert.equal(ms, tiles * BALANCE.FIELD_ROAD_STEP_MS);
            assert.ok(ms <= MAX_WALK_MS, `${id}까지 ${ms}ms`);
        }
    });

    test(`${map.loc}: 누르기 · 조이스틱은 길 지도와 같은 모는 것이고, 누른 문 앞에서 선다`, () => {
        const walkMap = { road, layout: { nodes: [] }, visited: [] };
        for (const id of everySpot(world)) {
            const goal = getTownSpotTile(world, id);
            const walked = walkWith(world, createTapDriver(() => walkMap, goal, () => undefined), world.entrance);
            assert.equal(walked.at(-1), goal, id);
            assert.equal(getTownSpotAt(world, goal), id);
        }
        const stick = createStickDriver(() => road, () => undefined, () => undefined);
        stick.aim({ x: 0, y: 1 });
        const down = walkWith(world, stick, world.entrance);
        assert.equal(getTownSpotAt(world, down.at(-1)), 'leave', '아래로 밀면 남쪽 길 끝까지 간다');
    });

    test(`${map.loc}: 건물을 누른 자리는 그 건물이고, 눌리는 자리끼리 겹치지 않는다`, () => {
        for (const place of world.places) {
            const { spot: { rise }, footprint: { col, row, w, h } } = place;
            for (const y of [row - rise + 0.05, row + h / 2, row + h - 0.05]) {
                for (const x of [col + 0.05, col + w / 2, col + w - 0.05]) assert.equal(findTownPlaceAt(world, { x, y }), place, `${place.spot.name} (${x}, ${y})`);
            }
        }
        const [col, row] = map.entrance;
        assert.equal(findTownPlaceAt(world, { x: col + 0.5, y: row + 0.5 }), null, '땅은 건물이 아니다');
    });
}

test('지금 조작판의 마을 시설 · 휴식 · 이동이 하나도 빠지지 않고 마을에 있다', () => {
    const { safeZoneButtons, moveButton } = buildControlButtons({ showGraveRecovery: false });
    const world = getTownWorld(HOME);
    const facilities = everySpot(world).filter((id) => id !== 'story' && id !== 'leave');
    assert.deepEqual([...facilities].sort(), safeZoneButtons.map(({ key }) => key).sort());
    assert.deepEqual([...facilities].sort(), Object.keys(MSG.TOWN_FACILITY_LABELS).filter((key) => key !== 'leave').sort());
    assert.equal(moveButton.key, 'move');
    assert.ok(getTownSpotTile(world, 'leave') !== null, '이동은 남쪽 길이 맡는다');
});

test('걷는 마을은 실제 안전지대에만 있고, 길 잃은 여행이면 어느 안전지대에서나 같은 마을이다', () => {
    for (const { map } of WORLDS) assert.equal(DB.MAPS[map.loc]?.type, 'safe', map.loc);
    assert.equal(getTownWorld('고요한 숲'), null);
    assert.equal(getTownWorld(undefined), null);
    assert.equal(getTownWorld('constructor'), null);
    assert.ok(getVisibleTownWorld(townPlayer()));
    // 배치 · 색 · 이름이 어디인지 말하지 않는다 
    const blind = WORLDS.map(({ map }) => getVisibleTownWorld(townPlayer({ loc: map.loc, challengeModifiers: ['blindMap'] })));
    assert.equal(new Set(blind).size, 1);
    assert.equal(blind[0].map.loc, MSG.BLIND_MAP_LOCATION);
    assert.ok(WORLDS.every(({ map }) => map.biome !== blind[0].map.biome || map.rows !== blind[0].map.rows), '가린 마을과 똑같이 생긴 실제 마을이 없다');
    assert.deepEqual(blind[0].map.spots.map(({ id }) => id).sort(), WORLDS[0].map.spots.map(({ id }) => id).sort());
    assert.equal(getVisibleTownWorld(townPlayer({ loc: '고요한 숲', challengeModifiers: ['blindMap'] })), null);
});

test('필드의 걷는 칸 · 노드 칸은 고정값 그대로다(사냥 지역 전부)', () => {
    const hash = createHash('sha256');
    // 굴(버려진 광산)은 횃불대 앞에서 조우가 먼저 터지지 않아 노드로 이어지는 칸이 다르다(LIVING_LOOP_SPEC §2) — 나머지는 이전 값 그대로다
    const others = createHash('sha256');
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const road = generateFieldRoad(generateFieldNodeMap(loc, 4242, DB.MAPS[loc].level, DB.MAPS[loc].exits ?? [], 'plain'));
        const line = JSON.stringify([loc, [...getWalkableFieldTiles(road)].sort((a, b) => a - b).map((tile) => [tile, getFieldTileNode(road, tile)])]);
        hash.update(line);
        if (loc !== '버려진 광산') others.update(line);
    }
    assert.equal(others.digest('hex'), 'b0752b2d70940d28cd9f122c9e8dd75fba383a0642a5f905de9c9141b9005e8e');
    assert.equal(hash.digest('hex'), 'f8ce06ec8a0e436457ac3f98dc4bb252d26949a27e241f3ba6538b0443b39f47');
});

test('필드의 그림은 고정값과 화소까지 같다', () => {
    const hash = createHash('sha256');
    for (const loc of ['고요한 숲', '신성한 호수', '용암 지대']) {
        const map = buildFieldRoadTilemap(generateFieldRoad(generateFieldNodeMap(loc, 4242, DB.MAPS[loc].level, DB.MAPS[loc].exits ?? [], 'plain')));
        const walked = Object.values(map.routeCells).slice(0, 2);
        const chests = [{ cell: map.nodeCells[1], open: false }, { cell: map.nodeCells[2], open: true }];
        hash.update(loc);
        hash.update(paintFieldRoad(map, { biome: getFieldBiome(loc, DB.MAPS[loc]), walked, chests }).data);
    }
    assert.equal(hash.digest('hex'), '9c32006861bef45cb8726f3c94beb3c3b2ad561d3fb41595cffa47c2f81fee3a');
});

const GRASS_COLORS = new Set(Object.entries(FIELD_ROAD_PALETTE).filter(([key]) => key.startsWith('grass')).map(([, rgb]) => rgb.join()));

test('마을 그림: 난수 없이 같은 그림이고, 광장 안에 잔디 구멍이 없으며, 흙길이 문까지 이어진다', () => {
    const world = getTownWorld(HOME);
    const random = Math.random;
    Math.random = () => { throw new Error('그림이 게임 난수를 쓴다'); };
    let pixels;
    try {
        pixels = paintTown(world);
        assert.deepEqual(buildTownTilemap(world), buildTownTilemap(world));
    } finally {
        Math.random = random;
    }
    const T = FIELD_ROAD_TILE_PX;
    assert.equal(pixels.width, world.road.width * T);
    assert.equal(pixels.height, (WORLD_SKIRT_TOP_ROWS + world.road.height + WORLD_SKIRT_BOTTOM_ROWS) * T);
    const isGrass = (x, y) => {
        const at = ((y + WORLD_SKIRT_TOP_ROWS * T) * pixels.width + x) * 4;
        return GRASS_COLORS.has([pixels.data[at], pixels.data[at + 1], pixels.data[at + 2]].join());
    };
    assert.ok(isGrass(5 * T + 24, 3 * T + 30) || isGrass(5 * T + 10, 3 * T + 40), '잔디 색을 알아본다(판별 확인)');
    const paved = (col, row) => '=W'.includes(getTownMark(world.map, col, row) || ' ');
    let checked = 0;
    world.map.rows.forEach((line, row) => [...line].forEach((mark, col) => {
        const inside = [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => paved(col + dx, row + dy)));
        if (!inside) return;
        checked += 1;
        for (let y = 0; y < T; y += 1) for (let x = 0; x < T; x += 1) assert.ok(!isGrass(col * T + x, row * T + y), `광장 (${col}, ${row})에 잔디가 있다`);
    }));
    assert.ok(checked >= 5, `광장 안쪽 칸 ${checked}`);
    for (const { spot, footprint } of world.places) {
        const x = Math.round((footprint.col + footprint.w / 2) * T);
        const top = (footprint.row + footprint.h) * T;
        for (let y = top - 3; y < top + T / 2; y += 1) assert.ok(!isGrass(x, y), `${spot.name}의 문과 길 사이에 잔디가 있다`);
    }
});

test('다른 마을도 서로 다른 그림이고, 물가에서 끝난 땅은 바깥도 물이다', () => {
    const digest = (pixels) => createHash('sha256').update(pixels.data).digest('hex');
    assert.equal(new Set(WORLDS.map((world) => digest(paintTown(world)))).size, WORLDS.length);
    for (const { map } of WORLDS) assert.equal(map.rows[map.exit[1]][map.exit[0]], '#', `${map.loc}: 나가는 길은 아래 끝까지 이어진다`);
    for (const world of WORLDS) {
        const ground = extendRoadTilemap(buildTownTilemap(world)).ground;
        const width = world.road.width;
        const [bottom, top] = [ground.slice(-width), ground.slice(0, width)];
        world.map.rows.at(-1).split('').forEach((mark, col) => assert.equal(bottom[col], mark === '#' ? 'path' : mark === '~' ? 'water' : 'grass', `${world.map.loc} 아래 ${col}`));
        world.map.rows[0].split('').forEach((mark, col) => assert.equal(top[col], mark === '~' ? 'water' : 'grass', `${world.map.loc} 위 ${col}`));
    }
});

test('돌아온 자의 문은 시작의 마을에만 있다', () => {
    const fallen = { stats: { deaths: 3 }, eventChainProgress: {} };
    assert.equal(getTownLine(townPlayer(fallen), 'story', openAll()), TOWN_TALK.STORY_DEATHS);
    assert.equal(getTownLine(townPlayer({ ...fallen, loc: '북부 요새' }), 'story', openAll()), TOWN_TALK.STORY_IDLE);
    assert.equal(getTownLine(townPlayer({ ...fallen, challengeModifiers: ['blindMap'] }), 'story', openAll()), TOWN_TALK.STORY_IDLE, '길 잃은 여행이면 그 말이 어디인지 알려 준다');
});

test('집 넷은 지붕 색이 서로 다르다', () => {
    const roofs = ['inn', 'smithy', 'hall', 'shop'].map((look) => {
        const { px, w } = getTownHouseSprite(look);
        const counts = new Map();
        px.slice(0, w * 50).forEach((key) => key && counts.set(key, (counts.get(key) ?? 0) + 1));
        return [...counts].filter(([key]) => key !== 'outline').sort((a, b) => b[1] - a[1])[0][0];
    });
    assert.equal(new Set(roofs).size, 4, roofs.join(' · '));
});

test('마을마다 그 마을의 사람들이 서 있다 — 시트가 있고, 맡은 일이 같으면 칸도 같다', () => {
    const sheets = Object.values(TOWN_MAPS).map(({ loc, spots }) => {
        const [name] = new Set(spots.map(({ person }) => person.sheet));
        assert.ok(spots.every(({ person }) => person.sheet === name), `${loc}: 한 마을 사람이다`);
        const sheet = getSpriteSheet('town', name);
        assert.ok(sheet, `${loc}: 그림이 있다`);
        assert.deepEqual(spots.map(({ person }) => person.cell), spots.map((_, index) => index), loc);
        assert.equal(spots.length, sheet.frames, `${loc}: 남거나 모자란 사람이 없다`);
        return name;
    });
    assert.equal(new Set(sheets).size, sheets.length, '마을마다 다른 사람이다');
    // 그림의 칸 순서는 생성 프롬프트의 순서다(scripts/world_people_sprites.py) — 자리 순서를 바꾸면 여관에 대장장이가 선다
    assert.deepEqual(TOWN_MAPS[HOME].spots.map(({ id }) => id), ['rest', 'quests', 'market', 'class', 'craft', 'mirror', 'crystal', 'trial', 'story']);
});

test('화면: 사람은 자기 칸의 그림으로 선다', () => {
    const html = renderTown();
    const cells = [...html.matchAll(/data-testid="town-person-(\w+)".*?sprites\/town\/(\w+)\.png.*?--ae-walk-row:(-?\d+)px;--ae-walk-cell:0px/gsu)].map(([, id, sheet, x]) => [id, sheet, Number(x)]);
    const [width] = getSpriteSheet('town', 'start').cell;
    assert.deepEqual(cells, TOWN_MAPS[HOME].spots.map(({ id }, index) => [id, 'start', index === 0 ? 0 : -index * width]));
});

test('마을 사람의 말은 지금 상태를 옮긴다 — 이유 · 임무 · 이야기 일지', () => {
    const player = townPlayer();
    const reason = '아직 전직할 수 없습니다.';
    assert.equal(getTownLine(player, 'class', { available: false, reason }), reason, '열 수 없으면 이유가 먼저다');
    assert.equal(getTownLine(player, 'class', { available: false }), TOWN_TALK.CLASS_WAIT);
    assert.equal(getTownLine(player, 'class', { available: true }), TOWN_TALK.CLASS);
    assert.equal(getTownLine(player, 'class', { available: true, ready: false }), TOWN_TALK.CLASS_WAIT, '화면은 열리지만 아직 전직할 수 없다');
    assert.equal(getTownLine(player, 'craft', { available: true, ready: false }), TOWN_TALK.CRAFT);
    assert.equal(getTownLine(player, 'craft', { available: true, ready: true }), TOWN_TALK.CRAFT_READY);
    const full = getEffectiveMaxHp(player);
    for (const [hp, line] of [[1, TOWN_TALK.REST_TIRED], [full - 1, TOWN_TALK.REST_ROOM], [full, TOWN_TALK.REST_READY]]) {
        assert.equal(getTownLine({ ...player, hp }, 'rest', { available: true }), line, `생명 ${hp}/${full}`);
    }
    assert.equal(getTownLine(player, 'leave'), null);
    assert.equal(getTownLine(player, 'story'), TOWN_TALK.STORY_IDLE);
    assert.equal(getTownLine({ ...player, stats: { ...player.stats, deaths: 1 } }, 'story'), TOWN_TALK.STORY_DEATHS);
    const chain = EVENT_CHAINS.find(({ steps }) => steps[1] && !steps[1].minAbyssFloor);
    const told = townPlayer({ eventChainProgress: { [chain.id]: 1 } });
    const [next] = buildChainJournal(told.eventChainProgress, undefined, told.stats?.claimedQuestIds).filter(({ nextLoc }) => nextLoc);
    assert.ok(next, '일지에 다음 걸음이 있다(판별 확인)');
    assert.equal(getTownLine(told, 'story'), TOWN_TALK.STORY_NEXT(next.label, next.nextLoc), '일지의 다음 걸음과 같은 말이다');
});

const renderTown = (props = {}, player = townPlayer()) => renderStatic(createElement(TownWorldView, {
    player, facilityStates: openAll(), onFacility: () => undefined, onLeave: () => undefined, ...props,
}));

test('화면: 시설마다 이름표와 읽기 이름이 있는 44px 단추가 있고, 열리지 않은 시설은 단추도 사람도 없다', () => {
    const states = openAll({ quests: { available: true, badge: 3 }, class: { available: false, reason: '아직 전직할 수 없습니다.' }, trial: undefined });
    const html = renderTown({ facilityStates: states });
    for (const { spot } of getTownWorld(HOME).places) {
        const tag = html.match(new RegExp(`<button[^>]*data-testid="town-door-${spot.id}"[^>]*>`, 'u'))?.[0];
        if (spot.id === 'trial') {
            assert.equal(tag, undefined);
            assert.ok(!html.includes('data-testid="town-person-trial"'));
            continue;
        }
        assert.ok(tag?.includes('min-h-11') && tag.includes('min-w-11'), spot.id);
        assert.ok(tag.includes(`aria-label="${spot.name}`), tag);
        assert.ok(sliceElementByTestId(html, `town-door-${spot.id}`).includes(spot.name));
        assert.ok(html.includes(`data-testid="town-person-${spot.id}"`));
    }
    assert.ok(html.includes('aria-label="게시판 · 임무 · 3건"'));
    assert.ok(html.includes('aria-label="훈련장 · 전직 · 아직 전직할 수 없습니다."'));
    assert.ok(html.includes(`aria-label="남쪽 길 · ${TOWN_WORLD_TEXT.LEAVE_ACTION}"`));
    assert.equal(sliceElementByTestId(html, 'town-badge-quests'), '3');
    for (const [, px] of html.matchAll(/text-\[(\d+)px\]/gu)) assert.ok(Number(px) >= 11, `${px}px`);
});

test('화면: 문 앞에 서면 그 사람이 말하고, 다른 것이 열리면 마을은 입력을 받지 않는다', () => {
    const near = renderTown({ startAt: 'rest' });
    assert.ok(near.includes('data-town-near="rest"'));
    assert.equal(sliceElementByTestId(near, 'town-world-status'), TOWN_TALK.REST_ROOM);
    assert.ok(!renderTown().includes('data-town-near'), '입구는 아무의 문 앞도 아니다');
    const inert = renderTown({ startAt: 'rest', inert: true });
    assert.match(inert, /<section[^>]* inert=""/u);
    assert.ok(!inert.includes('town-bubble'));
    const blind = renderTown({}, townPlayer({ challengeModifiers: ['blindMap'] }));
    assert.ok(blind.includes('data-testid="town-world"') && !blind.includes('시작의 마을'), '길 잃은 여행의 마을은 이름을 말하지 않는다');
    assert.equal(renderTown({}, townPlayer({ loc: '고요한 숲' })), '');
});

const STEP_MS = 6;
const mountTown = async ({ states = openAll(), inert = false } = {}) => {
    const world = getTownWorld(HOME);
    const calls = [];
    const useTown = (props) => {
        const walk = useTownWalk({ world, start: world.entrance, inert: props.inert, stepMs: STEP_MS, reducedMotion: true });
        const visits = useTownVisits({
            // `walking`은 칸은 닿았고 그림이 아직 걷는 사이다
            world, walk, near: props.walking ? null : getTownSpotAt(world, walk.tile), inert: props.inert, facilityStates: states,
            onFacility: (id) => calls.push(`open:${id}`), onLeave: () => calls.push('leave'), onNearChange: (id) => calls.push(`near:${id}`),
        });
        return { walk, visits };
    };
    const town = await mountHook(useTown, { inert });
    const waitFor = async (check) => {
        for (let tries = 0; tries < 400 && !check(); tries += 1) await new Promise((resolve) => { setTimeout(resolve, 5); });
        assert.ok(check(), `기다리던 일이 없다: ${calls.join(' ')}`);
    };
    const standAt = (id) => waitFor(() => town.value().walk.tile === getTownSpotTile(world, id));
    return { world, calls, town, waitFor, standAt };
};

test('건물을 누르면 걸어가 닿은 순간 한 번 열고, 그 앞에서 다시 누르면 곧바로 연다', async () => {
    const { calls, town, standAt } = await mountTown();
    await town.run(() => town.value().visits.goTo('rest'));
    assert.equal(town.value().visits.heading, 'rest');
    assert.deepEqual(calls, [], '걷는 동안에는 열지 않는다');
    await standAt('rest');
    assert.deepEqual(calls, ['near:rest', 'open:rest']);
    assert.equal(town.value().visits.heading, null);
    await town.run(() => town.value().visits.goTo('rest'));
    assert.deepEqual(calls, ['near:rest', 'open:rest', 'open:rest']);
    await town.unmount();
});

test('가는 길에 다른 데로 걸으면 열지 않고, 스스로 걸어가 선 시설은 알리기만 한다', async () => {
    const { world, calls, town, standAt } = await mountTown();
    await town.run(() => town.value().visits.goTo('craft'));
    const to = getTownSpotTile(world, 'quests');
    await town.run(() => town.value().visits.driveFreely(createTapDriver(() => town.value().visits.walkMap, to, () => undefined)));
    assert.equal(town.value().visits.heading, null);
    await standAt('quests');
    assert.deepEqual(calls, ['near:quests']);
    await town.unmount();
});

test('열 수 없는 시설은 앞까지 가서 서기만 하고, 다른 것이 열린 동안에는 걷지 않는다', async () => {
    const { calls, town, standAt } = await mountTown({ states: openAll({ crystal: { available: false, reason: '이유' } }) });
    await town.run(() => town.value().visits.goTo('crystal'));
    await standAt('crystal');
    await town.run(() => town.value().visits.goTo('crystal'));
    assert.deepEqual(calls, ['near:crystal']);
    await town.render({ inert: true });
    const at = town.value().walk.tile;
    await town.run(() => town.value().visits.goTo('rest'));
    await new Promise((resolve) => { setTimeout(resolve, STEP_MS * 6); });
    assert.equal(town.value().walk.tile, at);
    assert.equal(town.value().visits.heading, null);
    await town.unmount();
});

test('마지막 한 걸음을 걷는 사이에 다른 것이 열리면 그 뒤에서 시설을 열거나 떠나지 않는다', async () => {
    for (const id of ['rest', 'leave']) {
        const { calls, town, standAt } = await mountTown();
        await town.render({ inert: false, walking: true });
        await town.run(() => town.value().visits.goTo(id));
        await standAt(id);
        await town.render({ inert: true, walking: true });
        await town.render({ inert: true, walking: false });
        assert.deepEqual(calls, [`near:${id}`]);
        assert.equal(town.value().visits.heading, null);
        await town.unmount();
    }
});

test('남쪽 길 끝을 밟으면 떠난다 — 어떻게 걸어왔든, 머무른 뒤 다시 눌러도', async () => {
    const { world, calls, town, standAt } = await mountTown();
    await town.run(() => town.value().visits.driveFreely(createTapDriver(() => town.value().visits.walkMap, world.exit, () => undefined)));
    await standAt('leave');
    assert.deepEqual(calls, ['near:leave', 'leave']);
    await town.run(() => town.value().visits.goTo('leave'));
    assert.deepEqual(calls, ['near:leave', 'leave', 'leave']);
    await town.unmount();
});
