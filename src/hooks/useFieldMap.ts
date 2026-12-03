import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BALANCE } from '../data/constants';
import { DB } from '../data/db';
import { MSG } from '../data/messages';
import { GS } from '../reducers/gameStates';
import { getFieldDoor } from '../systems/fieldDoor';
import { getFieldMapLayout, isFieldMapRegion, planFieldAutoStep } from '../systems/fieldMapWalk';
import { getFieldNodeLayout, isFieldNodeState, planFieldNodeAutoRunStep } from '../systems/fieldNodeState';
import { planNodeAutoClimb, planNodeRouteTo } from '../systems/fieldNodeWalk';
import { canRepeatFieldStep, planFieldTapStep, type FieldTapStep } from '../systems/fieldTapWalk';
import { isModalFocusScopeOpen } from '../platform/modalFocus';
import { getAutoExploreStep, type AutoExploreState } from '../utils/autoExplore';
import {
    getFieldAutoAvailability, getFieldAutoStopText, getFieldNodeWalkStopReason, getFieldWalkStopText, isFieldAutoWalkUnlocked,
    planPlayerFieldAutoWalk, type FieldAutoAvailability,
} from '../utils/fieldAuto';
import type { FieldDirection, FieldMapLayout, FieldMapState, FieldSummitChoice } from '../types/fieldMap';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { GameMap } from '../types/map';
import type { AddLog } from './actionDeps';

/**
 * 지역 지도 걷기의 화면 쪽 배선(설계 docs/OVERWORLD_WALK_DESIGN_2026-11.md §1 · §7 · §8). 걷기 · 상자 · 클리어는 리듀서가 소유하고
 * 이 훅은 (1) 지도 지역에 지도가 없으면 만들고 (2) 리듀서가 남긴 처리할 일(조우 · 출구 · 미믹)을 기존 액션으로 넘기며
 * (3) 자동 탐험 · 자동 걷기 걸음을 박자마다 부른다. 켜짐은 화면 상태다(세이브 봉투 밖 — 리로드하면 멈춰 있다, 이어 가기는 횟수를 쓰지 않는다).
 * 오버월드 3단계: 자동 걷기(하루 횟수 없음 · 첫 전직 뒤)는 같은 박자 고리를 쓰되 걸음은 `planPlayerFieldAutoWalk`(상자를 열지
 * 않고 그 옆에서 멈춘다), 조우는 연속 탐험(H1) 판정 그대로다. 보스 문 칸을 지도 화면이 그리도록 넘긴다.
 */

type AutoMode = 'run' | 'walk';

export interface FieldMapActions {
    fieldEnter: () => unknown;
    fieldStep: (direction: FieldDirection, auto?: boolean) => unknown;
    /** 노드 지도(2026-12)의 한 걸음 — 이어진 바로 위 층 노드 */
    fieldStepNode: (nodeId: number, auto?: boolean) => unknown;
    /** 노드 지도 꼭대기 마당의 고르기 — `seq`는 화면이 본 지도 순번 */
    fieldSummit: (seq: number, choice: FieldSummitChoice) => unknown;
    fieldStartAuto: () => unknown;
    processFieldPending: () => unknown;
    combat: (kind: string) => unknown;
    clearPostCombat?: () => void;
}

export interface UseFieldMapInput {
    state: AutoExploreState;
    actions: FieldMapActions;
    addLog?: AddLog;
    /** 판단을 기다리는 화면이 덮고 있다 — 자동 탐험이 멈추고 처리할 일을 미룬다. */
    blocked: boolean;
    /** 처치 박자 — 끝날 때까지 다음 걸음을 미룬다. */
    paused: boolean;
    timeScale: number;
    /** 시즌 이벤트 중인가 — 자동 걷기의 출구 목표가 리듀서의 출구 판정(`liveConfig.seasonEvent.active`)과 같아야 한다. */
    seasonActive: boolean;
}

