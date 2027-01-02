import { DB } from '../data/db';
import { GS, type GameMode } from '../reducers/gameStates';
import { getLogBadgeKind, type LogBadgeKind } from '../data/logBadge';
import { canBossAppearInMap } from './bossPresence';
import { FIRST_STORY_QUEST_ID } from '../data/quests';
import type { Player } from '../types/index.js';
import type { LogEntry } from '../types/session.js';

/**
 * 2026-11 디자인 고도화 A2(docs/DESIGN_MODERNIZATION_2026-11.md): 휴대폰 필드 화면의 무대 판정 — 표시 계층만 읽는다.
 * 판정 · 난수 · 기록 줄 · 세이브는 바꾸지 않는다.
 */

/** 지역 종류 칩 — 안전지대 · 보스 권역(이 플레이어가 실제로 보스를 만날 수 있을 때만, Wave 61) · 탐험 지역. */
export type FieldSceneKind = 'safe' | 'boss' | 'field';

export const getFieldSceneKind = (player: Player | null | undefined, loc: string | null | undefined): FieldSceneKind => {
    const map = loc ? DB.MAPS[loc] : null;
    if (map?.type === 'safe') return 'safe';
    return player && canBossAppearInMap(loc, map, player) ? 'boss' : 'field';
};

/**
 * 무대가 서는 상태 — 대기와 이동. 이동(갈림길 고르기)은 있던 무대를 그대로 두고 조작판만 바꾼다.
 * 이동을 빼 두던 동안 '이동'을 누를 때마다 지도 · 마을 그림이 사라지고 기록 표가 화면 위 절반을 차지했다.
 */
const STAGE_MODES: ReadonlySet<GameMode> = new Set<GameMode>([GS.IDLE, GS.MOVING]);

/** 사냥 지역의 무대(지도 · 필드 그림) — 안전지대가 아닌 지역. */
export const isFieldStageMode = (player: Player | null | undefined, gameState: GameMode | null | undefined): boolean => {
    if (!player?.loc || !gameState || !STAGE_MODES.has(gameState)) return false;
    const map = DB.MAPS[player.loc];
    return Boolean(map) && map.type !== 'safe';
};

/**
 * 2026-11 마을 무대 — 안전지대의 대기 · 이동 화면도 기록 창 자리의 위쪽이 무대(마을 그림 · 주인공)이고, 기록은 아래 띠다.
 * 표시 판정이다 — 마을 규칙 · 시설 동작은 바꾸지 않는다.
 * 2026-12 글 흔적 걷어내기 V3: 이야기 · 사건 줄이 와도 무대는 비켜서지 않는다 — 그 묶음은 무대 위 이야기 카드(`selectTownStoryLines`)가 보인다.
 *   비켜서던 동안(마지막 줄이 이야기면 기록 창이 열 전체를 썼다) 임무를 받을 때마다 마을이 글 화면으로 바뀌었다.
 */
export const isTownStageMode = (
    player: Player | null | undefined,
    gameState: GameMode | null | undefined,
): boolean => {
    if (!player?.loc || !gameState || !STAGE_MODES.has(gameState)) return false;
    return DB.MAPS[player.loc]?.type === 'safe';
};

/** 마을 이야기 카드가 한 번에 보이는 최대 줄 수 — 임무 수령의 단서 + 장 본문 + 체인 단서가 한 묶음이다. */
export const TOWN_STORY_CARD_MAX_LINES = 4;

/**
 * 마을 이야기 카드의 줄 — 기록 끝에 이어진 이야기 · 사건 줄 묶음(최대 `TOWN_STORY_CARD_MAX_LINES`, 오래된 것부터).
 * 마지막 줄이 이야기 · 사건이 아니면(다음 행동의 줄이 왔으면) 없다 — 타이머 없이 다음 행동이 카드를 닫는다.
 */
