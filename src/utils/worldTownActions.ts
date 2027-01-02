import { DB } from '../data/db';
import { MSG } from '../data/messages';
import type { TownFacilityId, TownSpotId } from '../data/townMaps';
import type { GameMode } from '../reducers/gameStates';
import type { FullStats, Player } from '../types/index.js';
import { getAdventureGuidance, getExpeditionPreparation } from './adventureGuide';
import { getRestCost } from './expeditionReturnFlow';
import { getGravesAtLoc } from './graveUtils';
import { getDailyMissionSummary } from './protocolCycle';
import { getClaimableQuestEntries } from './questProgress';
import { getTownActionPresentation } from './townActionPresentation';
import type { TownFacilityStates } from './townPeople';
import { DUEL_TEXT } from '../data/duelText';
import { isDailyTrialUnlocked } from '../systems/dailyTrial';
import { COMPANION_TEXT } from '../data/companions';
import { getActiveCompanion, getMetCompanions, isCompanionPlaza } from '../systems/companion';
import { getCompanionCall } from '../systems/companionGrowth';
import { getMealMenu, getPackedMeal } from '../systems/townMeal';
import { TOWN_LIFE_TEXT, TOWN_MEALS } from '../data/townLife';

/**
 * 걷는 마을의 행동(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.2) — 마을 조작판이 하던 일을 자리와 묶음으로 나눈다.
 * 시설은 그 문 앞이고, 나머지(보상 받기 · 출발 · 떠나기 · 회수 …)는 지도 묶음이다. **어느 행동도 사라지지 않는다.**
 * 가능 · 비용 · 이름은 새로 정하지 않는다 — 조작판과 같은 뷰모델(`getTownActionPresentation` · `getExpeditionPreparation`)을 읽는다.
 */
export type WorldTownErrandId = 'claim' | 'depart' | 'leave' | 'explore' | 'grave' | 'ascension' | 'debrief' | 'meal' | 'companion' | 'duel';
export type WorldTownActionId = TownFacilityId | WorldTownErrandId;

export interface WorldTownAction<Id extends WorldTownActionId = WorldTownActionId> {
    readonly id: Id;
    /** 마을 조작판의 같은 행동과 같은 이름표 */
    readonly testId: string;
    readonly label: string;
    /** 둘째 줄 — 비용 · 오늘의 임무 */
    readonly sublabel: string | null;
}

export interface WorldTownView {
    /** 마을 그림이 읽는 시설의 상태 — 없는 시설은 아직 열리지 않은 것이다 */
    readonly facilityStates: TownFacilityStates;
    /** 열린 시설 — 문 앞의 금빛 단추와 '바로 가기'가 같은 것을 쓴다 */
    readonly facilities: readonly WorldTownAction<TownFacilityId>[];
    /** 시설이 아닌 행동 */
    readonly errands: readonly WorldTownAction<WorldTownErrandId>[];
    readonly claimQuestId: number | string | null;
    /** 추천 출발지 — 출발할 수 없으면 null */
    readonly departTo: string | null;
}

const FACILITY_TEST_IDS: Readonly<Record<TownFacilityId, string>> = {
    rest: 'control-rest',
    quests: 'control-quests',
    market: 'control-market',
    class: 'control-class',
    craft: 'control-craft',
    mirror: 'control-mirror',
    crystal: 'control-crystal-exchange',
    trial: 'control-daily-trial',
};
const FACILITY_ORDER = Object.keys(FACILITY_TEST_IDS) as TownFacilityId[];

export const isWorldTownErrand = (id: WorldTownActionId): id is WorldTownErrandId => !(id in FACILITY_TEST_IDS);

interface WorldTownInput {
    player: Player;
    stats: FullStats | null | undefined;
    grave: Parameters<typeof getGravesAtLoc>[0];
    gameState: GameMode;
    now: Date;
}

const getFacilitySublabel = (id: TownFacilityId, player: Player, now: Date): string | null => {
    if (id === 'rest') return MSG.WORLD_TOWN_REST_COST(getRestCost(player));
    if (id !== 'quests') return null;
    const { done, total } = getDailyMissionSummary(player, now);
    return MSG.DAILY_MISSION_LINE(done, total);
};

const errand = (id: WorldTownErrandId, testId: string, label: string): WorldTownAction<WorldTownErrandId> => ({ id, testId, label, sublabel: null });

/** 여관의 한 끼(LIVING_LOOP_SPEC §3) — 둘째 줄은 들고 떠날 것이다. 여관이 낼 것이 없으면 없다 */
const getMealErrand = (player: Player): WorldTownAction<WorldTownErrandId> | null => {
    if (getMealMenu(player).length === 0) return null;
    const packed = getPackedMeal(player);
    return { ...errand('meal', 'town-meal', TOWN_LIFE_TEXT.MEAL_ACTION), sublabel: packed ? TOWN_MEALS[packed].name : TOWN_LIFE_TEXT.MEAL_NONE };
};

