import { AT } from '../../reducers/actionTypes';
import { GS } from '../../reducers/gameStates';
import { MSG } from '../../data/messages';
import { DB } from '../../data/db';
import { toArray, grantGold, findItemByName } from '../../utils/gameUtils';
import { addItemByName } from '../../utils/inventoryUtils';
import { incrementStat } from '../../utils/playerStateUtils';
import { RELICS, pickWeightedRelics } from '../../data/relics';
import { selectRarityRewardPool } from '../../utils/relicRewardPool';
import { CombatEngine } from '../../systems/CombatEngine';
import { scaleProgressionExpReward } from '../../data/progressionProfiles';
import { spawnEnemy } from '../../utils/exploreUtils';
import { rollExplorationEvent, applyBattleStartRelics, runQuietRollAndCombat } from './exploreFlow';
import { slashOnMeeting } from './sliceWalk';
import { BALANCE } from '../../data/constants';
import { getPrestigeUnlocks } from '../../systems/prestigeUnlocks';
import { markBossGaugeEvaded, resetBossGaugeAfterChallenge } from '../../utils/bossGauge';
import { applyTempBuffRule } from '../../systems/tempBuffMerge';
import { formatEventText, reportActualRecovery, reportPaidGold } from '../../utils/eventPresentation';
import { clampVitalsToEffectiveMax } from '../../utils/effectiveVitals';
import { calculateFullStats } from '../../utils/statsCalculator';
import { getEffectiveMaxHp, healWithinMax } from '../../systems/vitals';
import { getDimensionGravePrayerHeal } from '../../utils/dimensionGrave';
import { isEncounterBoss } from '../../utils/bossPresence';
import { getGoldIncome } from '../../utils/challengeRules';
import { applyStoryStatGrant } from '../../utils/permanentStatSources';
import type { Player, Relic, StatusId } from '../../types';
import type { ChainCombatSpec, EventOutcome, EventReward, OutcomeBuff, OutcomeRelic, OutcomeStatus } from '../../types/session.js';
import { getAppearThreatLine } from '../../utils/enemyThreat';
import { getAppearRuleLine } from '../../systems/chapterBossRule';
import type { ChainCombatRef } from '../combatActions/_helpers';
import type { GameState } from '../../reducers/gameReducer';
import type { AddLog, GameActionDeps, GameActionDepsWithRng } from '../actionDeps';
import type { CommitExploreOutcome, TitleSharedHelpers } from './_shared';

/** `currentEvent.outcomes`(세션 정본 `EventOutcome[]`)를 배열로 정규화한다. */
const eventOutcomes = (event: GameState['currentEvent']): EventOutcome[] => toArray(event?.outcomes);

/** exploreUtils.spawnEnemy가 만들어 내는 적 인스턴스 스탯. */
// 2026-09 Wave 16 H1: spawnEnemy는 빈 몬스터 테이블에서 mStats: null을 돌려준다.
//   이 별칭을 쓰는 곳은 전부 null을 이미 걸러낸 뒤이므로 NonNullable로 좁힌다.
type SpawnedEnemyStats = NonNullable<ReturnType<typeof spawnEnemy>['mStats']>;

import { STRUCTURED_FALLBACK_TRANSACTIONS, resolveStructuredFallbackHiddenOutcome } from '../../data/structuredFallbackEvents';

