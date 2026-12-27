import { FALLBACK_EVENT_POOL } from '../data/aiEventPools';
import { BOUNDED_ENCOUNTERS } from '../data/boundedEncounters';
import type { EventActorId } from '../data/eventActors';
import { getActiveMerchantVisit } from './wanderingMerchant';
import { getStorySceneArt } from './sceneArt';
import { getWalkableNeighbors } from '../systems/fieldTileWalk';
import { GS, type GameMode } from '../reducers/gameStates';
import type { FieldRoadLayout } from '../types/fieldRoad';
import type { GameEvent } from '../types/session';
import type { Player } from '../types/index.js';

/**
 * 지도 위에서 벌어지는 사건(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.3) — 사건이 열려도 지도를 끄지 않는다. 주인공 옆에 배우가 서고
 * 말풍선과 선택지만 아래에 뜬다. 전면 삽화는 이야기 단계에만 남긴다 — 그래서 큰 그림이 특별한 순간이 된다.
 * 표시만 한다: 무엇이 일어나는지 · 선택지 · 결과는 이미 정해진 사건 그대로다.
 */
export type WorldFieldSheet = 'event' | 'shop';

/** 사냥 지역의 지도를 남긴 채 아래에서 여는 것 — 아니면 null(그 화면이 통째로 열린다) */
export const getWorldFieldSheet = (
    player: Player | null | undefined, gameState: GameMode, event: GameEvent | null | undefined,
): WorldFieldSheet | null => {
    if (gameState === GS.EVENT_PENDING) return 'event';
    if (gameState === GS.EVENT) return event && !getStorySceneArt(event._chainId, event._chainStep) ? 'event' : null;
    return gameState === GS.SHOP && getActiveMerchantVisit(player) ? 'shop' : null;
};

/** 주인공 옆에 서는 것 — 사람 · 물건(`data/eventActors.ts`)이거나 길 위의 표식(`utils/fieldRoadMarks.ts`) */
export type WorldEventActor = EventActorId | 'campfire' | 'stone';

let actorByText: ReadonlyMap<string, EventActorId> | null = null;

/** 사건 글 → 배우. 사건 봉투에는 배우가 실리지 않아(표시만이다) 저작 사건의 글 그대로 찾는다 — 모델이 쓴 사건은 여기에 없다. */
const getActorByText = (text: string): EventActorId | null => {
    actorByText ??= new Map(Object.values(FALLBACK_EVENT_POOL).flat().flatMap(({ desc, actor }) => (actor ? [[desc, actor] as const] : [])));
    return actorByText.get(text) ?? null;
};

export const getWorldEventActor = (event: GameEvent | null | undefined, player: Player | null | undefined): WorldEventActor | null => {
    if (event?.isWanderingMerchant || (!event && getActiveMerchantVisit(player))) return 'merchant';
    if (!event) return null;
    if (event.isCampfire) return 'campfire';
    if (event.isDimensionGrave) return 'gravestone';
    // 앞길 정찰은 살펴본 갈래를 고르는 일이고, 보스 도전은 돌문이 그 자리에 있다
    if (event.isScout || event.isBossGaugeChallenge) return null;
    const encounter = event.boundedEncounterId ? BOUNDED_ENCOUNTERS.find(({ id }) => id === event.boundedEncounterId) : null;
    return encounter?.actor ?? getActorByText(event.desc ?? '') ?? 'stone';
};

const NOTHING: ReadonlySet<number> = new Set();

/**
 * 배우가 설 칸 — 주인공의 옆 길, 옆의 빈 풀밭, 앞길 순이다. `solid`는 나무 · 바위 · 돌기둥 · 물처럼 이미 무엇이 있는 칸이고
 * (`getSolidRoadTiles`), 셋 다 없으면 지도 안의 옆 칸이다.
 */
export const getEventActorTile = (road: FieldRoadLayout, tile: number, solid: ReadonlySet<number> = NOTHING): number => {
    const beside = getWalkableNeighbors(road, tile).filter((to) => Math.abs(to - tile) === 1 && !solid.has(to));
    if (beside.length > 0) return Math.max(...beside);
    const column = tile % road.width;
    const sides = [column + 1 < road.width ? tile + 1 : null, column > 0 ? tile - 1 : null].filter((side): side is number => side !== null);
    const ahead = getWalkableNeighbors(road, tile).find((to) => to === tile + road.width);
    return sides.find((side) => !solid.has(side)) ?? ahead ?? sides[0];
};
