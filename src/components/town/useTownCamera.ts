import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { FIELD_ROAD_FOCUS_EDGE_PX, FIELD_ROAD_NODE_HALF_PX, FIELD_ROAD_OVERLAY_GAP_PX, getFieldRoadCameraX, getFieldRoadFocusY } from '../../systems/fieldRoad';
import type { TownWorld } from '../../systems/townWalk';
import { WORLD_SKIRT_TOP_ROWS, getWorldRoadMaxTop } from '../../utils/worldRoadScene';
import type { FieldRoadMotion } from '../field/useFieldRoadMotion';
import type { WorldInsets } from '../world/useWorldInsets';

interface TownCameraInput {
    scrollRef: RefObject<HTMLDivElement | null>;
    world: TownWorld;
    /** 화면의 위 · 아래를 덮는 것 */
    insets: WorldInsets;
    aim: FieldRoadMotion['aim'];
}

// 주인공이 서는 화면 높이(위에서) — 문 앞에 서면 그 건물이 위에 다 보인다
const FOCUS_RATIO = 0.56;

/**
 * 걷는 마을의 화면(2026-12) — 넓은 지도 화면의 길 지도와 같은 셈이다: 가로는 마을 한가운데에 머물다 주인공이 가장자리로 가면 함께 가고, 세로는 주인공을
 * 따라가되 덮는 것 사이에 세운다. 굴리는 것은 주인공과 한 시계다(`useFieldRoadMotion`의 `aim`). 칸 크기가 바뀌면 곧바로, 덮는 것이 바뀌면(시설 시트)
 * 부드럽게 다시 맞춘다.
 */
export function useTownCamera({ scrollRef, world, insets: { top: coveredTop, bottom: coveredBottom }, aim }: TownCameraInput): void {
    const [sizeKey, setSizeKey] = useState('');
    useEffect(() => {
        const box = scrollRef.current;
        if (!box || typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(() => setSizeKey(`${box.clientWidth}x${box.clientHeight}`));
        observer.observe(box);
        return () => observer.disconnect();
    }, [scrollRef]);
    const aimedSizeRef = useRef<string | null>(null);
    useLayoutEffect(() => {
        const box = scrollRef.current;
        const { road } = world;
        const size = (box?.scrollWidth ?? 0) / road.width;
        if (!box || !(size > 0)) return;
        const [viewWidth, viewHeight] = [box.clientWidth, box.clientHeight];
        const middle = road.width / 2;
        const bottomInset = coveredBottom + FIELD_ROAD_OVERLAY_GAP_PX;
        // 남쪽 길 끝은 길 지도의 입구보다 한 칸 더 아래(마을의 마지막 줄)다 — 그만큼 더 굴린다
        const maxTop = getWorldRoadMaxTop({ mapRows: road.height, tilePx: size, viewHeight, clearance: bottomInset + FIELD_ROAD_NODE_HALF_PX + size });
        // 처음(칸을 재기 전)에는 덮는 것의 높이도 막 재는 중이다 — 미끄러지며 시작하지 않는다
        const instant = sizeKey === '' || aimedSizeRef.current !== sizeKey;
        aimedSizeRef.current = sizeKey;
        aim(({ x, y }) => ({
            left: getFieldRoadCameraX(road, middle, middle, x, viewWidth / size) * size - viewWidth / 2,
            top: Math.min(maxTop, getFieldRoadFocusY({
                viewHeight, heroY: (WORLD_SKIRT_TOP_ROWS + y) * size, riseY: 0, ratio: FOCUS_RATIO, topInset: coveredTop + FIELD_ROAD_FOCUS_EDGE_PX, bottomInset,
            })),
        }), instant);
    }, [scrollRef, world, coveredTop, coveredBottom, aim, sizeKey]);
}
