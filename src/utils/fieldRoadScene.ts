import type { FieldRoadLayout } from '../types/fieldRoad';

/**
 * 2026-12 숲길 지도(FieldRoadView) — 숲길 격자(`systems/fieldRoad.ts`)를 픽셀 타일 지도로 옮긴다. 표시만 한다.
 * 칸은 위에서 아래로 센다(격자 y의 반대 — 0행이 꼭대기 마당). 바닥(잔디 · 흙길 · 풀숲 · 물)과 그 위에 서는 것(나무 · 덤불 · 바위 …)을 나눠 정하고,
 * 그리는 것은 화가(`utils/fieldRoadPaint.ts`)다. 게임 난수를 쓰지 않는다 — 고르기는 칸 번호의 해시다(같은 지도 = 같은 그림).
 */

/** 지도 한 칸의 픽셀 수 — 휴대폰에서 칸의 CSS 크기와 같다 */
export const FIELD_ROAD_TILE_PX = 48;

/** `paved`(넓은 돌바닥) · `lot`(건물 터 — 잔디로 칠하고 반딧불은 앉지 않는다)는 손으로 짠 마을(`utils/townScene.ts`)에만 있다 */
export type FieldRoadGround = 'grass' | 'path' | 'tall' | 'water' | 'paved' | 'lot';
/**
 * `landmark` = 바이옴 조각(원장 §206) — 지도마다 길가의 키 큰 나무 자리 한두 곳에 그 지역다운 큰 조각을 세운다.
 * `pillar` = 제국 돌기둥(`utils/fieldRoadPillar.ts`) — 어느 지역에서나 입구 곁에 하나 선다.
 */
export type FieldRoadPropKind = 'oak' | 'pine' | 'bush' | 'rock' | 'flowers' | 'stump' | 'sign' | 'gate' | 'landmark' | 'pillar';

export interface FieldRoadProp {
    kind: FieldRoadPropKind;
    col: number;
    row: number;
    variant: 0 | 1;
    flip: boolean;
    /** 칸 안에서 옆으로 비낀 픽셀 */
    dx: number;
}

export interface FieldRoadTilemap {
    width: number;
    height: number;
    /** 행 우선(row * width + col), 위에서 아래 */
    ground: FieldRoadGround[];
    /** 그리는 순서(위 → 아래) — 아래 것이 위 것을 덮는다 */
    props: FieldRoadProp[];
    /** 노드 id → 칸 */
    nodeCells: number[];
    /** 연결 key(`from-to`) → 걷는 칸(순서대로) */
    routeCells: Record<string, number[]>;
    /** 꼭대기 마당의 공터 칸 */
    plaza: number[];
}

/** 위로 솟아 윗칸을 가리는 것 — 윗칸이 길이면 세우지 않는다(길 위의 상자 · 말이 가려진다) */
export const TALL_PROP_KINDS: readonly FieldRoadPropKind[] = ['oak', 'pine', 'landmark', 'pillar'];

// 길에 붙은 칸은 이 확률로 비워 둔다(길가 풀밭)
const ROADSIDE_EMPTY_CHANCE = 0.28;
// 빈 길가 풀밭에 꽃이 피는 확률
const ROADSIDE_FLOWER_CHANCE = 0.3;
// 길가 나무 중 침엽수의 비율(깊은 숲은 `DEEP_PINE_CHANCE`)
const ROADSIDE_PINE_CHANCE = 0.3;
const DEEP_PINE_CHANCE = 0.6;
// 연못 — 지도 높이 이만큼마다 하나까지, 서로 이만큼(행) 떨어진다
const POND_ROWS_PER_POND = 9;
const POND_MIN_ROW_GAP = 5;
const POND_WIDE_CHANCE = 0.5;
const PROP_JITTER_PX = 2;
// 바이옴 조각 — 지도 높이 이만큼마다 하나(최소 하나), 서로 이만큼(행) 떨어진다. 입구 · 꼭대기에서 이만큼 안쪽 줄에만 둔다.
export const LANDMARK_ROWS_PER_PIECE = 14;
const LANDMARK_MIN_ROW_GAP = 7;
const LANDMARK_EDGE_ROWS = 3;

