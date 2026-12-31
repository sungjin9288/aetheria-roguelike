import { AT } from '../../reducers/actionTypes';
import type { ResolveCombatActionPayload } from '../../reducers/actionTypes';
import { GS } from '../../reducers/gameStates';
import { MSG } from '../../data/messages';
import { BALANCE } from '../../data/constants';
import { resolveCombatActionSeed } from '../../utils/combatActionSeed';
import type { CombatActionDeps, CombatPendingControl, CombatSharedHelpers } from '../actionDeps';

const takeHarnessCombatSeed = (): number | undefined => {
    if (import.meta.env?.VITE_ENABLE_TEST_API !== '1' || typeof document === 'undefined') {
        return undefined;
    }
    const raw = document.documentElement.dataset.aetheriaCombatSeed;
    delete document.documentElement.dataset.aetheriaCombatSeed;
    if (raw === undefined || !/^\d{1,10}$/.test(raw)) return undefined;
    const seed = Number(raw);
    return Number.isSafeInteger(seed) && seed >= 0 && seed <= 0xffffffff
        ? seed
        : undefined;
};

/**
 * 2026-09 Wave 7 Y2: `combat(kind)`은 UI에서 문자열로 들어오므로 여기서
 * `ResolveCombatActionPayload['kind']`로 좁혀야 dispatch가 컴파일 검증된다.
 * 판정 집합은 리듀서(`RESOLVE_COMBAT_ACTION`)와 같다. 막기를 받는 싸움인지는 턴 해석기가 판정한다 — 여기서 막으면
 * 이미 잡은 차례(`claimCombatAction`)가 풀리지 않는다.
 */
const COMBAT_ACTION_KINDS: ReadonlyArray<ResolveCombatActionPayload['kind']> = ['attack', 'skill', 'escape', 'guard', 'reach'];

const isCombatActionKind = (kind: string): kind is ResolveCombatActionPayload['kind'] => (
    COMBAT_ACTION_KINDS.some((candidate) => candidate === kind)
);

export const createCombatAttackActions = (
    deps: CombatActionDeps,
    _shared: CombatSharedHelpers,
    pendingControl: CombatPendingControl,
) => {
    const {
        gameState,
        enemy,
        dispatch,
        addLog,
        combatTurn = 0,
        claimCombatAction,
    } = deps;

    return {
        combat: (kind: string, timing: ResolveCombatActionPayload['timing'] | null = null) => {
            pendingControl.clear();
            if (gameState !== GS.COMBAT || !enemy) {
                addLog('error', MSG.COMBAT_NOT_IN_BATTLE);
                return;
            }
            if (!isCombatActionKind(kind)) return;

            // useGameEngine.ts가 항상 claimCombatAction을 명시 전달하므로
            // (line 180) 자체 fallback Set 구현은 불필요.
            const claimKey = `combat:${combatTurn}`;
            const accepted = claimCombatAction(claimKey);
            if (!accepted) return;

            dispatch({
                type: AT.RESOLVE_COMBAT_ACTION,
                payload: {
                    kind,
                    expectedTurn: combatTurn,
                    seed: resolveCombatActionSeed(Math.random, takeHarnessCombatSeed()),
                    now: Date.now(),
                    ...(timing ? { timing } : {}),
                },
            });
            pendingControl.schedule(
                () => dispatch({ type: AT.SET_VISUAL_EFFECT, payload: null }),
                BALANCE.ENEMY_TURN_DELAY_MS,
            );
        },
    };
};
