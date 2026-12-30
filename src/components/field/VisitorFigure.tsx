import type { CSSProperties } from 'react';
import RoadHero, { SheetFigure } from './RoadHero';
import { getSpriteSheet } from '../../utils/spriteArt';
import type { TownVisitorPlace, VisitorKind } from '../../utils/townVisitors';

interface VisitorFigureProps {
    kind: VisitorKind;
    name: string;
    figure: TownVisitorPlace['figure'];
    /** 말하는 동안 — 말풍선이 이름을 말하므로 이름표를 비운다 */
    talking: boolean;
    testId: string;
    style: CSSProperties;
}

/**
 * 광장과 길에 선 다른 모험가(SHARED_WORLD_PLAN §4) — 주인공과 같은 키로 서서 숨을 쉰다. 이름표의 색이 누구인지 가른다: 실제 플레이어는 돌기둥으로
 * 돌아오는 자의 청록, 게임 속 떠돌이는 금빛이다. 누르기를 받지 않는다(그 자리의 땅을 누르면 곁으로 걷는다).
 */
const VisitorFigure = ({ kind, name, figure, talking, testId, style }: VisitorFigureProps) => (
    <div aria-hidden="true" data-testid={testId} data-visitor-kind={kind} className="ae-road-hero is-facing-down" style={style}>
        <span className="ae-road-hero-shadow" />
        {'src' in figure ? <RoadHero src={figure.src} facing="down" /> : <SheetFigure sheet={getSpriteSheet('actor', 'people')} cell={figure.cell} />}
        {!talking && (
            <span
                data-testid="visitor-plate"
                className={`ae-visitor-plate ae-stone-tag px-1.5 text-center text-[11px] font-semibold leading-4 ${kind === 'ranker' ? 'text-ae-ether-hi' : 'text-ae-gold-text'}`}
            >
                {name}
            </span>
        )}
    </div>
);

export default VisitorFigure;
