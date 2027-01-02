import { GS } from '../reducers/gameStates';
import type { AutoExploreState } from './autoExplore';

/** 지도에서 손으로 걸을 수 있는가 — `useFieldMap`이 걷기 · 누르기 · 노드 단추에 같이 쓴다 */
export interface FieldWalkGate {
    /** 대기 상태이고 결과 카드 · 유물 선택 · 사건이 없다 */
    readonly idle: boolean;
    /** 지금 다음 칸을 걸을 수 있다 */
    readonly canWalk: boolean;
    /** 다른 것이 열렸다 — 누르던 입력은 무효다. 처리할 일(조우 · 상자)을 넘기는 짧은 동안은 아니다: 아무것도 열리지 않으면 이어 걷는다 */
    readonly interrupted: boolean;
}

export const getFieldWalkGate = (
    state: Pick<AutoExploreState, 'gameState' | 'postCombatResult' | 'pendingRelics' | 'currentEvent'>,
    { hasMap, pending, looping, blocked }: { hasMap: boolean; pending: boolean; looping: boolean; blocked: boolean },
): FieldWalkGate => {
    // 이동 고르기(GS.MOVING)에서는 지도 그림이 뒤에 남지만 걷지 않는다 — 대기 상태만이다
    const idle = state.gameState === GS.IDLE && !state.postCombatResult && !state.pendingRelics && !state.currentEvent;
    const interrupted = !hasMap || !idle || looping || blocked;
    return { idle, interrupted, canWalk: !interrupted && !pending };
};
