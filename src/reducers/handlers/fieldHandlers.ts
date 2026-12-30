import { BALANCE } from '../../data/constants';
import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import { getFieldChestReward, grantFieldChestReward, isFieldChestMimic } from '../../systems/fieldChest';
import { advanceDailyTrialMap } from '../../systems/dailyTrial';
import { isFieldDoorOpen } from '../../systems/fieldDoor';
import {
    getFieldNodeLayout,
    isAtFieldNodeSummit,
    isFieldNodeAutoResumable,
} from '../../systems/fieldNodeState';
import { getClimbBlessingName } from '../../systems/climbBlessing';
import { readClimbRecord } from '../../systems/climbRecord';
import { getAltarOffer, resolveClimbStep, settleAltarOffer } from '../../systems/fieldClimb';
import { isGuardianWaiting } from '../../systems/fieldGuardian';
import { getFieldTraitOffer, isFieldTraitChoiceOpen, readFieldTrait } from '../../systems/fieldTrait';
import { getFirstChestRelicOffer, isFirstChestRelicOpen } from '../../systems/firstChestRelic';
import { getLostGuest } from '../../systems/townGuest';
import { bindMeal, getTownGuests } from '../../systems/townMeal';
import { LAND_TEXT } from '../../data/landText';
import { getActiveCompanion } from '../../systems/companion';
import { countCompanionClimb, getCompanionCall, getCompanionGrowth, getCompanionName } from '../../systems/companionGrowth';
import { GROWTH_TEXT } from '../../data/companionLife';
import { generateFieldRoad } from '../../systems/fieldRoad';
import { canTurnSluice, findOpenSpur, getCacheReward, getCrustSide, isKeyFoundAt, isSpurOpenedByFriend } from '../../systems/fieldSpur';
import { TOWN_GUESTS } from '../../data/townLife';
import { createFieldMapState, isFieldMapRegion } from '../../systems/fieldMapWalk';
import { getMapAccess } from '../../utils/mapAccess';
import { canPayFieldAutoCost, getFieldAutoRunCost, getFieldAutoRunsUsed } from '../../utils/fieldAuto';
import { getProtocolDayKey } from '../../utils/protocolCycle';
import { createDomainRandom } from '../../utils/seededRandom';
import { isTrialPlayer } from '../../utils/trialPlayer';
import type { FieldMapState } from '../../types/fieldMap';
import type { FieldNodeLayout } from '../../types/fieldNodeMap';
import type { FieldRoadSpur } from '../../types/fieldRoad';
import type { Player } from '../../types/player';
import type { LogEntry } from '../../types/session.js';
import { GS } from '../gameStates';
import type { GameState, HandlerMap } from '../gameReducer';
import type { ActionOf } from '../actionTypes';
import { AT } from '../actionTypes';
import { appendRewardLogs } from './rewardLog';

/**
 * 사냥 지역 지도 걷기(2026-11 지역 지도 → 2026-12 노드 지도, docs/design/overhaul-2026-12/NODE_MAP_RULES.md). 걷기 전이는 이 리듀서가 소유한다 —
 * 연타 · 빠른 누름에도 상태가 갈라지지 않는다(전투 턴과 같은 원칙). 조우 · 출구 · 미믹은 처리할 일(`pending`)로 남기고 화면 쪽
 * 훅이 기존 액션(`explore` · `move` · 전투 시작)으로 처리한다. 판정 · 보상은 게임 난수를 쓰지 않는다.
 */

type LogLine = { type: string; text: string };

const withLogs = (state: GameState, player: Player, lines: LogLine[], now: number): GameState => ({
    ...state,
    player,
    logs: appendRewardLogs(state.logs, lines, { now, seed: state.logs.length }) as LogEntry[],
    syncStatus: 'syncing',
});

/** 지금 걷는 지도 — 대기 상태 · 지도 지역 · 그 지역의 지도일 때만 */
const getWalkableField = (state: GameState): { field: FieldMapState; loc: string } | null => {
    const { player } = state;
    const loc = player.loc;
    if (!loc || !isFieldMapRegion(loc, DB.MAPS[loc])) return null;
    const field = player.fieldMap;
    if (!field || field.loc !== loc) return null;
    return { field, loc };
};

