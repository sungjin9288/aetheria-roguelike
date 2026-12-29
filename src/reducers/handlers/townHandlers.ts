import { TOWN_LIFE_TEXT, TOWN_MEALS } from '../../data/townLife';
import { DB } from '../../data/db';
import { getMealMenu, getPackedMeal } from '../../systems/townMeal';
import type { AT, ActionOf } from '../actionTypes';
import type { GameState, HandlerMap } from '../gameReducer';
import { GS } from '../gameStates';
import { appendRewardLogs } from './rewardLog';

/** 여관의 한 끼를 고른다(LIVING_LOOP_SPEC §3) — 안전지대에 있고 여관이 내는 것일 때만이다. 이미 고른 것을 다시 고르면 동일 참조다. */
const chooseTownMeal = (state: GameState, action: ActionOf<typeof AT.CHOOSE_TOWN_MEAL>): GameState => {
    const { player } = state;
    const mealId = action.payload?.mealId;
    if (state.gameState !== GS.IDLE || !player.loc || DB.MAPS[player.loc]?.type !== 'safe') return state;
    if (!getMealMenu(player).includes(mealId) || getPackedMeal(player) === mealId) return state;
    return {
        ...state,
        player: { ...player, meal: { id: mealId } },
        logs: appendRewardLogs(state.logs, [{ type: 'system', text: TOWN_LIFE_TEXT.MEAL_CHOSEN(TOWN_MEALS[mealId].name) }], { now: action.payload.now, seed: state.logs.length }),
        syncStatus: 'syncing',
    };
};

export const townActionMap = { CHOOSE_TOWN_MEAL: chooseTownMeal } satisfies HandlerMap;
