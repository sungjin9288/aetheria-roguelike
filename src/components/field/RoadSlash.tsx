import { useMemo, useState, type CSSProperties } from 'react';
import { MonsterSprite } from '../combat/StageActor';
import { ROAD_SLASH_FOE_SIZE } from '../../data/combatStage';
import type { SlashMoment } from '../../hooks/useCombatFeedbackBeats';
import { getStageCellPx, getStageMonsterArt, placeStageFigure } from '../../utils/combatStageLayout';

interface RoadSlashProps {
    moment: SlashMoment;
    /** 벤 자리 — 처음 그린 자리에 남는다(주인공은 계속 걷는다) */
    style: CSSProperties;
    /** 벨 때 주인공이 서 있던 자리 — 잃은 생명이 그 옆에 뜬다 */
    heroStyle: CSSProperties;
    /** 적이 선 쪽 — 잃은 생명은 그 반대쪽 옆이다 */
    side?: 'up' | 'left' | 'right';
}

/**
 * 걸으며 베기(숲 조각, FOREST_SLICE_SPEC §2 · §7) — 적이 튀어나와 베이고 사라지며 숫자가 오른다. 베는 동안 잃은 생명은 주인공 옆에 뜬다. 전투 화면은 뜨지 않고 걷기는 기다리지 않는다.
 * 그림은 전투 무대와 같은 화소 격자다. 움직임 줄이기에서는 숫자만 보인다(CSS). 낭독은 차례 요약(`getCombatAnnouncement`)이 맡는다.
 */
const RoadSlash = ({ moment, style, heroStyle, side = 'up' }: RoadSlashProps) => {
    const [spot] = useState(style);
    const [hero] = useState({ style: heroStyle, side });
    const spec = useMemo(() => getStageMonsterArt(moment.baseName), [moment.baseName]);
    const cell = getStageCellPx(1, typeof window === 'undefined' ? 1 : window.devicePixelRatio);
    const figure = useMemo(() => placeStageFigure(spec, ROAD_SLASH_FOE_SIZE, cell), [spec, cell]);
    return (
        <>
            <span aria-hidden="true" data-testid="field-slash" data-slash-foe={moment.baseName} className="ae-road-slash" style={spot}>
                <span className="ae-road-slash-foe" style={{ width: figure.width, height: figure.height, marginLeft: -figure.width / 2 }}>
                    <MonsterSprite enemy={{ name: moment.name, baseName: moment.baseName, tinted: moment.tinted }} actor={figure} spec={spec} cell={cell} pose="hurt" testId="field-slash-pixels" />
                </span>
                <span className="ae-road-slash-arc" />
                <span data-testid="field-slash-damage" className="ae-road-slash-damage font-readable tabular-nums">-{moment.damage}</span>
            </span>
            {moment.lost > 0 && (
                <span aria-hidden="true" className="ae-road-slash" style={hero.style}>
                    <span data-testid="field-slash-lost" className={`ae-road-slash-lost font-readable tabular-nums${hero.side === 'right' ? ' is-left' : ''}`}>-{moment.lost}</span>
                </span>
            )}
        </>
    );
};

export default RoadSlash;
