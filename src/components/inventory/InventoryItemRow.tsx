import { useRef, useState } from 'react';
import { motion as Motion } from 'framer-motion';
import PixelIcon from '../ui/PixelIcon';
import { MSG } from '../../data/messages';
import { RARITY_CLASSES } from '../../data/constants';
import { isSignatureItem } from '../../data/signatureItems.js';
import { isEquipmentUseItem, isInventoryUseAccepted } from '../../systems/consumableRules';
import type { Item, Player } from '../../types/index.js';
import { getEnhanceBranchSummary } from '../../utils/enhanceBranchView';
import { getEnhanceAvailability } from '../../utils/enhancementUtils';
import { getEquipmentComparison, getEquipmentIdentity } from '../../utils/equipmentUtils';
import { getItemRarity } from '../../utils/gameUtils';
import { getItemSummary } from '../../utils/itemSummary';
import { getTraitItemResonance, type getTraitProfile } from '../../utils/runProfileUtils';
import SignalChip from '../archive/SignalChip';
import EquipmentCompareLine from '../EquipmentCompareLine';
import ItemIcon from '../icons/ItemIcon';
import { QuickSlotAssigner, QuickSlotToggle } from '../QuickSlot';
import ActionButton from '../ui/ActionButton';
import Chip from '../ui/Chip';

interface InventoryItemRowProps {
    item: Item;
    count: number;
    index: number;
    player: Player;
    traitProfile: ReturnType<typeof getTraitProfile>;
    showDetails: boolean;
    quickSlots?: Array<Item | null>;
    onAssignQuickSlot?: (idx: number, item: Item | null) => void;
    onUse?: (item: Item) => void;
    onEnhance?: (item: Item) => void;
}

const isEquippedItem = (player: Player, item: Item) => {
    const identity = getEquipmentIdentity(item);
    return [player.equip?.weapon, player.equip?.armor, player.equip?.offhand]
        .some((equipped) => getEquipmentIdentity(equipped) === identity);
};

/** 이름 줄 — 등급 색 이름 · 강화 단계 · 개수, 전설 각인 · 장착 중 표시. */
const ItemNameLine = ({ item, count, equipped, resonance }: { item: Item; count: number; equipped: boolean; resonance: ReturnType<typeof getTraitItemResonance> | null }) => {
    const isSignature = isSignatureItem(item);
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span className={`text-[14px] font-readable font-bold ${isSignature ? 'text-ae-gold-hi' : RARITY_CLASSES[getItemRarity(item)] || 'text-ae-ink'}`}>{item.name}</span>
            {(item.enhance || 0) > 0 && <span className="text-[13px] font-bold tabular-nums text-ae-gold-text">+{item.enhance}</span>}
            {count > 1 && <span className="text-[13px] tabular-nums text-ae-ink-3">x{count}</span>}
            {isSignature && (
                <Chip tone="gold" icon={<PixelIcon name="sparkle" />} data-testid={`inventory-signature-chip-${item.id || item.name}`}>전설 각인</Chip>
            )}
            {equipped && <SignalChip tone="equipped">장착 중</SignalChip>}
            {resonance?.label && <SignalChip tone={resonance.score >= 6 ? 'recommended' : 'resonance'}>{resonance.label}</SignalChip>}
        </div>
    );
};

/** 설명 칸 — 장비는 지금 장비와의 비교 한 줄, 그 밖은 효과 한 줄. 능력치 문장 · 강화 갈래는 상세 보기에서 더한다. */
const ItemBody = ({ item, count, player, traitProfile, showDetails }: Pick<InventoryItemRowProps, 'item' | 'count' | 'player' | 'traitProfile' | 'showDetails'>) => {
    const comparison = getEquipmentComparison(player, item);
    const equipped = isEquippedItem(player, item);
    const summary = getItemSummary(item);
    const branchSummary = showDetails ? getEnhanceBranchSummary(item, player) : null;
    return (
        <div data-testid="inventory-item-body" className="min-w-0 flex-[1_1_10rem]">
            <ItemNameLine item={item} count={count} equipped={equipped} resonance={showDetails ? getTraitItemResonance(item, traitProfile, player) : null} />
            {comparison && !equipped && (
                <EquipmentCompareLine
                    comparison={comparison}
                    job={player.job}
                    detailed={showDetails}
                    testId={`inventory-equipment-decision-${item.id || item.name}`}
                    setTestId={`inventory-set-contribution-${item.id || item.name}`}
                />
            )}
            {(!comparison || showDetails) && summary && (
                <div className="mt-1 text-[12px] font-readable leading-relaxed text-ae-ink-2">{summary}</div>
            )}
            {branchSummary && (
                <div data-testid={`inventory-enhance-branches-${item.id || item.name}`} className="mt-1 text-[12px] font-readable leading-relaxed text-ae-gold-text">{branchSummary}</div>
            )}
        </div>
    );
};

