import { ABYSS_BOSS_ROOM, ABYSS_ROOMS, HIDDEN_ROOM } from '../data/abyssRooms';
import { BALANCE, CONSTANTS } from '../data/constants';
import type { TownMap } from '../data/townMaps';
import type { Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules';
import { buildTownWorld, type TownWorld } from './townWalk';

/** 지금 싸우는 심연의 층 — 돌파한 층 + 1이다(Wave 35, `exploreFlow`와 같은 번호) */
export const getAbyssFloor = (player: Pick<Player, 'stats'>): number => (player.stats?.abyssFloor || 0) + 1;

const worlds = new Map<TownMap, TownWorld>();
const getRoom = (map: TownMap): TownWorld => {
    const world = worlds.get(map) ?? buildTownWorld(map);
    worlds.set(map, world);
    return world;
};

/**
 * 이 층의 방(2026-12, ONE_WORLD_PLAN §4.9) — 층 번호가 고른다. 게임 난수를 쓰지 않으므로 같은 층은 다시 와도 같은 방이고, 무엇을 만나는지는 탐험이 정한다.
 * 심연이 아니면 null이고, 길 잃은 여행이면 언제나 같은 방이다(그림이 어디인지 · 몇 층인지 말하지 않는다).
 */
export const getAbyssRoom = (player: Pick<Player, 'loc' | 'stats' | 'challengeModifiers'>): TownWorld | null => {
    if (player.loc !== CONSTANTS.ABYSS_MAP_NAME) return null;
    if (isBlindMap(player)) return getRoom(HIDDEN_ROOM);
    const floor = getAbyssFloor(player);
    const isBossFloor = BALANCE.ABYSS_BOSS_FLOORS.some((bossFloor) => bossFloor === floor);
    return getRoom(isBossFloor ? ABYSS_BOSS_ROOM : ABYSS_ROOMS[floor % ABYSS_ROOMS.length]!);
};
