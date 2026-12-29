import { TOWN_GUESTS, type TownGuestId } from '../data/townLife.js';
import type { FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { planCaveTorches } from './caveTorch.js';
import { getTownGuests } from './townMeal.js';

/**
 * 데려오는 사람(2026-12-29, LIVING_LOOP_SPEC §3) — 버려진 광산의 위쪽 절반 횃불대 하나에 길 잃은 광부가 있다. 그 횃불을 켜면(그 노드를 밟으면) 함께
 * 돌아온다. 자리는 지도 씨앗의 도메인 난수이고, `player.townGuests`는 런 범위다(사망 · 계승에서 비워진다).
 */

const MINER: TownGuestId = 'miner';

type GuestPlayer = Pick<Player, 'townGuests' | 'challengeModifiers' | 'trialRun'>;

export interface LostGuest {
    readonly id: TownGuestId;
    readonly nodeId: number;
}

/** 이 지도에서 길을 잃은 사람 — 이미 데려왔거나, 오늘의 시련 · 길 잃은 여행이면 없다(누구인지가 어디인지를 말한다) */
export const getLostGuest = (player: GuestPlayer, layout: Pick<FieldNodeLayout, 'loc' | 'seed' | 'rows' | 'nodes'>): LostGuest | null => {
    if (layout.loc !== TOWN_GUESTS[MINER].lostIn || isTrialPlayer(player) || isBlindMap(player) || getTownGuests(player).includes(MINER)) return null;
    const upper = planCaveTorches(layout).filter((id) => layout.nodes[id].row > layout.rows / 2);
    if (upper.length === 0) return null;
    const rng = createDomainRandom(layout.seed, layout.loc, 'node-map', MINER);
    return { id: MINER, nodeId: upper[Math.floor(rng() * upper.length)] };
};
