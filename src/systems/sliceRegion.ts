import { BALANCE } from '../data/constants.js';
import type { Player } from '../types/index.js';
import { isForestSliceEnabled } from '../utils/playerSettings.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';

/**
 * 새 전투가 서는 자리(2026-12-28, FOREST_SLICE_SPEC §1) — 설정 켬 ∧ 규칙이 서는 사냥 지역(`FOREST_SLICE.REGIONS`) ∧ 오늘의 시련이 아님.
 *
 * 지도 · 조우를 만드는 쪽과 강화 갈래(수치 ↔ 규칙, `utils/enhanceBranch.ts`)가 읽는다. 전투 코드는 `enemy.slice`를 읽는다. 능력치 계산이 이
 * 판정을 부르므로 엔진 · 판정 파일을 가져오지 않는다(순환 방지).
 */
export const isForestSliceActive = (player: Pick<Player, 'settings' | 'loc' | 'trialRun'> | null | undefined): boolean => (
    isForestSliceEnabled(player) && Boolean(player?.loc) && BALANCE.FOREST_SLICE.REGIONS.includes(String(player?.loc)) && !isTrialPlayer(player)
);
