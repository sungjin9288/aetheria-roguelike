import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { decodePng } from '../scripts/pngPixels.mjs';
import { buildSheet, buildStill, readFrames, removeBackground } from '../scripts/build_character_sprites.mjs';
import { HERO_POSE, MONSTER_POSE, SPRITE_SHEETS, SPRITE_STILLS, STILL_CANVAS, WALK_FRAMES, WALK_ROW } from '../src/data/spriteSheets.ts';
import { CLASSES } from '../src/data/classes.ts';
import { DB } from '../src/data/db.ts';
import { getAvatarSpriteCandidates } from '../src/utils/avatarSpriteCandidates.ts';
import { getMonsterVisual } from '../src/utils/monsterVisuals.ts';
import { getCounterStagger } from '../src/utils/combatPresentation.ts';
import { getStagePoseCues, getStageTurnMotion, isStageCast } from '../src/utils/combatStageMotion.ts';
import { getStageHeroArt, getStageMonsterArt } from '../src/utils/combatStageLayout.ts';
import { getStageSheetSrcs } from '../src/hooks/useStageSheetPreload.ts';
import { getSpriteSheet, getSpriteSheetSrcs, getStillSrc, getStillSrcs } from '../src/utils/spriteArt.ts';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const kindOf = (src) => src.split('/').at(-2);
const readSheet = async (src) => decodePng(await readFile(path.join(PUBLIC, src)));
const isSolid = (art, x, y) => art.data[(y * art.width + x) * 4 + 3] > 127;

/** 칸 하나의 화소 열쇠 — 비교와 자리 재기에 쓴다 */
const cellPixels = (art, index, [w, h], fromY = 0) => {
    const out = [];
    for (let y = fromY; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            const i = (y * art.width + index * w + x) * 4;
            out.push(isSolid(art, index * w + x, y) ? (art.data[i] << 16) | (art.data[i + 1] << 8) | art.data[i + 2] : -1);
        }
    }
    return out;
};
const countDiff = (a, b) => a.reduce((n, value, i) => n + (value === b[i] ? 0 : 1), 0);

/** 시트 전수를 보고 어긋난 것을 한 번에 모은다 — 다시 만들 목록이 한 번에 나온다 */
const collectProblems = async (kinds, inspect) => {
    const problems = [];
    for (const src of getSpriteSheetSrcs().filter((item) => kinds.includes(kindOf(item)))) {
        const expect = (ok, line) => { if (!ok) problems.push(`${src} ${line}`); };
        inspect(await readSheet(src), kindOf(src), expect);
    }
    return problems;
};

test('동작 시트 파일은 표와 같고 규격의 크기다', async () => {
    const srcs = getSpriteSheetSrcs();
    assert.ok(srcs.length > 0);
    const files = (await Promise.all(Object.keys(SPRITE_SHEETS).map(async (kind) => (
        (await readdir(path.join(PUBLIC, 'assets/sprites', kind))).filter((name) => name.endsWith('.png')).map((name) => `/assets/sprites/${kind}/${name}`)
    )))).flat();
    assert.deepEqual([...srcs].sort(), files.sort());
    for (const src of srcs) {
        const { cell, cols, rows } = SPRITE_SHEETS[kindOf(src)];
        const art = await readSheet(src);
        assert.deepEqual([art.width, art.height], [cell[0] * cols * rows, cell[1]], src);
    }
});

