import { CLIMB_BLESSINGS } from '../data/climbBlessings';
import { MSG } from '../data/messages';
import { getNewClimbBlessings } from '../systems/climbBlessing';
import type { Player } from '../types/index.js';
import { isForestSliceEnabled } from '../utils/playerSettings';
import PixelIcon from './ui/PixelIcon';
import { BLESSING_PIXEL } from './ui/pixelIconNames';

interface AscensionBlessingsProps {
    player: Player;
    /** 계승하면 되는 단계 */
    nextRank: number;
    testIdPrefix: string;
}

/**
 * 이번 계승이 여는 축복(GAME_OVERHAUL_PLAN §4.5) — 계승 · 진 엔딩 화면. 이름과 하는 일만 말하고, 그다음 계승에 무엇이 열리는지는 말하지
 * 않는다. 새 전투를 켜지 않았거나 이 단계에 열리는 것이 없으면 그리지 않는다.
 */
const AscensionBlessings = ({ player, nextRank, testIdPrefix }: AscensionBlessingsProps) => {
    const opened = isForestSliceEnabled(player) ? getNewClimbBlessings(nextRank) : [];
    if (opened.length === 0) return null;
    return (
        <section data-testid={`${testIdPrefix}-blessings`} aria-labelledby={`${testIdPrefix}-blessings-title`} className="ae-card w-full min-w-0 p-3 text-left">
            <h2 id={`${testIdPrefix}-blessings-title`} className="aether-type-meta font-readable font-bold text-ae-ink">{MSG.ASCEND_BLESSINGS_TITLE}</h2>
            <p className="aether-type-label mt-1 font-readable leading-relaxed text-ae-ink-3">{MSG.ASCEND_BLESSINGS_HINT}</p>
            <ul className="mt-2 space-y-2">
                {opened.map((id) => {
                    return (
                        <li key={id} data-testid={`${testIdPrefix}-blessing-${id}`} className="flex items-start gap-2.5">
                            <span className="ae-well flex h-8 w-8 shrink-0 items-center justify-center text-ae-ether-hi" aria-hidden="true"><PixelIcon name={BLESSING_PIXEL[id]} /></span>
                            <span className="min-w-0 flex-1 font-readable">
                                <strong className="aether-type-meta block font-bold text-ae-ink">{CLIMB_BLESSINGS[id].name}</strong>
                                <span className="aether-type-label block leading-relaxed text-ae-ink-2">{CLIMB_BLESSINGS[id].desc}</span>
                            </span>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
};

export default AscensionBlessings;