const fieldEnter = (state: GameState): GameState => {
    const loc = state.player.loc;
    const mapData = loc ? DB.MAPS[loc] : null;
    if (!loc || !mapData || !isFieldMapRegion(loc, mapData)) return state;
    if (state.player.fieldMap?.loc === loc) return state;
    return { ...state, player: { ...state.player, fieldMap: createFieldMapState(state.player, loc) }, syncStatus: 'syncing' };
};

const isIdleOnMap = (state: GameState): boolean => (
    state.gameState === GS.IDLE && !state.pendingRelics && !state.postCombatResult && !state.currentEvent
);

/** 걸음 · 마당의 고르기 · 자동 탐험을 받는가 — 숲 조각의 제단 앞에서는 축복을 고르거나 지나칠 때까지 받지 않는다. */
const isWalkingAllowed = (state: GameState): boolean => isIdleOnMap(state) && getAltarOffer(state.player) === null;

interface FieldChestOpen {
    loc: string;
    /** 걷기 전의 지도 — 씨앗 · 성격을 읽는다 */
    field: FieldMapState;
    /** 상자를 연 뒤의 지도 */
    opened: FieldMapState;
    chestId: number;
    auto: boolean;
    now: number;
}

/** 상자를 연다(미믹 · 첫 상자 유물 · 보상 해시는 지도 모양을 읽지 않는다 — `(seed, loc, chestId)`만 읽는다). */
const openFieldChest = (state: GameState, { loc, field, opened, chestId, auto, now }: FieldChestOpen): GameState => {
    const mapData = DB.MAPS[loc];
    // 자동 탐험에서는 미믹이 나오지 않는다(설계 §7) — 그 상자는 보통 상자로 열린다.
    //   오늘의 시련에서도 나오지 않는다 — 지도가 날짜마다 정해져 있어 그날 모두가 같은 상자에서 쓰러진다.
    // 계정 첫 여정의 첫 상자도 미믹이 아니다(`systems/firstChestRelic.ts`).
    const firstChest = isFirstChestRelicOpen(state.player);
    if (!auto && !firstChest && !isTrialPlayer(state.player) && isFieldChestMimic(loc, field.seed, chestId)) {
        const player = { ...state.player, fieldMap: { ...opened, pending: { kind: 'mimic' as const, chestId } } };
        return withLogs(state, player, [{ type: 'warning', text: MSG.FIELD_MIMIC_AWAKE }], now);
    }
    const reward = getFieldChestReward(loc, mapData, field.seed, chestId, false, readFieldTrait(field));
    const grant = grantFieldChestReward(
        { ...state.player, fieldMap: opened },
        reward,
        createDomainRandom(field.seed, loc, chestId, 'chest-item'),
        now,
    );
    const lines: LogLine[] = [{ type: 'success', text: MSG.FIELD_CHEST_OPENED(grant.gold, grant.admitted, grant.converted) }];
    if (grant.dropped.length > 0) lines.push({ type: 'warning', text: MSG.FIELD_CHEST_BAG_FULL(grant.dropped) });
    if (!firstChest) return withLogs(state, grant.player, lines, now);
    // 유물 제안과 장부는 같은 전이가 남긴다 — 기존 유물 선택 화면 · 리로드 복원(`pendingRelics`)이 이어받는다.
    const pendingRelics = getFirstChestRelicOffer(grant.player, { loc, seed: field.seed, chestId });
    lines.push({ type: 'event', text: MSG.FIRST_CHEST_RELIC_FOUND });
    return {
        ...withLogs(state, { ...grant.player, stats: { ...grant.player.stats, firstChestRelic: true } }, lines, now),
        pendingRelics,
    };
};

/** 이 걸음이 주운 열쇠(LAND_RULES_SPEC §2) — 열쇠는 저장하지 않는다. 그 노드를 지났는가가 곧 열쇠다. `before`는 걷기 전의 지도다 */
const findKey = (state: GameState, before: FieldMapState, layout: FieldNodeLayout, nodeId: number, now: number): GameState => (
    isKeyFoundAt(state.player, before, layout, nodeId) ? withLogs(state, state.player, [{ type: 'event', text: LAND_TEXT.KEY_FOUND }], now) : state
);

