import { COMPANION_TEXT } from '../data/companions';
import { isWaryChest } from '../systems/companionScent';
import { DB } from '../data/db';
import { MSG } from '../data/messages';
import { getActiveClimbRole, getAltarOffer, isUnusedAltar, type ClimbNodeRole } from '../systems/fieldClimb';
import { isFieldDoorOpen } from '../systems/fieldDoor';
import { isGuardianWaiting, pickGuardianSpecies } from '../systems/fieldGuardian';
import { getAvailableFieldNodeOmens, getFieldNodeOmens } from '../systems/fieldNodeOmen';
import { isAtFieldNodeSummit } from '../systems/fieldNodeState';
import { canReachFieldNode, isFieldNodeKindVisible } from '../systems/fieldNodeWalk';
import { getAreaBossName, getBossGaugeValue, isAreaBossChallengeable } from './bossGauge';
import { getVisibleLocationName } from './challengeRules';
import { getClimbSummary, type ClimbSummaryLine } from './climbSummary';
import { getMapAccess } from './mapAccess';
import { isTrialPlayer } from './trialPlayer';
import type { FieldMapState } from '../types/fieldMap';
import type { FieldNodeColumn, FieldNodeKind, FieldNodeLayout, FieldNodeOmen } from '../types/fieldNodeMap';
import type { Player } from '../types/player';

/**
 * 2026-12 노드 지도 화면의 뷰모델(docs/design/overhaul-2026-12/NODE_MAP_RULES.md §2 · §3 · §4 · §7, 작업 단위 4). 표시만 한다 —
 * 걸음 · 마당의 고르기 판정은 리듀서(`FIELD_STEP` · `FIELD_SUMMIT`)가 소유하고, 여기서는 같은 판정 함수를 읽어 무엇을 그리고
 * 무엇을 누를 수 있는지만 정한다. 안개(정할 사항 3 (a)): 위치 · 길은 늘 보이고 종류는 밟은 가장 높은 층 + 안개 층 수 · 밟은 노드만 보인다.
 */

/** 보이는 종류 — 안개 속이면 `fog`, 길 지도의 조우 · 빈 길은 `wild`(둘을 가르지 않는다 — 조우는 걷다가 만난다) */
export type FieldNodeVisibleKind = FieldNodeKind | 'fog' | 'wild';

/** current = 지금 자리 · visited = 지나온 곳 · next = 바로 갈 수 있음 · ahead = 위로 닿을 수 있음 · closed = 위로 이어지지 않음(길 지도에서는 걸어서 돌아간다) */
export type FieldNodeViewState = 'current' | 'visited' | 'next' | 'ahead' | 'closed';

export interface FieldNodeViewNode {
    id: number;
    row: number;
    col: FieldNodeColumn;
    kind: FieldNodeVisibleKind;
    state: FieldNodeViewState;
    /** 기척(원장 §204) — 종류가 보이는 조우 노드에만. 안개 속이면 null(종류처럼 새지 않는다) */
    omen: FieldNodeOmen | null;
    /** 숲 조각의 자리(제단 · 무리) — 종류가 보이는 노드에만. 숲 조각이 서지 않으면 언제나 null이다 */
    role: ClimbNodeRole | null;
    /** 이미 쓴 제단 · 이미 밟은 무리 */
    roleSpent: boolean;
    /** 함께 걷는 길동무가 경계하는 상자(어둠의 길동무 · 미믹) — 없으면 거짓 */
    wary: boolean;
    /** 누르면 그 노드까지 걷는다(바로 위 층이면 한 걸음, 멀면 한 걸음씩) */
    tappable: boolean;
    label: string;
}

export interface FieldNodeViewEdge {
    from: number;
    to: number;
    /** 지나온 길 — 두 끝을 모두 밟았다 */
    walked: boolean;
}

export interface FieldSummitExitView {
    to: string;
    name: string;
    /** 들어갈 수 없는 이유 — 들어갈 수 있으면 null */
    blockedText: string | null;
}

export type FieldSummitDoorView =
    | { state: 'open'; bossName: string }
    | { state: 'closed'; bossName: string; gaugePct: number }
    | { state: 'none' };