/** 광장의 길동무 — 이번 여정에 데려온 종이 있을 때, 그들이 기다리는 마을에서만 */
const getCompanionErrand = (player: Player): WorldTownAction<WorldTownErrandId> | null => {
    const active = getActiveCompanion(player);
    return isCompanionPlaza(player) && getMetCompanions(player).length > 0
        ? { ...errand('companion', 'town-companion', COMPANION_TEXT.TITLE), sublabel: active && getCompanionCall(player, active) }
        : null;
};

export const getWorldTownView = ({ player, stats, grave, gameState, now }: WorldTownInput): WorldTownView => {
    const mapData = player.loc ? DB.MAPS[player.loc] : null;
    const hasGrave = getGravesAtLoc(grave, player.loc).length > 0;
    const preparation = getExpeditionPreparation(player, stats, mapData, DB.MAPS);
    const { exploreIntent, ready } = getTownActionPresentation({
        player,
        mapData: mapData ?? undefined,
        stats: stats ?? { maxHp: player.maxHp, maxMp: player.maxMp },
        guidance: getAdventureGuidance(player, stats, mapData, gameState),
        preparation,
        hasGrave,
        classes: DB.CLASSES,
        recipes: DB.ITEMS.recipes || [],
        consumables: DB.ITEMS.consumables || [],
    });
    const open = FACILITY_ORDER.filter((id) => id !== 'trial' || isDailyTrialUnlocked(player));
    const claimQuestId = preparation.isClaimable ? preparation.tracker?.questId ?? null : null;
    const departTo = preparation.canDepart ? preparation.departure?.name ?? null : null;
    const errands = [
        claimQuestId !== null && errand('claim', 'control-claim-quest-reward', MSG.WORLD_TOWN_CLAIM),
        hasGrave && errand('grave', 'control-recover', MSG.WORLD_ACTION_GRAVE),
        exploreIntent !== null && errand('explore', 'control-explore', exploreIntent === 'chain' ? MSG.TOWN_EXPLORE_CHAIN : MSG.TOWN_EXPLORE_INVESTIGATE),
        player.ascensionOfferDeferred === true && errand('ascension', 'control-reopen-ascension', MSG.ASCENSION_REOPEN_LABEL),
        departTo !== null && errand('depart', 'control-expedition-start', MSG.TOWN_DEPART(preparation.destination)),
        getMealErrand(player),
        getCompanionErrand(player),
        errand('leave', 'control-move', MSG.WORLD_LEAVE),
        Boolean(player.lastExpeditionSummary) && errand('debrief', 'control-last-expedition', MSG.LAST_EXPEDITION_LABEL),
    ].filter((action): action is WorldTownAction<WorldTownErrandId> => typeof action === 'object' && action !== null);
    return {
        facilityStates: Object.fromEntries(open.map((id) => [id, {
            available: true,
            ready: id === 'class' || id === 'craft' ? ready[id] : false,
            badge: id === 'quests' ? getClaimableQuestEntries(player).length : 0,
        }])),
        facilities: open.map((id) => ({ id, testId: FACILITY_TEST_IDS[id], label: MSG.TOWN_FACILITY_LABELS[id], sublabel: getFacilitySublabel(id, player, now) })),
        errands,
        claimQuestId,
        departTo,
    };
};

/**
 * 금빛 단추 하나 — 문 앞에 섰으면 그 시설의 일(게시판은 받을 보상이 먼저), 남쪽 길 끝이면 떠나기, 돌문 앞이면 기다리는 이야기다.
 * 아무 데도 아니면 잃어버린 것 회수 → 미룬 계승뿐이다. 할 일이 없으면 null이다.
 */
export const getWorldTownContext = (view: WorldTownView, near: TownSpotId | null): WorldTownAction | null => {
    const find = (...ids: WorldTownErrandId[]) => ids.map((id) => view.errands.find((action) => action.id === id)).find(Boolean) ?? null;
    if (near === null) return find('grave', 'ascension');
    if (near === 'leave') return find('leave');
    if (near === 'story') return find('explore');
    if (near === 'quests' && view.claimQuestId !== null) return find('claim');
    return view.facilities.find(({ id }) => id === near) ?? null;
};

/** 비무는 그 사람 곁에 섰을 때의 단추로만 뜬다 — 마을의 할 일(`errands`)에 넣으면 지도 메뉴에도 나온다 */
const DUEL_ACTION: WorldTownAction<WorldTownErrandId> = { ...errand('duel', 'town-duel', DUEL_TEXT.ASK) };

/** 금빛 단추 곁의 둘째 단추 — 여관 문 앞의 한 끼, 광장의 길동무(`besideCompanion`) · 다른 플레이어(`besideRanker`) 곁 */
export const getWorldTownSideAction = (
    view: WorldTownView, near: TownSpotId | null, besideCompanion = false, besideRanker = false,
): WorldTownAction<WorldTownErrandId> | null => {
    if (near === null && besideRanker) return DUEL_ACTION;
    const id = near === 'rest' ? 'meal' : near === null && besideCompanion ? 'companion' : null;
    return id && (view.errands.find((action) => action.id === id) ?? null);
};
