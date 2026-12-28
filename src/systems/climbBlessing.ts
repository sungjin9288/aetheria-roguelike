import { CLIMB_BLESSINGS, CLIMB_BLESSING_IDS, type ClimbBlessingId } from '../data/climbBlessings.js';
import type { Monster, Player } from '../types/index.js';

/**
 * 가진 축복의 판정(2026-12-28 숲 조각, FOREST_SLICE_SPEC §6) — 축복은 지금 걷는 지도(`fieldMap.blessings`)에만 있고 숲 조각 싸움
 * (`enemy.slice`)에서만 듣는다. 엔진 · 턴 해석기 · 화면이 이 파일만 읽는다. 난수를 쓰지 않는다.
 */

type BlessingSource = Partial<Pick<Player, 'fieldMap' | 'loc'>> | null | undefined;

export const isClimbBlessingId = (value: unknown): value is ClimbBlessingId => (
    typeof value === 'string' && (CLIMB_BLESSING_IDS as readonly string[]).includes(value)
);

/** 이번 등반에서 고른 축복(고른 순서, 모르는 값 · 겹친 값은 뺀다). 떠난 지역에 남은 지도의 축복은 세지 않는다. */
export const getClimbBlessings = (player: BlessingSource): ClimbBlessingId[] => {
    const field = player?.fieldMap;
    if (!field || field.loc !== player?.loc || !Array.isArray(field.blessings)) return [];
    return [...new Set(field.blessings.filter(isClimbBlessingId))];
};

/** 이 싸움에서 그 축복이 듣는가 — 숲 조각 싸움이고 가지고 있다. */
export const hasClimbBlessing = (player: BlessingSource, enemy: Pick<Monster, 'slice'> | null | undefined, id: ClimbBlessingId): boolean => (
    Boolean(enemy?.slice) && getClimbBlessings(player).includes(id)
);

export const getClimbBlessingName = (id: ClimbBlessingId): string => CLIMB_BLESSINGS[id].name;
