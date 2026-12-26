/**
 * 2026-12 전투 무대 — 그림을 한 가지 화소 격자로 옮긴다. 캔버스 없이 도는 순수 함수라 앱(`components/combat/StageSprite`)과
 * 주인공 그림 스크립트(`scripts/build_combat_stage_art.mjs`)가 같은 함수를 쓴다.
 *
 * 몬스터 그림(160px)은 하나의 화소 크기로 그려져 있지 않다 — 정렬된 격자가 없고(가장자리 위상이 고르게 퍼진다) 옛 그림은 한 화소가
 * 2 ~ 4px, 나머지는 1px 남짓이다. 그래서 주인공만 줄여서는 맞지 않는다: 무대에 서는 그림은 모두 같은 격자로 다시 찍는다.
 */
export interface PixelImage {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBufferLike> | Uint8Array<ArrayBufferLike>;
}

export interface PixelBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** 격자 계획 — 원본 1px이 `scale` 칸이고, `body`의 아래 끝이 칸 경계에 놓인다. 단위는 모두 칸이다. */
export interface PixelGridPlan {
    scale: number;
    cols: number;
    rows: number;
    /** 격자 안에서 몸이 차지하는 자리 */
    body: PixelBox;
}

const ALPHA_SOLID = 127;
/** 칸의 이만큼이 그림이면 칠한다 — 가는 창 · 활시위가 끊기지 않으면서 가장자리가 부풀지 않는 값(눈으로 비교했다). */
const CELL_COVERAGE = 0.42;
/** 한 칸 안의 밝기 차이가 이보다 크면 두 색으로 갈라 넓은 쪽을 쓴다 — 평균을 내면 눈 · 외곽선이 흐려진다. */
const SPLIT_LUMA = 18;
const SPLIT_STEPS = 4;

/** 원본 크기 · 몸 자리 · 배율에서 격자를 정한다(그림을 읽지 않아도 자리를 안다). */
export const planPixelGrid = (art: { width: number; height: number }, body: PixelBox, scale: number): PixelGridPlan => {
    const left = Math.ceil(body.x * scale);
    const top = Math.ceil(body.y * scale);
    const bodyW = Math.max(1, Math.round(body.w * scale));
    const bodyH = Math.max(1, Math.round(body.h * scale));
    const right = Math.ceil((art.width - body.x - body.w) * scale);
    const bottom = Math.ceil((art.height - body.y - body.h) * scale);
    return {
        scale,
        cols: left + bodyW + right,
        rows: top + bodyH + bottom,
        body: { x: left, y: top, w: bodyW, h: bodyH },
    };
};

const luma = (r: number, g: number, b: number): number => r * 0.299 + g * 0.587 + b * 0.114;

type Rgb = [number, number, number];

const mean = (cell: readonly number[], pick: (i: number) => boolean): Rgb => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < cell.length; i += 3) {
        if (!pick(i)) continue;
        r += cell[i];
        g += cell[i + 1];
        b += cell[i + 2];
        n += 1;
    }
    return n === 0 ? [0, 0, 0] : [r / n, g / n, b / n];
};

const distance = (cell: readonly number[], i: number, c: Rgb): number => (
    (cell[i] - c[0]) ** 2 + (cell[i + 1] - c[1]) ** 2 + (cell[i + 2] - c[2]) ** 2
);

/** 한 칸의 색 — 밝기가 갈리는 칸은 두 무리로 나눠 넓은 무리의 평균을 쓴다. */
const dominantColor = (cell: readonly number[]): Rgb => {
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < cell.length; i += 3) {
        const l = luma(cell[i], cell[i + 1], cell[i + 2]);
        if (l < luma(cell[lo], cell[lo + 1], cell[lo + 2])) lo = i;
        if (l > luma(cell[hi], cell[hi + 1], cell[hi + 2])) hi = i;
    }
    const spread = luma(cell[hi], cell[hi + 1], cell[hi + 2]) - luma(cell[lo], cell[lo + 1], cell[lo + 2]);
    if (spread <= SPLIT_LUMA) return mean(cell, () => true);
    let dark: Rgb = [cell[lo], cell[lo + 1], cell[lo + 2]];
    let light: Rgb = [cell[hi], cell[hi + 1], cell[hi + 2]];
    let darkCount = 0;
    for (let step = 0; step < SPLIT_STEPS; step += 1) {
        const a = dark;
        const b = light;
        const isDark = (i: number) => distance(cell, i, a) <= distance(cell, i, b);
        darkCount = 0;
        for (let i = 0; i < cell.length; i += 3) if (isDark(i)) darkCount += 1;
        dark = mean(cell, isDark);
        light = mean(cell, (i) => !isDark(i));
    }
    return darkCount * 2 >= cell.length / 3 ? dark : light;
};