test('정지 그림은 시트마다 한 장씩 있고, 칸 안에 꽉 차며 발이 바닥 줄에 닿는다', async () => {
    const srcs = getStillSrcs();
    const files = (await Promise.all(Object.keys(SPRITE_STILLS).map(async (kind) => (
        (await readdir(path.join(PUBLIC, 'assets/sprites/still', kind))).filter((name) => name.endsWith('.png')).map((name) => `/assets/sprites/still/${kind}/${name}`)
    )))).flat();
    assert.deepEqual([...srcs].sort(), files.sort());
    const { size, body, ground } = STILL_CANVAS;
    const problems = [];
    for (const src of srcs) {
        const art = await readSheet(src);
        const solid = cellPixels(art, 0, [size, size]).flatMap((value, i) => (value >= 0 ? [[i % size, Math.floor(i / size)]] : []));
        const [xs, ys] = [solid.map(([x]) => x), solid.map(([, y]) => y)];
        const [wide, tall] = [Math.max(...xs) - Math.min(...xs) + 1, Math.max(...ys) - Math.min(...ys) + 1];
        if (art.width !== size || art.height !== size) problems.push(`${src} 크기`);
        if (Math.max(wide, tall) < body - 4 || Math.max(wide, tall) > body) problems.push(`${src} 몸 ${wide}x${tall}`);
        if (Math.abs(Math.max(...ys) + 1 - ground) > 2) problems.push(`${src} 발`);
    }
    assert.deepEqual(problems, []);
});

test('모든 직업 · 모든 몬스터가 새 그림을 가진다', () => {
    const portraits = Object.keys(CLASSES).map((job) => [job, getAvatarSpriteCandidates({ job })[0]]);
    const without = [
        ...portraits.flatMap(([job, src]) => ['walk', 'battle'].filter((kind) => !getSpriteSheet(kind, src)).map((kind) => `${job} ${kind}`)),
        ...Object.keys(DB.MONSTERS).filter((name) => !getSpriteSheet('monster', getMonsterVisual(name)?.src)),
    ];
    assert.deepEqual(without, []);
    assert.equal(new Set(portraits.map(([, src]) => src)).size, portraits.length);
});

test('화면은 시트가 있는 그림만 정지 그림으로 바꾸고, 없는 그림은 받은 경로를 그대로 쓴다', () => {
    assert.equal(getStillSrc('monster', '/assets/monsters/catalog/slime.png'), '/assets/sprites/still/monster/slime.png');
    assert.equal(getStillSrc('hero', '/assets/avatars/canonical/warrior.png'), '/assets/sprites/still/hero/warrior.png');
    assert.equal(getStillSrc('stance', '/assets/avatars/canonical/warrior.png'), '/assets/sprites/still/stance/warrior.png');
    assert.equal(getStillSrc('monster', '/assets/monsters/catalog/__없는 그림__.png'), '/assets/monsters/catalog/__없는 그림__.png');
});

test('모든 칸에 그림이 있고 발이 같은 바닥선에 닿는다', async () => {
    const problems = await collectProblems(Object.keys(SPRITE_SHEETS), (art, kind, expect) => {
        const { cell, cols, rows, anchor } = SPRITE_SHEETS[kind];
        for (let index = 0; index < cols * rows; index += 1) {
            const pixels = cellPixels(art, index, cell);
            expect(pixels.filter((value) => value >= 0).length > 300, `${index}번 칸이 비었다`);
            const lowest = pixels.findLastIndex((value) => value >= 0);
            expect(Math.abs(Math.floor(lowest / cell[0]) + 1 - anchor[1]) <= 2, `${index}번 칸의 발이 바닥선에 없다`);
        }
    });
    assert.deepEqual(problems, []);
});

test('지도 위의 사람은 주인공과 키가 같고, 물건은 사람보다 크게 솟지 않는다', async () => {
    const { bodyRows } = SPRITE_SHEETS.walk;
    const problems = await collectProblems(['town', 'actor', 'prop'], (art, kind, expect) => {
        const { cell, cols, rows, anchor, frameRows, reference } = SPRITE_SHEETS[kind];
        for (let index = 0; index < cols * rows; index += 1) {
            const pixels = cellPixels(art, index, cell);
            const height = anchor[1] - Math.floor(pixels.findIndex((value) => value >= 0) / cell[0]);
            if (frameRows) expect(Math.abs(height - frameRows[index]) <= 2, `${index}번 물건의 키 ${height}`);
            // 창 · 모자는 머리 위로 솟고(town), 앉거나 쓰러진 사람은 낮다(actor의 기준 자세 밖)
            else expect(height <= bodyRows + 18 && (!reference.includes(index) || height >= bodyRows - 6), `${index}번 사람의 키 ${height}`);
        }
        expect(cols * rows === new Set(Array.from({ length: cols * rows }, (_, index) => cellPixels(art, index, cell).join())).size, '같은 그림이 두 칸에 있다');
    });
    assert.deepEqual(problems, []);
});

