/**
 * 숲 조각의 축복(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §6) — 등반 한 판(지도 한 장) 동안만 가는 행동 규칙이다.
 *
 * 수치가 아니라 "어떤 행동을 하면 무슨 일이 일어나는가"만 바꾼다. 설명은 엔진이 하는 그대로만 말한다 — 문구를 고치면 판정도 함께
 * 고칠 것(`tests/forest-slice-combat-contract.test.js` · `ascension-blessings-contract.test.js`가 축복마다 있을 때와 없을 때를 대조한다).
 * 가진 축복은 `player.fieldMap.blessings`에 있고, 읽는 곳은 `systems/climbBlessing.ts` 하나다.
 *
 * `rank`는 그 축복이 열리는 계승 단계다(0이면 처음부터, GAME_OVERHAUL_PLAN §4.5) — 단계마다 묶음 하나다. 새 축복은 목록의 뒤에 붙일 것:
 * 앞 여섯의 순서가 계승하지 않은 플레이어의 제단을 정한다.
 */

export type ClimbBlessingId =
    | 'sweep' | 'refill' | 'double_edge' | 'riposte' | 'first_move' | 'topple'
    | 'rout' | 'flow' | 'parry' | 'brace' | 'three_ways' | 'onslaught' | 'momentum' | 'opening';

export interface ClimbBlessingDef {
    readonly name: string;
    readonly desc: string;
    /** 이 축복이 열리는 계승 단계 — 0이면 처음부터 있다. */
    readonly rank: number;
}

export const CLIMB_BLESSINGS: Readonly<Record<ClimbBlessingId, ClimbBlessingDef>> = Object.freeze({
    sweep: { rank: 0, name: '되받아 쓸기', desc: '막은 바로 다음 피해 행동이 30% 세지고 남은 동료를 모두 쓰러뜨린다' },
    refill: { rank: 0, name: '끊는 숨', desc: '예고된 강타를 끊으면 최대 기력의 30%를 되찾고 동료 하나가 쓰러진다' },
    double_edge: { rank: 0, name: '벼랑 끝', desc: '동료 셋에 둘러싸였거나 생명이 40% 아래면 피해 기술이 한 번 더 친다. 그 바로 뒤에 받는 피해는 2배다' },
    riposte: { rank: 0, name: '돌기둥의 몸', desc: '막아서 줄인 피해를 적에게 돌려주고 동료 하나가 쓰러진다. 이어서 막으면 동료는 쓰러지지 않는다' },
    first_move: { rank: 0, name: '먼저 베기', desc: '싸움의 첫 행동이 피해 기술이면 그 뒤에 적이 행동하지 않는다' },
    topple: { rank: 0, name: '자세 무너뜨리기', desc: '방어 자세인 적에게 피해를 주면 자세가 풀리고 다음 행동을 잃는다. 다음 피해 행동은 받아냄처럼 세진다' },
    rout: { rank: 1, name: '흩어지는 무리', desc: '동료가 하나만 남으면 그 하나가 달아나고 우두머리가 다음 행동을 잃는다. 예고된 강타도 사라진다' },
    flow: { rank: 1, name: '물 흐르듯', desc: '바로 앞과 다른 행동을 하면 그 차례에 동료가 주는 피해가 없다. 싸움의 첫 행동에는 듣지 않는다' },
    parry: { rank: 2, name: '맞받아치기', desc: '공격을 예고한 적을 일반 공격으로 치면 그 차례에 받는 피해가 30% 준다' },
    brace: { rank: 2, name: '몸을 낮춘 채', desc: '소모품이나 위력 없는 기술을 쓰면 막은 것으로 치고 동료 하나가 쓰러진다. 기력은 되찾지 않는다' },
    three_ways: { rank: 3, name: '세 갈래 손', desc: '공격 · 기술 · 막기를 모두 쓸 때마다 적이 다음 행동을 잃고 동료 하나가 쓰러진다. 쓴 것은 다음 싸움에도 이어서 센다' },
    onslaught: { rank: 3, name: '거듭 베기', desc: '일반 공격을 이어서 하면 두 번째부터 동료를 하나 더 쓰러뜨린다' },
    momentum: { rank: 4, name: '이어지는 기세', desc: '막지 않은 강타나 되받아치기를 맞지 않고 이기면 다음 싸움을 받아냄을 얻은 채 시작한다' },
    opening: { rank: 4, name: '빈틈 찌르기', desc: '적이 행동을 잃은 바로 다음 피해 행동이 30% 세지고 남은 동료를 모두 쓰러뜨린다' },
});

/** 축복 목록 — 제단의 후보 순서이기도 하다. */
export const CLIMB_BLESSING_IDS: readonly ClimbBlessingId[] = Object.freeze(Object.keys(CLIMB_BLESSINGS) as ClimbBlessingId[]);
