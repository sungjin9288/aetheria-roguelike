import { useState } from 'react';
import { getCombatStageSetting, type CombatStagePlayer, type CombatStageSetting } from '../utils/combatStageSetting';

/**
 * 2026-12 싸우는 자리 — 적이 나타난 순간의 땅 · 하늘을 그 싸움이 끝날 때까지 붙잡는다. 자리의 씨앗은 탐험 수 · 지도에서 나오고 이 값들은
 * 승리 정산에서 바뀐다: 붙잡지 않으면 적이 쓰러지는 순간 다른 숲으로 바뀌고, 땅을 다시 칠하느라 마지막 일격의 동작이 묻힌다.
 */
export interface StageGroundState {
    epoch: number;
    live: boolean;
    setting: CombatStageSetting | null;
}

export interface StageGroundInput {
    /** 무대에 적이 있다(쓰러지는 중 포함) · 그 적이 살아 있다 */
    present: boolean;
    live: boolean;
    epoch: number;
}

/** 다음 렌더의 자리 — 새 적 · 복원에서만 다시 읽는다. 바뀐 것이 없으면 같은 객체다. */
export const advanceStageGround = (state: StageGroundState, { present, live, epoch }: StageGroundInput, read: () => CombatStageSetting): StageGroundState => {
    if (!present) return state.setting === null && state.epoch === epoch ? state : { epoch, live: false, setting: null };
    if (state.setting === null || state.epoch !== epoch || (live && !state.live)) return { epoch, live, setting: read() };
    return state.live === live ? state : { ...state, live };
};

export const useStageGround = (input: StageGroundInput, player: CombatStagePlayer): CombatStageSetting | null => {
    const [state, setState] = useState<StageGroundState>({ epoch: input.epoch, live: false, setting: null });
    const current = advanceStageGround(state, input, () => getCombatStageSetting(player));
    if (current !== state) setState(current);
    return current.setting;
};
