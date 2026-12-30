import { BALANCE } from '../data/constants';
import { DB } from '../data/db';
import type { GameMap } from '../types/map';

/** 지역 레벨 — 배열이면 첫 값, 읽을 수 없으면 1 */
export const getFieldRegionLevel = (mapData: GameMap): number => {
    const raw = Array.isArray(mapData.level) ? mapData.level[0] : mapData.level;
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
};

/**
 * 미믹이 나올 수 있는 지역인가 — 초반 구간(지역 레벨 ≤ `EARLY_ELITE_LEVEL_CAP`)의 상자는 미믹이 아니다(2026-12 소유자 결정
 * "초반 구간은 미믹 없음"). 1회차 Lv5 전 사망의 대부분이 고요한 숲 미믹이었다(원장 §202). 판정은 지역 데이터만 읽고 난수를 쓰지 않는다.
 */
export const isFieldMimicRegion = (loc: string): boolean => {
    const mapData: GameMap | undefined = DB.MAPS[loc];
    return mapData ? getFieldRegionLevel(mapData) > BALANCE.EARLY_ELITE_LEVEL_CAP : false;
};
