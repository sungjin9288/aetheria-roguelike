/**
 * 동작 시트 — 생성 원본(scripts/character_sprites.py)을 게임의 화소 격자로 자른다. 결정론이다(같은 원본 = 같은 바이트).
 *
 *     node --import tsx scripts/build_character_sprites.mjs [--src DIR] [--check] [--only monster/slime,battle/mage]
 *
 * 읽는 것: <src>/{walk,battle,monster}/<이름>.webp (자홍 또는 초록 한 색 배경의 시트, dwebp로 푼다)
 * 만드는 것: public/assets/sprites/{walk,battle,monster}/*.png(동작 시트) · still/{hero,stance,monster}/*.png(도감 · 상태 창 · 마을이 쓰는
 *   정지 그림 한 장) · src/data/characterSprites.json
 * 잘못 나온 시트(붙은 그림 · 잘린 그림 · 남은 배경색 · 칸을 넘친 그림)는 쓰지 않고 이름과 이유를 모두 적은 뒤 실패로 끝난다.
 * 칸마다 발 가운데가 같은 자리(anchor)에 온다 — 화면은 칸 번호만 바꾸면 되고 그림마다 자리를 다시 재지 않는다.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { SPRITE_SHEETS, SPRITE_STILLS, STILL_CANVAS } from '../src/data/spriteSheets.ts';
import { planPixelGrid, rasterizeToGrid } from '../src/utils/pixelGrid.ts';
import { encodeIndexedPng } from './indexedPng.mjs';
import { decodePng } from './pngPixels.mjs';
import { alternateFeet } from './walkFeet.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEFAULT_SRC = path.join(ROOT, 'scripts/art_sources/sprites');
export const SPRITE_TABLE = 'src/data/characterSprites.json';
const OUT_DIR = 'public/assets/sprites';

const SOLID = 127;
/** 원본의 배경색(scripts/character_sprites.py의 BACKGROUNDS) — 네 귀퉁이가 이 거리 안이어야 한다 */
const BACKGROUNDS = { magenta: [255, 0, 255], green: [0, 255, 0] };
const CORNER_DISTANCE = 90;
/** 배경색에서 이 거리 안이면 배경이다 */
const KEY_DISTANCE = 110;
/** 결과에 이 거리 안의 화소가 있으면 배경이 남은 것이다 */
const RESIDUE_DISTANCE = 90;
/** 배경과 외곽선이 섞인 테두리를 이만큼까지 벗긴다(원본 화소) */
const FRINGE_PX = 3;
/** 몸에서 떨어진 조각 — 이보다 작은 먼지는 버리고, 가장 큰 조각의 이 비율보다 작으면 자리 재기에서 뺀다 */
const DUST_AREA = 24;
const BODY_PART_RATIO = 0.03;
/** 몸통의 가로 가운데 — 위 이만큼(머리 · 가슴)의 무게중심. 망토와 뒷발에 끌려가지 않는다. */
const TORSO_BAND = 0.55;
/** 머리 꼭대기 — 몸통 가운데에서 좌우 이만큼(상자 키의 비율)의 띠가 이 비율 넘게 차는 첫 줄 */
const HEAD_BAND = 0.1;
const HEAD_FILL = 0.6;
/** 발 자리 — 몸 높이의 아래 이만큼에서 그림이 닿는 가로 범위 */
const FOOT_BAND = 0.14;
/** 몸으로 보는 조각 — 가장 큰 몸의 이 비율 이상 */
const FIGURE_RATIO = 0.3;
/** 조각난 몸(`pieces: true`)에서 이 틈(원본 화소)까지는 한 몸으로 묶는다 — 더 벌어진 종은 `pieces`에 틈을 적는다 */
const PIECE_GAP = 16;
/** 공격 · 피격의 휘두른 자국이 바닥선 아래로 이만큼까지 내려가면 땅에 가린 것으로 보고 자른다(결과 칸) */
const GROUND_CUT = 20;
/**
 * 시트마다 손본 것 — 원본을 다시 만들면 그 줄도 다시 본다.
 * mirror: 좌우가 뒤집혀 나온 칸(상대를 등지거나 상대 쪽으로 쓰러진 그림) · pieces: 몸이 떨어진 조각들로 된 종 ·
 * trail: 대기 자세(0번) 오른쪽에 떨어진 조각은 옆 칸의 공격이 휘두른 자국이다 — 1번 칸으로 돌려준다 ·
 * keyDistance: 몸에 둘러싸인 좁은 틈에 섞인 배경까지 지우는 넓은 거리(배경과 비슷한 색을 쓰지 않는 그림에만)
 */
