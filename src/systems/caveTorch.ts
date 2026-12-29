import { BALANCE } from '../data/constants.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import type { FieldNode, FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { FieldRoadLayout } from '../types/fieldRoad.js';
import type { RoadPoint } from './fieldRoadMotion.js';

/**
 * 굴의 어둠과 횃불(2026-12-29, docs/design/overhaul-2026-12/LIVING_LOOP_SPEC.md §2) — 어느 노드 곁에 횃불대가 서고, 지금 어디가 보이는가.
 * **켜졌는가는 그 노드를 밟았는가(`fieldMap.visited`)다** — 새 세이브 칸이 없고, 막히는 지도가 생기지 않는다. 자리는 지도 씨앗의 도메인 난수라
 * 다시 불러와도 같고 게임 난수를 쓰지 않는다. 어둠은 표시만이다 — 걸을 수 있는 칸 · 조우 · 상자는 그대로다.
 */

const RULES = BALANCE.FIELD_CAVE;

type TorchLayout = Pick<FieldNodeLayout, 'loc' | 'seed' | 'rows' | 'nodes'>;

/** 횃불대가 설 수 있는 노드 — 상자 곁의 불은 상자가 어디인지 말한다 */
const canHoldTorch = (node: FieldNode): boolean => node.kind === 'encounter' || node.kind === 'path';

/** 횃불대가 선 노드(오름차순) — 층 둘마다 하나다. 두 층이 모두 상자면 그 자리는 비운다. */
export const planCaveTorches = (layout: TorchLayout): readonly number[] => {
    const rng = createDomainRandom(layout.seed, layout.loc, 'node-map', 'torch');
    const torches: number[] = [];
    for (let row = 1; row <= layout.rows; row += RULES.TORCH_FLOORS) {
        const spots = layout.nodes.filter((node) => canHoldTorch(node) && node.row >= row && node.row < row + RULES.TORCH_FLOORS);
        const pick = rng();
        if (spots.length > 0) torches.push(spots[Math.floor(pick * spots.length)].id);
    }
    return torches;
};

/** 빛 하나 — 칸 단위, 지도 왼쪽 위에서. `radius` 안은 다 보이고 `fade`만큼 더 가면 완전한 어둠이다 */
export interface CaveLight extends RoadPoint {
    readonly radius: number;
    readonly fade: number;
}

const lightAt = (road: Pick<FieldRoadLayout, 'width' | 'height'>, tile: number, radius: number): CaveLight => ({
    x: (tile % road.width) + 0.5,
    y: road.height - 1 - Math.floor(tile / road.width) + 0.5,
    radius,
    fade: RULES.FADE,
});

/** 움직이지 않는 빛 — 입구와 켠 횃불 */
export const getCaveLights = (road: FieldRoadLayout, visited: readonly number[]): readonly CaveLight[] => [
    lightAt(road, road.nodeTiles[0], RULES.ENTRANCE_SIGHT),
    ...(road.torches ?? []).filter(({ nodeId }) => visited.includes(nodeId)).map(({ tile }) => lightAt(road, tile, RULES.TORCH_SIGHT)),
];

/** 주인공이 든 불 */
export const getCaveHeroLight = (point: RoadPoint, sight: number = RULES.HERO_SIGHT): CaveLight => ({ x: point.x, y: point.y, radius: sight, fade: RULES.FADE });

/** 선 칸에서 본 주인공의 불 */
export const getCaveHeroLightAt = (road: Pick<FieldRoadLayout, 'width' | 'height'>, tile: number, sight: number = RULES.HERO_SIGHT): CaveLight => lightAt(road, tile, sight);

/** 그 자리의 어둠(0 = 환하다, 1 = 보이지 않는다) — 빛이 겹치면 더 밝다 */
export const getCaveDarkness = (lights: readonly CaveLight[], x: number, y: number): number => lights.reduce((dark, light) => {
    if (dark === 0) return 0;
    const t = Math.min(1, Math.max(0, (Math.hypot(x - light.x, y - light.y) - light.radius) / light.fade));
    return dark * t * t * (3 - 2 * t);
}, 1);

/** 그 칸이 조금이라도 보이는가 — 아니면 거기 무엇이 있는지 그리지도 말하지도 않는다 */
export const isCaveTileSeen = (road: Pick<FieldRoadLayout, 'width' | 'height'>, lights: readonly CaveLight[], tile: number): boolean => {
    const { x, y } = lightAt(road, tile, 0);
    return getCaveDarkness(lights, x, y) < 1;
};
