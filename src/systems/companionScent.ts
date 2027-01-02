import { COMPANION_TEXT } from '../data/companions.js';
import { TOWN_LIFE_TEXT } from '../data/townLife.js';
import type { Player } from '../types/index.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { getCompanionRoadWork } from './companion.js';
import { isMealActive } from './townMeal.js';
import { isFieldChestMimic } from './fieldChest.js';
import { isFirstChestRelicOpen } from './firstChestRelic.js';

const isScenting = (player: Player): boolean => getCompanionRoadWork(player) === 'scent' || isMealActive(player, 'cloudcake');

/** 경계하는 말 — 길동무가 먼저이고, 없으면 구름떡이다 */
export const getWaryText = (player: Player): string => (getCompanionRoadWork(player) === 'scent' ? COMPANION_TEXT.WARY : TOWN_LIFE_TEXT.MIMIC_NEAR);

/**
 * 어둠의 길동무가 하는 일(COMPANION_LOOP_SPEC §3) · 허공의 섬의 구름떡(LIVING_LOOP_SPEC §6) — 아직 열지 않은 상자가 미믹이면 경계한다. 상자를 여는 전이(`openFieldChest`)와 같은 판정이고
 * 표시만이다: 열지 말지는 플레이어가 정한다. 계정 첫 여정의 첫 상자는 미믹이 아니므로 그때는 경계하지 않는다.
 */
export const isWaryChest = (player: Player, chestId: number | undefined): boolean => {
    const { fieldMap: field } = player;
    if (!field || chestId === undefined || !isScenting(player) || isTrialPlayer(player) || isFirstChestRelicOpen(player)) return false;
    return !field.openedChests.includes(chestId) && isFieldChestMimic(field.loc, field.seed, chestId);
};
