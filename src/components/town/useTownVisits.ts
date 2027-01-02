import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TownFacilityId, TownSpotId } from '../../data/townMaps';
import { createTapDriver, type FieldWalkDriver, type FieldWalkMap } from '../../systems/fieldWalkDrivers';
import { getTownSpotTile, type TownWorld } from '../../systems/townWalk';
import type { TownFacilityStates } from '../../utils/townPeople';
import type { TownWalk } from './useTownWalk';

export interface TownVisitHandlers {
    facilityStates: TownFacilityStates;
    onFacility: (id: TownFacilityId) => void;
    onLeave: () => void;
    onNearChange?: (id: TownSpotId | null) => void;
}

interface TownVisitsInput extends TownVisitHandlers {
    world: TownWorld;
    walk: TownWalk;
    /** 그림까지 다 걸어 선 자리 — 걷는 동안은 null */
    near: TownSpotId | null;
    inert: boolean;
}

export interface TownVisits {
    /** 길 지도와 같은 걷기 입력이 읽는 땅 */
    walkMap: FieldWalkMap;
    /** 걸어가서 열 자리 — 없으면 null */
    heading: TownSpotId | null;
    goTo: (id: TownSpotId) => void;
    /** 땅을 누르거나 민 걷기 — 열러 가던 것은 그만둔다 */
    driveFreely: (driver: FieldWalkDriver) => void;
}

export const isTownFacility = (id: TownSpotId): id is TownFacilityId => id !== 'story' && id !== 'leave';

/** 건물을 눌러 걸어가 닿으면 여는 일 · 문 앞에 선 것을 알리는 일 · 남쪽 길로 걸어 나가는 일(ONE_WORLD_PLAN.md §4.2). */
export function useTownVisits({ world, walk, near, inert, ...handlers }: TownVisitsInput): TownVisits {
    const [heading, setHeading] = useState<TownSpotId | null>(null);
    const headingRef = useRef<TownSpotId | null>(null);
    const nearRef = useRef<TownSpotId | null>(null);
    const walkedRef = useRef(false);
    const [firstTile] = useState(walk.tile);
    const inertRef = useRef(inert);
    const handlersRef = useRef<TownVisitHandlers>(handlers);
    useEffect(() => {
        inertRef.current = inert;
        handlersRef.current = handlers;
        if (walk.tile !== firstTile) walkedRef.current = true;
    });
    const head = useCallback((id: TownSpotId | null) => {
        headingRef.current = id;
        setHeading(id);
    }, []);
    /** 그 자리의 일을 한다 — 열 수 없는 시설은 부르지 않는다(그 앞의 사람이 이유를 말한다). 돌문은 이야기만 한다 */
    const visit = useCallback((id: TownSpotId) => {
        const { facilityStates, onFacility, onLeave } = handlersRef.current;
        if (id === 'leave') onLeave();
        else if (isTownFacility(id) && facilityStates[id]?.available) onFacility(id);
    }, []);
    useEffect(() => {
        if (nearRef.current === near) return;
        nearRef.current = near;
        handlersRef.current.onNearChange?.(near);
        if (near === null) return;
        const headed = headingRef.current === near;
        if (headed) head(null);
        // 마지막 한 걸음 사이에 다른 것이 열렸다 — 그 뒤에서 열거나 떠나지 않는다
        if (inertRef.current) return;
        // 남쪽 길은 어떻게 걸어왔든 나간다 — 처음부터 그 끝에 선 것은 걸어 나간 것이 아니다
        if (headed || (near === 'leave' && walkedRef.current)) visit(near);
    }, [near, head, visit]);

    const walkMap = useMemo<FieldWalkMap>(() => ({ road: world.road, layout: { nodes: [] }, visited: [] }), [world]);
    const { drive, now } = walk;
    const goTo = useCallback((id: TownSpotId) => {
        const door = getTownSpotTile(world, id);
        if (inert || door === null) return;
        if (nearRef.current === id && now() === door) {
            visit(id);
            return;
        }
        let stopped = false;
        drive(createTapDriver(() => walkMap, door, () => {
            stopped = now() !== door;
            if (stopped) head(null);
        }));
        if (!stopped) head(id);
    }, [world, inert, walkMap, drive, now, visit, head]);
    const driveFreely = useCallback((driver: FieldWalkDriver) => {
        head(null);
        drive(driver);
    }, [drive, head]);
    return { walkMap, heading, goTo, driveFreely };
}
