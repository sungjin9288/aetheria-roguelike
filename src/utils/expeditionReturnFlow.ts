import { BALANCE } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import { getInventoryCapacity } from './inventoryCapacity';
import { DB } from '../data/db.js';
import type { ExpeditionSummary, Player } from '../types/player.js';
import type { Item, ItemRecipeDef } from '../types/item.js';
import { getEquipmentDecision } from './equipmentUtils.js';
import { getExpeditionQuestEntries } from './expeditionMissionFocus.js';
import { getMirrorEffects } from '../systems/mirrorUpgrades.js';
import { getShopBuyPrice } from './shopRotation';
import { RECOVERY_INVENTORY_FILTER, type InventoryFilterId } from './inventoryFilters.js';

export type ExpeditionReturnActionKind =
    | 'claim_quest'
    | 'rest'
    | 'open_equipment'
    | 'open_inventory'
    | 'open_shop'
    | 'open_crafting'
    | 'open_quest_board';

export interface ExpeditionReturnAction {
    kind: ExpeditionReturnActionKind;
    label: string;
    detail: string;
    questId?: string | number;
    itemName?: string;
    /** `open_inventory`가 열 가방 분류 — 없으면 '전체'. */
    inventoryFilter?: InventoryFilterId;
}

const countItems = (items: Item[]) => {
    const counts = new Map<string, number>();
    items.forEach((item) => {
        if (item?.name) counts.set(item.name, (counts.get(item.name) || 0) + 1);
    });
    return counts;
};

const canCraft = (player: Player) => {
    const counts = countItems(player.inv || []);
    return (DB.ITEMS.recipes || []).some((recipe: ItemRecipeDef) => (
        (player.gold || 0) >= (recipe.gold || 0)
        && (recipe.inputs || []).every((input) => (
            (counts.get(input.name ?? '') || 0) >= (input.qty || 0)
        ))
    ));
};

const getNewEquipmentUpgrade = (player: Player, summary: ExpeditionSummary) => {
    const newItemNames = new Set(summary.newItems);
    return (player.inv || [])
        .filter((item) => newItemNames.has(item?.name ?? ''))
        .map((item) => ({ item, decision: getEquipmentDecision(player, item) }))
        .filter(({ decision }) => decision?.equipable && decision.score > 0)
        .sort((left, right) => (right.decision?.score || 0) - (left.decision?.score || 0))[0] || null;
};

export const getRestCost = (player: Player) => Math.floor(
    BALANCE.REST_COST
    * (1 + (player.level || 1) / 20)
    * getMirrorEffects(player.meta).restCostMult,
);

export const getExpeditionReturnAction = (
    player: Player,
    summary: ExpeditionSummary,
    stats: { maxHp?: number; maxMp?: number } = {},
): ExpeditionReturnAction => {
    const questEntries = getExpeditionQuestEntries(player);
    const claimable = questEntries.find((entry) => entry.isComplete);
    if (claimable) {
        return {
            kind: 'claim_quest',
            label: '임무 보상 받기',
            detail: `${claimable.quest.title}의 보상이 기다리고 있습니다.`,
            questId: claimable.id,
        };
    }

    const maxHp = Math.max(1, stats.maxHp || player.maxHp || summary.maxHpAtReturn || 1);
    const maxMp = Math.max(1, stats.maxMp || player.maxMp || 1);
    const needsRecovery = (player.hp || 0) / maxHp < 0.85
        || (player.mp || 0) / maxMp < 0.6
        || (player.status || []).length > 0;

    if (needsRecovery) {
        const restCost = getRestCost(player);
        if ((player.gold || 0) >= restCost) {
            return {
                kind: 'rest',
                label: '휴식하고 회복',
                detail: MSG.RETURN_REST_GOLD(restCost.toLocaleString('ko-KR')),
            };
        }

        const recoveryItem = (player.inv || []).find((item) => ['hp', 'mp', 'cure'].includes(item?.type ?? ''));
        if (recoveryItem) {
            return {
                kind: 'open_inventory',
                label: '회복 아이템 확인',
                detail: MSG.RETURN_USE_RECOVERY_ITEM(recoveryItem.name),
                inventoryFilter: RECOVERY_INVENTORY_FILTER,
            };
        }

        const affordableSupply = (DB.ITEMS.consumables || []).find((item) => (
            // Wave 62 C20: 귀환한 마을 상점의 실제 가격(황금 왕국 물가 ×1.3)으로 잰다.
            ['hp', 'mp', 'cure'].includes(item?.type ?? '') && getShopBuyPrice(player.loc || '', item.price || 0) <= (player.gold || 0)
        ));
        if (affordableSupply) {
            return {
                kind: 'open_shop',
                label: '회복 아이템 마련',
                detail: MSG.RETURN_BUY_SUPPLY(affordableSupply.name),
            };
        }
    }

    const equipmentUpgrade = getNewEquipmentUpgrade(player, summary);
    if (equipmentUpgrade?.decision) {
        return {
            kind: 'open_equipment',
            label: '추천 장비 확인',
            detail: `${equipmentUpgrade.item.name} · ${equipmentUpgrade.decision.primaryDelta.text}`,
            itemName: equipmentUpgrade.item.name,
        };
    }

    const inventoryCap = getInventoryCapacity(player);
    if ((player.inv || []).length >= inventoryCap - 2) {
        return {
            kind: 'open_inventory',
            label: '가방 정리하기',
            detail: `가방이 ${(player.inv || []).length}/${inventoryCap}칸입니다. 다음 전리품이 들어갈 자리를 비우세요.`,
        };
    }

    if (canCraft(player)) {
        return {
            kind: 'open_crafting',
            label: '제작 가능한 장비 보기',
            detail: '이번 원정에서 모은 재료로 지금 만들 수 있는 제작법이 있습니다.',
        };
    }

    return {
        kind: 'open_quest_board',
        label: questEntries.length > 0 ? '다음 임무 정리' : '다음 임무 고르기',
        detail: questEntries.length > 0
            ? '진행 중인 임무를 살피고 다음 원정의 목표를 정하세요.'
            : '마을 게시판에서 다음 원정의 목표를 고르세요.',
    };
};
