import { DB } from '../../data/db';
import { BALANCE, CONSTANTS } from '../../data/constants';
import { getPrestigeUnlocks } from '../../systems/prestigeUnlocks';
import { getMirrorEffects } from '../../systems/mirrorUpgrades';
import { AI_SERVICE } from '../../services/aiService';
import { getActiveQuestEntries, toArray } from '../../utils/gameUtils';
import { runQuietRollAndCombat } from './exploreFlow';
import { canOfferOptionalExploreDecision, getMapPacingProfile, getNarrativeEventChance } from '../../utils/explorationPacing';
import { getRunBuildProfile } from '../../utils/runProfileUtils';
import { enrichSnapshotWithDifficulty } from '../../systems/DifficultyManager';
import { AT } from '../../reducers/actionTypes';
import { GS } from '../../reducers/gameStates';
import { MSG } from '../../data/messages';
import { getChainEventForLoc } from '../../data/eventChains';
import { isChainStepEncountered } from '../../utils/chainStepEncounter';
import { canInvestigateTown } from '../../utils/townInvestigation';
import { buildCampfireEvent } from '../../utils/campfireEvent';
import { formatEventText } from '../../utils/eventPresentation';
import { shouldTriggerScout, buildScoutEvent, getScoutAvailability } from '../../utils/scoutEvents';
import { isAreaBossChallengeable, isBossGaugeFull, isBossGaugeCardSuppressed } from '../../utils/bossGauge';
import { buildAreaBossChallengeCard } from '../../utils/bossChallengeCard';
import { isFieldMapRegion } from '../../systems/fieldMapWalk';
import { getActiveFieldTraitEffects } from '../../systems/fieldTrait';
import { getActiveFieldNodeOmenEffects } from '../../systems/fieldNodeOmen';
import { getProgressionEventMultiplier } from '../../data/progressionProfiles';
import type { GameMap, Player } from '../../types';
import type { GameActionDeps, GameActionDepsWithRng } from '../actionDeps';
import type { SharedHelpers } from './_shared';
import { resolveExploreActionRandom, resolveExploreActionSeed } from '../../utils/exploreActionSeed';
import { BOUNDED_ENCOUNTER_PACK_ENABLED, BOUNDED_ENCOUNTERS } from '../../data/boundedEncounters';
import { buildBoundedEncounterContext, selectBoundedEncounter } from '../../utils/boundedEncounterSelector';
import { buildBoundedEncounterEvent } from '../../utils/boundedEncounterEvent';
import { getAdditiveNumericRelicValue } from '../../utils/relicEffectValues';
import { buildDimensionGraveEvent, markDimensionGraveMet, pickDimensionGrave, selectDimensionGraveCandidates } from '../../utils/dimensionGrave';
import { isTrialPlayer } from '../../utils/trialPlayer';
import { buildMerchantEvent, buildMerchantStock, shouldMeetMerchant, startMerchantVisit } from '../../utils/wanderingMerchant';

const takeHarnessExploreSeed = (): number | undefined => {
    if (import.meta.env?.VITE_ENABLE_TEST_API !== '1' || typeof document === 'undefined') {
        return undefined;
    }
    const raw = document.documentElement.dataset.aetheriaExploreSeed;
    delete document.documentElement.dataset.aetheriaExploreSeed;
    if (raw === undefined || !/^\d{1,10}$/.test(raw)) return undefined;
    const seed = Number(raw);
    return Number.isSafeInteger(seed) && seed >= 0 && seed <= 0xffffffff
        ? seed
        : undefined;
};

/**
 * 캠프파이어/스카우팅 이후 AI 랜덤 이벤트 체크 (explore() 전용 — AI_SERVICE는 firebase에
 * 의존하므로 eventActions.ts의 스카우팅 "짙은 안개" 카드는 이 함수를 거치지 않고
 * runQuietRollAndCombat(exploreFlow.ts)만 재사용한다 — firebase-free 단위 테스트 유지).
 * AI 이벤트가 발동하지 않으면 quiet 롤 이하 파이프(runQuietRollAndCombat)로 이어진다.
 */
