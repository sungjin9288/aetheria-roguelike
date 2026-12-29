import { AT } from '../../reducers/actionTypes';
import { isForestSliceActive } from '../../systems/forestSlice';
import { deriveSeed } from '../../utils/seededRandom';
import type { Player } from '../../types';
import type { GameActionDeps } from '../actionDeps';

/**
 * 걸으며 베기를 청한다(FOREST_SLICE_SPEC §2) — 일반 조우가 전투를 연 바로 뒤, 같은 묶음에서 부른다. 벨 수 있는지는 리듀서가 정하고
 * (`systems/sliceSlash.ts`), 아니면 싸움이 그대로 열린다. 씨앗은 지도 씨앗 · 노드 · 탐험 수라 탐험 난수를 쓰지 않는다.
 * `auto`는 자동 걷기 · 자동 탐험이다 — 한 번에 쓰러지지 않아도 안전한 싸움이면 지도 위에서 끝낸다(WILD_WALK_PLAN §2).
 * 자동이 아니면 숲 조각이 서는 곳에서만 보낸다.
 */
export const slashOnMeeting = (player: Player, dispatch: GameActionDeps['dispatch'], auto = false): void => {
    if (!auto && !isForestSliceActive(player)) return;
    const field = player.fieldMap?.loc === player.loc ? player.fieldMap : null;
    const seed = deriveSeed(field?.seed ?? 0, String(player.loc), 'slash', field?.pos ?? 0, Number(player.stats?.explores) || 0);
    dispatch({ type: AT.FIELD_SLASH, payload: { seed, now: Date.now(), ...(auto ? { auto } : {}) } });
};
