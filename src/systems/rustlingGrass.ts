import { GOLD_TINT_SPECIES, RUSTLE_CHANCE } from '../data/companionLife.js';
import { DB } from '../data/db.js';
import type { FieldNodeLayout } from '../types/fieldNodeMap.js';
import type { FieldRoadLayout } from '../types/fieldRoad.js';
import type { Monster, Player } from '../types/index.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { planClimb } from './fieldClimb.js';
import { getFieldNodeLayout } from './fieldNodeState.js';
import { generateFieldRoad, isFieldRoadActive } from './fieldRoad.js';

/**
 * 흔들리는 풀숲(2026-12-31, COMPANION_LOOP_SPEC §7.3) — 드물게 지도 한 장에 조우가 터지는 풀숲 한 칸이 흔들리고, 그 조우의 일반 몬스터는 색이 다르다.
 * 자리는 지도 씨앗의 도메인 난수다. 게임 난수 · 수치 · 보상 · 데려올 확률을 바꾸지 않는다. 그 칸을 비켜 가도 같은 조우라 색은 그대로다.
 */

export interface RustleSpot {
    readonly tile: number;
    readonly nodeId: number;
}

/** 이 지도에서 흔들리는 칸 — 대부분의 지도에는 없다. 무리가 서는 층은 뺀다 */
export const planRustle = (layout: FieldNodeLayout, road: FieldRoadLayout): RustleSpot | null => {
    const roll = createDomainRandom(layout.seed, layout.loc, 'road', 'rustle');
    if (roll() >= RUSTLE_CHANCE) return null;
    const { packFloors } = planClimb(layout);
    const spots = Object.entries(road.meetTiles ?? {})
        .map(([tile, nodeId]) => ({ tile: Number(tile), nodeId }))
        .filter(({ nodeId }) => layout.nodes[nodeId].kind === 'encounter' && !packFloors.includes(layout.nodes[nodeId].row));
    return spots[Math.floor(roll() * spots.length)] ?? null;
};

/** 흔들리는 칸을 볼 수 있는 플레이어인가 — 길 지도를 그리지 않으면 흔들림도 색도 없다. 오늘의 시련에도 없다 */
export const hasRustle = (player: Pick<Player, 'settings' | 'trialRun'>, loc: string | null | undefined): boolean => (
    isFieldRoadActive(player, loc) && !isTrialPlayer(player)
);

const isPlainFoe = (enemy: Monster): boolean => (
    !enemy.isBoss && !enemy.isElite && !enemy.huntChampion && !enemy.climbGuardian && !enemy.phase2 && !enemy.phase3
);

/** 막 나타난 적 — 흔들리던 자리의 일반 몬스터면 색이 다르다. 아니면 같은 참조다 */
export const tintRustled = (player: Player, enemy: Monster): Monster => {
    const field = player.fieldMap;
    if (!field || field.loc !== player.loc || !hasRustle(player, field.loc) || !isPlainFoe(enemy)) return enemy;
    const layout = getFieldNodeLayout(field, DB.MAPS[field.loc]);
    return planRustle(layout, generateFieldRoad(layout))?.nodeId === field.pos ? { ...enemy, tinted: true } : enemy;
};

/** 색이 다른 그림의 CSS 클래스 */
export const getTintClass = (species: string): string => (GOLD_TINT_SPECIES.includes(species) ? 'is-tint-gold' : 'is-tint-violet');
