import { COMPANIONS, COMPANION_ELEMENT, COMPANION_ROAD_WORK, COMPANION_TEXT, type CompanionElement, type CompanionRoadWork } from '../data/companions.js';
import { DB } from '../data/db.js';
import type { Monster, Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import type { LootLog } from './CombatEngine.loot.js';
import { fellCompanion, getPackCompanions } from './forestSlice.js';

/**
 * 길동무(2026-12-29, COMPANION_LOOP_SPEC) — 누구를 데려왔고 누가 함께 걷는가, 싸움에서 무엇을 돕는가. 표는 `data/companionRoster.ts`, 손을 내밀 때의
 * 판정은 `companionReach.ts`다. 난수를 쓰지 않는다.
 *
 * `player.companions`는 런 범위다 — 사망 · 계승에서 비워진다. 데려온 적 있는 종(`stats.companionLedger`)만 계정에 남는다.
 */

type CompanionHolder = Partial<Pick<Player, 'companions' | 'trialRun'>> | null | undefined;

export const isCompanionSpecies = (name: unknown): name is string => typeof name === 'string' && Object.hasOwn(COMPANIONS, name);

/** 이번 여정에 데려온 종(데려온 순서) — 모르는 값 · 겹친 값은 뺀다 */
export const getMetCompanions = (player: CompanionHolder): string[] => {
    const met: unknown = player?.companions?.met;
    return Array.isArray(met) ? [...new Set(met.filter(isCompanionSpecies))] : [];
};

/** 지금 함께 걷는 종 — 없으면 null. 오늘의 시련에는 없다 */
export const getActiveCompanion = (player: CompanionHolder): string | null => {
    const active = player?.companions?.active;
    return isCompanionSpecies(active) && !isTrialPlayer(player) && getMetCompanions(player).includes(active) ? active : null;
};

/** 이 종의 원소 — 드문 원소는 가까운 것으로 친다(`COMPANION_ELEMENT`) */
export const getCompanionElement = (name: string): CompanionElement | null => {
    const element = DB.MONSTERS[name]?.resistance;
    return element && Object.hasOwn(COMPANION_ELEMENT, element) ? COMPANION_ELEMENT[element] : null;
};

/** 이 종이 길에서 하는 일 — 원소가 정한다. 없으면 null */
export const getCompanionWork = (name: string): CompanionRoadWork | null => {
    const element = getCompanionElement(name);
    return element && COMPANION_ROAD_WORK[element];
};

/** 지금 함께 걷는 길동무가 길에서 하는 일 */
export const getCompanionRoadWork = (player: CompanionHolder): CompanionRoadWork | null => {
    const active = getActiveCompanion(player);
    return active ? getCompanionWork(active) : null;
};

/** 길동무들이 기다리는 광장인가 — 안전지대마다 있다(어디까지 가도 바꿔 데리고 나갈 수 있게). 위치를 가린 회차에는 말하지 않는다 */
export const isCompanionPlaza = (player: Pick<Player, 'loc' | 'challengeModifiers'>): boolean => (
    DB.MAPS[String(player.loc)]?.type === 'safe' && !isBlindMap(player)
);

/** 데려온 뒤 — 곧바로 함께 걷고, 앞서 걷던 길동무는 마을로 돌아간다 */
export const joinCompanion = <T extends Player>(player: T, name: string): T => {
    const met = getMetCompanions(player);
    const ledger = getCompanionLedger(player);
    return {
        ...player,
        companions: { active: name, met: met.includes(name) ? met : [...met, name] },
        stats: { ...player.stats, companionLedger: ledger.includes(name) ? ledger : [...ledger, name] },
    };
};

/** 데려온 적 있는 종(계정) — 도감이 읽는다 */
export const getCompanionLedger = (player: Partial<Pick<Player, 'stats'>> | null | undefined): string[] => {
    const ledger: unknown = player?.stats?.companionLedger;
    return Array.isArray(ledger) ? [...new Set(ledger.filter(isCompanionSpecies))] : [];
};

// ── 싸움의 도움(§3) ─────────────────────────────────────────────────────────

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
    logs.push({ type: 'event', text: COMPANION_TEXT.AID(getActiveCompanion(player) ?? '', enemy.mechanics?.summon?.name ?? '', getPackCompanions(felled)) });
    return { ...felled, slice: { ...enemy.slice, aided: true } };
};