/** 칸 번호 · 소금 → [0, 1) — 정수 해시(mulberry32 한 번) */
export const hash01 = (index: number, salt: number): number => {
    let t = (index * 374761393 + salt * 668265263) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 격자 칸 번호(아래가 0행) → 지도 칸 번호(위가 0행) */
export const roadTileToCell = (road: Pick<FieldRoadLayout, 'width' | 'height'>, index: number): number => {
    const x = index % road.width;
    const y = Math.floor(index / road.width);
    return (road.height - 1 - y) * road.width + x;
};

// 치우지 않는 그림 — 지도의 표지다
const FIXED_PROP_KINDS: readonly FieldRoadPropKind[] = ['gate', 'pillar', 'landmark'];

/** 물도 표지도 아닌 칸인가 — 나무 · 바위는 `clearStandingTile`이 치운다 */
export const canClearTile = (road: Pick<FieldRoadLayout, 'width' | 'height'>, tilemap: Pick<FieldRoadTilemap, 'ground' | 'props'>, tile: number): boolean => {
    const cell = roadTileToCell(road, tile);
    return tilemap.ground[cell] !== 'water' && !tilemap.props.some(({ kind, col, row }) => FIXED_PROP_KINDS.includes(kind) && [cell, cell + road.width].includes(row * road.width + col));
};

/** 사람이 선 칸을 비운 그림 — 그 칸의 소품과, 바로 아래 칸에서 그 칸까지 자란 나무를 뺀다. 샛길이 열리며 연못이 옮겨 와 겹치면 그 칸만 땅이다. 표시만이다 */
export const clearStandingTile = (road: Pick<FieldRoadLayout, 'width' | 'height'>, tilemap: FieldRoadTilemap, tile: number): FieldRoadTilemap => {
    const cell = roadTileToCell(road, tile);
    return {
        ...tilemap,
        ground: tilemap.ground[cell] === 'water' ? tilemap.ground.map((kind, at) => (at === cell ? 'grass' : kind)) : tilemap.ground,
        props: tilemap.props.filter(({ kind, col, row }) => {
            const at = row * road.width + col;
            return at !== cell && !(at === cell + road.width && TALL_PROP_KINDS.includes(kind));
        }),
    };
};

/** 이미 무엇이 있어 사람이 설 수 없는 칸(격자 번호) — 물과 꽃이 아닌 모든 소품이다. 표시만 읽는다(걷는 칸은 `getWalkableFieldTiles`). */
export const getSolidRoadTiles = (road: Pick<FieldRoadLayout, 'width' | 'height' | 'torches' | 'spurs'>, tilemap: Pick<FieldRoadTilemap, 'ground' | 'props'>): ReadonlySet<number> => {
    const taken = new Set(tilemap.props.filter(({ kind }) => kind !== 'flowers').map(({ col, row }) => row * road.width + col));
    [...(road.torches ?? []).map(({ tile }) => tile), ...(road.spurs ?? []).flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile])]
        .forEach((tile) => taken.add(roadTileToCell(road, tile)));
    return new Set(tilemap.ground.flatMap((_, index) => {
        const cell = roadTileToCell(road, index);
        return taken.has(cell) || tilemap.ground[cell] === 'water' ? [index] : [];
    }));
};

const neighbors8 = (width: number, height: number, cell: number): number[] => {
    const col = cell % width;
    const row = Math.floor(cell / width);
    const out: number[] = [];
    for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
            const c = col + dc;
            const r = row + dr;
            if ((dc || dr) && c >= 0 && c < width && r >= 0 && r < height) out.push(r * width + c);
        }
    }
    return out;
};

/** 길이 아닌 2×2(또는 3×2) 빈터를 골라 연못으로 만든다 — 위에서부터, 서로 떨어지게. */
const pickPonds = (width: number, height: number, blocked: ReadonlySet<number>): Set<number> => {
    const water = new Set<number>();
    const limit = Math.floor(height / POND_ROWS_PER_POND);
    const free = (col: number, row: number) => col >= 1 && col < width - 1 && row >= 1 && row < height - 1 && !blocked.has(row * width + col);
    const candidates: { col: number; row: number; roll: number }[] = [];
    for (let row = 1; row < height - 2; row += 1) {
        for (let col = 1; col < width - 2; col += 1) {
            if (free(col, row) && free(col + 1, row) && free(col, row + 1) && free(col + 1, row + 1)) {
                candidates.push({ col, row, roll: hash01(row * width + col, 60) });
            }
        }
    }
    const taken: number[] = [];
    candidates.sort((a, b) => a.roll - b.roll).forEach(({ col, row }) => {
        if (taken.length >= limit || taken.some((r) => Math.abs(r - row) < POND_MIN_ROW_GAP)) return;
        taken.push(row);
        const wide = hash01(row * width + col, 61) < POND_WIDE_CHANCE && free(col + 2, row) && free(col + 2, row + 1);
        for (let dc = 0; dc < (wide ? 3 : 2); dc += 1) {
            water.add(row * width + col + dc);
            water.add((row + 1) * width + col + dc);
        }
    });
    return water;
};

