import { FIELD_ROAD_TILE_PX, type FieldRoadTilemap } from './fieldRoadScene';

/** 흙길 · 풀숲의 중심선 — 화가(`utils/fieldRoadPaint.ts`)가 픽셀마다 중심선까지의 거리로 길의 덮임을 정한다. */

const T = FIELD_ROAD_TILE_PX;

export interface Seg {
    ax: number;
    ay: number;
    bx: number;
    by: number;
}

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
        const a = center(cell);
        register(kind === 'path' ? dirt : tall, { ax: a.x, ay: a.y, bx: a.x, by: a.y }, [cell]);
        [[1, 0], [0, 1]].forEach(([dc, dr]) => {
            if ((cell % width) + dc >= width || Math.floor(cell / width) + dr >= height) return;
            const next = cell + dc + dr * width;
            const other = ground[next];
            if (other !== 'path' && other !== 'tall') return;
            const b = center(next);
            if (other === kind) register(kind === 'path' ? dirt : tall, { ax: a.x, ay: a.y, bx: b.x, by: b.y }, [cell, next]);
            // 흙길은 풀숲 칸의 문턱까지만 이어진다(풀숲이 길을 삼킨다)
            else register(dirt, kind === 'path' ? { ax: a.x, ay: a.y, bx: (a.x + b.x) / 2, by: (a.y + b.y) / 2 } : { ax: b.x, ay: b.y, bx: (a.x + b.x) / 2, by: (a.y + b.y) / 2 }, [cell, next]);
        });
    });
    return { dirt, tall };
};
