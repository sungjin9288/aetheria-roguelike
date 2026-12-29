import React, { useCallback, useMemo } from 'react';
import { motion as Motion } from 'framer-motion';
import { Star, Package, AlertCircle, ListTree } from 'lucide-react';
import { getEquipmentDecision, getEquipmentDisclosure, pickBestEquippable } from '../utils/equipmentUtils';
import { getEnhancePreview, type EnhanceItemSlot } from '../utils/enhancementUtils';
import { getEnhanceBranchStages } from '../utils/enhanceBranchView';
import { getTraitProfile } from '../utils/runProfileUtils';
import { MSG } from '../data/messages';
import { BALANCE } from '../data/constants';
import { getInventoryCapacity } from '../utils/inventoryCapacity';
import { getAutoSellMaterialTargets } from '../utils/bagCrafting';
import ActionButton from './ui/ActionButton';
import InventoryItemRow from './inventory/InventoryItemRow';
import EnhanceDecisionCard from './EnhanceDecisionCard';
import type { GameActions } from '../hooks/actionDeps';
import type { Item, Player } from '../types/index.js';
import type { InventoryFilterId, InventoryFilterRequest } from '../utils/inventoryFilters';

/** SmartInventory가 실제로 호출하는 액션만 좁혀 받는다 (장착/강화/일괄 판매). */
type SmartInventoryActions = Pick<GameActions, 'useItem' | 'enhanceItem' | 'autoSell'>;

/** 인벤토리 그룹 1건 — 이름(+강화 단계) 기준으로 묶인 아이템과 개수. `key`가 줄의 정체다(목록이 줄어도 열어 둔 칸 고르기가 옆 줄로 옮겨 가지 않는다). */
interface GroupedInventoryEntry {
    key: string;
    item: Item;
    count: number;
}

// cycle 482: 컴팩트 prop 인터페이스 제거 — cycle 471이 Dashboard callsite 전달
//   제거 후 caller 0건. cascade로 토글 상태 + 33 ternary + 5 const 일괄 정리
//   (cycle 472-479/481 paired의 11번째 / 마지막 panel cleanup으로 cascade 완료).
interface SmartInventoryProps {
    player: Player;
    actions?: SmartInventoryActions;
    quickSlots?: Array<Item | null>;
    onAssignQuickSlot?: (idx: number, item: Item | null) => void;
    /** 이 분류로 열어 달라는 요청 — 요청 번호가 바뀔 때마다 분류를 그쪽으로 옮긴다(그 뒤는 플레이어가 고른다). */
    filterRequest?: InventoryFilterRequest | null;
}

/**
 * SmartInventory — 인벤토리 스마트 필터 + 장비 비교 (시나리오 2)
 */
const FILTERS: Array<{ id: InventoryFilterId; label: string }> = [
    { id: 'all', label: MSG.INV_FILTER_ALL },
    { id: 'weapon', label: MSG.INV_FILTER_WEAPON },
    { id: 'armor', label: MSG.INV_FILTER_ARMOR },
    { id: 'shield', label: MSG.INV_FILTER_SHIELD },
    { id: 'hp', label: MSG.INV_FILTER_CONSUMABLE },
    { id: 'material', label: MSG.INV_FILTER_MATERIAL },
];

const ITEM_TYPE_TO_FILTER: Record<string, string> = {
    weapon: 'weapon',
    armor: 'armor',
    shield: 'shield',
    hp: 'hp',
    mp: 'hp',
    buff: 'hp',
    cure: 'hp',
    mat: 'material',
};

