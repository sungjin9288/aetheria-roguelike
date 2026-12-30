import { COMPANION_TEXT } from '../data/companions.js';
import type { Monster, Player } from '../types/index.js';
import type { LootLog } from './CombatEngine.loot.js';
import { getActiveCompanion, getCompanionElement } from './companion.js';
import { getCompanionCall } from './companionGrowth.js';
import { fellCompanion, getPackCompanions } from './forestSlice.js';

/** 싸움의 도움(COMPANION_LOOP_SPEC §3) — 싸움마다 동료 하나가 물러나는 것 하나다. 난수 · 능력치를 쓰지 않는다. */

/** 이 싸움에서 길동무가 도울 수 있는가 — 길동무의 원소가 우두머리의 약점이고, 물러날 동료가 있고, 아직 돕지 않았다 */
export const canCompanionAid = (player: Player, enemy: Monster): boolean => {
    if (!enemy.slice || enemy.slice.aided || !enemy.weakness || getPackCompanions(enemy) === 0) return false;
    const active = getActiveCompanion(player);
    return active !== null && getCompanionElement(active) === enemy.weakness;
};

/** 처음 막거나 강타를 끊은 순간 — 길동무가 동료 하나를 물러나게 한다. 도울 수 없으면 같은 참조다 */
export const aidByCompanion = (player: Player, enemy: Monster, logs: LootLog[]): Monster => {
    if (!enemy.slice || !canCompanionAid(player, enemy)) return enemy;
    const felled = fellCompanion(enemy);
    logs.push({ type: 'event', text: COMPANION_TEXT.AID(getCompanionCall(player, getActiveCompanion(player) ?? ''), enemy.mechanics?.summon?.name ?? '', getPackCompanions(felled)) });
    return { ...felled, slice: { ...enemy.slice, aided: true } };
};
