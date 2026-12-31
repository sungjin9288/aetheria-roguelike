import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import { AT } from '../../reducers/actionTypes';
import { GS } from '../../reducers/gameStates';
import { buildFieldMimic } from '../../systems/fieldChest';
import { isFieldDoorOpen } from '../../systems/fieldDoor';
import { stampSliceEnemy } from '../../systems/fieldClimb';
import { buildClimbGuardian, buildClimbPackLeader } from '../../systems/fieldGuardian';
import { isFieldMapRegion } from '../../systems/fieldMapWalk';
import { buildAreaBossChallengeCard } from '../../utils/bossChallengeCard';
import { getEnemyThreat } from '../../utils/enemyThreat';
import { applyBattleStartRelics } from './exploreFlow';
import { slashOnMeeting } from './sliceWalk';
import type { DuelFoe } from '../../types/duel';
import type { ClimbBlessingId } from '../../data/climbBlessings';
import type { TownMealId } from '../../data/townLife';
import type { FieldMapTrait, FieldSummitChoice } from '../../types/fieldMap';
import type { Monster, Player } from '../../types';
import type { GameActionDeps } from '../actionDeps';

interface FieldActionLinks {
    explore: () => unknown;
    move: (loc: string) => unknown;
}

/**
 * 2026-11 지역 지도 걷기(설계 docs/OVERWORLD_WALK_DESIGN_2026-11.md). 걸음 · 상자 · 클리어 · 자동 탐험 횟수는 리듀서
 * (`reducers/handlers/fieldHandlers.ts`)가 소유하고, 여기서는 처리할 일(`fieldMap.pending`)을 기존 액션으로 넘긴다 —
 * 조우는 `explore()` 그대로(조우 n번 = 탐험 n번), 출구는 `move()`, 미믹은 다른 전투와 같은 시작 파이프다.
 */
