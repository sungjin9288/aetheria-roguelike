import { useMemo } from 'react';
import { MonsterSprite } from '../combat/StageActor';
import { ROAD_COMPANION_SIZE } from '../../data/combatStage';
import { getStageCellPx, getStageMonsterArt, placeStageFigure } from '../../utils/combatStageLayout';

/** 지도 · 마을에 선 길동무 한 마리 — 전투 무대와 같은 그림 · 같은 화소 격자를 작게 옮긴다. 발이 틀(부모)의 자리에 온다. */
const CompanionFigure = ({ name }: { name: string }) => {
    const spec = useMemo(() => getStageMonsterArt(name), [name]);
    const cell = getStageCellPx(1, typeof window === 'undefined' ? 1 : window.devicePixelRatio);
    const figure = useMemo(() => placeStageFigure(spec, ROAD_COMPANION_SIZE, cell), [spec, cell]);
    return (
        <>
            <span className="ae-companion-shadow" style={{ width: figure.shadowWidth, marginLeft: -figure.shadowWidth / 2 }} />
            <span className="ae-companion-body" style={{ width: figure.width, height: figure.height, marginLeft: -figure.width / 2, bottom: figure.lift }}>
                <MonsterSprite enemy={{ name, baseName: name }} actor={figure} spec={spec} cell={cell} pose="ready" testId="companion-pixels" />
            </span>
        </>
    );
};

export default CompanionFigure;
