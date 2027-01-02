import Chip from '../ui/Chip';
import PixelIcon from '../ui/PixelIcon';
import { MEAL_PIXEL } from '../ui/pixelIconNames';
import { MSG } from '../../data/messages';
import { TOWN_LIFE_TEXT, TOWN_MEALS } from '../../data/townLife';
import { getActiveMeal } from '../../systems/townMeal';
import { getMapBlessingNames } from '../../utils/climbSummary';
import type { Player } from '../../types/index.js';

/** 이 지도에서 듣는 한 끼(LIVING_LOOP_SPEC §3) — 없으면 아무것도 그리지 않는다. */
const MealChip = ({ player, className }: { player: Player; className: string }) => {
    const meal = getActiveMeal(player);
    return meal && (
        <Chip tone="gold" icon={<PixelIcon name={MEAL_PIXEL[meal]} />} data-testid="town-meal-chip" className={`ae-climb-blessings ${className}`.trim()}>
            <span className="sr-only">{TOWN_LIFE_TEXT.MEAL_ACTION} </span>{TOWN_MEALS[meal].name}
        </Chip>
    );
};

/** 이번 등반의 축복(숲 조각, FOREST_SLICE_SPEC §6)과 한 끼 — 지도 위에 이름만 작게 남는다. 둘 다 없으면 아무것도 그리지 않는다. */
const ClimbBlessingChip = ({ player, className = '' }: { player: Player; className?: string }) => {
    const names = getMapBlessingNames(player);
    return (
        <>
            <MealChip player={player} className={className} />
            {names.length > 0 && (
                <Chip tone="ether" icon={<PixelIcon name="pillar" />} data-testid="climb-blessings-chip" className={`ae-climb-blessings ${className}`.trim()}>
                    <span aria-hidden="true">{names.join(' · ')}</span>
                    <span className="sr-only">{MSG.SLICE_BLESSINGS_ARIA(names)}</span>
                </Chip>
            )}
        </>
    );
};

export default ClimbBlessingChip;