/**
 * 2026-11 H7(소유자 결정 "정찰 자리 + 32개", 실행 스케치 §5): 원정 중 이 지역에 아직 받지 않은 한정 조우가 있으면
 *   정찰 카드 대신 그 조우가 나온다 — 고르기는 해시(난수 없음), 조우마다 원정당 한 번이다. 없으면 null(정찰 카드 그대로).
 *   플레이어가 직접 부르는 정찰(`scout`)은 바꾸지 않는다.
 */
const pickScoutSlotEncounter = (player: Player) => {
    const expeditionId = player.activeExpedition?.id;
    if (!BOUNDED_ENCOUNTER_PACK_ENABLED || typeof expeditionId !== 'string' || !player.loc) return null;
    const occurrenceSequence = Math.max(1, Number(player.stats?.explores || 0) + 1);
    const context = buildBoundedEncounterContext(player, player.loc);
    if (!context) return null;
    const encounter = selectBoundedEncounter(BOUNDED_ENCOUNTERS, context, { expeditionId, occurrenceSequence });
    return encounter ? { encounter, occurrenceSequence } : null;
};

const runExplorePostDecisionRoll = async (
    mapData: GameMap,
    deps: GameActionDepsWithRng,
    { commitExploreOutcome }: SharedHelpers,
    optionalDecisionAllowed: boolean,
) => {
    const { player, uid, dispatch, addLog, addStoryLog, getFullStats } = deps;
    const rng = typeof deps.rng === 'function' ? deps.rng : Math.random;
    const playerRelics = player.relics || [];
    const eventChanceBonus = getAdditiveNumericRelicValue(playerRelics, 'event_chance');
    const pacingProfile = getMapPacingProfile(mapData);
    const effectiveEventChance = getNarrativeEventChance(
        mapData.eventChance || 0,
        eventChanceBonus,
        player.stats,
        mapData,
        getProgressionEventMultiplier(player),
    );

    // AI 랜덤 이벤트 체크. 직전 선택 뒤 한 번의 일반 탐험이 없으면 optional roll을 소비하지 않는다.
    // 2026-11 H7(소유자 결정 "정찰 자리"): 지역 한정 조우는 이 자리가 아니라 정찰 자리에서 나온다(`pickScoutSlotEncounter`).
    if (optionalDecisionAllowed && !isTrialPlayer(player) && rng() < effectiveEventChance * getActiveFieldTraitEffects(player).events * getActiveFieldNodeOmenEffects(player).events) {
        // 2026-09 Wave 19 K1: 준비 중은 `EVENT`가 아니라 `EVENT_PENDING`이다.
        //   예전에는 여기서 `SET_GAME_STATE EVENT` + `SET_AI_THINKING true`를 쏘고
        //   최대 9.5초를 기다렸다 — 그 창은 `{event, currentEvent: null}`이라
        //   저장·복원되면 `EventPanel`이 `return null`인 벽돌이었고, 아래 `try`에
        //   `catch`가 없어 reject 한 번이면 리로드 없이도 같은 모양이 됐다.
        //   상태 전이 권한은 리듀서 2전이(BEGIN/RESOLVE)가 가져갔다.
        dispatch({ type: AT.BEGIN_AI_EVENT });
        try {
            const fullStats = getFullStats();
            const baseSnapshot: Record<string, unknown> = {
                name: player.name, job: player.job, level: player.level,
                hp: player.hp, maxHp: fullStats.maxHp, mp: player.mp, maxMp: fullStats.maxMp,
                gold: player.gold, title: player.activeTitle || null,
                relicCount: playerRelics.length,
                status: toArray(player.status).slice(0, 4),
                // W2 (Wave 5): 기존엔 `q.title`을 읽었는데 카탈로그 퀘스트의 저장 상태에는
                //   id/progress밖에 없어 AI 컨텍스트에 undefined만 실려 나갔다(현상수배만 제목 보유).
                //   제목은 카탈로그가 소유하므로 getActiveQuestEntries로 해석해서 넘긴다.
                activeQuests: getActiveQuestEntries(player)
                    .filter((entry) => entry && !entry.isComplete)
                    .slice(0, 3)
                    .map((entry) => entry?.quest.title),
                buildProfile: getRunBuildProfile(player, fullStats).tags.map((tag) => tag.name).slice(0, 4)
            };
            const playerSnapshot = enrichSnapshotWithDifficulty(baseSnapshot, player);
            // W8-Z4: generateEvent(aiService.ts)의 loc이 string(non-optional)으로 닫혔다 —
            //   탐험 중엔 player.loc이 항상 채워져 있다.
            const eventData = await AI_SERVICE.generateEvent(player.loc || '', player.history || [], uid, {
                playerSnapshot,
                mapSnapshot: {
                    name: player.loc, type: mapData.type, level: mapData.level,
                    exits: toArray(mapData.exits).slice(0, 3), boss: Boolean(mapData.boss),
                    rhythm: pacingProfile.label
                }
            }, rng);
            // (구) `eventData.exhausted` 분기는 생산자가 없는 죽은 경로였다 — 한도 초과는
            //   aiService가 폴백 이벤트에 fallbackReason:'quota'를 붙여 아래 분기로 들어온다.
            if (eventData && eventData.desc) {
                commitExploreOutcome('narrative_event', null, mapData);
                if (eventData.fallbackReason === 'quota' && eventData.fallbackMessage) addLog('info', eventData.fallbackMessage);
                // X1(Wave 6): 예전엔 여기서 `choice.text / choice.label` 객체 형태도 문자열로
                //   접었는데, aiService.generateEvent가 돌려주는 EventPackage.choices는
                //   aiEventUtils.buildEventPackage(normalizeChoiceText)가 이미 문자열로
                //   정규화한 값뿐이라 그 분기는 도달 불가였다(타입상 `never`).
                const normalizedChoices = toArray(eventData.choices).slice(0, 3);
                const normalized = { ...eventData, choices: normalizedChoices, outcomes: toArray(eventData.outcomes) };
                dispatch({ type: AT.RESOLVE_AI_EVENT, payload: { event: normalized } });
                addLog('event', normalized.desc);
            } else {
                commitExploreOutcome('nothing', null, mapData);
                dispatch({ type: AT.RESOLVE_AI_EVENT, payload: { event: null } });
                addLog('info', MSG.EXPLORE_NOTHING);
            }
        } catch {
            // 응답이 오지 않는 것(타임아웃·네트워크)은 aiService가 폴백으로 접지만,
            // **호출 자체가 던지는** 경로는 그 안쪽에 있다 — 예: `TokenQuotaManager`가
            // 읽는 localStorage가 파손/차단된 경우. 예전에는 catch가 없어 그 예외가
            // 준비 중 상태를 그대로 굳히고 `explore()`까지 reject시켰다.
            // 여기서 탐험은 "아무 일도 없었다"로 닫힌다 — 정산은 위에서 이미 끝났거나
            // 아예 일어나지 않았으므로 여기서 다시 커밋하지 않는다.
            dispatch({ type: AT.RESOLVE_AI_EVENT, payload: { event: null } });
            addLog('error', MSG.AI_EVENT_FAILED);
        } finally {
            // 정산이 **버려졌을 때**(준비 중이 아니게 된 뒤 응답 도착 — dismiss/다른 전이)
            //   리듀서는 state를 그대로 돌려주므로 `isAiThinking`도 그대로 true로 남는다.
            //   그 플래그는 `move`의 가드 입력이라 남으면 이동이 영구히 막힌다.
            //   렌더 조건은 더 이상 이 플래그를 읽지 않으므로(ControlPanel은
            //   `EVENT_PENDING`만 본다) 여기서 한 번 더 내리는 것은 무해하다.
            dispatch({ type: AT.SET_AI_THINKING, payload: false });
        }
        return;
    }

    runQuietRollAndCombat(player, mapData, {
        dispatch, addLog, addStoryLog, getFullStats, commitExploreOutcome, rng,
    });
};

