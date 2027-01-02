import { DB } from '../data/db.js';
import {
    WANDERER_FAR_LEVEL, WANDERER_IDS, WANDERER_ROAD_CHANCE, WANDERER_STAY_EXPLORES, WANDERERS, type WandererId, type WandererMood, type WandererPlace,
} from '../data/wanderers.js';
import type { FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { FieldRoadLayout } from '../types/fieldRoad.js';
import type { Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { getWalkableFieldTiles } from './fieldTileWalk.js';

/**
 * 떠도는 모험가(2026-12-30, SHARED_WORLD_PLAN §4) — 지금 어느 마을 · 어느 길에 누가 서 있는가. 표시만이다: 마을은 탐험 수, 길은 지도 씨앗의 도메인
 * 난수로 정해 다시 불러와도 같고, 게임 난수 · 세이브 · 걷는 칸을 건드리지 않는다. 위치를 가린 회차와 오늘의 시련에는 없다.
 */

type WandererPlayer = Pick<Player, 'level' | 'stats' | 'meta' | 'challengeModifiers' | 'trialRun'>;

const canMeet = (player: Pick<Player, 'challengeModifiers' | 'trialRun'>): boolean => !isBlindMap(player) && !isTrialPlayer(player);

// 길 화면도 이 파일을 읽는다 — 마을의 격자(`townMaps.ts`)를 끌어오지 않는다
const TOWNS = Object.keys(DB.MAPS).filter((loc) => DB.MAPS[loc].type === 'safe');

/** 그 안전지대에 머무는 떠돌이(최대 `count`명) — 탐험 `WANDERER_STAY_EXPLORES`번마다 자리를 옮긴다. 첫 사람은 마을마다 다르다 */
export const getTownWanderers = (player: WandererPlayer, loc: string, count: number): readonly WandererId[] => {
    const town = TOWNS.indexOf(loc);
    if (town < 0 || !canMeet(player)) return [];
    const stay = Math.floor((player.stats?.explores ?? 0) / WANDERER_STAY_EXPLORES);
    const order = WANDERER_IDS
        .map((id) => ({ id, at: createDomainRandom(stay, 'wanderer', 'town', id)() }))
        .sort((a, b) => a.at - b.at)
        .map(({ id }) => id);
    return Array.from({ length: Math.min(count, order.length) }, (_, index) => order[(town + index) % order.length]);
};

export interface RoadWanderer {
    readonly id: WandererId;
    /** 선 칸 — 길 바로 옆의 빈 풀밭이다 */
    readonly tile: number;
    /** 길이 있는 쪽 */
    readonly facing: 'left' | 'right';
}

// 입구의 돌기둥과 꼭대기 마당을 비켜 선다(지도 높이의 비율)
const ROAD_SPAN = [0.2, 0.8] as const;
// 노드에 선 상자 · 제단 · 모닥불과 겹치지 않게 비우는 칸
const NODE_CLEARANCE = 2;

const isClear = (width: number, tile: number, others: readonly number[], gap: number): boolean => others.every((other) => (
    Math.max(Math.abs((tile % width) - (other % width)), Math.abs(Math.floor(tile / width) - Math.floor(other / width))) >= gap
));

/** 이 길 지도에 서 있는 떠돌이 — 셋에 한 장쯤이다. `solid`는 이미 무엇이 있는 칸(`getSolidRoadTiles`)이다. 굴은 어두워 부르지 않는다 */
export const getRoadWanderer = (
    player: WandererPlayer, layout: Pick<FieldNodeLayout, 'loc' | 'seed'>, road: FieldRoadLayout, solid: ReadonlySet<number>,
): RoadWanderer | null => {
    if (!canMeet(player)) return null;
    const rng = createDomainRandom(layout.seed, layout.loc, 'wanderer', 'road');
    if (rng() >= WANDERER_ROAD_CHANCE) return null;
    const { width, nodeTiles, spurs = [], torches = [], land } = road;
    const walkable = getWalkableFieldTiles(road);
    const summit = Math.floor(nodeTiles[nodeTiles.length - 1] / width);
    // 길동무가 바뀌면 열리고 닫히는 샛길 · 땅의 규칙은 늘 비켜 선다 — 서 있는 자리가 도중에 옮겨 가지 않는다
    const kept = [
        ...nodeTiles, ...torches.map(({ tile }) => tile), ...spurs.flatMap(({ gateTile, cacheTile }) => [gateTile, cacheTile]),
        ...(land ? [...land.ice, ...land.rocks, ...(land.device ? [land.device.tile] : [])] : []),
    ];
    const spots = [...new Set(Object.values(road.edgeRoutes).flat())].sort((a, b) => a - b).flatMap((at) => {
        const row = Math.floor(at / width) / summit;
        if (row < ROAD_SPAN[0] || row > ROAD_SPAN[1]) return [];
        return ([-1, 1] as const).flatMap((side) => {
            const tile = at + side;
            const inside = Math.floor(tile / width) === Math.floor(at / width) && tile % width > 0 && tile % width < width - 1;
            return inside && !walkable.has(tile) && !solid.has(tile) && isClear(width, tile, kept, NODE_CLEARANCE)
                ? [{ tile, facing: side < 0 ? 'right' as const : 'left' as const }] : [];
        });
    });
    const id = WANDERER_IDS[Math.floor(rng() * WANDERER_IDS.length)];
    const spot = spots[Math.floor(rng() * spots.length)];
    return spot ? { id, ...spot } : null;
};

const getMood = (player: WandererPlayer): WandererMood => {
    if ((player.level ?? 1) >= WANDERER_FAR_LEVEL) return 'far';
    return (player.stats?.deaths ?? 0) > 0 || (player.meta?.prestigeRank ?? 0) > 0 ? 'returned' : 'fresh';
};

/** 곁에 섰을 때의 한마디 */
export const getWandererLine = (player: WandererPlayer, id: WandererId, place: WandererPlace): string => WANDERERS[id].lines[place][getMood(player)];
