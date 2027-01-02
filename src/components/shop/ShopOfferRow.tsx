import type { ReactNode } from 'react';
import { MSG } from '../../data/messages';
import { RARITY_CLASSES } from '../../data/constants';
import type { Item, Player } from '../../types/index.js';
import { getEquipmentComparison, isTwoHandWeapon, isWeapon } from '../../utils/equipmentUtils';
import { getItemRarity } from '../../utils/gameUtils';
import { getItemSummary, isEquipmentItem } from '../../utils/itemSummary';
import EquipmentCompareLine from '../EquipmentCompareLine';
import ItemIcon from '../icons/ItemIcon';
import ActionButton from '../ui/ActionButton';
import Chip from '../ui/Chip';
import { formatGold, getBuyBlockReason } from './shopView';

interface ShopOfferRowProps {
    player: Player;
    item: Item;
    price: number | undefined;
    /** 할인 전 값 — 취소선으로 함께 보인다. */
    originalPrice?: number;
    hasRoom: boolean;
    showDetails: boolean;
    scope: 'daily' | 'weekly' | 'list';
    onBuy: () => void;
    eyebrow?: string;
    badge?: ReactNode;
    note?: string;
    rowTestId?: string;
    priceTestId?: string;
    buyTestId?: string;
    rare?: boolean;
}

const OfferPrice = ({ price, originalPrice, testId }: { price: number | undefined; originalPrice?: number; testId?: string }) => (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] tabular-nums">
        <span data-testid={testId} className="font-bold text-ae-gold-text">{formatGold(price)}</span>
        {originalPrice !== undefined && <span className="text-[12px] text-ae-ink-3 line-through">{formatGold(originalPrice)}</span>}
    </div>
);

/**
 * 파는 물건 한 줄(2026-12 묶음 B) — 행상인 · 할인 · 주간 특별 · 재고 · 강화 재료가 같은 줄을 쓴다.
 * 살 수 없으면 그림과 이름을 어둡게 하고 이유는 단추 자리에서 한 번만 말한다. 착용할 수 없는 까닭이 그 이유와 다르면(골드 부족 · 레벨 부족) 비교 줄이 말한다.
 */
const ShopOfferRow = ({
    player, item, price, originalPrice, hasRoom, showDetails, scope, onBuy, eyebrow, badge, note, rowTestId, priceTestId, buyTestId, rare,
}: ShopOfferRowProps) => {
    const reason = getBuyBlockReason({ player, item, price, hasRoom });
    const comparison = getEquipmentComparison(player, item);
    const twoHanded = isWeapon(item) && isTwoHandWeapon(item);
    const dimClass = reason ? 'opacity-75' : '';
    return (
        <div
            data-testid={rowTestId}
            data-shop-state={reason ? 'blocked' : 'ready'}
            data-merchant-rare={rare === undefined ? undefined : String(rare)}
            className="ae-town-row grid grid-cols-[42px_minmax(0,1fr)_auto] items-center gap-2.5 px-3 py-2.5"
        >
            <ItemIcon item={item} size={42} showBorder className={reason ? 'opacity-60 grayscale' : ''} />
            <div className="min-w-0">
                {eyebrow && <div className="ae-eyebrow mb-0.5 font-readable text-ae-ether-hi">{eyebrow}</div>}
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`break-words font-readable text-[14px] font-semibold leading-tight ${RARITY_CLASSES[getItemRarity(item)] || 'text-ae-ink'} ${dimClass}`}>{item.name}</span>
                    {twoHanded && !showDetails && <Chip>{MSG.CODEX_EQUIP_CARD_TWO_HAND}</Chip>}
                    {badge}
                </div>
                <OfferPrice price={price} originalPrice={originalPrice} testId={priceTestId} />
                {(!isEquipmentItem(item) || showDetails) && (
                    <div className="mt-0.5 font-readable text-[12px] leading-[1.4] text-ae-ink-2">{note ?? getItemSummary(item)}</div>
                )}
                {comparison && (
                    <EquipmentCompareLine
                        comparison={comparison}
                        job={player.job}
                        detailed={showDetails}
                        releasesOffhand={twoHanded && Boolean(player.equip?.offhand)}
                        hideReason={comparison.recommendation === reason}
                        testId={`shop-equipment-decision-${scope}-${item.id || item.name}`}
                        setTestId={`shop-set-contribution-${scope}-${item.id || item.name}`}
                    />
                )}
            </div>
            <ActionButton
                data-testid={buyTestId}
                onClick={() => { if (!reason) onBuy(); }}
                disabled={reason !== null}
                label={reason ?? MSG.SHOP_MODE_BUY}
                className="aether-disabled-action min-h-[44px] min-w-11 shrink-0 px-3 text-[13px]"
            />
        </div>
    );
};

export default ShopOfferRow;
