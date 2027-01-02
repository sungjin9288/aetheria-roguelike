import { getRoadTilePoint } from '../../systems/fieldRoadMotion';
import type { TownWorld } from '../../systems/townWalk';

/** 걷는 마을의 자리 — 칸 단위(마을 왼쪽 위에서)를 마을에 대한 %로 옮긴다. 칸이 커지는 넓은 화면에서도 그림과 함께 간다. */
export interface TownPosition {
    left: string;
    top: string;
}

export const getTownPosition = (world: TownWorld, x: number, y: number): TownPosition => (
    { left: `${(x / world.road.width) * 100}%`, top: `${(y / world.road.height) * 100}%` }
);

/** 칸 한가운데 */
export const getTownTilePosition = (world: TownWorld, tile: number): TownPosition => {
    const { x, y } = getRoadTilePoint(world.road, tile);
    return getTownPosition(world, x, y);
};
