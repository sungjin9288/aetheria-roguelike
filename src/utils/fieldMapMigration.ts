import type { FieldMapState, FieldMapTrait, FieldPending } from '../types/fieldMap.js';

/**
 * `DATA_VERSION` 5.2(2026-12 칸 지도 정리, docs/design/overhaul-2026-12/NODE_MAP_RULES.md §8 · 정할 사항 10 (a)) —
 * 세이브에 남은 칸 지도(`shape` 없음)를 같은 지역 · 순번 · 씨앗의 노드 지도로 바꾼다. 본편 세이브와 오늘의 시련 세이브가
 * 같은 `migrateData`를 거친다. 칸 번호(`pos` · `visited` · `danger`)는 노드 지도에서 뜻이 없어 버리고 입구에 선다.
 *
 * - 처리할 일(조우 · 미믹 · 문 · 출구)은 그대로 남긴다 — 리로드로 조우 · 미믹을 피하지 못한다. 미믹 처리는 지도 모양 없이
 *   `(seed, loc, chestId)`만 읽으므로 씨앗을 바꾸지 않는다. 미믹이 기다리던 상자 번호는 열린 상자로 남긴다
 *   (같은 번호의 노드 상자를 다시 열어 같은 미믹을 두 번 만나지 않는다).
 * - 칸 지도에서 연 상자 번호는 버린다 — 노드 지도의 상자는 다른 자리라 새 지도의 상자다(지도를 새로 받은 것과 같다).
 * - 자동 탐험 · 고른 성격 · 시련 계획은 그대로다(자동 탐험 횟수를 두 번 쓰지 않는다).
 * - 이미 노드 지도면 그대로 돌려준다(멱등). 읽을 수 없는 값이면 `null`(대기 상태에서 새 지도를 만든다).
 */

const TRAITS: readonly FieldMapTrait[] = ['plain', 'elite', 'chest', 'event', 'quiet'];

const toCount = (value: unknown): number => Math.max(0, Math.trunc(Number(value) || 0));

const readPending = (value: unknown): FieldPending | null => {
    if (!value || typeof value !== 'object') return null;
    const pending = value as Record<string, unknown>;
    if (pending.kind === 'encounter' || pending.kind === 'door') return { kind: pending.kind };
    if (pending.kind === 'exit' && typeof pending.to === 'string') return { kind: 'exit', to: pending.to };
    if (pending.kind === 'mimic' && Number.isInteger(pending.chestId) && Number(pending.chestId) >= 0) {
        return { kind: 'mimic', chestId: Number(pending.chestId) };
    }
    return null;
};

const readPlan = (value: unknown): FieldMapState['plan'] | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const plan = value as Record<string, unknown>;
    if (!Array.isArray(plan.exits) || typeof plan.level !== 'number') return undefined;
    return { exits: plan.exits.filter((exit): exit is string => typeof exit === 'string'), level: plan.level };
};

export const migrateGridFieldMap = (value: unknown): FieldMapState | null | undefined => {
    if (value === undefined || value === null) return value;
    if (typeof value !== 'object') return null;
    const field = value as Record<string, unknown>;
    if (field.shape === 'node') return value as FieldMapState;
    if (typeof field.loc !== 'string' || !field.loc) return null;
    const pending = readPending(field.pending);
    const plan = readPlan(field.plan);
    const trait = TRAITS.find((entry) => entry === field.trait);
    return {
        shape: 'node',
        loc: field.loc,
        seq: toCount(field.seq),
        seed: toCount(field.seed),
        pos: 0,
        visited: [0],
        openedChests: pending?.kind === 'mimic' ? [pending.chestId] : [],
        pending,
        autoRun: Boolean(field.autoRun),
        ...(trait ? { trait } : {}),
        ...(plan ? { plan } : {}),
    };
};