const EnhanceButton = ({ item, onEnhance }: Pick<InventoryItemRowProps, 'item' | 'onEnhance'>) => (
    <ActionButton
        data-testid={`inventory-enhance-${item.id || item.name}`}
        variant="ghost"
        onClick={() => onEnhance?.(item)}
        aria-label={MSG.INVENTORY_ENHANCE_ARIA(item.name)}
        title={MSG.INVENTORY_ENHANCE_ARIA(item.name)}
        className="min-h-11 min-w-11 px-1.5 text-[13px]"
        label={MSG.INVENTORY_ENHANCE_ACTION}
    />
);

/** Wave 61 (원장 §61.3): 리듀서(USE_INVENTORY_ITEM)가 받는 종류에만 버튼을 그린다 — 판정은 isInventoryUseAccepted 하나다. */
const UseButton = ({ item, onUse }: Pick<InventoryItemRowProps, 'item' | 'onUse'>) => (isInventoryUseAccepted(item) ? (
    <ActionButton
        data-testid={`inventory-use-${item.id || item.name}`}
        onClick={() => onUse?.(item)}
        className="min-h-11 min-w-11 px-2.5 text-[13px]"
        label={isEquipmentUseItem(item) ? MSG.INVENTORY_EQUIP_ACTION : MSG.INVENTORY_USE_ACTION}
    />
) : null);

/**
 * 가방 한 줄(2026-12 묶음 B) — 그림 · 이름 · 비교 한 줄 · 조작.
 * 못 쓰는 장비는 그림을 어둡게 하고 이유를 비교 줄에서 한 번만 말한다(누를 수 없는 단추는 그리지 않는다). 강화 비용은 강화 창이 보인다.
 */
const InventoryItemRow = ({ item, count, index, player, traitProfile, showDetails, quickSlots, onAssignQuickSlot, onUse, onEnhance }: InventoryItemRowProps) => {
    const [pickingSlot, setPickingSlot] = useState(false);
    const slotToggleRef = useRef<HTMLButtonElement>(null);
    const usable = getEquipmentComparison(player, item)?.equipable ?? true;
    const isSignature = isSignatureItem(item);
    const canEnhance = Boolean(onEnhance) && getEnhanceAvailability(item, player.gold ?? 0, player.inv || []).canEnhance;
    const rowClass = isSignature
        ? 'ae-equip-slot is-signature -mx-1.5 my-1 rounded-ae-md px-1.5'
        : isEquippedItem(player, item) ? 'ae-inventory-equipped -mx-1.5 my-1 rounded-ae-md px-1.5' : '';

    const assignSlot = (slot: number, next: Item | null) => {
        onAssignQuickSlot?.(slot, next);
        setPickingSlot(false);
        slotToggleRef.current?.focus();
    };

    return (
        <Motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: Math.min(index, 8) * 0.03, duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            data-testid="inventory-item-row"
            data-is-signature={isSignature ? 'true' : 'false'}
            data-usable={usable ? 'true' : 'false'}
            className={`flex min-h-[54px] flex-wrap items-center justify-between gap-y-2 py-2.5 ${rowClass}`}
        >
            <ItemIcon item={item} size={40} showBorder className={`mr-2 ${usable ? '' : 'opacity-60 grayscale'}`} />
            {/* Wave 68: 설명 칸이 10rem보다 좁아지면 버튼 열이 다음 줄(오른쪽)로 내려간다(원장 §69.5). */}
            <ItemBody item={item} count={count} player={player} traitProfile={traitProfile} showDetails={showDetails} />
            <div className="ml-auto flex shrink-0 items-center gap-1 pl-1">
                {canEnhance && <EnhanceButton item={item} onEnhance={onEnhance} />}
                {onAssignQuickSlot && (
                    <QuickSlotToggle ref={slotToggleRef} item={item} currentSlots={quickSlots} open={pickingSlot} onToggle={() => setPickingSlot((open) => !open)} />
                )}
                {usable && <UseButton item={item} onUse={onUse} />}
            </div>
            {pickingSlot && onAssignQuickSlot && (
                <div className="basis-full"><QuickSlotAssigner item={item} currentSlots={quickSlots} onAssign={assignSlot} /></div>
            )}
        </Motion.div>
    );
};

export default InventoryItemRow;
