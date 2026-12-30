import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { BALANCE } from '../data/constants';
import { DB } from '../data/db';
import { MSG } from '../data/messages';
import { GS } from '../reducers/gameStates';
import { isFieldMapRegion } from '../systems/fieldMapWalk';
import { getAltarOffer, isQuietClimbStep } from '../systems/fieldClimb';
import { getFieldNodeLayout } from '../systems/fieldNodeState';
import { generateFieldRoad, isFieldRoadActive } from '../systems/fieldRoad';
import { getRoadExitAt, openFieldRoad } from '../systems/fieldRoadExits';
import { getRoadEaseMs } from '../systems/fieldRoadMotion';
import { getCompanionRoadWork } from '../systems/companion';
import { isMealActive } from '../systems/townMeal';
import { hasFieldSpurs, isCacheTaken, withFieldSpurs } from '../systems/fieldSpur';
import { createTapDriver, type FieldWalkDriver } from '../systems/fieldWalkDrivers';
import { planFieldSweep, planNodeRouteTo } from '../systems/fieldNodeWalk';
import { isModalFocusScopeOpen } from '../platform/modalFocus';
import { getAutoExploreStep, isSwiftResult, type AutoExploreState } from '../utils/autoExplore';
import {
    getFieldAutoAvailability, getFieldAutoHeldText, getFieldAutoStopText, getFieldWalkStopText, isFieldAutoHold, isFieldAutoWalkUnlocked,
    type FieldAutoAvailability,
} from '../utils/fieldAuto';
import { getFieldWalkGate } from '../utils/fieldWalkGate';
import { isTrialPlayer } from '../utils/trialPlayer';
import type { FieldMapState, FieldSummitChoice } from '../types/fieldMap';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { FieldRoadLayout } from '../types/fieldRoad';
import type { Player } from '../types/index.js';
import type { AddLog } from './actionDeps';
import { useFieldTileWalk } from './useFieldTileWalk';
import { useMediumMoment } from './useMediumMoment';
import { MOMENT_HOLD_MS, getClimbKey, type MediumMoment } from '../utils/momentScale';

/**
 * 사냥 지역 지도(2026-12 노드 지도, 설계 docs/design/overhaul-2026-12/NODE_MAP_RULES.md §3 · §6)의 화면 쪽 배선. 걷기 · 상자 · 클리어는
 * 리듀서가 소유하고 이 훅은 (1) 지도 지역에 지도가 없으면 만들고 (2) 리듀서가 남긴 처리할 일(조우 · 출구 · 미믹 · 문)을 기존 액션으로
 * 넘기며 (3) 노드를 눌러 오르기 · 자동 탐험 · 자동 걷기(지도 전체, `planFieldSweep`) 걸음을 박자마다 부른다. 켜짐은 화면 상태다(세이브 봉투 밖 —
 * 리로드하면 멈춰 있다, 이어 가기는 횟수를 쓰지 않는다). 자동 걷기(하루 횟수 없음 · 첫 전직 뒤)의 조우는 연속 탐험(H1) 판정 그대로다.
 * 고르거나 싸울 차례가 오면 자동은 꺼지지 않고 기다렸다가 이어 걷는다(WILD_WALK_PLAN §2).
 * 길 지도(기본 켬)에서는 길로 그린 칸을 어디든 걷는다 — 노드 사이의 칸은 `useFieldTileWalk`가 화면 상태로 들고, 노드의 칸을 밟은 순간만 걸음이다.
 * 자동 걷기 · 자동 탐험도 길 지도에서는 다음 노드까지 한 칸씩(더 빠르게) 걷고, 밟은 순간 걸음을 보낸다 — 노드가 먼저 바뀌던 동안 주인공은 조우
 * 자리에 닿기도 전에 전투로 넘어갔다.
 */

type AutoMode = 'run' | 'walk';