export const createExploreActions = (deps: GameActionDeps, shared: SharedHelpers) => {
    const { commitExploreOutcome } = shared;
    const { player, gameState, dispatch, addLog, getFullStats } = deps;
    const rng = typeof deps.rng === 'function' ? deps.rng : Math.random;
    return {
        explore: async () => {
            if (gameState !== GS.IDLE) return addLog('error', MSG.EXPLORE_BLOCKED);

            const actionRng = resolveExploreActionRandom(rng, takeHarnessExploreSeed());
            // 2026-11 오늘의 시련: 이야기 · 다른 차원의 묘비 · 행상인 · AI 이벤트가 없다(모닥불 · 정찰 · 유물 발견 · 전투는 그대로).
            const trial = isTrialPlayer(player);

            const mapData = DB.MAPS[player.loc!];
            if (!mapData) return addLog('error', MSG.MAP_UNKNOWN);
            // 내러티브 이벤트 체인 체크 (AI 이벤트보다 우선)
            // 2026-11 소유자 결정 "확정이 아니라 확률": 사냥 지역의 이야기 단계는 탐험마다 확률로 나타난다(탐험 난수 미사용).
            const claimedQuestIds = player.stats?.claimedQuestIds;
            const chainTrigger = getChainEventForLoc(player.loc, player.eventChainProgress, player.deferredEventChainSteps, player.stats?.abyssFloor, claimedQuestIds);
            if (chainTrigger && !trial && isChainStepEncountered(player, mapData.type, chainTrigger.chain.id, chainTrigger.step.step)) {
                commitExploreOutcome('narrative_event', null, mapData);
                const { chain, step } = chainTrigger;
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                dispatch({ type: AT.SET_EVENT, payload: {
                    ...step.event,
                    _chainId: chain.id,
                    _chainStep: step.step,
                }});
                // 2026-10 Wave 130: 이벤트 화면과 같은 변환을 거친다 — 기록에만 "2000G"가 그대로 찍혔다.
                addLog('event', MSG.EXPLORE_CHAIN_EVENT(chain.label, formatEventText(step.event.desc)));
                return;
            }

            // 2026-09 Wave 16 H2: 평화 가드는 `player.loc === CONSTANTS.START_LOCATION`이라는
            //   **하드코딩된 한 지역**이었다. safe 맵 6곳 중 시작의 마을만 막히고 나머지
            //   4곳(여행자의 쉼터·사막 오아시스·북부 요새·허공의 섬 — 전부 `monsters: []`)은
            //   터미널 `탐색`으로 뚫려 이름 없는 적이 실제 스탯으로 스폰됐다(H1이 그 스폰을
            //   닫았고, 여기서는 애초에 탐험이 성립하지 않음을 말한다).
            //   권한은 `canInvestigateTown`이 이미 갖고 있다 — 사냥감이 있는 safe 지역
            //   (황금 왕국)만 조사할 수 있고, 나머지 safe 지역은 평화롭다.
            //   **체인 트리거 뒤에 둔다**: 대기 중인 체인 스텝은 지역 종류와 무관하게
            //   발동해야 한다(엔진은 원래도 체인을 가장 먼저 검사했다).
            if (mapData.type === 'safe' && !canInvestigateTown(player.loc, mapData)) {
                return addLog('info', MSG.TOWN_PEACEFUL);
            }

            // 캠프파이어 노드 (Phase 2, B+): 던전에서 낮은 확률로 "휴식 vs 단련" 결정.
            //   위협(A-1/A-4)이 강해진 만큼 회복은 실질 선택 — 결정 밀도를 높인다 (StS 캠프파이어).
            // feat/prestige-rank-ladder: rank≥4 "재의 인장" — 캠프파이어 발견율 +4%p.
            // 2026-07 — 에테르 거울: campfire_rate 노드(레벨당 +2%p)를 동일 지점에 가산.
            const campfireChance = BALANCE.CAMPFIRE_CHANCE
                + getPrestigeUnlocks(player.meta?.prestigeRank).campfireChanceBonus
                + getMirrorEffects(player.meta).campfireChanceBonus
                // 2026-12 랜드마크(원장 §204): 모닥불 기척 노드의 탐험은 같은 문턱을 올린다(던전 지역에만 붙는다 — 새 추첨 없음).
                + getActiveFieldNodeOmenEffects(player).campfireChance;
            const optionalDecisionAllowed = canOfferOptionalExploreDecision(
                player.stats,
                player.activeExpedition,
            );
            // 2026-10 Wave 127(소유자 결정): 회복 · 강화는 이 같은 낮은 확률의 이벤트로만 나온다 — 승리마다 고르던
            //   "밀어붙인다 / 숨을 고른다"와 그것이 걸던 "다음 탐험 모닥불 차단"은 없다.
            if (optionalDecisionAllowed && mapData.type === 'dungeon' && actionRng() < campfireChance) {
                commitExploreOutcome('narrative_event', null, mapData);
                const campfireEvent = buildCampfireEvent(getFullStats());
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                dispatch({ type: AT.SET_EVENT, payload: campfireEvent });
                addLog('event', campfireEvent.desc);
                return;
            }

            // 원정 보스 접근 게이지 (2026-07 감사 축4): 미격파 구역 보스가 있는 던전에서
            //   게이지가 만충되면 "도전 vs 회피" 선택 카드를 제시한다. 체인 > 캠프파이어 >
            //   보스 도전 선택 > 스카우팅 > 나머지 롤 순 — 만충 상태는 스카우팅보다
            //   우선한다(이미 결정된 "위험이 눈앞에 있다"는 사실이 사전 정찰 카드보다
            //   서사적으로 앞서야 하고, 게이지가 만충인데 스카우팅 카드에 밀려 계속
            //   미뤄지면 "접근했는데 아무 일도 안 일어남"이 반복돼 게이지 시스템의
            //   존재감이 사라짐).
            //   Wave 62 C5: "회피"를 고른 지역은 `BALANCE.BOSS_GAUGE_EVADE_EXPLORES`번 탐험하는 동안 카드를 건너뛴다(게이지는 만충 그대로).
            //   2026-11 오버월드 3단계(소유자 결정 2026-11-16): 지도 지역에서는 이 카드가 지도의 보스 문으로 옮겨 갔다 — 탐험은 카드를
            //   띄우지 않고 다음 분기로 간다(결과열이 바뀐다 — 원장 §178에서 짝 비교로 쟀다). 지도가 아닌 지역은 그대로다.
            if (isAreaBossChallengeable(mapData, player) && isBossGaugeFull(player, player.loc!)
                && !isBossGaugeCardSuppressed(player, player.loc!) && !isFieldMapRegion(player.loc, mapData)) {
                commitExploreOutcome('narrative_event', null, mapData);
                const challengeEvent = buildAreaBossChallengeCard(player, mapData);
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                dispatch({ type: AT.SET_EVENT, payload: challengeEvent });
                addLog('event', challengeEvent.desc);
                return;
            }

            // 다른 차원의 묘비 (2026-10 Wave 70, 소유자 결정 "이벤트식으로 발생 · 망령과 실제 전투 · 실제 플레이어 묘비만"):
            //   다른 플레이어의 공개 묘비가 드물게 나타난다. 후보 판정은 난수를 쓰지 않고, 후보가 없으면(오프라인 · 다른
            //   플레이어 묘비 없음 · 오늘 한도 소진) 이 블록은 난수를 하나도 쓰지 않는다 — 그 동안의 탐험은 이 기능이 없던 때와 같다.
            const today = new Date().toDateString();
            const dimensionCandidates = optionalDecisionAllowed && !trial && mapData.type !== 'safe'
                ? selectDimensionGraveCandidates(deps.getDimensionGraves?.(), player, deps.uid, today)
                : [];
            if (dimensionCandidates.length > 0 && actionRng() < BALANCE.DIMENSION_GRAVE_EVENT_CHANCE) {
                const grave = pickDimensionGrave(dimensionCandidates, actionRng);
                commitExploreOutcome('narrative_event', null, mapData);
                dispatch({
                    type: AT.SET_PLAYER,
                    payload: (p: Player) => ({ ...p, stats: markDimensionGraveMet(p.stats, grave.uid, today) }),
                });
                const graveEvent = buildDimensionGraveEvent(grave);
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                dispatch({ type: AT.SET_EVENT, payload: graveEvent });
                addLog('event', graveEvent.desc);
                return;
            }

            // 떠돌이 행상인 (2026-10 Wave 75, 소유자 결정 "낮은 확률의 이벤트로 행상인 — 물품은 늘 바뀌고, 판매도 가능"):
            //   만남 · 재고는 탐험 난수(`actionRng`)를 쓰지 않고 탐험 수 · 지역의 해시로 정한다 — 만나지 않는 탐험의 난수열은
            //   기능 이전과 같다. 재고는 만남에 실려(`player.merchantVisit`) 구매 리듀서가 그 값으로 검증한다.
            if (optionalDecisionAllowed && !trial && shouldMeetMerchant(player, mapData, player.loc!)) {
                commitExploreOutcome('narrative_event', null, mapData);
                const stock = buildMerchantStock(player, player.loc!);
                dispatch({ type: AT.SET_PLAYER, payload: (p: Player) => startMerchantVisit(p, p.loc!, stock) });
                const merchantEvent = buildMerchantEvent(stock);
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                dispatch({ type: AT.SET_EVENT, payload: merchantEvent });
                addLog('event', merchantEvent.desc);
                return;
            }

            // 탐험 스카우팅 (2026-07 감사 (b)): "정보 없는 단일 버튼 탐험" 갭 대응 — 던전(비안전지대)
            //   탐험 시 낮은 확률로 사전 정찰 카드 2~3장을 제시한다. 체인 > 캠프파이어 > 보스 도전 선택 >
            //   스카우팅 > 나머지 롤(AI 이벤트/quiet/전투) 순 우선순위. 선택은 eventActions.ts가 같은 턴에 해소.
            if (optionalDecisionAllowed && shouldTriggerScout(mapData, actionRng, getActiveFieldTraitEffects(player).events * getActiveFieldNodeOmenEffects(player).events)) {
                commitExploreOutcome('narrative_event', null, mapData);
                // 카드를 먼저 만든다 — 한정 조우로 바뀌어도 이 탐험의 난수 소비는 정찰과 같다(바뀌는 것은 결과뿐이다).
                const scoutEvent = buildScoutEvent(player, mapData, actionRng);
                const regional = pickScoutSlotEncounter(player);
                if (regional) {
                    dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                    dispatch({ type: AT.SET_EVENT, payload: buildBoundedEncounterEvent(regional.encounter, regional.occurrenceSequence) });
                    addLog('event', regional.encounter.situation);
                    return;
                }
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
                dispatch({ type: AT.SET_EVENT, payload: scoutEvent });
                addLog('event', scoutEvent.desc);
                return;
            }

            await runExplorePostDecisionRoll(mapData, { ...deps, rng: actionRng }, shared, optionalDecisionAllowed);
        },

        /**
         * 2026-09 D1 — 플레이어가 직접 부르는 정찰.
         *  - 안전지대/마을과 전투·이벤트 중에는 제공하지 않는다 (getScoutAvailability 단일 판정).
         *  - 비용: 골드(지역 레벨에 따라 완만 상승) 또는 에테르 거울 scout_charges 무료 횟수.
         *  - 정찰하는 동안에도 시간은 흐른다 — 보스 접근 게이지를 1칸 올린다(advanceBossGauge 재사용).
         *  - 카드 자체와 선택 해소는 랜덤 발동과 완전히 같은 경로(buildScoutEvent →
         *    eventActions.handleScoutChoice)를 탄다 — 신규 스폰/해소 로직 없음.
         *
         * 2026-09 N1b — 여기서는 "불가 사유 안내"만 하고, 실제 비용·게이지·카드 개방은
         *   AT.RESOLVE_SCOUT 단일 전이가 소유한다(reducers/handlers/exploreHandlers.ts).
         *   훅이 SET_PLAYER → SET_GAME_STATE → SET_EVENT를 연달아 쏘던 예전 구조는 리렌더
         *   전에 두 번 눌리면 카드 1장에 골드/무료 횟수가 2번 빠졌다. 리듀서가 같은 판정을
         *   자기 상태로 다시 실행하므로 두 번째 전이는 state를 그대로 돌려준다(전투 경로의
         *   claimCombatAction과 같은 위험을 이 프로젝트 방식으로 막는다).
         */
        scout: () => {
            const mapData = DB.MAPS[player.loc!];
            const availability = getScoutAvailability(player, mapData, gameState === GS.IDLE);
            if (!availability.available) return addLog('error', availability.reason || MSG.SCOUT_BUSY);

            dispatch({
                type: AT.RESOLVE_SCOUT,
                payload: { seed: resolveExploreActionSeed(rng), now: Date.now() },
            });
        },
    };
};