/** 노드 지도(2026-12, 설계 NODE_MAP_RULES 작업 단위 4)의 화면 조작 — 노드를 눌러 오르고, 꼭대기에서 갈 곳을 고른다 */
export interface FieldNodeControl {
    field: FieldMapState;
    layout: FieldNodeLayout;
    /** 노드를 눌렀다 — 바로 위 층이면 한 걸음, 멀면 그곳까지 한 걸음씩 오른다. 지금 자리면 목표를 지운다. */
    walkTo: (nodeId: number) => void;
    /** 지금 오르는 목표 노드 — 없으면 null */
    target: number | null;
    /** 꼭대기 마당의 고르기 — 출구 · 열린 보스 문 · 다시 오르기(받을지는 리듀서가 정한다) */
    chooseSummit: (choice: FieldSummitChoice) => void;
    /** 시즌 이벤트 중인가 — 마당의 출구 잠금 문구가 리듀서의 출구 판정과 같아야 한다 */
    seasonActive: boolean;
}

export interface FieldMapControl {
    /** 지금 지역이 지도 지역이고 그 지도가 있다(칸 지도든 노드 지도든) */
    active: boolean;
    /** 칸 지도의 상태 · 모양 — 노드 지도면 null이고 `node`가 채워진다 */
    field: FieldMapState | null;
    layout: FieldMapLayout | null;
    /** 노드 지도면 그 조작 — 칸 지도면 null */
    node: FieldNodeControl | null;
    /** 지금 손으로 걸을 수 있다(대기 상태 · 처리할 일 없음 · 자동 탐험 꺼짐) */
    canWalk: boolean;
    walk: (direction: FieldDirection) => void;
    /** 방향 패드를 누르고 있을 때 — 반복 간격(전투 속도 배율 포함)과, 그 방향으로 반복을 이어 가도 되는지(다음 칸이 열지 않은 상자면 아니다) */
    repeatMs: number;
    canRepeat: (direction: FieldDirection) => boolean;
    /** 칸을 눌러 걷기(2026-11 화면 B안) — 밝혀진 칸까지 한 걸음씩 걷는다. 같은 칸 · 걸을 수 없는 칸이면 멈춘다. */
    walkTo: (index: number) => void;
    /** 지금 걸어가는 목표 칸 — 없으면 null */
    walkTarget: number | null;
    auto: FieldAutoAvailability & { running: boolean; canStart: boolean };
    startAuto: () => void;
    stopAuto: () => void;
    /** 지금 보이는 보스 문의 칸 — 닫혀 있으면 null */
    door: number | null;
    /** 자동 걷기(오버월드 3단계) — 첫 전직 뒤 · 하루 횟수 없음 */
    autoWalk: { unlocked: boolean; running: boolean; canStart: boolean };
    startAutoWalk: () => void;
    stopAutoWalk: () => void;
}

const isTypingTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
};

const getAnyFieldLayout = (field: FieldMapState, mapData: GameMap): FieldMapLayout | FieldNodeLayout => (
    isFieldNodeState(field) ? getFieldNodeLayout(field, mapData) : getFieldMapLayout(field, mapData)
);

const KEY_DIRECTIONS: Record<string, FieldDirection> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
};

