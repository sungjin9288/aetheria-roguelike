import type { CSSProperties } from 'react';
import { SheetFigure } from './RoadHero';
import { TOWN_GUESTS } from '../../data/townLife';
import type { LostGuest } from '../../systems/townGuest';
import { getSpriteSheet } from '../../utils/spriteArt';

interface LostGuestFigureProps {
    guest: LostGuest;
    /** 굴의 횃불대 곁이면 그 노드의 칸 — 횃불대를 사이에 두고 길의 반대쪽에 선다. 그 밖의 땅에서는 제 칸에 바로 선다 */
    torchNodeTile: number | null;
    positionOf: (tile: number) => CSSProperties;
}

/** 길 잃은 사람(LIVING_LOOP_SPEC §3 · §6) — 굴에서는 어둠 아래에 있어 가까이 가야 보인다. 그 노드를 밟으면 함께 떠나므로 여기서는 사라진다. */
const LostGuestFigure = ({ guest: { id, tile }, torchNodeTile, positionOf }: LostGuestFigureProps) => {
    const { sheet, cell } = TOWN_GUESTS[id];
    const side = torchNodeTile === null ? '' : ` is-${tile < torchNodeTile ? 'left' : 'right'}`;
    return (
        <div aria-hidden="true" data-testid="lost-guest" data-guest={id} className={`ae-road-hero is-facing-down ae-cave-guest${side}`} style={positionOf(tile)}>
            <span className="ae-road-hero-shadow" />
            <SheetFigure sheet={getSpriteSheet('town', sheet)} cell={cell} />
        </div>
    );
};

export default LostGuestFigure;
