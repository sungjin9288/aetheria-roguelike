import { useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react';
import CompanionFigure from './CompanionFigure';
import { followCompanionTrail, startCompanionTrail, type CompanionTrail } from '../../systems/companionTrail';
import type { CompanionLook } from '../../systems/companionGrowth';
import type { RoadPoint } from '../../systems/fieldRoadMotion';
import type { FieldRoadLayout } from '../../types/fieldRoad';

export interface RoadCompanionHandle {
    /** 주인공이 지금 그려진 자리(지도 왼쪽 위에서, 칸 단위) — 걷는 그림마다 부른다 */
    follow: (hero: RoadPoint) => void;
}

interface RoadCompanionProps {
    ref: Ref<RoadCompanionHandle>;
    road: FieldRoadLayout;
    /** 처음 설 때 주인공이 선 칸 */
    tile: number;
    name: string;
    /** 자란 만큼의 크기와 색(COMPANION_LOOP_SPEC §7.2 · §7.3) */
    look: CompanionLook;
}

// 한 칸에 한 번 이만큼(px) 솟는다
const HOP_PX = 3;

/** 따라 걷는 길동무(COMPANION_LOOP_SPEC §3) — 주인공이 지나온 자취를 한 칸 뒤에서 밟는다. 장식이다: 누르기를 받지 않고 화면 낭독기는 읽지 않는다. */
const RoadCompanion = ({ ref, road, tile, name, look }: RoadCompanionProps) => {
    const nodeRef = useRef<HTMLDivElement>(null);
    const start = useMemo(() => startCompanionTrail(road, tile), [road]); // eslint-disable-line react-hooks/exhaustive-deps -- 새 지도에서만 다시 선다
    const trailRef = useRef<CompanionTrail>(start);

    const place = (): void => {
        const node = nodeRef.current;
        if (!node) return;
        const { at, walked, facing, points } = trailRef.current;
        node.style.left = `${(at.x / road.width) * 100}%`;
        node.style.top = `${(at.y / road.height) * 100}%`;
        node.style.setProperty('--ae-companion-hop', `${-Math.round(Math.abs(Math.sin(walked * Math.PI)) * HOP_PX)}px`);
        node.dataset.companionFacing = facing;
        // 주인공보다 아래에 섰으면 앞이다
        node.style.zIndex = at.y > points[points.length - 1].y + 0.1 ? '3' : '1';
    };
    const placeRef = useRef(place);
    useLayoutEffect(() => {
        placeRef.current = place;
    });
    useLayoutEffect(() => {
        trailRef.current = start;
        placeRef.current();
    }, [start]);
    useImperativeHandle(ref, () => ({
        follow: (hero) => {
            const next = followCompanionTrail(trailRef.current, hero);
            if (next === trailRef.current) return;
            trailRef.current = next;
            placeRef.current();
        },
    }), []);

    return (
        <div ref={nodeRef} aria-hidden="true" data-testid="road-companion" data-companion={name} data-companion-scale={look.scale} className="ae-road-companion">
            <CompanionFigure name={name} look={look} />
        </div>
    );
};

export default RoadCompanion;
