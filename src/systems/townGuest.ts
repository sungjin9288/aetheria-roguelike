import { TOWN_GUESTS, TOWN_GUEST_IDS, type TownGuestId } from '../data/townLife.js';
import { DB } from '../data/db.js';
import type { FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { buildFieldRoadTilemap, canClearTile } from '../utils/fieldRoadScene.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { planCaveTorches } from './caveTorch.js';
import { getFieldBiome } from './fieldBiome.js';
import { getFieldLandTiles, planFieldLand } from './fieldLand.js';
import { generateFieldRoad } from './fieldRoad.js';
import { findSideSpots, isSpotClear } from './fieldSideSpots.js';
import { planFieldSpurs } from './fieldSpur.js';
import { getTownGuests } from './townMeal.js';

/**
 * 데려오는 사람(2026-12-29, LIVING_LOOP_SPEC §3 · §6) — 안전지대마다 한 명이 가까운 사냥 지역의 위쪽 절반에 있다(빈 칸이 없으면 아래쪽). 굴에서는 횃불대 곁, 그 밖에서는 노드 바로
 * 옆의 빈 칸이다. 그 노드를 밟으면 함께 돌아온다. 자리는 지도 씨앗의 도메인 난수이고, `player.townGuests`는 런 범위다(사망 · 계승에서 비워진다).
 */

type GuestPlayer = Pick<Player, 'townGuests' | 'challengeModifiers' | 'trialRun'>;

export interface LostGuest {
    readonly id: TownGuestId;
    readonly nodeId: number;
    /** 선 칸 — 길이 아니다 */
    readonly tile: number;
}

interface GuestSpot {
    readonly nodeId: number;
    readonly tile: number;
}

/** 굴 — 위쪽 절반의 횃불대 */
const findTorchSpots = (layout: FieldNodeLayout): readonly GuestSpot[] => {
    const { torches = [] } = generateFieldRoad(layout);
    return planCaveTorches(layout).flatMap((nodeId) => torches.filter((torch) => torch.nodeId === nodeId));
};

/** 그 밖의 땅 — 노드 바로 옆의 빈 칸. 샛길 · 땅의 규칙이 선 칸과 닿지 않고, 물 위가 아니다(나무 · 바위는 화면이 비켜 그린다) */
const findRoadsideSpots = (layout: FieldNodeLayout): readonly GuestSpot[] => {
    const road = generateFieldRoad(layout);
    const taken = new Set([...getFieldLandTiles(planFieldLand(road, layout)), ...planFieldSpurs(road, layout).flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile])]);
    const tilemap = buildFieldRoadTilemap(road);
    return findSideSpots(road, layout, 1).filter(({ tiles }) => canClearTile(road, tilemap, tiles[0]) && isSpotClear(road.width, tiles, taken)).map(({ nodeId, tiles }) => ({ nodeId, tile: tiles[0] }));
};

/** 이 지도에서 길을 잃은 사람 — 이미 데려왔거나, 오늘의 시련 · 길 잃은 여행이면 없다(누구인지가 어디인지를 말한다) */
export const getLostGuest = (player: GuestPlayer, layout: FieldNodeLayout): LostGuest | null => {
    const id = TOWN_GUEST_IDS.find((one) => TOWN_GUESTS[one].lostIn === layout.loc);
    if (!id || isTrialPlayer(player) || isBlindMap(player) || getTownGuests(player).includes(id)) return null;
    const cave = getFieldBiome(layout.loc, DB.MAPS[layout.loc]) === 'cave';
    const all = cave ? findTorchSpots(layout) : findRoadsideSpots(layout);
    const upper = all.filter(({ nodeId }) => layout.nodes[nodeId].row > layout.rows / 2);
    // 물길이 많은 지도(고대 하수도 다섯 장에 한 장)는 위쪽에 빈 칸이 없다 — 그때만 아래쪽에 선다
    const spots = upper.length > 0 || cave ? upper : all;
    const rng = createDomainRandom(layout.seed, layout.loc, 'node-map', id);
    const spot = spots[Math.floor(rng() * spots.length)];
    return spot ? { id, nodeId: spot.nodeId, tile: spot.tile } : null;
};