export const createEventActions = (deps: GameActionDeps, shared: TitleSharedHelpers) => {
    const { emitUnlockedTitles } = shared;
    const { player, currentEvent, dispatch, addLog, getFullStats } = deps;
    const rng = typeof deps.rng === 'function' ? deps.rng : Math.random;
    return {
        handleEventChoice: (idx: number) => {
            if (!currentEvent) return;

            if (currentEvent.isBoundedEncounter) {
                const outcome = eventOutcomes(currentEvent)[idx];
                if (!outcome) return;
                const encounterId = currentEvent.boundedEncounterId;
                const choiceId = outcome.choiceId;
                const expeditionId = player.activeExpedition?.id;
                const occurrenceSequence = currentEvent.boundedOccurrenceSequence;
                // 넷 중 하나라도 비면 boundedEncounterHandlers.isPayload가 거부해 no-op이던 조합 —
                //   같은 판정을 dispatch 전에 끝낸다(원정 밖에서 카드가 열린 경우 등).
                if (typeof encounterId !== 'string' || typeof choiceId !== 'string'
                    || typeof expeditionId !== 'string' || typeof occurrenceSequence !== 'number') return;
                dispatch({
                    type: AT.RESOLVE_BOUNDED_ENCOUNTER_CHOICE,
                    payload: { encounterId, choiceId, expeditionId, occurrenceSequence },
                });
                return;
            }

            // 스카우팅 카드 처리 — 같은 탐험 턴 안에서 즉시 해소 (탐험의 나머지 롤 파이프 재호출).
            if (currentEvent.isScout) {
                handleScoutChoice(idx, currentEvent, { ...deps, rng });
                return;
            }

            // 원정 보스 접근 게이지 만충 카드 처리 — 도전/회피 즉시 해소.
            if (currentEvent.isBossGaugeChallenge) {
                handleBossGaugeChoice(idx, currentEvent, { ...deps, rng });
                return;
            }

            // 다른 차원의 묘비(Wave 70) — 침공(망령과 실제 전투) / 기도 / 지나침.
            if (currentEvent.isDimensionGrave) {
                handleDimensionGraveChoice(idx, currentEvent, { ...deps, rng });
                return;
            }

            // 떠돌이 행상인(Wave 75) — 살펴보기는 행상인 상점(사고팔기), 지나치기는 만남이 끝난다. 판정은 리듀서가 한다.
            if (currentEvent.isWanderingMerchant) {
                dispatch({ type: idx === 0 ? AT.OPEN_MERCHANT_SHOP : AT.LEAVE_MERCHANT });
                return;
            }

            const chainId = currentEvent._chainId;
            const chainStep = currentEvent._chainStep;
            // `Boolean(currentEvent._chainId)`와 같은 판정 — const 로컬로 바꿔 아래 블록에서
            //   chainId가 string으로 좁혀지게 한다(TS aliased condition narrowing).
            const isChainEvent = !!chainId;
            // 2026-10 Wave 62 C18: 결과를 숨기는 폴백 이벤트(카드 · 크리스탈 · 암호 상자)는 원장이 결과를 정한다 —
            //   운의 이벤트는 이번 판의 배치를 `rng`로 섞고(그때만 난수 1회), 퍼즐은 정해진 칸을 쓴다.
            const selectedOutcome: EventOutcome | null = isChainEvent
                ? (eventOutcomes(currentEvent)[idx] || null)
                : (resolveStructuredFallbackHiddenOutcome(currentEvent, idx, rng)
                    || eventOutcomes(currentEvent).find((o) => o.choiceIndex === idx) || null);
            if (isChainEvent && selectedOutcome?.type === 'nothing') {
                // step이 비면 chainEventHandlers.isDeferralPayload가 거부하던 조합.
                if (typeof chainStep !== 'number') return;
                dispatch({ type: AT.DEFER_CHAIN_EVENT, payload: {
                    chainId, step: chainStep, choiceIndex: idx,
                    expectedExploreCount: player.stats?.explores ?? 0,
                } });
                return;
            }
            const reservedFallback = currentEvent.source === 'fallback'
                ? STRUCTURED_FALLBACK_TRANSACTIONS.find((entry) => entry.event.desc === currentEvent.desc) || null
                : null;
            // 원장 desc를 가진 폴백 이벤트의 비용 선택지는 언제나 리듀서가 정산한다 — 일반 경로로 흘리면
            //   비용 없이 지급액만 받는다. 이벤트의 거래 id가 없거나 다른 거래를 가리키면(거래 id 도입 전
            //   세이브 · 변조) 리듀서가 "무효 제안"으로 거부해 이유를 보인다. 여기서 모든 선택지를 조용히
            //   삼키던 것이 무반응의 원인이었다 — 비용 없는 선택지는 id와 무관하게 일반 경로다(2026-09 Wave 27).
            if (reservedFallback && idx === reservedFallback.choiceIndex) {
                dispatch({
                    type: AT.RESOLVE_FALLBACK_EVENT_TRANSACTION,
                    payload: {
                        transactionId: reservedFallback.id,
                        choiceIndex: idx,
                        // Wave 62 C18: 내기의 승패 난수는 훅이 굴린다(리듀서는 난수를 부르지 않는다).
                        ...(reservedFallback.chance ? { roll: rng() } : {}),
                    },
                });
                return;
            }
            if (isChainEvent
                && selectedOutcome?.reward?.type === 'gold'
                && (selectedOutcome.reward.amount ?? 0) < 0) {
                // step이 비면 chainEventHandlers.isPayload가 거부하던 조합.
                if (typeof chainStep !== 'number') return;
                dispatch({
                    type: AT.RESOLVE_CHAIN_GOLD_CHOICE,
                    payload: { chainId, step: chainStep, choiceIndex: idx, relicRoll: rng() },
                });
                return;
            }
            if (selectedOutcome?.item && !findItemByName(selectedOutcome.item)) {
                addLog('error', MSG.EVENT_REWARD_UNAVAILABLE);
                return;
            }
            // Wave 62 C19: 전투를 약속한 이야기 선택지는 실제 전투를 연다 — 보상 · 진행은 승리 정산(`applyChainCombatVictory`)이
            //   맡는다. 난수(`roll`)를 쓰기 전에 갈라 일반 경로의 난수 순서는 그대로다.
            if (isChainEvent && selectedOutcome?.combat && typeof chainStep === 'number') {
                startChainCombat(player, selectedOutcome.combat, { chainId, step: chainStep, choiceIndex: idx }, {
                    dispatch, addLog, getFullStats, rng,
                });
                return;
            }
            const roll = rng();
            let updatedPlayer = player;
            const fullStats = getFullStats();

            // 체인 이벤트 outcome 처리
            if (isChainEvent && selectedOutcome) {
                const outcome = selectedOutcome;
                addLog('event', formatEventText(outcome.log || ''));
                const rwd = outcome.reward;
                let relicReplaceOffer: Relic | null = null;
                if (rwd) {
                    if (rwd.type === 'gold' && rwd.amount) {
                        updatedPlayer = grantGold(updatedPlayer, rwd.amount);
                    }
                    // cycle 178: 'info' reward type 핸들러 추가 — eventChains의 ancient_prophecy
                    // chain에 정의됐으나 처리 분기 누락이라 reward.text 정보가 silent 누락이던 회귀.
                    // 단순히 reward.text를 system log로 출력 (인벤/스탯 변경 없음).
                    if (rwd.type === 'info' && rwd.text) {
                        addLog('system', formatEventText(rwd.text));
                    }
                    if (rwd.type === 'item' && rwd.name) {
                        updatedPlayer = addItemByName(updatedPlayer, rwd.name);
                    }
                    // cycle 139: 'legendary_item' reward 타입 핸들러 추가 — eventChains.ts의
                    // lost_wizard chain에 정의됐으나 처리 분기 누락이라 보상이 silently 누락
                    // 되던 회귀 fix. 'item'과 동일하게 addItemByName 호출 + LOOT_GET 로그.
                    if (rwd.type === 'legendary_item' && rwd.name) {
                        const before = updatedPlayer.inv?.length || 0;
                        updatedPlayer = addItemByName(updatedPlayer, rwd.name);
                        const after = updatedPlayer.inv?.length || 0;
                        if (after > before) {
                            addLog('success', MSG.LOOT_GET(rwd.name));
                        }
                    }
                    if (rwd.type === 'relic') {
                        // 2026-09 감사 G8: pool은 "아직 보유하지 않은 유물"이어야 하고,
                        //   owned를 넘겨야 시너지 소프트 pity가 체인 보상에도 적용된다.
                        //   (기존에는 보유 유물 자체를 pool로 넘겨 중복만 뽑히고 pity도 미적용)
                        const ownedRelics = updatedPlayer.relics || [];
                        const unownedRelics = RELICS.filter(
                            (r) => !ownedRelics.some((pr) => pr.id === r.id),
                        );
                        // Wave 62 C3: 등급을 약속한 보상("전설의 유물")은 데이터가 선언한 등급(`reward.rarity`)의 미보유 유물에서만
                        //   뽑는다 — 전 등급 추첨이던 동안 전설은 약 4.6%였다. 그 등급을 다 가졌으면 남은 가장 높은 등급으로 내려가고 알린다.
                        const rarityPool = rwd.rarity ? selectRarityRewardPool(unownedRelics, rwd.rarity) : null;
                        const availableRelics = rarityPool ? rarityPool.pool : unownedRelics;
                        if (rwd.rarity && rarityPool?.fellBack && rarityPool.rarity) {
                            addLog('event', MSG.CHAIN_REWARD_RELIC_RARITY_FALLBACK(
                                MSG.RARITY_LABEL[rwd.rarity] || rwd.rarity,
                                MSG.RARITY_LABEL[rarityPool.rarity] || rarityPool.rarity,
                            ));
                        }
                        // Wave 4 O2: 체인 보상도 현재 빌드 아키타입에 공명시킨다 (pity 우선은 유지).
                        const pickedRelics = pickWeightedRelics(availableRelics, 1, {
                            owned: ownedRelics,
                            rng,
                            buildId: fullStats?.buildProfile?.primary?.id,
                        });
                        if (pickedRelics.length > 0) {
                            const [pickedRelic] = pickedRelics;
                            // 2026-09 Wave 27 N2 (D3): 완주 보상도 보유 상한을 지킨다. 여기만 검사가
                            //   없어서 rank 0이 dragon_legacy로 6/5, forgotten_commander로 7/5가 됐다.
                            //   상한에서는 막지도(스텝은 아래에서 그대로 진행) 버리지도 않고, 기존 유물
                            //   선택 패널에 교체 제안으로 올린다 — 패널이 REPLACE_RELIC/DECLINE_RELIC을 준다.
                            if (ownedRelics.length < getPrestigeUnlocks(updatedPlayer.meta?.prestigeRank).maxRelics) {
                                // D8: 유물이 빌드 성향을 바꾸면 유효 최대 기력이 줄 수 있다.
                                // Wave 30: 다른 지급 경로(골드 선택 · 유물 선택 · 교체 · 파편)처럼 유물 수집 계수도 올린다 —
                                //   빠져 있던 동안 수집 업적(5 · 15 · 30)과 칭호(10 · 25)가 체인 보상만큼 덜 셌다.
                                updatedPlayer = clampVitalsToEffectiveMax({
                                    ...updatedPlayer,
                                    relics: [...ownedRelics, pickedRelic],
                                    stats: {
                                        ...updatedPlayer.stats,
                                        relicCount: (updatedPlayer.stats?.relicCount || 0) + 1,
                                    },
                                });
                                addLog('success', MSG.CHAIN_REWARD_RELIC(pickedRelic.name!));
                            } else {
                                relicReplaceOffer = pickedRelic;
                                addLog('event', MSG.CHAIN_REWARD_RELIC_REPLACE_OFFER(pickedRelic.name!));
                            }
                        }
                    }
                    if (rwd.type === 'combat_bonus') {
                        // 2026-10: 이름과 로그 앞머리는 체인 데이터가 정한다(`buffName` · `buffIntro`) — 잊혀진 사령관 ·
                        //   물의 사도도 '최후의 영웅이 합류해 …'와 '기사의 혼령'을 받던 결함. 없으면 MSG의 일반 문구.
                        // Wave 62 C6: 강화 칸 규칙(더 센 쪽 유지) — 더 센 강화가 걸려 있으면 그것을 남기고 알린다.
                        const bonusName = rwd.buffName || MSG.CHAIN_REWARD_COMBAT_BONUS_NAME;
                        const bonus = applyTempBuffRule(updatedPlayer, {
                            atk: (rwd.atkMult || 1.3) - 1, def: 0, turn: rwd.duration || 5, name: bonusName,
                        }, bonusName);
                        updatedPlayer = bonus.player;
                        if (bonus.applied) {
                            addLog('success', MSG.CHAIN_REWARD_COMBAT_BONUS(Math.round(((rwd.atkMult || 1.3) - 1) * 100), rwd.duration || 5, rwd.buffIntro));
                        } else if (bonus.notice) {
                            addLog('info', bonus.notice);
                        }
                    }
                    // cycle 62: stat_bonus는 영구 ATK/DEF/HP 가산 — 기존 chain(rift_secret)에서
                    // 사용 중이지만 핸들러가 없어 silently 무시되던 보상을 정상화.
                    if (rwd.type === 'stat_bonus') {
                        // 2026-10 Wave 61: 누적(`storyStatBonus`)에 적는다 — 공격력 · 방어력은 계산기가 배율 뒤에 더한다.
                        // 2026-10 Wave 72 (소유자 결정 "영구로 전환"): 누적은 사망 · 계승을 넘어 남고 레벨에 비례한다. 생명 · 기력은 지금
                        //   레벨의 비례만큼 굽고(`applyStoryStatGrant`, '약한 생명력'이면 절반), 늘어난 만큼 회복하되 생명을 줄이지 않는다
                        //   (`healWithinMax`, 상한은 실효 최대치 — 저장 최대치로 자르던 동안 1310 → 1180으로 깎였다).
                        const granted = applyStoryStatGrant(updatedPlayer, rwd);
                        const next: Player = granted.player;
                        if (granted.hpGain > 0 || granted.mpGain > 0) {
                            const full = calculateFullStats(next);
                            if (granted.hpGain > 0) next.hp = healWithinMax(next.hp, granted.hpGain, full?.maxHp ?? next.maxHp);
                            if (granted.mpGain > 0) next.mp = healWithinMax(next.mp, granted.mpGain, full?.maxMp ?? next.maxMp);
                        }
                        updatedPlayer = next;
                        // I4 (2026-09 Wave 3): 하드코딩 한국어 → MSG 단일 원천 (출력 문구는 동일).
                        const statLabels = MSG.CHAIN_REWARD_STAT_LABEL;
                        const parts = (['atk', 'def', 'hp', 'mp'] as const)
                            .filter((key) => rwd[key])
                            .map((key) => `${statLabels[key]} +${rwd[key]}`)
                            .join(' · ');
                        addLog('success', MSG.CHAIN_REWARD_STAT_BONUS(parts));
                    }
                }
                dispatch({ type: AT.SET_PLAYER, payload: updatedPlayer });
                if (relicReplaceOffer) dispatch({ type: AT.SET_PENDING_RELICS, payload: [relicReplaceOffer] });
                if (outcome.type === 'chain_advance') {
                    const nextStep = (chainStep ?? 0) + 1;
                    dispatch({ type: AT.UPDATE_EVENT_CHAIN, payload: { chainId, step: nextStep } });
                }
                if (outcome.type === 'chain_advance_fail') {
                    dispatch({ type: AT.UPDATE_EVENT_CHAIN, payload: { chainId, step: 'failed' } });
                }
                dispatch({ type: AT.SET_EVENT, payload: null });
                dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
                return;
            }

            // 일반 이벤트 outcome 처리
            let resultText = '';
            if (selectedOutcome) {
                // 2026-10 Wave 62 (원장 §61.4 C16): 결과 문구의 "골드 +N"은 실제로 받는 금액('빈손의 시작'이면 절반)으로 적는다.
                const nominalGold = Number(selectedOutcome.gold) || 0;
                const paidGold = getGoldIncome(updatedPlayer, nominalGold);
                if (selectedOutcome.gold) updatedPlayer = grantGold(updatedPlayer, selectedOutcome.gold);
                if (selectedOutcome.exp) {
                    const expResult = CombatEngine.applyExpGain(
                        updatedPlayer,
                        scaleProgressionExpReward(updatedPlayer, selectedOutcome.exp),
                    );
                    updatedPlayer = expResult.updatedPlayer;
                    expResult.logs.forEach((log: { type: string; text: string }) => addLog(log.type, log.text));
                    if (expResult.visualEffect) dispatch({ type: AT.SET_VISUAL_EFFECT, payload: expResult.visualEffect });
                }
                // 2026-10 U5: 회복은 `healWithinMax`(실효 최대치에서 멈추고 생명을 줄이지 않는다)로 올리고, 실제로 오른 양을
                //   결과 문구에 쓴다 — 모닥불 휴식 · 폴백 "(+50HP +30MP)"가 상한에 걸려도 적힌 양을 그대로 찍던 결함.
                const recovered = { hp: 0, mp: 0 };
                if (selectedOutcome.hp) {
                    const before = Number(updatedPlayer.hp) || 0;
                    const nextHp = selectedOutcome.hp > 0
                        ? healWithinMax(before, selectedOutcome.hp, fullStats.maxHp)
                        : Math.max(1, Math.min(fullStats.maxHp, before + selectedOutcome.hp));
                    recovered.hp = Math.max(0, nextHp - before);
                    updatedPlayer = { ...updatedPlayer, hp: nextHp };
                }
                if (selectedOutcome.mp) {
                    const before = Number(updatedPlayer.mp) || 0;
                    const nextMp = selectedOutcome.mp > 0
                        ? healWithinMax(before, selectedOutcome.mp, fullStats.maxMp)
                        : Math.max(0, Math.min(fullStats.maxMp, before + selectedOutcome.mp));
                    recovered.mp = Math.max(0, nextMp - before);
                    updatedPlayer = { ...updatedPlayer, mp: nextMp };
                }
                if (selectedOutcome.item) updatedPlayer = addItemByName(updatedPlayer, selectedOutcome.item);
                if (selectedOutcome.rest) updatedPlayer = incrementStat(updatedPlayer, 'rests');
                // 캠프파이어 "단련" 등 — 다음 전투용 tempBuff 부여 (combatItem 물약과 동일 패턴).
                //   turn-based라 전투 전까지 유지되며 다음 전투에서 소모된다.
                //   2026-09 Wave 3 I1: 이벤트 outcome이 보내는 { atkMult/defMult/turns } 배율
                //   스키마도 같은 tempBuff로 환산한다(캠프파이어의 { atk, def, turn, name }는 불변).
                let buffNotice: string | null = null;
                if (selectedOutcome.buff) {
                    const buffResult = applyOutcomeBuff(updatedPlayer, selectedOutcome.buff, addLog);
                    updatedPlayer = buffResult.player;
                    buffNotice = buffResult.notice;
                }
                // 상태이상 — 기상 이변(exploreFlow)과 동일하게 id 문자열만 중복 없이 누적한다.
                if (selectedOutcome.status) {
                    updatedPlayer = applyOutcomeStatus(updatedPlayer, selectedOutcome.status, addLog, rng);
                }
                resultText = reportPaidGold(
                    reportActualRecovery(
                        formatEventText(selectedOutcome.log || MSG.EVENT_RESULT_DEFAULT),
                        selectedOutcome,
                        recovered,
                    ),
                    [{ nominal: nominalGold, paid: paidGold }],
                );
                addLog('event', resultText);
                // Wave 62 C6: 더 센 강화가 남아 이번 강화(모닥불 단련 · 사건 강화)가 들어가지 않았으면 결과 줄 뒤에 알린다.
                if (buffNotice) addLog('info', buffNotice);
            } else if (roll > 0.4) {
                const rewardGold = player.level! * 50;
                updatedPlayer = grantGold(updatedPlayer, rewardGold);
                // 2026-10 Wave 62 (원장 §61.4 C16): 로그는 실제로 받은 금액을 적는다('빈손의 시작'이면 절반).
                resultText = MSG.EVENT_SUCCESS_GOLD(getGoldIncome(player, rewardGold));
                addLog('success', resultText);
            } else {
                const dmg = Math.floor(Math.max(1, updatedPlayer.maxHp!) * 0.1);
                updatedPlayer = { ...updatedPlayer, hp: Math.max(1, updatedPlayer.hp! - dmg) };
                resultText = MSG.EVENT_FAIL_DAMAGE(dmg);
                addLog('error', resultText);
            }

            const levelQuestSync = CombatEngine.updateQuestProgress(updatedPlayer, '');
            updatedPlayer = { ...updatedPlayer, quests: levelQuestSync.updatedQuests };

            // cycle 439: history record timestamp 출력 dead 제거 — aiEventUtils
            //   summarizeHistory / getRecentEventSet은 event / choice / outcome만 read.
            //   timestamp 필드 어디로도 흐르지 않는 dead (cycle 333-356 시리즈 회귀).
            const newHistory = [
                ...(updatedPlayer.history || []),
                { event: currentEvent.desc, choice: currentEvent.choices?.[idx], outcome: resultText }
            ].slice(-50);
            updatedPlayer = { ...updatedPlayer, history: newHistory };

            dispatch({ type: AT.SET_PLAYER, payload: updatedPlayer });
            emitUnlockedTitles(updatedPlayer);
            dispatch({ type: AT.SET_EVENT, payload: null });

            // 2026-09 Wave 3 I1: 유물 선택지를 먼저 큐잉하고 전투는 맨 마지막에 연다.
            //   순서를 뒤집으면 전투 전이가 나머지 보상 dispatch를 삼킨다.
            if (selectedOutcome?.relic) {
                queueOutcomeRelics(updatedPlayer, selectedOutcome.relic, {
                    dispatch, addLog, rng, buildId: fullStats?.buildProfile?.primary?.id,
                });
            }

            if (selectedOutcome?.elite) {
                startEliteEncounter(updatedPlayer, { dispatch, addLog, getFullStats, rng });
                return;
            }

            dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        },
    };
};