/** 이 걸음이 데려온 사람(LIVING_LOOP_SPEC §3) — 길 잃은 사람 곁의 노드를 밟으면(굴에서는 횃불을 켜면) 함께 돌아온다. 없으면 같은 참조다. */
const rescueGuest = (state: GameState, layout: FieldNodeLayout, nodeId: number, now: number): GameState => {
    const guest = getLostGuest(state.player, layout);
    if (guest?.nodeId !== nodeId) return state;
    return withLogs(state, { ...state.player, townGuests: [...getTownGuests(state.player), guest.id] }, [{ type: 'event', text: TOWN_GUESTS[guest.id].found }], now);
};

/** 길동무와 함께 꼭대기에 처음 닿았다(COMPANION_LOOP_SPEC §7.2) — 지도 한 장에 한 번이다. 길동무가 없으면 같은 참조다. */
const climbTogether = (state: GameState, now: number): GameState => {
    const player = countCompanionClimb(state.player);
    if (player === state.player) return state;
    const lines = getCompanionGrowth(state.player, player).map(({ species, kind }) => ({
        type: 'event',
        text: kind === 'named' ? GROWTH_TEXT.NAMED(species, getCompanionName(player, species) ?? '') : GROWTH_TEXT.GROWN(getCompanionCall(player, species)),
    }));
    return lines.length > 0 ? withLogs(state, player, lines, now) : { ...state, player };
};

/**
 * 노드 지도의 한 걸음(2026-12, 설계 NODE_MAP_RULES §3 · FREE_WALK_PLAN §2) — 밟은 노드이거나 밟은 가장 높은 층 + 1 이하의 노드로 간다. 조우 노드는 처리할 일
 * `encounter`, 상자 노드는 상자 전이고, 이미 밟은 노드는 자리만 바뀐다. 꼭대기 마당에 처음 닿으면 이 지역을 클리어한다(정할 사항 5 (a), 시련은 클리어가 없다).
 */
const fieldNodeStep = (before: GameState, loc: string, field: FieldMapState, nodeId: number, auto: boolean, now: number): GameState => {
    const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
    const trial = isTrialPlayer(before.player);
    const { state: next, outcome } = resolveClimbStep(before.player, field, layout, nodeId, { pathIsEncounter: trial });
    if (outcome.kind === 'blocked') return before;
    // 걷기 시작한 지도가 한 끼를 쓴다 · 횃불이 켜진다
    const bound = bindMeal(before.player);
    const walked = findKey(bound === before.player ? before : { ...before, player: bound }, field, layout, nodeId, now);
    const rescued = rescueGuest(walked, layout, nodeId, now);
    const state = outcome.kind === 'summit' && !field.visited.includes(nodeId) ? climbTogether(rescued, now) : rescued;
    if (outcome.kind === 'altar') {
        return withLogs(state, { ...state.player, fieldMap: next }, [{ type: 'event', text: MSG.SLICE_ALTAR_FOUND }], now);
    }
    if (outcome.kind === 'chest') return openFieldChest(state, { loc, field, opened: next, chestId: outcome.chestId, auto, now });
    const cleared = state.player.fieldClearedRegions || [];
    if (outcome.kind === 'summit' && !trial && !cleared.includes(loc)) {
        const player: Player = { ...state.player, fieldMap: next, fieldClearedRegions: [...cleared, loc] };
        return withLogs(state, player, [{ type: 'success', text: MSG.FIELD_CLEARED(loc) }], now);
    }
    return { ...state, player: { ...state.player, fieldMap: next }, syncStatus: 'syncing' };
};

const fieldStep = (state: GameState, action: ActionOf<typeof AT.FIELD_STEP>): GameState => {
    if (!isWalkingAllowed(state)) return state;
    const walkable = getWalkableField(state);
    const nodeId = action.payload?.nodeId;
    if (!walkable || typeof nodeId !== 'number') return state;
    const now = Number.isFinite(action.payload?.now) ? action.payload.now : 0;
    return fieldNodeStep(state, walkable.loc, walkable.field, nodeId, Boolean(action.payload?.auto), now);
};