/** 그림을 격자에 찍는다 — 반투명 가장자리는 남기지 않는다(칸은 칠하거나 비운다). */
export const rasterizeToGrid = (art: PixelImage, body: PixelBox, plan: PixelGridPlan): PixelImage & { data: Uint8ClampedArray<ArrayBuffer> } => {
    const out = new Uint8ClampedArray(plan.cols * plan.rows * 4);
    const stepX = body.w / plan.body.w;
    const stepY = body.h / plan.body.h;
    const cell: number[] = [];
    for (let row = 0; row < plan.rows; row += 1) {
        const y0 = Math.floor(body.y + (row - plan.body.y) * stepY);
        const y1 = Math.max(y0 + 1, Math.floor(body.y + (row + 1 - plan.body.y) * stepY));
        for (let col = 0; col < plan.cols; col += 1) {
            const x0 = Math.floor(body.x + (col - plan.body.x) * stepX);
            const x1 = Math.max(x0 + 1, Math.floor(body.x + (col + 1 - plan.body.x) * stepX));
            cell.length = 0;
            for (let y = Math.max(0, y0); y < Math.min(art.height, y1); y += 1) {
                for (let x = Math.max(0, x0); x < Math.min(art.width, x1); x += 1) {
                    const i = (y * art.width + x) * 4;
                    if (art.data[i + 3] > ALPHA_SOLID) cell.push(art.data[i], art.data[i + 1], art.data[i + 2]);
                }
            }
            if (cell.length / 3 < (y1 - y0) * (x1 - x0) * CELL_COVERAGE) continue;
            const [r, g, b] = dominantColor(cell);
            const o = (row * plan.cols + col) * 4;
            out[o] = Math.round(r);
            out[o + 1] = Math.round(g);
            out[o + 2] = Math.round(b);
            out[o + 3] = 255;
        }
    }
    return { width: plan.cols, height: plan.rows, data: out };
};

/** 캔버스를 거치면 반투명 색이 조금 달라진다(미리 곱한 알파) — 덧찍힌 표시를 알아볼 때의 허용 차이. */
const MARK_TOLERANCE = 3;
/** 이 거리 안의 세 방향 이상이 몸이면 덧찍힌 자리를 둘레 색으로 메운다(몸을 가로지른 선 · 발등의 점). */
const MARK_FILL_REACH = 5;
/** 날개 위에 덧찍힌 큰 번개 조각의 알파 — 둘레에 1 ~ 2px 테두리를 두르고 있어 그만큼 함께 지운다. */
const BOLT_ALPHA = 0xc8;
const BOLT_RIM = 2;

const NEIGHBOR_STEPS: readonly (readonly [number, number])[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/** 표시 화소의 자리표 — 번개 조각은 테두리까지 */
const findMarkPixels = (art: PixelImage, marks: readonly string[]): Uint8Array => {
    const targets = marks.map((hex) => [0, 2, 4, 6].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)));
    const marked = new Uint8Array(art.width * art.height);
    for (let i = 0; i < marked.length; i += 1) {
        const hit = targets.find((t) => t.every((v, k) => Math.abs(art.data[i * 4 + k] - v) <= MARK_TOLERANCE));
        if (!hit) continue;
        const rim = hit[3] === BOLT_ALPHA ? BOLT_RIM : 0;
        for (let dy = -rim; dy <= rim; dy += 1) {
            for (let dx = -rim; dx <= rim; dx += 1) {
                const x = (i % art.width) + dx;
                const y = Math.floor(i / art.width) + dy;
                if (x >= 0 && y >= 0 && x < art.width && y < art.height) marked[y * art.width + x] = 1;
            }
        }
    }
    return marked;
};

/** 그림 위에 덧찍힌 색점 · 번개 조각(생산 때 찍힌 단색)을 지운 사본 — 몸 위였으면 둘레 색으로 메운다. 색은 `rrggbbaa`다. */
export const eraseFlatMarks = (art: PixelImage, marks: readonly string[] | undefined): PixelImage => {
    if (!marks?.length) return art;
    const marked = findMarkPixels(art, marks);
    const data = new Uint8ClampedArray(art.data);
    marked.forEach((hit, i) => {
        if (!hit) return;
        const x = i % art.width;
        const y = Math.floor(i / art.width);
        const around = NEIGHBOR_STEPS.flatMap(([dx, dy]) => {
            for (let step = 1; step <= MARK_FILL_REACH; step += 1) {
                const nx = x + dx * step;
                const ny = y + dy * step;
                if (nx < 0 || ny < 0 || nx >= art.width || ny >= art.height) return [];
                const at = ny * art.width + nx;
                if (marked[at]) continue;
                return art.data[at * 4 + 3] > ALPHA_SOLID ? [{ at, step }] : [];
            }
            return [];
        });
        if (around.length < 3) {
            data[i * 4 + 3] = 0;
            return;
        }
        const nearest = around.reduce((best, next) => (next.step < best.step ? next : best));
        data.set(art.data.subarray(nearest.at * 4, nearest.at * 4 + 4), i * 4);
    });
    return { width: art.width, height: art.height, data };
};
