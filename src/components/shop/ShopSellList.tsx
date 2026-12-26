import { useMemo, useState } from 'react';
import { PackageMinus, ShieldCheck } from 'lucide-react';
import { MSG } from '../../data/messages';
import { RARITY_CLASSES } from '../../data/constants';
import type { GameActions } from '../../hooks/actionDeps';
import type { Item, Player } from '../../types/index.js';
import { getUnusedEquipmentSummary } from '../../utils/equipmentBulkSell';
import { getEquipmentComparison, getSellIncome } from '../../utils/equipmentUtils';
import { getItemRarity } from '../../utils/gameUtils';
import { getItemSummary, isEquipmentItem } from '../../utils/itemSummary';
import { getSignatureSaleVerdict } from '../../utils/signatureSale';
import EquipmentCompareLine from '../EquipmentCompareLine';
import ItemIcon from '../icons/ItemIcon';
import ActionButton from '../ui/ActionButton';
import { formatGold } from './shopView';

interface ShopSellListProps {
    player: Player;
    actions?: Partial<Pick<GameActions, 'market' | 'sellUnusedEquipment'>>;
}

interface BulkSellCardProps {
    summary: ReturnType<typeof getUnusedEquipmentSummary>;
    confirming: boolean;
    onPress: () => void;
}

const BulkSellCard = ({ summary, confirming, onPress }: BulkSellCardProps) => (
    <div
        data-testid="shop-bulk-sell-equipment"
        data-count={summary.items.length}
        className={`ae-well mb-3 flex flex-col gap-2 px-3 py-2.5 transition-colors ${confirming ? 'bg-ae-threat/10' : ''}`}
    >
        <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
                <div className="font-readable text-[13px] font-bold text-ae-ink">{MSG.EQUIP_BULK_SELL_TITLE(summary.items.length)}</div>
                <div className="mt-0.5 font-readable text-[12px] leading-snug text-ae-ink-2">{MSG.EQUIP_BULK_SELL_HINT}</div>
            </div>
            <span data-testid="shop-bulk-sell-income" className="shrink-0 text-[14px] font-bold tabular-nums text-ae-gold-text">+{formatGold(summary.income)}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
            <div className={`min-w-0 font-readable text-[12px] ${confirming ? 'font-semibold text-ae-threat' : 'text-ae-ink-3'}`}>
                {confirming ? MSG.EQUIP_BULK_SELL_CONFIRM_HINT : summary.items.map((item) => item.name).join(' · ')}
            </div>
            <ActionButton
                data-testid="shop-bulk-sell-action"
                variant={confirming ? 'danger' : 'glass'}
                onClick={onPress}
                icon={confirming ? undefined : <PackageMinus size={15} />}
                label={confirming ? MSG.EQUIP_BULK_SELL_CONFIRM : MSG.EQUIP_BULK_SELL_ACTION}
                className="min-h-[44px] shrink-0 px-3.5 text-[13px]"
            />
        </div>
    </div>
);

/** 판매 판정이 말할 것 한 줄 — 보호된 전설 각인 · 확인 중 · 팔아도 되는 각인 사본. 할 말이 없으면 그리지 않는다. */
const getSellNote = (item: Item, player: Player, confirming: boolean) => {
    // Wave 28 (D4): 쓸 수 있는 유일한 서명 사본만 잠근다 — 판정은 리듀서와 같은 유틸이 소유한다.
    const verdict = getSignatureSaleVerdict(item, player);
    const locked = Boolean(verdict && !verdict.sellable);
    const saleNote = verdict?.reason === 'duplicate'
        ? MSG.SIGNATURE_SELL_DUPLICATE
        : verdict?.reason === 'off-path' ? MSG.SIGNATURE_SELL_OFF_PATH : null;
    if (locked) return { locked, text: MSG.SIGNATURE_SELL_LOCKED, signature: false };
    if (confirming) return { locked, text: MSG.SHOP_SELL_CONFIRM_HINT, signature: saleNote !== null };
    return { locked, text: saleNote, signature: saleNote !== null };
};

