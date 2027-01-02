import { CONSTANTS } from '../data/constants.js';
import { DB } from '../data/db.js';
import { MSG } from '../data/messages.js';
import type { LeaderboardEntry } from '../types/session.js';
import { getEliteTitleName } from './eliteTitles.js';
import { getTitleDefinition, getTitleLabel } from './gameUtils.js';
import { createDomainRandom } from './seededRandom.js';

/**
 * 광장의 모험가(2026-12-30, SHARED_WORLD_PLAN §4) — 명예의 전당에 오른 다른 플레이어 가운데 오늘 이 마을에 서는 사람들이다. 이미 읽은 순위표
 * (`state.leaderboard`)만 쓰고 새로 읽지 않는다. 보상 · 판정 · 게임 난수와 무관하다.
 *
 * 순위표 문서는 남이 쓴 것이다 — 이름은 글자 수를 자르고, 직업 · 칭호는 우리 표에 있는 것만 보이며, 수는 정수로 범위 안에 넣는다.
 */
export interface PlazaRanker {
    readonly uid: string;
    readonly name: string;
    readonly job: string;
    readonly rank: number;
    readonly title: string | null;
    readonly prestigeRank: number;
    readonly abyssRecord: number;
    readonly bestLevel: number;
}

/** 규칙(`firestore.rules`)이 받는 이름의 상한 */
const NAME_MAX = 20;
// 보이지 않는 글자와 글의 방향을 뒤집는 글자 — 이름표가 비거나 옆 글자까지 뒤집힌다
const HIDDEN_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

const readName = (value: unknown): string => (
    typeof value === 'string' ? [...value.replace(HIDDEN_CHARS, '').trim()].slice(0, NAME_MAX).join('') : ''
);
const readInt = (value: unknown, min: number, max: number): number => {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const readTitle = (value: unknown): string | null => (
    typeof value === 'string' && (getTitleDefinition(value) || getEliteTitleName(value)) ? getTitleLabel(value) : null
);

const readRanker = (entry: LeaderboardEntry, index: number): PlazaRanker | null => {
    const name = readName(entry?.nickname);
    const { uid, job } = entry ?? {};
    if (!name || typeof uid !== 'string' || !uid || typeof job !== 'string' || !Object.hasOwn(DB.CLASSES, job)) return null;
    return {
        uid, name, job, rank: index + 1,
        title: readTitle(entry.activeTitle),
        prestigeRank: readInt(entry.prestigeRank, 0, CONSTANTS.LEADERBOARD_MAX_PRESTIGE_RANK),
        abyssRecord: readInt(entry.abyssRecord, 0, CONSTANTS.LEADERBOARD_MAX_ABYSS_RECORD),
        bestLevel: readInt(entry.bestLevel ?? entry.level, 1, CONSTANTS.LEADERBOARD_MAX_LEVEL),
    };
};

/** 오늘 그 마을의 광장에 서는 사람들 — 날짜와 마을마다 다르고, 나는 빠진다. 같은 날 같은 마을이면 순위가 조금 바뀌어도 거의 같은 얼굴이다 */
export const pickPlazaRankers = (
    entries: readonly LeaderboardEntry[] | null | undefined, { uid, loc, day, count }: { uid: string | null | undefined; loc: string; day: string; count: number },
): readonly PlazaRanker[] => (entries ?? [])
    .flatMap((entry, index) => readRanker(entry, index) ?? [])
    .filter((ranker, index, all) => ranker.uid !== uid && all.findIndex((other) => other.uid === ranker.uid) === index)
    .map((ranker) => ({ ranker, at: createDomainRandom(0, 'plaza-ranker', day, loc, ranker.uid)() }))
    .sort((a, b) => a.at - b.at)
    .slice(0, count)
    .map(({ ranker }) => ranker);

/** 곁에 섰을 때 보이는 기록 — 남의 입을 빌려 말을 지어내지 않고 기록만 적는다 */
export const getPlazaRankerLine = ({ rank, title, prestigeRank, abyssRecord, bestLevel }: PlazaRanker): string => [
    MSG.LEADERBOARD_MY_RANK(rank),
    title && `「${title}」`,
    prestigeRank > 0 && MSG.SYSTEM_LEADERBOARD_RANK(prestigeRank),
    abyssRecord > 0 && MSG.SYSTEM_LEADERBOARD_ABYSS(abyssRecord),
    MSG.SYSTEM_LEADERBOARD_BEST_LEVEL(bestLevel),
].filter(Boolean).join(' · ');
