import type { CSSProperties } from 'react';
import { SheetFigure } from './RoadHero';
import { TOWN_GUESTS } from '../../data/townLife';
import type { LostGuest } from '../../systems/townGuest';
import type { FieldRoadTorch } from '../../types/fieldRoad';
import { getSpriteSheet } from '../../utils/spriteArt';

interface CaveGuestProps {
    guest: LostGuest;
    torches: readonly FieldRoadTorch[];
    /** 그 노드의 칸 — 횃불대가 길의 어느 쪽인지 */
    nodeTile: number;
    positionOf: (tile: number) => CSSProperties;
}

/** 꺼진 횃불 곁에 선 길 잃은 사람(LIVING_LOOP_SPEC §3) — 어둠 아래에 있어 가까이 가야 보인다. 횃불을 켜면 함께 떠나므로 여기서는 사라진다. */
const CaveGuest = ({ guest, torches, nodeTile, positionOf }: CaveGuestProps) => {
    const torch = torches.find(({ nodeId }) => nodeId === guest.nodeId);
    if (!torch) return null;
    const { sheet, cell } = TOWN_GUESTS[guest.id];
    return (
        <div aria-hidden="true" data-testid="cave-guest" className={`ae-road-hero is-facing-down ae-cave-guest is-${torch.tile < nodeTile ? 'left' : 'right'}`} style={positionOf(torch.tile)}>
            <span className="ae-road-hero-shadow" />
            <SheetFigure sheet={getSpriteSheet('town', sheet)} cell={cell} />
        </div>
    );
};

export default CaveGuest;
