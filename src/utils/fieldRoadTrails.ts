import { FIELD_ROAD_TILE_PX, type FieldRoadTilemap } from './fieldRoadScene';

/** 흙길 · 풀숲의 중심선 — 화가(`utils/fieldRoadPaint.ts`)가 픽셀마다 중심선까지의 거리로 길의 덮임을 정한다. */

const T = FIELD_ROAD_TILE_PX;

export interface Seg {
    ax: number;
    ay: number;
    bx: number;
    by: number;
}

const ARMS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const CURVE_STEPS = 4;

interface Point {
    x: number;
    y: number;
}

/** 두 칸 경계의 가운데를 잇고 칸 가운데를 조절점으로 하는 2차 곡선 — 짧은 선분으로 나눈다 */
const curve = (from: Point, turn: Point, to: Point): Seg[] => {
    const at = (t: number): Point => ({
        x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * turn.x + t ** 2 * to.x,
        y: (1 - t) ** 2 * from.y + 2 * (1 - t) * t * turn.y + t ** 2 * to.y,
    });
    return Array.from({ length: CURVE_STEPS }, (_, i) => {
        const [a, b] = [at(i / CURVE_STEPS), at((i + 1) / CURVE_STEPS)];
        return { ax: a.x, ay: a.y, bx: b.x, by: b.y };
    });
};

export const segDistance = (segs: readonly Seg[], x: number, y: number): number => {
    let best = Infinity;
    for (const s of segs) {
        const vx = s.bx - s.ax;
        const vy = s.by - s.ay;
        const len2 = vx * vx + vy * vy;
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * vx + (y - s.ay) * vy) / len2));
        const dx = x - (s.ax + vx * t);
        const dy = y - (s.ay + vy * t);
        best = Math.min(best, dx * dx + dy * dy);
    }
    return Math.sqrt(best);
};

/** 칸마다 그 둘레를 지나는 길 중심선(흙길 · 풀숲) — 픽셀은 자기 칸의 목록만 본다 */
export const buildTrails = (tilemap: FieldRoadTilemap): { dirt: Seg[][]; tall: Seg[][] } => {
    const { width, height, ground } = tilemap;
    const dirt: Seg[][] = ground.map(() => []);
    const tall: Seg[][] = ground.map(() => []);
    const center = (cell: number) => ({ x: (cell % width) * T + T / 2, y: Math.floor(cell / width) * T + T / 2 });
    const isTrail = (cell: number): boolean => ground[cell] === 'path' || ground[cell] === 'tall';
    const neighbor = (cell: number, dc: number, dr: number): number | null => {
        const col = (cell % width) + dc;
        const row = Math.floor(cell / width) + dr;
        return col >= 0 && col < width && row >= 0 && row < height ? row * width + col : null;
    };
    const register = (list: Seg[][], seg: Seg, cells: readonly number[]) => {
        const seen = new Set<number>();
        cells.forEach((cell) => {
            for (let dr = -1; dr <= 1; dr += 1) {
                for (let dc = -1; dc <= 1; dc += 1) {
                    const col = (cell % width) + dc;
                    const row = Math.floor(cell / width) + dr;
                    const n = row * width + col;
                    if (col < 0 || col >= width || row < 0 || row >= height || seen.has(n)) continue;
                    seen.add(n);
                    list[n].push(seg);
                }
            }
        });
    };
    ground.forEach((kind, cell) => {
        if (kind === 'paved') {
            // 흙길은 돌바닥 밑까지 이어진다 — 둥근 모퉁이 사이에 잔디가 비치지 않는다
            [-1, 1, -width, width].forEach((step) => {
                const next = cell + step;
                if (ground[next] !== 'path' || (Math.abs(step) === 1 && Math.floor(next / width) !== Math.floor(cell / width))) return;
                const [a, b] = [center(cell), center(next)];
                register(dirt, { ax: a.x, ay: a.y, bx: b.x, by: b.y }, [cell, next]);
            });
            return;
        }
        if (kind !== 'path' && kind !== 'tall') return;
        const list = kind === 'path' ? dirt : tall;
        const a = center(cell);
        const arms = ARMS.flatMap(([dc, dr]) => {
            const next = neighbor(cell, dc, dr);
            return next !== null && isTrail(next) ? [{ x: a.x + (dc * T) / 2, y: a.y + (dr * T) / 2 }] : [];
        });
        const [first, second] = arms;
        // 모퉁이는 곡선이다 — 주인공이 도는 곡선(`systems/fieldRoadMotion.ts`)과 같은 식이라 길 한가운데를 걷는다
        if (arms.length === 2 && first.x !== second.x && first.y !== second.y) curve(first, a, second).forEach((seg) => register(list, seg, [cell]));
        else if (arms.length === 0) register(list, { ax: a.x, ay: a.y, bx: a.x, by: a.y }, [cell]);
        // 흙길은 풀숲 칸의 문턱까지만 이어진다(풀숲이 길을 삼킨다)
        else arms.forEach((arm) => register(list, { ax: a.x, ay: a.y, bx: arm.x, by: arm.y }, [cell]));
        // 네 칸이 모두 길이면 한가운데에 잔디 구멍이 남지 않는다
        const block = [neighbor(cell, 1, 0), neighbor(cell, 0, 1), neighbor(cell, 1, 1)];
        if (block.every((next) => next !== null && isTrail(next))) {
            const b = { x: a.x + T, y: a.y + T };
            register([cell, ...block].every((next) => ground[next as number] === 'tall') ? tall : dirt, { ax: a.x, ay: a.y, bx: b.x, by: b.y }, [cell, block[2] as number]);
        }
    });
    return { dirt, tall };
};