export const SHEET_FIXES = {
    'battle/archmage': { mirror: [4] },
    'battle/berserker': { mirror: [4] },
    'battle/cleric': { mirror: [4] },
    'battle/shadow-lord': { mirror: [4] },
    'battle/shaman': { mirror: [4] },
    'walk/warrior': { keyDistance: 150 },
    'monster/monster-0f6b7d2dbef4': { mirror: [1, 2] },
    'monster/monster-2ca7828456ee': { mirror: [0, 1] },
    'monster/monster-2ec2e48a6b4e': { pieces: true },
    'monster/monster-3174ce5ddbfa': { pieces: true },
    'monster/monster-33283819c4b1': { mirror: [1] },
    'monster/monster-386ff5484904': { mirror: [1] },
    'monster/monster-411b4ac30c1e': { mirror: [0, 1] },
    'monster/monster-4236ae06d677': { mirror: [1] },
    'monster/monster-44fb1b6be751': { mirror: [0, 1] },
    'monster/monster-4a550bbb4db0': { trail: true },
    'monster/monster-4797ce51f6a4': { mirror: [1] },
    'monster/monster-4c0a057e31f9': { pieces: true },
    'monster/monster-5424972b69b1': { mirror: [1] },
    'monster/monster-5e30c9234993': { mirror: [1] },
    'monster/monster-5fb35c603abc': { mirror: [1] },
    'monster/monster-60f43416e1e9': { mirror: [0, 1] },
    'monster/monster-61e263ac793e': { mirror: [1] },
    'monster/monster-6651720e2aa5': { mirror: [1] },
    'monster/monster-6d8a68e4891e': { pieces: true },
    'monster/monster-70eca38ea027': { mirror: [0, 1, 2] },
    'monster/monster-a0ce67504415': { pieces: true },
    'monster/monster-a59df9668da4': { pieces: true },
    'monster/monster-a5a7bc6c49af': { mirror: [1] },
    'monster/monster-a6b8ca9961a9': { pieces: 36 },
    'monster/monster-ad2db6c8d5ea': { mirror: [1] },
    'monster/monster-c3228e069463': { mirror: [0, 1] },
    'monster/monster-c6ec225b8f23': { mirror: [1] },
    'monster/monster-c7792255980b': { trail: true },
    'monster/monster-d38fa32f7eff': { trail: true },
    'monster/monster-e1b8a03dea25': { mirror: [1] },
    'monster/monster-e33191d1f61f': { mirror: [0, 1] },
    'monster/monster-ead93e2bc219': { pieces: true },
    'monster/monster-ef03e8604e21': { mirror: [0, 1] },
    'monster/monster-efab04dd43a3': { mirror: [0, 1] },
    'monster/monster-f11406bcaf00': { mirror: [0, 1] },
    'monster/monster-f9b4b1ff135f': { mirror: [1] },
    'monster/monster-fa714d155fff': { mirror: [0, 1] },
    'monster/monster-fa81d9588f47': { mirror: [1] },
    'monster/monster-faf6ab94ed58': { mirror: [0, 1] },
    'monster/monster-fd146ff0ec8a': { mirror: [0, 1] },
    'monster/ghost-knight': { mirror: [0, 1] },
    'monster/skeleton-soldier': { mirror: [0, 1] },
};

const distanceTo = (data, i, key) => Math.hypot(data[i * 4] - key[0], data[i * 4 + 1] - key[1], data[i * 4 + 2] - key[2]);

/** 네 귀퉁이가 모두 가까운 배경색 */
const findBackground = ({ width, height, data }) => {
    const corners = [0, width - 1, (height - 1) * width, height * width - 1];
    const found = Object.keys(BACKGROUNDS).find((name) => corners.every((i) => distanceTo(data, i, BACKGROUNDS[name]) < CORNER_DISTANCE));
    if (!found) throw new Error('배경이 자홍 · 초록 한 색이 아니다');
    return found;
};

/** 배경색이 섞인 화소인가 — 테두리 벗기기 */
const FRINGE = {
    magenta: (r, g, b) => Math.min(r, b) - g > 40 && Math.abs(r - b) < 0.35 * Math.max(r, b),
    green: (r, g, b) => g - Math.max(r, b) > 40,
};

