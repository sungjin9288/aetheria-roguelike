import type { CSSProperties } from 'react';
import { hash01, type FieldRoadGround, type FieldRoadProp, type FieldRoadPropKind, type FieldRoadTilemap } from './fieldRoadScene';

/**
 * 넓은 지도 화면의 지도 바깥 땅(2026-12, ONE_WORLD_PLAN §4.1) — 지도가 화면 전체를 쓰면 입구에서는 아래 단추가, 꼭대기에서는 위 표시가
 * 주인공을 덮는다. 지도의 위 · 아래에 걷지 못하는 숲을 이어 그려, 주인공이 어디에 서든 덮이지 않는 높이로 굴릴 수 있게 한다.
 * 그림만 늘린다 — 걷는 칸 · 노드 · 길 격자는 그대로다. 고르기는 칸 번호의 해시다(같은 지도 = 같은 그림).
 */
export const WORLD_SKIRT_TOP_ROWS = 4;
export const WORLD_SKIRT_BOTTOM_ROWS = 9;
/** 덮는 것이 낮을 때 입구 아래로 보이는 바깥 땅 — 더 굴려 숲만 보이게 하지 않는다 */
const SKIRT_REST_ROWS = 3;
/** 입구에 선 주인공의 발이 지도 아래 끝에서 떨어진 칸 수(칸 중심) */
const ENTRANCE_ROWS_FROM_EDGE = 1.5;
const PINE_CHANCE = 0.6;
const ROADSIDE_LOW_CHANCE = 0.55;

const skirtProp = (kind: FieldRoadPropKind, col: number, row: number, cell: number): FieldRoadProp => ({
    kind, col, row, variant: hash01(cell, 304) < 0.5 ? 0 : 1, flip: hash01(cell, 305) < 0.5, dx: 0,
});

/** 바깥 땅 한 칸에 설 것 — 깊은 숲은 나무, 길가는 낮은 덤불 · 꽃이거나 비워 둔다. 길은 줄을 바꾸지 않고 내려가므로 나무의 윗칸은 언제나 잔디다. */
const growSkirt = (ground: readonly FieldRoadGround[], width: number, cell: number): FieldRoadProp | null => {
    if (ground[cell] !== 'grass') return null;
    const col = cell % width;
    const row = Math.floor(cell / width);
    const roadside = (col > 0 && ground[cell - 1] !== 'grass') || (col < width - 1 && ground[cell + 1] !== 'grass');
    if (roadside) {
        if (hash01(cell, 301) >= ROADSIDE_LOW_CHANCE) return null;
        return skirtProp(hash01(cell, 302) < 0.6 ? 'bush' : 'flowers', col, row, cell);
    }
    return skirtProp(hash01(cell, 303) < PINE_CHANCE ? 'pine' : 'oak', col, row, cell);
};

// 바닥 층의 캐시(`paintFieldRoad`)가 지도 객체를 열쇠로 쓴다 — 같은 지도면 늘린 지도도 같은 객체여야 한다
const extended = new WeakMap<FieldRoadTilemap, FieldRoadTilemap>();

/** 지도의 위 · 아래에 바깥 땅을 이어 붙인 지도 — 입구로 들어오는 길은 아래 끝까지 이어진다. */
export const extendRoadTilemap = (tilemap: FieldRoadTilemap): FieldRoadTilemap => {
    const cached = extended.get(tilemap);
    if (cached) return cached;
    const { width } = tilemap;
    const height = tilemap.height + WORLD_SKIRT_TOP_ROWS + WORLD_SKIRT_BOTTOM_ROWS;
    const shift = WORLD_SKIRT_TOP_ROWS * width;
    const lastRow = tilemap.ground.slice((tilemap.height - 1) * width);
    // 물가에서 끝난 땅(하늘에 뜬 섬 · 호숫가)은 물이 이어진다. 마당 위로 출구의 길이 이어진 지도(`openFieldRoad`)면 그 길도 숲 속으로 이어진다 — 마당이 맨 윗줄이면 위는 숲뿐이다
    const opensUp = tilemap.plaza.every((cell) => cell >= width);
    const firstRow = tilemap.ground.slice(0, width).map((kind): FieldRoadGround => (kind === 'water' || (opensUp && kind === 'path') ? kind : 'grass'));
    const ground: FieldRoadGround[] = [
        ...Array.from({ length: WORLD_SKIRT_TOP_ROWS }, () => firstRow).flat(),
        ...tilemap.ground,
        ...Array.from({ length: WORLD_SKIRT_BOTTOM_ROWS }, () => lastRow.map((kind): FieldRoadGround => (kind === 'grass' || kind === 'water' ? kind : 'path'))).flat(),
    ];
    const grown = ground.flatMap((_, cell) => {
        const inside = cell >= shift && cell < shift + tilemap.ground.length;
        const prop = inside ? null : growSkirt(ground, width, cell);
        return prop ? [prop] : [];
    });
    const props = [...tilemap.props.map((prop) => ({ ...prop, row: prop.row + WORLD_SKIRT_TOP_ROWS })), ...grown]
        .sort((a, b) => a.row - b.row || a.col - b.col);
    const result: FieldRoadTilemap = {
        width,
        height,
        ground,
        props,
        nodeCells: tilemap.nodeCells.map((cell) => cell + shift),
        routeCells: Object.fromEntries(Object.entries(tilemap.routeCells).map(([key, cells]) => [key, cells.map((cell) => cell + shift)])),
        plaza: tilemap.plaza.map((cell) => cell + shift),
    };
    extended.set(tilemap, result);
    return result;
};

/** 지도 그림 · 시간대 빛이 지도 칸 밖으로 바깥 땅만큼 넘치게 놓는다(지도 칸 = 100%). */
export const getWorldSkirtStyle = (mapRows: number): CSSProperties => ({
    top: `${(-WORLD_SKIRT_TOP_ROWS / mapRows) * 100}%`,
    bottom: 'auto',
    height: `${((mapRows + WORLD_SKIRT_TOP_ROWS + WORLD_SKIRT_BOTTOM_ROWS) / mapRows) * 100}%`,
});

export interface WorldRoadMaxTopInput {
    /** 지도의 줄 수(바깥 땅 빼고) */
    mapRows: number;
    /** 칸의 크기(px) */
    tilePx: number;
    viewHeight: number;
    /** 아래를 덮는 것의 높이(px, 틈 · 노드 반 칸 포함) */
    clearance: number;
}

/** 세로로 굴릴 수 있는 끝(px) — 입구의 주인공이 아래를 덮는 것 위에 설 만큼만 바깥 땅을 보인다. */
export const getWorldRoadMaxTop = ({ mapRows, tilePx, viewHeight, clearance }: WorldRoadMaxTopInput): number => {
    const needed = clearance / tilePx - ENTRANCE_ROWS_FROM_EDGE;
    const below = Math.min(WORLD_SKIRT_BOTTOM_ROWS, Math.max(SKIRT_REST_ROWS, needed));
    return Math.max(0, (WORLD_SKIRT_TOP_ROWS + mapRows + below) * tilePx - viewHeight);
};
