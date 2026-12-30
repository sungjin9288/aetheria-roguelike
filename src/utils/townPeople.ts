import { isBesideTile } from '../systems/fieldTileWalk';
import { CONSTANTS } from '../data/constants';
import { DB } from '../data/db';
import { TOWN_TALK, type TownFacilityId, type TownSpotId } from '../data/townMaps';
import { TOWN_GUESTS, type TownGuestDef, type TownGuestId } from '../data/townLife';
import { COMPANION_TEXT } from '../data/companions';
import { getActiveCompanion, getMetCompanions, isCompanionPlaza } from '../systems/companion';
import { getCompanionCall, getCompanionLook, type CompanionLook } from '../systems/companionGrowth';
import { getTownGuests } from '../systems/townMeal';
import { toTownTile, type TownWorld } from '../systems/townWalk';
import { isBlindMap } from './challengeRules';
import { getEffectiveMaxHp } from '../systems/vitals';
import type { Player } from '../types/index.js';
import { getQuestTracker } from './adventureGuide';
import { buildChainJournal } from './chainJournal';
import { getClaimableQuestEntries } from './questProgress';

/**
 * 걷는 마을의 사람(2026-12, ONE_WORLD_PLAN.md §4.2) — 무슨 말을 하는지 고른다. 누구의 그림인지는 마을 표(`TownPerson`)가 정한다. 문구는 `data/townMaps.ts`가 소유한다.
 * 말은 이미 화면 어딘가에 있는 상태(받은 임무 · 받을 보상 · 이야기 일지 · 생명 · 시설의 열림)를 옮길 뿐이다 — 새 단서나 칭호 · 전설 각인 얻는 법을 말하지
 * 않는다. 판정 · 난수 · 세이브를 바꾸지 않는다.
 */

/** 시설 하나의 지금 상태 — 조작판의 시설 단추가 아는 것을 그대로 넘긴다 */
export interface TownFacilityState {
    /** 지금 열 수 있는가 — 아니면 걸어가도 열지 않고 그 사람이 이유를 말한다 */
    readonly available: boolean;
    readonly reason?: string | null;
    /** 지금 거기서 할 일이 있는가(전직할 수 있다 · 만들 수 있는 것이 있다) — 열 수 있는 것과 다르다. 없으면 `available`로 읽는다 */
    readonly ready?: boolean;
    /** 이름표 옆의 수(받을 보상 · 새 임무 …) — 0이거나 없으면 그리지 않는다 */
    readonly badge?: number;
}

/** 없는 시설은 아직 열리지 않은 것이다(첫 전직 전의 오늘의 시련) — 건물만 서 있고 사람 · 이름표 · 단추가 없다 */
export type TownFacilityStates = Readonly<Partial<Record<TownFacilityId, TownFacilityState>>>;

// 마을 안내가 휴식을 먼저 가리키는 문턱(`utils/adventureGuide.ts`의 `getTownGuidanceAction`)과 같다
const TIRED_HP_RATIO = 0.65;

const getRestLine = (player: Player): string => {
    const ratio = (player.hp ?? 0) / getEffectiveMaxHp(player);
    if (ratio >= 1) {
        // 할 일이 없을 때의 한마디 — 광장에 남은 길동무 이야기다
        const waiting = isCompanionPlaza(player) ? getMetCompanions(player).find((name) => name !== getActiveCompanion(player)) : undefined;
        return waiting ? COMPANION_TEXT.INN(getCompanionCall(player, waiting)) : TOWN_TALK.REST_READY;
    }
    return ratio <= TIRED_HP_RATIO ? TOWN_TALK.REST_TIRED : TOWN_TALK.REST_ROOM;
};

const getQuestLine = (player: Player): string => {
    const claimable = getClaimableQuestEntries(player).length;
    if (claimable > 0) return TOWN_TALK.QUESTS_CLAIMABLE(claimable);
    const title = getQuestTracker(player)?.title;
    return title ? TOWN_TALK.QUESTS_ACTIVE(title) : TOWN_TALK.QUESTS_IDLE;
};

/** 임무 탭의 이야기 일지와 같은 첫 줄 — 진입 레벨처럼 일지에 없는 것은 말하지 않는다 */
const getStoryLine = (player: Player, graveLoc: string | null): string => {
    const next = buildChainJournal(player.eventChainProgress, undefined, player.stats?.claimedQuestIds).find(({ nextLoc }) => nextLoc);
    if (next?.nextLoc) {
        const place = next.nextMinAbyssFloor === null ? next.nextLoc : TOWN_TALK.STORY_NEXT_FLOOR(next.nextLoc, next.nextMinAbyssFloor);
        return TOWN_TALK.STORY_NEXT(next.label, place);
    }
    if (graveLoc && !isBlindMap(player)) return TOWN_TALK.STORY_GRAVE(graveLoc);
    // 쓰러진 자가 돌아오는 문은 시작의 마을의 것이다
    return player.loc === CONSTANTS.START_LOCATION && !isBlindMap(player) && (player.stats?.deaths ?? 0) > 0 ? TOWN_TALK.STORY_DEATHS : TOWN_TALK.STORY_IDLE;
};

