/**
 * 2026-12 전투 무대 그림 — 무대에 서는 그림의 자리표와 전투용 주인공 그림을 만든다. 결정론이다(같은 원본 = 같은 바이트).
 *
 *     node --import tsx scripts/build_combat_stage_art.mjs           # 다시 만든다
 *     node --import tsx scripts/build_combat_stage_art.mjs --check   # 저장소의 결과가 원본에서 나온 그대로인지 본다
 *
 * 읽는 것: 몬스터 카탈로그 그림(src/data/monsterArtManifest.json) · 직업 정식 초상화(src/data/characterArtManifest.json) — 원본은 고치지 않는다.
 * 만드는 것:
 *   src/data/combatStageArt.json                 그림마다 몸 자리 · 발 자리 · 덧찍힌 색점의 색
 *   public/assets/avatars/combat/<slug>.png      주인공을 무대의 화소 격자(머리 끝 ~ 발끝 `STAGE_HERO_ROWS`칸)로 줄인 그림
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STAGE_HERO_ROWS } from '../src/data/combatStage.ts';
import { eraseFlatMarks, planPixelGrid, rasterizeToGrid } from '../src/utils/pixelGrid.ts';
import { decodePng, encodePng } from './pngPixels.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const STAGE_ART_TABLE = 'src/data/combatStageArt.json';
export const BATTLE_HERO_DIR = 'public/assets/avatars/combat';

const SOLID = 127;
/** 몸에서 떨어진 조각이 가장 큰 조각의 이 비율보다 작으면 자리 재기에서 뺀다(반짝임 · 불씨). 그리기에서는 빼지 않는다. */
const BODY_PART_RATIO = 0.03;
/** 발 자리 — 몸 높이의 아래 이만큼에서 그림이 닿는 가로 범위 */
const FOOT_BAND = 0.14;
/** 주인공의 머리 끝 — 발 가운데에서 좌우 이 비율(그림 너비) 안의 가장 높은 화소. 지팡이 · 깃발이 머리보다 높아도 키를 줄이지 않는다. */
const HEAD_BAND = 0.055;
/** 생산 때 그림 위에 덧찍힌 단색 조각(색점 · 날개 위 번개)의 알파 — 몸에는 이 값의 단색 덩어리가 없다. */
const FLAT_MARK_ALPHAS = [0xbe, 0xc8, 0xe6];
const FLAT_MARK_MIN_PIXELS = 20;

const readJson = async (file) => JSON.parse(await readFile(path.join(ROOT, file), 'utf8'));
const readArt = async (runtimePath) => decodePng(await readFile(path.join(ROOT, 'public', runtimePath)));
const isSolid = (art, x, y) => x >= 0 && y >= 0 && x < art.width && y < art.height && art.data[(y * art.width + x) * 4 + 3] > SOLID;

/** 덧찍힌 단색 — 같은 RGBA가 3 x 3으로 꽉 찬 자리를 가진 색 */
const findFlatMarks = (art) => {
    const counts = new Map();
    const keyAt = (x, y) => art.data.subarray((y * art.width + x) * 4, (y * art.width + x) * 4 + 4);
    const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
    for (let y = 0; y < art.height; y += 1) {
        for (let x = 0; x < art.width; x += 1) {
            const px = keyAt(x, y);
            if (!FLAT_MARK_ALPHAS.includes(px[3])) continue;
            const hex = Buffer.from(px).toString('hex');
            const entry = counts.get(hex) ?? { count: 0, solid: false };
            entry.count += 1;
            if (!entry.solid && x > 0 && y > 0 && x < art.width - 1 && y < art.height - 1) {
                entry.solid = [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => same(px, keyAt(x + dx, y + dy))));
            }
            counts.set(hex, entry);
        }
    }
    return [...counts].filter(([, entry]) => entry.solid && entry.count >= FLAT_MARK_MIN_PIXELS).map(([hex]) => hex).sort();
};

/** 이어진 조각(여덟 방향)의 상자와 넓이 */
const findParts = (art) => {
    const seen = new Uint8Array(art.width * art.height);
    const parts = [];
    for (let start = 0; start < seen.length; start += 1) {
        if (seen[start] || !isSolid(art, start % art.width, Math.floor(start / art.width))) continue;
        seen[start] = 1;
        const stack = [start];
        const part = { area: 0, x0: art.width, y0: art.height, x1: 0, y1: 0 };
        while (stack.length > 0) {
            const at = stack.pop();
            const x = at % art.width;
            const y = Math.floor(at / art.width);
            part.area += 1;
            part.x0 = Math.min(part.x0, x);
            part.y0 = Math.min(part.y0, y);
            part.x1 = Math.max(part.x1, x + 1);
            part.y1 = Math.max(part.y1, y + 1);
            for (let dy = -1; dy <= 1; dy += 1) {
                for (let dx = -1; dx <= 1; dx += 1) {
                    if (!isSolid(art, x + dx, y + dy)) continue;
                    const next = (y + dy) * art.width + x + dx;
                    if (seen[next]) continue;
                    seen[next] = 1;
                    stack.push(next);
                }
            }
        }
        parts.push(part);
    }
    return parts;
};

