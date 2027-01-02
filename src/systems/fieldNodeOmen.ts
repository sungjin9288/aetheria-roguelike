import { BALANCE } from '../data/constants';
import { DB } from '../data/db';
import { createDomainRandom } from '../utils/seededRandom';
import { isTrialPlayer } from '../utils/trialPlayer';
import { withoutClimbRoleOmens } from './fieldClimb';
import { getFieldNodeLayout } from './fieldNodeState';
import type { FieldNodeLayout, FieldNodeOmen } from '../types/fieldNodeMap';
import type { GameMap } from '../types/map';
import type { Player } from '../types/player';

/**
 * 2026-12 랜드마크 노드(원장 §204, 소유자 결정 "정예 · 모닥불 · 사건 기척", 노드 지도 규칙 §2 (나) 기척 편향).
 * 지도마다 조우 노드 몇 개에 기척 하나를 단다. 기척은 결과를 고정하지 않는다 — 그 노드에서 하는 탐험 한 번의 이미 있는 추첨 문턱만
 * 바꾼다(정예 추첨 · 모닥불 · 사건과 정찰). 새 추첨이 없으므로 기척이 있든 없든 그 탐험의 난수 소비는 같다.
 * 자리 · 종류는 지도 씨앗의 도메인 난수(`'omen'`)라 모양 · 종류 배정과 서로 밀지 않고, 다시 불러와도 같다. 노드 객체에는 싣지 않는다.
 */

export interface FieldNodeOmenEffects {
    /** 일반 조우의 정예 추첨 문턱에 더하는 값 */
    readonly eliteChance: number;
    /** 모닥불 문턱에 더하는 값 */
    readonly campfireChance: number;
    /** 사건 · 정찰 문턱 배율 */
    readonly events: number;
}

const EFFECTS: Readonly<Record<FieldNodeOmen, FieldNodeOmenEffects>> = BALANCE.FIELD_NODE_OMEN_EFFECTS;
const NO_EFFECT: FieldNodeOmenEffects = { eliteChance: 0, campfireChance: 0, events: 1 };

/** 기척 종류 — 화면의 표시 순서이기도 하다. */
export const FIELD_NODE_OMENS: readonly FieldNodeOmen[] = ['elite', 'campfire', 'event'];

export const getFieldNodeOmenEffects = (omen: FieldNodeOmen | null | undefined): FieldNodeOmenEffects => (
    omen ? EFFECTS[omen] : NO_EFFECT
);

const mapLevel = (mapData: GameMap): number => {
    const numeric = Number(Array.isArray(mapData.level) ? mapData.level[0] : mapData.level);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
};

/**
 * 이 여정 · 지역에 붙을 수 있는 기척 — 정예는 초반 구간(`EARLY_ELITE_LEVEL_CAP` 이하, Wave 28 · 115)과 모든 적이 이미 정예인
 * 강적의 길(`eliteOnly`)에서 붙지 않는다(지도 성격 '정예'와 같은 제한). 모닥불은 모닥불이 나오는 던전 지역에만 붙는다.
 * 오늘의 시련은 날짜가 지도를 정하므로 기척이 없다.
 */
export const getAvailableFieldNodeOmens = (
    player: Pick<Player, 'challengeModifiers' | 'trialRun'> | null | undefined,
    mapData: GameMap,
): FieldNodeOmen[] => {
    if (isTrialPlayer(player)) return [];
    return FIELD_NODE_OMENS.filter((omen) => {
        if (omen === 'elite') {
            return mapLevel(mapData) > BALANCE.EARLY_ELITE_LEVEL_CAP && !player?.challengeModifiers?.includes('eliteOnly');
        }
        if (omen === 'campfire') return mapData.type === 'dungeon';
        return true;
    });
};

const omenCache = new Map<string, ReadonlyMap<number, FieldNodeOmen>>();
const OMEN_CACHE_LIMIT = 16;

/**
 * 지도의 기척 — 노드 번호 → 기척. 조우 노드에만, 한 층에 하나만 둔다(같은 층의 다른 노드로 피해 갈 수 있다).
 * 개수는 `FIELD_NODE_OMENS_MIN` ~ `_MAX`이고 붙을 수 있는 종류 · 자리 수를 넘지 않는다. 종류는 서로 다르다.
 */
export const getFieldNodeOmens = (
    layout: Pick<FieldNodeLayout, 'loc' | 'seed' | 'nodes'>,
    available: readonly FieldNodeOmen[],
): ReadonlyMap<number, FieldNodeOmen> => {
    const key = `${layout.loc}|${layout.seed}|${layout.nodes.length}|${layout.nodes.map((node) => node.kind).join(',')}|${available.join(',')}`;
    const cached = omenCache.get(key);
    if (cached) return cached;
    const rng = createDomainRandom(layout.seed, layout.loc, 'node-map', 'omen');
    const span = BALANCE.FIELD_NODE_OMENS_MAX - BALANCE.FIELD_NODE_OMENS_MIN + 1;
    const wanted = BALANCE.FIELD_NODE_OMENS_MIN + Math.floor(rng() * span);
    // 중간 층은 언제나 노드 2 ~ 3개다(노드 지도 규칙 §1) — 같은 층의 다른 노드로 피해 갈 수 있다(계약이 잡는다).
    const spots = layout.nodes.filter((node) => node.kind === 'encounter').map((node) => node.id);
    const kinds = [...available];
    const usedRows = new Set<number>();
    const omens = new Map<number, FieldNodeOmen>();
    while (omens.size < wanted && spots.length > 0 && kinds.length > 0) {
        const nodeId = spots.splice(Math.floor(rng() * spots.length), 1)[0];
        const row = layout.nodes[nodeId].row;
        if (usedRows.has(row)) continue;
        usedRows.add(row);
        omens.set(nodeId, kinds.splice(Math.floor(rng() * kinds.length), 1)[0]);
    }
    if (omenCache.size >= OMEN_CACHE_LIMIT) omenCache.delete(omenCache.keys().next().value as string);
    omenCache.set(key, omens);
    return omens;
};

type OmenPlayer = Pick<Player, 'loc' | 'fieldMap' | 'challengeModifiers' | 'trialRun' | 'settings'> | null | undefined;

/** 지금 지도의 기척 — 화면이 읽는다. 지금 지역의 지도가 아니면 빈 표다. 숲 조각의 제단에는 달지 않는다(제단은 탐험하지 않는다). */
export const getFieldMapOmens = (
    player: OmenPlayer,
): ReadonlyMap<number, FieldNodeOmen> => {
    const field = player?.fieldMap;
    const mapData = field ? DB.MAPS[field.loc] : undefined;
    if (!field || !mapData || field.loc !== player?.loc) return new Map();
    return withoutClimbRoleOmens(player, getFieldNodeOmens(getFieldNodeLayout(field, mapData), getAvailableFieldNodeOmens(player, mapData)));
};

/**
 * 지금 탐험에 걸린 기척 — 지금 지역의 지도에서 기척이 붙은 조우 노드에 서 있을 때. 조우 노드의 탐험은 그 노드에 선 채 일어난다
 * (`fieldActions`가 처리할 일을 비운 뒤 `explore()`를 부르고, 위치는 그대로다).
 */
export const getActiveFieldNodeOmen = (
    player: OmenPlayer,
): FieldNodeOmen | null => {
    const field = player?.fieldMap;
    if (!field) return null;
    return getFieldMapOmens(player).get(field.pos) ?? null;
};

export const getActiveFieldNodeOmenEffects = (
    player: OmenPlayer,
): FieldNodeOmenEffects => getFieldNodeOmenEffects(getActiveFieldNodeOmen(player));
