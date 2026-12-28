/**
 * 돌 재료(2026-12-28 고도화 설계서 L2) — 전투 화면의 판 · 단추 · 홈을 제국 돌기둥과 같은 돌로 그린 9조각 그림. 결정론이다(같은 코드 = 같은 바이트).
 *
 *     node --import tsx scripts/build_stone_ui.mjs           # src/assets/stone/*.png 을 다시 만든다
 *     node --import tsx scripts/build_stone_ui.mjs --check   # 저장소의 그림이 이 코드에서 나온 그대로인지 본다
 *
 * 한 칸은 화면의 2px이고 그림은 칸마다 6화소다(3배 화면에서 1:1). 늘어나는 변은 길이 방향으로 무늬가 없어 어떤 폭에서도 칸이 깨지지 않는다 —
 * 무늬(결 · 금 · 새긴 빛)는 따로 겹치는 그림이다. 색은 길 지도의 돌기둥(`data/fieldRoadPalette`)에서 온다.
 * `src/assets`에 두어 Vite가 묶는다 — 런타임 그림 목록(scripts/tossAssetCatalog.mjs)에 넣지 않는다.
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STONE_CELL_PIXELS, STONE_SHEETS } from './stoneUiArt.mjs';
import { encodePng } from './pngPixels.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const STONE_DIR = 'src/assets/stone';

/** 칸 그림 → 칸마다 `STONE_CELL_PIXELS` 화소인 PNG */
const toPng = ({ w, h, px }) => {
    const width = w * STONE_CELL_PIXELS;
    const height = h * STONE_CELL_PIXELS;
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const color = px[Math.floor(y / STONE_CELL_PIXELS) * w + Math.floor(x / STONE_CELL_PIXELS)];
            if (color) data.set([color[0], color[1], color[2], color[3] ?? 255], (y * width + x) * 4);
        }
    }
    return encodePng({ width, height, data });
};

export const buildStoneSheets = () => Object.fromEntries(Object.entries(STONE_SHEETS).map(([name, paint]) => [`${name}.png`, toPng(paint())]));

/** 저장소의 그림과 다른 파일 — 빠졌거나, 바이트가 다르거나, 목록에 없다 */
export const findStaleStoneSheets = async () => {
    const built = buildStoneSheets();
    const onDisk = await readdir(path.join(ROOT, STONE_DIR)).catch(() => []);
    const stale = onDisk.filter((name) => !(name in built));
    for (const [name, bytes] of Object.entries(built)) {
        const current = onDisk.includes(name) ? await readFile(path.join(ROOT, STONE_DIR, name)) : null;
        if (!current?.equals(bytes)) stale.push(name);
    }
    return stale;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    if (process.argv.includes('--check')) {
        const stale = await findStaleStoneSheets();
        if (stale.length > 0) {
            process.stderr.write(`돌 재료 그림이 코드와 다르다: ${stale.join(', ')}\n`);
            process.exit(1);
        }
    } else {
        await mkdir(path.join(ROOT, STONE_DIR), { recursive: true });
        for (const [name, bytes] of Object.entries(buildStoneSheets())) {
            await writeFile(path.join(ROOT, STONE_DIR, name), bytes);
            process.stdout.write(`${name} ${bytes.length}\n`);
        }
    }
}
