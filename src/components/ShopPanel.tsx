import { useEffect, useMemo, useState } from 'react';
import { BALANCE } from '../data/constants';
import { MSG } from '../data/messages';
import type { GameActions } from '../hooks/actionDeps';
import type { GameMode } from '../reducers/gameStates';
import type { FullStats, Item, Player } from '../types/index.js';
import { getEnhanceMaterialOffer } from '../utils/enhanceMaterialShop';
import { getEquipmentDisclosure } from '../utils/equipmentUtils';
import { getInventoryCapacity } from '../utils/inventoryCapacity';
import { getTraitItemResonance, getTraitProfile } from '../utils/runProfileUtils';
import { getDailyDeals, getShopBuyPrice, getShopMaxTier, getShopPriceMult, getWeeklySpecial } from '../utils/shopRotation';
import { getActiveMerchantVisit, getMerchantShelf } from '../utils/wanderingMerchant';
import FocusPanelHeader from './FocusPanelHeader';
import { DealSection, MaterialOffer, MerchantShelf, StockList } from './shop/ShopBuyList';
import ShopSellList from './shop/ShopSellList';
import { isJobAllowed } from './shop/shopView';

/** ShopPanel이 실제로 호출하는 액션만 좁혀 받는다 (구매/판매/구매 영수증 해제). */
type ShopPanelActions = Pick<GameActions, 'economyReceipt' | 'clearEconomyReceipt' | 'market'> & Partial<Pick<GameActions, 'leaveMerchant' | 'sellUnusedEquipment'>>;

type ShopMode = 'buy' | 'sell';

// cycle 488: 모바일 포커스 prop 인터페이스 제거 — cycle 486 paired completion
//   (ControlPanel cascade로 caller 0건이라 항상 truthy 전달이었음).
interface ShopPanelProps {
    player: Player;
    actions?: ShopPanelActions;
    shopItems?: Item[];
    setGameState?: (state: GameMode) => void;
    stats?: FullStats | null;
    onOpenArchiveConsole?: (target?: string) => void;
}

const MOBILE_INITIAL_BUY_LIMIT = 12;
const RECEIPT_VISIBLE_MS = 1800;

/** 이 상점의 재고 — 살 수 있는 것 먼저, 그 안에서 성향에 맞는 것 · 싼 것 순. 값은 구매 리듀서와 같은 `getShopBuyPrice`다. */
const useStockItems = (player: Player, shopItems: Item[] | undefined, stats: FullStats | null | undefined) => {
    const loc = player.loc || '';
    const maxTier = getShopMaxTier(loc);
    const currentGold = player.gold ?? 0;
    const currentJob = player.job;
    const traitProfile = useMemo(
        () => getTraitProfile(player, stats || { maxHp: player.maxHp, maxMp: player.maxMp }),
        [player, stats]
    );
    return useMemo(() => (shopItems || [])
        .filter((item) => (item.tier || 1) <= maxTier)
        .map((item) => {
            // Wave 62 C20: 보이는 값 · 살 수 있는지 판정 모두 이 상점의 값(`getShopBuyPrice`) — 구매 리듀서와 같은 규칙.
            const price = item.price === undefined ? undefined : getShopBuyPrice(loc, item.price);
            return {
                item,
                price,
                priorityScore: (currentGold >= (price ?? Infinity) ? 0 : 1) + (isJobAllowed(item, currentJob) ? 0 : 2),
                resonanceScore: getTraitItemResonance(item, traitProfile, { job: currentJob }).score,
            };
        })
        .sort((a, b) => (
            a.priorityScore - b.priorityScore
            || b.resonanceScore - a.resonanceScore
            || (a.price || 0) - (b.price || 0)
        )), [shopItems, maxTier, loc, currentGold, currentJob, traitProfile]);
};

interface ShopModeBarProps {
    mode: ShopMode;
    onModeChange: (mode: ShopMode) => void;
    showDetails: boolean;
    onToggleDetails: () => void;
}

/** 구매 · 판매 전환과 상세 보기 — 한 줄이다. 두 줄이 각각 설명 문장을 들고 있던 동안 첫 상품이 화면 중간에서 시작했다. */
const ShopModeBar = ({ mode, onModeChange, showDetails, onToggleDetails }: ShopModeBarProps) => (
    <div className="mb-3 flex items-center justify-between gap-3">
        {/* 2026-10 통합 감사(town-nav A11Y-05): 구매 · 판매 전환은 44px 누름 칸이고, 고른 쪽을 `aria-pressed`로 알린다. */}
        <div role="group" aria-label={MSG.SHOP_MODE_GROUP_ARIA} className="ae-town-seg w-[9.5rem] shrink-0">
            <button
                type="button"
                data-testid="shop-mode-buy"
                aria-pressed={mode === 'buy'}
                onClick={() => onModeChange('buy')}
                className="ae-town-seg-btn min-h-11 min-w-11 font-readable"
            >
                {MSG.SHOP_MODE_BUY}
            </button>
            <button
                type="button"
                data-testid="shop-mode-sell"
                aria-pressed={mode === 'sell'}
                onClick={() => onModeChange('sell')}
                className="ae-town-seg-btn min-h-11 min-w-11 font-readable"
            >
                {MSG.SHOP_MODE_SELL}
            </button>
        </div>
        {mode === 'buy' && (
            <div data-testid="shop-equipment-disclosure" data-equipment-view={showDetails ? 'full' : 'summary'} className="shrink-0">
                <button
                    type="button"
                    data-testid="shop-equipment-detail-toggle"
                    aria-expanded={showDetails}
                    onClick={onToggleDetails}
                    className="ae-town-pill min-h-11 shrink-0 font-readable"
                >
                    {showDetails ? '간단히 보기' : '상세 보기'}
                </button>
            </div>
        )}
    </div>
);