/**
 * 이벤트 outcome 버프 → tempBuff 환산 (2026-09 Wave 3 I1).
 * - 신규 배율 스키마 { atkMult?, defMult?, turns }: aiEventUtils가 BALANCE 상한으로 잘라 보낸다.
 * - 기존 캠프파이어 스키마 { atk, def, turn, name }: 그대로 spread (동작 불변).
 */
// Wave 62 C6: 두 스키마 모두 강화 칸 규칙(`applyTempBuffRule` — 더 센 쪽 유지)을 거친다. 밀린 강화의 안내(`notice`)는
//   호출부가 결과 줄 뒤에 남긴다.
const applyOutcomeBuff = (player: Player, buff: OutcomeBuff, addLog: AddLog): { player: Player; notice: string | null } => {
    const isMultSchema = buff.atkMult !== undefined || buff.defMult !== undefined || buff.turns !== undefined;
    if (!isMultSchema) {
        const incoming = { atk: 0, def: 0, turn: 0, name: null, ...buff };
        const result = applyTempBuffRule(player, incoming, incoming.name || MSG.EVENT_BUFF_NAME);
        return { player: result.player, notice: result.notice };
    }
    const atk = Math.max(0, (Number(buff.atkMult) || 1) - 1);
    const def = Math.max(0, (Number(buff.defMult) || 1) - 1);
    const turn = Math.max(0, Number(buff.turns) || 0);
    if (turn <= 0 || (atk <= 0 && def <= 0)) return { player, notice: null };
    const result = applyTempBuffRule(player, { atk, def, turn, name: MSG.EVENT_BUFF_NAME }, MSG.EVENT_BUFF_NAME);
    if (result.applied) addLog('success', MSG.EVENT_BUFF_APPLIED(Math.round(atk * 100), Math.round(def * 100), turn));
    return { player: result.player, notice: result.notice };
};

