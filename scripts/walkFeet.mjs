/**
 * 앞 · 뒤로 걷는 네 컷의 두 발을 번갈아 내딛게 한다(2026-12-25, 소유자 요청 "자연스러운 무빙 등이 없잖아").
 * 생성 원본은 네 컷이 모두 **같은 발**을 내밀어(발 높이만 조금 다르다) 위로 걸으면 걷는 것이 아니라 미끄러지는 것처럼 보였다. 새로 그리지 않고 그
 * 컷의 다리를 쓴다 — 0번(디딤)의 다리를 좌우로 뒤집어 2번에, 1번(모음)의 다리를 뒤집어 3번에 놓는다. 몸 · 망토 · 무기는 컷마다 그대로다.
 * 옆걸음은 원본의 다리가 이미 번갈아 나가므로 손대지 않는다. 결정론이다.
 */
import { WALK_FRAMES, WALK_ROW } from '../src/data/spriteSheets.ts';

/** 다리로 보는 높이(발바닥에서 위로) — 이 위의 망토 · 옷자락은 뒤집지 않는다 */
const LEG_ROWS = 9;
/** 발이 있는 칸을 찾는 높이 — 옷자락을 피해 신발만 본다 */
const SHOE_ROWS = 6;
/** 신발은 이만큼은 넓다 — 더 좁은 것은 지팡이 · 창의 끝이다 */
const SHOE_MIN_WIDTH = 4;
/** 몸통 가운데에서 이보다 먼 것은 발이 아니다(왼쪽 · 오른쪽) */
const SHOE_REACH = [14, 16];
/** 벌어진 두 발 사이의 틈 */
const SHOE_GAP = 3;
/** 든 발은 디딘 발보다 이만큼 높다 */
const LIFT_ROWS = 4;

const alphaAt = (sheet, x, y) => sheet.data[(y * sheet.width + x) * 4 + 3];

/** 한 컷의 신발이 놓인 가로 범위 [처음, 끝) — 몸통 가운데에 가장 가까운 신발에서 틈 안의 신발까지 */
const findShoes = (sheet, left, [cellW], [anchorX, ground]) => {
    const inked = (x) => {
        let rows = 0;
        for (let y = ground - SHOE_ROWS; y < ground; y += 1) if (alphaAt(sheet, left + x, y) > 0) rows += 1;
        return rows >= 2;
    };
    const runs = [];
    for (let x = 0; x < cellW; x += 1) {
        if (!inked(x)) continue;
        const start = x;
        while (x < cellW && inked(x)) x += 1;
        if (x - start >= SHOE_MIN_WIDTH && start >= anchorX - SHOE_REACH[0] && x <= anchorX + SHOE_REACH[1]) runs.push([start, x]);
    }
    if (runs.length === 0) return null;
    const away = ([start, end]) => Math.abs((start + end) / 2 - anchorX);
    const [first, ...rest] = [...runs].sort((a, b) => away(a) - away(b));
    return rest.reduce(([start, end], run) => {
        if (run[0] >= end && run[0] - end <= SHOE_GAP) return [start, run[1]];
        if (run[1] <= start && start - run[1] <= SHOE_GAP) return [run[0], end];
        return [start, end];
    }, first);
};

/** 다리 그림 — 줄마다 화소(0이면 비었다) */
const readLegs = (sheet, left, [from, to], ground) => Array.from({ length: LEG_ROWS }, (_, row) => (
    Array.from({ length: to - from }, (__, i) => {
        const at = ((ground - LEG_ROWS + row) * sheet.width + left + from + i) * 4;
        return [...sheet.data.subarray(at, at + 4)];
    })));

const writeLegs = (sheet, left, from, ground, legs) => {
    legs.forEach((pixels, row) => pixels.forEach((pixel, i) => {
        sheet.data.set(pixel, ((ground - LEG_ROWS + row) * sheet.width + left + from + i) * 4);
    }));
};

const flip = (legs) => legs.map((row) => [...row].reverse());

/** 반쪽(왼발 0 · 오른발 1)의 가로 범위 — 폭이 홀수면 가운데 칸은 어느 쪽도 아니다 */
const halfOf = (legs, side) => {
    const width = legs[0].length;
    const half = Math.floor(width / 2);
    return side === 0 ? [0, half] : [width - half, width];
};
/** 그 발의 바닥 줄(아래로 클수록 낮다) */
const soleOf = (legs, side) => {
    const [from, to] = halfOf(legs, side);
    return legs.findLastIndex((row) => row.slice(from, to).filter((pixel) => pixel[3] > 0).length >= 2);
};
/** 든 발(더 높은 쪽) — 같으면 null */
const raisedSide = (legs) => {
    const [left, right] = [soleOf(legs, 0), soleOf(legs, 1)];
    return left === right ? null : left < right ? 0 : 1;
};
/** 한 발을 `rows`줄 든다 — 발목을 그만큼 줄이고 신발은 온전히 둔다 */
const raise = (legs, side, rows) => {
    const [from, to] = halfOf(legs, side);
    const empty = [0, 0, 0, 0];
    return legs.map((row, y) => row.map((pixel, x) => (x < from || x >= to ? pixel : legs[y + rows]?.[x] ?? empty)));
};

/** 시트의 앞 · 뒤 줄을 고친다(시트를 그 자리에서 바꾼다) — 신발을 찾지 못한 줄은 이유를 돌려준다 */
export const alternateFeet = (sheet, { cell, anchor }) => {
    const [cellW] = cell;
    const ground = anchor[1];
    return [WALK_ROW.down, WALK_ROW.up].flatMap((row) => {
        const lefts = Array.from({ length: WALK_FRAMES }, (_, i) => (row * WALK_FRAMES + i) * cellW);
        const shoes = lefts.map((left) => findShoes(sheet, left, cell, anchor));
        if (shoes.some((span) => span === null)) return [`${row}번 줄에서 신발을 찾지 못했다`];
        // 네 컷의 신발을 합친 범위가 두 발의 자리다 — 한 컷만 보면 든 발을 놓쳐 가운데가 어긋난다
        const span = [Math.min(...shoes.map(([from]) => from)), Math.max(...shoes.map(([, to]) => to))];
        const [strideArt, passing] = lefts.slice(0, 2).map((left) => readLegs(sheet, left, span, ground));
        const lifted = raisedSide(strideArt) ?? raisedSide(passing) ?? 1;
        const already = Math.abs(soleOf(strideArt, 0) - soleOf(strideArt, 1));
        const raised = raise(strideArt, lifted, Math.max(0, LIFT_ROWS - already));
        // 모은 자세에서 조금 뜬 발과 같은 발을 든다 — 디딤 → 모음이 한 걸음으로 이어진다
        const stride = (raisedSide(passing) ?? lifted) === lifted ? raised : flip(raised);
        writeLegs(sheet, lefts[0], span[0], ground, stride);
        writeLegs(sheet, lefts[2], span[0], ground, flip(stride));
        writeLegs(sheet, lefts[3], span[0], ground, flip(passing));
        return [];
    });
};
