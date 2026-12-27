/**
 * 길 지도 · 마을 그림의 무늬 — 픽셀 좌표의 해시로 만든 값 잡음(0 ~ 1). 난수를 쓰지 않는다(같은 자리 = 같은 무늬).
 * 화가(`utils/fieldRoadPaint.ts`) · 돌바닥(`utils/fieldRoadPaving.ts`) · 전투 무대(`utils/combatStageScene.ts`)가 함께 읽는다.
 */

/** 격자점 해시 → [0, 1) */
export const lattice = (ix: number, iy: number, salt: number): number => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(salt, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** 부드러운 값 잡음(0 ~ 1) — 얼룩 · 구불거림에 쓴다 */
export const valueNoise = (x: number, y: number, salt: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const top = lattice(ix, iy, salt) + (lattice(ix + 1, iy, salt) - lattice(ix, iy, salt)) * sx;
    const bottom = lattice(ix, iy + 1, salt) + (lattice(ix + 1, iy + 1, salt) - lattice(ix, iy + 1, salt)) * sx;
    return top + (bottom - top) * sy;
};

export const fbm = (x: number, y: number, salt: number): number => valueNoise(x, y, salt) * 0.62 + valueNoise(x * 2.3, y * 2.3, salt + 1) * 0.38;