/**
 * 이벤트 outcome 상태이상 적용 (2026-09 Wave 3 I1).
 * exploreFlow의 기상 이변 경로와 같은 표현(문자열 id 중복 없는 누적)을 쓴다.
 * 화이트리스트는 aiEventUtils에서 이미 통과했지만, dispatch 직전에 한 번 더 확인한다.
 */
/** BALANCE.EVENT_STATUS_IDS(= StatusId 화이트리스트) 통과 여부를 타입으로 옮긴다. */
const isEventStatusId = (value: string): value is StatusId => BALANCE.EVENT_STATUS_IDS.some((id) => id === value);

const applyOutcomeStatus = (player: Player, status: OutcomeStatus, addLog: AddLog, rng: () => number): Player => {
    const id = String(status?.id || '');
    if (!isEventStatusId(id)) return player;
    // 2026-10 Wave 56: 고대의 봉인 "적 · 사건이 거는 상태 이상을 40% 확률로 막음" — 사건 결과도 막는다(이전에는 적 강타 ·
    //   보스 페이즈만). 유물이 없으면 난수를 쓰지 않는다.
    const resistRelic = (player.relics || []).find((r) => r.effect === 'status_resist');
    if (resistRelic && rng() < (resistRelic.val || 0)) {
        addLog('success', MSG.ANCIENT_SEAL_RESIST);
        return player;
    }
    const turns = Math.max(1, Number(status?.turns) || 1);
    addLog('warning', MSG.EVENT_STATUS_APPLIED(id, turns));
    // H1 연동: 전투 중 tickPlayerStatusDurations가 읽는 statusTurns에 지속 턴을 기록한다.
    //   이미 같은 상태가 더 길게 남아 있으면 줄이지 않는다(중첩 부여는 연장만 한다).
    const prevTurns = (player.statusTurns || {}) as Record<string, number>;
    const statusTurns = { ...prevTurns, [id]: Math.max(prevTurns[id] || 0, turns) };
    return { ...player, status: [...new Set([...(player.status || []), id])], statusTurns };
};

