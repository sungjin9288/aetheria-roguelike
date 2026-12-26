/** 상점 화면 전용 읽기 — 살 수 없는 이유 하나 · 값 한 줄. 값과 수락 판정은 리듀서와 같은 유틸이 소유한다. */
import { MSG } from '../../data/messages';
import type { Item, Player } from '../../types/index.js';
import { isEquipmentItem } from '../../utils/itemSummary';

export const isJobAllowed = (item: Item, job: string | undefined): boolean => (
    !isEquipmentItem(item) || !Array.isArray(item.jobs) || item.jobs.includes(job ?? '')
);

interface BuyContext {
    player: Pick<Player, 'gold' | 'job'>;
    item: Item;
    price: number | undefined;
    hasRoom: boolean;
}

/** 지금 살 수 없는 이유 하나 — 살 수 있으면 null. */
export const getBuyBlockReason = ({ player, item, price, hasRoom }: BuyContext): string | null => {
    if (!hasRoom) return MSG.SHOP_BLOCK_BAG_FULL;
    if ((player.gold ?? 0) < (price ?? Infinity)) return MSG.SHOP_BLOCK_GOLD;
    if (!isJobAllowed(item, player.job)) return MSG.SHOP_BLOCK_JOB;
    return null;
};

export const formatGold = (value: number | undefined): string => `${Number(value || 0).toLocaleString()} 골드`;
