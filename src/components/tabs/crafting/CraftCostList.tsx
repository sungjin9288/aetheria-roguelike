import type { ReactNode } from 'react';
import { Coins } from 'lucide-react';
import { MSG } from '../../../data/messages';
import { findItemByName } from '../../../utils/gameUtils';
import ItemIcon from '../../icons/ItemIcon';

export interface CraftCostInput {
    name: string;
    owned: number;
    required: number;
    enough: boolean;
}

interface CraftCostListProps {
    inputs: CraftCostInput[];
    gold: number;
    hasGold: boolean;
    /** 재료마다 덧붙일 말(쓰일 사본의 강화 수치). */
    renderInputNote?: (inputName: string) => ReactNode;
}

const CostCell = ({ enough, icon, children }: { enough: boolean; icon: ReactNode; children: ReactNode }) => (
    <li
        data-testid="craft-cost"
        data-enough={enough ? 'true' : 'false'}
        className="ae-sunk inline-flex min-h-8 items-center gap-1.5 rounded-ae-sm py-0.5 pl-1 pr-2 font-readable text-[12px] text-ae-ink-2"
    >
        {icon}
        {children}
    </li>
);

const getAmountClass = (enough: boolean): string => `font-bold tabular-nums ${enough ? 'text-ae-good' : 'text-ae-threat'}`;

/** 드는 것 한 줄 — 재료는 그림 + 이름 + 가진 수/필요한 수, 골드는 들 때만. 제작법과 가방 단계가 함께 쓴다. */
const CraftCostList = ({ inputs, gold, hasGold, renderInputNote }: CraftCostListProps) => (
    <ul className="flex flex-wrap items-center gap-1.5">
        {inputs.map((input) => (
            <CostCell
                key={input.name}
                enough={input.enough}
                icon={<ItemIcon item={findItemByName(input.name) ?? { name: input.name, type: 'mat' }} size={26} />}
            >
                {input.name}
                <span className={getAmountClass(input.enough)}>{input.owned}/{input.required}</span>
                {renderInputNote?.(input.name)}
            </CostCell>
        ))}
        {gold > 0 && (
            <CostCell enough={hasGold} icon={<Coins size={15} aria-hidden="true" className="ml-1 text-ae-gold-text" />}>
                {MSG.CRAFT_COST_GOLD}
                <span className={getAmountClass(hasGold)}>{gold.toLocaleString('ko-KR')}</span>
            </CostCell>
        )}
    </ul>
);

export default CraftCostList;
