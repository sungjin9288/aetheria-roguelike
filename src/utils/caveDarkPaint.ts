import { getCaveDarkness, type CaveLight } from '../systems/caveTorch';
import { FIELD_ROAD_PALETTE } from '../data/fieldRoadPalette';
import { bayer } from './fieldRoadSprites';

/**
 * 굴의 어둠 한 장(2026-12-29, LIVING_LOOP_SPEC §2) — 지도 위에 덮는 성긴 화소 그림이다. 밝은 곳에서 어둠까지를 몇 단으로 나누고 단 사이는
 * 디더로 섞어 지도와 같은 화소 그림으로 보인다. 캔버스 없이 도는 순수 함수다.
 */

/** 지도 한 칸의 어둠 칸 수 — 48px 칸에 4px씩이다 */
export const CAVE_CELLS_PER_TILE = 12;
const STEPS = 6;
const FULL_ALPHA = 250;
const [R, G, B] = FIELD_ROAD_PALETTE.void;

export interface CaveDarkBox { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }

/** 빛이 닿는 자리(어둠 칸 단위, 지도 안으로 자른다) */
export const getCaveLightBox = (light: CaveLight, cols: number, rows: number): CaveDarkBox => {
    const reach = light.radius + light.fade;
    const cell = (value: number): number => value * CAVE_CELLS_PER_TILE;
    return {
        x0: Math.max(0, Math.floor(cell(light.x - reach))), y0: Math.max(0, Math.floor(cell(light.y - reach))),
        x1: Math.min(cols, Math.ceil(cell(light.x + reach))), y1: Math.min(rows, Math.ceil(cell(light.y + reach))),
    };
};

/** 자리(`box`) 안을 칠한다 — `data`는 폭 `cols`의 RGBA. 빛의 자리는 이 그림의 왼쪽 위에서 센다 */
export const paintCaveDark = (data: Uint8ClampedArray, cols: number, box: CaveDarkBox, lights: readonly CaveLight[]): void => {
    for (let y = box.y0; y < box.y1; y += 1) {
        for (let x = box.x0; x < box.x1; x += 1) {
            const dark = getCaveDarkness(lights, (x + 0.5) / CAVE_CELLS_PER_TILE, (y + 0.5) / CAVE_CELLS_PER_TILE);
            const level = dark >= 1 ? 1 : Math.min(1, Math.floor(dark * STEPS + bayer(x, y)) / STEPS);
            const i = (y * cols + x) * 4;
            data[i] = R;
            data[i + 1] = G;
            data[i + 2] = B;
            data[i + 3] = Math.round(level * FULL_ALPHA);
        }
    }
};