/** 배경을 지운다 — 배경색 화소, 그리고 배경에 닿은 테두리 */
export const removeBackground = (art, keyDistance = KEY_DISTANCE) => {
    const { width, height, data } = art;
    const background = findBackground(art);
    const key = [data[0], data[1], data[2]];
    const out = new Uint8ClampedArray(data);
    const clear = new Uint8Array(width * height);
    for (let i = 0; i < clear.length; i += 1) {
        if (distanceTo(data, i, key) < keyDistance) clear[i] = 1;
    }
    const isFringe = (i) => FRINGE[background](data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    for (let pass = 0; pass < FRINGE_PX; pass += 1) {
        const next = [];
        for (let i = 0; i < clear.length; i += 1) {
            if (clear[i] || !isFringe(i)) continue;
            const x = i % width;
            if ((x > 0 && clear[i - 1]) || (x < width - 1 && clear[i + 1]) || clear[i - width] || clear[i + width]) next.push(i);
        }
        next.forEach((i) => { clear[i] = 1; });
    }
    for (let i = 0; i < clear.length; i += 1) out[i * 4 + 3] = clear[i] ? 0 : 255;
    return { width, height, data: out };
};

/** 이어진 조각들 — 화소 번호와 상자 */
const findParts = ({ width, height, data }) => {
    const seen = new Uint8Array(width * height);
    const parts = [];
    for (let start = 0; start < seen.length; start += 1) {
        if (seen[start] || data[start * 4 + 3] <= SOLID) continue;
        seen[start] = 1;
        const pixels = [start];
        for (let at = 0; at < pixels.length; at += 1) {
            const x = pixels[at] % width;
            const y = (pixels[at] - x) / width;
            for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
                for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
                    const next = ny * width + nx;
                    if (seen[next] || data[next * 4 + 3] <= SOLID) continue;
                    seen[next] = 1;
                    pixels.push(next);
                }
            }
        }
        if (pixels.length >= DUST_AREA) parts.push(pixels);
    }
    return parts;
};

