import type { ClimbRecord, FieldMapState } from '../types/fieldMap.js';

/**
 * 숲 조각의 등반 기록(2026-12-28, FOREST_SLICE_SPEC §6 결산) — 읽기와 한 차례의 더하기. 기록은 지금 지도(`fieldMap.climb`)에만 있고 지도와
 * 함께 사라진다. 순수 함수이고 게임 판정은 지킴이에 이미 도전했는지만 읽는다.
 */

const EMPTY: ClimbRecord = { fights: 0, slashes: 0, packs: 0, broken: 0, guarded: 0 };

const toCount = (value: unknown): number => Math.max(0, Math.trunc(Number(value) || 0));

/** 이 지도의 기록 — 없으면 빈 기록이다. 세이브에서 온 수는 여기서 거른다. */
export const readClimbRecord = (field: Pick<FieldMapState, 'climb'> | null | undefined): ClimbRecord => {
    const climb = field?.climb;
    if (!climb || typeof climb !== 'object') return EMPTY;
    const hpPct = toCount(climb.worst?.hpPct);
    return {
        fights: toCount(climb.fights),
        slashes: toCount(climb.slashes),
        packs: toCount(climb.packs),
        broken: toCount(climb.broken),
        guarded: toCount(climb.guarded),
        ...(climb.worst && hpPct > 0 ? { worst: { hpPct: Math.min(100, hpPct), foe: String(climb.worst.foe ?? '') } } : {}),
        ...(climb.guardian ? { guardian: climb.guardian } : {}),
    };
};

/** 전투 한 차례가 남기는 사실. */
export interface ClimbTurnFacts {
    /** 이 차례에 싸움이 어떻게 끝났는가 — 이어지면 null. */
    readonly ended: 'won' | 'fled' | null;
    /** 걸으며 벤 싸움의 차례. */
    readonly slashed: boolean;
    readonly pack: boolean;
    readonly guardian: boolean;
    readonly heavyBroken: boolean;
    readonly heavyGuarded: boolean;
    /** 피해를 받은 차례 끝의 생명(실효 최대의 %) — 받지 않았으면 null. */
    readonly hpPct: number | null;
    readonly foe: string;
}

/** 한 차례를 더한 기록 — 적을 것이 없으면 같은 참조. */
export const addClimbTurn = (record: ClimbRecord, facts: ClimbTurnFacts): ClimbRecord => {
    const ended = facts.ended !== null;
    const worse = facts.hpPct !== null && facts.hpPct < (record.worst?.hpPct ?? Infinity);
    if (!ended && !facts.heavyBroken && !facts.heavyGuarded && !worse) return record;
    return {
        ...record,
        fights: record.fights + (ended && !facts.slashed ? 1 : 0),
        slashes: record.slashes + (ended && facts.slashed ? 1 : 0),
        packs: record.packs + (ended && facts.pack && !facts.guardian ? 1 : 0),
        broken: record.broken + (facts.heavyBroken ? 1 : 0),
        guarded: record.guarded + (facts.heavyGuarded ? 1 : 0),
        ...(worse && facts.hpPct !== null ? { worst: { hpPct: facts.hpPct, foe: facts.foe } } : {}),
        ...(facts.ended !== null && facts.guardian ? { guardian: facts.ended } : {}),
    };
};
