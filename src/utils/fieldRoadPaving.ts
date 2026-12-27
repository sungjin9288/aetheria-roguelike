import type { FieldRoadColorKey } from '../data/fieldRoadPalette';
import { fbm, lattice } from './fieldRoadNoise';
import { FIELD_ROAD_TILE_PX, type FieldRoadTilemap } from './fieldRoadScene';

/**
 * 돌바닥 '넓은 바닥' 칠하기(2026-12 걷는 마을, ONE_WORLD_PLAN.md §5) — 흙길은 중심선에서의 거리로 번지므로 넓은 광장을 길로 칠하면 칸 사이에 잔디 구멍이
 * 남는다. 돌바닥은 이웃한 칸의 채움을 부드럽게 이은 면이라 구멍이 없고 모퉁이가 둥글다. 마을만 쓴다(`paved` 칸이 없는 길 지도의 그림은 그대로다).
 */

const T = FIELD_ROAD_TILE_PX;
// 이만큼 덮이면 돌바닥이다 — 두 칸 중심의 한가운데(칸의 경계)
const EDGE = 0.5;
const EDGE_WOBBLE = 0.07;
// 가장자리의 그늘 한 줄과 테두리 돌(덮임 값 — 한 칸 48px에 1이 변한다)
const RIM_SHADE = 0.045;
const RIM_STONE = 0.15;
const RIM_JOINT_PX = 13;
const STONE_W = 20;
const STONE_H = 12;

/** 그 픽셀의 돌바닥 안쪽 깊이(0 이상이면 돌바닥) — 네 칸 중심의 채움을 이중 선형으로 잇는다 */
export const pavingCover = (tilemap: FieldRoadTilemap, x: number, y: number): number => {
    const { width, height, ground } = tilemap;
    const u = (x + 0.5) / T - 0.5;
    const v = (y + 0.5) / T - 0.5;
    const col = Math.floor(u);
    const row = Math.floor(v);
    const at = (c: number, r: number): number => (c >= 0 && c < width && r >= 0 && r < height && ground[r * width + c] === 'paved' ? 1 : 0);
    const fx = u - col;
    const fy = v - row;
    const top = at(col, row) * (1 - fx) + at(col + 1, row) * fx;
    const bottom = at(col, row + 1) * (1 - fx) + at(col + 1, row + 1) * fx;
    return top * (1 - fy) + bottom * fy - EDGE + (fbm(x / 9, y / 9, 71) - 0.5) * EDGE_WOBBLE;
};

/** 돌바닥의 색 — 어긋나게 깐 네모 돌. 윗변 · 왼변이 빛을 받고(필드와 같은 왼쪽 위 빛) 줄눈은 어둡다. `depth`는 `pavingCover`의 값이다 */
export const getPavingStone = (x: number, y: number, depth: number): FieldRoadColorKey => {
    if (depth < RIM_SHADE) return 'rockDeep';
    if (depth < RIM_STONE) return (x + y) % RIM_JOINT_PX === 0 ? 'rockDark' : lattice(x >> 1, y >> 1, 72) < 0.16 ? 'rockMid' : 'rockLight';
    const row = Math.floor(y / STONE_H);
    const ry = y - row * STONE_H;
    const shifted = x + (row % 2) * (STONE_W / 2) + Math.floor(lattice(row, 0, 73) * 5);
    const col = Math.floor(shifted / STONE_W);
    const rx = shifted - col * STONE_W;
    if (ry === STONE_H - 1 || rx === STONE_W - 1) return 'rockDark';
    const tone = lattice(col, row, 74);
    const speck = lattice(x, y, 75);
    if (ry === 0 || rx === 0) return tone < 0.3 ? 'rockMid' : 'rockLight';
    if (speck < 0.05) return 'rockDark';
    if (tone < 0.3) return speck > 0.9 ? 'rockMid' : 'stone';
    return tone > 0.86 && speck > 0.35 ? 'rockLight' : speck > 0.94 ? 'rockLight' : 'rockMid';
};
