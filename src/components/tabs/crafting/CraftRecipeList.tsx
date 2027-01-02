import { RARITY_CLASSES } from '../../../data/constants';
import { MSG } from '../../../data/messages';
import type { ItemRecipeDef, Player } from '../../../types/index.js';
import { getEquipmentComparison } from '../../../utils/equipmentUtils';
import { getItemRarity } from '../../../utils/gameUtils';
import { getItemSummary, isEquipmentItem } from '../../../utils/itemSummary';
import { getCraftingInvestmentPreview, type CraftingInvestmentPreview } from '../../../utils/itemInvestmentPreview';
import { getRecipeInputEnhanceUsage } from '../../../utils/recipeInputSelection';
import EquipmentCompareLine from '../../EquipmentCompareLine';
import ItemIcon from '../../icons/ItemIcon';
import ActionButton from '../../ui/ActionButton';
import CraftCostList from './CraftCostList';

interface CraftRecipeListProps {
    player: Player;
    recipes: ItemRecipeDef[];
    onCraft: (recipeId: string) => void;
}

/** 만들 수 없는 이유 하나 — 무엇이 모자란지는 재료 줄의 수가 말한다. */
const getCraftBlockReason = ({ canCraft, inputs }: CraftingInvestmentPreview): string | null => {
    if (canCraft) return null;
    return inputs.every((input) => input.enough) ? MSG.CRAFT_BLOCK_GOLD : MSG.CRAFT_BLOCK_INPUT;
};

/** 만들어지는 물건 — 이름 · 효과 · 지금 장비와의 비교. 무기의 종류는 효과 문장이 이미 말한다('한손 무기 · …'). */
const RecipeOutput = ({ player, recipe, output, dim }: { player: Player; recipe: ItemRecipeDef; output: CraftingInvestmentPreview['output']; dim: boolean }) => {
    const comparison = getEquipmentComparison(player, output?.item);
    return (
        <div data-testid={`crafting-output-${recipe.id}`} className="min-w-0 flex-1">
            <div className={`break-words font-readable text-[14px] font-bold ${output ? RARITY_CLASSES[getItemRarity(output.item)] || 'text-ae-ink' : 'text-ae-ink'} ${dim ? 'opacity-75' : ''}`}>{recipe.name}</div>
            {output && (
                <div className="mt-0.5 font-readable text-[12px] leading-snug text-ae-ink-2">
                    {[
                        isEquipmentItem(output.item) && output.tierLabel,
                        (output.item.type === 'armor' || output.item.type === 'shield') && output.typeLabel,
                        getItemSummary(output.item),
                    ].filter(Boolean).join(' · ')}
                </div>
            )}
            {comparison && (
                <EquipmentCompareLine
                    comparison={comparison}
                    job={player.job}
                    testId={`crafting-comparison-${recipe.id}`}
                />
            )}
        </div>
    );
};

const CraftRecipeRow = ({ player, recipe, onCraft }: { player: Player; recipe: ItemRecipeDef; onCraft: (recipeId: string) => void }) => {
    const preview = getCraftingInvestmentPreview(player, recipe);
    // 같은 이름의 사본 중 강화된 것이 있으면 제작에 쓰일 사본의 +N을 보인다(Wave 62 C8 — 낮은 강화부터 쓴다).
    const enhanceUsage = getRecipeInputEnhanceUsage(player.inv, recipe);
    const reason = getCraftBlockReason(preview);
    return (
        <div
            data-testid={`crafting-recipe-${recipe.id}`}
            data-craft-state={reason ? 'locked' : 'ready'}
            className={`aether-craft-row flex flex-col gap-2 px-3 py-2.5 ${reason ? 'aether-locked-row' : ''}`}
        >
            <div className="flex items-start gap-3">
                {preview.output && <ItemIcon item={preview.output.item} size={42} showBorder className={`mt-0.5 shrink-0 ${reason ? 'opacity-60 grayscale' : ''}`} />}
                <RecipeOutput player={player} recipe={recipe} output={preview.output} dim={reason !== null} />
                <ActionButton
                    data-testid="crafting-recipe-action"
                    onClick={() => recipe.id && onCraft(recipe.id)}
                    disabled={reason !== null}
                    label={reason ?? MSG.CRAFT_ACTION}
                    className="aether-disabled-action min-h-[44px] shrink-0 whitespace-nowrap px-3.5 text-[13px]"
                />
            </div>
            <CraftCostList
                inputs={preview.inputs}
                gold={recipe.gold ?? 0}
                hasGold={preview.hasGold}
                renderInputNote={(inputName) => enhanceUsage[inputName] && (
                    <span data-testid={`crafting-input-enhance-${recipe.id}-${inputName}`} className="font-bold text-ae-gold-text">
                        · {MSG.CRAFT_INPUT_ENHANCE_USED(enhanceUsage[inputName])}
                    </span>
                )}
            />
        </div>
    );
};

/** 제작법 목록 — 못 만드는 것은 그림과 이름을 어둡게 하고 이유는 단추 자리에서 한 번만 말한다. */
const CraftRecipeList = ({ player, recipes, onCraft }: CraftRecipeListProps) => (
    <div className="flex-1 space-y-2 overflow-y-auto pr-1 custom-scrollbar">
        {recipes.length === 0 ? (
            <div className="ae-town-group px-4 py-12 text-center font-readable text-[13px] text-ae-ink-2">
                아직 발견한 제작법이 없습니다.
            </div>
        ) : recipes.map((recipe) => (
            <CraftRecipeRow key={recipe.id} player={player} recipe={recipe} onCraft={onCraft} />
        ))}
    </div>
);

export default CraftRecipeList;
