import { BALANCE } from '../data/constants.js';
import { GS } from '../reducers/gameStates.js';
import { getAutoExploreHpStopRatio, getAutoExploreStep, type AutoExploreState } from '../utils/autoExplore.js';
import { getEnemyRewardLevel } from '../utils/enemyLevel.js';
import type { Monster, Player } from '../types/index.js';
import { canLeadPack, getPackCompanions, isForestSliceActive } from './forestSlice.js';
import { getEffectiveMaxHp } from './vitals.js';

/**
 * 걸으며 베기(2026-12-28, FOREST_SLICE_SPEC §2) — 막 나타난 이 적을 전투 화면 없이 끝낼 수 있는가. 새 전투 판정이 아니다: 한 번에 확실히
 * 쓰러지는지는 연속 탐험(H1)의 `getAutoExploreStep`이 정하고, 싸움은 수동으로 누른 것과 같은 전투 액션이 끝낸다(`AT.FIELD_SLASH`).
 * 난수를 쓰지 않는다.
 */

export interface SlashPlan {
    /** 되풀이할 행동 — 일반 공격 또는 지금 고른 기술. */
    readonly kind: 'attack' | 'skill';
    /** 이 수 안에 이기지 못하면 베지 않는다. 무리가 아니면 1, 무리는 동료 수 + 1(행동 하나에 동료 하나가 쓰러진다). */
    readonly maxActions: number;
}

/** 지역 레벨보다 `OUTLEVEL_GAP` 이상 높은 플레이어가 막 만난 무리인가 — 생명이 연속 탐험의 멈춤 문턱 아래면 아니다(동료가 치는 동안 맞는다). */
const isOutleveledPack = (player: Player, enemy: Monster): boolean => (
    getPackCompanions(enemy) > 0
    && (enemy.actionCount ?? 0) === 0
    && (player.level ?? 1) >= (getEnemyRewardLevel(enemy) ?? Infinity) + BALANCE.FOREST_SLICE.OUTLEVEL_GAP
    && (player.hp ?? 0) / Math.max(1, getEffectiveMaxHp(player)) > getAutoExploreHpStopRatio(player)
);

/** 벨 수 있으면 그 방법, 아니면 null — 보스 · 정예 · 미믹 · 지킴이 · 공격을 흐트러뜨리는 상태이상 · 이미 행동한 적은 베지 않는다. */
export const planSlash = (state: AutoExploreState): SlashPlan | null => {
    const { player, enemy } = state;
    if (state.gameState !== GS.COMBAT || !player || !enemy?.slice || !isForestSliceActive(player)) return null;
    if (enemy.climbGuardian || !canLeadPack(enemy)) return null;
    const step = getAutoExploreStep(state, { requireJob: false });
    if (step.kind === 'attack' || step.kind === 'skill') return { kind: step.kind, maxActions: 1 };
    if (step.kind !== 'stop' || step.reason !== 'not_one_shot' || !isOutleveledPack(player, enemy)) return null;
    return { kind: 'attack', maxActions: getPackCompanions(enemy) + 1 };
};
