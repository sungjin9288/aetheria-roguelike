import { BALANCE } from '../data/constants';
import { DB } from '../data/db';
import { getFieldBiome } from '../systems/fieldBiome';
import { isFieldMimicRegion } from '../systems/fieldChest';
import { createFieldMapState } from '../systems/fieldMapWalk';
import { planNodeChestRoute } from '../systems/fieldNodeWalk';
import { getFieldTraitOffer } from '../systems/fieldTrait';
import { getAreaBossName } from '../utils/bossGauge';
import type { FieldMapState } from '../types/fieldMap';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { Player } from '../types/player';

/**
 * 지역 지도 QA 시드(`seedFieldMapScenario` · `seedNodeMapScenario`)의 지도 모양 — 2026-12 칸 지도 정리부터 노드 지도다.
 * 프로덕션 번들에서는 테스트 API와 함께 빠진다. 모두 상자가 가장 많은 길(`planNodeChestRoute` — 하루 자동 탐험의 길)을 쓴다.
 *   biome: 숲이 아닌 바이옴의 지도 지역(구역 보스가 있는 첫 지역) · summit: 그 길로 올라 꼭대기 마당에 선 지도
 *   mimic: 그 길의 첫 상자를 막 연 자리 · besideChest: 그 상자 바로 아래 노드(처리할 일 없음)
 *   trait: 지도 갈래 카드가 셋이고 정예가 많은 지도가 있는 지역
 */

const sorted = (ids: readonly number[]): number[] => [...new Set(ids)].sort((a, b) => a - b);

/** 입구에서 상자가 가장 많은 길로 첫 상자까지 — 지나는 노드(입구 제외, 상자 포함). 상자가 없으면 null */
const routeToFirstChest = (layout: FieldNodeLayout): number[] | null => {
    const route = planNodeChestRoute(layout, layout.entrance);
    const at = route.findIndex((id) => layout.nodes[id]?.kind === 'chest');
    return at < 0 ? null : route.slice(0, at + 1);
};

const chestIdsOf = (layout: FieldNodeLayout, ids: readonly number[]): number[] => sorted(ids.flatMap((id) => {
    const chestId = layout.nodes[id]?.chestId;
    return chestId === undefined ? [] : [chestId];
}));

/** 숲이 아닌 바이옴이고 구역 보스가 있는 첫 지도 지역(선언 레벨이 수인 곳) */
export const pickFieldQaBiomeRegion = (): string | null => BALANCE.FIELD_MAP_REGIONS.find((loc) => {
    const mapData = DB.MAPS[loc];
    return Boolean(mapData) && typeof mapData.level === 'number' && getAreaBossName(mapData) !== null
        && getFieldBiome(loc, mapData) !== 'forest';
}) ?? null;

/** 미믹이 나올 수 있는 첫 지도 지역 — 초반 구간 지역의 상자는 미믹이 아니다(`isFieldMimicRegion`) */
export const pickFieldQaMimicRegion = (): string | null => BALANCE.FIELD_MAP_REGIONS.find((loc) => {
    const mapData = DB.MAPS[loc];
    return Boolean(mapData) && typeof mapData.level === 'number' && isFieldMimicRegion(loc);
}) ?? null;

/** 지금 지도의 패가 세 장이고 정예가 많은 지도가 든 첫 지역(글이 가장 긴 화면) */
export const pickFieldQaTraitRegion = (player: Player): string | null => BALANCE.FIELD_MAP_REGIONS.find((loc) => {
    const mapData = DB.MAPS[loc];
    if (!mapData || typeof mapData.level !== 'number') return false;
    const offer = getFieldTraitOffer(player, createFieldMapState({ stats: player.stats, meta: player.meta, fieldMap: null }, loc), mapData);
    return offer.length === 3 && offer.includes('elite');
}) ?? null;

/** 상자가 가장 많은 길로 올라 꼭대기 마당에 선 지도 — 지나온 상자는 열렸다 */
export const buildFieldQaSummitMap = (field: FieldMapState, layout: FieldNodeLayout): FieldMapState => {
    const route = planNodeChestRoute(layout, layout.entrance);
    return {
        ...field,
        pos: layout.summit,
        visited: sorted([layout.entrance, ...route]),
        openedChests: chestIdsOf(layout, route),
    };
};

/** 그 길의 첫 상자를 막 연 자리 — 그 상자에서 미믹이 깨어나 처리할 일로 남았다 */
export const buildFieldQaMimicMap = (field: FieldMapState, layout: FieldNodeLayout): FieldMapState | null => {
    const route = routeToFirstChest(layout);
    const chestId = route ? layout.nodes[route[route.length - 1]]?.chestId : undefined;
    if (!route || chestId === undefined) return null;
    return {
        ...field,
        pos: route[route.length - 1],
        visited: sorted([layout.entrance, ...route]),
        openedChests: [chestId],
        pending: { kind: 'mimic', chestId },
    };
};

/** 열지 않은 상자 바로 아래 노드에 선 지도 — 다음 한 걸음이 그 상자다(처리할 일 없음) */
export const buildFieldQaBesideChestMap = (field: FieldMapState, layout: FieldNodeLayout): FieldMapState | null => {
    const route = routeToFirstChest(layout);
    if (!route) return null;
    const before = route.slice(0, -1);
    return {
        ...field,
        pos: before.length > 0 ? before[before.length - 1] : layout.entrance,
        visited: sorted([layout.entrance, ...before]),
    };
};