/**
 * 제국 돌기둥이 설 칸 — 입구 노드에서 가장 가까운 잔디 칸. 키 큰 것의 규칙(윗칸이 길 · 물이면 세우지 않는다)을 지키고 푯말의 칸은 비켜 간다.
 * 같은 거리면 아랫줄(들어오는 길 쪽), 그다음은 푯말의 맞은편이다 — 푯말과 기둥이 길 양쪽에 선다. 난수를 쓰지 않는다. 설 곳이 없으면(길뿐인 격자) undefined.
 */
const pickPillarCell = (width: number, ground: readonly FieldRoadGround[], entrance: number, signCell: number | undefined): number | undefined => {
    const entranceCol = entrance % width;
    const entranceRow = Math.floor(entrance / width);
    const signSide = signCell === undefined ? 0 : Math.sign((signCell % width) - entranceCol);
    const spots = ground.flatMap((kind, cell) => {
        if (kind !== 'grass' || cell === signCell || cell < width || ground[cell - width] !== 'grass') return [];
        const dx = (cell % width) - entranceCol;
        const dy = Math.floor(cell / width) - entranceRow;
        return [{ cell, distance: dx * dx + dy * dy, dy, signward: Math.sign(dx) * signSide }];
    });
    spots.sort((a, b) => a.distance - b.distance || b.dy - a.dy || a.signward - b.signward || a.cell - b.cell);
    return spots[0]?.cell;
};

// 숲길 객체는 `generateFieldRoad`가 캐시한다 — 그 객체가 살아 있는 동안만 지도를 붙들어 둔다
const tilemapCache = new WeakMap<FieldRoadLayout, FieldRoadTilemap>();

