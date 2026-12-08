/**
 * 2026-12 길 필드 시제품(docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 노드 지도의 그래프를 숲길 격자로 옮긴 모양.
 * 노드 지도처럼 씨앗에서 다시 만들고 저장하지 않는다. 칸 좌표는 아래(입구)가 y = 0이다. 표시만 한다 — 걷는 규칙은 노드 지도 그대로다.
 */

/** 길 · 나무 · 덤불 · 바위 · 꽃밭(길이 아닌 칸은 모두 장식) */
export type FieldRoadTileKind = 'path' | 'tree' | 'bush' | 'rock' | 'flowers';

export interface FieldRoadTile {
    kind: FieldRoadTileKind;
    /** 조우 노드 둘레의 길 — 풀숲으로 그린다(표시만) */
    grass?: boolean;
}

export interface FieldRoadPoint {
    x: number;
    y: number;
}

export interface FieldRoadLayout {
    width: number;
    height: number;
    /** 행 우선(y * width + x) */
    tiles: FieldRoadTile[];
    /** 노드 id → 칸 번호 */
    nodeTiles: number[];
    /** `${from}-${to}` → 노드 칸에서 다음 노드 칸까지 걷는 칸 번호(양 끝 포함, 순서대로) */
    edgeRoutes: Readonly<Record<string, readonly number[]>>;
}