test('걷기는 발이 번갈아 나가고 앞 · 옆 · 뒤가 다르다', async () => {
    const { cell } = SPRITE_SHEETS.walk;
    const problems = await collectProblems(['walk'], (art, _kind, expect) => {
        const legs = (row, frame) => cellPixels(art, row * WALK_FRAMES + frame, cell, 44);
        for (const row of Object.values(WALK_ROW)) {
            expect(countDiff(legs(row, 0), legs(row, 2)) > 60, `${row}줄 — 두 걸음의 다리가 같다`);
            expect(countDiff(legs(row, 0), legs(row, 1)) > 60, `${row}줄 — 걸음과 모은 발이 같다`);
        }
        const body = (row) => cellPixels(art, row * WALK_FRAMES + 1, cell);
        expect(countDiff(body(WALK_ROW.down), body(WALK_ROW.up)) > 400, '앞뒤가 같다');
    });
    assert.deepEqual(problems, []);
});

/** 두 컷에서 바닥을 디딘 칸의 차이 — 앞 컷에만 닿은 가로 자리들과 뒤 컷에만 닿은 가로 자리들의 가운데가 떨어진 거리. 두 컷에 다 있는 지팡이 끝은 빠진다 */
const plantedShift = (art, first, second, { cell: [w], anchor: [, ground] }) => {
    const touches = (index) => new Set(Array.from({ length: w }, (_, x) => x).filter((x) => [1, 2, 3].every((up) => isSolid(art, index * w + x, ground - up))));
    const [a, b] = [touches(first), touches(second)];
    const middle = (xs) => (xs.length > 0 ? xs.reduce((sum, x) => sum + x, 0) / xs.length : NaN);
    return Math.abs(middle([...a].filter((x) => !b.has(x))) - middle([...b].filter((x) => !a.has(x))));
};

test('앞 · 뒤로 걸을 때 디딘 발이 왼쪽과 오른쪽으로 번갈아 나온다 — 네 컷이 같은 발이면 미끄러지는 것처럼 보인다', async () => {
    const problems = await collectProblems(['walk'], (art, _kind, expect) => {
        for (const row of [WALK_ROW.down, WALK_ROW.up]) {
            const shift = plantedShift(art, row * WALK_FRAMES, row * WALK_FRAMES + 2, SPRITE_SHEETS.walk);
            expect(shift >= 3, `${row}줄 — 디딘 발이 ${Number.isNaN(shift) ? '같은 자리다' : `${shift.toFixed(1)}칸만 옮겨 갔다`}`);
        }
    });
    assert.deepEqual(problems, []);
});

test('방향을 틀어도 키가 같다 — 앞 · 옆 · 뒤 줄의 머리 꼭대기가 같은 높이다', async () => {
    const { cell, anchor, bodyRows } = SPRITE_SHEETS.walk;
    // 머리는 몸 가운데의 좁은 띠에서 잰다 — 옆으로 솟은 지팡이 · 창은 키가 아니다.
    const headRowsOf = (art, index) => {
        const pixels = cellPixels(art, index, cell);
        const band = Array.from({ length: 9 }, (_, i) => anchor[0] - 4 + i);
        const top = Array.from({ length: cell[1] }, (_, y) => y).find((y) => band.filter((x) => pixels[y * cell[0] + x] >= 0).length >= 5);
        return anchor[1] - top;
    };
    const problems = await collectProblems(['walk'], (art, _kind, expect) => {
        for (const row of Object.values(WALK_ROW)) {
            const heights = Array.from({ length: WALK_FRAMES }, (_, frame) => headRowsOf(art, row * WALK_FRAMES + frame));
            const mean = heights.reduce((sum, height) => sum + height, 0) / WALK_FRAMES;
            expect(Math.abs(mean - bodyRows) <= 3, `${row}줄의 키가 ${mean}칸`);
        }
    });
    assert.deepEqual(problems, []);
});

