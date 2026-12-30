import { DB } from '../data/db.js';
import type { Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { getCompanionLedger, isCompanionSpecies } from './companion.js';

/**
 * 지역의 얼굴들(COMPANION_LOOP_SPEC §7.1) — 그 지역에 사는 종(길동무 표에 있는 종 — 보스 · 미믹은 없다)을 모두 만났는가.
 * 만난 것은 도감과 같다: 쓰러뜨렸거나(도감의 몬스터) 데려온 적이 있다(길동무 장부). 저장하지 않고 읽기만 하며, 보상 · 난수가 없다.
 */
type FacesPlayer = Pick<Player, 'stats' | 'challengeModifiers' | 'trialRun'>;

export const getRegionFaces = (loc: string): readonly string[] => [...new Set((DB.MAPS[loc]?.monsters ?? []).filter(isCompanionSpecies))];

/** 이 지역에서 만난 얼굴 — 위치를 가린 회차 · 오늘의 시련에는 없다 */
export const getMetFaces = (player: FacesPlayer, loc: string): readonly string[] => {
    if (isBlindMap(player) || isTrialPlayer(player)) return [];
    const felled = player.stats?.codex?.monsters ?? {};
    const joined = getCompanionLedger(player);
    return getRegionFaces(loc).filter((name) => Object.hasOwn(felled, name) || joined.includes(name));
};

export const areAllFacesMet = (player: FacesPlayer, loc: string): boolean => {
    const faces = getRegionFaces(loc);
    return faces.length > 0 && getMetFaces(player, loc).length === faces.length;
};

/** 방금 얼굴을 모두 만난 지역들 — 도감 · 장부가 그대로면 세지 않는다 */
export const getNewlyMetRegions = (prev: FacesPlayer, next: FacesPlayer): readonly string[] => {
    const [before, after] = [prev.stats, next.stats];
    if (before?.codex?.monsters === after?.codex?.monsters && before?.companionLedger === after?.companionLedger) return [];
    return Object.keys(DB.MAPS).filter((loc) => areAllFacesMet(next, loc) && !areAllFacesMet(prev, loc));
};
