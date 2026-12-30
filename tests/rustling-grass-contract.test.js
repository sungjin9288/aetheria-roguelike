import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodePng } from '../scripts/pngPixels.mjs';
import { COMPANIONS } from '../src/data/companions.ts';
import { GOLD_TINT_SPECIES, RUSTLE_CHANCE } from '../src/data/companionLife.ts';
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { GS } from '../src/reducers/gameStates.ts';
import { INITIAL_STATE, gameReducer } from '../src/reducers/gameReducer.ts';
import { joinCompanion } from '../src/systems/companion.ts';
import { getCompanionLook, getWalkingCompanion } from '../src/systems/companionGrowth.ts';
import { getCompanionReach, resolveReach } from '../src/systems/companionReach.ts';
import { planClimb } from '../src/systems/fieldClimb.ts';
import { createFieldMapState } from '../src/systems/fieldMapWalk.ts';
import { getFieldNodeLayout } from '../src/systems/fieldNodeState.ts';
import { generateFieldRoad } from '../src/systems/fieldRoad.ts';
import { getWalkableFieldTiles } from '../src/systems/fieldTileWalk.ts';
import { stampSliceEnemy } from '../src/systems/fieldClimb.ts';
import { getTintClass, planRustle, tintRustled } from '../src/systems/rustlingGrass.ts';
import { getMonsterVisual } from '../src/utils/monsterVisuals.ts';
import { getStillSrc } from '../src/utils/spriteArt.ts';

/** 흔들리는 풀숲(2026-12-31, COMPANION_LOOP_SPEC §7.3) — 드물고, 자리는 지도 씨앗이 정하며, 그 조우의 일반 몬스터는 색만 다르다. */
const FOREST = '고요한 숲';
const NOW = 1_780_000_000_000;
const makePlayer = (extra = {}) => ({ ...structuredClone(INITIAL_STATE.player), name: '시험자', level: 10, hp: 500, maxHp: 500, mp: 50, maxMp: 50, loc: FOREST, ...extra });
const stateOf = (player) => ({ ...structuredClone(INITIAL_STATE), player, gameState: GS.COMBAT });
const makeFoe = (extra = {}) => ({ name: '늑대', baseName: '늑대', level: 5, hp: 100, maxHp: 100, atk: 10, def: 0, exp: 5, gold: 5, pattern: { guardChance: 0, heavyChance: 0 }, ...extra });

const mapOf = (loc, seed) => {
    const field = { ...createFieldMapState(makePlayer({ loc }), loc), seed };
    const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
    return { field, layout, road: generateFieldRoad(layout) };
};
/** 흔들리는 조우에 선 플레이어 */
const atRustle = (extra = {}) => {
    for (let seed = 1; seed < 400; seed += 1) {
        const { field, layout, road } = mapOf(FOREST, seed);
        const spot = planRustle(layout, road);
        if (spot) return { spot, player: makePlayer({ fieldMap: { ...field, pos: spot.nodeId, visited: [0, spot.nodeId] }, ...extra }), layout };
    }
    throw new Error('흔들리는 지도가 없다');
};

test('[자리] 드물고, 있으면 조우가 터지는 걷는 풀숲 한 칸이며, 무리의 층이 아니고, 같은 지도면 언제나 같다', () => {
    let found = 0;
    let maps = 0;
    for (const loc of BALANCE.FIELD_MAP_REGIONS) for (let seed = 1; seed <= 20; seed += 1) {
        const { layout, road } = mapOf(loc, seed * 7_919);
        const spot = planRustle(layout, road);
        maps += 1;
        assert.deepEqual(planRustle(layout, road), spot);
        if (!spot) continue;
        found += 1;
        assert.equal(road.meetTiles[spot.tile], spot.nodeId);
        assert.ok(getWalkableFieldTiles(road).has(spot.tile) && road.tiles[spot.tile].grass);
        assert.equal(layout.nodes[spot.nodeId].kind, 'encounter');
        assert.ok(!planClimb(layout).packFloors.includes(layout.nodes[spot.nodeId].row));
    }
    const share = found / maps;
    assert.ok(share > RUSTLE_CHANCE * 0.6 && share < RUSTLE_CHANCE * 1.3, `${found}/${maps}`);
});