const fieldClearPending = (state: GameState, action: ActionOf<typeof AT.FIELD_CLEAR_PENDING>): GameState => {
    const field = state.player.fieldMap;
    if (!field?.pending || field.pending.kind !== action.payload?.kind) return state;
    return { ...state, player: { ...state.player, fieldMap: { ...field, pending: null } }, syncStatus: 'syncing' };
};

/**
 * 지도 갈래 — 이 지도의 성격을 정한다(한 번). 화면이 본 지도(`seq`) · 이 지도의 패 안의 성격일 때만 받고, 고를 수 없는 때(클리어하지 않은
 * 지역 · 이미 걸었거나 고름 · 자동 탐험의 지도)면 동일 참조다. 닫기는 `plain`이다.
 */
const fieldChooseTrait = (state: GameState, action: ActionOf<typeof AT.FIELD_CHOOSE_TRAIT>): GameState => {
    if (!isWalkingAllowed(state)) return state;
    const walkable = getWalkableField(state);
    if (!walkable || walkable.field.seq !== action.payload?.seq || !isFieldTraitChoiceOpen(state.player)) return state;
    const { field, loc } = walkable;
    const trait = action.payload.trait;
    if (!getFieldTraitOffer(state.player, field, DB.MAPS[loc]).includes(trait)) return state;
    const player: Player = { ...state.player, fieldMap: { ...field, trait } };
    if (trait === 'plain') return { ...state, player, syncStatus: 'syncing' };
    const now = Number.isFinite(action.payload.now) ? action.payload.now : 0;
    return withLogs(state, player, [{ type: 'system', text: MSG.FIELD_TRAIT_CHOSEN(MSG.FIELD_TRAIT_NAME[trait]) }], now);
};

/**
 * 숲 조각의 제단(FOREST_SLICE_SPEC §6-1) — 지금 보인 축복 안의 하나를 받거나(`null`이면) 지나친다. 보인 것이 없거나 그 밖의 축복이면
 * 동일 참조다. 고른 뒤 제단은 닫히므로 연타해도 한 번이다.
 */
const fieldChooseBlessing = (state: GameState, action: ActionOf<typeof AT.FIELD_CHOOSE_BLESSING>): GameState => {
    if (!isIdleOnMap(state)) return state;
    const walkable = getWalkableField(state);
    const offer = getAltarOffer(state.player);
    const blessingId = action.payload?.blessingId;
    if (!walkable || !offer || blessingId === undefined || (blessingId !== null && !offer.includes(blessingId))) return state;
    const now = Number.isFinite(action.payload.now) ? action.payload.now : 0;
    const player: Player = { ...state.player, fieldMap: settleAltarOffer(state.player, walkable.field, blessingId) };
    const text = blessingId === null ? MSG.SLICE_ALTAR_PASSED : MSG.SLICE_ALTAR_CHOSEN(getClimbBlessingName(blessingId));
    return withLogs(state, player, [{ type: 'event', text }], now);
};

const fieldAutoStart = (state: GameState, action: ActionOf<typeof AT.FIELD_AUTO_START>): GameState => {
    if (!isWalkingAllowed(state)) return state;
    const walkable = getWalkableField(state);
    if (!walkable || walkable.field.pending) return state;
    const { field, loc } = walkable;
    if (!(state.player.fieldClearedRegions || []).includes(loc)) return state;
    // 같은 지도에서 다시 켜면 횟수를 쓰지 않는다(설계 §7) — 이어 가기는 화면 쪽 훅이 전이 없이 한다.
    if (isFieldNodeAutoResumable(field, getFieldNodeLayout(field, DB.MAPS[loc]))) return state;
    const now = Number.isFinite(action.payload?.now) ? action.payload.now : 0;
    const used = getFieldAutoRunsUsed(state.player, now);
    // 무료를 다 쓴 뒤의 한 번은 값을 내고 시작한다 — 값을 내는 것과 횟수를 쓰는 것은 이 전이 하나다(연타에도 두 번 내지 않는다).
    const cost = getFieldAutoRunCost(used, state.player.level || 1);
    if (cost === undefined) return state;
    if (cost && !canPayFieldAutoCost(state.player, cost)) return state;
    const fresh = createFieldMapState(state.player, loc);
    const paid: Partial<Player> = !cost ? {}
        : cost.currency === 'gold' ? { gold: (state.player.gold || 0) - cost.amount }
            : { premiumCurrency: (state.player.premiumCurrency || 0) - cost.amount };
    const player: Player = {
        ...state.player,
        ...paid,
        fieldMap: { ...fresh, autoRun: true },
        stats: { ...state.player.stats, fieldAutoRuns: { day: getProtocolDayKey(new Date(now)), used: used + 1 } },
    };
    const text = !cost ? MSG.FIELD_AUTO_STARTED(BALANCE.FIELD_AUTO_RUNS_PER_DAY - used - 1)
        : cost.currency === 'gold' ? MSG.FIELD_AUTO_STARTED_PAID_GOLD(cost.amount)
            : MSG.FIELD_AUTO_STARTED_PAID_CRYSTAL(cost.amount);
    return withLogs(state, player, [{ type: 'system', text }], now);
};