export interface FieldMapActions {
    fieldEnter: () => unknown;
    /** 노드 지도의 한 걸음 — 밟을 수 있는 노드인지는 리듀서가 정한다 */
    fieldStepNode: (nodeId: number, auto?: boolean) => unknown;
    /** 노드 지도 꼭대기 마당의 고르기 — `seq`는 화면이 본 지도 순번 */
    fieldSummit: (seq: number, choice: FieldSummitChoice) => unknown;
    fieldStartAuto: () => unknown;
    /** 길동무가 연 샛길 끝의 것을 찾는다 */
    fieldOpenCache: (nodeId: number) => unknown;
    /** 물레 칸을 밟았다 */
    fieldTurnSluice: (seq: number) => unknown;
    /** 처리할 일을 넘긴다 — `auto`면 안전한 싸움을 지도 위에서 끝낸다 */
    processFieldPending: (auto?: boolean) => unknown;
    combat: (kind: string) => unknown;
    clearPostCombat?: () => void;
}

export interface UseFieldMapInput {
    state: AutoExploreState;
    actions: FieldMapActions;
    addLog?: AddLog;
    /** 판단을 기다리는 화면이 덮고 있다 — 자동이 기다리고 처리할 일을 미룬다. */
    blocked: boolean;
    /** 처치 박자 — 끝날 때까지 다음 걸음을 미룬다. */
    paused: boolean;
    timeScale: number;
    /** 복원 · 시련의 시작과 끝마다 오른다(`presentationEpoch`) — 그때 바뀐 레벨 · 유물은 순간이 아니다 */
    epoch: number;
    /** 시즌 이벤트 중인가 — 꼭대기 마당의 출구 잠금 문구가 리듀서의 출구 판정(`liveConfig.seasonEvent.active`)과 같아야 한다. */
    seasonActive: boolean;
    /** 꼭대기 마당에서 걸어 나가는 길을 잇는다(넓은 지도 화면) — 아니면 마당의 카드에서 고른다 */
    walkOut?: boolean;
}

/** 노드 지도의 화면 조작 — 노드를 눌러 오르고, 꼭대기에서 갈 곳을 고른다 */
export interface FieldNodeControl {
    field: FieldMapState;
    layout: FieldNodeLayout;
    /** 노드를 골랐다 — 바로 위 층이면 한 걸음, 멀면 그곳까지 한 걸음씩 오른다(길 지도에서는 길을 따라 걷는다). 지금 자리면 목표를 지운다. */
    walkTo: (nodeId: number) => void;
    /** 지금 오르는 목표 노드 — 없으면 null */
    target: number | null;
    /** 꼭대기 마당의 고르기 — 출구 · 열린 보스 문 · 다시 오르기(받을지는 리듀서가 정한다) */
    chooseSummit: (choice: FieldSummitChoice) => void;
    /** 시즌 이벤트 중인가 — 마당의 출구 잠금 문구가 리듀서의 출구 판정과 같아야 한다 */
    seasonActive: boolean;
    /** 2026-12 길 필드 시제품 — 숲길 모양(켠 플레이어의 시제품 지역만, 아니면 null). 표시만 한다. */
    road: FieldRoadLayout | null;
    /** 길 지도에서 주인공이 선 칸(노드 사이일 수 있다, 화면 상태) — 길 지도가 아니면 null */
    tile: number | null;
    /** 길 지도에서 이제부터 이것이 주인공을 몬다(누른 자리 · 조이스틱 · 방향키) — 노드의 칸을 밟으면 그 노드로 오른다. 고른 목표는 지운다. */
    drive: (driver: FieldWalkDriver) => void;
    /** 모는 것을 놓는다 — 다음 칸에서 선다 */
    release: (driver?: FieldWalkDriver) => void;
    /** 길 지도에서 한 칸 걷는 시간(자동 진행이면 더 빠르다) */
    stepMs: number;
    /** 지금 보일 중간 크기의 순간(레벨 · 축복 · 유물) — 화면이 주인공에게 다가간다. 없으면 null */
    moment: MediumMoment | null;
}

export interface FieldMapControl {
    /** 지금 지역이 지도 지역이고 그 지도가 있다 */
    active: boolean;
    /** 지도의 조작 — 지도가 없으면 null */
    node: FieldNodeControl | null;
    /** 지금 손으로 걸을 수 있다(대기 상태 · 처리할 일 없음 · 자동 탐험 꺼짐) */
    canWalk: boolean;
    /** 다른 것이 열렸다(대기 상태가 아님 · 덮은 화면 · 자동 진행) — 누르고 있던 입력은 무효다 */
    interrupted: boolean;
    auto: FieldAutoAvailability & { running: boolean; canStart: boolean };
    startAuto: () => void;
    stopAuto: () => void;
    /** 자동 걷기(오버월드 3단계) — 첫 전직 뒤 · 하루 횟수 없음 */
    autoWalk: { unlocked: boolean; running: boolean; canStart: boolean };
    startAutoWalk: () => void;
    stopAutoWalk: () => void;
}

