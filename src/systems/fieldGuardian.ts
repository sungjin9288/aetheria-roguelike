import { BALANCE } from '../data/constants.js';
import { DB } from '../data/db.js';
import { MSG } from '../data/messages.js';
import { isEncounterBoss } from '../utils/bossPresence.js';
import { getSpeciesPower } from '../utils/enemyLevel.js';
import { spawnEnemy } from '../utils/exploreUtils.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import type { GameMap } from '../types/map.js';
import type { Monster, Player } from '../types/index.js';
import { readClimbRecord } from './climbRecord.js';
import { isFieldDoorOpen } from './fieldDoor.js';
import { getFieldNodeLayout, isAtFieldNodeSummit } from './fieldNodeState.js';
import { isForestSliceActive } from './forestSlice.js';

/**
 * 숲 조각의 지도가 세우는 적(2026-12-28, FOREST_SLICE_SPEC §5 자리 · §6-3) — 꼭대기 지킴이와 무리의 우두머리. 탐험이 아니라 지도가 정한 싸움이라
 * 종 · 개체의 난수는 지도 씨앗의 도메인 난수다(탐험 난수를 쓰지 않는다). 접두어 · 정예 · 보스가 아닌 그 지역의 일반 종이다.
 *
 * 지킴이 — 보스 문이 닫힌 꼭대기 마당에서 등반마다 한 번 맞설 수 있다. 싸우지 않고
 * 떠나도 된다. 보스 · 정예가 아니다: 보스 보상 · 정예 칭호 · 토벌 의뢰 · 구역 보스 기록을 건드리지 않는다.
 */

const RULES = BALANCE.FOREST_SLICE;
const noop = () => undefined;

/** 그 지역의 일반 종 — 조우 풀에서 보스를 뺀 것(지역 목록 순서). */
const listOrdinarySpecies = (mapData: GameMap | null | undefined): string[] => (
    (mapData?.monsters ?? []).filter((name) => mapData && DB.MONSTERS?.[name] && !isEncounterBoss(name, mapData))
);

/** 지킴이의 종 — 그 지역 일반 종 가운데 가장 강한 종(생명 × 공격력 배율). 같으면 지역 목록에서 앞선 종이다. */
export const pickGuardianSpecies = (mapData: GameMap | null | undefined): string | null => (
    listOrdinarySpecies(mapData).reduce<string | null>((best, name) => (best === null || getSpeciesPower(name) > getSpeciesPower(best) ? name : best), null)
);

/**
 * 지금 선 무리 노드의 우두머리 — 그 지역 일반 종 하나(고르게 뽑는다)이고 지역 레벨 그대로다. 같은 지도의 같은 노드면 언제나 같은 종이다.
 * 동료는 등장할 때 붙는다(`stampSliceEnemy`). 지역에 일반 종이 없으면 null.
 */
export const buildClimbPackLeader = (player: Player): Monster | null => {
    const field = player.fieldMap;
    const mapData = player.loc ? DB.MAPS[player.loc] : undefined;
    const species = listOrdinarySpecies(mapData);
    if (!field || !mapData || species.length === 0) return null;
    const rng = createDomainRandom(field.seed, field.loc, 'climb-pack-leader', field.pos);
    const storyMonster = species[Math.floor(rng() * species.length)];
    const { mStats } = spawnEnemy(mapData, player, player.relics || [], { addLog: noop }, { storyMonster, rng });
    return mStats ? { ...mStats, climbPack: true } : null;
};

/** 지금 지킴이에게 도전할 수 있는가 — 꼭대기 마당에 섰고, 보스 문이 닫혔고, 이 지도에서 아직 도전하지 않았다. */
export const isGuardianWaiting = (player: Player | null | undefined): boolean => {
    const field = player?.fieldMap;
    const mapData = player?.loc ? DB.MAPS[player.loc] : undefined;
    if (!player || !field || !mapData || field.loc !== player.loc || !isForestSliceActive(player)) return false;
    return isAtFieldNodeSummit(field, getFieldNodeLayout(field, mapData))
        && !isFieldDoorOpen(player, field.loc, mapData)
        && readClimbRecord(field).guardian === undefined
        && pickGuardianSpecies(mapData) !== null;
};

/** 지킴이 개체 — 지역 레벨의 그 종에 생명 ×`GUARDIAN_HP_MULT`, 경험 · 골드 ×`GUARDIAN_REWARD_MULT`. 공격력은 그대로다. 동료는 등장할 때 붙는다(`stampSliceEnemy`). */
export const buildClimbGuardian = (player: Player): Monster | null => {
    const field = player.fieldMap;
    const mapData = player.loc ? DB.MAPS[player.loc] : undefined;
    const species = pickGuardianSpecies(mapData);
    if (!field || !mapData || !species) return null;
    const rng = createDomainRandom(field.seed, field.loc, 'climb-guardian');
    const { mStats } = spawnEnemy(mapData, player, player.relics || [], { addLog: noop }, { storyMonster: species, rng });
    if (!mStats) return null;
    return {
        ...mStats,
        name: MSG.SLICE_GUARDIAN_NAME(species),
        hp: Math.floor(mStats.hp * RULES.GUARDIAN_HP_MULT),
        maxHp: Math.floor(mStats.maxHp * RULES.GUARDIAN_HP_MULT),
        exp: Math.floor(mStats.exp * RULES.GUARDIAN_REWARD_MULT),
        gold: Math.floor(mStats.gold * RULES.GUARDIAN_REWARD_MULT),
        climbGuardian: true,
    };
};
