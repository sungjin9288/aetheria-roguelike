import type { Ref } from 'react';
import { motion as Motion } from 'framer-motion';
import { X, Zap } from 'lucide-react';
import { GS } from '../reducers/gameStates';
import type { GameMode } from '../reducers/gameStates';
import { getConsumableDescription } from '../utils/consumablePresentation';
import { getItemIconAssetSrc } from '../utils/itemVisuals';
import type { Item } from '../types/index.js';
import { MSG } from '../data/messages';

/**
 * QuickSlot — 빠른 소모품 칸 (Feature #8)
 * props:
 *   slots: [item | null, item | null, item | null]
 *   onUse: (item: Item) => void
 *   gameState: GameMode
 *   inventory: 가방 — 칸에 넣은 물건과 같은 이름이 몇 개 남았는지 센다
 *
 * cycle 399: onAssign / onUnassign dead props 정리 — QuickSlot 본체
 *   destructure 미사용 + 외부 pass 0건. QuickSlotAssigner는 별개 컴포넌트로 onAssign 사용.
 */
// cycle 494: 조밀 prop 인터페이스 제거 — 1 callsite (TerminalView) 전달 0건.
//   본체 9 ternary 모두 false 가지 선택 cascade.
interface QuickSlotProps {
    slots: Array<Item | null>;
    onUse?: (item: Item, idx: number) => void;
    gameState?: GameMode;
    inventory?: readonly Item[];
}

// cycle 581: slots default [null, null, null] 제거 — 1 production caller
//   (TerminalView:287 <QuickSlot slots={quickSlots} ... />) 명시 전달이라
//   default 도달 불가. 청소 메가 시리즈 72번째.
const QuickSlot = ({ slots, onUse, gameState, inventory }: QuickSlotProps) => {
    const canUse = gameState === GS.COMBAT || gameState === GS.IDLE;

    // 칸은 아이템 그림과 남은 개수뿐이다 — 회복량 · 효과는 이름과 함께 낭독기와 길게 누른 설명이 말한다. 빈 칸은 옅은 윤곽이다.
    return (
        <div className="flex items-center gap-2">
            {slots.map((item, i) => {
                const left = item ? inventory?.filter((entry) => entry.name === item.name).length : undefined;
                const label = item
                    ? MSG.QUICK_SLOT_USE_ARIA(item.name, getConsumableDescription(item, { includeTurnCost: true }), i + 1, left)
                    : MSG.QUICK_SLOT_EMPTY_LABEL(i + 1);
                return (
                    <Motion.button
                        key={i}
                        data-testid={`quick-slot-${i}`}
                        whileTap={item && canUse ? { scale: 0.94 } : {}}
                        onClick={() => item && canUse && onUse?.(item, i)}
                        title={label}
                        aria-label={label}
                        className={`ae-quick-slot relative flex h-11 w-11 items-center justify-center rounded-ae-sm ${item
                            ? canUse ? 'is-ready cursor-pointer' : 'is-idle cursor-default'
                            : 'is-empty cursor-default'}`}
                    >
                        {item && <img src={getItemIconAssetSrc(item)} alt="" draggable={false} className="ae-quick-slot-art pixelated" />}
                        {left !== undefined && (
                            <span data-testid={`quick-slot-count-${i}`} className="ae-quick-slot-count text-[11px] tabular-nums">{left}</span>
                        )}
                    </Motion.button>
                );
            })}
        </div>
    );
};

/** 빠른 칸에 넣을 수 있는 물건 — 전투 · 대기에서 바로 쓰는 소모품. */
const isQuickSlotItem = (item: Item | null | undefined): item is Item & { name: string } => (
    Boolean(item?.name && item.type && ['hp', 'mp', 'buff', 'cure'].includes(item.type))
);

/** QuickSlotAssigner가 실제로 다루는 인벤토리 아이템 → 빠른 칸 배치 콜백. */
type OnAssignQuickSlot = (idx: number, item: Item | null) => void;

