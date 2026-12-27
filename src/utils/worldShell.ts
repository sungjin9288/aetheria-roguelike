import { isWorldShellEnabled } from './playerSettings';
import { isFieldStageMode, isTownStageMode } from './fieldStage';
import { getWorldFieldSheet } from './worldEvent';
import { getPrestigeUnlocks } from '../systems/prestigeUnlocks';
import { getAbyssRoom } from '../systems/abyssRoom';
import { getVisibleTownWorld } from '../systems/townWalk';
import { GS, type GameMode } from '../reducers/gameStates';
import type { GameEvent } from '../types/session';
import type { Player, Relic } from '../types/index.js';

/**
 * 넓은 지도 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.1 · §4.2) — 사냥 지역의 길 지도 · 걷는 마을이 화면 전체를 쓰고
 * 상태와 행동은 그 위의 작은 표시 · 아이콘이다. 여기서는 그 틀이 **언제 서는지**만 정한다(표시만 — 게임 판정이 아니다).
 */
export interface WorldShellInput {
    player: Player | null | undefined;
    gameState: GameMode;
    /** 열려 있는 사건 — 이야기 단계는 전면 삽화라 지도 위에서 열지 않는다 */
    event?: GameEvent | null;
    /** 지금 지역의 길 지도가 있는가(길 지도를 껐거나 지도가 없는 지역이면 없다) */
    hasRoad: boolean;
    /** 지도 말고 다른 것이 그 자리를 쓰는가 — 전투와 처치 순간의 무대 · 휴대폰에서 연 모험 기록(집중 화면은 `gameState`가 말한다) */
    covered: boolean;
}

/** 사냥 지역의 길 지도 화면인가, 걷는 마을 화면인가, 혼돈의 심연의 방인가 */
export type WorldShellKind = 'field' | 'town' | 'abyss';

/** 걷는 마을이 뒤에 남은 채 시트로 여는 시설(ONE_WORLD_PLAN §4.2) — 그 밖의 시설은 제 창을 띄우거나(거울 · 교환소 · 시련) 그 자리에서 끝난다(휴식). */
const FACILITY_SHEETS: ReadonlySet<GameMode> = new Set<GameMode>([GS.SHOP, GS.QUEST_BOARD, GS.JOB_CHANGE, GS.CRAFTING]);
export const isTownFacilitySheet = (gameState: GameMode): boolean => FACILITY_SHEETS.has(gameState);

/** 넓은 지도 화면을 쓰는 플레이어인가 — 지금 어떤 화면이 덮고 있는지와 무관하다. 길 지도에 걸어 나가는 출구를 잇는 기준이기도 하다. */
export const usesWorldShell = (player: Player | null | undefined): boolean => (
    Boolean(player) && isWorldShellEnabled(player)
);

/**
 * 대기 · 이동 상태에서 서는 틀(데스크톱에서는 창의 왼쪽 전부) — 길 지도가 있는 사냥 지역이면 'field'(지도 위에서 벌어지는 사건 · 행상인의 가게를 연 동안에도), 걸어 다니는 마을이 있는 안전지대면 'town'(시설을 연 동안에도),
 * 아니면 null(지금 화면)이다.
 * 오늘의 시련도 같은 틀이다 — 자동 걷기 · 가방만 남고 시련 줄이 위 표시 아래에 선다.
 */
export const getWorldShellKind = ({ player, gameState, event = null, hasRoad, covered }: WorldShellInput): WorldShellKind | null => {
    if (!player || covered || !usesWorldShell(player)) return null;
    if (isFieldStageMode(player, getWorldFieldSheet(player, gameState, event) ? GS.IDLE : gameState)) return hasRoad ? 'field' : getAbyssRoom(player) ? 'abyss' : null;
    const inTown = isTownStageMode(player, isTownFacilitySheet(gameState) ? GS.IDLE : gameState);
    return inTown && getVisibleTownWorld(player) ? 'town' : null;
};

/** 지도 위 받침돌로 고르는 유물 제안(§4.3) — 칸이 가득 차 하나를 내려놓아야 하면 유물 화면(`RelicChoicePanel`)이 뜬다. */
export const getPedestalRelics = (kind: WorldShellKind | null, player: Player | null | undefined, offer: Relic[] | null | undefined): Relic[] | null => (
    (kind === 'field' || kind === 'abyss') && offer && offer.length > 0 && (player?.relics?.length ?? 0) < getPrestigeUnlocks(player?.meta?.prestigeRank).maxRelics ? offer : null
);