export const selectTownStoryLines = (logs: readonly LogEntry[]): LogEntry[] => {
    const lines: LogEntry[] = [];
    for (let i = logs.length - 1; i >= 0 && lines.length < TOWN_STORY_CARD_MAX_LINES; i -= 1) {
        const log = logs[i];
        if (!log?.type || !READ_FIRST_LOG_TYPES.has(log.type)) break;
        lines.unshift(log);
    }
    return lines;
};

/** 지금 보일 마을 이야기 — 이미 닫은 묶음이면 비어 있다. 마을 무대와 걷는 마을이 같이 읽는다. */
export const getOpenTownStory = (logs: readonly LogEntry[], dismissedId: string | null): readonly LogEntry[] => {
    const lines = selectTownStoryLines(logs);
    return lines.length > 0 && lines[lines.length - 1].id !== dismissedId ? lines : [];
};

/** 한 묶음이 기록 창에 다 들어가지 않을 때 처음부터 읽혀야 하는 기록 종류 — 기록 창의 묶음 맞춤과 마을 무대의 비켜서기가 같이 읽는다. */
export const READ_FIRST_LOG_TYPES: ReadonlySet<string> = new Set(['story', 'event']);

/** 첫 여정 안내(숲에 남은 전쟁의 흔적) — 첫 이야기 임무를 받고 아직 시작하지 않은 첫 회차의 시작 마을. 기록 창과 마을 무대가 같이 읽는다. */
export const isFirstJourneyIntro = (player: Player | null | undefined, gameState: GameMode | null | undefined): boolean => (
    gameState === GS.IDLE && player?.loc === '시작의 마을'
    && !(player.meta?.prestigeRank || 0)
    && !player.stats?.claimedQuestIds?.includes(FIRST_STORY_QUEST_ID)
    && Boolean(player.quests?.some((quest) => quest.id === FIRST_STORY_QUEST_ID && quest.progress === 0))
);

/**
 * 무대 위 카드가 보이는 기록 종류 — 방금 탐험이 낳은 결과(사건 · 실제로 얻은 줄 · 전설 · 안내 · 주의 · 오류).
 * 이야기 줄은 길어서 기록 띠에만 남고, 전투 줄은 전투 무대가 보였다. 작은 기기에서는 기록 띠가 접혀 이 카드가 방금의 결과를 말한다.
 */
const DISCOVERY_KINDS: ReadonlySet<LogBadgeKind> = new Set<LogBadgeKind>(['event', 'success', 'legendary', 'system', 'warning', 'error']);
/** 발견 카드는 최근 몇 줄 안에 있을 때만 — 다음 행동의 줄이 밀어내면 사라진다(타이머 없음). */
export const FIELD_DISCOVERY_RECENT_LINES = 3;

export interface FieldDiscovery {
    readonly log: LogEntry;
    readonly kind: LogBadgeKind;
}

/**
 * 가장 최근의 발견 줄 — `floorId`(무대가 선 순간의 마지막 기록) 뒤의 줄 가운데, 최근 `FIELD_DISCOVERY_RECENT_LINES`줄 안에서 찾는다.
 * 무대가 서기 전(마을 · 전투 · 이벤트 화면)의 줄은 카드가 되지 않는다 — 그 줄은 그 화면이 이미 보였다.
 */
export const selectFieldDiscovery = (logs: readonly LogEntry[], floorId: string | null): FieldDiscovery | null => {
    const start = Math.max(0, logs.length - FIELD_DISCOVERY_RECENT_LINES);
    for (let i = logs.length - 1; i >= start; i -= 1) {
        const log = logs[i];
        if (floorId !== null && log.id === floorId) return null;
        const kind = getLogBadgeKind(log);
        if (kind && DISCOVERY_KINDS.has(kind)) return { log, kind };
    }
    return null;
};

/** 지역별 미세 입자 — 지역 색 테마 키(utils/regionTheme)가 고른다. 길 잃은 여행이면 테마가 없어 입자도 없다. */
export const FIELD_MOTE_COUNT = 8;