const ShopPanel = ({ player, actions, shopItems, setGameState, stats, onOpenArchiveConsole }: ShopPanelProps) => {
    const [shopMode, setShopMode] = useState<ShopMode>('buy');
    const [expandedLoc, setExpandedLoc] = useState<string | null>(null);
    const [detailOverride, setDetailOverride] = useState<boolean | null>(null);
    // 목록은 비교 한 줄이 기본이다 — 능력치 문장은 상세 보기(또는 설정 '상세')에서 편다.
    const showDetails = detailOverride ?? getEquipmentDisclosure(player).mode === 'full';
    const loc = player.loc || '';
    const maxTier = getShopMaxTier(loc);
    // 2026-10 Wave 75: 떠돌이 행상인 — 이번 만남의 재고만 판다(할인 · 주간 특별 상품 없음). 판매는 마을 상점과 같다.
    const isMerchant = getActiveMerchantVisit(player) !== null;
    const closeShop = () => (isMerchant && actions?.leaveMerchant ? actions.leaveMerchant() : setGameState?.('idle'));

    const purchaseReceipt = actions?.economyReceipt?.type === 'buy' ? actions.economyReceipt : null;
    useEffect(() => {
        if (!purchaseReceipt) return undefined;
        const timer = window.setTimeout(() => actions?.clearEconomyReceipt?.(), RECEIPT_VISIBLE_MS);
        return () => window.clearTimeout(timer);
    }, [actions, purchaseReceipt]);

    const buyItems = useStockItems(player, shopItems, stats);
    const materialOffer = isMerchant ? null : getEnhanceMaterialOffer(player);
    const dailyDeals = useMemo(
        () => getDailyDeals(player.level || 1, loc),
        [player.level, loc]
    );
    const weeklySpecial = useMemo(
        () => getWeeklySpecial(player.level || 1, loc),
        [player.level, loc]
    );
    const rowProps = {
        player,
        showDetails,
        hasRoom: (player.inv?.length || 0) < getInventoryCapacity(player),
        onMarket: actions?.market,
    };

    // 2026-10 에테르 유리: 한 장의 유리 머리 아래 상품은 묶음(`.ae-town-group`) 한 장에 머리카락 선으로 나뉜다.
    //   줄마다 구매는 유리 단추이고, 금빛 주 행동은 이 화면에 없다(사고파는 것은 줄마다 같은 무게의 결정이다).
    return (
        <div data-testid="shop-panel" className="ae-town aether-focus-panel relative z-20 flex min-h-0 flex-1 flex-col overflow-hidden p-3">
            <FocusPanelHeader
                eyebrow={isMerchant ? MSG.MERCHANT_SHOP_EYEBROW : '마을 거래소'}
                title={isMerchant ? MSG.MERCHANT_TITLE : '마을 상점'}
                titleClassName="text-[1.1rem] leading-tight"
                meta={MSG.SHOP_HEADER_META(
                    maxTier,
                    (player.inv || []).length,
                    getInventoryCapacity(player),
                    Math.round((isMerchant ? BALANCE.WANDERING_MERCHANT_PRICE_MULT : getShopPriceMult(loc)) * 100),
                )}
                onBack={closeShop}
                backLabel={MSG.UI_BACK}
                backTestId="shop-close"
                onOpenArchive={isMerchant ? null : onOpenArchiveConsole}
                archiveLabel="가방"
                archiveTestId="shop-open-archive"
            />

            {purchaseReceipt && (
                <div role="status" className="ae-town-receipt mb-2 px-2.5 py-1.5 font-readable text-[12px] font-semibold">
                    {MSG.SHOP_PURCHASE_RECEIPT(purchaseReceipt.itemName)}
                </div>
            )}

            <ShopModeBar mode={shopMode} onModeChange={setShopMode} showDetails={showDetails} onToggleDetails={() => setDetailOverride(!showDetails)} />

            <div className="flex-1 space-y-3 overflow-y-auto pr-1 custom-scrollbar">
                {shopMode === 'sell' && <ShopSellList player={player} actions={actions} />}
                {/* 행상인은 자기 진열(`merchantShelf`)만 그린다 — 마을 재고의 "더 보기"가 행상인 화면에 남던 결함(재미 분석 F6). */}
                {shopMode === 'buy' && isMerchant && <MerchantShelf {...rowProps} shelf={getMerchantShelf(player)} />}
                {shopMode === 'buy' && materialOffer && <MaterialOffer {...rowProps} offer={materialOffer} />}
                {shopMode === 'buy' && !isMerchant && (dailyDeals.items.length > 0 || weeklySpecial) && (
                    <DealSection {...rowProps} deals={dailyDeals} weeklySpecial={weeklySpecial} />
                )}
                {shopMode === 'buy' && !isMerchant && (
                    <StockList
                        {...rowProps}
                        items={buyItems}
                        limit={expandedLoc === loc ? Infinity : MOBILE_INITIAL_BUY_LIMIT}
                        onShowAll={() => setExpandedLoc(loc)}
                    />
                )}
            </div>
        </div>
    );
};

export default ShopPanel;
