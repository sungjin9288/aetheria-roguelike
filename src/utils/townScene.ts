import type { TownLook, TownMap } from '../data/townMaps';
import { FIELD_ROAD_PALETTE } from '../data/fieldRoadPalette';
import { TOWN_GROUND_PALETTES, TOWN_PALETTE } from '../data/townPalette';
import { getTownMark, type TownPlace, type TownWorld } from '../systems/townWalk';
import { paintFieldRoad, type FieldRoadPixels, type FieldRoadStructure } from './fieldRoadPaint';
import { getFieldRoadPillarSprite } from './fieldRoadPillar';
import { FIELD_ROAD_TILE_PX, hash01, type FieldRoadGround, type FieldRoadProp, type FieldRoadPropKind, type FieldRoadTilemap } from './fieldRoadScene';
import type { FieldRoadSprite } from './fieldRoadSprites';
import { getTownFixtureSprite } from './townFixtures';
import { getTownHouseSprite } from './townHouses';
import { WORLD_SKIRT_TOP_ROWS, extendRoadTilemap } from './worldRoadScene';

/**
 * 걷는 마을의 그림(2026-12, ONE_WORLD_PLAN.md §4.2) — 손으로 짠 격자를 길 지도의 타일 지도와 건물로 옮기고, 길 지도의 화가(`utils/fieldRoadPaint.ts`)가 칠한다.
 * 바닥 · 나무 · 물의 붓질이 필드와 같은 코드라 화소 크기와 빛이 같다. 고르기(나무 모양 · 흔들림)는 칸 번호의 해시다 — 같은 마을은 언제나 같은 그림이다.
 */

const T = FIELD_ROAD_TILE_PX;
const PROP_BY_MARK: Readonly<Record<string, FieldRoadPropKind>> = { o: 'oak', p: 'pine', b: 'bush', f: 'flowers', r: 'rock' };
/** 시설이 아닌 큰 조각 */
const DECOR_BY_MARK: Readonly<Record<string, TownLook>> = { W: 'fountain', n: 'signpost', D: 'stairs' };
const PROP_JITTER_PX = 2;
// 건물의 밑변 — 칸 바닥에서 이만큼 위
const STRUCTURE_BASE_INSET = 4;
const SHADOW_RATIO = 0.46;

const groundOf = (map: TownMap, col: number, row: number): FieldRoadGround => {
    const mark = getTownMark(map, col, row);
    if (mark === '#') return 'path';
    if (mark === '=') return 'paved';
    if (mark === '~') return 'water';
    if (mark === '.' || mark === 'n' || mark in PROP_BY_MARK) return 'grass';
    // 돌바닥에 선 것(분수 · 돌기둥 · 게시판)의 발밑도 돌바닥이다
    return [-1, 1].some((side) => getTownMark(map, col + side, row) === '=') ? 'paved' : 'lot';
};

/** 손으로 짠 격자 → 화가가 읽는 타일 지도. 나무 · 덤불의 자리는 격자가, 모양은 칸 번호의 해시가 정한다 */
export const buildTownTilemap = (world: TownWorld): FieldRoadTilemap => {
    const { map, road: { width, height } } = world;
    const cells = Array.from({ length: width * height }, (_, cell) => ({ cell, col: cell % width, row: Math.floor(cell / width) }));
    const props = cells.flatMap(({ cell, col, row }): FieldRoadProp[] => {
        const kind = PROP_BY_MARK[getTownMark(map, col, row)];
        if (!kind) return [];
        const jitter = Math.floor(hash01(cell, 302) * (PROP_JITTER_PX * 2 + 1)) - PROP_JITTER_PX;
        return [{ kind, col, row, variant: hash01(cell, 300) < 0.5 ? 0 : 1, flip: hash01(cell, 301) < 0.5, dx: jitter }];
    });
    const ground = cells.map(({ col, row }) => groundOf(map, col, row));
    // 흙길은 문지방까지 이어진다 — 건물에 덮이는 칸이라 걷는 칸은 늘지 않는다
    world.places.forEach(({ footprint: { col, row, w, h } }) => {
        const sill = (row + h - 1) * width + col + Math.floor(w / 2);
        if (ground[sill] === 'lot') ground[sill] = 'path';
    });
    return { width, height, ground, props, nodeCells: [], routeCells: {}, plaza: [] };
};

const spriteOf = (look: TownLook): FieldRoadSprite<string> => {
    switch (look) {
        case 'inn': case 'smithy': case 'hall': case 'shop': return getTownHouseSprite(look);
        // 에테르 거울은 어느 지역에나 선 제국 돌기둥과 같은 돌이다
        case 'pillar': return getFieldRoadPillarSprite();
        default: return getTownFixtureSprite(look);
    }
};

const toStructure = (look: TownLook, { col, row, w, h }: TownPlace['footprint']): FieldRoadStructure => {
    const sprite = spriteOf(look);
    return {
        sprite,
        palette: look === 'pillar' ? FIELD_ROAD_PALETTE : TOWN_PALETTE,
        cx: Math.round((col + w / 2) * T),
        baseY: (row + h) * T - 1 - STRUCTURE_BASE_INSET,
        shadow: Math.round(sprite.w * SHADOW_RATIO),
    };
};

/** 마을의 건물 — 밑변이 위에 있는 것부터 */
export const getTownStructures = (world: TownWorld): readonly FieldRoadStructure[] => {
    const decor = world.map.rows.flatMap((line, row) => [...line].flatMap((mark, col) => (
        mark in DECOR_BY_MARK ? [toStructure(DECOR_BY_MARK[mark], { col, row, w: 1, h: 1 })] : []
    )));
    return [...world.places.map(({ spot, footprint }) => toStructure(spot.look, footprint)), ...decor].sort((a, b) => a.baseY - b.baseY || a.cx - b.cx);
};

const painted = new WeakMap<TownWorld, FieldRoadPixels>();

/** 바깥 숲만큼 내려간 자리 */
const shiftDown = (structure: FieldRoadStructure): FieldRoadStructure => ({ ...structure, baseY: structure.baseY + WORLD_SKIRT_TOP_ROWS * T });

/**
 * 마을 한 장(칸당 48픽셀) — 바뀌는 것이 없어 한 번만 칠한다. 넓은 지도 화면의 길 지도처럼 위 · 아래에 걷지 못하는 숲을 이어(`utils/worldRoadScene.ts`)
 * 북쪽 돌문과 남쪽 길 끝이 화면의 표시 · 단추에 덮이지 않는다. 놓는 자리는 `getWorldSkirtStyle(마을의 줄 수)`다.
 */
export const paintTown = (world: TownWorld): FieldRoadPixels => {
    const cached = painted.get(world);
    if (cached) return cached;
    const pixels = paintFieldRoad(extendRoadTilemap(buildTownTilemap(world)), {
        biome: world.map.biome, palette: world.map.ground && TOWN_GROUND_PALETTES[world.map.ground], structures: getTownStructures(world).map(shiftDown),
    });
    painted.set(world, pixels);
    return pixels;
};
