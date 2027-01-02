// 2026-12 글 흔적 걷어내기 V1 — 무대 알림층(설계 `docs/design/overhaul-2026-12/VISUAL_FIRST_PLAN.md` §3).
//   얻은 것 · 끝난 임무 · 칭호 · 업적 · 이야기 진행을 기록 줄이 아니라 무대 위의 짧은 표식으로 보인다.
//   판정은 직전 · 지금 플레이어의 비교뿐이다 — 기록 글을 읽지 않고(문구가 바뀌어도 그대로), 기록 줄을 더하지 않으며
//   (자연 플레이 측정의 난수열 — Wave 111 · 117), 게임 판정 · 난수 · 세이브를 바꾸지 않는다.
import { ACHIEVEMENTS } from '../data/quests.js';
import { EVENT_CHAINS } from '../data/eventChains.js';
import { isSignatureItem } from '../data/signatureItems.js';
import { isAchievementUnlocked } from './achievementProgress.js';
import { getClaimableQuestEntries } from './questProgress.js';
import { getTitleLabel } from './gameUtils.js';
import { TOWN_GUESTS } from '../data/townLife.js';
import { DB } from '../data/db.js';
import { LAND_TOAST } from '../data/landText.js';
import { getMetCompanions } from '../systems/companion.js';
import { getCompanionCall, getCompanionGrowth } from '../systems/companionGrowth.js';
import { getFieldNodeLayout } from '../systems/fieldNodeState.js';
import { isKeyFoundAt } from '../systems/fieldSpur.js';
import { getNewlyMetRegions } from '../systems/regionFaces.js';
import { getTownGuests } from '../systems/townMeal.js';
import type { Item, Player } from '../types/index.js';

export type StageToastKind = 'item' | 'quest' | 'title' | 'achievement' | 'story' | 'guest' | 'companion' | 'named' | 'grown' | 'faces' | 'key' | 'waterwheel';

export interface StageToast {
    kind: StageToastKind;
    /** 같은 순간 안에서 겹치지 않는 열쇠. */
    key: string;
    /** 보일 이름 — 아이템 · 임무 · 칭호 · 업적 · 이야기 이름. */
    name: string;
    /** 얻은 아이템(아이콘을 그린다) — 'item'에만. */
    item?: Item;
    /** 같은 이름을 여럿 얻었으면 그 수 — 'item'에만, 1이면 없다. */
    count?: number;
}

export interface StageToastContext {
    /**
     * 얻은 아이템을 알리지 않는다 — 그 화면이 이미 보이는 때(전투 결과 카드의 전리품 · 상점 구매).
     *   전설 각인은 늘 빠진다(전설 획득 화면이 맡는다).
     */
    suppressItems?: boolean;
}

/** 한 순간에 보일 표식의 최대 수 — 나머지는 버린다(표시 연출 값, 밸런스가 아니다). */
export const STAGE_TOAST_MAX = 3;

type ItemTally = Map<string, { count: number; item: Item }>;

/** 가방 + 장착을 이름으로 센다 — 장비를 바꿔 끼우면 가방 · 장착 사이에서 옮겨 갈 뿐 수가 같다. */
const tallyOwnedItems = (player: Player | null | undefined): ItemTally => {
    const tally: ItemTally = new Map();
    const equip = player?.equip;
    const owned: Array<Item | null | undefined> = [
        ...(Array.isArray(player?.inv) ? player.inv : []),
        equip?.weapon, equip?.armor, equip?.offhand,
    ];
    for (const item of owned) {
        const name = item?.name;
        if (!item || !name) continue;
        const entry = tally.get(name);
        tally.set(name, { count: (entry?.count ?? 0) + 1, item: entry?.item ?? item });
    }
    return tally;
};

export const getItemToasts = (prev: Player, next: Player): StageToast[] => {
    const before = tallyOwnedItems(prev);
    const toasts: StageToast[] = [];
    for (const [name, { count, item }] of tallyOwnedItems(next)) {
        const gained = count - (before.get(name)?.count ?? 0);
        if (gained <= 0 || isSignatureItem(item)) continue;
        toasts.push({ kind: 'item', key: `item:${name}`, name, item, ...(gained > 1 ? { count: gained } : {}) });
    }
    return toasts;
};

const getQuestToasts = (prev: Player, next: Player): StageToast[] => {
    const before = new Set(getClaimableQuestEntries(prev).map((entry) => String(entry.id)));
    return getClaimableQuestEntries(next)
        .filter((entry) => !before.has(String(entry.id)))
        .map((entry) => ({ kind: 'quest' as const, key: `quest:${entry.id}`, name: String(entry.quest.title ?? '') }))
        .filter((toast) => toast.name.length > 0);
};

const getTitleToasts = (prev: Player, next: Player): StageToast[] => {
    const before = new Set(prev.titles ?? []);
    return (next.titles ?? [])
        .filter((id) => !before.has(id))
        .map((id) => ({ kind: 'title' as const, key: `title:${id}`, name: getTitleLabel(id) }));
};