/**
 * 이벤트 outcome 유물 선택지 큐잉 (2026-09 Wave 3 I1).
 * 체인 보상(위 handleEventChoice)과 같은 pickWeightedRelics(available, n, { owned, rng }) 경로를 그대로 쓴다.
 * Wave 62 C4: 보유 한도에서도 조용히 건너뛰지 않는다 — 미리보기가 "유물 선택지가 열림"을 약속했다. 선택 화면이
 *   교체 · 넘기기를 보이고(체인 · 보스 보상과 같은 흐름) 유물 수는 상한을 넘지 않는다.
 */
const queueOutcomeRelics = (
    player: Player,
    relic: OutcomeRelic,
    { dispatch, addLog, rng, buildId }: Pick<GameActionDeps, 'dispatch' | 'addLog'> & {
        rng: () => number;
        buildId?: string;
    },
) => {
    const ownedRelics = player.relics || [];
    const unlocks = getPrestigeUnlocks(player.meta?.prestigeRank);
    const atCapacity = ownedRelics.length >= unlocks.maxRelics;
    // 2026-10 Wave 58: 계승 2단계 "유물 선택지 4개"는 이벤트가 여는 유물 선택에도 적용된다 — 탐험 발견 · 보스 · 심연
    //   마일스톤만 4개이고 이벤트는 1 ~ 2개 그대로였다. 그 아래 단계에서는 이벤트가 정한 수를 쓴다.
    const eventCount = Math.max(1, Math.min(BALANCE.EVENT_RELIC_MAX_COUNT, Number(relic?.count) || 1));
    const count = unlocks.relicChoices > BALANCE.RELIC_CHOICE_BASE ? unlocks.relicChoices : eventCount;
    const available = RELICS.filter((r) => !ownedRelics.some((pr) => pr.id === r.id));
    if (available.length === 0) return;
    // Wave 4 O2: 이벤트 outcome 유물 3택도 체인 보상과 같은 빌드 공명 규칙을 쓴다.
    const candidates = pickWeightedRelics(available, count, {
        owned: ownedRelics, rng, buildId, replacing: atCapacity ? ownedRelics : undefined,
    });
    if (candidates.length === 0) return;
    dispatch({ type: AT.SET_PENDING_RELICS, payload: candidates });
    addLog('event', atCapacity ? MSG.EVENT_RELIC_REPLACE_OFFER(candidates.length) : MSG.EVENT_RELIC_CHOICE(candidates.length));
};