interface QuickSlotToggleProps {
    item?: Item | null;
    currentSlots?: Array<Item | null>;
    open: boolean;
    onToggle: () => void;
    ref?: Ref<HTMLButtonElement>;
}

/** 가방 줄의 '빠른 칸' 단추 하나 — 누르면 칸 고르기(QuickSlotAssigner)가 열린다. 넣어 둔 칸이 있으면 그 번호를 든다. */
export const QuickSlotToggle = ({ item, currentSlots, open, onToggle, ref }: QuickSlotToggleProps) => {
    if (!isQuickSlotItem(item)) return null;
    const slot = (currentSlots?.findIndex((entry) => entry?.id === item.id) ?? -1) + 1;
    const label = slot > 0 ? MSG.QUICK_SLOT_CHANGE_ARIA(item.name, slot) : MSG.QUICK_SLOT_CHOOSE_ARIA(item.name);
    return (
        <button
            ref={ref}
            type="button"
            data-testid="quick-slot-toggle"
            data-slot={slot > 0 ? slot : undefined}
            aria-expanded={open}
            aria-label={label}
            title={label}
            onClick={onToggle}
            className={`ae-quick-slot flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-ae-sm font-readable text-[11px] font-bold leading-none ${slot > 0 || open ? 'is-ready text-ae-ether-hi' : 'is-empty text-ae-ink-2'}`}
        >
            {slot > 0 ? <span className="text-[13px] tabular-nums">{slot}</span> : <Zap size={13} aria-hidden="true" />}
            {MSG.QUICK_SLOT_LABEL}
        </button>
    );
};

interface QuickSlotAssignerProps {
    item?: Item | null;
    slotCount?: number;
    onAssign: OnAssignQuickSlot;
    currentSlots?: Array<Item | null>;
}

/** QuickSlotAssigner — 어느 칸에 넣을지 고르는 줄. 칸마다 지금 든 물건의 그림을 보인다. */
export const QuickSlotAssigner = ({ item, slotCount = 3, onAssign, currentSlots }: QuickSlotAssignerProps) => {
    if (!isQuickSlotItem(item)) return null;
    const assignedIndex = currentSlots?.findIndex((entry) => entry?.id === item.id) ?? -1;

    return (
        <div role="group" aria-label={MSG.QUICK_SLOT_CHOOSE_ARIA(item.name)} className="flex items-center justify-end gap-2">
            {Array.from({ length: slotCount }, (_, i) => {
                const occupied = currentSlots?.[i];
                return (
                    <button
                        key={i}
                        type="button"
                        data-testid={`quick-slot-assign-${i}`}
                        aria-label={MSG.QUICK_SLOT_ASSIGN_ARIA(i + 1, occupied?.name)}
                        aria-pressed={assignedIndex === i}
                        onClick={() => onAssign(i, item)}
                        className={`ae-quick-slot relative flex h-11 w-11 items-center justify-center rounded-ae-sm text-[13px] font-bold tabular-nums ${assignedIndex === i ? 'is-ready text-ae-ether-hi' : occupied ? 'text-ae-ink' : 'is-empty text-ae-ink-2'}`}
                        title={MSG.QUICK_SLOT_ASSIGN_ARIA(i + 1, occupied?.name)}
                    >
                        {occupied ? (
                            <>
                                <img src={getItemIconAssetSrc(occupied)} alt="" draggable={false} className="ae-quick-slot-art pixelated" />
                                <span className="ae-quick-slot-count text-[11px]">{i + 1}</span>
                            </>
                        ) : i + 1}
                    </button>
                );
            })}
            {assignedIndex >= 0 && (
                <button
                    type="button"
                    data-testid="quick-slot-unassign"
                    aria-label={MSG.QUICK_SLOT_UNASSIGN}
                    onClick={() => onAssign(assignedIndex, null)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-ae-sm text-ae-ink-3 hover:text-ae-ink"
                    title={MSG.QUICK_SLOT_UNASSIGN}
                >
                    <X size={14} aria-hidden="true" />
                </button>
            )}
        </div>
    );
};

export default QuickSlot;
