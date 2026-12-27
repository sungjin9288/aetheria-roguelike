import { CONSTANTS } from '../data/constants';
import { TOWN_TALK, type TownFacilityId, type TownSpotId } from '../data/townMaps';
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
    if (ratio >= 1) return TOWN_TALK.REST_READY;
    return ratio <= TIRED_HP_RATIO ? TOWN_TALK.REST_TIRED : TOWN_TALK.REST_ROOM;
};

const getQuestLine = (player: Player): string => {
    const claimable = getClaimableQuestEntries(player).length;
    if (claimable > 0) return TOWN_TALK.QUESTS_CLAIMABLE(claimable);
    const title = getQuestTracker(player)?.title;
    return title ? TOWN_TALK.QUESTS_ACTIVE(title) : TOWN_TALK.QUESTS_IDLE;
};

/** 임무 탭의 이야기 일지와 같은 첫 줄 — 진입 레벨처럼 일지에 없는 것은 말하지 않는다 */
const getStoryLine = (player: Player): string => {
    const next = buildChainJournal(player.eventChainProgress, undefined, player.stats?.claimedQuestIds).find(({ nextLoc }) => nextLoc);
    if (next?.nextLoc) {
        const place = next.nextMinAbyssFloor === null ? next.nextLoc : TOWN_TALK.STORY_NEXT_FLOOR(next.nextLoc, next.nextMinAbyssFloor);
        return TOWN_TALK.STORY_NEXT(next.label, place);
    }
    // 쓰러진 자가 돌아오는 문은 시작의 마을의 것이다
    return player.loc === CONSTANTS.START_LOCATION && !isBlindMap(player) && (player.stats?.deaths ?? 0) > 0 ? TOWN_TALK.STORY_DEATHS : TOWN_TALK.STORY_IDLE;
};

/** 문 앞에 섰을 때 그 사람이 하는 한 줄 — 열 수 없으면 이유가 먼저다. 남쪽 길에는 사람이 없다 */
export const getTownLine = (player: Player, id: TownSpotId, state?: TownFacilityState): string | null => {
    if (state && !state.available && state.reason) return state.reason;
    switch (id) {
        case 'rest': return getRestLine(player);
        case 'quests': return getQuestLine(player);
        case 'market': return TOWN_TALK.MARKET;
        case 'class': return (state?.ready ?? state?.available) ? TOWN_TALK.CLASS : TOWN_TALK.CLASS_WAIT;
        case 'craft': return state?.ready ? TOWN_TALK.CRAFT_READY : TOWN_TALK.CRAFT;
        case 'mirror': return TOWN_TALK.MIRROR;
        case 'crystal': return TOWN_TALK.CRYSTAL;
        case 'trial': return TOWN_TALK.TRIAL;
        case 'story': return getStoryLine(player);
        case 'leave': return null;
    }
};