/**
 * 정예 조우 스탯 — 정찰 "정예의 흔적" 카드와 동일한 산출(신규 스폰 로직 없음).
 * 확정 유물 보상(scoutGuaranteedRelic)은 "골라서 들어간" 정찰 카드에만 붙인다.
 */
/** Wave 88 · 111: 나타난 보스 · 정예의 가장 센 한 방(실제 엔진 · 고정 난수 — 게임 난수를 쓰지 않는다). */
const logAppearThreat = (player: Player, enemy: Parameters<typeof getAppearThreatLine>[1], addLog: AddLog) => {
    const line = getAppearThreatLine(player, enemy);
    if (line) addLog('warning', line);
    // 2026-11 B5: 장 보스 규칙 — 이 전투에만 통하는 규칙을 말한다(권고 없음).
    const ruleLine = getAppearRuleLine(enemy);
    if (ruleLine) addLog('warning', ruleLine);
};

const buildEliteStats = (rawStats: SpawnedEnemyStats, baseName: string) => ({
    ...rawStats,
    name: rawStats.name?.startsWith(MSG.ELITE_ENEMY_PREFIX) ? rawStats.name : MSG.ELITE_ENEMY_NAME(baseName),
    baseName,
    isElite: true,
    hp: Math.floor(rawStats.hp * BALANCE.SCOUT_ELITE_HP_MULT),
    maxHp: Math.floor(rawStats.maxHp * BALANCE.SCOUT_ELITE_HP_MULT),
    atk: Math.floor(rawStats.atk * BALANCE.SCOUT_ELITE_HP_MULT),
});

/**
 * 이야기 전투(Wave 62 C19) — 체인 선택지의 `combat`(데이터가 정한 종 · 이름 · 시작 로그)으로 실제 전투를 연다.
 * 정찰 "정예의 흔적"과 같은 파이프(spawnEnemy → 정예 배율 → applyBattleStartRelics → SET_ENEMY → GS.COMBAT)를 쓰고,
 * 종은 `storyMonster`로 고정한다(조우 추첨 · 무작위 접두어 없음). 적 인스턴스의 `chainCombat`이 출처를 들고 다니며
 * 승리 정산(`applyChainCombatVictory`)이 보상과 진행을 맡는다. 체인 진행은 여기서 바꾸지 않는다 — 지거나 물러나면
 * 단계가 그대로 남아 같은 자리를 탐험할 때 다시 마주친다(보상 소실 금지 · 한 번의 패배로 이야기를 닫지 않는다).
 */
const startChainCombat = (
    player: Player,
    spec: ChainCombatSpec,
    ref: ChainCombatRef,
    { dispatch, addLog, getFullStats, rng }: Pick<GameActionDeps, 'dispatch' | 'addLog' | 'getFullStats'> & {
        rng: () => number;
    },
) => {
    const mapData = DB.MAPS[player.loc!];
    if (!mapData || !DB.MONSTERS?.[spec.monster]) {
        addLog('error', MSG.EVENT_REWARD_UNAVAILABLE);
        return;
    }
    const { mStats: rawStats, baseName } = spawnEnemy(mapData, player, player.relics || [], { addLog }, {
        storyMonster: spec.monster,
        rng,
    });
    if (rawStats === null || baseName === null) {
        addLog('error', MSG.EVENT_REWARD_UNAVAILABLE);
        return;
    }
    const mStats = { ...buildEliteStats(rawStats, baseName), name: spec.enemyName, chainCombat: ref };
    const fullStats = getFullStats();
    dispatch({ type: AT.SET_EVENT, payload: null });
    dispatch({
        type: AT.SET_PLAYER,
        payload: (p: Player) => applyBattleStartRelics(p, p.relics || [], fullStats, { addLog, rng }),
    });
    dispatch({ type: AT.SET_ENEMY, payload: mStats });
    dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
    addLog('event', spec.intro);
    addLog('info', MSG.CHAIN_COMBAT_RETRY_NOTICE);
    addLog('combat', MSG.ENEMY_APPEAR(mStats.name));
    logAppearThreat(player, mStats, addLog);
};

/**
 * 이벤트 outcome의 정예 조우 (2026-09 Wave 3 I1).
 * 정찰 elite 카드 / 보스 게이지 도전과 동일한 파이프(spawnEnemy → applyBattleStartRelics →
 * SET_ENEMY → GS.COMBAT)를 재사용한다. 탐험 카운터는 이벤트가 열릴 때 이미 커밋됐으므로
 * commitExploreOutcome은 호출하지 않는다(중복 누적 방지).
 */
const startEliteEncounter = (
    player: Player,
    { dispatch, addLog, getFullStats, rng }: Pick<GameActionDeps, 'dispatch' | 'addLog' | 'getFullStats'> & {
        rng: () => number;
    },
) => {
    const mapData = DB.MAPS[player.loc!];
    if (!mapData) {
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        return;
    }
    const { mStats: rawStats, baseName } = spawnEnemy(mapData, player, player.relics || [], { addLog }, { rng });
    // 2026-09 Wave 16 H1: 몬스터 테이블이 빈 지역에서는 기습할 적도 없다.
    if (rawStats === null || baseName === null) {
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        addLog('info', MSG.EXPLORE_QUIET);
        return;
    }
    const fullStats = getFullStats();
    dispatch({
        type: AT.SET_PLAYER,
        payload: (p: Player) => applyBattleStartRelics(p, p.relics || [], fullStats, { addLog, rng }),
    });
    const mStats = buildEliteStats(rawStats, baseName);
    dispatch({ type: AT.SET_ENEMY, payload: mStats });
    dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
    addLog('warning', MSG.EVENT_ELITE_AMBUSH);
    addLog('combat', MSG.ENEMY_APPEAR(mStats.name));
    logAppearThreat(player, mStats, addLog);
};

/**
 * 스카우팅 카드 선택 처리 — 카드 4종(combat/anomaly/unknown/elite)을 같은 탐험 턴 안에서
 * 즉시 해소한다. 기존 파이프 함수들(exploreUtils.spawnEnemy / exploreFlow의 rollExplorationEvent/
 * applyBattleStartRelics/runQuietRollAndCombat)을 재호출/재배치하는 방식 — 신규 스폰
 * 로직을 만들지 않는다.
 */
