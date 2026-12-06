import { BALANCE } from '../data/constants';
import { deriveSeed } from '../utils/seededRandom';
import { createFieldNodeState } from './fieldNodeState';
import type { FieldMapState } from '../types/fieldMap';
import type { GameMap } from '../types/map';
import type { Player } from '../types/player';

/**
 * 사냥 지역 지도의 대상 · 씨앗 · 새 지도(2026-11 지역 지도 걷기 → 2026-12 노드 지도). 순수 함수이고 게임 난수를 쓰지 않는다.
 * 노드 지도의 걷기는 `fieldNodeState.ts` · `fieldNodeWalk.ts`, 걷기 전이는 리듀서 `AT.FIELD_STEP`이 소유한다.
 */

/**
 * 지도를 쓰는 지역 — 목록(`BALANCE.FIELD_MAP_REGIONS`, 3단계부터 사냥 지역 전부) 안의 사냥 지역(혼돈의 심연처럼 층이 있는
 * 지역은 대상 아님). 목록은 부를 때마다 읽는다 — 시험이 지도가 아닌 지역의 탐험 경로를 보려고 목록을 비울 수 있다.
 */
export const isFieldMapRegion = (loc: string | null | undefined, mapData: GameMap | null | undefined): boolean => (
    typeof loc === 'string'
    && (BALANCE.FIELD_MAP_REGIONS as readonly string[]).includes(loc)
    && Boolean(mapData)
    && mapData!.type !== 'safe'
    && mapData!.level !== 'infinite'
);

const toCount = (value: unknown): number => Math.max(0, Math.trunc(Number(value) || 0));
const explores = (player: Pick<Player, 'stats'>) => toCount(player.stats?.explores);

/**
 * 지도 씨앗 — 평생 탐험 수 · 지역 · 순번에 여정(계정 장부의 사망 수 · 계승 단계)을 더한다(2026-11-24 소유자 결정
 * "사망하면 새 지도"). 순번은 사망 · 계승에서 1로 돌아가고 평생 탐험 수는 탐험 없이 상자로 걸어가 죽으면 그대로라,
 * 여정을 넣지 않던 동안 다음 여정이 같은 지도 · 같은 미믹 상자를 받았다(원장 §185.1 · §189). 둘 다 0인 첫 여정은
 * 이전 씨앗 그대로다 — 첫 여정의 지도 · 시험 고정값이 움직이지 않는다. 저장된 값만 읽으므로 다시 불러와도 같은 지도다.
 */
const getFieldMapSeed = (player: Pick<Player, 'stats' | 'meta'>, loc: string, seq: number): number => {
    const deaths = toCount(player.stats?.deaths);
    const rank = toCount(player.meta?.prestigeRank);
    return deaths === 0 && rank === 0
        ? deriveSeed(explores(player), loc, 'field-map', seq)
        : deriveSeed(explores(player), loc, 'field-map', seq, 'journey', deaths, rank);
};

/** 새 지도 — 방문마다 새로 만든다(순번). */
export const createFieldMapState = (player: Pick<Player, 'stats' | 'meta' | 'fieldMap'>, loc: string): FieldMapState => {
    const previous = player.fieldMap;
    const seq = toCount(previous?.seq) + 1;
    const seed = getFieldMapSeed(player, loc, seq);
    return createFieldNodeState({ loc, seq, seed });
};

/**
 * 다른 지역에 들어설 때의 지도 상태 — 지도 지역이면 새 지도(방문마다 새로), 아니면 이전 지도를 처리할 일 없이 남긴다
 * (순번이 다음 지도로 이어진다).
 */
export const getFieldMapOnArrival = (
    player: Pick<Player, 'stats' | 'meta' | 'fieldMap'>,
    loc: string,
    mapData: GameMap | null | undefined,
): FieldMapState | null | undefined => {
    if (mapData && isFieldMapRegion(loc, mapData)) return createFieldMapState(player, loc);
    return player.fieldMap ? { ...player.fieldMap, pending: null } : player.fieldMap;
};
