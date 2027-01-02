/**
 * 색 표 PNG — 동작 시트 · 정지 그림(scripts/build_character_sprites.mjs)이 쓴다. 원본에서 온 그림은 한 장에 색이 수만 가지라 RGBA로 두면 세 배 크다.
 * 투명 하나와 색 255개로 줄인다: 가장 넓게 퍼진 상자를 가르고(median cut) 가운데를 몇 번 다시 잰다. 난수가 없어 같은 그림 = 같은 바이트다.
 */
import { deflateSync } from 'node:zlib';

import { packPng } from './pngPixels.mjs';

const MAX_COLORS = 255;
const REFINE_PASSES = 4;

/** 그림에 나온 색과 화소 수 */
const countColors = (data) => {
    const counts = new Map();
    for (let at = 0; at < data.length; at += 4) {
        if (data[at + 3] === 0) continue;
        const key = (data[at] << 16) | (data[at + 1] << 8) | data[at + 2];
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => a[0] - b[0]).map(([key, n]) => ({ key, rgb: [key >> 16, (key >> 8) & 255, key & 255], n }));
};

/** 상자의 무게중심과 가장 넓게 퍼진 축 */
const describe = (colors) => {
    const total = colors.reduce((sum, { n }) => sum + n, 0);
    const mean = [0, 1, 2].map((axis) => colors.reduce((sum, { rgb, n }) => sum + rgb[axis] * n, 0) / total);
    const spread = [0, 1, 2].map((axis) => colors.reduce((sum, { rgb, n }) => sum + n * (rgb[axis] - mean[axis]) ** 2, 0));
    const axis = spread.indexOf(Math.max(...spread));
    return { colors, mean, axis, spread: spread[axis] };
};

const cutBoxes = (colors) => {
    const boxes = [describe(colors)];
    while (boxes.length < MAX_COLORS) {
        const at = boxes.reduce((widest, box, index) => (box.spread > boxes[widest].spread ? index : widest), 0);
        const { colors: inside, mean, axis, spread } = boxes[at];
        if (spread === 0) break;
        const low = inside.filter(({ rgb }) => rgb[axis] <= mean[axis]);
        const high = inside.filter(({ rgb }) => rgb[axis] > mean[axis]);
        boxes.splice(at, 1, describe(low), describe(high));
    }
    return boxes.map((box) => box.mean);
};

const nearest = ([r, g, b], centers) => {
    let best = 0;
    let gap = Infinity;
    for (let i = 0; i < centers.length; i += 1) {
        const distance = (centers[i][0] - r) ** 2 + (centers[i][1] - g) ** 2 + (centers[i][2] - b) ** 2;
        if (distance < gap) { gap = distance; best = i; }
    }
    return best;
};

/** 색 표와 색마다의 번호 */
const buildPalette = (colors) => {
    if (colors.length <= MAX_COLORS) return { palette: colors.map(({ rgb }) => rgb), indexOf: new Map(colors.map(({ key }, index) => [key, index])) };
    let centers = cutBoxes(colors);
    for (let pass = 0; pass < REFINE_PASSES; pass += 1) {
        const sums = centers.map(() => [0, 0, 0, 0]);
        for (const { rgb, n } of colors) {
            const sum = sums[nearest(rgb, centers)];
            sum[0] += rgb[0] * n; sum[1] += rgb[1] * n; sum[2] += rgb[2] * n; sum[3] += n;
        }
        centers = centers.map((center, i) => (sums[i][3] > 0 ? [0, 1, 2].map((axis) => sums[i][axis] / sums[i][3]) : center));
    }
    const palette = centers.map((center) => center.map(Math.round));
    return { palette, indexOf: new Map(colors.map(({ key, rgb }) => [key, nearest(rgb, palette)])) };
};

/** 0번은 투명, 1번부터 색이다. 색 번호는 이웃과 크기 차이가 뜻이 없어 거르개를 쓰지 않는다. */
export const encodeIndexedPng = ({ width, height, data }) => {
    const { palette, indexOf } = buildPalette(countColors(data));
    const raw = Buffer.alloc((width + 1) * height);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const at = (y * width + x) * 4;
            if (data[at + 3] === 0) continue;
            raw[y * (width + 1) + 1 + x] = indexOf.get((data[at] << 16) | (data[at + 1] << 8) | data[at + 2]) + 1;
        }
    }
    return packPng({ width, height, colorType: 3 }, [
        ['PLTE', Buffer.from([0, 0, 0, ...palette.flat()])],
        ['tRNS', Buffer.from([0])],
        ['IDAT', deflateSync(raw, { level: 9 })],
    ]);
};