const handleScoutChoice = (idx: number, currentEvent: GameState['currentEvent'], deps: GameActionDepsWithRng) => {
    const { player, dispatch, addLog, getFullStats, rng = Math.random } = deps;
    const outcome = eventOutcomes(currentEvent).find((o) => o.choiceIndex === idx) || null;
    if (!outcome) {
        dispatch({ type: AT.SET_EVENT, payload: null });
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        return;
    }

    addLog('event', outcome.log || '');
    const mapData = DB.MAPS[player.loc!];
    const playerRelics = player.relics || [];

    // 이벤트 패널을 닫고(현재 스카우팅 카드) 아래 분기에서 필요한 다음 상태를 dispatch한다.
    dispatch({ type: AT.SET_EVENT, payload: null });

    // Scout 카드가 열린 시점에 exploreActions.ts가 이미 shared settlement를 완료한다.
    // 선택 해소는 branch effect만 적용하고, 전투 시작 유물 transform만 reducer에 전달한다.
    const dispatchScoutPlayerTransform = (transformPlayer: ((p: Player) => Player) | null) => {
        if (typeof transformPlayer !== 'function') return;
        dispatch({ type: AT.SET_PLAYER, payload: transformPlayer });
    };

    if (outcome.scoutEffect === 'combat' || outcome.scoutEffect === 'elite') {
        const { mStats: rawStats, baseName } = spawnEnemy(
            mapData,
            player,
            playerRelics,
            { addLog },
            { rng },
        );
        // 2026-09 Wave 16 H1: 빈 몬스터 테이블에서는 정찰 카드도 전투를 만들지 않는다.
        if (rawStats === null || baseName === null) {
            dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            addLog('info', MSG.EXPLORE_QUIET);
            return;
        }
        const isEliteCard = outcome.scoutEffect === 'elite';
        const mStats = isEliteCard
            ? { ...buildEliteStats(rawStats, baseName), scoutGuaranteedRelic: true }
            : { ...rawStats, scoutRewardBonus: outcome.rewardBonus ?? BALANCE.SCOUT_COMBAT_REWARD_BONUS };

        const fullStats = getFullStats();
        dispatchScoutPlayerTransform((nextPlayer: Player) => applyBattleStartRelics(
            nextPlayer,
            nextPlayer.relics || [],
            fullStats,
            { addLog, rng },
        ));
        dispatch({ type: AT.SET_ENEMY, payload: mStats });
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
        addLog('combat', MSG.ENEMY_APPEAR(mStats.name));
        logAppearThreat(player, mStats, addLog);
        slashOnMeeting(player, dispatch); // 숲 조각: 정예 카드의 적은 리듀서가 베지 않는다
        return;
    }

    if (outcome.scoutEffect === 'anomaly') {
        // 관대함 하향 (2026-07 밸런스 감사): "이상 신호"는 전투를 확정 회피하고 quiet 롤만
        //   굴리는 사실상 "안전 버튼"이었다. anomaly(부정 효과) 확률에만 ×1.5를 가중해
        //   위험을 소폭 되돌린다 — 유물/이벤트 확률은 그대로.
        const quietResult = rollExplorationEvent(player, mapData, playerRelics, {
            dispatch,
            addLog,
            getFullStats,
            anomalyMult: BALANCE.SCOUT_SIGNAL_ANOMALY_MULT,
            rng,
        });
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        if (quietResult === 'nothing') addLog('info', MSG.EXPLORE_QUIET);
        return;
    }

    // 'unknown' — 짙은 안개: 기존 explore() 롤(quiet 롤 → 유물 보장 → 전투)로 그대로 위임.
    // 같은 탐험 턴 안에서 결과가 나와야 하므로 runQuietRollAndCombat을 즉시 재호출 —
    // "무슨 일이 일어날지 모른다"는 컨셉대로 신규 로직 없이 원래 파이프를 탄다. AI 서사
    // 이벤트 단계는 건너뛴다(이미 스카우팅 카드로 결정 지점을 소비했으므로 즉시 해소 우선).
    // skipBossGaugeAdvance: 이 explore() 턴의 게이지는 스카우팅 카드가 처음 뜬 시점에
    // 이미 1회 누적됐으므로(exploreActions.ts) 여기서 재호출 시 중복 누적 방지.
    const { addStoryLog } = deps;
    const applyScoutTransformOnly: CommitExploreOutcome = (_outcome, transformPlayer) => {
        dispatchScoutPlayerTransform(transformPlayer);
    };
    dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
    runQuietRollAndCombat(player, mapData, {
        dispatch,
        addLog,
        addStoryLog,
        getFullStats,
        commitExploreOutcome: applyScoutTransformOnly,
        skipBossGaugeAdvance: true,
        rng,
    });
};

/**
 * 원정 보스 접근 게이지 만충 카드("도전 vs 회피") 선택 처리.
 * - 도전: exploreUtils.spawnEnemy를 forceAreaBoss:true로 재호출해 구역 보스를 결정론적으로
 *   스폰(기존 15% 랜덤 스폰과 동일한 스탯 산출 경로 재사용, 신규 스폰 로직 없음) + 게이지 리셋.
 * - 회피(Wave 62 C5, "회피 — 흔적을 피해 계속 나아간다"를 설명대로): 게이지는 만충 그대로 두고, 그 지역을
 *   `BALANCE.BOSS_GAUGE_EVADE_EXPLORES`번 더 탐험하는 동안 카드를 띄우지 않는다(`markBossGaugeEvaded`). 이번 탐험은
 *   정찰 "짙은 안개"처럼 남은 롤(quiet 롤 → 유물 → 전투)로 바로 이어진다 — 이전에는 아무 일 없이 끝나고 다음 탐험마다
 *   같은 카드가 떠서 그 지역의 사냥 · 임무가 보스를 잡기 전까지 막혔다. AI 사건 · 정찰 카드는 다시 굴리지 않는다
 *   (이번 탐험의 결정 지점은 이미 이 카드가 썼다).
 */
/**
 * 다른 차원의 묘비 선택 처리(2026-10 Wave 70, 소유자 결정 "망령과 실제 전투").
 *  - 침공: 지금 지역의 일반 몬스터 종 하나(보스 종 제외)로 정예급 망령을 만들어 실제 전투를 연다 — 정찰 "정예의 흔적"과
 *    같은 파이프(spawnEnemy → 정예 배율 → applyBattleStartRelics → SET_ENEMY → GS.COMBAT). 이름은 묘비 주인의 망령이고,
 *    적 인스턴스의 `dimensionGrave`가 출처를 들고 다니며 승리 정산(`applyDimensionGraveVictory`)이 유품을 준다.
 *    지거나 물러나면 유품은 없다(그날 그 묘비는 이미 만났다).
 *  - 기도: 실효 최대 생명의 `BALANCE.DIMENSION_GRAVE_PRAYER_HEAL_RATIO`만큼 회복(모자란 만큼까지).
 *  - 지나침: 아무 일도 없다.
 * 탐험 정산(탐험 수 · 만난 기록)은 카드가 열릴 때 이미 끝났다.
 */
