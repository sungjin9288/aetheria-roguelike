import { FACES_TEXT } from '../../data/companionLife';
import { getMetFaces } from '../../systems/regionFaces';
import type { Player } from '../../types/index.js';
import MonsterIcon from '../icons/MonsterIcon';

/** 고른 지역에서 만난 얼굴들(COMPANION_LOOP_SPEC §7.1) — 만난 종만 선다. 몇이 남았는지는 말하지 않는다. 아무도 만나지 않았으면 없다. */
const RegionFaces = ({ player, loc }: { player: Player; loc: string }) => {
    const met = getMetFaces(player, loc);
    if (met.length === 0) return null;
    return (
        <div data-testid="map-region-faces" className="mt-2">
            <div className="aether-type-label font-readable text-ae-ink-3">{FACES_TEXT.TITLE}</div>
            <ul className="mt-1 flex flex-wrap gap-1.5">
                {met.map((name) => (
                    <li key={name} data-face={name} className="flex">
                        <MonsterIcon name={name} discovered isBoss={false} size={36} />
                        <span className="sr-only">{name}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
};

export default RegionFaces;