export interface FieldSummitView {
    /** 꼭대기에 서 있고 처리할 일이 없다 — 고르기 카드를 그린다 */
    open: boolean;
    door: FieldSummitDoorView;
    exits: FieldSummitExitView[];
    /** 같은 지역의 새 지도 — 오늘의 시련에는 없다 */
    reclimb: boolean;
    /** 숲 조각의 꼭대기 지킴이 — 지금 도전할 수 있으면 그 종, 아니면 null */
    guardian: string | null;
    /** 숲 조각의 이번 등반 결산(고르기의 위쪽) — 적을 것이 없으면 비어 있다 */
    climb: readonly ClimbSummaryLine[];
}

export interface FieldNodeViewModel {
    rows: number;
    nodes: FieldNodeViewNode[];
    edges: FieldNodeViewEdge[];
    chestsOpened: number;
    /** 위로만 오를 때 한 번에 닿을 수 있는 상자 수 */
    chestsMax: number;
    /** 지도에 있는 상자 수 — 길 지도에서는 옆 갈래로 걸어가 모두 열 수 있다 */
    chestsTotal: number;
    summit: FieldSummitView;
}

const getNodeKindName = (kind: FieldNodeVisibleKind): string => MSG.FIELD_NODE_KIND_NAME[kind];

/** 숲 조각의 자리 — 그 노드가 맡은 일과, 이미 썼는가. 안개 속이면 말하지 않는다. */
const getNodeRole = (player: Player, field: FieldMapState, id: number, kind: FieldNodeVisibleKind): { role: ClimbNodeRole | null; roleSpent: boolean } => {
    const role = kind === 'fog' ? null : getActiveClimbRole(player, id);
    if (role === null) return { role, roleSpent: false };
    if (role === 'pack') return { role, roleSpent: field.visited.includes(id) };
    const choosing = id === field.pos && getAltarOffer(player) !== null;
    return { role, roleSpent: !choosing && !isUnusedAltar(player, id) };
};

const getRoleName = (role: ClimbNodeRole, spent: boolean): string => (
    role === 'altar' && spent ? MSG.SLICE_NODE_ALTAR_SPENT : MSG.SLICE_NODE_ROLE_NAME[role]
);

const getNodeLabel = (
    row: number, kind: FieldNodeVisibleKind, state: FieldNodeViewState, isEdgeRow: boolean, omen: FieldNodeOmen | null, roleName: string | null,
): string => {
    const name = roleName ?? (omen ? MSG.FIELD_NODE_OMEN_NAME[omen] : getNodeKindName(kind));
    const place = isEdgeRow ? name : MSG.FIELD_NODE_ROW_LABEL(row, name);
    return MSG.FIELD_NODE_ARIA(place, MSG.FIELD_NODE_STATE_LABEL[state]);
};

/**
 * 어둠 속의 노드(굴, LIVING_LOOP_SPEC §2) — 무엇이 있는지 그리지도 말하지도 않는다. 이미 밟은 곳은 아는 곳이라 그대로다.
 * 누를 수 있는지는 바꾸지 않는다 — 키보드 · 화면 읽기로도 어둠 속으로 걸어 들어간다.
 */
export const shadeFieldNode = (node: FieldNodeViewNode): FieldNodeViewNode => (
    node.state === 'current' || node.state === 'visited' ? node : {
        ...node, kind: 'fog', omen: null, role: null, roleSpent: false, wary: false,
        label: MSG.FIELD_NODE_ARIA(MSG.FIELD_NODE_ROW_LABEL(node.row, MSG.FIELD_NODE_DARK), MSG.FIELD_NODE_STATE_LABEL[node.state]),
    }
);

const getNodeState = (layout: FieldNodeLayout, field: FieldMapState, id: number): FieldNodeViewState => {
    if (id === field.pos) return 'current';
    if (field.visited.includes(id)) return 'visited';
    if (layout.nodes[field.pos]?.next.includes(id)) return 'next';
    return canReachFieldNode(layout, field.pos, id) ? 'ahead' : 'closed';
};

const getExitBlockedText = (
    player: Player, loc: string, to: string, seasonActive: boolean,
): string | null => {
    if (isTrialPlayer(player)) return null;
    const access = getMapAccess(DB.MAPS, loc, to, player.level || 1, seasonActive);
    if (!access.reason) return null;
    if (access.reason === 'level') return MSG.MOVE_LEVEL_REQUIRED(access.requiredLevel);
    return access.reason === 'season' ? MSG.MOVE_SEASON_ONLY : MSG.MOVE_NO_EXIT;
};