/** 파는 물건 한 줄 — 받을 골드는 단추 위에 한 번만 적는다. */
const SellRow = ({ item, player, confirming, onPress }: { item: Item; player: Player; confirming: boolean; onPress: () => void }) => {
    const comparison = getEquipmentComparison(player, item);
    const { locked, text, signature } = getSellNote(item, player, confirming);
    const summary = getItemSummary(item);
    return (
        <div
            data-testid="shop-sell-row"
            data-item-name={item.name}
            className={`ae-town-row grid grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-2.5 px-3 py-2.5 transition-colors ${confirming ? 'bg-ae-threat/10' : ''}`}
        >
            <ItemIcon item={item} size={38} showBorder />
            <div className="min-w-0">
                <div className={`break-words font-readable text-[14px] font-semibold ${RARITY_CLASSES[getItemRarity(item)] || 'text-ae-ink'}`}>{item.name}</div>
                <div data-testid="shop-sell-summary" className="mt-0.5 font-readable text-[12px] leading-snug text-ae-ink-2">
                    {isEquipmentItem(item) && item.tier ? MSG.SHOP_SELL_TIER(item.tier, summary) : summary}
                </div>
                {comparison && <EquipmentCompareLine comparison={comparison} job={player.job} testId={`shop-sell-comparison-${item.id}`} />}
                {text && (
                    <div
                        data-testid={signature ? `shop-sell-signature-note-${item.id}` : undefined}
                        className={`mt-1 font-readable text-[12px] ${confirming && !locked ? 'font-semibold text-ae-threat' : 'text-ae-ink-2'}`}
                    >
                        {text}
                    </div>
                )}
            </div>
            <div className="flex flex-col items-end gap-1">
                {/* 2026-10 Wave 62 (원장 §61.4 C16): 받는 판매가 — '빈손의 시작'이면 절반(판매 로그와 같은 `getSellIncome`). */}
                <span className="text-[13px] font-bold tabular-nums text-ae-gold-text">+{formatGold(getSellIncome(player, item))}</span>
                <ActionButton
                    variant={confirming && !locked ? 'danger' : 'ghost'}
                    data-testid={locked ? 'shop-sell-locked' : undefined}
                    disabled={locked}
                    onClick={onPress}
                    icon={locked ? <ShieldCheck size={15} /> : undefined}
                    label={locked ? MSG.SIGNATURE_SELL_PROTECTED_BADGE : confirming ? '정말 판매' : MSG.SHOP_MODE_SELL}
                    className="min-h-[44px] min-w-11 px-3 text-[13px]"
                />
            </div>
        </div>
    );
};

/** 판매 목록 — 싼 것부터. 한 번 누르면 확인, 한 번 더 누르면 판다. */
const ShopSellList = ({ player, actions }: ShopSellListProps) => {
    const [sellConfirmId, setSellConfirmId] = useState<string | null | undefined>(null);
    // G4: 일괄 판매 확인은 '본 대상 집합'에 묶인다 — 대상이 바뀌면(장착 · 판매 · 강화) 확인이 저절로 풀린다.
    const [bulkConfirmKey, setBulkConfirmKey] = useState<string | null>(null);
    const sellItems = useMemo(() => (
        [...(player.inv || [])]
            .filter((item) => !String(item.id).startsWith('starter_'))
            .sort((a, b) => (a.price || 0) - (b.price || 0))
    ), [player.inv]);
    const unused = useMemo(() => getUnusedEquipmentSummary(player), [player]);
    const unusedKey = unused.items.map((item) => item.id).join('|');
    const isBulkConfirming = bulkConfirmKey !== null && bulkConfirmKey === unusedKey;

    const pressBulk = () => {
        if (!isBulkConfirming) {
            setBulkConfirmKey(unusedKey);
            setSellConfirmId(null);
            return;
        }
        actions?.sellUnusedEquipment?.(unused.items.map((item) => String(item.id)));
        setBulkConfirmKey(null);
    };
    const pressSell = (item: Item) => {
        if (sellConfirmId === item.id) {
            actions?.market?.('sell', item);
            setSellConfirmId(null);
            return;
        }
        setSellConfirmId(item.id);
        setBulkConfirmKey(null);
    };

    if (sellItems.length === 0) {
        return (
            <div className="ae-sunk rounded-ae-md py-10 text-center font-readable text-[13px] text-ae-ink-2">
                판매할 수 있는 아이템이 없습니다.
            </div>
        );
    }
    return (
        <>
            {unused.items.length > 0 && actions?.sellUnusedEquipment && (
                <BulkSellCard summary={unused} confirming={isBulkConfirming} onPress={pressBulk} />
            )}
            <div className="ae-town-group">
                {sellItems.map((item) => (
                    <SellRow key={item.id} item={item} player={player} confirming={sellConfirmId === item.id} onPress={() => pressSell(item)} />
                ))}
            </div>
        </>
    );
};

export default ShopSellList;
