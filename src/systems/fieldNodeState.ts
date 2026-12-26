import { generateFieldNodeMap } from './fieldNodeMapGen';
import { canStepToFieldNode, planNodeChestRoute } from './fieldNodeWalk';
import { readFieldTrait } from './fieldTrait';
import type { FieldMapState } from '../types/fieldMap';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { GameMap } from '../types/map';

/**
 * 2026-12 노드 지도의 걷는 상태(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §3 · §4 · §6). 모양은 씨앗에서 다시 만들고
 * (`generateFieldNodeMap`), 세이브에는 `FieldMapState`(`shape: 'node'`)만 남는다 — `pos` · `visited`가 노드 번호다.
 * 순수 함수이고 게임 난수를 쓰지 않는다. 조우 노드 하나는 지금의 `explore()` 한 번이라 조우 n번 = 탐험 n번이다.
 */

/** 지도 상태의 노드 모양 — 시련은 지역 데이터 대신 계획(`plan`)의 레벨 · 출구를 쓴다. */
export const getFieldNodeLayout = (
    state: Pick<FieldMapState, 'loc' | 'seed' | 'trait' | 'plan'>,
    mapData: GameMap,
): FieldNodeLayout => generateFieldNodeMap(
    state.loc,
    state.seed,
    state.plan?.level ?? mapData.level,
    state.plan?.exits ?? mapData.exits ?? [],
    readFieldTrait(state),
);

/** 새 노드 지도 상태 — 입구에 선다(조우의 리듬은 노드가 정한다). */
export const createFieldNodeState = (
    base: Pick<FieldMapState, 'loc' | 'seq' | 'seed'> & Partial<Pick<FieldMapState, 'plan' | 'autoRun'>>,
): FieldMapState => ({
    shape: 'node',
    loc: base.loc,
    seq: base.seq,
    seed: base.seed,
    pos: 0,
    visited: [0],
    openedChests: [],
    pending: null,
    autoRun: Boolean(base.autoRun),
    ...(base.plan ? { plan: base.plan } : {}),
});

export type FieldNodeStepOutcome =
    | { kind: 'blocked' }
    | { kind: 'moved' }
    | { kind: 'summit' }
    | { kind: 'chest'; chestId: number }
    | { kind: 'encounter' };

export interface FieldNodeStepResult {
    state: FieldMapState;
    outcome: FieldNodeStepOutcome;
}

export interface FieldNodeStepOptions {
    /** 오늘의 시련 — 상자가 아닌 중간 노드가 모두 조우다(설계 §7, 지금 시련의 촘촘한 조우를 옮긴다). */
    pathIsEncounter?: boolean;
}

const insertSorted = (list: readonly number[], value: number): number[] => (
    list.includes(value) ? [...list] : [...list, value].sort((a, b) => a - b)
);

/**
 * 한 걸음 — 밟은 노드이거나 밟은 가장 높은 층 + 1 이하의 노드로 간다(`canStepToFieldNode`). 처리할 일이 남았으면 걷지 않는다(연타해도 갈라지지 않는다).
 * 이미 밟은 노드는 자리만 바뀐다 — 조우 · 상자는 처음 밟을 때 한 번이다(마당은 다시 고를 수 있다). 조우 노드는 처리할 일 `encounter`를 남기고, 상자 노드는 상자 번호를 돌려준다(상자 전이는 리듀서 `openFieldChest`).
 */
export const resolveFieldNodeStep = (
    field: FieldMapState,
    layout: FieldNodeLayout,
    nodeId: number,
    options: FieldNodeStepOptions = {},
): FieldNodeStepResult => {
    const blocked = { state: field, outcome: { kind: 'blocked' as const } };
    if (field.pending || !Number.isInteger(nodeId) || !canStepToFieldNode(layout, field, nodeId)) return blocked;
    const node = layout.nodes[nodeId];
    const moved: FieldMapState = { ...field, pos: nodeId, visited: insertSorted(field.visited, nodeId) };
    if (node.kind === 'summit') return { state: moved, outcome: { kind: 'summit' } };
    if (field.visited.includes(nodeId)) return { state: moved, outcome: { kind: 'moved' } };
    if (node.kind === 'chest' && node.chestId !== undefined) {
        return {
            state: { ...moved, openedChests: insertSorted(field.openedChests, node.chestId) },
            outcome: { kind: 'chest', chestId: node.chestId },
        };
    }
    if (node.kind === 'encounter' || (node.kind === 'path' && options.pathIsEncounter)) {
        return { state: { ...moved, pending: { kind: 'encounter' } }, outcome: { kind: 'encounter' } };
    }
    return { state: moved, outcome: { kind: 'moved' } };
};

/** 밟아도 아무 일이 없는 노드인가(이미 밟았거나 빈 길) — 화면은 이런 노드에서 결과를 기다리지 않고 이어 걷는다. 위의 걸음 판정 그대로다. */
export const isQuietFieldNodeStep = (
    field: FieldMapState, layout: FieldNodeLayout, nodeId: number, options: FieldNodeStepOptions = {},
): boolean => resolveFieldNodeStep(field, layout, nodeId, options).outcome.kind === 'moved';

export const isAtFieldNodeSummit = (field: Pick<FieldMapState, 'pos'>, layout: FieldNodeLayout): boolean => (
    field.pos === layout.summit
);

/** 하루 자동 탐험을 이어 갈 수 있다 — 자동으로 시작한 지도이고 아직 꼭대기 마당에 닿은 적이 없다(설계 §6). 마당에서 내려와도 끝난 자동 탐험이다. */
export const isFieldNodeAutoResumable = (field: FieldMapState | null | undefined, layout: FieldNodeLayout | null): boolean => (
    Boolean(field?.autoRun && layout && !isAtFieldNodeSummit(field, layout) && !field.visited.includes(layout.summit))
);

/** 하루 자동 탐험의 다음 노드 — 상자 최대 경로(같으면 조우가 많은 길, 같으면 왼쪽). 마당이면 null(끝). */
export const planFieldNodeAutoRunStep = (field: Pick<FieldMapState, 'pos'>, layout: FieldNodeLayout): number | null => (
    isAtFieldNodeSummit(field, layout) ? null : planNodeChestRoute(layout, field.pos)[0] ?? null
);