export const createFieldActions = (deps: GameActionDeps, links: FieldActionLinks) => {
    const { player, gameState, dispatch, addLog, getFullStats } = deps;
    const rng = typeof deps.rng === 'function' ? deps.rng : Math.random;

    /** 지도가 여는 전투 — 다른 전투와 같은 시작 파이프(시작 유물 → 적 → 전투)다. */
    const openMapFight = (enemy: Monster) => {
        const fullStats = getFullStats();
        dispatch({
            type: AT.SET_PLAYER,
            payload: (p: Player) => applyBattleStartRelics(p, p.relics || [], fullStats, { addLog, rng }),
        });
        dispatch({ type: AT.SET_ENEMY, payload: enemy });
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.COMBAT });
        addLog('combat', MSG.ENEMY_APPEAR(enemy.name || ''));
    };

    /** 숲 조각의 꼭대기 지킴이(FOREST_SLICE_SPEC §6-3) — 위협 줄이 동료의 몫까지 말하도록 규칙을 먼저 찍는다. */
    const startClimbGuardian = () => {
        const built = buildClimbGuardian(player);
        if (!built) return;
        const guardian = stampSliceEnemy(player, built);
        openMapFight(guardian);
        const threat = getEnemyThreat(player, guardian);
        addLog('warning', MSG.SLICE_GUARDIAN_THREAT(threat.hit, threat.maxHp, threat.pct, threat.hits));
    };

    /** 숲 조각의 무리(§5) — 무리 노드는 탐험하지 않고 언제나 이 싸움이다. 레벨 차이가 크면 다른 조우처럼 걸으며 벤다. */
    const startClimbPack = () => {
        const leader = buildClimbPackLeader(player);
        if (!leader) return;
        openMapFight(leader);
        slashOnMeeting(player, dispatch);
    };

    const startFieldMimic = (chestId: number) => {
        const field = player.fieldMap;
        const mapData = player.loc ? DB.MAPS[player.loc] : null;
        if (!field || !mapData || !player.loc) return;
        const mimic = buildFieldMimic(player, mapData, { loc: player.loc, seed: field.seed, chestId });
        if (!mimic) return;
        openMapFight(mimic);
        // 정예와 같은 추정기(Wave 111)로 미믹 자신의 위협 줄 — 행동 권고는 붙이지 않는다(Wave 88).
        const threat = getEnemyThreat(player, mimic);
        addLog('warning', MSG.FIELD_MIMIC_THREAT(threat.hit, threat.maxHp, threat.pct, threat.hits));
    };

    /**
     * 오버월드 3단계 보스 문 — 탐험의 카드와 같은 도전 카드를 연다(같은 카드 · 같은 전투, 물러나면 문 앞으로 돌아간다).
     * 문이 닫혔으면(게이지 · 격파 기록이 바뀐 뒤 다시 불러옴) 아무 일도 없다. 탐험이 아니라 탐험 수 · 게이지 · 위험은 그대로다.
     */
    const openFieldBossDoor = (): boolean => {
        const loc = player.loc;
        const mapData = loc ? DB.MAPS[loc] : null;
        if (gameState !== GS.IDLE || !loc || !mapData || !isFieldMapRegion(loc, mapData) || !isFieldDoorOpen(player, loc, mapData)) return false;
        const card = buildAreaBossChallengeCard(player, mapData, { door: true });
        dispatch({ type: AT.SET_GAME_STATE, payload: GS.EVENT });
        dispatch({ type: AT.SET_EVENT, payload: card });
        addLog('event', card.desc);
        return true;
    };

    return {
        /** 보스 문을 연다 — 걷기가 남긴 처리할 일과 자연 플레이 드라이버(걷지 않는 정책)가 부른다. */
        fieldOpenDoor: openFieldBossDoor,
        /** 지도 지역에 있는데 지도가 없으면(이전 세이브 · 새 여정의 시작) 지도를 만든다. */
        fieldEnter: () => dispatch({ type: AT.FIELD_ENTER }),
        fieldStepNode: (nodeId: number, auto = false) => dispatch({
            type: AT.FIELD_STEP,
            payload: { nodeId, auto, now: Date.now() },
        }),
        /** 노드 지도 꼭대기 마당의 고르기 — 출구 · 보스 문 · 다시 오르기(`seq`는 본 지도 순번). */
        fieldSummit: (seq: number, choice: FieldSummitChoice) => dispatch({
            type: AT.FIELD_SUMMIT,
            payload: { seq, choice, now: Date.now() },
        }),
        /** 지도 갈래 — 이 지도의 성격을 고른다(닫기는 `plain`). 고를 수 있는지는 리듀서가 정한다. */
        fieldChooseTrait: (seq: number, trait: FieldMapTrait) => dispatch({
            type: AT.FIELD_CHOOSE_TRAIT,
            payload: { seq, trait, now: Date.now() },
        }),
        /** 숲 조각의 제단 — 보인 축복 하나를 받거나 지나친다(`null`). 받을 수 있는지는 리듀서가 정한다. */
        fieldChooseBlessing: (blessingId: ClimbBlessingId | null) => dispatch({
            type: AT.FIELD_CHOOSE_BLESSING,
            payload: { blessingId, now: Date.now() },
        }),
        /** 여관의 한 끼 — 다음에 걷는 지도 한 장 동안 이어진다. 받을 수 있는지는 리듀서가 정한다. */
        chooseTownMeal: (mealId: TownMealId) => dispatch({ type: AT.CHOOSE_TOWN_MEAL, payload: { mealId, now: Date.now() } }),
        /** 광장에서 함께 걸을 길동무를 고른다 — `null`이면 모두 두고 간다. */
        /** 광장의 플레이어와 비무(`reducers/duel.ts`) */
        beginDuel: (foe: DuelFoe) => dispatch({ type: AT.BEGIN_DUEL, payload: { foe, now: Date.now() } }),
        endDuel: () => dispatch({ type: AT.END_DUEL, payload: { now: Date.now() } }),
        chooseCompanion: (name: string | null) => dispatch({ type: AT.CHOOSE_COMPANION, payload: { name, now: Date.now() } }),
        /** 물레를 돌린다 — `seq`는 화면이 본 지도 순번 */
        fieldTurnSluice: (seq: number) => dispatch({ type: AT.FIELD_TURN_SLUICE, payload: { seq, now: Date.now() } }),
        /** 샛길 끝의 것을 찾는다(곁 노드 번호). 받을 수 있는지는 리듀서가 정한다. */
        fieldOpenCache: (nodeId: number) => dispatch({ type: AT.FIELD_OPEN_CACHE, payload: { nodeId, now: Date.now() } }),
        /** 숲 조각의 꼭대기 지킴이에게 도전한다 — `fieldSummit(seq, { kind: 'guardian' })`과 같다. 전투는 처리할 일이 연다. */
        fieldChallengeGuardian: () => {
            const field = player.fieldMap;
            if (!field) return;
            dispatch({ type: AT.FIELD_SUMMIT, payload: { seq: field.seq, choice: { kind: 'guardian' }, now: Date.now() } });
        },
        fieldStartAuto: () => dispatch({ type: AT.FIELD_AUTO_START, payload: { now: Date.now() } }),
        /**
         * 남은 처리할 일 하나를 넘긴다 — 대기 상태 · 지금 지역의 지도일 때만. 지운 뒤 넘기므로 두 번 처리되지 않는다. `auto`는 자동 걷기 ·
         * 자동 탐험이다: 만난 적과의 안전한 싸움을 지도 위에서 끝낸다(아니면 전투 화면이 그대로 열린다).
         */
        processFieldPending: async (auto = false) => {
            const field = player.fieldMap;
            const pending = field?.pending;
            if (!pending || !field || field.loc !== player.loc || gameState !== GS.IDLE) return;
            dispatch({ type: AT.FIELD_CLEAR_PENDING, payload: { kind: pending.kind } });
            switch (pending.kind) {
                case 'encounter':
                    await links.explore();
                    if (auto) slashOnMeeting(player, dispatch, true);
                    return;
                case 'exit':
                    links.move(pending.to);
                    return;
                case 'mimic':
                    startFieldMimic(pending.chestId);
                    return;
                case 'door':
                    openFieldBossDoor();
                    return;
                case 'guardian':
                    startClimbGuardian();
                    return;
                case 'pack':
                    startClimbPack();
                    if (auto) slashOnMeeting(player, dispatch, true);
                    return;
                default:
                    return;
            }
        },
    };
};