test('전투 자세는 서로 다른 그림이다', async () => {
    const problems = await collectProblems(['battle', 'monster'], (art, kind, expect) => {
        const { cell } = SPRITE_SHEETS[kind];
        const poses = Object.values(kind === 'battle' ? HERO_POSE : MONSTER_POSE).map((index) => cellPixels(art, index, cell));
        poses.forEach((pose, i) => poses.slice(i + 1).forEach((other, j) => {
            expect(countDiff(pose, other) > 500, `${i}번과 ${i + 1 + j}번 자세가 같다`);
        }));
    });
    assert.deepEqual(problems, []);
});

test('무대는 시트가 있는 그림을 시트로, 없는 그림을 한 장으로 그린다', () => {
    const hero = getStageHeroArt('/assets/avatars/canonical/warrior.png');
    assert.equal(hero.frames, 6);
    assert.equal(hero.flip, false);
    assert.equal(hero.src, getSpriteSheet('battle', '/assets/avatars/canonical/warrior.png').src);
    const wolf = getStageMonsterArt('늑대');
    assert.equal(wolf.frames, 3);
    assert.equal(wolf.flip, false);
    assert.equal(getSpriteSheet('monster', '/assets/monsters/catalog/no-such.png'), null);
    assert.equal(getSpriteSheet('walk', null), null);
});

const FEEDBACK = { key: 'turn', kind: 'continue', enemyDamage: 0, strikeDamage: 0, playerHpDelta: 0, playerCrit: false, enemyHeavy: false, enemyActed: false, marks: [] };
/** 훅(`useStageTurnMotion`)과 같은 판정으로 만든 시간표 — 반격 박자 · 시전을 시험이 따로 정하지 않는다 */
const cuesFor = (extra, { defeated = false, ...options } = {}) => {
    const feedback = { ...FEEDBACK, strikeDamage: extra.enemyDamage ?? 0, ...extra };
    const { delayMs } = getCounterStagger(feedback, false, 1);
    return getStagePoseCues(
        getStageTurnMotion({ feedback, enemyMaxHp: 100, playerMaxHp: 100, defeated, enemyHeld: false, counterDelayMs: delayMs, timeScale: 1 }),
        { cast: isStageCast(feedback), defeated, timeScale: 1, ...options },
    );
};
const posesOf = (cues, actor) => cues.filter((cue) => cue.actor === actor).map((cue) => cue.pose);

test('내 공격은 들기 → 돌진 → 베기 → 대기이고 맞은 적은 닿는 순간 피격 자세다', () => {
    const cues = cuesFor({ enemyDamage: 20 });
    assert.deepEqual(posesOf(cues, 'hero'), ['windup', 'dash', 'strike', 'ready']);
    assert.deepEqual(posesOf(cues, 'enemy'), ['hurt', 'ready']);
    assert.equal(cues.find((cue) => cue.pose === 'strike').atMs, cues.find((cue) => cue.pose === 'hurt').atMs);
    assert.ok(cues.every((cue, i) => i === 0 || cue.atMs >= cues[i - 1].atMs), '시간 순이 아니다');
});

test('적의 반격은 적이 덤비고 주인공이 맞는다 — 피하면 주인공은 맞은 자세를 하지 않는다', () => {
    const hit = cuesFor({ enemyDamage: 20, enemyActed: true, playerHpDelta: -10 });
    assert.deepEqual(posesOf(hit, 'enemy'), ['hurt', 'ready', 'attack', 'ready']);
    assert.deepEqual(posesOf(hit, 'hero'), ['windup', 'dash', 'strike', 'ready', 'hurt', 'ready']);
    const dodged = cuesFor({ enemyActed: true, marks: [{ id: 'evade', target: 'hero' }] });
    assert.deepEqual(posesOf(dodged, 'enemy'), ['attack', 'ready']);
    assert.deepEqual(posesOf(dodged, 'hero'), []);
});

