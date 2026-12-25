import { DB } from '../data/db';
import { OPEN_SKY_EXPLORES } from '../data/fieldRoadAtmosphere';
import { getFieldBiome, type FieldBiome } from '../systems/fieldBiome';
import { getVisibleFieldRoadAtmosphere, type FieldRoadAtmosphere } from '../systems/fieldRoadAtmosphere';
import type { Player } from '../types/index.js';
import { isBlindMap } from './challengeRules';
import { deriveSeed } from './seededRandom';

/**
 * 2026-12-25 지금 이 플레이어 위의 하늘 — 전투 무대 · 마을 · 사건 · 사망 · 계승 화면이 함께 읽는다. 걷던 지도(`player.fieldMap`)가 있으면
 * 그 지도의 씨앗이라 길 지도와 같은 하늘이고, 없는 곳(마을 · 혼돈의 심연 · 황금 왕국)은 탐험 `OPEN_SKY_EXPLORES`번마다 바뀐다.
 * 게임 난수 · 벽시계를 쓰지 않는다 — 다시 불러와도 같은 하늘이다.
 */
export interface VisibleSky extends FieldRoadAtmosphere {
    biome: FieldBiome;
    /** 하늘을 고른 씨앗 — 전투 무대가 땅 조각을 고를 때 이어 쓴다. */
    seed: number;
}

export type SkyPlayer = Pick<Player, 'loc' | 'fieldMap' | 'challengeModifiers' | 'stats'>;

export const getVisibleSky = (player: SkyPlayer): VisibleSky => {
    const loc = player.loc ?? '';
    const biome = getFieldBiome(loc, DB.MAPS[loc], isBlindMap(player));
    const seed = player.fieldMap?.loc === loc
        ? player.fieldMap.seed
        : deriveSeed(0, 'combat-stage-sky', loc, Math.floor((player.stats?.explores ?? 0) / OPEN_SKY_EXPLORES));
    return { biome, seed, ...getVisibleFieldRoadAtmosphere(player, { seed, loc }, biome) };
};
