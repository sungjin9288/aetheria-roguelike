import { BALANCE } from '../data/constants';

/**
 * 사냥 지역 지도의 레벨 구간 · 상자 수(노드 지도 생성기 `fieldNodeMapGen.ts`가 읽는다). 2026-11 칸 지도 생성기는
 * 2026-12 정리에서 지웠다 — 구간과 상자 수는 칸 지도와 같은 값이라 노드 지도의 상자 비중이 그대로다(설계 NODE_MAP_RULES §1).
 */

/** 지역 선언 레벨 — 범위([최소, 최대])면 최소, `'infinite'`는 대상 밖이라 0 구간으로 읽는다. */
export type FieldMapLevel = number | readonly number[] | string | undefined;

export const getFieldMapBand = (level: FieldMapLevel): number => {
    const numeric = Number(Array.isArray(level) ? level[0] : level);
    if (!Number.isFinite(numeric) || numeric < 0) return 0;
    return Math.min(BALANCE.FIELD_MAP_SIZE_MAX_BAND, Math.floor(numeric / 10));
};

/** 상자 수 범위 — [최소, 최대] */
export const getFieldChestCountRange = (level: FieldMapLevel): [number, number] => {
    const base = BALANCE.FIELD_CHEST_BASE + Math.floor(getFieldMapBand(level) / 2);
    return [base, base + BALANCE.FIELD_CHEST_EXTRA_MAX];
};