test('쓰러뜨린 적은 피격 자세로 남고, 때리지 않은 기술은 손을 뻗는다', () => {
    assert.deepEqual(posesOf(cuesFor({ enemyDamage: 200 }, { defeated: true }), 'enemy'), ['hurt']);
    assert.deepEqual(posesOf(cuesFor({}, { cast: true }), 'hero'), ['cast', 'ready']);
    const bledOut = cuesFor({ enemyDamage: 30, strikeDamage: 0, playerHpDelta: 40 }, { defeated: true });
    assert.deepEqual(posesOf(bledOut, 'hero'), ['cast', 'ready'], '물약을 쓴 차례의 지속 피해로는 덤비지 않는다');
    assert.deepEqual(posesOf(bledOut, 'enemy'), ['hurt'], '그 지속 피해로 쓰러진 적도 피격 자세로 쓰러진다');
    assert.deepEqual(cuesFor({}), []);
});

test('시전은 내가 쓴 것만이다 — 빗나간 공격 · 적의 방어와 회복 · 내가 얻은 상태이상에는 손을 뻗지 않는다', () => {
    const marked = (id, target) => cuesFor({ marks: [{ id, target }] });
    for (const mark of [['evade', 'enemy'], ['guard', 'enemy'], ['heal', 'enemy'], ['burn', 'hero'], ['blind', 'hero'], ['resist', 'hero'], ['relic', 'hero']]) {
        assert.deepEqual(marked(...mark), [], mark.join(' '));
    }
    for (const mark of [['fear', 'enemy'], ['poison', 'enemy'], ['power-up', 'hero']]) {
        assert.deepEqual(posesOf(marked(...mark), 'hero'), ['cast', 'ready'], mark.join(' '));
    }
    assert.deepEqual(posesOf(cuesFor({ playerHpDelta: 30 }), 'hero'), ['cast', 'ready'], '회복');
});

test('시전하는 사이 맞으면 피격 자세가 이어받아 제 길이를 채운다', () => {
    const power = { id: 'power-up', target: 'hero' };
    const hit = cuesFor({ enemyActed: true, playerHpDelta: -20, marks: [power] });
    assert.deepEqual(posesOf(hit, 'hero'), ['cast', 'hurt', 'ready'], '대기가 피격 자세를 끊지 않는다');
    const alone = cuesFor({ enemyActed: true, playerHpDelta: -20 });
    const readyAt = (cues) => cues.findLast((cue) => cue.actor === 'hero' && cue.pose === 'ready').atMs;
    assert.equal(readyAt(hit), readyAt(alone));
    const dodged = cuesFor({ enemyActed: true, marks: [power, { id: 'evade', target: 'hero' }] });
    assert.deepEqual(posesOf(dodged, 'hero'), ['cast', 'ready'], '피하면 시전을 마친다');
});

const MAGENTA = [255, 0, 255];
const GREEN = [0, 255, 0];
const INK = [20, 16, 24];
const paint = (width, height, background, rects) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) data.set([...background, 255], i * 4);
    for (const [x0, y0, w, h, rgb = INK] of rects) {
        for (let y = y0; y < y0 + h; y += 1) for (let x = x0; x < x0 + w; x += 1) data.set([...rgb, 255], (y * width + x) * 4);
    }
    return { width, height, data };
};

test('배경 지우기는 배경과 같은 계열의 옷을 남기고 배경에 닿은 테두리만 벗긴다', () => {
    for (const [background, cloth, fringe] of [[MAGENTA, [120, 40, 130], [130, 8, 132]], [GREEN, [40, 120, 40], [10, 130, 12]]]) {
        const out = removeBackground(paint(9, 9, background, [[2, 2, 5, 5], [4, 4, 1, 1, cloth], [2, 4, 1, 1, fringe]]));
        const alpha = (x, y) => out.data[(y * 9 + x) * 4 + 3];
        assert.equal(alpha(0, 0), 0);
        assert.equal(alpha(2, 4), 0, '테두리');
        assert.equal(alpha(4, 4), 255, '몸 안의 같은 계열 색');
        assert.equal(alpha(3, 3), 255);
    }
    const purple = removeBackground(paint(9, 9, GREEN, [[2, 2, 5, 5, [250, 20, 240]]]));
    assert.equal(purple.data[(4 * 9 + 4) * 4 + 3], 255, '초록 배경에서는 자홍색 몸이 남는다');
});

