import type { FieldRoadTime, FieldRoadWeather } from '../data/fieldRoadAtmosphere';
import type { FieldBiome } from '../systems/fieldBiome';
import { isForestSliceActive } from '../systems/forestSlice';
import type { Player } from '../types/index.js';
import { isBlindMap } from './challengeRules';
import { deriveSeed } from './seededRandom';
import { getVisibleSky, type SkyPlayer } from './visibleSky';

/**
 * 2026-12 전투 무대의 자리 — 어느 바이옴의 땅에서, 어느 하늘 아래 싸우는가. 하늘은 길 지도와 같고(`utils/visibleSky`),
 * 땅은 지금 선 노드마다 다르다. 게임 난수 · 벽시계를 쓰지 않는다 — 다시 불러와도 같은 자리다.
 * 지도가 없는 곳(혼돈의 심연 · 황금 왕국 · 이야기 전투)은 그 지역의 바이옴이고, 위치를 가린 회차면 어디인지 말하지 않는 폐허다(길 지도와 같은 규칙).
 */
export interface CombatStageSetting {
    biome: FieldBiome;
    seed: number;
    time: FieldRoadTime;
    weather: FieldRoadWeather;
    /** 땅과 나무를 한 단계 가라앉힌다(숲 조각, 설계서 L1) — 싸움이 끝나는 순간에도 색이 바뀌지 않게 자리와 함께 정한다 */
    toned?: boolean;
}

export type CombatStagePlayer = SkyPlayer & Pick<Player, 'settings' | 'trialRun'>;

/** 지도와 무대의 땅 · 나무를 가라앉히는가 — 새 전투가 선 지역에서만이고, 위치를 가린 회차는 그대로다. */
export const isGroundToned = (player: CombatStagePlayer): boolean => isForestSliceActive(player) && !isBlindMap(player);

export const getCombatStageSetting = (player: CombatStagePlayer): CombatStageSetting => {
    const { biome, seed, time, weather } = getVisibleSky(player);
    const spot = player.fieldMap?.loc === player.loc ? player.fieldMap?.pos : player.stats?.explores;
    return { biome, seed: deriveSeed(seed, 'combat-stage-spot', spot ?? 0), time, weather, ...(isGroundToned(player) ? { toned: true } : {}) };
};
