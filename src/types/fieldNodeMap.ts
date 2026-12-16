/**
 * 2026-12 노드 지도(docs/design/overhaul-2026-12/NODE_MAP_RULES.md) — 격자 지도를 대신할 세로 그림 지도의 모양.
 * 격자 지도(`fieldMap.ts`)처럼 모양은 씨앗에서 다시 만들고 저장하지 않는다. 아직 게임 경로는 이것을 읽지 않는다(PR 1 규칙 코어).
 */

/** 0 = 왼쪽 · 1 = 가운데 · 2 = 오른쪽 열 */
export type FieldNodeColumn = 0 | 1 | 2;

/**
 * 입구 · 조우(밟으면 `explore()` 한 번) · 상자(지금 상자 전이) · 오솔길(아무 일 없음) · 꼭대기 마당(출구 · 보스 문 · 다시 오르기).
 * 조우 노드는 결과를 고정하지 않는다 — 전투 · 사건 · 모닥불 · 행상인은 지금 탐험 판정이 정한다(정할 사항 2 (a)).
 */
export type FieldNodeKind = 'entrance' | 'encounter' | 'chest' | 'path' | 'summit';

/**
 * 2026-12 랜드마크(원장 §204) — 조우 노드에 붙는 기척. 결과를 고정하지 않고 그 노드의 탐험 한 번의 문턱만 기울인다
 * (`systems/fieldNodeOmen.ts`). 모양 · 종류와 다른 도메인 난수로 붙이고 노드 객체에는 싣지 않는다.
 */
export type FieldNodeOmen = 'elite' | 'campfire' | 'event';

export interface FieldNode {
    id: number;
    /** 0 = 입구, 1 ~ rows = 중간 층, rows + 1 = 꼭대기 마당 */
    row: number;
    col: FieldNodeColumn;
    kind: FieldNodeKind;
    /** 상자 노드의 상자 번호(지도 안에서 0부터) — 미믹 · 보상 해시가 읽는다 */
    chestId?: number;
    /** 바로 위 층에서 이어지는 노드 id(열 순서) */
    next: number[];
}

/** 생성기가 지키는 경로 목표 — 상자 최대 경로가 여는 상자 수, 모든 경로의 조우 범위 [encounterMin, encounterMin + encounterSpread] */
export interface FieldNodeTargets {
    chests: number;
    encounterMin: number;
    encounterSpread: number;
}

export interface FieldNodeLayout {
    loc: string;
    seed: number;
    band: number;
    /** 중간 층 수 */
    rows: number;
    /** id 순서 = 아래 층부터, 층 안에서는 왼쪽부터. 입구는 0, 꼭대기 마당은 마지막이다. */
    nodes: FieldNode[];
    entrance: number;
    summit: number;
    /** 꼭대기 마당의 출구 목적지(지역 데이터 순서) */
    exits: string[];
    targets: FieldNodeTargets;
    /** 생성 시도가 모두 실패해 고정 비상 지도를 쓴다 */
    emergency: boolean;
}

/** 입구 → 꼭대기 경로 하나의 묶음 */
export interface FieldNodePathTally {
    encounters: number;
    chests: number;
}