test('잘못 나온 시트는 이유와 함께 거부한다', () => {
    const bodies = [[30, 40, 60, 100], [130, 40, 60, 100], [230, 40, 60, 100]];
    const build = (rects, background = MAGENTA) => buildSheet(paint(320, 180, background, rects), SPRITE_SHEETS.monster);
    assert.deepEqual(build(bodies).problems, []);
    assert.throws(() => build(bodies.slice(0, 2)), /3개가 있어야/, '빠진 그림');
    assert.throws(() => build([[30, 40, 160, 100], bodies[2], [5, 5, 10, 10]]), /붙었을 수/, '붙은 그림');
    assert.throws(() => build([...bodies, [195, 40, 30, 100]]), /3개보다 많다/, '남는 그림');
    assert.throws(() => build([[0, 40, 60, 100], bodies[1], bodies[2]]), /잘렸다/, '가장자리');
    assert.throws(() => build([[10, 40, 40, 100], [55, 40, 40, 100], bodies[2]]), /자기 칸에 없다/, '몰린 그림');
    assert.throws(() => build(bodies, [250, 250, 250]), /배경이/, '흰 배경');
    assert.match(build([[30, 40, 40, 120], [112, 5, 90, 170], [240, 40, 40, 120]]).problems.join(), /칸 밖/, '칸을 넘친 그림');
});

test('뒤집힌 칸은 그 칸만 좌우로 바꾸고 발 자리는 그대로다', () => {
    const FACE = [200, 60, 60];
    const source = paint(320, 180, MAGENTA, [30, 130, 230].flatMap((x) => [[x, 40, 60, 100], [x + 4, 50, 12, 12, FACE]]));
    const { cell, anchor } = SPRITE_SHEETS.monster;
    const faceSide = (sheet, index) => {
        const at = cellPixels(sheet, index, cell).findIndex((value) => value === ((FACE[0] << 16) | (FACE[1] << 8) | FACE[2]));
        return at % cell[0] < anchor[0] ? 'left' : 'right';
    };
    const plain = buildSheet(source, SPRITE_SHEETS.monster).sheet;
    const flipped = buildSheet(source, SPRITE_SHEETS.monster, { mirror: [1] }).sheet;
    assert.deepEqual([0, 1, 2].map((index) => faceSide(plain, index)), ['left', 'left', 'left']);
    assert.deepEqual([0, 1, 2].map((index) => faceSide(flipped, index)), ['left', 'right', 'left']);
    for (const index of [0, 2]) assert.equal(countDiff(cellPixels(plain, index, cell), cellPixels(flipped, index, cell)), 0);
    const width = (sheet) => cellPixels(sheet, 1, cell).filter((value) => value >= 0).length;
    assert.equal(width(plain), width(flipped));
});