/**
 * 노드 지도의 꼭대기 마당(2026-12, 설계 NODE_MAP_RULES §4 · §6) — 출구 · 열린 보스 문은 처리할 일(`exit` · `door`)로
 * 남겨 같은 액션(`move` · 도전 카드)이 넘기고, 다시 오르기는 같은 지역의 새 지도다(순번 + 1, 행동 비용 없음). 오늘의 시련의 출구는
 * 다음 지도이고 다시 오르기가 없다. 마당이 아니거나 처리할 일이 남았거나 화면이 본 지도가 아니면 동일 참조다.
 */
const fieldSummit = (state: GameState, action: ActionOf<typeof AT.FIELD_SUMMIT>): GameState => {
    if (!isWalkingAllowed(state)) return state;
    const walkable = getWalkableField(state);
    if (!walkable || walkable.field.pending || walkable.field.seq !== action.payload?.seq) return state;
    const { field, loc } = walkable;
    const mapData = DB.MAPS[loc];
    const layout = getFieldNodeLayout(field, mapData);
    if (!isAtFieldNodeSummit(field, layout)) return state;
    const now = Number.isFinite(action.payload.now) ? action.payload.now : 0;
    const choice = action.payload.choice;
    const trial = isTrialPlayer(state.player);

    if (choice.kind === 'exit') {
        if (!layout.exits.includes(choice.to)) return state;
        if (trial) {
            const player = advanceDailyTrialMap(state.player);
            return withLogs(state, player, [{ type: 'system', text: MSG.DAILY_TRIAL_MAP_ENTERED(player.trialRun?.map ?? 1, BALANCE.DAILY_TRIAL_MAPS) }], now);
        }
        const access = getMapAccess(DB.MAPS, loc, choice.to, state.player.level || 1, Boolean(state.liveConfig?.seasonEvent?.active));
        if (access.reason) {
            const text = access.reason === 'level' ? MSG.MOVE_LEVEL_REQUIRED(access.requiredLevel)
                : access.reason === 'season' ? MSG.MOVE_SEASON_ONLY
                    : MSG.MOVE_NO_EXIT;
            return withLogs(state, state.player, [{ type: 'error', text }], now);
        }
        return { ...state, player: { ...state.player, fieldMap: { ...field, pending: { kind: 'exit', to: choice.to } } }, syncStatus: 'syncing' };
    }
    if (choice.kind === 'door') {
        if (!isFieldDoorOpen(state.player, loc, mapData)) return state;
        return { ...state, player: { ...state.player, fieldMap: { ...field, pending: { kind: 'door' } } }, syncStatus: 'syncing' };
    }
    if (choice.kind === 'guardian') {
        // 숲 조각의 지킴이 — 도전한 순간에 적는다(등반마다 한 번). 전투는 처리할 일로 남아 다시 불러와도 이어진다.
        if (!isGuardianWaiting(state.player)) return state;
        const challenged: FieldMapState = { ...field, pending: { kind: 'guardian' }, climb: { ...readClimbRecord(field), guardian: 'challenged' } };
        return { ...state, player: { ...state.player, fieldMap: challenged }, syncStatus: 'syncing' };
    }
    if (trial) return state;
    return { ...state, player: { ...state.player, fieldMap: createFieldMapState(state.player, loc) }, syncStatus: 'syncing' };
};

