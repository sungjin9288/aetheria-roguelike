/**
 * PNG ↔ RGBA 화소 — 전투 무대 · 동작 시트 스크립트(scripts/build_combat_stage_art.mjs · build_character_sprites.mjs)가 쓰는 작은 코덱. 외부 패키지 없이 zlib만 쓴다.
 * 읽기: 8비트 회색 · RGB · 팔레트 · 회색+알파 · RGBA, 비월 주사 아님. 쓰기: RGBA 8비트(줄마다 가장 작은 거르개).
 */
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
};

const predict = (filter, a, b, c) => [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];

const readChunks = (buffer) => {
    if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error('PNG가 아니다');
    const chunks = [];
    for (let at = 8; at < buffer.length;) {
        const length = buffer.readUInt32BE(at);
        chunks.push({ type: buffer.toString('latin1', at + 4, at + 8), data: buffer.subarray(at + 8, at + 8 + length) });
        at += length + 12;
    }
    return chunks;
};

export const decodePng = (buffer) => {
    const chunks = readChunks(buffer);
    const header = chunks.find((chunk) => chunk.type === 'IHDR').data;
    const width = header.readUInt32BE(0);
    const height = header.readUInt32BE(4);
    const [depth, colorType, , , interlace] = header.subarray(8, 13);
    if (depth !== 8 || interlace !== 0 || !CHANNELS[colorType]) throw new Error(`읽지 못하는 PNG(깊이 ${depth} · 색 ${colorType} · 비월 ${interlace})`);
    const bpp = CHANNELS[colorType];
    const stride = width * bpp;
    const raw = inflateSync(Buffer.concat(chunks.filter((chunk) => chunk.type === 'IDAT').map((chunk) => chunk.data)));
    const lines = new Uint8Array(stride * height);
    for (let y = 0; y < height; y += 1) {
        const filter = raw[y * (stride + 1)];
        for (let x = 0; x < stride; x += 1) {
            const at = y * stride + x;
            const a = x >= bpp ? lines[at - bpp] : 0;
            const b = y > 0 ? lines[at - stride] : 0;
            const c = x >= bpp && y > 0 ? lines[at - stride - bpp] : 0;
            lines[at] = (raw[y * (stride + 1) + 1 + x] + predict(filter, a, b, c)) & 255;
        }
    }
    const palette = chunks.find((chunk) => chunk.type === 'PLTE')?.data;
    const alphas = chunks.find((chunk) => chunk.type === 'tRNS')?.data;
    const toRgba = {
        0: (i) => [lines[i], lines[i], lines[i], 255],
        2: (i) => [lines[i], lines[i + 1], lines[i + 2], 255],
        3: (i) => [palette[lines[i] * 3], palette[lines[i] * 3 + 1], palette[lines[i] * 3 + 2], alphas?.[lines[i]] ?? 255],
        4: (i) => [lines[i], lines[i], lines[i], lines[i + 1]],
        6: (i) => [lines[i], lines[i + 1], lines[i + 2], lines[i + 3]],
    }[colorType];
    const data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p += 1) data.set(toRgba(p * bpp), p * 4);
    return { width, height, data };
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

const crc32 = (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
};

/** 머리말 · 조각들 · 끝을 묶어 PNG 한 장으로 */
export const packPng = ({ width, height, colorType }, chunks) => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, colorType, 0, 0, 0], 8);
    return Buffer.concat([SIGNATURE, chunk('IHDR', header), ...chunks.map(([type, data]) => chunk(type, data)), chunk('IEND', Buffer.alloc(0))]);
};

export const encodePng = ({ width, height, data }) => {
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y += 1) {
        let best = null;
        for (let filter = 0; filter < 5; filter += 1) {
            const line = Buffer.alloc(stride);
            let cost = 0;
            for (let x = 0; x < stride; x += 1) {
                const at = y * stride + x;
                const a = x >= 4 ? data[at - 4] : 0;
                const b = y > 0 ? data[at - stride] : 0;
                const c = x >= 4 && y > 0 ? data[at - stride - 4] : 0;
                line[x] = (data[at] - predict(filter, a, b, c)) & 255;
                cost += line[x] < 128 ? line[x] : 256 - line[x];
            }
            if (!best || cost < best.cost) best = { filter, line, cost };
        }
        raw[y * (stride + 1)] = best.filter;
        best.line.copy(raw, y * (stride + 1) + 1);
    }
    return packPng({ width, height, colorType: 6 }, [['IDAT', deflateSync(raw, { level: 9 })]]);
};