export function useFieldMap({ state, actions, addLog, blocked, paused, timeScale, seasonActive }: UseFieldMapInput): FieldMapControl {
    const { gameState, player, postCombatResult, pendingRelics, currentEvent } = state;
    const loc = player?.loc || '';
    const mapData = loc ? DB.MAPS[loc] : null;
    const inRegion = isFieldMapRegion(loc, mapData);
    const regionField = inRegion && player?.fieldMap?.loc === loc ? player.fieldMap : null;
    // 칸 지도와 노드 지도(2026-12)는 같은 `fieldMap`이고 `shape`가 가른다 — 칸 지도 화면에는 칸 지도만, 노드 지도 화면에는 노드 지도만 넘긴다.
    const field = regionField && !isFieldNodeState(regionField) ? regionField : null;
    const nodeField = regionField && isFieldNodeState(regionField) ? regionField : null;
    const layout = useMemo(
        () => (field && mapData ? getFieldMapLayout(field, mapData) : null),
        [field, mapData],
    );
    const nodeLayout = useMemo(
        () => (nodeField && mapData ? getFieldNodeLayout(nodeField, mapData) : null),
        [nodeField, mapData],
    );
    const anyLayout = layout ?? nodeLayout;

    const stateRef = useRef(state);
    const actionsRef = useRef(actions);
    const seasonActiveRef = useRef(seasonActive);
    useEffect(() => {
        stateRef.current = state;
        actionsRef.current = actions;
        seasonActiveRef.current = seasonActive;
    });

    // (1) 지도 지역인데 지도가 없다(이전 세이브 · 새 여정의 시작 지역) — 대기 상태에서 만든다.
    useEffect(() => {
        if (inRegion && !regionField && gameState === GS.IDLE) actionsRef.current.fieldEnter();
    }, [inRegion, regionField, gameState]);

    // (2) 처리할 일 — 같은 일을 두 번 넘기지 않게 지도 순번 · 위치 · 종류로 표시한다(StrictMode의 두 번째 이펙트).
    // 처리할 일은 지도 모양과 상관없이 넘긴다 — 노드 지도의 조우 · 출구 · 문도 같은 액션이다.
    const pending = regionField?.pending ?? null;
    const pendingKey = pending && regionField ? `${regionField.seq}:${regionField.pos}:${pending.kind}` : null;
    const handledRef = useRef<string | null>(null);
    useEffect(() => {
        if (!pendingKey || blocked || paused || gameState !== GS.IDLE) return;
        if (handledRef.current === pendingKey) return;
        handledRef.current = pendingKey;
        void actionsRef.current.processFieldPending();
    }, [pendingKey, blocked, paused, gameState]);
    useEffect(() => {
        if (!pendingKey) handledRef.current = null;
    }, [pendingKey]);

    // (3) 자동 탐험 · 자동 걷기 — 지역을 떠나거나 지도가 바뀌면(사망 · 새 지도) 켜짐이 풀린다. 자동 탐험은 그 지도의 `autoRun`과
    // 함께일 때만, 자동 걷기는 켠 지도(순번)에서만 켜져 있다.
    const [mode, setMode] = useState<AutoMode | null>(null);
    const [walkSeq, setWalkSeq] = useState<number | null>(null);
    const running = mode === 'run' && inRegion && Boolean(regionField?.autoRun);
    const walking = mode === 'walk' && inRegion && Boolean(regionField) && regionField?.seq === walkSeq;
    const looping = running || walking;
    // 자동 걷기가 한 번 멈춘 상자 — 다시 켜면 그 상자 옆에서는 멈추지 않는다(지도 순번마다 새로 시작).
    const acknowledgedRef = useRef<{ seq: number; chests: number[] }>({ seq: -1, chests: [] });
    const [tick, setTick] = useState(0);
    const busyRef = useRef(false);
    const halt = useCallback((text: string | null) => {
        setMode(null);
        if (text) addLog?.('system', text);
    }, [addLog]);
    const stopText = useCallback((reason: Parameters<typeof getFieldAutoStopText>[0]) => (
        mode === 'walk' ? getFieldWalkStopText(reason, stateRef.current.player) : getFieldAutoStopText(reason, stateRef.current.player)
    ), [mode]);

    useEffect(() => {
        if (!looping || paused || busyRef.current) return undefined;
        const walkMode = mode === 'walk';
        const timer = window.setTimeout(() => {
            if (blocked) {
                halt(stopText('mode'));
                return;
            }
            const latest = stateRef.current;
            const step = getAutoExploreStep(latest, { requireJob: walkMode });
            if (step.kind === 'stop') {
                halt(stopText(step.reason));
                return;
            }
            // GameRoot가 모르는 대화상자(지난 소식 시트 · 나가기 확인)도 판단을 기다리는 덮개다 — 그 뒤에서 걷지 않는다.
            if (isModalFocusScopeOpen()) {
                halt(stopText('mode'));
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
                        if (isFieldNodeState(current)) {
                            // 노드 지도: 자동 걷기는 자동 오르기(조우 최다 길, 상자 앞 · 꼭대기에서 멈춤), 자동 탐험은 상자 최대 경로(설계 §6).
                            const nodeMap = getFieldNodeLayout(current, currentMap);
                            if (walkMode) {
                                const climb = planNodeAutoClimb(nodeMap, current.pos);
                                if (climb.kind === 'stop') {
                                    halt(getFieldWalkStopText(getFieldNodeWalkStopReason(climb.reason), latest.player));
                                    return;
                                }
                                actionsRef.current.fieldStepNode(climb.nodeId, false);
                                return;
                            }
                            const nodeId = planFieldNodeAutoRunStep(current, nodeMap);
                            if (nodeId === null) {
                                halt(MSG.FIELD_AUTO_DONE_NODE);
                                return;
                            }
                            actionsRef.current.fieldStepNode(nodeId, true);
                            return;
                        }
                        const currentLayout = getFieldMapLayout(current, currentMap);
                        if (walkMode) {
                            if (acknowledgedRef.current.seq !== current.seq) acknowledgedRef.current = { seq: current.seq, chests: [] };
                            const plan = planPlayerFieldAutoWalk(latest.player, current, currentLayout, acknowledgedRef.current.chests, seasonActiveRef.current);
                            if (plan.kind === 'stop') {
                                if (plan.chestId !== undefined) {
                                    acknowledgedRef.current = { seq: current.seq, chests: [...acknowledgedRef.current.chests, plan.chestId] };
                                }
                                halt(getFieldWalkStopText(plan.reason, latest.player));
                                return;
                            }
                            actionsRef.current.fieldStep(plan.direction, false);
                            return;
                        }
                        const door = getFieldDoor(latest.player, current.loc, currentMap, currentLayout);
                        const direction = planFieldAutoStep(current, currentLayout, door);
                        if (!direction) {
                            halt(MSG.FIELD_AUTO_DONE);
                            return;
                        }
                        actionsRef.current.fieldStep(direction, true);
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
        }, blocked ? 0 : (walkMode ? BALANCE.FIELD_AUTO_WALK_STEP_MS : BALANCE.FIELD_AUTO_STEP_MS) * timeScale);
        return () => window.clearTimeout(timer);
    }, [looping, mode, paused, blocked, tick, timeScale, halt, stopText, gameState, player, state.enemy, postCombatResult, pendingRelics, currentEvent, state.isAiThinking]);

    useEffect(() => {
        if (!looping || typeof document === 'undefined') return undefined;
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') halt(stopText('hidden'));
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, [looping, halt, stopText]);

    const idle = gameState === GS.IDLE && !postCombatResult && !pendingRelics && !currentEvent;
    const door = getFieldDoor(player, loc, mapData, layout);
    const canWalk = Boolean(regionField && anyLayout && idle && !pending && !looping && !blocked);
    const walk = useCallback((direction: FieldDirection) => {
        actionsRef.current.fieldStep(direction, false);
    }, []);
    const canRepeat = useCallback((direction: FieldDirection) => {
        const latestPlayer = stateRef.current.player;
        const current = latestPlayer?.fieldMap;
        const currentMap = latestPlayer?.loc ? DB.MAPS[latestPlayer.loc] : null;
        if (!current || !currentMap || current.loc !== latestPlayer?.loc || isFieldNodeState(current)) return false;
        return canRepeatFieldStep(current, getFieldMapLayout(current, currentMap), direction);
    }, []);

    // 칸을 눌러 걷기(2026-11 화면 B안) — 방향 패드 대신 지도 칸을 누르면 그 칸까지 한 걸음씩 걷는다. 걸음은 손으로 누른
    //   한 걸음과 같은 `fieldStep(…, false)`이고(판정은 리듀서), 길은 밝혀진 칸만 지난다(안개 너머의 모양을 새지 않는다).
    //   조우 · 출구로 걸을 수 없게 되면 그 자리에서 멈춘다. 출구 · 보스 문 · 열지 않은 상자는 목표일 때만 밟는다.
    const [walkTarget, setWalkTarget] = useState<number | null>(null);
    const walkTo = useCallback((index: number) => {
        const current = stateRef.current.player?.fieldMap;
        if (!current || index === current.pos) {
            setWalkTarget(null);
            return;
        }
        setWalkTarget(index);
    }, []);
    // 다음 한 걸음(`planFieldTapStep`) — 밝혀진 칸만 지나고, 출구 · 보스 문 · 열지 않은 상자는 목표일 때만 밟는다. 도착했거나 길이 없으면 null.
    const walkStep = useMemo<FieldTapStep | null>(() => (
        walkTarget === null || !field || !layout ? null : planFieldTapStep(field, layout, walkTarget, door)
    ), [walkTarget, field, layout, door]);
    // 도착 · 길 없음 · 조우 · 자동 탐험 · 대기 상태가 아님이면 목표를 지운다(렌더 중 상태 조정 — 다시 걷지 않는다).
    //   잠깐 막힌 것(`blocked` — 덮개 화면)은 지우지 않고 기다린다.
    const walkCleared = walkTarget !== null && (walkStep === null || Boolean(pending) || looping || !idle);
    if (walkCleared) setWalkTarget(null);
    // 걸음마다 다시 건다 — 다음 방향이 지난 방향과 같아도(위 → 위) 위치가 바뀌었으니 타이머를 새로 건다.
    //   목표를 밟는 걸음을 보내면 목표를 지운다 — 리듀서가 그 걸음을 거부해도(들어갈 수 없는 출구) 다시 끌려가지 않는다.
    //   대화상자(지난 소식 시트 · 나가기 확인)가 열리면 그 뒤에서 걷지 않고 멈춘다.
    const walkFrom = field?.pos ?? null;
    useEffect(() => {
        if (!walkStep || walkCleared || !canWalk || walkFrom === null) return undefined;
        const timer = window.setTimeout(() => {
            const covered = isModalFocusScopeOpen();
            if (covered || walkStep.arrives) setWalkTarget(null);
            if (!covered) walk(walkStep.direction);
        }, BALANCE.FIELD_WALK_REPEAT_MS * timeScale);
        return () => window.clearTimeout(timer);
    }, [walkStep, walkCleared, canWalk, walk, timeScale, walkFrom]);

    // 노드 지도(2026-12): 노드를 누르면 그곳까지 오른다 — 한 걸음은 손 걸음과 같은 `fieldStepNode(…, false)`(판정은 리듀서)이고,
    //   다음 노드는 `planNodeRouteTo`다(가는 길의 상자는 밟지 않고 목표인 상자만 연다). 멈춤 규칙은 칸 눌러 걷기와 같다 —
    //   도착 · 길 없음 · 조우 · 자동 진행 · 대기 상태가 아님이면 목표를 지우고, 대화상자가 열리면 그 뒤에서 걷지 않는다.
    const [nodeTarget, setNodeTarget] = useState<number | null>(null);
    const nodeWalkTo = useCallback((nodeId: number) => {
        const current = stateRef.current.player?.fieldMap;
        if (!current || !isFieldNodeState(current) || nodeId === current.pos) {
            setNodeTarget(null);
            return;
        }
        setNodeTarget(nodeId);
    }, []);
    const nodeStep = useMemo(() => (
        nodeTarget === null || !nodeField || !nodeLayout ? null : planNodeRouteTo(nodeLayout, nodeField.pos, nodeTarget)
    ), [nodeTarget, nodeField, nodeLayout]);
    const nodeCleared = nodeTarget !== null && (!nodeStep || nodeStep.kind === 'stop' || Boolean(pending) || looping || !idle);
    if (nodeCleared) setNodeTarget(null);
    const nodeFrom = nodeField?.pos ?? null;
    useEffect(() => {
        if (!nodeStep || nodeStep.kind !== 'step' || nodeCleared || !canWalk || nodeFrom === null) return undefined;
        const timer = window.setTimeout(() => {
            const covered = isModalFocusScopeOpen();
            if (covered || nodeStep.nodeId === nodeTarget) setNodeTarget(null);
            if (!covered) actionsRef.current.fieldStepNode(nodeStep.nodeId, false);
        }, BALANCE.FIELD_WALK_REPEAT_MS * timeScale);
        return () => window.clearTimeout(timer);
    }, [nodeStep, nodeCleared, canWalk, timeScale, nodeFrom, nodeTarget]);
    const chooseSummit = useCallback((choice: FieldSummitChoice) => {
        const current = stateRef.current.player?.fieldMap;
        if (!current || !isFieldNodeState(current)) return;
        actionsRef.current.fieldSummit(current.seq, choice);
    }, []);

    // 방향 키 — 입력 칸에 글을 쓰는 동안과 대화상자가 열린 동안은 받지 않는다(시트의 방향 키 스크롤을 막지 않는다).
    useEffect(() => {
        if (!canWalk || !field || typeof window === 'undefined') return undefined;
        const onKey = (event: KeyboardEvent) => {
            const direction = KEY_DIRECTIONS[event.key];
            if (!direction || event.altKey || event.ctrlKey || event.metaKey || isTypingTarget(event.target)) return;
            if (isModalFocusScopeOpen()) return;
            event.preventDefault();
            walk(direction);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [canWalk, field, walk]);

    // 하루 횟수의 날짜 — 렌더에서 시계를 읽지 않고 1분마다 다시 읽는다.
    const [clock, setClock] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setClock(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);
    const availability = getFieldAutoAvailability(player || {}, loc, regionField, anyLayout, clock);
    const canStart = Boolean(regionField && anyLayout && idle && !pending && !looping && !blocked && availability.lock === null);
    const startAuto = useCallback(() => {
        const latestPlayer = stateRef.current.player;
        const current = latestPlayer?.fieldMap;
        const currentMap = latestPlayer?.loc ? DB.MAPS[latestPlayer.loc] : null;
        if (!latestPlayer || !current || !currentMap) return;
        const now = getFieldAutoAvailability(
            latestPlayer, latestPlayer.loc || '', current, getAnyFieldLayout(current, currentMap), Date.now(),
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
        if (running) halt(getFieldAutoStopText('manual', stateRef.current.player));
    }, [running, halt]);

    const walkUnlocked = isFieldAutoWalkUnlocked(player);
    const canStartWalk = Boolean(regionField && anyLayout && idle && !pending && !looping && !blocked && walkUnlocked);
    const startAutoWalk = useCallback(() => {
        const latestPlayer = stateRef.current.player;
        const current = latestPlayer?.fieldMap;
        if (!latestPlayer || !current || current.loc !== latestPlayer.loc || !isFieldAutoWalkUnlocked(latestPlayer)) return;
        setWalkSeq(current.seq);
        setMode('walk');
    }, []);
    const stopAutoWalk = useCallback(() => {
        if (walking) halt(getFieldWalkStopText('manual', stateRef.current.player));
    }, [walking, halt]);
    return {
        active: Boolean(regionField && anyLayout),
        field,
        layout,
        node: nodeField && nodeLayout
            ? { field: nodeField, layout: nodeLayout, walkTo: nodeWalkTo, target: nodeTarget, chooseSummit, seasonActive }
            : null,
        canWalk,
        walk,
        repeatMs: BALANCE.FIELD_WALK_REPEAT_MS * timeScale,
        canRepeat,
        walkTo,
        walkTarget,
        auto: { ...availability, running, canStart },
        startAuto,
        stopAuto,
        door,
        autoWalk: { unlocked: walkUnlocked, running: walking, canStart: canStartWalk },
        startAutoWalk,
        stopAutoWalk,
    };
}
