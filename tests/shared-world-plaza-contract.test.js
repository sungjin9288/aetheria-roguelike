import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import TownWorldView from '../src/components/town/TownWorldView.tsx';
import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { TOWN_GUESTS } from '../src/data/townLife.ts';
import { TOWN_MAPS } from '../src/data/townMaps.ts';
import { WANDERER_FAR_LEVEL, WANDERER_IDS, WANDERER_STAY_EXPLORES, WANDERERS } from '../src/data/wanderers.ts';
import { INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { withFieldSpurs } from '../src/systems/fieldSpur.ts';
import { getRoadTilePoint } from '../src/systems/fieldRoadMotion.ts';
import { findNearestFieldTile, getWalkableFieldTiles, isBesideTile } from '../src/systems/fieldTileWalk.ts';
import { getTownWorld, toTownTile } from '../src/systems/townWalk.ts';
import { getRoadWanderer, getTownWanderers, getWandererLine } from '../src/systems/wanderer.ts';
import { buildFieldRoadTilemap, getSolidRoadTiles } from '../src/utils/fieldRoadScene.ts';
import { getPlazaRankerLine, pickPlazaRankers } from '../src/utils/plazaRankers.ts';
import { findBesidePlace } from '../src/utils/townPeople.ts';
import { getTownVisitors } from '../src/utils/townVisitors.ts';
import { getSpriteSheet } from '../src/utils/spriteArt.ts';
import { renderStatic } from './helpers/render.ts';

/** 광장의 다른 모험가와 떠돌이(2026-12-30, docs/design/overhaul-2026-12/SHARED_WORLD_PLAN.md §4) */
const HOME = CONSTANTS.START_LOCATION;
const DAY = '2026-12-30';
const makePlayer = (over = {}) => ({ ...INITIAL_STATE.player, loc: HOME, ...over, stats: { ...INITIAL_STATE.player.stats, ...over.stats } });
const makeEntry = (uid, over = {}) => ({ uid, nickname: `모험가${uid}`, job: '나이트', level: 20, bestLevel: 40, prestigeRank: 2, abyssRecord: 12, activeTitle: null, ...over });
const ENTRIES = Array.from({ length: 12 }, (_, index) => makeEntry(`u${index}`));
const book = (entries = ENTRIES, uid = 'me') => ({ entries, uid, day: DAY });
const noRandom = (run) => {
    const original = Math.random;
    Math.random = () => { throw new Error('게임 난수를 썼다'); };
    try { return run(); } finally { Math.random = original; }
};

test('[자리] 방문자가 서는 넷은 서로 다른 빈 땅이나 길이고 길이 곁에 닿으며, 문 앞 · 길동무 · 손님 · 들고 나는 칸을 비켜 간다', () => {
    for (const [loc, map] of Object.entries(TOWN_MAPS)) {
        const world = getTownWorld(loc);
        const tiles = map.visitors.map((spot) => toTownTile(map, ...spot));
        const taken = new Set([
            ...world.places.map(({ door }) => door), world.entrance, world.exit, ...map.plaza.map((spot) => toTownTile(map, ...spot)),
            ...Object.values(TOWN_GUESTS).filter(({ home }) => home === loc).map(({ stand }) => toTownTile(map, ...stand)),
        ]);
        assert.equal(new Set(tiles).size, 4, loc);
        const walk = world.road.walkTiles;
        map.visitors.forEach(([col, row], index) => {
            assert.match(map.rows[row][col], /[.f=#]/, `${loc} ${col},${row}`);
            assert.ok(!taken.has(tiles[index]) && walk.some((at) => at !== tiles[index] && isBesideTile(world.road.width, tiles[index], at)), `${loc} ${col},${row}`);
        });
    }
});

test('[자리] 그 사람을 누르면 닿는 칸은 문 앞이 아니고, 길동무가 다 모인 광장에서도 거기서는 그 사람이 말한다', () => {
    for (const [loc, map] of Object.entries(TOWN_MAPS)) {
        const { road, places, entrance, exit } = getTownWorld(loc);
        const [visitors, plaza] = [map.visitors, map.plaza].map((spots) => spots.map((spot) => ({ tile: toTownTile(map, ...spot) })));
        const guests = Object.values(TOWN_GUESTS).filter(({ home }) => home === loc).map(({ stand }) => toTownTile(map, ...stand));
        for (const visitor of visitors) {
            const stand = findNearestFieldTile(road, getRoadTilePoint(road, visitor.tile));
            assert.ok(![...places.map(({ door }) => door), entrance, exit].includes(stand), `${loc}: ${visitor.tile} → ${stand}`);
            assert.ok(guests.every((guest) => !isBesideTile(road.width, guest, stand)), loc);
            assert.equal(findBesidePlace(road.width, [...plaza, ...visitors], stand), visitor, `${loc}: ${visitor.tile}`);
        }
    }
});

test('[자리] 여섯 마을 모두 플레이어가 몇이든 둘에서 넷이 서로 다른 칸에 서고, 떠돌이는 언제나 있다', () => {
    for (const loc of Object.keys(TOWN_MAPS)) {
        for (let count = 0; count <= 5; count += 1) {
            const places = noRandom(() => getTownVisitors(makePlayer({ loc }), getTownWorld(loc), book(ENTRIES.slice(0, count))));
            const rankers = places.filter(({ kind }) => kind === 'ranker');
            assert.equal(rankers.length, Math.min(3, count), `${loc} ${count}`);
            assert.equal(places.length - rankers.length, count >= 2 ? 1 : 2, `${loc} ${count}`);
            assert.equal(new Set(places.map(({ tile }) => tile)).size, places.length);
        }
        assert.ok(getTownVisitors(makePlayer({ loc }), getTownWorld(loc), null).every(({ kind }) => kind === 'wanderer'));
    }
});

test('[자리] 길 잃은 여행과 오늘의 시련에는 아무도 없다 — 누가 서 있는지가 위치를 말한다', () => {
    for (const over of [{ challengeModifiers: ['blindMap'] }, { trialRun: { day: DAY } }]) {
        assert.deepEqual(getTownVisitors(makePlayer(over), getTownWorld(HOME), book()), []);
        assert.deepEqual(getTownWanderers(makePlayer(over), HOME, 2), []);
    }
});

test('[순위표] 나는 빠지고 같은 사람은 한 번이며, 같은 날 같은 마을이면 같은 얼굴이고 날 · 마을이 다르면 달라진다', () => {
    const pick = (over = {}, entries = ENTRIES) => pickPlazaRankers(entries, { uid: 'u3', loc: HOME, day: DAY, count: 3, ...over }).map(({ uid }) => uid);
    assert.deepEqual(pick(), pick());
    assert.equal(pick({ count: 99 }).includes('u3'), false);
    assert.equal(pick({ count: 99 }, [...ENTRIES, ...ENTRIES]).length, 11);
    const faces = new Set(Array.from({ length: 8 }, (_, day) => pick({ day: `2026-12-${10 + day}` }).join()));
    assert.ok(faces.size > 4);
    assert.ok(new Set(Object.keys(TOWN_MAPS).map((loc) => pick({ loc }).join())).size > 3);
    // 순위가 바뀌어도 고른 얼굴은 그대로다
    assert.deepEqual(pick({}, [...ENTRIES].reverse()), pick());
    assert.deepEqual(pickPlazaRankers(null, { uid: null, loc: HOME, day: DAY, count: 3 }), []);
});

test('[순위표] 남이 쓴 문서는 우리 표에 있는 것만 보이고, 읽을 수 없는 줄은 세우지 않는다', () => {
    const read = (entry) => pickPlazaRankers([entry], { uid: 'me', loc: HOME, day: DAY, count: 3 })[0];
    for (const bad of [null, {}, makeEntry('a', { nickname: ' \u200b\u202e ' }), makeEntry('a', { nickname: 7 }), makeEntry('', {}), makeEntry('a', { job: '없는 직업' }), makeEntry('a', { job: 'constructor' }), makeEntry('a', { job: undefined })]) {
        assert.equal(read(bad), undefined, JSON.stringify(bad));
    }
    const dirty = read(makeEntry('a', { nickname: '가\u202e나\n다'.padEnd(60, '라'), activeTitle: '<b>운영자</b>', prestigeRank: 1e12, abyssRecord: -5, bestLevel: 'NaN' }));
    assert.equal(dirty.name, '가나다'.padEnd(20, '라'));
    assert.equal(dirty.title, null);
    assert.deepEqual([dirty.prestigeRank, dirty.abyssRecord, dirty.bestLevel], [CONSTANTS.LEADERBOARD_MAX_PRESTIGE_RANK, 0, 1]);
    const line = getPlazaRankerLine(dirty);
    assert.doesNotMatch(line, /운영자|NaN|undefined|null|심연/);
    assert.match(getPlazaRankerLine(read(makeEntry('a'))), /명예의 전당 1위.*계승 2.*12.*40/);
});

test('[말] 떠돌이는 여섯이고, 마을 · 길의 말이 새 여정 · 돌아온 여정 · 먼 여정마다 다르다', () => {
    assert.equal(WANDERER_IDS.length, 6);
    assert.equal(new Set(WANDERER_IDS.map((id) => WANDERERS[id].cell)).size, 6);
    const lines = WANDERER_IDS.flatMap((id) => ['town', 'road'].flatMap((place) => {
        const says = [{}, { stats: { deaths: 1 } }, { level: WANDERER_FAR_LEVEL }].map((over) => getWandererLine(makePlayer(over), id, place));
        assert.equal(new Set(says).size, 3, `${id} ${place}`);
        return says;
    }));
    assert.equal(new Set(lines).size, 36);
    // 두 줄 남짓한 말풍선이다
    for (const line of lines) assert.ok(line.length <= 60, line);
    const { frames, columns } = getSpriteSheet('actor', 'people');
    for (const id of WANDERER_IDS) assert.ok(WANDERERS[id].cell < (frames ?? columns ?? 12));
});

test('[마을] 탐험을 거듭하면 자리를 옮기고, 그 사이에는 같은 사람이 머문다', () => {
    const at = (explores, loc = HOME) => getTownWanderers(makePlayer({ stats: { explores } }), loc, 2).join();
    assert.equal(at(0), at(WANDERER_STAY_EXPLORES - 1));
    const stays = Array.from({ length: 12 }, (_, stay) => at(stay * WANDERER_STAY_EXPLORES));
    assert.ok(new Set(stays).size > 6);
    assert.equal(new Set(Object.keys(TOWN_MAPS).map((loc) => getTownWanderers(makePlayer(), loc, 1)[0])).size, 6);
});

test('[길] 떠돌이는 길 바로 옆 빈 칸에 서고, 길동무 · 샛길의 열림이 바뀌어도 그 자리다', () => {
    let seen = 0;
    let maps = 0;
    noRandom(() => {
        for (const loc of BALANCE.FIELD_MAP_REGIONS) for (let explores = 0; explores < 6; explores += 1) {
            const player = makePlayer({ loc, level: 20, stats: { explores } });
            const field = createFieldMapState(player, loc);
            const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
            const plain = generateFieldRoad(layout);
            const walked = { ...field, visited: layout.nodes.map(({ id }) => id), caches: layout.nodes.map(({ id }) => id), sluice: true };
            const read = (road, who = player) => getRoadWanderer(who, layout, road, getSolidRoadTiles(road, buildFieldRoadTilemap(road)));
            const road = withFieldSpurs(plain, layout, null);
            const base = read(road);
            maps += 1;
            for (const work of ['thicket', 'boulder', 'glow', 'freeze', 'scent', 'altar']) assert.deepEqual(read(withFieldSpurs(plain, layout, work, walked)), base, `${loc} ${explores} ${work}`);
            assert.equal(read(road, { ...player, challengeModifiers: ['blindMap'] }), null);
            if (!base) continue;
            seen += 1;
            const walkable = getWalkableFieldTiles(road);
            assert.equal(walkable.has(base.tile), false);
            assert.ok(walkable.has(base.tile + (base.facing === 'right' ? 1 : -1)), `${loc} ${explores}`);
            assert.ok(!road.nodeTiles.includes(base.tile));
            // 상자 · 샛길의 문 바로 곁에 서서 그것을 가리지 않는다
            for (const { gateTile, cacheTile } of road.spurs) assert.ok(![gateTile, cacheTile].some((at) => isBesideTile(road.width, at, base.tile)), `${loc} ${explores} 샛길`);
            assert.ok(isBesideTile(road.width, base.tile, findNearestFieldTile(road, getRoadTilePoint(road, base.tile))), `${loc} ${explores}`);
        }
    });
    assert.ok(seen / maps > 0.2 && seen / maps < 0.5, `${seen}/${maps}`);
});

test('[마을] 곁의 여럿 가운데 가장 가까운 사람이 말하고, 거리가 같으면 앞의 것이다', () => {
    const width = 13;
    const at = 5 * width + 5;
    const pick = (...tiles) => findBesidePlace(width, tiles.map((tile) => ({ tile })), at)?.tile ?? null;
    assert.equal(pick(at + width + 1, at + 1), at + 1);
    assert.equal(pick(at - 1, at + 1), at - 1);
    assert.equal(pick(at + 2, at + width * 2), null);
});

test('[화면] 이름표가 누구인지 가르고, 화면 읽기에는 그림이 아니라 알림 줄로만 나온다', () => {
    const html = renderStatic(createElement(TownWorldView, { player: makePlayer(), world: getTownWorld(HOME), guestBook: book([makeEntry('a', { nickname: '<img src=x>' })]), facilityStates: {}, onFacility() {}, onLeave() {} }));
    assert.equal((html.match(/data-testid="town-visitor"/g) ?? []).length, 3);
    assert.equal((html.match(/data-visitor-kind="ranker"/g) ?? []).length, 1);
    assert.doesNotMatch(html, /<img src=x>/);
    assert.match(html, /aria-hidden="true" data-testid="town-visitor"/);
});

test('[부재] 표시 계층이다 — 게임 난수 · 저장 · 새 순위표 읽기가 없다', () => {
    for (const file of ['src/systems/wanderer.ts', 'src/utils/plazaRankers.ts', 'src/utils/townVisitors.ts', 'src/data/wanderers.ts']) {
        assert.doesNotMatch(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), /actionRng|Math\.random|dispatch|from '[^']*(?:firestore|firebase|storage)/i, file);
    }
});