const handleDimensionGraveChoice = (idx: number, currentEvent: GameState['currentEvent'], deps: GameActionDepsWithRng) => {
    const { player, dispatch, addLog, getFullStats, rng } = deps;
    const grave = currentEvent?.dimensionGrave;
    const outcome = eventOutcomes(currentEvent).find((o) => o.choiceIndex === idx) || null;
    if (!outcome?.graveEffect) return;
    dispatch({ type: AT.SET_EVENT, payload: null });
    const closeToIdle = () => dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
    if (!grave || outcome.graveEffect === 'leave') {
        addLog('info', MSG.DIMENSION_GRAVE_LEAVE_LOG);
        closeToIdle();
        return;
    }
    if (outcome.graveEffect === 'pray') {
        const heal = getDimensionGravePrayerHeal(player);
        if (heal > 0) {
            dispatch({
                type: AT.SET_PLAYER,
                payload: (p: Player) => ({ ...p, hp: healWithinMax(p.hp, getDimensionGravePrayerHeal(p), getEffectiveMaxHp(p)) }),
            });
        }
        addLog('success', MSG.DIMENSION_GRAVE_PRAY_LOG(grave.playerName, heal));
        closeToIdle();
        return;
    }

    const mapData = DB.MAPS[player.loc!];
    const species = mapData
        ? (mapData.monsters || []).filter((name) => Boolean(DB.MONSTERS?.[name]) && !isEncounterBoss(name, mapData))
        : [];
    if (!mapData || species.length === 0) {
        closeToIdle();
        addLog('info', MSG.EXPLORE_QUIET);
        return;
    }
    const storyMonster = species[Math.min(species.length - 1, Math.floor(rng() * species.length))];
    const { mStats: rawStats, baseName } = spawnEnemy(mapData, player, player.relics || [], { addLog }, { storyMonster, rng });
    if (rawStats === null || baseName === null) {
        closeToIdle();
        addLog('info', MSG.EXPLORE_QUIET);
        return;
    }
    const mStats = { ...buildEliteStats(rawStats, baseName), name: MSG.DIMENSION_GRAVE_SHADE_NAME(grave.playerName), dimensionGrave: grave };
    const fullStats = getFullStats();
    dispatch({
        type: AT.SET_PLAYER,
        payload: (p: Player) => applyBattleStartRelics(p, p.relics || [], fullStats, { addLog, rng }),
    });
    dispatch({ type: AT.SET_ENEMY, payload: mStats });
    dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
    addLog('event', MSG.DIMENSION_GRAVE_INVADE_LOG(grave.playerName));
    addLog('combat', MSG.ENEMY_APPEAR(mStats.name));
    logAppearThreat(player, mStats, addLog);
};

const handleBossGaugeChoice = (idx: number, currentEvent: GameState['currentEvent'], deps: GameActionDepsWithRng) => {
    const { player, dispatch, addLog, getFullStats, rng = Math.random } = deps;
    const outcome = eventOutcomes(currentEvent).find((o) => o.choiceIndex === idx) || null;
    dispatch({ type: AT.SET_EVENT, payload: null });

    if (!outcome) {
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        return;
    }

    addLog('event', outcome.log || '');

    if (outcome.gaugeEffect === 'avoid') {
        // 오버월드 3단계: 지도의 보스 문이 연 카드는 탐험이 아니다 — 물러나면 문 앞으로 돌아갈 뿐이다(회피 기록 · 이어지는
        //   탐험 롤 없음, 문은 남는다).
        if (currentEvent?.fromFieldDoor) {
            dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
            return;
        }
        const loc = player.loc || '';
        dispatch({
            type: AT.SET_PLAYER,
            payload: (p: Player) => ({ ...p, stats: markBossGaugeEvaded(p, loc) }),
        });
        addLog('info', MSG.BOSS_GAUGE_AVOID_SUPPRESSED(BALANCE.BOSS_GAUGE_EVADE_EXPLORES));
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        const mapData = DB.MAPS[loc];
        if (!mapData) return;
        // 이번 탐험의 정산(탐험 수 · 게이지)은 카드가 열릴 때 끝났다 — 이어지는 롤은 전투 시작 유물 변환만 적용한다.
        const applyTransformOnly: CommitExploreOutcome = (_outcome, transformPlayer) => {
            if (typeof transformPlayer === 'function') dispatch({ type: AT.SET_PLAYER, payload: transformPlayer });
        };
        runQuietRollAndCombat(player, mapData, {
            dispatch,
            addLog,
            addStoryLog: deps.addStoryLog,
            getFullStats,
            commitExploreOutcome: applyTransformOnly,
            skipBossGaugeAdvance: true,
            rng,
        });
        return;
    }

    // 도전 — 게이지 리셋 + 구역 보스 결정론적 스폰.
    const mapData = DB.MAPS[player.loc!];
    const playerRelics = player.relics || [];
    const { mStats } = spawnEnemy(
        mapData,
        player,
        playerRelics,
        { addLog },
        { forceAreaBoss: true, rng },
    );
    // 2026-09 Wave 16 H1: forceAreaBoss라 구역 보스 이름이 항상 잡히지만, 빈-풀 분기를
    //   타입에 드러낸 이상 침묵하지 않는다 — 보스가 없으면 전투를 시작하지 않는다.
    if (mStats === null) {
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        addLog('info', MSG.EXPLORE_QUIET);
        return;
    }

    const fullStats = getFullStats();
    dispatch({
        type: AT.SET_PLAYER,
        payload: (p: Player) => {
            const nextPlayer = { ...p, stats: resetBossGaugeAfterChallenge(p, p.loc!) };
            return applyBattleStartRelics(nextPlayer, nextPlayer.relics || [], fullStats, { addLog, rng });
        },
    });
    dispatch({ type: AT.SET_ENEMY, payload: mStats });
    dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
    addLog('combat', MSG.ENEMY_APPEAR(mStats.name));
    // Wave 88: 실제로 나온 구역 보스(접두어 포함)의 가장 센 한 방.
    logAppearThreat(player, mStats, addLog);
};
