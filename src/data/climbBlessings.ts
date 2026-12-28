/**
 * 숲 조각의 축복(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §6) — 등반 한 판(지도 한 장) 동안만 가는 행동 규칙이다.
 *
 * 수치가 아니라 "어떤 행동을 하면 무슨 일이 일어나는가"만 바꾼다. 설명은 엔진이 하는 그대로만 말한다 — 문구를 고치면 판정도 함께
 * 고칠 것(`tests/forest-slice-combat-contract.test.js`가 축복마다 있을 때와 없을 때를 대조한다).
 * 가진 축복은 `player.fieldMap.blessings`에 있고, 읽는 곳은 `systems/climbBlessing.ts` 하나다.
 */

export type ClimbBlessingId = 'sweep' | 'refill' | 'double_edge' | 'riposte' | 'first_move' | 'topple';

export interface ClimbBlessingDef {
    readonly name: string;
    readonly desc: string;
}

export const CLIMB_BLESSINGS: Readonly<Record<ClimbBlessingId, ClimbBlessingDef>> = Object.freeze({
    sweep: { name: '되받아 쓸기', desc: '막은 바로 다음 피해 행동이 30% 세지고 남은 동료를 모두 쓰러뜨린다' },
    refill: { name: '끊는 숨', desc: '예고된 강타를 끊으면 최대 기력의 30%를 되찾고 동료 하나가 쓰러진다' },
    double_edge: { name: '벼랑 끝', desc: '동료 셋에 둘러싸였거나 생명이 40% 아래면 피해 기술이 한 번 더 친다. 그 바로 뒤에 받는 피해는 2배다' },
    riposte: { name: '돌기둥의 몸', desc: '막아서 줄인 피해를 적에게 돌려주고 동료 하나가 쓰러진다. 이어서 막으면 동료는 쓰러지지 않는다' },
    first_move: { name: '먼저 베기', desc: '싸움의 첫 행동이 피해 기술이면 그 뒤에 적이 행동하지 않는다' },
    topple: { name: '자세 무너뜨리기', desc: '방어 자세인 적에게 피해를 주면 자세가 풀리고 다음 행동을 잃는다. 다음 피해 행동은 받아냄처럼 세진다' },
});

/** 축복 목록 — 제단의 후보 순서이기도 하다. */
export const CLIMB_BLESSING_IDS: readonly ClimbBlessingId[] = Object.freeze(Object.keys(CLIMB_BLESSINGS) as ClimbBlessingId[]);
