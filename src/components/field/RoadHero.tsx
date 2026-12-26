import { useMemo, type CSSProperties } from 'react';
import { WALK_ROW } from '../../data/spriteSheets';
import type { FieldRoadFacing } from '../../systems/fieldRoad';
import { getSpriteSheet } from '../../utils/spriteArt';

/**
 * 길 지도의 주인공 그림(2026-12-25) — 걷기 시트가 있으면 보는 쪽의 줄(아래 · 옆 · 위)에서 네 걸음을 돌리고, 없으면 정식 초상화 한 장을 세운다.
 * 어느 걸음인지 · 몸이 솟는 높이는 걸은 거리가 정하고 `useFieldRoadMotion`이 틀에 쓴다(`--ae-walk-frame` · `-lift` · `-sway`).
 */
interface RoadHeroProps {
    src: string;
    facing: FieldRoadFacing;
}

const ROW_BY_FACING: Readonly<Record<FieldRoadFacing, number>> = {
    down: WALK_ROW.down, up: WALK_ROW.up, left: WALK_ROW.side, right: WALK_ROW.side,
};
const FRAMES_PER_ROW = 4;

const RoadHero = ({ src, facing }: RoadHeroProps) => {
    const sheet = useMemo(() => getSpriteSheet('walk', src), [src]);
    if (!sheet) return <img src={src} alt="" width={48} height={48} className="ae-road-hero-sprite" />;
    const [width, height] = sheet.cell;
    const rowX = -ROW_BY_FACING[facing] * FRAMES_PER_ROW * width;
    return (
        <span
            data-testid="field-road-hero-sheet"
            className="ae-road-hero-sheet"
            style={{
                width, height, left: -sheet.anchor[0], top: -sheet.anchor[1],
                backgroundImage: `url(${sheet.src})`, backgroundSize: `${width * sheet.frames}px ${height}px`,
                '--ae-walk-row': `${rowX}px`, '--ae-walk-cell': `${width}px`,
            } as CSSProperties}
        />
    );
};

export default RoadHero;
