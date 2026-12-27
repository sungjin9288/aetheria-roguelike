import { pickDecoration } from './fieldRoad';
import { hash01 } from '../utils/fieldRoadScene';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadExit, FieldRoadLayout, FieldRoadTile } from '../types/fieldRoad';

/**
 * 걸어 나가는 출구(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.5) — 꼭대기 마당 위로 갈림길을 이어 붙인다. 길 끝의 칸을 밟으면
 * 그 지역으로 떠난다(`AT.FIELD_SUMMIT`, 판정은 리듀서 그대로 — 들어갈 수 없으면 까닭을 말하고 거부한다). 넓은 지도 화면에서만 쓴다.
 *
 * 칸 번호는 아래에서 위로 매기므로 위에 줄을 더해도 지금 칸 · 노드 · 길의 번호는 그대로다. 마당을 지나지 않고는 이 길에 닿을 수 없다(마당의
 * 윗줄에만 이어진다). 고르기는 칸 번호의 해시다 — 게임 난수를 쓰지 않는다.
 */

/** 마당(가운데 = 0) 기준의 한 갈래 — 길을 이루는 칸들과, 밟으면 떠나는 끝 칸 */
interface ExitBranch {
    readonly path: readonly (readonly [dx: number, dy: number])[];
    /** 푯말이 설 잔디 칸 */
    readonly sign: readonly [dx: number, dy: number];
}

const column = (dx: number, from: number, to: number): [number, number][] => Array.from({ length: to - from + 1 }, (_, i) => [dx, from + i]);

// 마당의 가장 많은 출구 수 — 데이터가 넘으면 계약(tests/field-road-exits.test.js)이 잡는다
export const MAX_ROAD_EXITS = 5;

/**
 * 출구마다 하나씩, 순서대로 — 왼쪽 위 · 오른쪽 위 · 왼쪽 옆 · 오른쪽 옆 · 돌문 뒤. 돌문(폭 두 칸 남짓)이 마당 윗줄 가운데에 서므로 길은 그 옆 칸에서
 * 올라간다. 좁은 휴대폰(8칸 남짓)에서 다 보이게 옆으로 세 칸 안에 둔다. `top`은 가장 윗줄이다.
 */
const getBranches = (top: number): readonly ExitBranch[] => [
    { path: column(-2, 1, top), sign: [-1, top - 1] },
    { path: column(2, 1, top), sign: [1, top - 1] },
    { path: [[-3, 2]], sign: [-3, 1] },
    { path: [[3, 2]], sign: [3, 1] },
    { path: [[-1, 3], [0, 3], ...column(0, 4, top)], sign: [1, 3] },
];

// 마당 한가운데 위로 더 그리는 줄 — 돌문 뒤의 길이 있으면 한 줄 더 올라간다
const getTopRow = (exits: number): number => (exits > 4 ? 5 : 4);

const opened = new WeakMap<FieldRoadLayout, FieldRoadLayout>();

/** 마당 위로 출구의 길을 이은 숲길 — 같은 숲길이면 같은 객체다. 출구가 없으면(시련의 마지막 지도) 길을 잇지 않은 마당이다. */
export const openFieldRoad = (road: FieldRoadLayout, layout: Pick<FieldNodeLayout, 'exits' | 'summit'>): FieldRoadLayout => {
    const cached = opened.get(road);
    if (cached) return cached;
    const destinations = layout.exits.slice(0, MAX_ROAD_EXITS);
    if (destinations.length === 0) {
        const closed: FieldRoadLayout = { ...road, exits: [] };
        opened.set(road, closed);
        return closed;
    }
    const { width } = road;
    const summit = road.nodeTiles[layout.summit];
    const top = getTopRow(destinations.length);
    const at = ([dx, dy]: readonly [number, number]): number => summit + dy * width + dx;
    const branches = getBranches(top).slice(0, destinations.length);
    const path = new Set(branches.flatMap((branch) => branch.path.map(at)));
    // 마당의 윗줄(지금 지도의 마지막 줄) 위로 더하는 줄
    const height = Math.floor(summit / width) + top + 1;
    const tiles: FieldRoadTile[] = Array.from({ length: width * height }, (_, index) => {
        if (path.has(index)) return { kind: 'path' };
        return road.tiles[index] ?? { kind: pickDecoration(hash01(index, 401)) };
    });
    const exits: FieldRoadExit[] = branches.map((branch, index) => ({
        to: destinations[index],
        tile: at(branch.path[branch.path.length - 1]),
        signTile: at(branch.sign),
    }));
    const result: FieldRoadLayout = { ...road, height, tiles, exits };
    opened.set(road, result);
    return result;
};

/** 이 칸을 밟으면 떠나는 지역 — 출구가 아니면 null */
export const getRoadExitAt = (road: Pick<FieldRoadLayout, 'exits'> | null, tile: number | null): string | null => (
    road?.exits?.find((exit) => exit.tile === tile)?.to ?? null
);
