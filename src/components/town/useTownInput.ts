import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { BALANCE } from '../../data/constants';
import type { TownSpotId } from '../../data/townMaps';
import { getRoadTilePoint, type RoadPoint } from '../../systems/fieldRoadMotion';
import type { FieldWalkDirection } from '../../systems/fieldTileWalk';
import { findTownPlaceAt, type TownPlace, type TownWorld } from '../../systems/townWalk';
import { isAssistivePointer, useFieldRoadInput, type FieldRoadInput } from '../field/useFieldRoadInput';
import { useFieldRoadStick, type ScreenPoint } from '../field/useFieldRoadStick';
import type { TownVisits } from './useTownVisits';
import type { TownWalk } from './useTownWalk';

interface TownInputOptions {
    world: TownWorld;
    trackRef: RefObject<HTMLDivElement | null>;
    walk: TownWalk;
    visits: TownVisits;
    /** 지금 단추가 있는 자리 — 열리지 않은 시설의 건물은 땅으로 읽는다 */
    places: readonly TownPlace[];
    heroPoint: () => RoadPoint;
    letterKeys: boolean;
    inert: boolean;
}

export interface TownInput extends Omit<FieldRoadInput, 'onPointerDown'> {
    onPress: (event: ReactPointerEvent<HTMLDivElement>) => void;
    stickRef: RefObject<HTMLDivElement | null>;
    bump: FieldWalkDirection | null;
}

/** 막힌 쪽으로 부딪히는 짧은 동작 */
const useBump = (): [FieldWalkDirection | null, (direction: FieldWalkDirection) => void] => {
    const [bump, setBump] = useState<FieldWalkDirection | null>(null);
    useEffect(() => {
        if (!bump) return undefined;
        const timer = window.setTimeout(() => setBump(null), BALANCE.FIELD_ROAD_BUMP_MS);
        return () => window.clearTimeout(timer);
    }, [bump]);
    return [bump, setBump];
};

/** 건물에서 누르고 그대로 뗐다 — 천천히 눌러도 그 건물로 간다. 밀면 조이스틱이라 부르지 않는다 */
const useSpotPress = (goTo: (id: TownSpotId) => void) => {
    const stopRef = useRef<(() => void) | null>(null);
    useEffect(() => () => stopRef.current?.(), []);
    return useCallback(({ pointerId, clientX, clientY }: ReactPointerEvent<HTMLDivElement>, id: TownSpotId | null) => {
        stopRef.current?.();
        if (id === null) return;
        const stop = () => {
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', stop);
            stopRef.current = null;
        };
        const onUp = (up: PointerEvent) => {
            if (up.pointerId !== pointerId) return;
            stop();
            if (Math.hypot(up.clientX - clientX, up.clientY - clientY) < BALANCE.FIELD_ROAD_PRESS_SLOP_PX) goTo(id);
        };
        // 걷기의 수신기(`useFieldRoadInput`) 뒤에 붙는다 — 그쪽이 뗀 손가락을 먼저 놓고, 그 뒤에 이 건물로 걷는다
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', stop);
        stopRef.current = stop;
    }, [goTo]);
};

/** 걷는 마을의 입력 — 누르기 · 손가락 따라가기 · 조이스틱 · 방향키는 길 지도의 것이고, 건물을 누르면 그 문 앞을 누른 것이 된다. */
export function useTownInput({ world, trackRef, walk, visits, places, heroPoint, letterKeys, inert }: TownInputOptions): TownInput {
    const [bump, onBump] = useBump();
    const { stickRef, show, hide } = useFieldRoadStick();
    const startPress = useSpotPress(visits.goTo);
    const toTown = (at: ScreenPoint): RoadPoint | null => {
        const track = trackRef.current?.getBoundingClientRect();
        const size = (track?.width ?? 0) / world.road.width;
        return track && size > 0 ? { x: (at.x - track.left) / size, y: (at.y - track.top) / size } : null;
    };
    const placeAt = (at: ScreenPoint): TownPlace | null => {
        const point = toTown(at);
        const place = point && findTownPlaceAt(world, point);
        return place && places.includes(place) ? place : null;
    };
    const { onPointerDown, isPointerClick, goal } = useFieldRoadInput({
        accepts: !inert,
        choosing: false,
        map: visits.walkMap,
        tile: walk.tile,
        drive: visits.driveFreely,
        release: walk.release,
        // 지붕에서 가장 가까운 길로 엉뚱하게 가지 않는다
        pointAt: (at) => {
            const place = placeAt(at);
            return place ? getRoadTilePoint(world.road, place.door) : toTown(at);
        },
        heroPoint,
        stick: { show, hide },
        letterKeys,
        choosingRoute: false,
        onBump,
    });
    const onPress = (event: ReactPointerEvent<HTMLDivElement>) => {
        onPointerDown(event);
        const mine = !inert && event.isPrimary && event.button === 0 && !isAssistivePointer(event, navigator.userAgent);
        startPress(event, mine ? placeAt({ x: event.clientX, y: event.clientY })?.spot.id ?? null : null);
    };
    return { onPress, isPointerClick, goal, stickRef, bump };
}