const describeCache = (player: Player, spur: FieldRoadSpur, gold: number, items: readonly string[]): string => {
    if (isSpurOpenedByFriend(player, spur)) return LAND_TEXT.FRIEND_FOUND(getCompanionCall(player, getActiveCompanion(player) ?? ''), gold, items);
    return spur.kind === 'crust' ? LAND_TEXT.CRUST_FOUND(gold, items) : LAND_TEXT.FOUND(gold, items);
};

/** 물레를 돌린다(LAND_RULES_SPEC §2) — 잠긴 샛길과 마른 샛길이 바뀐다. 물 지도의 물레 곁 노드를 밟은 뒤이고, 몇 번이든 된다 */
const fieldTurnSluice = (state: GameState, action: ActionOf<typeof AT.FIELD_TURN_SLUICE>): GameState => {
    if (!isWalkingAllowed(state)) return state;
    const walkable = getWalkableField(state);
    if (!walkable || walkable.field.pending || walkable.field.seq !== action.payload?.seq) return state;
    const { sluice, ...field } = walkable.field;
    const layout = getFieldNodeLayout(walkable.field, DB.MAPS[walkable.loc]);
    if (!canTurnSluice(state.player, walkable.field, generateFieldRoad(layout), layout)) return state;
    const player: Player = { ...state.player, fieldMap: sluice ? field : { ...field, sluice: true } };
    return withLogs(state, player, [{ type: 'event', text: LAND_TEXT.SLUICE_TURNED }], Number.isFinite(action.payload.now) ? action.payload.now : 0);
};

/**
 * 샛길 끝(COMPANION_LOOP_SPEC §3 · LAND_RULES_SPEC) — 들어서는 노드를 밟았고, 길동무나 땅의 규칙이 연 샛길이고, 아직 찾지 않았을 때 한 번이다. 아니면 동일 참조다.
 * 지역 재료와 골드는 지도 씨앗의 도메인 난수가 정한다.
 */
const fieldOpenCache = (state: GameState, action: ActionOf<typeof AT.FIELD_OPEN_CACHE>): GameState => {
    if (!isWalkingAllowed(state)) return state;
    const walkable = getWalkableField(state);
    const nodeId = action.payload?.nodeId;
    if (!walkable || walkable.field.pending || typeof nodeId !== 'number') return state;
    const { field, loc } = walkable;
    const layout = getFieldNodeLayout(field, DB.MAPS[loc]);
    const road = generateFieldRoad(layout);
    const spur = findOpenSpur(state.player, field, road, layout, nodeId);
    if (!spur) return state;
    const now = Number.isFinite(action.payload.now) ? action.payload.now : 0;
    const found: Player = { ...state.player, fieldMap: { ...field, caches: [...(field.caches ?? []), nodeId] } };
    const grant = grantFieldChestReward(found, getCacheReward(field, nodeId, getCrustSide(road, layout, nodeId)), createDomainRandom(field.seed, loc, nodeId, 'cache-item'), now);
    const lines: LogLine[] = [{ type: 'success', text: describeCache(state.player, spur, grant.gold, grant.admitted) }];
    if (grant.dropped.length > 0) lines.push({ type: 'warning', text: MSG.FIELD_CHEST_BAG_FULL(grant.dropped) });
    return withLogs(state, grant.player, lines, now);
};

export const fieldActionMap = {
    FIELD_OPEN_CACHE: fieldOpenCache,
    FIELD_TURN_SLUICE: fieldTurnSluice,
    FIELD_ENTER: fieldEnter,
    FIELD_STEP: fieldStep,
    FIELD_CLEAR_PENDING: fieldClearPending,
    FIELD_AUTO_START: fieldAutoStart,
    FIELD_CHOOSE_TRAIT: fieldChooseTrait,
    FIELD_SUMMIT: fieldSummit,
    FIELD_CHOOSE_BLESSING: fieldChooseBlessing,
} satisfies HandlerMap;
