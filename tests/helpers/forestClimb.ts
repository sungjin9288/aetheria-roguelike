import { createHash } from 'node:crypto';

import { DB } from '../../src/data/db.js';
import { AT } from '../../src/reducers/actionTypes.js';
import { GS } from '../../src/reducers/gameStates.js';
import { INITIAL_STATE, gameReducer, type GameAction, type GameState } from '../../src/reducers/gameReducer.js';
import { createGameActions } from '../../src/hooks/useGameActions.js';
import { createFieldMapState } from '../../src/systems/fieldMapWalk.js';
import { getFieldNodeLayout } from '../../src/systems/fieldNodeState.js';
import { createSeededRandom, deriveSeed } from '../../src/utils/seededRandom.js';
import { calculateFullStats } from '../../src/utils/statsCalculator.js';
import type { GameActionDeps } from '../../src/hooks/actionDeps.js';
import type { Player } from '../../src/types/index.js';

/**
 * 숲 조각의 등반을 실제 액션 팩토리 · 리듀서로 걷는 시험 도구(2026-12-28) — 화면 없이 상태 하나를 들고 dispatch를 바로 적용한다.
 * 탐험 난수는 세는 난수이고 시각은 고정이다.
 */

export const CLIMB_NOW = Date.UTC(2026, 11, 28, 3, 0, 0);

export interface ClimbHarness {
    readonly state: () => GameState;
    readonly dispatch: (action: GameAction) => void;
    readonly actions: () => ReturnType<typeof createGameActions>;
    /** 지금까지 쓴 탐험 난수 수. */
    readonly draws: () => number;
    readonly types: string[];
}

export const createClimbHarness = (initial: GameState, seed: number): ClimbHarness => {
    let current = initial;
    let calls = 0;
    const base = createSeededRandom(seed);
    const rng = () => { calls += 1; return base(); };
    const types: string[] = [];
    let logId = 0;
    const dispatch = (action: GameAction) => { types.push(action.type); current = gameReducer(current, action); };
    const actions = () => createGameActions({
        ...current,
        dispatch,
        addLog: (type: string, text: string) => { logId += 1; dispatch({ type: AT.ADD_LOG, payload: { id: `log-${logId}`, type, text } }); },
        addStoryLog: () => undefined,
        getFullStats: (target?: Player) => calculateFullStats(target ?? current.player)!,
        rng,
    } as GameActionDeps);
    return { state: () => current, dispatch, actions, draws: () => calls, types };
};

/** 고정한 시각 · 씨앗 난수로 돌린다 — 끝나면 되돌린다. `new Date()`도 고정한다: 오늘의 원정지처럼 날짜 키를 읽는 규칙이 돌린 날에 따라 달라진다. */
export const withFixedWorld = async <T>(seed: number, run: () => Promise<T> | T): Promise<T> => {
    const random = Math.random;
    const RealDate = globalThis.Date;
    class FixedDate extends RealDate {
        constructor(...args: unknown[]) {
            if (args.length === 0) super(CLIMB_NOW);
            else super(...(args as [number]));
        }
        static now() { return CLIMB_NOW; }
    }
    Math.random = createSeededRandom(deriveSeed(seed, 'global'));
    globalThis.Date = FixedDate as DateConstructor;
    try {
        return await run();
    } finally {
        Math.random = random;
        globalThis.Date = RealDate;
    }
};

export const makeClimbState = (loc: string, overrides: Partial<Player> = {}): GameState => {
    const base = structuredClone(INITIAL_STATE) as GameState;
    const player: Player = {
        ...base.player, name: '오르는 사람', job: '전사', level: 6, loc, hp: 900, maxHp: 900, mp: 200, maxMp: 200, atk: 40, inv: [],
        ...overrides,
        stats: { ...base.player.stats, firstChestRelic: true, ...(overrides.stats ?? {}) } as Player['stats'],
    };
    return { ...base, bootStage: 'ready', gameState: GS.IDLE, player: { ...player, fieldMap: overrides.fieldMap ?? createFieldMapState(player, loc) } };
};

/** 전투 · 사건 · 유물 · 결과 카드를 정해진 방법으로 끝내고 대기 상태로 돌아온다. */
const settle = (harness: ClimbHarness, seed: number): void => {
    for (let guard = 0; guard < 60; guard += 1) {
        const { gameState, pendingRelics, postCombatResult, combatTurn, currentEvent } = harness.state();
        if (gameState === GS.COMBAT) {
            harness.dispatch({ type: AT.RESOLVE_COMBAT_ACTION, payload: { kind: 'attack', expectedTurn: combatTurn, seed: deriveSeed(seed, 'fight', combatTurn), now: CLIMB_NOW } });
        } else if (gameState === GS.EVENT && currentEvent) {
            const before = harness.state();
            harness.actions().handleEventChoice(0);
            if (harness.state() === before || harness.state().currentEvent === currentEvent) harness.dispatch({ type: AT.LEAVE_EVENT });
        } else if (pendingRelics) {
            harness.dispatch({ type: AT.DECLINE_RELIC });
        } else if (postCombatResult) {
            harness.dispatch({ type: AT.SET_POST_COMBAT_RESULT, payload: null });
        } else if (gameState === GS.IDLE) {
            return;
        } else {
            harness.dispatch({ type: AT.SET_GAME_STATE, payload: GS.IDLE });
        }
    }
};

/** 한 걸음 걷고 그 노드의 일을 끝낸다. */
export const walkNode = async (harness: ClimbHarness, nodeId: number, seed: number): Promise<void> => {
    harness.actions().fieldStepNode(nodeId);
    if (harness.state().player.fieldMap?.pending) await harness.actions().processFieldPending();
    settle(harness, deriveSeed(seed, nodeId));
};

/** 지도 두 장을 오르며(상자도 피하지 않는다) 걸음마다 있었던 일의 숫자 · 난수 수 · 상태의 모양을 적는다 — 끈 게임이 그대로인지 견주는 데 쓴다. */
export const climbTrace = async (loc: string, settings: Player['settings'], seed: number, level = 6): Promise<unknown[]> => withFixedWorld(seed, async () => {
    const harness = createClimbHarness(makeClimbState(loc, { settings, level, stats: { explores: seed } as Player['stats'] }), seed);
    const rows: unknown[] = [];
    for (let climb = 0; climb < 2; climb += 1) {
        const layout = getFieldNodeLayout(harness.state().player.fieldMap!, DB.MAPS[loc]);
        for (let guard = 0; guard < layout.rows + 1; guard += 1) {
            const { next } = layout.nodes[harness.state().player.fieldMap!.pos];
            const to = next[seed % Math.max(1, next.length)];
            if (to === undefined) break;
            await walkNode(harness, to, seed);
            const { player, gameState, combatTurn, logs } = harness.state();
            if (!player.fieldMap || player.loc !== loc) return rows;
            rows.push([
                to, gameState, player.hp, player.mp, player.gold, player.exp, player.level, (player.inv || []).map((item) => item.name), player.stats?.explores,
                player.stats?.kills, combatTurn, harness.draws(), logs.length, Object.keys(player.fieldMap).sort(), player.fieldMap.pending ?? null,
            ]);
        }
        harness.actions().fieldSummit(harness.state().player.fieldMap!.seq, { kind: 'reclimb' });
    }
    rows.push(harness.types.length, createHash('sha256').update(harness.types.join()).digest('hex'));
    return rows;
});
