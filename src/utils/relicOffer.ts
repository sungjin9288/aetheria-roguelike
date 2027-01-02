import { getPrestigeUnlocks } from '../systems/prestigeUnlocks';
import { getRelicChoiceDecisionStrip } from './relicChoiceDecision';
import { getRelicSynergyScore } from './relicSynergyHint';
import { getRunBuildProfile } from './runProfile';
import type { FullStats, Player, Relic } from '../types/index.js';

/** 유물 제안 하나를 고르는 데 쓰는 판단 — 유물 화면(`RelicChoicePanel`)과 지도 위 받침돌(`world/WorldRelicSheet`)이 같이 읽는다. */
export const getRelicOffer = (offer: readonly Relic[], player: Player | null | undefined, stats: FullStats | null | undefined) => {
    const owned = player?.relics || [];
    const cards = offer.map((relic, index) => ({ relic, index, synergy: getRelicSynergyScore(relic, owned) }));
    const buildId = (stats?.buildProfile || getRunBuildProfile(player || {}, stats || {})).primary.id;
    return { owned, cards, decision: getRelicChoiceDecisionStrip(cards, buildId), capacity: getPrestigeUnlocks(player?.meta?.prestigeRank).maxRelics };
};