export function useFieldMap({ state, actions, addLog, blocked, paused, timeScale, epoch, seasonActive, walkOut = false }: UseFieldMapInput): FieldMapControl {
    const { gameState, player, postCombatResult, pendingRelics, currentEvent } = state;
    const loc = player?.loc || '';
    const mapData = loc ? DB.MAPS[loc] : null;
    const inRegion = isFieldMapRegion(loc, mapData);
    const regionField = inRegion && player?.fieldMap?.loc === loc ? player.fieldMap : null;
    const nodeLayout = useMemo(
        () => (regionField && mapData ? getFieldNodeLayout(regionField, mapData) : null),
        [regionField, mapData],
    );
    const roadActive = isFieldRoadActive(player, loc);
    // 막힌 샛길 — 함께 걷는 길동무가 여는 것은 걷는 칸이 된다(COMPANION_LOOP_SPEC §3)
    const spurs = roadActive && Boolean(player) && hasFieldSpurs(player as Player);
    const roadWork = spurs ? getCompanionRoadWork(player) : null;
    // 길손의 주먹밥 — 길동무가 없어도 막힌 샛길이 열린다(LIVING_LOOP_SPEC §6)
    const freed = spurs && isMealActive(player, 'riceball');
    const road = useMemo(() => {
        if (!roadActive || !nodeLayout) return null;
        const plain = generateFieldRoad(nodeLayout);
        const generated = spurs ? withFieldSpurs(plain, nodeLayout, roadWork, regionField ?? undefined, freed) : plain;
        return walkOut ? openFieldRoad(generated, nodeLayout) : generated;
    }, [roadActive, nodeLayout, walkOut, spurs, roadWork, freed, regionField]);

    const stateRef = useRef(state);
    const actionsRef = useRef(actions);
    useEffect(() => {
        stateRef.current = state;
        actionsRef.current = actions;
    });

    // (1) 지도 지역인데 지도가 없다(이전 세이브 · 새 여정의 시작 지역) — 대기 상태에서 만든다.
    useEffect(() => {
        if (inRegion && !regionField && gameState === GS.IDLE) actionsRef.current.fieldEnter();
    }, [inRegion, regionField, gameState]);

    // (2) 처리할 일 — 같은 일을 두 번 넘기지 않게 지도 순번 · 위치 · 종류로 표시한다(StrictMode의 두 번째 이펙트).
    const pending = regionField?.pending ?? null;
    // 숲 조각의 제단이 축복을 보이고 있다 — 고르거나 지나칠 때까지 걷지 않는다(리듀서도 걸음을 받지 않는다).
    const altarOpen = getAltarOffer(player) !== null;
    const pendingKey = pending && regionField ? `${regionField.seq}:${regionField.pos}:${pending.kind}` : null;

    // (3) 자동 탐험 · 자동 걷기 — 지역을 떠나거나 지도가 바뀌면(사망 · 새 지도) 켜짐이 풀린다. 자동 탐험은 그 지도의 `autoRun`과
    // 함께일 때만, 자동 걷기는 켠 지도(순번)에서만 켜져 있다.
    const [mode, setMode] = useState<AutoMode | null>(null);
    const [walkSeq, setWalkSeq] = useState<number | null>(null);
    const running = mode === 'run' && inRegion && Boolean(regionField?.autoRun);
    const walking = mode === 'walk' && inRegion && Boolean(regionField) && regionField?.seq === walkSeq;
    const looping = running || walking;
    const handledRef = useRef<string | null>(null);
    useEffect(() => {
        if (!pendingKey || blocked || paused || gameState !== GS.IDLE) return;
        if (handledRef.current === pendingKey) return;
        handledRef.current = pendingKey;
        void actionsRef.current.processFieldPending(looping);
    }, [pendingKey, blocked, paused, gameState, looping]);
    useEffect(() => {
        if (!pendingKey) handledRef.current = null;
    }, [pendingKey]);
    // 길 지도의 자동 진행이 걸어가는 다음 노드 — 밟거나 더 걸을 수 없으면 null
    const [autoGoal, setAutoGoal] = useState<number | null>(null);
    if (!looping && autoGoal !== null) setAutoGoal(null);
    // 방금 노드를 밟았다 — 처리할 일이 없으면 박자를 기다리지 않고 이어 걷는다
    const arrivedRef = useRef(false);
    const [tick, setTick] = useState(0);
    const busyRef = useRef(false);
    // 플레이어에게 넘긴 싸움 — 그 싸움 동안은 자동이 끼어들지 않고, 한 줄은 한 번만 남긴다
    const heldFightRef = useRef(false);
    // 그렇게 직접 싸운 결과 카드가 떠 있다 — 닫을 때까지 기다린다. 자동이 지도 위에서 끝낸 싸움의 카드는 잠깐 보이고 이어 걷는다.
    const ownResultRef = useRef(false);
    // 스스로 멈춘 이유는 `warn`이다 — 휴대폰 무대 아래에는 기록 줄이 없어(2026-12 V2) `system`으로만 남기면 눌러도 무반응으로 보인다.
    //   직접 멈춘 것은 방금 누른 단추가 답이라 기록에만 남긴다.
    const halt = useCallback((text: string | null, logType: 'warn' | 'system' = 'warn') => {
        setMode(null);
        if (text) addLog?.(logType, text);
    }, [addLog]);
    const stopText = useCallback((reason: Parameters<typeof getFieldAutoStopText>[0]) => (
        mode === 'walk' ? getFieldWalkStopText(reason, stateRef.current.player) : getFieldAutoStopText(reason, stateRef.current.player)
    ), [mode]);

    useEffect(() => {
        if (heldFightRef.current && gameState !== GS.COMBAT) ownResultRef.current = true;
        if (gameState !== GS.COMBAT || !looping) heldFightRef.current = false;
        if (gameState === GS.IDLE && !postCombatResult) ownResultRef.current = false;
        // 덮은 화면은 닫힐 때까지 기다린다
        if (!looping || paused || blocked || busyRef.current || autoGoal !== null || heldFightRef.current) return undefined;
        const walkMode = mode === 'walk';
        const reading = postCombatResult && !isSwiftResult(postCombatResult);
        const beat = (reading ? BALANCE.FIELD_AUTO_CARD_MS : walkMode ? BALANCE.FIELD_AUTO_WALK_STEP_MS : BALANCE.FIELD_AUTO_STEP_MS) * timeScale;
        const timer = window.setTimeout(() => {
            arrivedRef.current = false;
            const latest = stateRef.current;
            const step = getAutoExploreStep(latest, { requireJob: walkMode });
            if (step.kind === 'stop') {
                if (!isFieldAutoHold(step.reason)) halt(stopText(step.reason));
                else if (step.reason === 'decision_card' && !ownResultRef.current && !isModalFocusScopeOpen()) actionsRef.current.clearPostCombat?.();
                else if (latest.gameState === GS.COMBAT) {
                    heldFightRef.current = true;
                    addLog?.('warn', getFieldAutoHeldText(step.reason));
                }
                return;
            }
            // GameRoot가 모르는 대화상자(지난 소식 시트 · 나가기 확인)도 덮개다 — 닫힐 때까지 그 뒤에서 걷지 않는다.
            if (isModalFocusScopeOpen()) {
                setTick((value) => value + 1);
                return;
            }
            busyRef.current = true;
            const run = async () => {
                try {
                    if (step.kind === 'explore') {
                        if (latest.postCombatResult) {
                            actionsRef.current.clearPostCombat?.();
                            return;
                        }
                        const current = latest.player?.fieldMap;
                        const currentMap = latest.player?.loc ? DB.MAPS[latest.player.loc] : null;
                        if (!latest.player || !current || !currentMap || current.loc !== latest.player.loc) {
                            halt(stopText('mode'));
                            return;
                        }
                        if (current.pending) return; // 처리할 일 이펙트가 넘긴다
                        if (getAltarOffer(latest.player)) return; // 축복은 플레이어가 고른다 — 고르면 이어 걷는다
                        const nodeId = planFieldSweep(getFieldNodeLayout(current, currentMap), current);
                        if (nodeId === null) {
                            halt(walkMode ? getFieldWalkStopText('summit', latest.player) : MSG.FIELD_AUTO_DONE_NODE);
                            return;
                        }
                        if (road) setAutoGoal(nodeId);
                        else actionsRef.current.fieldStepNode(nodeId, !walkMode);
                    } else {
                        actionsRef.current.combat(step.kind);
                    }
                } catch {
                    halt(stopText('mode'));
                } finally {
                    busyRef.current = false;
                    setTick((value) => value + 1);
                }
            };
            void run();
        }, arrivedRef.current && !pending ? 0 : beat);
        return () => window.clearTimeout(timer);
    }, [looping, mode, paused, blocked, pending, road, autoGoal, tick, timeScale, halt, stopText, addLog, gameState, player, state.enemy, postCombatResult, pendingRelics, currentEvent, state.isAiThinking]);

    useEffect(() => {
        if (!looping || typeof document === 'undefined') return undefined;
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') halt(stopText('hidden'));
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, [looping, halt, stopText]);

    const { idle, canWalk, interrupted } = getFieldWalkGate(state, { hasMap: Boolean(regionField && nodeLayout), pending: Boolean(pending), looping, blocked: blocked || altarOpen });
    // 노드를 누르면 그곳까지 오른다 — 한 걸음은 `fieldStepNode(…, false)`(판정은 리듀서)이고, 다음 노드는 `planNodeRouteTo`다
    //   (가는 길의 상자는 밟지 않고 목표인 상자만 연다). 도착 · 길 없음 · 조우 · 자동 진행 · 대기 상태가 아님이면 목표를 지우고
    //   (렌더 중 상태 조정 — 다시 걷지 않는다), 대화상자(지난 소식 시트 · 나가기 확인)가 열리면 그 뒤에서 걷지 않는다.
    //   목표를 밟는 걸음을 보내면 목표를 지운다 — 리듀서가 그 걸음을 거부해도 다시 끌려가지 않는다.
    const [nodeTarget, setNodeTarget] = useState<number | null>(null);
    const nodeWalkTo = useCallback((nodeId: number) => {
        const current = stateRef.current.player?.fieldMap;
        if (!current || nodeId === current.pos) {
            setNodeTarget(null);
            return;
        }
        setNodeTarget(nodeId);
    }, []);
    const nodeStep = useMemo(() => (
        nodeTarget === null || !regionField || !nodeLayout ? null : planNodeRouteTo(nodeLayout, regionField.pos, nodeTarget, regionField.visited)
    ), [nodeTarget, regionField, nodeLayout]);
    const nodeCleared = nodeTarget !== null && (!nodeStep || nodeStep.kind === 'stop' || Boolean(pending) || altarOpen || looping || !idle);
    if (nodeCleared) setNodeTarget(null);
    const nodeFrom = regionField?.pos ?? null;
    const goal = nodeStep && nodeStep.kind === 'step' && !nodeCleared && canWalk ? nodeStep.nodeId : null;
    useEffect(() => {
        if (road || goal === null || nodeFrom === null) return undefined;
        const timer = window.setTimeout(() => {
            const covered = isModalFocusScopeOpen();
            if (covered || goal === nodeTarget) setNodeTarget(null);
            if (!covered) actionsRef.current.fieldStepNode(goal, false);
        }, BALANCE.FIELD_WALK_REPEAT_MS * timeScale);
        return () => window.clearTimeout(timer);
    }, [road, goal, timeScale, nodeFrom, nodeTarget]);
    // 길 지도 — 노드의 칸을 밟은 순간이 위와 같은 걸음이다(조우 · 상자는 그때다). 노드를 고르면 그곳까지 걷고, 손으로 몰면 길 칸 어디든 걷는다.
    const stepMs = (running ? BALANCE.FIELD_ROAD_AUTO_RUN_STEP_MS : walking ? BALANCE.FIELD_ROAD_AUTO_STEP_MS : BALANCE.FIELD_ROAD_STEP_MS) * timeScale;
    const pathIsEncounter = isTrialPlayer(player);
    const steps = canWalk || (looping && idle && !pending && !altarOpen && !blocked && !paused);
    const { tile, drive: driveTile, release, hold } = useFieldTileWalk({
        road,
        layout: nodeLayout,
        field: regionField,
        canWalk: steps,
        interrupted,
        stepMs,
        reducedMotion: useReducedMotion() === true,
        goal: !road ? null : looping ? autoGoal : goal,
        isQuiet: (nodeId) => Boolean(regionField && nodeLayout && isQuietClimbStep(player, regionField, nodeLayout, nodeId, { pathIsEncounter })),
        onArrive: (nodeId) => {
            setNodeTarget((current) => (current === nodeId ? null : current));
            arrivedRef.current = looping;
            setAutoGoal(null);
            actionsRef.current.fieldStepNode(nodeId, running);
        },
        onGoalLost: () => {
            setNodeTarget(null);
            setAutoGoal(null);
        },
    });
    // 레벨 · 축복 · 유물의 순간에는 걸음이 잠깐 멎는다 — 화면이 주인공에게 다가간다(`useMomentApproach`). 지도가 드러난 그 그림에서 다음 칸을 정하기
    // 전에 멎는다(걷기는 useEffect에서 다음 칸을 정한다).
    const moment = useMediumMoment({ player, epoch, climbKey: road && regionField ? getClimbKey(player) : null, clear: steps && !paused });
    const momentSerial = moment?.serial ?? null;
    useLayoutEffect(() => {
        if (momentSerial !== null) hold(MOMENT_HOLD_MS * timeScale);
    }, [momentSerial, hold, timeScale]);
    const walkTo = useCallback((nodeId: number) => {
        release();
        nodeWalkTo(nodeId);
    }, [release, nodeWalkTo]);
    const drive = useCallback((driver: FieldWalkDriver) => {
        setNodeTarget(null);
        driveTile(driver);
    }, [driveTile]);
    // 아무것도 대지 않고 놓는 것(주인공을 누름 · 마당의 고르기)은 '그만 걷기'다 — 노드 단추로 고른 목표도 지운다
    const letGo = useCallback((driver?: FieldWalkDriver) => {
        if (!driver) setNodeTarget(null);
        release(driver);
    }, [release]);
    const chooseSummit = useCallback((choice: FieldSummitChoice) => {
        const current = stateRef.current.player?.fieldMap;
        if (!current) return;
        actionsRef.current.fieldSummit(current.seq, choice);
    }, []);
    // 출구의 길 끝에 닿았다 — 그림이 다 닿은 뒤 떠난다(들어갈 수 없는 지역이면 리듀서가 까닭을 말하고 거부한다). 돌아서면 떠나지 않는다.
    const exitTo = getRoadExitAt(road, tile);
    useEffect(() => {
        if (exitTo === null || !canWalk) return undefined;
        const timer = window.setTimeout(() => {
            if (!isModalFocusScopeOpen()) chooseSummit({ kind: 'exit', to: exitTo });
        }, stepMs + getRoadEaseMs(stepMs));
        return () => window.clearTimeout(timer);
    }, [exitTo, canWalk, stepMs, chooseSummit]);

    // 길동무가 연 샛길 끝을 밟으면 거기 있는 것을 찾는다 — 자동 걷기 · 자동 탐험은 들르지 않고, 곁 노드에 서면 길동무가 다녀온다
    const openSpur = regionField && road?.spurs?.find(({ open, nodeId, cacheTile, walkOnly }) => (
        open && !isCacheTaken(regionField, nodeId)
        && (walkOnly ? tile === cacheTile : regionField.visited.includes(nodeId) && (looping ? regionField.pos === nodeId : tile === cacheTile))
    ));
    const cacheNode = openSpur ? openSpur.nodeId : null;
    useEffect(() => {
        if (cacheNode === null || !steps) return undefined;
        const timer = window.setTimeout(() => {
            if (!isModalFocusScopeOpen()) actionsRef.current.fieldOpenCache(cacheNode);
        }, looping ? 0 : stepMs + getRoadEaseMs(stepMs));
        return () => window.clearTimeout(timer);
    }, [cacheNode, steps, looping, stepMs]);

    // 물레 칸에 들어설 때마다 물길이 한 번 바뀐다(LAND_RULES_SPEC §2) — 그 위에 선 채 창을 열었다 닫아도 다시 돌지 않는다
    const onWheel = road?.land?.rule === 'flood' && road.land.device?.tile === tile;
    const wheelSeq = onWheel && regionField ? regionField.seq : null;
    const wheelTurnedRef = useRef(false);
    useEffect(() => {
        if (wheelSeq === null) wheelTurnedRef.current = false;
        if (wheelSeq === null || !steps || wheelTurnedRef.current) return undefined;
        const timer = window.setTimeout(() => {
            if (isModalFocusScopeOpen()) return;
            wheelTurnedRef.current = true;
            actionsRef.current.fieldTurnSluice(wheelSeq);
        }, stepMs + getRoadEaseMs(stepMs));
        return () => window.clearTimeout(timer);
    }, [wheelSeq, steps, stepMs]);

    // 하루 횟수의 날짜 — 렌더에서 시계를 읽지 않고 1분마다 다시 읽는다.
    const [clock, setClock] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setClock(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);
    const availability = getFieldAutoAvailability(player || {}, loc, regionField, nodeLayout, clock);
    const canStart = Boolean(regionField && nodeLayout && idle && !pending && !altarOpen && !looping && !blocked && availability.lock === null);
    const startAuto = useCallback(() => {
        const latestPlayer = stateRef.current.player;
        const current = latestPlayer?.fieldMap;
        const currentMap = latestPlayer?.loc ? DB.MAPS[latestPlayer.loc] : null;
        if (!latestPlayer || !current || !currentMap) return;
        const now = getFieldAutoAvailability(
            latestPlayer, latestPlayer.loc || '', current, getFieldNodeLayout(current, currentMap), Date.now(),
        );
        if (now.lock) return;
        if (now.resumable) {
            addLog?.('system', MSG.FIELD_AUTO_RESUMED);
        } else {
            actionsRef.current.fieldStartAuto();
        }
        setMode('run');
    }, [addLog]);
    const stopAuto = useCallback(() => {
        if (running) halt(getFieldAutoStopText('manual', stateRef.current.player), 'system');
    }, [running, halt]);

    const walkUnlocked = isFieldAutoWalkUnlocked(player);
    const canStartWalk = Boolean(regionField && nodeLayout && idle && !pending && !altarOpen && !looping && !blocked && walkUnlocked);
    const startAutoWalk = useCallback(() => {
        const latestPlayer = stateRef.current.player;
        const current = latestPlayer?.fieldMap;
        if (!latestPlayer || !current || current.loc !== latestPlayer.loc || !isFieldAutoWalkUnlocked(latestPlayer)) return;
        // 마당에서 걸어 내려와 있다 — 더 오를 곳은 없으니 마당으로 돌아가 고르기를 다시 연다
        const summit = road && nodeLayout?.nodes[current.pos]?.kind === 'summit' ? road.nodeTiles[current.pos] : null;
        if (road && nodeLayout && summit !== null && tile !== summit) {
            drive(createTapDriver(() => ({ road, layout: nodeLayout, visited: current.visited }), summit, () => undefined));
            return;
        }
        setWalkSeq(current.seq);
        setMode('walk');
    }, [road, nodeLayout, tile, drive]);
    const stopAutoWalk = useCallback(() => {
        if (walking) halt(getFieldWalkStopText('manual', stateRef.current.player), 'system');
    }, [walking, halt]);
    return {
        active: Boolean(regionField && nodeLayout),
        node: regionField && nodeLayout
            ? { field: regionField, layout: nodeLayout, walkTo, target: nodeTarget, chooseSummit, seasonActive, road, tile, drive, release: letGo, stepMs, moment }
            : null,
        canWalk,
        interrupted,
        auto: { ...availability, running, canStart },
        startAuto,
        stopAuto,
        autoWalk: { unlocked: walkUnlocked, running: walking, canStart: canStartWalk },
        startAutoWalk,
        stopAutoWalk,
    };
}
