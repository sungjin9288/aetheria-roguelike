import type { ReactNode } from 'react';
import { MSG } from '../../data/messages';
import type { GameActions } from '../../hooks/actionDeps';
import type { Item, Player } from '../../types/index.js';
import { ENHANCE_MATERIAL_SHOP_SOURCE, getEnhanceMaterialBoughtCount, type getEnhanceMaterialOffer } from '../../utils/enhanceMaterialShop';
import { getEnhanceMaterialCount } from '../../utils/enhancementUtils';
import type { getDailyDeals, getWeeklySpecial } from '../../utils/shopRotation';
import type { getMerchantShelf } from '../../utils/wanderingMerchant';
import ActionButton from '../ui/ActionButton';
import Chip from '../ui/Chip';
import ShopOfferRow from './ShopOfferRow';

interface BuyListProps {
    player: Player;
    hasRoom: boolean;
    showDetails: boolean;
    onMarket?: GameActions['market'];
}

const GroupTitle = ({ children }: { children: ReactNode }) => (
    <div className="ae-eyebrow font-readable text-ae-gold-text">{children}</div>
);

/** 떠돌이 행상인 — 이번 만남의 재고만 판다(할인 · 주간 특별 상품 없음). */
export const MerchantShelf = ({ shelf, onMarket, ...row }: BuyListProps & { shelf: ReturnType<typeof getMerchantShelf> }) => (
    <div data-testid="merchant-shelf" className="space-y-2">
        <div className="font-readable text-[12px] leading-[1.4] text-ae-gold-text">{MSG.MERCHANT_SHOP_NOTE}</div>
        {shelf.every((slot) => slot.sold) && <div className="font-readable text-[12px] text-ae-ink-2">{MSG.MERCHANT_SOLD_OUT}</div>}
        <div className="ae-town-group">
            {shelf.filter((slot) => !slot.sold).map(({ item, price, rare }) => (
                <ShopOfferRow
                    key={item.name}
                    {...row}
                    item={item}
                    price={price}
                    scope="list"
                    rare={rare}
                    badge={rare && <Chip tone="gold" className="font-bold">{MSG.MERCHANT_RARE_BADGE}</Chip>}
                    rowTestId="merchant-offer"
                    buyTestId="merchant-buy"
                    onBuy={() => onMarket?.('buy', item, 'merchant')}
                />
            ))}
        </div>
    </div>
);

/** 2026-11 E9: 강화 재료 — 이번 여정에 산 수만큼 값이 오른다(구매 리듀서와 같은 제안 `getEnhanceMaterialOffer`). */
export const MaterialOffer = ({ offer, onMarket, ...row }: BuyListProps & { offer: NonNullable<ReturnType<typeof getEnhanceMaterialOffer>> }) => (
    <div className="space-y-2">
        <GroupTitle>{MSG.SHOP_ENHANCE_MATERIAL_EYEBROW}</GroupTitle>
        <div className="ae-town-group">
            <ShopOfferRow
                {...row}
                item={offer.item}
                price={offer.price}
                scope="list"
                note={MSG.SHOP_ENHANCE_MATERIAL_NOTE(getEnhanceMaterialBoughtCount(row.player), getEnhanceMaterialCount(row.player.inv || []))}
                rowTestId="shop-enhance-material"
                priceTestId="shop-enhance-material-price"
                buyTestId="shop-enhance-material-buy"
                onBuy={() => onMarket?.('buy', offer.item, ENHANCE_MATERIAL_SHOP_SOURCE)}
            />
        </div>
    </div>
);

interface DealSectionProps extends BuyListProps {
    deals: ReturnType<typeof getDailyDeals>;
    weeklySpecial: ReturnType<typeof getWeeklySpecial>;
}

export const DealSection = ({ deals, weeklySpecial, onMarket, ...row }: DealSectionProps) => (
    <div className="space-y-2">
        <GroupTitle>오늘의 할인 · 10%</GroupTitle>
        <div className="ae-town-group">
            {deals.items.map((item) => (
                <ShopOfferRow
                    key={item.name}
                    {...row}
                    item={item}
                    price={item.price}
                    originalPrice={item.originalPrice}
                    scope="daily"
                    buyTestId="shop-daily-buy"
                    onBuy={() => onMarket?.('buy', item, 'daily')}
                />
            ))}
            {weeklySpecial && (
                <ShopOfferRow
                    {...row}
                    item={weeklySpecial}
                    price={weeklySpecial.price}
                    originalPrice={weeklySpecial.originalPrice}
                    scope="weekly"
                    eyebrow="이번 주 특별 상품 · 15%"
                    buyTestId="shop-weekly-buy"
                    onBuy={() => onMarket?.('buy', weeklySpecial, 'weekly')}
                />
            )}
        </div>
    </div>
);

interface StockListProps extends BuyListProps {
    items: Array<{ item: Item; price: number | undefined }>;
    limit: number;
    onShowAll: () => void;
}

/** 재고 — 처음에는 `limit`개만 보이고 나머지는 '더 보기'로 편다. */
export const StockList = ({ items, limit, onShowAll, onMarket, ...row }: StockListProps) => {
    if (items.length === 0) {
        return (
            <div className="ae-sunk rounded-ae-md py-10 text-center font-readable text-[13px] text-ae-ink-2">
                이 지역에서 파는 아이템이 없습니다.
            </div>
        );
    }
    const hidden = items.length - Math.min(items.length, limit);
    return (
        <>
            <div className="ae-town-group">
                {items.slice(0, limit).map(({ item, price }) => (
                    <ShopOfferRow
                        key={item.name}
                        {...row}
                        item={item}
                        price={price}
                        scope="list"
                        rowTestId="shop-buy-item"
                        priceTestId="shop-buy-price"
                        buyTestId="shop-buy-inline"
                        onBuy={() => onMarket?.('buy', item, 'stock')}
                    />
                ))}
            </div>
            {hidden > 0 && (
                <ActionButton
                    variant="ghost"
                    onClick={onShowAll}
                    label={<>더 보기 (<span className="tabular-nums">{hidden}</span>개 남음)</>}
                    className="min-h-[44px] w-full text-[13px]"
                />
            )}
        </>
    );
};