test('[색] 흔들리던 조우의 일반 몬스터만 색이 다르다 — 정예 · 보스 · 우두머리 · 지킴이 · 다른 노드 · 시련 · 길 지도를 끈 게임은 같은 참조다', () => {
    const { player, layout } = atRustle();
    const foe = makeFoe();
    assert.deepEqual(tintRustled(player, foe), { ...foe, tinted: true });
    for (const extra of [{ isElite: true }, { isBoss: true }, { huntChampion: { region: FOREST } }, { climbGuardian: true }, { phase2: {} }]) {
        const other = makeFoe(extra);
        assert.equal(tintRustled(player, other), other, JSON.stringify(extra));
    }
    const elsewhere = layout.nodes.find(({ id, kind }) => kind === 'encounter' && id !== player.fieldMap.pos).id;
    for (const extra of [
        { fieldMap: { ...player.fieldMap, pos: elsewhere } }, { fieldMap: null }, { loc: '시작의 마을' }, { settings: { fieldRoadPrototype: false } }, { trialRun: { day: '2026-12-31', map: 1 } },
    ]) assert.equal(tintRustled({ ...player, ...extra }, foe), foe, JSON.stringify(extra));
});

test('[나타남] 적이 나타나는 전이가 색을 싣고, 수치 · 나머지 상태는 색이 없을 때와 같다', () => {
    const { player } = atRustle();
    const next = gameReducer(stateOf(player), { type: AT.SET_ENEMY, payload: makeFoe() });
    const { tinted, ...rest } = next.enemy;
    assert.equal(tinted, true);
    assert.deepEqual(rest, stampSliceEnemy(player, makeFoe()));
    // 같은 적의 갱신은 색을 다시 정하지 않는다
    const moved = { ...next, player: { ...next.player, fieldMap: null } };
    assert.equal(gameReducer(moved, { type: AT.SET_ENEMY, payload: (enemy) => ({ ...enemy, hp: 1 }) }).enemy.tinted, true);
});

test('[데려오기] 때 · 확률은 색과 무관하고, 데려오면 그 종의 색이 남는다', () => {
    const base = makePlayer();
    for (const tinted of [false, true]) {
        const enemy = { ...stampSliceEnemy({ ...base, fieldMap: createFieldMapState(base, FOREST) }, makeFoe()), ...(tinted ? { tinted } : {}) };
        const player = { ...base, fieldMap: createFieldMapState(base, FOREST) };
        const reach = getCompanionReach(player, enemy);
        assert.equal(reach.chance, COMPANIONS['늑대'].chance);
        const joined = joinCompanion(player, '늑대', tinted);
        assert.deepEqual(getWalkingCompanion(joined), { name: '늑대', look: { scale: 1, tinted } });
        assert.equal(Object.hasOwn(joined.companions, 'tinted'), tinted);
        assert.equal(getCompanionLook(joinCompanion(joined, '슬라임'), '늑대').tinted, tinted);
        assert.equal(getCompanionLook(joinCompanion(joined, '슬라임'), '슬라임').tinted, false);
    }
    // 실제 손 내밀기 — 때를 맞춘 싸움에서 색이 이어진다
    const open = Array.from({ length: 200 }, (_, seed) => seed + 1).map((seed) => {
        const field = { ...createFieldMapState(base, FOREST), seed };
        return ['attack', 'heavy', 'guard'].flatMap((next) => DB.MAPS[FOREST].monsters.flatMap((name) => [1, 20, 100].map((hp) => ({
            player: { ...base, fieldMap: field },
            enemy: { ...makeFoe({ name, baseName: name, hp, actionCount: 3 }), slice: { sinceHeavy: 0, next }, tinted: true },
        }))));
    }).flat().find(({ player, enemy }) => getCompanionReach(player, enemy)?.open);
    const outcome = resolveReach(open.player, open.enemy, () => 0);
    assert.equal(outcome.kind, 'joined');
    assert.equal(getWalkingCompanion(outcome.player).look.tinted, true);
});