test('얼굴 돌리기는 정한 칸의 상자 안만 바꾼다 — 윤곽 · 몸 · 떨어진 조각 · 다른 칸은 그대로다', () => {
    const [EYE, BELT, SPARK] = [[200, 60, 60], [60, 60, 200], [200, 200, 60]];
    // 60x100 몸 셋 — 위 40줄이 머리(눈은 조금 오른쪽), 아래에 허리띠, 몸 밖에 떨어진 불티
    const source = paint(420, 180, MAGENTA, [30, 170, 310].flatMap((x) => [
        [x, 40, 60, 100], [x + 32, 54, 8, 8, EYE], [x + 40, 110, 12, 6, BELT], [x + 66, 50, 6, 6, SPARK],
    ]));
    const middleOf = ({ art, frame }, rgb) => {
        const xs = [...frame.pixels, ...frame.extra].filter((i) => rgb.every((value, c) => art.data[i * 4 + c] === value)).map((i) => i % art.width);
        return xs.reduce((sum, x) => sum + x, 0) / xs.length;
    };
    const plain = readFrames(source, SPRITE_SHEETS.monster);
    for (const turn of [{ by: 0.4 }, { flip: true }]) {
        const [head, attack] = readFrames(source, SPRITE_SHEETS.monster, { turn: { 0: { box: [0, 0, 1, 0.4], ...turn } } });
        const line = JSON.stringify(turn);
        assert.ok(middleOf(head, EYE) < middleOf(plain[0], EYE) - 8, `${line} 눈 ${middleOf(plain[0], EYE)} → ${middleOf(head, EYE)}`);
        assert.deepEqual([head.frame.box, head.frame.pixels.length], [plain[0].frame.box, plain[0].frame.pixels.length], `${line} 윤곽`);
        for (const rgb of [BELT, SPARK]) assert.equal(middleOf(head, rgb), middleOf(plain[0], rgb), `${line} 몸 · 조각`);
        assert.equal(middleOf(attack, EYE), middleOf(plain[1], EYE), `${line} 다른 칸`);
    }
});

test('머리를 좌우로 바꾼 자리는 비고, over면 원래 그림이 남아 목이 끊기지 않는다', () => {
    // 머리가 몸의 오른쪽 36화소에만 있다 — 바꾸면 왼쪽으로 가고 오른쪽 24화소가 빈다
    const source = paint(420, 180, MAGENTA, [30, 170, 310].flatMap((x) => [[x + 24, 40, 36, 40], [x, 80, 60, 60]]));
    const count = (flip) => readFrames(source, SPRITE_SHEETS.monster, { turn: { 0: { box: [0, 0, 1, 0.4], flip } } })[0].frame.pixels.length;
    const plain = readFrames(source, SPRITE_SHEETS.monster)[0].frame.pixels.length;
    assert.equal(count(true), plain);
    assert.equal(count('over'), plain + 24 * 40);
});

test('정지 그림은 지팡이를 들어도 몸통이 가운데 오고, 뒤집힌 칸은 뒤집힌 채로 자른다', () => {
    const [STAFF, FACE] = [[60, 200, 60], [200, 60, 60]];
    const source = paint(480, 180, MAGENTA, [60, 220, 380].flatMap((x) => [[x, 40, 40, 100], [x - 30, 90, 32, 6, STAFF], [x + 2, 50, 8, 8, FACE]]));
    const middleOf = (still, [r, g, b]) => {
        const xs = cellPixels(still, 0, [STILL_CANVAS.size, STILL_CANVAS.size]).flatMap((value, i) => (value === ((r << 16) | (g << 8) | b) ? [i % STILL_CANVAS.size] : []));
        return xs.reduce((sum, x) => sum + x, 0) / xs.length;
    };
    const [frame] = readFrames(source, SPRITE_SHEETS.monster);
    const [plain, upright] = [buildStill(frame), buildStill(frame, { upright: true })];
    assert.deepEqual([...plain.problems, ...upright.problems], []);
    const center = STILL_CANVAS.size / 2;
    assert.ok(Math.abs(middleOf(upright.still, INK) - center) < Math.abs(middleOf(plain.still, INK) - center));
    const [mirrored] = readFrames(source, SPRITE_SHEETS.monster, { mirror: [0] });
    assert.ok(middleOf(plain.still, STAFF) < center && middleOf(buildStill(mirrored).still, STAFF) > center);
});

test('조각난 몸은 한 몸으로 묶어 발을 바닥에 두고, 묶지 않으면 거부한다', () => {
    const source = paint(320, 180, MAGENTA, [30, 130, 230].flatMap((x) => [[x, 30, 60, 60], [x + 15, 100, 30, 30]]));
    assert.match(buildSheet(source, SPRITE_SHEETS.monster).problems.join(), /발보다 .*아래/);
    const { sheet, row, problems } = buildSheet(source, SPRITE_SHEETS.monster, { pieces: true });
    assert.deepEqual(problems, []);
    const { cell, anchor, bodyRows } = SPRITE_SHEETS.monster;
    assert.deepEqual([row.body[1] + row.body[3], row.body[3]], [anchor[1], bodyRows]);
    for (const index of [0, 1, 2]) {
        const lowest = cellPixels(sheet, index, cell).findLastIndex((value) => value >= 0);
        assert.equal(Math.floor(lowest / cell[0]) + 1, anchor[1]);
    }
});

