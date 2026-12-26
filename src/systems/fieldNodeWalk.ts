import { BALANCE } from '../data/constants';
import type { FieldNode, FieldNodeKind, FieldNodeLayout } from '../types/fieldNodeMap';

/**
 * 2026-12 노드 지도 걷기(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §3 · §6). 순수 함수이고 게임 난수를 쓰지 않는다 —
 * 같은 지도 · 같은 자리면 같은 걸음이다. 밟을 수 있는 노드는 밟은 노드와 밟은 가장 높은 층 + 1 이하의 노드다(2026-12-26 소유자 결정 "길 모양은 전부
 * 다 갈 수 있어야", FREE_WALK_PLAN §2) — 층 건너뛰기는 없다. 안개는 밟은 가장 높은 층 + 2층이다(정할 사항 3 (a)).
 * 자동 걸음 · 노드 단추는 이어진 위쪽 노드만 고른다. 자동 오르기는 조우 최다 경로를 오르되 상자를 고르지 않고(정할 사항 8 (a), 원장 §196), 하루 자동 탐험은 상자 최대 경로를 오른다(§6).
 */

export type FieldNodeStopReason = 'summit' | 'chest' | 'arrived' | 'unreachable';

export type FieldNodeStep =
    | { kind: 'step'; nodeId: number }
    | { kind: 'stop'; reason: FieldNodeStopReason };

const STEP_RANK: Readonly<Record<FieldNodeKind, number>> = {
    encounter: 0,
    summit: 0,
    path: 1,
    chest: 2,
    entrance: 3,
};

export const getFieldNode = (layout: FieldNodeLayout, id: number): FieldNode | undefined => layout.nodes[id];

export const getNextFieldNodes = (layout: FieldNodeLayout, id: number): FieldNode[] => (
    (layout.nodes[id]?.next ?? []).map((nextId) => layout.nodes[nextId])
);

/** 밟은 가장 높은 층 */
const getHighestVisitedRow = (layout: FieldNodeLayout, visited: readonly number[]): number => (
    visited.reduce((highest, id) => Math.max(highest, layout.nodes[id]?.row ?? 0), 0)
);

/** 밟을 수 있는 노드인가 — 리듀서가 걸음을 받는 조건이다. 이미 밟은 노드이거나, 층이 밟은 가장 높은 층 + 1 이하다(제자리는 걸음이 아니다). */
export const canStepToFieldNode = (layout: FieldNodeLayout, field: { readonly pos: number; readonly visited: readonly number[] }, to: number): boolean => {
    const node = layout.nodes[to];
    if (!node || to === field.pos) return false;
    return field.visited.includes(to) || node.row <= getHighestVisitedRow(layout, field.visited) + 1;
};

/** 노드 종류가 보이는가 — 위치 · 길은 늘 보이고, 종류는 밟은 가장 높은 층 + 안개 층 수까지 · 밟은 노드 · 입구 · 꼭대기 마당만 보인다(내려와도 본 것은 남는다). */
export const isFieldNodeKindVisible = (
    layout: FieldNodeLayout, currentId: number, nodeId: number, visited: readonly number[] = [],
): boolean => {
    const node = layout.nodes[nodeId];
    const current = layout.nodes[currentId];
    if (!node || !current) return false;
    if (node.kind === 'entrance' || node.kind === 'summit' || visited.includes(nodeId)) return true;
    return node.row <= Math.max(current.row, getHighestVisitedRow(layout, visited)) + BALANCE.FIELD_NODE_FOG_ROWS;
};

/** from에서 위로 올라 target에 닿을 수 있는가(from = target이면 참) */
export const canReachFieldNode = (layout: FieldNodeLayout, from: number, target: number): boolean => {
    const goal = layout.nodes[target];
    if (!goal || !layout.nodes[from]) return false;
    const seen = new Set<number>();
    const stack = [from];
    while (stack.length > 0) {
        const id = stack.pop() as number;
        if (id === target) return true;
        if (seen.has(id) || layout.nodes[id].row >= goal.row) continue;
        seen.add(id);
        stack.push(...layout.nodes[id].next);
    }
    return false;
};

const byStepPreference = (a: FieldNode, b: FieldNode) => STEP_RANK[a.kind] - STEP_RANK[b.kind] || a.col - b.col;

interface RouteScore {
    chests: number;
    encounters: number;
    next: number | null;
}

/**
 * 노드마다 꼭대기까지 가장 좋은 길의 점수와 다음 노드 — `compare`가 앞세우는 길, 같으면 왼쪽 열이다. 노드 id는 층 순서라
 * 뒤에서부터 한 번 훑으면 된다.
 */