/** 그림의 몸 상자와 발 자리(원본 화소) */
export const measureArt = (art) => {
    const parts = findParts(art);
    const largest = Math.max(...parts.map((part) => part.area));
    const body = parts.filter((part) => part.area >= largest * BODY_PART_RATIO).reduce((box, part) => ({
        x0: Math.min(box.x0, part.x0), y0: Math.min(box.y0, part.y0), x1: Math.max(box.x1, part.x1), y1: Math.max(box.y1, part.y1),
    }));
    let footLeft = body.x1;
    let footRight = body.x0;
    for (let y = Math.floor(body.y1 - (body.y1 - body.y0) * FOOT_BAND); y < body.y1; y += 1) {
        for (let x = body.x0; x < body.x1; x += 1) {
            if (!isSolid(art, x, y)) continue;
            footLeft = Math.min(footLeft, x);
            footRight = Math.max(footRight, x + 1);
        }
    }
    return { box: { x: body.x0, y: body.y0, w: body.x1 - body.x0, h: body.y1 - body.y0 }, foot: [footLeft, footRight] };
};

const measureHeadTop = (art, { box, foot }) => {
    const center = Math.round((foot[0] + foot[1]) / 2);
    const reach = Math.round(art.width * HEAD_BAND);
    for (let y = box.y; y < box.y + box.h; y += 1) {
        for (let x = center - reach; x <= center + reach; x += 1) if (isSolid(art, x, y)) return y;
    }
    return box.y;
};

const buildMonsters = async () => {
    const { entries } = await readJson('src/data/monsterArtManifest.json');
    const monsters = {};
    for (const [name, entry] of Object.entries(entries)) {
        const art = await readArt(entry.runtimePath);
        const marks = findFlatMarks(art);
        const { box, foot } = measureArt(eraseFlatMarks(art, marks));
        monsters[name] = { body: [box.x, box.y, box.w, box.h], foot, ...(marks.length > 0 ? { marks } : {}) };
    }
    return monsters;
};

const buildHeroes = async () => {
    const { entries } = await readJson('src/data/characterArtManifest.json');
    const heroes = {};
    const files = new Map();
    for (const { slug, runtimePath } of Object.values(entries)) {
        const art = await readArt(runtimePath);
        const measured = measureArt(art);
        const height = measured.box.y + measured.box.h - measureHeadTop(art, measured);
        const plan = planPixelGrid(art, measured.box, STAGE_HERO_ROWS / height);
        const grid = rasterizeToGrid(art, measured.box, plan);
        const small = measureArt(grid);
        heroes[runtimePath] = {
            src: `/assets/avatars/combat/${slug}.png`,
            size: [grid.width, grid.height],
            body: [small.box.x, small.box.y, small.box.w, small.box.h],
            foot: small.foot,
        };
        files.set(`${BATTLE_HERO_DIR}/${slug}.png`, encodePng(grid));
    }
    return { heroes, files };
};

const formatTable = (table) => {
    const rows = (record) => Object.entries(record).map(([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n');
    return `{\n  "monsters": {\n${rows(table.monsters)}\n  },\n  "heroes": {\n${rows(table.heroes)}\n  }\n}\n`;
};

/** 만들 파일 전부 — 경로 → 바이트 */
export const buildCombatStageArt = async () => {
    const monsters = await buildMonsters();
    const { heroes, files } = await buildHeroes();
    return new Map([[STAGE_ART_TABLE, Buffer.from(formatTable({ monsters, heroes }))], ...files]);
};

const main = async () => {
    const files = await buildCombatStageArt();
    const check = process.argv.includes('--check');
    const stale = [];
    for (const [file, bytes] of files) {
        const current = await readFile(path.join(ROOT, file)).catch(() => null);
        if (current?.equals(bytes)) continue;
        stale.push(file);
        if (!check) {
            await mkdir(path.dirname(path.join(ROOT, file)), { recursive: true });
            await writeFile(path.join(ROOT, file), bytes);
        }
    }
    const extra = (await readdir(path.join(ROOT, BATTLE_HERO_DIR)).catch(() => [])).filter((name) => !files.has(`${BATTLE_HERO_DIR}/${name}`));
    if (check && (stale.length > 0 || extra.length > 0)) {
        console.error(`원본과 다르다: ${[...stale, ...extra].join(', ')}`);
        process.exitCode = 1;
        return;
    }
    console.log(check ? `그대로다(${files.size}개)` : `${stale.length}개를 다시 만들었다(전체 ${files.size}개)`);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