test('[저장] 깨진 색 목록은 없는 것으로 읽는다', () => {
    for (const tinted of [null, '늑대', 3, {}]) assert.equal(getCompanionLook(makePlayer({ companions: { active: '늑대', met: ['늑대'], tinted } }), '늑대').tinted, false);
    // 읽기만이 아니라 새로 데려올 때도 던지지 않는다
    for (const tinted of [null, '늑대', 3, {}, true]) assert.deepEqual(joinCompanion(makePlayer({ companions: { active: null, met: [], tinted } }), '늑대', true).companions.tinted, ['늑대']);
});

test('[처치] 쓰러지는 순간과 걸으며 벤 자리도 같은 색이다', () => {
    const { player } = atRustle({ job: '나이트', atk: 9_000 });
    const met = gameReducer(stateOf(player), { type: AT.SET_ENEMY, payload: makeFoe({ hp: 1, maxHp: 1 }) });
    const won = gameReducer(met, { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind: 'attack', seed: 1, now: NOW, expectedTurn: met.combatTurn } });
    assert.equal(won.combatFeedback?.defeatedEnemy?.tinted, true);
    const slashed = gameReducer(met, { type: AT.FIELD_SLASH, payload: { seed: 1, now: NOW } });
    assert.notEqual(slashed, met, '약한 적은 지도 위에서 벤다');
    assert.equal(slashed.combatFeedback?.slash?.tinted, true);
});

// ── 색의 차이 — CSS 필터(`src/index.css`)와 같은 행렬로 잰다 ──────────────────
const mul = (rows, [r, g, b]) => rows.map(([a, c, d]) => Math.min(1, Math.max(0, a * r + c * g + d * b)));
const saturate = (s) => [[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s], [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s], [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]];
const hueRotate = (deg) => {
    const [c, s] = [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)];
    return [
        [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928],
        [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283],
        [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072],
    ];
};
const sepia = (a) => [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]].map((row, y) => row.map((v, x) => a * v + (1 - a) * (x === y ? 1 : 0)));
const FUNCTIONS = { sepia, saturate, 'hue-rotate': hueRotate };
const readFilter = (css, name) => [...css.match(new RegExp(`\\.${name} \\{ filter: ([^;]+);`))[1].matchAll(/([a-z-]+)\((-?[\d.]+)(?:deg)?\)/g)].map(([, fn, value]) => FUNCTIONS[fn](Number(value)));
const toLab = (rgb) => {
    const [r, g, b] = rgb.map((v) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92));
    const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089]
        .map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116));
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

test('[색] 데려올 수 있는 모든 종이 원래 그림과 눈에 띄게 다르다(평균 색 차이 15 이상)', () => {
    const css = readFileSync('src/index.css', 'utf8');
    const filters = { 'is-tint-violet': readFilter(css, 'is-tint-violet'), 'is-tint-gold': readFilter(css, 'is-tint-gold') };
    for (const name of GOLD_TINT_SPECIES) assert.ok(COMPANIONS[name], name);
    const weak = Object.keys(COMPANIONS).map((name) => {
        const visual = getMonsterVisual(name);
        const { width, height, data } = decodePng(readFileSync(`public${getStillSrc('monster', visual.src)}`));
        const step = Math.max(1, Math.floor((width * height) / 3_000));
        let [sum, count] = [0, 0];
        for (let at = 0; at < width * height; at += step) {
            if (data[at * 4 + 3] < 160) continue;
            const rgb = [0, 1, 2].map((i) => data[at * 4 + i] / 255);
            const [a, b] = [toLab(rgb), toLab(filters[getTintClass(name)].reduce((color, matrix) => mul(matrix, color), rgb))];
            sum += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
            count += 1;
        }
        return { name, gap: sum / count };
    }).filter(({ gap }) => gap < 15);
    assert.deepEqual(weak, []);
});
