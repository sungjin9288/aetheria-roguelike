import { MSG } from '../data/messages';
import { getScoutCostText, type getScoutAvailability } from './scoutEvents';
import type { FieldNodeViewNode } from './fieldNodeView';

/**
 * 넓은 지도 화면의 상황 단추(2026-12, ONE_WORLD_PLAN §4.1) — 원정 조작판의 행동 가운데 지금 선 자리에서 할 일 하나를 고르고,
 * 나머지는 지도 묶음에 남긴다. **어느 행동도 사라지지 않는다**: 할 수 있는 행동은 언제나 `context`이거나 `menu` 안에 있다.
 * 비용 · 가능 판정은 새로 만들지 않는다 — 정찰은 `getScoutAvailability`, 계승은 미룸 표시, 묘비는 이 지역의 묘비 수를 그대로 읽는다.
 */
export type WorldFieldActionId = 'altar' | 'door' | 'guardian' | 'grave' | 'scout' | 'ascension' | 'reclimb';

export interface WorldFieldAction {
    readonly id: WorldFieldActionId;
    /** 원정 조작판의 같은 행동과 같은 이름표 */
    readonly testId: string;
    readonly label: string;
    /** 둘째 줄 — 비용(정찰) */
    readonly sublabel: string | null;
    /** 지금 할 수 없는 이유 — 할 수 있으면 null */
    readonly blockedText: string | null;
}

export interface WorldFieldActions {
    /** 금빛 단추 하나 — 할 일이 없으면 null */
    readonly context: WorldFieldAction | null;
    /** 지도 묶음에 놓일 나머지 */
    readonly menu: readonly WorldFieldAction[];
}

export interface WorldFieldActionInput {
    hasGrave: boolean;
    /** 바로 앞의 노드가 조우다(안개 속이면 아니다) — `isEncounterAhead` */
    encounterAhead: boolean;
    scout: ReturnType<typeof getScoutAvailability>;
    /** 계승을 미룬 여정인가 — 대기 상태에서만 참으로 넘긴다 */
    ascensionDeferred: boolean;
    /** 꼭대기 마당에 올랐다 — 열린 문의 보스 이름(없으면 null)과 지금 마당 위에 서 있는가. 오르기 전이면 null */
    summit: {
        readonly doorBoss: string | null;
        readonly standing: boolean;
        /** 숲 조각의 꼭대기 지킴이의 종 — 지금 도전할 수 있을 때만 */
        readonly guardian?: string | null;
    } | null;
    /** 숲 조각의 제단이 축복을 기다린다(시트를 닫아 두었다) — 고르기 전에는 걷지 못하므로 바빠도 이 단추는 언제나 선다 */
    altarWaiting?: boolean;
    /** 다른 고르기 · 자동 진행 · 처리할 일이 있다 — 금빛 단추를 세우지 않는다 */
    busy: boolean;
    /** 오늘의 시련 — 마지막 지도의 문 말고는 할 일이 없다(정찰 · 묘비 · 계승 · 다시 오르기는 본편의 것이다) */
    trial?: boolean;
}

/** 노드에 서 있고, 바로 앞에 조우할 수 있는 곳이 있는가 — 길 지도의 풀숲(`wild`)은 조우인지 빈 길인지 가르지 않는다(단추가 자리를 새지 않는다) */
export const isEncounterAhead = (nodes: readonly (Pick<FieldNodeViewNode, 'state' | 'kind'> & Partial<Pick<FieldNodeViewNode, 'role'>>)[], atNode: boolean): boolean => (
    // 숲 조각의 제단 · 무리는 탐험하지 않는다 — 살필 조우가 아니다
    atNode && nodes.some((node) => node.state === 'next' && (node.kind === 'encounter' || node.kind === 'wild') && !node.role)
);

export const getWorldFieldActions = ({
    hasGrave, encounterAhead, scout, ascensionDeferred, summit, altarWaiting = false, busy, trial = false,
}: WorldFieldActionInput): WorldFieldActions => {
    const grave: WorldFieldAction | null = hasGrave
        ? { id: 'grave', testId: 'control-recover', label: MSG.WORLD_ACTION_GRAVE, sublabel: null, blockedText: null }
        : null;
    const scouting: WorldFieldAction = {
        id: 'scout',
        testId: 'control-scout',
        label: MSG.SCOUT_ACTION_LABEL,
        sublabel: getScoutCostText(scout),
        blockedText: scout.available ? null : scout.reason,
    };
    const ascension: WorldFieldAction | null = ascensionDeferred
        ? { id: 'ascension', testId: 'control-reopen-ascension', label: MSG.ASCENSION_REOPEN_LABEL, sublabel: null, blockedText: null }
        : null;
    const door: WorldFieldAction | null = summit?.doorBoss
        ? { id: 'door', testId: 'field-summit-door', label: MSG.FIELD_SUMMIT_DOOR_OPEN(summit.doorBoss), sublabel: null, blockedText: null }
        : null;
    const guardian: WorldFieldAction | null = summit?.guardian
        ? { id: 'guardian', testId: 'field-summit-guardian', label: MSG.SLICE_GUARDIAN_CHOICE, sublabel: MSG.SLICE_GUARDIAN_CHOICE_HINT(summit.guardian), blockedText: null }
        : null;
    if (trial) return { context: busy ? null : door, menu: [] };
    const reclimb: WorldFieldAction | null = summit
        ? { id: 'reclimb', testId: 'field-summit-reclimb', label: MSG.FIELD_SUMMIT_RECLIMB, sublabel: MSG.FIELD_SUMMIT_RECLIMB_HINT, blockedText: null }
        : null;
    // 눈앞의 돌문이 가장 먼저다. 그다음은 잃어버린 것을 되찾는 일, 눈앞의 조우를 살피는 일, 마지막이 언제든 할 수 있는 계승이다
    const standing = summit?.standing ? door ?? guardian : null;
    const available = busy ? null : standing ?? grave ?? (encounterAhead && scout.available ? scouting : null) ?? ascension;
    const altar: WorldFieldAction | null = altarWaiting
        ? { id: 'altar', testId: 'altar-reopen', label: MSG.SLICE_ALTAR_REOPEN, sublabel: MSG.SLICE_ALTAR_REOPEN_HINT, blockedText: null }
        : null;
    const context = altar ?? available;
    const all = [door, guardian, reclimb, scouting, grave, ascension].filter((action): action is WorldFieldAction => action !== null);
    return { context, menu: all.filter((action) => action !== context) };
};
