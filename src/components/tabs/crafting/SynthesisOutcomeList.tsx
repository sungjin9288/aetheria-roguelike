import { RARITY_CLASSES } from '../../../data/constants';
import type { Player } from '../../../types/index.js';
import { getEquipmentComparison } from '../../../utils/equipmentUtils';
import { getItemRarity } from '../../../utils/gameUtils';
import type { ItemOutcomePreview } from '../../../utils/itemInvestmentPreview';
import EquipmentCompareLine from '../../EquipmentCompareLine';
import ItemIcon from '../../icons/ItemIcon';

const VISIBLE_OUTCOMES = 6;

/** 합성 결과 후보 — 그림 · 이름 · 효과 · 지금 장비와의 비교 한 줄. */
const SynthesisOutcomeList = ({ player, outcomes }: { player: Player; outcomes: ItemOutcomePreview[] }) => (
    <div className="ae-town-group">
        {outcomes.slice(0, VISIBLE_OUTCOMES).map(({ item, statText }) => {
            const comparison = getEquipmentComparison(player, item);
            return (
                <div key={item.name} data-testid="synthesis-output-candidate" className="ae-town-row flex items-center gap-2 px-2.5 py-2">
                    <ItemIcon item={item} size={34} showBorder className="shrink-0" />
                    <div className="min-w-0 flex-1">
                        <div className={`aether-type-body break-words font-readable font-bold ${RARITY_CLASSES[getItemRarity(item)] || 'text-ae-ink'}`}>{item.name}</div>
                        <div className="aether-type-label mt-0.5 font-readable text-ae-ink-2">{statText}</div>
                        {comparison && <EquipmentCompareLine comparison={comparison} job={player.job} testId={`synthesis-comparison-${item.name}`} />}
                    </div>
                </div>
            );
        })}
        {outcomes.length > VISIBLE_OUTCOMES && (
            <div className="ae-town-row aether-type-label px-2.5 py-2 font-readable text-ae-ink-2">그 외 {outcomes.length - VISIBLE_OUTCOMES}개 후보</div>
        )}
    </div>
);

export default SynthesisOutcomeList;
