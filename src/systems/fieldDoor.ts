import { BALANCE } from '../data/constants';
import { isAreaBossChallengeable, isBossGaugeFull } from '../utils/bossGauge';
import type { GameMap } from '../types/map';
import type { Player } from '../types/player';

/**
 * 2026-11 오버월드 3단계 — 보스 문(설계 §1-6 · §4, 소유자 결정 2026-11-16). 그 지역의 구역 보스에 도전할 수 있고
 * (`isAreaBossChallengeable`) 게이지가 찼을 때만 문이 열린다. 문은 노드 지도의 꼭대기 마당에 있고(설계 NODE_MAP_RULES §4),
 * 고르면 탐험의 도전 카드와 같은 카드가 열린다 — 지도 지역에서는 탐험이 카드를 띄우지 않는다.
 * 순수 함수이고 게임 난수를 쓰지 않는다(열렸는지는 저장된 상태에서 나온다).
 */

/** 문이 열렸는가 — 도전할 수 있는 구역 보스가 있고 그 지역의 게이지가 찼다(회피 기록은 보지 않는다 — 문은 남는다). */
export const isFieldDoorOpen = (player: Player | null | undefined, loc: string, mapData: GameMap | null | undefined): boolean => (
    Boolean(player && mapData) && isAreaBossChallengeable(mapData, player)
    // 오늘의 시련: 마지막 지도에서는 문이 처음부터 열려 있다(게이지를 보지 않는다 — 도망친 뒤에도 문은 남는다).
    && (player?.trialRun ? player.trialRun.map >= BALANCE.DAILY_TRIAL_MAPS : isBossGaugeFull(player, loc))
);