/** 숲길 격자 → 픽셀 타일 지도. 같은 숲길 객체면 같은 지도다. */
export const buildFieldRoadTilemap = (road: FieldRoadLayout): FieldRoadTilemap => {
    const cached = tilemapCache.get(road);
    if (cached) return cached;
    const { width, height } = road;
    const cellCount = width * height;
    const colOf = (cell: number) => cell % width;
    const rowOf = (cell: number) => Math.floor(cell / width);

    const nodeCells = road.nodeTiles.map((index) => roadTileToCell(road, index));
    const routeCells: Record<string, number[]> = {};
    Object.entries(road.edgeRoutes).forEach(([key, route]) => {
        routeCells[key] = route.map((index) => roadTileToCell(road, index));
    });

    // 꼭대기 마당 = 마지막 노드(생성기가 언제나 마지막에 둔다) — 그 칸과 윗줄의 3×2가 공터다
    const summit = nodeCells[nodeCells.length - 1] ?? 0;
    const plaza: number[] = [];
    for (let row = Math.max(0, rowOf(summit) - 1); row <= rowOf(summit); row += 1) {
        for (let col = Math.max(0, colOf(summit) - 1); col <= Math.min(width - 1, colOf(summit) + 1); col += 1) plaza.push(row * width + col);
    }

    const ground: FieldRoadGround[] = new Array<FieldRoadGround>(cellCount).fill('grass');
    road.tiles.forEach((tile, index) => {
        if (tile.kind === 'path') ground[roadTileToCell(road, index)] = tile.grass ? 'tall' : 'path';
    });
    plaza.forEach((cell) => { ground[cell] = 'path'; });
    const isWalk = (cell: number) => ground[cell] === 'path' || ground[cell] === 'tall';
    // 출구의 푯말이 설 칸(`systems/fieldRoadExits.ts`)에는 연못을 파지 않는다
    const exitSignCells = new Set((road.exits ?? []).map(({ signTile }) => roadTileToCell(road, signTile)));
    // 굴의 횃불대(`systems/caveTorch.ts`) · 막힌 샛길(`systems/fieldSpur.ts`)이 설 칸은 비워 둔다 — 켜지고 열리므로 지도 그림이 아니라 그 위의 층이다
    const layerTiles = [
        ...(road.torches ?? []).map(({ tile }) => tile), ...(road.spurs ?? []).flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile]),
        // 땅의 규칙(`systems/fieldLand.ts`)이 놓는 빙판 · 바위 · 물레 · 돌기둥도 나무 · 연못과 겹치지 않는다
        ...(road.land ? [...road.land.slick, ...road.land.rocks, ...(road.land.device ? [road.land.device.tile] : [])] : []),
    ];
    const layerCells = new Set(layerTiles.map((tile) => roadTileToCell(road, tile)));
    const walkSet = new Set([...ground.flatMap((kind, cell) => (kind === 'grass' ? [] : [cell])), ...exitSignCells, ...layerCells]);
    pickPonds(width, height, walkSet).forEach((cell) => { ground[cell] = 'water'; });

    // 입구 = 노드 0(생성기가 언제나 처음에 둔다) — 들어오는 길 옆에 푯말을 세운다
    const entrance = nodeCells[0] ?? 0;
    const entry = rowOf(entrance) + 1 < height ? entrance + width : entrance;
    const signCell = [entry + 1, entry - 1].find((cell) => rowOf(cell) === rowOf(entry) && ground[cell] === 'grass');
    const pillarCell = pickPillarCell(width, ground, entrance, signCell);

    const props: FieldRoadProp[] = [];
    const place = (kind: FieldRoadPropKind, cell: number, jitter: boolean) => props.push({
        kind,
        col: colOf(cell),
        row: rowOf(cell),
        variant: hash01(cell, 4) < 0.5 ? 0 : 1,
        flip: hash01(cell, 5) < 0.5,
        dx: jitter ? Math.round((hash01(cell, 6) - 0.5) * 2 * PROP_JITTER_PX) : 0,
    });
    // 마당 맨 윗줄 가운데의 돌문
    place('gate', Math.max(0, rowOf(summit) - 1) * width + colOf(summit), false);
    road.tiles.forEach((tile, index) => {
        const cell = roadTileToCell(road, index);
        if (ground[cell] !== 'grass') return;
        if (layerCells.has(cell)) return;
        if (cell === signCell || exitSignCells.has(cell)) {
            place('sign', cell, false);
            return;
        }
        if (cell === pillarCell) {
            // 뒤집지 않는다 — 어느 지도에서나 같은 기둥이고, 빛은 왼쪽 위에서 온다
            props.push({ kind: 'pillar', col: colOf(cell), row: rowOf(cell), variant: 0, flip: false, dx: 0 });
            return;
        }
        const around = neighbors8(width, height, cell);
        const roadside = around.some(isWalk);
        const lakeside = around.some((n) => ground[n] === 'water');
        const border = colOf(cell) === 0 || colOf(cell) === width - 1;
        // 윗칸이 길 · 물이면 키 큰 나무를 세우지 않는다(길 위의 것 · 연못을 가린다) — 돌기둥 · 출구 푯말의 앞도 낮은 것만 둔다
        const above = cell - width;
        const lowOnly = above >= 0 && (ground[above] !== 'grass' || above === pillarCell || exitSignCells.has(above) || layerCells.has(above));
        const tree = (pineChance: number): FieldRoadPropKind => (hash01(cell, 7) < pineChance ? 'pine' : 'oak');
        if (!roadside && !lakeside) {
            place(lowOnly ? 'bush' : tree(DEEP_PINE_CHANCE), cell, false);
            return;
        }
        if (border && !lowOnly) {
            place(tree(ROADSIDE_PINE_CHANCE), cell, false);
            return;
        }
        if (hash01(cell, 1) < ROADSIDE_EMPTY_CHANCE) {
            if (hash01(cell, 2) < ROADSIDE_FLOWER_CHANCE) place('flowers', cell, true);
            return;
        }
        if (tile.kind === 'tree') place(lowOnly ? (hash01(cell, 3) < 0.5 ? 'bush' : 'stump') : tree(ROADSIDE_PINE_CHANCE), cell, !lowOnly);
        else if (tile.kind === 'bush') place('bush', cell, true);
        else if (tile.kind === 'rock') place('rock', cell, true);
        else place('flowers', cell, true);
    });
    // 바이옴 조각 — 길가(걷는 칸에 맞닿음)에 선 키 큰 나무 자리 가운데서 칸 해시가 작은 순으로, 서로 떨어지게 고른다.
    //   키 큰 나무 자리라 윗칸은 길 · 물이 아니다(길 위의 상자 · 말을 가리지 않는 배치 규칙이 그대로 선다).
    const landmarkLimit = Math.max(1, Math.floor(height / LANDMARK_ROWS_PER_PIECE));
    const takenRows: number[] = [];
    props
        .map((prop, index) => ({ prop, index, cell: prop.row * width + prop.col }))
        .filter(({ prop, cell }) => (prop.kind === 'oak' || prop.kind === 'pine')
            && prop.col > 0 && prop.col < width - 1
            && prop.row >= LANDMARK_EDGE_ROWS && prop.row < height - LANDMARK_EDGE_ROWS
            && neighbors8(width, height, cell).some(isWalk))
        .sort((a, b) => hash01(a.cell, 91) - hash01(b.cell, 91))
        .forEach(({ prop, index }) => {
            if (takenRows.length >= landmarkLimit || takenRows.some((row) => Math.abs(row - prop.row) < LANDMARK_MIN_ROW_GAP)) return;
            takenRows.push(prop.row);
            props[index] = { ...prop, kind: 'landmark', dx: 0 };
        });
    props.sort((a, b) => a.row - b.row || a.col - b.col);

    const tilemap: FieldRoadTilemap = { width, height, ground, props, nodeCells, routeCells, plaza };
    tilemapCache.set(road, tilemap);
    return tilemap;
};
