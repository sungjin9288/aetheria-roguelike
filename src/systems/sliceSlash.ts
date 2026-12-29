import { BALANCE } from '../data/constants.js';
import { GS } from '../reducers/gameStates.js';
import { getAutoExploreHpStopRatio, getAutoExploreStep, type AutoExploreState } from '../utils/autoExplore.js';
import { getEnemyRewardLevel } from '../utils/enemyLevel.js';
import type { Monster, Player } from '../types/index.js';
import { getCompanionReach } from './companionReach.js';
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
    /** 자동 걷기의 싸움 — 이겨도 이보다 많이 잃으면(또는 생명이 멈춤 문턱 아래로 내려가면) 안전한 싸움이 아니다. 실효 최대 생명의 몫. */
    readonly maxLoss?: number;
}

/** 지역 레벨보다 `OUTLEVEL_GAP` 이상 높은 플레이어가 막 만난 무리인가 — 생명이 연속 탐험의 멈춤 문턱 아래면 아니다(동료가 치는 동안 맞는다). */
const isOutleveledPack = (player: Player, enemy: Monster): boolean => (
    getPackCompanions(enemy) > 0
    && (enemy.actionCount ?? 0) === 0
    && (player.level ?? 1) >= (getEnemyRewardLevel(enemy) ?? Infinity) + BALANCE.FOREST_SLICE.OUTLEVEL_GAP
    && (player.hp ?? 0) / Math.max(1, getEffectiveMaxHp(player)) > getAutoExploreHpStopRatio(player)
);

/** 그렇게 끝난 싸움이 안전했는가 — 잃은 생명이 정한 몫 이하이고, 끝난 뒤에도 자동의 멈춤 문턱 위다. 몫이 없는 베기는 언제나 그렇다. */
export const isSafeSlash = ({ maxLoss }: Pick<SlashPlan, 'maxLoss'>, before: Player, after: Player): boolean => {
    if (maxLoss === undefined) return true;
    const maxHp = Math.max(1, getEffectiveMaxHp(before));
    const hp = after.hp ?? 0;
    return (before.hp ?? 0) - hp <= maxHp * maxLoss && hp / maxHp > getAutoExploreHpStopRatio(before);
};

/** 벨 수 있으면 그 방법, 아니면 null — 보스 · 정예 · 미믹 · 지킴이 · 공격을 흐트러뜨리는 상태이상 · 이미 행동한 적은 베지 않는다. */
export const planSlash = (state: AutoExploreState, { auto = false }: { auto?: boolean } = {}): SlashPlan | null => {
    const { player, enemy } = state;
    if (state.gameState !== GS.COMBAT || !player || !enemy) return null;
    // 자동 걷기의 싸움은 새 전투가 서지 않는 곳에서도 지도 위에서 끝난다
    if (!auto && (!enemy.slice || !isForestSliceActive(player))) return null;
    if (enemy.climbGuardian || !canLeadPack(enemy)) return null;
    //   한 번이라도 손을 내민 여정에서는 아직 데려오지 않은 종을 베지 않고 싸움을 연다 — 손을 내밀 자리가 있어야 한다. 날씨 · 층 · 상자처럼 자리의
    //   조건이 맞지 않아 때가 올 수 없는 싸움은 평소처럼 벤다(자동 걷기는 언제나 벤다)
    if (!auto && player.companions && getCompanionReach(player, enemy)?.possible) return null;
    const step = getAutoExploreStep(state, { requireJob: false });
    if (step.kind === 'attack' || step.kind === 'skill') return { kind: step.kind, maxActions: 1 };
    if (step.kind !== 'stop' || step.reason !== 'not_one_shot') return null;
    if (auto && (enemy.actionCount ?? 0) === 0) {
        return { kind: 'attack', maxActions: BALANCE.FIELD_AUTO_FIGHT_MAX_ACTIONS, maxLoss: BALANCE.FIELD_AUTO_FIGHT_MAX_LOSS };
    }
    if (!isOutleveledPack(player, enemy)) return null;
    return { kind: 'attack', maxActions: getPackCompanions(enemy) + 1 };
};