/** 이번 여정에 마지막으로 처음 간 땅 — 받은 순서로 쌓인 목록의 끝이다. 안전지대는 뺀다 */
const getMarketLine = (player: Player): string => {
    const lands = (player.firstVisitRewardMaps ?? []).filter((loc) => DB.MAPS[loc] && DB.MAPS[loc].type !== 'safe');
    const latest = lands[lands.length - 1];
    return latest && !isBlindMap(player) ? TOWN_TALK.MARKET_VISITED(latest) : TOWN_TALK.MARKET;
};

const getClassWaitLine = (player: Player): string => (
    player.job && player.job !== CONSTANTS.DEFAULT_JOB ? TOWN_TALK.CLASS_JOB(player.job) : TOWN_TALK.CLASS_WAIT
);

/** 이번 여정에 쓰러뜨린 구역 보스 가운데 가장 깊은 지역의 것 — 기록에 순서가 없어 마지막이 누구인지는 말하지 않는다 */
const getCraftLine = (player: Player): string => {
    const levelOf = (loc: string) => Number([DB.MAPS[loc]?.level].flat()[0]) || 0;
    const slain = Object.keys(DB.MAPS).filter((loc) => typeof DB.MAPS[loc].boss === 'string' && player.stats?.areaBossDefeated?.[String(DB.MAPS[loc].boss)]);
    if (slain.length === 0 || isBlindMap(player)) return TOWN_TALK.CRAFT;
    return TOWN_TALK.CRAFT_BOSS(String(DB.MAPS[slain.reduce((best, loc) => (levelOf(loc) > levelOf(best) ? loc : best))].boss));
};

/** 문 앞에 섰을 때 그 사람이 하는 한 줄 — 열 수 없으면 이유가 먼저다. 남쪽 길에는 사람이 없다 */
export const getTownLine = (player: Player, id: TownSpotId, state?: TownFacilityState, graveLoc: string | null = null): string | null => {
    if (state && !state.available && state.reason) return state.reason;
    switch (id) {
        case 'rest': return getRestLine(player);
        case 'quests': return getQuestLine(player);
        case 'market': return getMarketLine(player);
        case 'class': return (state?.ready ?? state?.available) ? TOWN_TALK.CLASS : getClassWaitLine(player);
        case 'craft': return state?.ready ? TOWN_TALK.CRAFT_READY : getCraftLine(player);
        case 'mirror': return TOWN_TALK.MIRROR;
        case 'crystal': return TOWN_TALK.CRYSTAL;
        case 'trial': return TOWN_TALK.TRIAL;
        case 'story': return getStoryLine(player, graveLoc);
        case 'leave': return null;
    }
};

export interface TownGuestPlace {
    readonly id: TownGuestId;
    readonly def: TownGuestDef;
    /** 그 앞의 걷는 칸 */
    readonly tile: number;
}

/** 이 마을에 자리를 잡은 사람들 */
export const getTownGuestsHere = (player: Pick<Player, 'townGuests'>, world: TownWorld): readonly TownGuestPlace[] => getTownGuests(player)
    .filter((id) => TOWN_GUESTS[id].home === world.map.loc)
    .map((id) => ({ id, def: TOWN_GUESTS[id], tile: toTownTile(world.map, ...TOWN_GUESTS[id].stand) }));

/** 광장에 선 길동무 하나 */
export interface TownCompanionPlace {
    readonly name: string;
    readonly look: CompanionLook;
    readonly tile: number;
    readonly facing: 'left' | 'right';
}

/** 광장에서 기다리는 길동무 — 함께 걷는 하나는 빼고, 최근에 데려온 순서로 자리만큼이다 */
export const getPlazaCompanions = (player: Player, world: TownWorld): readonly TownCompanionPlace[] => {
    if (!isCompanionPlaza(player) || world.map.loc !== player.loc) return [];
    const active = getActiveCompanion(player);
    const { plaza, rows } = world.map;
    const middle = (rows[0].length - 1) / 2;
    return getMetCompanions(player).filter((name) => name !== active).reverse().slice(0, plaza.length)
        .map((name, index) => ({ name, look: getCompanionLook(player, name), tile: toTownTile(world.map, ...plaza[index]), facing: plaza[index][0] < middle ? 'right' as const : 'left' as const }));
};

/** 곁에 선 사람 가운데 가장 가까운 하나 — 거리가 같으면 앞의 것이다 */
export const findBesidePlace = <T extends { readonly tile: number }>(width: number, places: readonly T[], tile: number): T | null => {
    const gapOf = (at: number): number => Math.abs((at % width) - (tile % width)) + Math.abs(Math.floor(at / width) - Math.floor(tile / width));
    return places.filter((place) => isBesideTile(width, place.tile, tile))
        .reduce<T | null>((best, place) => (best === null || gapOf(place.tile) < gapOf(best.tile) ? place : best), null);
};