test('옆 칸의 공격이 휘두른 자국은 대기 자세에 붙지 않는다', () => {
    const slash = [96, 60, 12, 12, [200, 200, 60]];
    const source = paint(420, 180, MAGENTA, [[30, 30, 60, 100], [170, 30, 60, 100], [310, 30, 60, 100], slash]);
    const extras = (fixes) => readFrames(source, SPRITE_SHEETS.monster, fixes).map(({ frame }) => frame.extra.length);
    assert.deepEqual(extras(), [144, 0, 0], '가까운 몸에 붙이면 대기 자세가 자국을 든다');
    assert.deepEqual(extras({ trail: true }), [0, 144, 0]);
});

test('대기하는 몬스터 옆에 떠도는 큰 조각이 없다', async () => {
    const { cell } = SPRITE_SHEETS.monster;
    const problems = await collectProblems(['monster'], (art, _kind, expect) => {
        const pixels = cellPixels(art, 0, cell);
        const counts = Array.from({ length: cell[0] }, (_, x) => Array.from({ length: cell[1] }, (_, y) => pixels[y * cell[0] + x] >= 0).filter(Boolean).length);
        // 세로로 완전히 빈 틈(8칸 이상) 너머 오른쪽에 있는 화소 — 옆 칸에서 넘어온 자국이다
        const heaviest = counts.indexOf(Math.max(...counts));
        let empty = 0;
        const beyond = counts.findIndex((count, x) => { if (x <= heaviest) return false; empty = count === 0 ? empty + 1 : 0; return empty >= 8; });
        const stray = beyond < 0 ? 0 : counts.slice(beyond).reduce((sum, count) => sum + count, 0);
        // 몸이 두 덩이로 된 종(서로 비슷한 크기)은 자국이 아니다
        const isBodyPart = stray >= counts.reduce((sum, count) => sum + count, 0) * 0.3;
        expect(stray < 20 || isBodyPart, `대기 자세 오른쪽에 떨어진 ${stray}화소`);
    });
    assert.deepEqual(problems, []);
});

test('공격이 휘두른 자국은 땅 밑으로 조금 내려가면 자르고, 많이 내려가면 거부한다', () => {
    const bodies = [[30, 30, 60, 100], [130, 30, 60, 100], [230, 30, 60, 100]];
    const slash = (depth) => buildSheet(paint(320, 180, MAGENTA, [...bodies, [112, 120, 8, 10 + depth]]), SPRITE_SHEETS.monster);
    assert.deepEqual(slash(10).problems, []);
    assert.match(slash(30).problems.join(), /1번 그림의 조각이 발보다/);
});

test('지역에 들어오면 그 지역에서 만날 종과 주인공의 전투 시트를 미리 받는다 — 첫 만남에 적의 자리가 비지 않는다', () => {
    const [portrait] = getAvatarSpriteCandidates({ job: '모험가' });
    const heroSheet = getStageHeroArt(portrait).src;
    for (const [loc, map] of Object.entries(DB.MAPS)) {
        const srcs = getStageSheetSrcs(loc, portrait);
        assert.ok(srcs.includes(heroSheet), loc);
        // 안전지대는 몬스터 목록이 없다 — 첫 화면(시작의 마을)에서 던지지 않아야 한다.
        const missing = (map.monsters ?? []).filter((name) => !srcs.includes(getStageMonsterArt(name)?.src));
        assert.deepEqual(missing, [], `${loc}: 미리 받지 않는 종`);
    }
    assert.deepEqual(getStageSheetSrcs('없는 곳', null), []);
});