const getAchievementToasts = (prev: Player, next: Player): StageToast[] => (
    ACHIEVEMENTS
        .filter((achievement) => isAchievementUnlocked(achievement, next) && !isAchievementUnlocked(achievement, prev))
        .map((achievement) => ({
            kind: 'achievement' as const,
            key: `achievement:${achievement.id}`,
            name: String(achievement.title ?? ''),
        }))
);

const readChainStep = (player: Player, chainId: string): number | null => {
    const value = player.eventChainProgress?.[chainId];
    return typeof value === 'number' ? value : null;
};

/** 이야기가 한 단계 나아간 순간 — 처음 열리거나 단계 수가 오른 것. 실패('failed')는 알리지 않는다. */
const getStoryToasts = (prev: Player, next: Player): StageToast[] => (
    EVENT_CHAINS.flatMap((chain) => {
        const after = readChainStep(next, chain.id);
        if (after === null) return [];
        const before = readChainStep(prev, chain.id);
        if (before !== null && after <= before) return [];
        return [{ kind: 'story' as const, key: `story:${chain.id}`, name: chain.label }];
    })
);

/** 데려온 사람 — 굴에서 함께 돌아가기로 한 순간 */
const getGuestToasts = (prev: Player, next: Player): StageToast[] => {
    const before = getTownGuests(prev);
    return getTownGuests(next).filter((id) => !before.includes(id)).map((id) => ({ kind: 'guest' as const, key: `guest:${id}`, name: TOWN_GUESTS[id].name }));
};

/** 새 길동무 — 내민 손을 받아들인 순간 */
const getCompanionToasts = (prev: Player, next: Player): StageToast[] => {
    const before = getMetCompanions(prev);
    return getMetCompanions(next).filter((name) => !before.includes(name)).map((name) => ({ kind: 'companion' as const, key: `companion:${name}`, name }));
};

/** 길동무의 자람(COMPANION_LOOP_SPEC §7.2) — 이름을 얻었거나 더 자란 순간 */
const getGrowthToasts = (prev: Player, next: Player): StageToast[] => (
    getCompanionGrowth(prev, next).map(({ species, kind }) => ({ kind, key: `${kind}:${species}`, name: getCompanionCall(next, species) }))
);

/** 지역의 얼굴들(COMPANION_LOOP_SPEC §7.1) — 그 지역의 마지막 얼굴을 만난 순간 */
const getFacesToasts = (prev: Player, next: Player): StageToast[] => (
    getNewlyMetRegions(prev, next).map((loc) => ({ kind: 'faces' as const, key: `faces:${loc}`, name: loc }))
);

/** 땅의 규칙(LAND_RULES_SPEC §2) — 같은 지도에서 열쇠의 노드를 처음 지났거나 물레가 돌았다 */
const getLandToasts = (prev: Player, next: Player): StageToast[] => {
    const [before, after] = [prev.fieldMap, next.fieldMap];
    const mapData = after ? DB.MAPS[after.loc] : null;
    if (!before || !after || !mapData || before === after || before.loc !== after.loc || before.seq !== after.seq || before.seed !== after.seed) return [];
    const kinds: ('key' | 'waterwheel')[] = [];
    const walked = after.visited.filter((id) => !before.visited.includes(id));
    if (walked.length > 0 && walked.some((id) => isKeyFoundAt(prev, before, getFieldNodeLayout(before, mapData), id))) kinds.push('key');
    if (Boolean(before.sluice) !== Boolean(after.sluice)) kinds.push('waterwheel');
    return kinds.map((kind) => ({ kind, key: kind, name: LAND_TOAST[kind].name }));
};

/**
 * 직전 → 지금 플레이어에서 새로 생긴 표식들. 같은 플레이어(참조)면 빈 목록이다.
 *   순서는 땅의 규칙 → 데려온 사람 · 길동무와 그 자람 → 지역의 얼굴들 → 이야기 → 임무 → 칭호 → 업적 → 아이템(한 순간의 무게 순)이고 `STAGE_TOAST_MAX`까지 남긴다.
 */
export const getStageToasts = (
    prev: Player | null | undefined,
    next: Player | null | undefined,
    context: StageToastContext = {},
): StageToast[] => {
    if (!prev || !next || prev === next) return [];
    return [
        ...getLandToasts(prev, next),
        ...getGuestToasts(prev, next),
        ...getCompanionToasts(prev, next),
        ...getGrowthToasts(prev, next),
        ...getFacesToasts(prev, next),
        ...getStoryToasts(prev, next),
        ...getQuestToasts(prev, next),
        ...getTitleToasts(prev, next),
        ...getAchievementToasts(prev, next),
        ...(context.suppressItems ? [] : getItemToasts(prev, next)),
    ].slice(0, STAGE_TOAST_MAX);
};