const boxOf = (pixels, width) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, 0, 0];
    for (const i of pixels) {
        const x = i % width;
        const y = (i - x) / width;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** 가까이 떠 있는 조각들을 한 몸으로 묶는다 — 그림을 틈의 절반씩 부풀려 닿는 것끼리 */
const joinPieces = ({ width, height, data }, parts, gap) => {
    const grown = new Uint8ClampedArray(data.length);
    const reach = gap / 2;
    for (const i of parts.flat()) {
        const x = i % width;
        const y = (i - x) / width;
        const edge = [i - 1, i + 1, i - width, i + width].some((next) => data[next * 4 + 3] <= SOLID);
        if (!edge) { grown[i * 4 + 3] = 255; continue; }
        for (let ny = Math.max(0, y - reach); ny <= Math.min(height - 1, y + reach); ny += 1) {
            for (let nx = Math.max(0, x - reach); nx <= Math.min(width - 1, x + reach); nx += 1) grown[(ny * width + nx) * 4 + 3] = 255;
        }
    }
    const group = new Int32Array(width * height);
    const groups = findParts({ width, height, data: grown });
    groups.forEach((pixels, index) => pixels.forEach((i) => { group[i] = index; }));
    const joined = groups.map(() => []);
    for (const pixels of parts) joined[group[pixels[0]]].push(pixels);
    return joined.filter((pieces) => pieces.length > 0).map((pieces) => pieces.flat());
};

/** 가장 큰 조각 `count`개를 몸으로 보고 줄 · 칸 순서로 세운 뒤, 나머지 조각(불꽃 · 휘두른 자국)은 가까운 몸에 붙인다. */
const splitFrames = (art, { cols, rows }, pieces, trail) => {
    const found = findParts(art);
    const parts = (pieces ? joinPieces(art, found, pieces === true ? PIECE_GAP : pieces) : found).sort((a, b) => b.length - a.length);
    const count = cols * rows;
    if (parts.length < count) throw new Error(`그림 ${parts.length}개 — ${count}개가 있어야 한다(서로 붙었거나 빠졌다)`);
    const center = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
    const bodies = parts.slice(0, count).map((pixels) => ({ pixels, box: boxOf(pixels, art.width) }));
    const figure = bodies[0].pixels.length * FIGURE_RATIO;
    if (bodies[count - 1].pixels.length < figure) throw new Error('몸 크기가 고르지 않다 — 두 그림이 붙었을 수 있다');
    if (parts[count]?.length >= figure) throw new Error(`그림이 ${count}개보다 많다`);
    if (bodies.some(({ box }) => box.x === 0 || box.y === 0 || box.x + box.w === art.width || box.y + box.h === art.height)) {
        throw new Error('그림이 가장자리에서 잘렸다');
    }
    const byRow = [...bodies].sort((a, b) => center(a.box).y - center(b.box).y);
    const ordered = Array.from({ length: rows }, (_, row) => byRow.slice(row * cols, (row + 1) * cols)
        .sort((a, b) => center(a.box).x - center(b.box).x)).flat();
    const cellOf = ({ box }) => Math.floor(center(box).y / (art.height / rows)) * cols + Math.floor(center(box).x / (art.width / cols));
    const astray = ordered.findIndex((body, index) => cellOf(body) !== index);
    if (astray >= 0) throw new Error(`${astray}번 그림이 자기 칸에 없다`);
    const frames = ordered.map((body) => ({ ...body, extra: [] }));
    for (const pixels of parts.slice(count)) {
        const at = center(boxOf(pixels, art.width));
        const gap = ({ box }) => Math.hypot(Math.max(box.x - at.x, 0, at.x - box.x - box.w), Math.max(box.y - at.y, 0, at.y - box.y - box.h));
        const near = frames.reduce((best, frame) => (gap(frame) < gap(best) ? frame : best));
        const swung = trail && near === frames[0] && at.x >= near.box.x + near.box.w;
        (swung ? frames[1] : near).extra.push(...pixels);
    }
    return frames;
};

const torsoCenter = ({ pixels, box }, width) => {
    let sum = 0;
    let n = 0;
    for (const i of pixels) {
        const x = i % width;
        if ((i - x) / width > box.y + box.h * TORSO_BAND) continue;
        sum += x + 0.5;
        n += 1;
    }
    return sum / n;
};

/** 발에서 머리 꼭대기까지(원본 화소) — 몸통 가운데의 좁은 띠가 꽉 차는 첫 줄이 머리다. 옆으로 솟은 지팡이 · 창은 세지 않는다. */
const headHeight = (frame, width) => {
    const { pixels, box } = frame;
    const center = torsoCenter(frame, width);
    const reach = box.h * HEAD_BAND;
    const filled = new Map();
    for (const i of pixels) {
        const x = i % width;
        if (Math.abs(x + 0.5 - center) <= reach) filled.set((i - x) / width, (filled.get((i - x) / width) ?? 0) + 1);
    }
    let top = box.y;
    while (top < box.y + box.h - 1 && (filled.get(top) ?? 0) < reach * 2 * HEAD_FILL) top += 1;
    return box.y + box.h - top;
};

/** 칸마다의 배율 — 보통은 기준 칸의 상자 키가 `bodyRows`가 되는 한 배율이고, `headRows`면 줄마다 머리까지의 키로 맞춘다. */
const planScales = (frames, spec) => {
    const scaleOf = (indexes, heightOf) => {
        const height = indexes.reduce((sum, i) => sum + heightOf(frames[i]), 0) / indexes.length;
        const width = Math.max(...indexes.map((i) => frames[i].frame.box.w));
        return Math.min(spec.bodyRows / height, spec.bodyCols ? spec.bodyCols / width : Infinity);
    };
    if (!spec.headRows) return frames.map(() => scaleOf(spec.reference, ({ frame }) => frame.box.h));
    const rowOf = (index) => Math.floor(index / spec.cols);
    const rows = Array.from({ length: spec.rows }, (_, row) => (
        scaleOf(spec.reference.filter((i) => rowOf(i) === row), ({ art, frame }) => headHeight(frame, art.width))));
    return frames.map((_, index) => rows[rowOf(index)]);
};

/** 칸 하나를 좌우로 뒤집는다 — 원본과 화소 번호를 함께 */
const mirrorFrame = (art, frame) => {
    const { width, height } = art;
    const data = new Uint8ClampedArray(art.data.length);
    const flip = (i) => i - (i % width) + width - 1 - (i % width);
    for (let i = 0; i < width * height; i += 1) data.set(art.data.subarray(i * 4, i * 4 + 4), flip(i) * 4);
    const pixels = frame.pixels.map(flip);
    return { art: { width, height, data }, frame: { pixels, box: boxOf(pixels, width), extra: frame.extra.map(flip) } };
};

const isolate = (art, frame) => {
    const data = new Uint8ClampedArray(art.data.length);
    for (const i of [...frame.pixels, ...frame.extra]) data.set(art.data.subarray(i * 4, i * 4 + 4), i * 4);
    return { width: art.width, height: art.height, data };
};

/** 칸에 옮긴다 — 칸 밖으로 나간 화소와 바닥선 아래로 내려간 화소를 센다 */
const blit = (sheet, grid, dx, dy, clip) => {
    let lost = 0;
    let deepest = 0;
    for (let y = 0; y < grid.height; y += 1) {
        for (let x = 0; x < grid.width; x += 1) {
            const from = (y * grid.width + x) * 4;
            if (grid.data[from + 3] === 0) continue;
            const [tx, ty] = [x + dx, y + dy];
            if (ty >= clip.ground) { deepest = Math.max(deepest, ty - clip.ground + 1); continue; }
            if (tx < clip.x || ty < 0 || tx >= clip.x + clip.w) { lost += 1; continue; }
            sheet.data.set(grid.data.subarray(from, from + 4), (ty * sheet.width + tx) * 4);
        }
    }
    return { lost, deepest };
};

/** 기준 자세의 몸 상자와 발이 닿는 가로 범위(칸 안의 자리) — 떨어진 조각은 뺀다 */
const measureCell = (sheet, { cell: [cellW, cellH] }, index) => {
    const data = new Uint8ClampedArray(cellW * cellH * 4);
    for (let y = 0; y < cellH; y += 1) {
        const from = (y * sheet.width + index * cellW) * 4;
        data.set(sheet.data.subarray(from, from + cellW * 4), y * cellW * 4);
    }
    const parts = findParts({ width: cellW, height: cellH, data });
    const largest = Math.max(...parts.map((pixels) => pixels.length));
    const pixels = parts.filter((part) => part.length >= largest * BODY_PART_RATIO).flat();
    const box = boxOf(pixels, cellW);
    const feet = pixels.filter((i) => Math.floor(i / cellW) >= box.y + box.h * (1 - FOOT_BAND)).map((i) => i % cellW);
    return { body: [box.x, box.y, box.w, box.h], foot: [Math.min(...feet), Math.max(...feet) + 1] };
};

/** 원본을 칸으로 가르고, 뒤집혀 나온 칸은 되뒤집는다 */
export const readFrames = (source, spec, { mirror = [], pieces = false, trail = false, keyDistance } = {}) => {
    const cut = removeBackground(source, keyDistance);
    return splitFrames(cut, spec, pieces, trail).map((frame, index) => (mirror.includes(index) ? mirrorFrame(cut, frame) : { art: cut, frame }));
};

/** 정지 그림 한 장 — 한 자세를 정사각 칸에 꽉 채우고 발을 아래에 맞춘다. `upright`는 지팡이를 들어도 몸통이 가운데 온다(발밑 그림자 자리). */
export const buildStill = ({ art, frame }, { upright = false } = {}) => {
    const box = boxOf([...frame.pixels, ...frame.extra], art.width);
    const { size, body, ground } = STILL_CANVAS;
    const plan = planPixelGrid(art, box, Math.min(body / box.w, body / box.h));
    const grid = rasterizeToGrid(isolate(art, frame), box, plan);
    const still = { width: size, height: size, data: new Uint8ClampedArray(size * size * 4) };
    const middle = upright ? (torsoCenter(frame, art.width) - box.x) * (plan.body.w / box.w) : plan.body.w / 2;
    const left = Math.min(Math.max(Math.round(size / 2 - middle), 0), size - plan.body.w);
    const { lost, deepest } = blit(still, grid, left - plan.body.x, ground - plan.body.y - plan.body.h, { x: 0, w: size, ground });
    return { still, problems: lost + deepest > 0 ? [`정지 그림의 ${lost}화소가 칸 밖`] : [] };
};

/** 시트 한 장 — 칸마다 발 가운데를 `anchor`에 놓는다. 배율은 `planScales`가 정한다. */
export const buildSheet = (source, spec, fixes, frames = readFrames(source, spec, fixes)) => {
    const scales = planScales(frames, spec);
    const [cellW, cellH] = spec.cell;
    const count = frames.length;
    const sheet = { width: cellW * count, height: cellH, data: new Uint8ClampedArray(cellW * count * cellH * 4) };
    const problems = [];
    frames.forEach(({ art, frame }, index) => {
        const { box } = frame;
        const plan = planPixelGrid(art, box, scales[index]);
        const grid = rasterizeToGrid(isolate(art, frame), box, plan);
        const centerCells = plan.body.x + (torsoCenter(frame, art.width) - box.x) * (plan.body.w / box.w);
        const dx = index * cellW + spec.anchor[0] - Math.round(centerCells);
        const dy = spec.anchor[1] - (plan.body.y + plan.body.h);
        const { lost, deepest } = blit(sheet, grid, dx, dy, { x: index * cellW, w: cellW, ground: spec.anchor[1] });
        if (lost > 0) problems.push(`${index}번 그림의 ${lost}화소가 칸 밖`);
        if (deepest > (spec.reference.includes(index) ? 0 : GROUND_CUT)) problems.push(`${index}번 그림의 조각이 발보다 ${deepest}칸 아래`);
    });
    if (spec === SPRITE_SHEETS.walk) problems.push(...alternateFeet(sheet, spec));
    const key = BACKGROUNDS[findBackground(source)];
    let residue = 0;
    for (let i = 0; i < sheet.width * sheet.height; i += 1) if (sheet.data[i * 4 + 3] > 0 && distanceTo(sheet.data, i, key) < RESIDUE_DISTANCE) residue += 1;
    if (residue > 0) problems.push(`배경색 ${residue}화소가 남았다`);
    return { sheet, row: measureCell(sheet, spec, spec.reference[0]), problems };
};

const run = promisify(execFile);
const readSource = async (file) => decodePng((await run('dwebp', ['-quiet', file, '-o', '-'], { encoding: 'buffer', maxBuffer: 1 << 26 })).stdout);

/** 원본 한 장 → 시트와 정지 그림의 파일, 자리표 한 줄. 불량이면 이유를 던진다. */
const convert = async (file, kind, name) => {
    const spec = SPRITE_SHEETS[kind];
    const source = await readSource(file);
    const fixes = SHEET_FIXES[`${kind}/${name}`];
    const frames = readFrames(source, spec, fixes);
    const { sheet, row, problems } = buildSheet(source, spec, fixes, frames);
    const stills = Object.entries(SPRITE_STILLS).filter(([, { from }]) => from === kind)
        .map(([use, still]) => ({ use, ...buildStill(frames[still.frame], still) }));
    const found = [...problems, ...stills.flatMap((still) => still.problems)];
    if (found.length > 0) throw new Error(found.join(' · '));
    return {
        row,
        files: [[`${OUT_DIR}/${kind}/${name}.png`, encodeIndexedPng(sheet)], ...stills.map(({ use, still }) => [`${OUT_DIR}/still/${use}/${name}.png`, encodeIndexedPng(still)])],
    };
};

const main = async () => {
    const args = process.argv.slice(2);
    const src = args.includes('--src') ? path.resolve(args[args.indexOf('--src') + 1]) : DEFAULT_SRC;
    const check = args.includes('--check');
    // 몇 장만 다시 — 나머지 그림과 자리표는 지금 파일 그대로 둔다.
    const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
    const current = only ? JSON.parse(await readFile(path.join(ROOT, SPRITE_TABLE), 'utf8')) : {};
    const table = {};
    const files = new Map();
    const bad = [];
    for (const kind of Object.keys(SPRITE_SHEETS)) {
        const names = (await readdir(path.join(src, kind)).catch(() => [])).filter((name) => name.endsWith('.webp')).map((name) => name.slice(0, -5))
            .filter((name) => !only || only.includes(`${kind}/${name}`));
        const rows = Object.entries(current[kind] ?? {}).filter(([name]) => !names.includes(name));
        for (const name of names) {
            try {
                const { row, files: made } = await convert(path.join(src, kind, `${name}.webp`), kind, name);
                made.forEach(([target, bytes]) => files.set(target, bytes));
                rows.push([name, row]);
            } catch (error) {
                bad.push(`${kind}/${name}: ${error.message}`);
            }
        }
        table[kind] = Object.fromEntries(rows.sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    files.set(SPRITE_TABLE, Buffer.from(`${JSON.stringify(table, null, 2)}\n`));
    let stale = 0;
    for (const [file, bytes] of files) {
        const target = path.join(ROOT, file);
        if (check) {
            const current = await readFile(target).catch(() => null);
            if (!current || !current.equals(bytes)) { stale += 1; console.error(`다르다: ${file}`); }
            continue;
        }
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, bytes);
    }
    console.log(`${check ? '확인' : '작성'} ${files.size}개`);
    bad.forEach((line) => console.error(`불량: ${line}`));
    if (stale > 0 || bad.length > 0) process.exitCode = 1;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
