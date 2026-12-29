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

/** 그 계승 단계에서 제단에 나올 수 있는 축복(목록 순서) — 계승하지 않았으면 처음 여섯이다. */
export const getUnlockedClimbBlessings = (rank: number | null | undefined): ClimbBlessingId[] => (
    CLIMB_BLESSING_IDS.filter((id) => CLIMB_BLESSINGS[id].rank <= Math.max(0, Math.trunc(Number(rank) || 0)))
);

/** 그 단계로 계승하면 새로 열리는 축복 — 없으면 빈 배열(묶음은 정해진 단계까지다). */
export const getNewClimbBlessings = (rank: number): ClimbBlessingId[] => CLIMB_BLESSING_IDS.filter((id) => rank > 0 && CLIMB_BLESSINGS[id].rank === rank);

export const getClimbBlessingName = (id: ClimbBlessingId): string => CLIMB_BLESSINGS[id].name;