// cycle 452: 컴팩트 default 제거 — Dashboard 호출자가 명시 전달이라 도달 불가.
const SmartInventory = ({ player, actions, quickSlots, onAssignQuickSlot, filterRequest = null }: SmartInventoryProps) => {
    const [activeFilter, setActiveFilter] = React.useState<InventoryFilterId>(filterRequest?.filter ?? 'all');
    const [appliedRequestNonce, setAppliedRequestNonce] = React.useState(filterRequest?.nonce);
    if (filterRequest && filterRequest.nonce !== appliedRequestNonce) {
        setAppliedRequestNonce(filterRequest.nonce);
        setActiveFilter(filterRequest.filter);
    }
    const [detailOverride, setDetailOverride] = React.useState<boolean | null>(null);
    const [enhanceTarget, setEnhanceTarget] = React.useState<{ item: Item; slot: EnhanceItemSlot } | null>(null);
    const disclosure = getEquipmentDisclosure(player);
    // 목록은 비교 한 줄이 기본이다 — 능력치 문장은 상세 보기(또는 설정 '상세')에서 편다.
    const showDetails = detailOverride ?? disclosure.mode === 'full';
    const enhancePreview = useMemo(() => (
        enhanceTarget
            ? getEnhancePreview(enhanceTarget.item, player.gold ?? 0, player.inv || [], enhanceTarget.slot)
            : null
    ), [enhanceTarget, player.gold, player.inv]);
    const traitProfile = useMemo(
        () => getTraitProfile(player, { maxHp: player.maxHp, maxMp: player.maxMp }),
        [player]
    );

    const grouped = useMemo(() => {
        const map: Record<string, GroupedInventoryEntry> = {};
        for (const item of (player.inv || [])) {
            // Enhanced items are unique — group by name+enhance; non-equipment groups by name only
            const enhance = item.enhance || 0;
            const isEquipType = ['weapon', 'armor', 'shield'].includes(item.type as string);
            const key = (isEquipType ? `${item.name}__+${enhance}__${item.id}` : item.name) as string;
            if (!map[key]) map[key] = { key, item, count: 0 };
            map[key].count++;
        }
        return Object.values(map);
    }, [player.inv]);

    const filtered = useMemo(() => {
        if (activeFilter === 'all') return grouped;
        return grouped.filter(({ item }) => {
            const f = ITEM_TYPE_TO_FILTER[item.type ?? ''] || item.type;
            return f === activeFilter;
        });
    }, [grouped, activeFilter]);

    // A2 (2026-09 감사 G4): bestWeapon은 getEquipPreview 점수, bestArmor는 raw val이라
    //   두 슬롯의 "최적" 정책이 서로 달랐다(방어구는 강화·직업 제한을 무시).
    //   pickBestEquippable이 두 슬롯 모두 getEquipmentDecision 점수(강화 반영)로 통일한다.
    //   Codex: 추천은 "지금 장착 가능한 실제 업그레이드"만 — upgradesOnly가 score > 0을 요구한다.
    const bestWeapon = useMemo(() => pickBestEquippable(player, 'weapon', { upgradesOnly: true }), [player]);
    const bestArmor = useMemo(() => pickBestEquippable(player, 'armor', { upgradesOnly: true }), [player]);

    const isEquipUpgrade = useCallback((item: Item) => {
        const decision = getEquipmentDecision(player, item);
        return Boolean(decision?.equipable && decision.score > 0);
    }, [player]);

    const enhanceBranchStages = useMemo(() => (
        enhanceTarget ? getEnhanceBranchStages(player, enhanceTarget.item, enhanceTarget.slot) : []
    ), [enhanceTarget, player]);

    const confirmEnhancement = (branches: string[]) => {
        if (!enhanceTarget || !enhancePreview?.affordable) return;

        const itemId = enhanceTarget.item.id || (enhanceTarget.slot ? `equip:${enhanceTarget.slot}` : null);
        if (itemId) actions?.enhanceItem?.(itemId, branches);
        setEnhanceTarget(null);
    };

    const handleSmartEquip = () => {
        if (bestWeapon && isEquipUpgrade(bestWeapon)) actions?.useItem(bestWeapon);
        if (bestArmor && isEquipUpgrade(bestArmor)) actions?.useItem(bestArmor);
    };

    // 시나리오 2: 인벤토리 과밀 감지 — 기본 20칸에서 18(2칸 남음)이던 여유를 지금 상한에서 뺀다(2026-09 Wave 33:
    //   제작한 가방·크리스털 확장을 따라간다).
    const inventoryCapacity = getInventoryCapacity(player);
    const isInvNearFull = (player.inv || []).length
        >= inventoryCapacity - (BALANCE.INV_MAX_SIZE - BALANCE.INV_FULL_THRESHOLD);
    const sellableMatCount = useMemo(() => getAutoSellMaterialTargets(player).length, [player]);

    return (
        <div className="space-y-3">
            <div
                data-testid="inventory-equipment-disclosure"
                data-equipment-view={showDetails ? 'full' : 'summary'}
                className="flex items-center justify-between gap-3 px-1"
            >
                <div className="min-w-0 text-[13px] font-readable font-bold text-ae-ink">장비 비교</div>
                <ActionButton
                    variant="ghost"
                    data-testid="inventory-detail-toggle"
                    aria-expanded={showDetails}
                    onClick={() => setDetailOverride(!showDetails)}
                    className="min-h-11 shrink-0 px-3 text-[12px]"
                    icon={<ListTree size={14} />}
                    label={showDetails ? '간단히 보기' : '상세 보기'}
                />
            </div>

            {/* Filter Bar — 2026-10 에테르 유리: 분류는 기록 탭과 같은 선택 알약(에테르 물빛 = 지금 고른 것). */}
            <div className="flex flex-wrap items-center gap-1 px-0.5">
                {FILTERS.map((f) => (
                    <button
                        key={f.id}
                        type="button"
                        data-active={activeFilter === f.id ? 'true' : 'false'}
                        aria-pressed={activeFilter === f.id}
                        onClick={() => {
                            setActiveFilter(f.id);
                        }}
                        className="ae-archive-tab min-h-11 rounded-ae-sm px-3 text-[13px] font-readable font-bold"
                    >
                        {f.label}
                    </button>
                ))}

                {/* Smart Equip Button */}
                {(bestWeapon || bestArmor) && (
                    <ActionButton
                        variant="glass"
                        onClick={handleSmartEquip}
                        className="ml-auto min-h-11 px-3 text-[13px]"
                        title={MSG.UI_AUTO_EQUIP_BEST}
                        icon={<Star size={14} className="text-ae-gold" />}
                        label="추천 장착"
                    />
                )}
            </div>

            {/* 시나리오 2: 인벤토리 과밀 배너 + 일괄 판매 */}
            {isInvNearFull && sellableMatCount > 0 && (
                <Motion.div
                    data-testid="inventory-bulk-sell-banner"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
                    className="ae-well flex items-center justify-between gap-2 px-3 py-2"
                >
                    <div className="flex items-center gap-2 text-[13px] font-readable text-ae-gold-text">
                        <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
                        <span>{MSG.BAG_AUTOSELL_NOTICE((player.inv || []).length, inventoryCapacity, sellableMatCount)}</span>
                    </div>
                    <ActionButton
                        variant="glass"
                        onClick={() => actions?.autoSell?.()}
                        className="min-h-11 shrink-0 px-3 text-[13px]"
                        icon={<Package size={14} />}
                        label="일괄 정리"
                    />
                </Motion.div>
            )}

            {/* Item List — 2026-10 에테르 유리: 상자 대신 hairline으로 나뉜 줄. 장착 중 · 전설 각인 줄만 물빛으로 띄운다. */}
            <div className="ae-card ae-rows px-3 py-1">
                {filtered.length === 0 && (
                    <div className="py-6 text-center text-[13px] font-readable text-ae-ink-3">
                        이 분류에 아이템이 없습니다
                    </div>
                )}
                {filtered.map(({ key, item, count }, i) => (
                    <InventoryItemRow
                        key={key}
                        item={item}
                        count={count}
                        index={i}
                        player={player}
                        traitProfile={traitProfile}
                        showDetails={showDetails}
                        quickSlots={quickSlots}
                        onAssignQuickSlot={onAssignQuickSlot}
                        onUse={actions?.useItem}
                        onEnhance={actions?.enhanceItem && (showDetails || !disclosure.isEarlyJourney) ? (target) => setEnhanceTarget({ item: target, slot: null }) : undefined}
                    />
                ))}
            </div>

            {enhancePreview && (
                <EnhanceDecisionCard
                    preview={enhancePreview}
                    branchStages={enhanceBranchStages}
                    equipped={Boolean(enhanceTarget?.slot)}
                    onCancel={() => setEnhanceTarget(null)}
                    onConfirm={confirmEnhancement}
                />
            )}
        </div>
    );
};

export default SmartInventory;
