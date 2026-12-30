import { MSG } from '../data/messages';
import type { PostCombatResult } from '../types/combat';
import type { Player } from '../types/index.js';
import { isSwiftResult } from './autoExplore';
import { getLootChips, type LootChip } from './lootSummary';
import { getGainSize, type GainSize } from './momentScale';
import { getItemToasts } from './stageToast';

/**
 * 지도에서 줍기(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.4) — 판단할 것이 없는 승리와 상자는 카드 대신 그 자리에서 줍는다.
 * 판정은 새로 만들지 않는다: 카드가 필요 없는 승리는 결과 카드와 같은 `isSwiftResult`이고, 상자는 직전 · 지금 플레이어의 차이다. 지급은 이미 끝났다 — 보이기만 한다.
 */
export interface WorldPickup {
    readonly kind: 'battle' | 'chest' | 'prayer';
    readonly exp: number;
    readonly gold: number;
    /** 숫자의 크기(`getGainSize`) — 경험은 다음 레벨까지의 전체, 골드는 줍기 전에 가진 것에 견준다 */
    readonly expSize: GainSize;
    readonly goldSize: GainSize;
    readonly loot: readonly LootChip[];
    /** 이름으로 보이지 않은 나머지 아이템 수 */
    readonly restCount: number;
}

// 머리 위에 쌓이는 줄이다 — 골드 · 경험과 함께 네 줄을 넘기지 않는다
const PICKUP_LOOT_LIMIT = 2;

const toPickup = (kind: WorldPickup['kind'], player: Player | null | undefined, exp: number, gold: number, names: ReadonlyArray<string | null | undefined>): WorldPickup => {
    const { chips, restCount } = getLootChips(names, PICKUP_LOOT_LIMIT);
    return {
        kind, exp, gold,
        expSize: getGainSize(exp, player?.nextExp ?? 0),
        goldSize: getGainSize(gold, (player?.gold ?? 0) - gold),
        loot: chips, restCount,
    };
};

/** 카드 없이 주울 승리인가 — 판단할 거리가 하나라도 있으면 null(결과 카드가 뜬다) */
export const getBattlePickup = (result: PostCombatResult | null | undefined, player?: Player | null): WorldPickup | null => (
    result && isSwiftResult(result) ? toPickup('battle', player, result.exp, result.gold, result.items) : null
);

/** 방금 연 상자에서 나온 것 — 같은 지도에서 연 상자가 늘었을 때만이다. 나온 것이 없으면 null(유물 고르기는 제 화면이 보인다) */
export const getChestPickup = (prev: Player | null | undefined, next: Player | null | undefined): WorldPickup | null => {
    const [before, after] = [prev?.fieldMap, next?.fieldMap];
    if (!prev || !next || !before || !after || before.loc !== after.loc || before.seed !== after.seed) return null;
    // 길동무가 연 샛길 끝에서 찾은 것도 같은 모습으로 줍는다
    if (after.openedChests.length <= before.openedChests.length && (after.caches?.length ?? 0) <= (before.caches?.length ?? 0)) return null;
    const gold = Math.max(0, (next.gold ?? 0) - (prev.gold ?? 0));
    const names = getItemToasts(prev, next).flatMap(({ name, count = 1 }) => Array.from({ length: count }, () => name));
    return gold > 0 || names.length > 0 ? toPickup('chest', next, 0, gold, names) : null;
};

/** 방금 다른 차원의 묘비 앞에서 기도해 받은 것 — 기도한 수가 늘었을 때만이다. 전설 각인은 제 화면이 보이므로 줄이 없을 수 있다(기도하는 모습은 그래도 보인다) */
export const getPrayerPickup = (prev: Player | null | undefined, next: Player | null | undefined): WorldPickup | null => {
    if (!prev || !next || (Number(next.stats?.gravePrayers) || 0) <= (Number(prev.stats?.gravePrayers) || 0)) return null;
    const names = getItemToasts(prev, next).flatMap(({ name, count = 1 }) => Array.from({ length: count }, () => name));
    return toPickup('prayer', next, 0, Math.max(0, (next.gold ?? 0) - (prev.gold ?? 0)), names);
};

/** 화면 낭독기가 읽는 한 줄 */
export const getPickupText = ({ kind, exp, gold, loot, restCount }: WorldPickup): string => MSG.WORLD_PICKUP_ARIA(kind, [
    exp > 0 ? MSG.POST_COMBAT_EXP(exp) : '',
    gold > 0 ? MSG.POST_COMBAT_GOLD(gold) : '',
    ...loot.map(({ label }) => label),
    restCount > 0 ? MSG.WORLD_PICKUP_REST(restCount) : '',
].filter(Boolean));
