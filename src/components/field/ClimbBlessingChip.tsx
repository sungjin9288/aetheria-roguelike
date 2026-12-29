import Chip from '../ui/Chip';
import PixelIcon from '../ui/PixelIcon';
import { MSG } from '../../data/messages';
import { getMapBlessingNames } from '../../utils/climbSummary';
import type { Player } from '../../types/index.js';

/** 이번 등반의 축복(숲 조각, FOREST_SLICE_SPEC §6) — 지도 위에 이름만 작게 남는다. 축복이 없으면 아무것도 그리지 않는다. */
const ClimbBlessingChip = ({ player, className = '' }: { player: Player; className?: string }) => {
    const names = getMapBlessingNames(player);
    if (names.length === 0) return null;
    return (
        <Chip tone="ether" icon={<PixelIcon name="pillar" />} data-testid="climb-blessings-chip" className={`ae-climb-blessings ${className}`.trim()}>
            <span aria-hidden="true">{names.join(' · ')}</span>
            <span className="sr-only">{MSG.SLICE_BLESSINGS_ARIA(names)}</span>
        </Chip>
    );
};

export default ClimbBlessingChip;
