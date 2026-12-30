import { MSG } from '../../data/messages';
import { grantFieldChestReward } from '../../systems/fieldChest';
import { getGravePrayerReward } from '../../systems/gravePrayer';
import { getEffectiveMaxHp, healWithinMax } from '../../systems/vitals';
import { getDimensionGravePrayerHeal } from '../../utils/dimensionGrave';
import { createDomainRandom } from '../../utils/seededRandom';
import type { LogEntry } from '../../types/session';
import type { HandlerMap } from '../gameReducer';
import { GS } from '../gameStates';
import { appendRewardLogs } from './rewardLog';

export const multiplayerActionMap = {
    // ── Skill Branch ──────────────────────────────────────────────────────
    CHOOSE_SKILL_BRANCH: (state, action) => {
        const { skillName, choice } = action.payload;
        if (state.player.skillChoices?.[skillName]) return state;
        return {
            ...state,
            player: {
                ...state.player,
                skillChoices: { ...(state.player.skillChoices || {}), [skillName]: choice },
            },
            syncStatus: 'syncing',
        };
    },

    // ── 다른 차원의 묘비 ────────────────────────────────────────────────────
    // 만난 기록은 탐험이 남긴다. 기도는 이 전이 하나가 닫기 · 보상 · 회복 · 기록을 함께 한다 — 열린 묘비가 없으면 동일 참조라
    // 연달아 눌러도 한 번이다. 받은 것은 가방 상한을 넘어 들어온다(보상 소실 금지).
    PRAY_DIMENSION_GRAVE: (state, action) => {
        const grave = state.currentEvent?.isDimensionGrave ? state.currentEvent.dimensionGrave : null;
        if (state.gameState !== GS.EVENT || !grave) return state;
        const { now } = action.payload;
        const { player } = state;
        const reward = getGravePrayerReward(player, grave);
        const grant = grantFieldChestReward(
            player,
            { gold: reward.gold, items: [], guaranteed: reward.items },
            createDomainRandom(Number(player.stats?.explores) || 0, 'grave-prayer-item', grave.uid),
            now,
        );
        const heal = getDimensionGravePrayerHeal(player);
        const got = grant.admitted.length > 0
            ? `${MSG.DIMENSION_GRAVE_PRAY_ITEMS(grant.admitted)}${reward.relic ? MSG.DIMENSION_GRAVE_PRAY_RELIC(reward.relic) : ''}`
            : MSG.DIMENSION_GRAVE_PRAY_GOLD(grant.gold);
        const text = MSG.DIMENSION_GRAVE_PRAY_LOG(grave.playerName, got, heal > 0 ? MSG.DIMENSION_GRAVE_PRAY_HEAL(heal) : '');
        return {
            ...state,
            currentEvent: null,
            gameState: GS.IDLE,
            player: {
                ...grant.player,
                hp: healWithinMax(player.hp, heal, getEffectiveMaxHp(player)),
                stats: { ...grant.player.stats, gravePrayers: (Number(player.stats?.gravePrayers) || 0) + 1 },
            },
            logs: appendRewardLogs(state.logs, [{ type: 'success', text }], { now, seed: state.logs.length }) as LogEntry[],
            syncStatus: 'syncing',
        };
    },
} satisfies HandlerMap;