const scoreFieldNodeRoutes = (
    layout: FieldNodeLayout, compare: (a: RouteScore, b: RouteScore) => number,
): Map<number, RouteScore> => {
    const best = new Map<number, RouteScore>();
    for (let index = layout.nodes.length - 1; index >= 0; index -= 1) {
        const node = layout.nodes[index];
        const choice = node.next
            .map((id) => ({ id, score: best.get(id) as RouteScore, col: layout.nodes[id].col }))
            .sort((a, b) => compare(a.score, b.score) || a.col - b.col)[0];
        best.set(node.id, {
            chests: (node.kind === 'chest' ? 1 : 0) + (choice?.score.chests ?? 0),
            encounters: (node.kind === 'encounter' ? 1 : 0) + (choice?.score.encounters ?? 0),
            next: choice?.id ?? null,
        });
    }
    return best;
};

/**
 * 자동 오르기 한 걸음 — 지금 노드에서 꼭대기까지 조우가 가장 많은 길(같으면 왼쪽 열)의 다음 노드다. 그 노드가 상자면 밟지 않고
 * 멈춘다(이유 '상자') — 상자는 플레이어가 고른다. 꼭대기 마당에서 멈춘다.
 * 바로 다음 층만 보고 조우 > 오솔길을 고르던 첫 규칙은 지도당 조우가 적은 길로 빠져 상자 ÷ 조우가 격자 자동 걷기보다 +18%였다(원장 §196).
 * `visited`의 상자는 이미 열린 상자라 지나간다 — 되돌아온 뒤 켠 자동 걷기가 빈 상자 앞에서 멈추지 않는다.
 */
export const planNodeAutoClimb = (layout: FieldNodeLayout, pos: number, visited: readonly number[] = []): FieldNodeStep => {
    if (layout.nodes[pos]?.kind === 'summit') return { kind: 'stop', reason: 'summit' };
    const next = scoreFieldNodeRoutes(layout, (a, b) => b.encounters - a.encounters).get(pos)?.next ?? null;
    if (next === null) return { kind: 'stop', reason: 'unreachable' };
    return layout.nodes[next].kind === 'chest' && !visited.includes(next) ? { kind: 'stop', reason: 'chest' } : { kind: 'step', nodeId: next };
};

/**
 * 누른 노드까지 한 걸음 — 목표로 가는 다음 층 노드 중 같은 우선순위로 고른다. 목표가 상자면 그 상자는 밟지만,
 * 가는 길의 닫힌 상자는 밟지 않는다 — 상자를 거쳐야만 닿으면 멈춘다. `visited`의 상자는 이미 열렸다.
 */
export const planNodeRouteTo = (layout: FieldNodeLayout, pos: number, target: number, visited: readonly number[] = []): FieldNodeStep => {
    if (pos === target) return { kind: 'stop', reason: 'arrived' };
    const toward = getNextFieldNodes(layout, pos).filter((node) => canReachFieldNode(layout, node.id, target));
    if (toward.length === 0) return { kind: 'stop', reason: 'unreachable' };
    const direct = toward.find((node) => node.id === target);
    if (direct) return { kind: 'step', nodeId: direct.id };
    const safe = toward.filter((node) => node.kind !== 'chest' || visited.includes(node.id)).sort(byStepPreference);
    return safe.length > 0 ? { kind: 'step', nodeId: safe[0].id } : { kind: 'stop', reason: 'chest' };
};

/** 하루 자동 탐험의 경로 — from 다음 노드부터 꼭대기까지. 상자가 가장 많은 길, 같으면 조우가 많은 길, 같으면 왼쪽이다. */
export const planNodeChestRoute = (layout: FieldNodeLayout, from: number): number[] => {
    const best = scoreFieldNodeRoutes(layout, (a, b) => b.chests - a.chests || b.encounters - a.encounters);
    const route: number[] = [];
    for (let id = best.get(from)?.next ?? null; id !== null; id = best.get(id)?.next ?? null) route.push(id);
    return route;
};

/** 자동 오르기를 멈출 때까지 — 지나간 노드(시작 노드 제외)와 멈춘 이유 */
export const walkNodeAutoClimb = (layout: FieldNodeLayout, from: number): { path: number[]; stop: FieldNodeStopReason } => {
    const path: number[] = [];
    let pos = from;
    for (let guard = 0; guard < layout.nodes.length; guard += 1) {
        const step = planNodeAutoClimb(layout, pos);
        if (step.kind === 'stop') return { path, stop: step.reason };
        path.push(step.nodeId);
        pos = step.nodeId;
    }
    return { path, stop: 'unreachable' };
};
