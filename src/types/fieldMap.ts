import type { ClimbBlessingId } from '../data/climbBlessings.js';
import type { SliceActionKind } from './monster.js';

/**
 * 사냥 지역 지도(2026-12 노드 지도, docs/design/overhaul-2026-12/NODE_MAP_RULES.md). 지도 모양(`FieldNodeLayout`,
 * `types/fieldNodeMap.ts`)은 씨앗에서 다시 만들고 저장하지 않는다 — 세이브에는 걷는 상태(`FieldMapState`)만 남는다.
 * 2026-11 칸 지도는 2026-12 정리에서 지웠다 — 세이브에 남은 칸 지도는 `DATA_VERSION` 5.2 이전(`utils/fieldMapMigration.ts`)이 바꾼다.
 */

/**
 * 걷기가 리듀서에 남기고 화면 쪽 훅이 처리하는 일 — 조우는 `explore()`, 출구는 이동 액션, 미믹은 전투 시작이 소유한다.
 * 저장되므로 처리하기 전에 다시 불러와도 그 일이 남는다(조우 · 미믹을 리로드로 피할 수 없다).
 */
export type FieldPending =
    | { kind: 'encounter' }
    | { kind: 'exit'; to: string }
    | { kind: 'mimic'; chestId: number }
    /** 3단계 보스 문 — 구역 보스 도전 카드(탐험의 카드와 같은 카드 · 같은 전투)를 연다 */
    | { kind: 'door' }
    /** 숲 조각(2026-12-28) — 꼭대기 지킴이와의 전투를 연다 */
    | { kind: 'guardian' }
    /** 숲 조각 — 지금 선 무리 노드의 무리와의 전투를 연다(탐험이 아니다) */
    | { kind: 'pack' };

/**
 * 지도 갈래(2026-11 사람 테스트 전 묶음, docs/PRE_PLAYTEST_FEATURES_2026-11.md §1) — 이번 여정에서 클리어한 지역의 다음 지도 성격.
 * 카드 · 배율은 `systems/fieldTrait.ts`가 소유한다. `plain`은 성격이 없는 지도와 같다.
 */
export type FieldMapTrait = 'plain' | 'elite' | 'chest' | 'event' | 'quiet';

/**
 * 숲 조각의 등반 기록(2026-12-28, FOREST_SLICE_SPEC §6 결산) — 이 지도에서 있었던 싸움의 사실이다. 쓰는 곳은 리듀서의 전투 전이 하나
 * (`reducers/handlers/climbTurn.ts`)와 지킴이 도전(`AT.FIELD_SUMMIT`)뿐이고, 읽는 곳은 `systems/climbRecord.ts`다.
 */
export interface ClimbRecord {
    /** 끝난 싸움 수(승리 · 도주) — 걸으며 벤 싸움은 세지 않는다. */
    fights: number;
    /** 걸으며 벤 싸움 수. */
    slashes: number;
    /** 위 둘 가운데 무리였던 수(지킴이는 빼고) — 등반마다 무리를 몇 번 만나는지 잰다. */
    packs: number;
    /** 끊은 강타 · 막은 강타. */
    broken: number;
    guarded: number;
    /** 가장 위험했던 순간 — 가장 낮았던 생명(실효 최대의 %)과 그때의 종. 피해를 받은 차례에만 적는다. */
    worst?: { hpPct: number; foe: string };
    /** 꼭대기 지킴이 — 도전함 · 쓰러뜨림 · 물러남. 없으면 아직 도전하지 않았다. */
    guardian?: 'challenged' | 'won' | 'fled';
}

/** 노드 지도 꼭대기 마당의 고르기 — 출구(목적지) · 열린 보스 문 · 숲 조각의 지킴이 · 같은 지역의 새 지도(다시 오르기) */
export type FieldSummitChoice =
    | { kind: 'exit'; to: string }
    | { kind: 'door' }
    | { kind: 'guardian' }
    | { kind: 'reclimb' };

/** 숲 조각 — 끝난 싸움이 다음 싸움에 남긴 것(`systems/blessingTurn.ts`). 그 축복을 가졌을 때만 생긴다. */
export interface SliceCarry {
    /** '이어지는 기세' — 다음 싸움을 받아냄을 얻은 채 시작한다. */
    momentum?: boolean;
    /** '세 갈래 손' — 지금까지 쓴 행동. */
    usedKinds?: readonly SliceActionKind[];
}

export interface FieldMapState {
    /** 지도 모양 — 언제나 노드 지도다. 이 값이 없는 세이브는 칸 지도이고 `DATA_VERSION` 5.2 이전이 바꾼다. */
    shape: 'node';
    loc: string;
    /** 이 여정에서 만든 지도 순번 — 같은 탐험 수에서 다시 들어가도 새 지도가 나오게 한다 */
    seq: number;
    seed: number;
    /** 지금 선 노드 번호 */
    pos: number;
    /** 밟은 노드 번호(오름차순) */
    visited: number[];
    openedChests: number[];
    /** 길동무가 연 샛길에서 찾은 곳(곁 노드 번호, `systems/fieldSpur.ts`) — 찾은 것이 있을 때만 생긴다 */
    caches?: number[];
    /** 물 지도의 물레를 돌렸다 — 잠긴 샛길과 마른 샛길이 바뀐다(`systems/fieldLand.ts`). 다시 돌리면 지운다 */
    sluice?: true;
    pending?: FieldPending | null;
    /** 이 지도에서 자동 탐험 횟수를 이미 썼다 — 멈춘 뒤 다시 켜도 횟수를 쓰지 않는다 */
    autoRun?: boolean;
    /** 고른 지도 성격 — 없으면 `plain`(첫 지도 · 고르지 않은 지도 · 이전 세이브). 지도와 함께 사라진다(런 범위). */
    trait?: FieldMapTrait;
    /** 숲 조각(2026-12-28) — 이번 지도에서 고른 축복. 지도와 함께 사라진다(런 범위). 읽는 곳은 `systems/climbBlessing.ts` 하나다. */
    blessings?: ClimbBlessingId[];
    /** 숲 조각 — 제단이 보인 축복. 고르거나 지나칠 때까지 걷지 못한다. 읽는 곳은 `systems/fieldClimb.ts`의 `getAltarOffer` 하나다. */
    altarOffer?: ClimbBlessingId[];
    /** 숲 조각 — 끝난 싸움이 다음 싸움에 남긴 것(계승이 여는 축복). 적이 나타나는 전이(`SET_ENEMY`)가 쓰고 지운다. */
    carry?: SliceCarry;
    /** 숲 조각 — 이번 등반의 기록. 숲 조각 싸움이 있을 때만 생긴다. */
    climb?: ClimbRecord;
    /** 오늘의 시련 지도 — 출구와 크기를 지역 데이터 대신 이 값에서 읽는다(`systems/dailyTrial.ts`가 만든다). 본편 지도에는 없다. */
    plan?: { exits: string[]; level: number };
}
