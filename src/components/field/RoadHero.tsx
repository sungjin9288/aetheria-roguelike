import { useMemo, type CSSProperties } from 'react';
import { WALK_ROW } from '../../data/spriteSheets';
import type { FieldRoadFacing } from '../../systems/fieldRoad';
import { getSpriteSheet, type SpriteSheet } from '../../utils/spriteArt';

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

interface SheetFigureProps {
    sheet: SpriteSheet | null;
    /** 그릴 칸 — 걷는 그림이면 그 줄의 첫 칸이다 */
    cell: number;
    /** 걸음마다 옆 칸으로 넘어가는가 */
    walks?: boolean;
    testId?: string;
}

/** 시트의 한 칸 — 발 가운데가 틀(`.ae-road-hero`)의 자리에 온다. 주인공 · 마을 사람 · 사건의 배우가 함께 쓴다. */
export const SheetFigure = ({ sheet, cell, walks = false, testId }: SheetFigureProps) => {
    if (!sheet) return null;
    const [width, height] = sheet.cell;
    return (
        <span
            data-testid={testId}
            className="ae-road-hero-sheet"
            style={{
                width, height, left: -sheet.anchor[0], top: -sheet.anchor[1],
                backgroundImage: `url(${sheet.src})`, backgroundSize: `${width * sheet.frames}px ${height}px`,
                '--ae-walk-row': `${-cell * width}px`, '--ae-walk-cell': walks ? `${width}px` : '0px',
            } as CSSProperties}
        />
    );
};

const RoadHero = ({ src, facing }: RoadHeroProps) => {
    const sheet = useMemo(() => getSpriteSheet('walk', src), [src]);
    if (!sheet) return <img src={src} alt="" width={48} height={48} className="ae-road-hero-sprite" />;
    return <SheetFigure sheet={sheet} cell={ROW_BY_FACING[facing] * FRAMES_PER_ROW} walks testId="field-road-hero-sheet" />;
};

export default RoadHero;
