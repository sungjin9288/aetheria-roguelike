import type { FieldRoadTime, FieldRoadWeather } from '../data/fieldRoadAtmosphere';
import type { FieldBiome } from '../systems/fieldBiome';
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
}

export type CombatStagePlayer = SkyPlayer;

export const getCombatStageSetting = (player: CombatStagePlayer): CombatStageSetting => {
    const { biome, seed, time, weather } = getVisibleSky(player);
    const spot = player.fieldMap?.loc === player.loc ? player.fieldMap?.pos : player.stats?.explores;
    return { biome, seed: deriveSeed(seed, 'combat-stage-spot', spot ?? 0), time, weather };
};
