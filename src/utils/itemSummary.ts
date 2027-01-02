import type { Item, ItemType } from '../types/index.js';
import { getConsumableDescription } from './consumablePresentation';
import { getItemStatText } from './equipmentUtils';

const EQUIPMENT_ITEM_TYPES: ItemType[] = ['weapon', 'armor', 'shield'];
const CONSUMABLE_ITEM_TYPES: ItemType[] = ['hp', 'mp', 'cure', 'buff'];

export const isEquipmentItem = (item: Item | null | undefined): boolean => (
    Boolean(item?.type && EQUIPMENT_ITEM_TYPES.includes(item.type))
);

/** 물건이 하는 일 한 줄 — 소모품은 효과, 장비는 능력치, 재료는 설명. 가방 · 상점 · 제작소가 같은 문장을 쓴다. */
export const getItemSummary = (item: Item): string => {
    if (item.type && CONSUMABLE_ITEM_TYPES.includes(item.type)) return getConsumableDescription(item);
    return (getItemStatText(item) || item.desc || '').replaceAll(' / ', ' · ');
};