const getSummitDoor = (player: Player, loc: string): FieldSummitDoorView => {
    const mapData = DB.MAPS[loc];
    const bossName = getAreaBossName(mapData);
    if (!bossName) return { state: 'none' };
    if (isFieldDoorOpen(player, loc, mapData)) return { state: 'open', bossName };
    // 닫힌 문(정할 사항 7 (a)) — 게이지는 원정 HUD 칩에 이미 보이므로 새 정보를 드러내지 않는다. 시련은 마지막 지도에서만 문이 열린다.
    if (isTrialPlayer(player) || !isAreaBossChallengeable(mapData, player)) return { state: 'none' };
    return { state: 'closed', bossName, gaugePct: Math.round(getBossGaugeValue(player, loc) * 100) };
};

/**
 * 노드 지도 화면에 그릴 것. `canWalk`가 거짓(처리할 일 · 자동 진행 · 덮개 화면)이면 어떤 노드도 누를 수 없고,
 * 마당의 고르기도 처리할 일이 없을 때만 열린다.
 */
export const getFieldNodeViewModel = (
    player: Player,
    field: FieldMapState,
    layout: FieldNodeLayout,
    options: { canWalk: boolean; seasonActive: boolean; /** 길 지도 — 몬스터가 있는 자리를 말하지 않는다(WILD_WALK_PLAN §1) */ hideMonsters?: boolean },
): FieldNodeViewModel => {
    const mapData = DB.MAPS[field.loc];
    const omens = mapData ? getFieldNodeOmens(layout, getAvailableFieldNodeOmens(player, mapData)) : new Map<number, FieldNodeOmen>();
    const climber: Player = { ...player, fieldMap: field };
    const nodes = layout.nodes.map((node) => {
        const state = getNodeState(layout, field, node.id);
        const known: FieldNodeVisibleKind = isFieldNodeKindVisible(layout, field.pos, node.id, field.visited) ? node.kind : 'fog';
        const isEdgeRow = node.kind === 'entrance' || node.kind === 'summit';
        const held = getNodeRole(climber, field, node.id, known);
        const sign = known === 'encounter' && held.role === null ? omens.get(node.id) ?? null : null;
        const hidden = Boolean(options.hideMonsters);
        const kind: FieldNodeVisibleKind = hidden && (known === 'encounter' || known === 'path') ? 'wild' : known;
        const role = hidden && held.role === 'pack' ? null : held.role;
        const roleSpent = role !== null && held.roleSpent;
        const omen = hidden && sign === 'elite' ? null : sign;
        // 내려온 뒤에는 밟은 노드도 위쪽이면 고른다 — 막히면 단추만 쓰는 사람이 제자리에 갇힌다
        const wary = kind === 'chest' && state !== 'current' && state !== 'visited' && isWaryChest(climber, node.chestId);
        const label = getNodeLabel(node.row, kind, state, isEdgeRow, omen, role && getRoleName(role, roleSpent));
        const above = state === 'visited' && canReachFieldNode(layout, field.pos, node.id);
        return {
            id: node.id,
            row: node.row,
            col: node.col,
            kind,
            state,
            omen,
            role,
            roleSpent,
            tappable: options.canWalk && (state === 'next' || state === 'ahead' || above),
            wary,
            label: wary ? `${label}, ${COMPANION_TEXT.WARY}` : label,
        };
    });
    const visited = new Set(field.visited);
    const edges = layout.nodes.flatMap((node) => node.next.map((to) => ({
        from: node.id,
        to,
        walked: visited.has(node.id) && visited.has(to),
    })));
    const atSummit = isAtFieldNodeSummit(field, layout);
    const trial = isTrialPlayer(player);
    return {
        rows: layout.rows,
        nodes,
        edges,
        chestsOpened: field.openedChests.length,
        chestsMax: Math.max(layout.targets.chests, field.openedChests.length),
        chestsTotal: layout.nodes.filter((node) => node.kind === 'chest').length,
        summit: {
            open: atSummit && !field.pending,
            door: getSummitDoor(player, field.loc),
            exits: layout.exits.map((to) => ({
                to,
                name: trial ? MSG.FIELD_SUMMIT_TRIAL_NEXT : getVisibleLocationName(player, to) ?? to,
                blockedText: getExitBlockedText(player, field.loc, to, options.seasonActive),
            })),
            reclimb: !trial,
            guardian: isGuardianWaiting(climber) ? pickGuardianSpecies(mapData) : null,
            climb: atSummit ? getClimbSummary(climber) : [],
        },
    };
};
