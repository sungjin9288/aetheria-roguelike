import type { Player } from '../types/index.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { getCompanionRoadWork } from './companion.js';
import { isFieldChestMimic } from './fieldChest.js';
import { isFirstChestRelicOpen } from './firstChestRelic.js';

/**
 * 어둠의 길동무가 하는 일(COMPANION_LOOP_SPEC §3) — 아직 열지 않은 상자가 미믹이면 경계한다. 상자를 여는 전이(`openFieldChest`)와 같은 판정이고
 * 표시만이다: 열지 말지는 플레이어가 정한다. 계정 첫 여정의 첫 상자는 미믹이 아니므로 그때는 경계하지 않는다.
 */
export const isWaryChest = (player: Player, chestId: number | undefined): boolean => {
    const { fieldMap: field } = player;
    if (!field || chestId === undefined || getCompanionRoadWork(player) !== 'scent' || isTrialPlayer(player) || isFirstChestRelicOpen(player)) return false;
    return !field.openedChests.includes(chestId) && isFieldChestMimic(field.loc, field.seed, chestId);
};
