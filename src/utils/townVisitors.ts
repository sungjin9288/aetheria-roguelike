import { WANDERERS } from '../data/wanderers';
import { isCompanionPlaza } from '../systems/companion';
import { toTownTile, type TownWorld } from '../systems/townWalk';
import { getTownWanderers, getWandererLine } from '../systems/wanderer';
import type { LeaderboardEntry } from '../types/session';
import type { Player } from '../types/index.js';
import { getAvatarSpriteCandidates } from './avatarSpriteCandidates';
import { getPlazaRankerLine, pickPlazaRankers, type PlazaRanker } from './plazaRankers';
import { isTrialPlayer } from './trialPlayer';

/** 광장의 다른 모험가(2026-12-30, SHARED_WORLD_PLAN §4) — 실제 플레이어와 떠돌이를 마을의 자리에 세운다. 표시만이다. */

/** 한 마을에 서는 플레이어의 수 */
export const PLAZA_RANKER_COUNT = 3;
// 플레이어가 적을수록 떠돌이가 메운다 — 아무도 없어도 둘은 있고, 셋이 다 서도 하나는 있다
const VISITOR_FLOOR = 3;
const WANDERER_MIN = 1;
const WANDERER_MAX = 2;

export type VisitorKind = 'ranker' | 'wanderer';

export interface TownVisitorPlace {
    readonly key: string;
    readonly kind: VisitorKind;
    readonly name: string;
    /** 말풍선의 이름 줄 — 플레이어는 직업까지 */
    readonly title: string;
    readonly line: string;
    readonly tile: number;
    /** 비무를 청할 수 있는 실제 플레이어의 기록 — 떠돌이에게는 없다 */
    readonly ranker?: PlazaRanker;
    /** 플레이어는 그 직업의 걷기 시트, 떠돌이는 배우 시트의 칸 */
    readonly figure: { readonly src: string } | { readonly cell: number };
}

/** 명예의 전당에서 읽은 것과 나 · 오늘 — 없으면(접속하지 않음) 떠돌이만 선다 */
export interface PlazaGuestBook {
    readonly entries: readonly LeaderboardEntry[];
    readonly uid: string | null;
    readonly day: string;
}

export const getTownVisitors = (player: Player, world: TownWorld, book: PlazaGuestBook | null): readonly TownVisitorPlace[] => {
    const { map } = world;
    const spots = map.visitors;
    if (map.loc !== player.loc || !isCompanionPlaza(player) || isTrialPlayer(player) || spots.length === 0) return [];
    const rankers = book ? pickPlazaRankers(book.entries, { uid: book.uid, loc: map.loc, day: book.day, count: PLAZA_RANKER_COUNT }) : [];
    const wanderers = getTownWanderers(player, map.loc, Math.min(WANDERER_MAX, Math.max(WANDERER_MIN, VISITOR_FLOOR - rankers.length)));
    return [
        ...rankers.map((ranker, index): TownVisitorPlace => ({
            key: `ranker:${ranker.uid}`, kind: 'ranker', ranker, name: ranker.name, title: `${ranker.name} · ${ranker.job}`, line: getPlazaRankerLine(ranker),
            tile: toTownTile(map, ...spots[index]), figure: { src: getAvatarSpriteCandidates({ job: ranker.job })[0] },
        })),
        ...wanderers.map((id, index): TownVisitorPlace => ({
            key: `wanderer:${id}`, kind: 'wanderer', name: WANDERERS[id].name, title: WANDERERS[id].name, line: getWandererLine(player, id, 'town'),
            tile: toTownTile(map, ...spots[spots.length - 1 - index]), figure: { cell: WANDERERS[id].cell },
        })),
    ];
};
