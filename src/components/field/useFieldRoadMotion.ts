import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { BALANCE } from '../../data/constants';
import { getFieldRoadHeroFacing, type FieldRoadFacing } from '../../systems/fieldRoad';
import {
    NO_DRIFT, advanceRoadWalk, getRoadStride, getRoadTilePoint, getRoadWalkFacing, getRoadWalkPoint, isRoadDriftSettled, pushRoadWalk, settleRoadDrift, standRoadWalk,
    type RoadDrift, type RoadPoint, type RoadWalk,
} from '../../systems/fieldRoadMotion';
import { getFieldTilePath } from '../../systems/fieldTileWalk';
import type { FieldRoadLayout } from '../../types/fieldRoad';

/**
 * 길 지도에서 걷는 모습(2026-12-25) — 그림 한 장마다 주인공의 자리 · 발의 그림 · 화면 굴림을 **함께** 쓴다(계산은 `systems/fieldRoadMotion.ts`).
 * React는 주인공을 걸어갈 칸에 세우고, 여기서 `transform`으로 지금 자리까지 되돌려 놓은 뒤 0으로 가져간다 — 서 있을 때는 아무것도 얹지 않는다.
 * 화면은 주인공의 자리에서 곧바로 나온다(`aim`이 준 함수) — 주인공이 서면 땅도 같은 순간 선다. 초점이 바뀐 만큼(노드에 올라 다음 갈 곳을
 * 비춘다 · 휠로 굴려 봤다)만 따로 부드럽게 되돌린다.
 */

/** 주인공의 자리(지도 왼쪽 위에서, 칸 단위) → 굴릴 자리(px) */
export type FieldRoadCamera = (hero: RoadPoint) => { readonly left: number; readonly top: number };

/** 그려진 주인공 — 한 칸을 걷는 동안 `walking`이다(움직임 줄이기면 곧바로 선다) */
export interface HeroWalk {
    /** 걸어가는(선) 칸 */
    readonly tile: number;
    /** 떠나온 칸 */
    readonly from: number;
    readonly walking: boolean;
    readonly facing: FieldRoadFacing;
}

interface FieldRoadMotionInput {
    scrollRef: RefObject<HTMLDivElement | null>;
    heroRef: RefObject<HTMLDivElement | null>;
    road: FieldRoadLayout;
    /** 주인공이 선 칸(판정) */
    tile: number;
    /** 한 칸 걷는 시간 */
    stepMs: number;
    /** 풀숲 칸인가 — 정강이까지 묻힌다 */
    isTall: (tile: number) => boolean;
    /** 그림마다 주인공이 그려진 자리(칸 단위) — 굴의 어둠이 따라간다 */
    onPaint?: (hero: RoadPoint) => void;
}

export interface FieldRoadMotion {
    hero: HeroWalk;
    /** 지금 그려진 자리(지도 왼쪽 위에서, 칸 단위) */
    heroPoint: () => RoadPoint;
    /** 화면이 주인공을 따라가는 방식을 정한다 — 새 방식과 지금 화면의 차이는 부드럽게 줄인다(`instant`면 곧바로) */
    aim: (camera: FieldRoadCamera, instant: boolean) => void;
    /** 옆을 비춘다 — 주인공이 다시 걸을 때까지 거기 머문다 */
    panTo: (left: number) => void;
}

// 그림이 한 번에 여러 칸 뒤처져도(느린 그림 · 물러남) 이만큼까지는 걸어서 따라간다 — 더 멀면 다른 자리에 선 것이다
const CATCH_UP_TILES = 4;
// 화소로 반올림되는 브라우저에서도 우리가 쓴 자리는 이 안이다 — 넘으면 다른 것(휠 · 초점 옮김)이 굴린 것이다
const MOVED_PX = 1.5;

const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const standing = (tile: number): HeroWalk => ({ tile, from: tile, walking: false, facing: 'up' });

export function useFieldRoadMotion({ scrollRef, heroRef, road, tile, stepMs, isTall, onPaint }: FieldRoadMotionInput): FieldRoadMotion {
    const [hero, setHero] = useState<HeroWalk>(() => standing(tile));
    // 새 지도의 칸 번호는 지난 지도와 이어지지 않는다 — 걷지 않고, 바뀐 그 그림에서 곧바로 선다
    const [heroRoad, setHeroRoad] = useState(road);
    if (heroRoad !== road) {
        setHeroRoad(road);
        setHero(standing(tile));
    }

    const roadRef = useRef(road);
    const isTallRef = useRef(isTall);
    const onPaintRef = useRef(onPaint);
    const walkRef = useRef<RoadWalk>(standRoadWalk(tile));
    const lastTileRef = useRef(tile);
    /** React가 주인공을 세워 둔 칸 */
    const renderedTileRef = useRef(tile);
    /** 지금 보는 쪽 — 그림마다 다시 정하므로 React 상태를 기다리지 않는다 */
    const facingRef = useRef<FieldRoadFacing>('up');
    const cameraRef = useRef<FieldRoadCamera | null>(null);
    const driftRef = useRef<{ left: RoadDrift; top: RoadDrift }>({ left: NO_DRIFT, top: NO_DRIFT });
    /** 옆을 비추는 동안 머물 어긋남 — 다시 걸으면 0 */
    const lookRef = useRef(0);
    /** 휠로 직접 굴렸다 — 다시 걸을 때까지 화면을 건드리지 않는다 */
    const manualRef = useRef(false);
    const writtenRef = useRef<{ left: number; top: number } | null>(null);
    const frameRef = useRef(0);
    const standTimerRef = useRef<number | undefined>(undefined);

    /** 지금 자리를 화면에 옮긴다 — 주인공 · 발 · 굴림을 같은 그림에 쓴다 */
    const paint = useCallback(() => {
        const box = scrollRef.current;
        const map = roadRef.current;
        const size = box ? box.scrollWidth / map.width : 0;
        if (!box || !(size > 0)) return;
        const walk = walkRef.current;
        const point = getRoadWalkPoint(map, walk);
        // 주인공과 땅을 같은 화소에 맞춘다 — 따로 반올림하면 주인공이 화면에서 1px씩 떤다
        const at = { x: Math.round(point.x * size), y: Math.round(point.y * size) };
        onPaintRef.current?.({ x: at.x / size, y: at.y / size });
        const node = heroRef.current;
        if (node) {
            const rendered = getRoadTilePoint(map, renderedTileRef.current);
            const resting = walk.queue.length === 0 && walk.from === renderedTileRef.current;
            const stride = getRoadStride(walk);
            node.style.transform = resting ? '' : `translate3d(${at.x - rendered.x * size}px, ${at.y - rendered.y * size}px, 0)`;
            node.style.setProperty('--ae-walk-frame', String(stride.frame));
            node.style.setProperty('--ae-walk-lift', `${stride.lift}px`);
            node.style.setProperty('--ae-walk-sway', `${stride.sway}px`);
            const under = walk.queue.length > 0 && walk.progress >= 0.5 ? walk.queue[0].tile : walk.from;
            node.toggleAttribute('data-in-grass', isTallRef.current(under));
        }
        const camera = cameraRef.current;
        if (!camera || manualRef.current) return;
        const base = camera({ x: at.x / size, y: at.y / size });
        const next = {
            left: Math.round(Math.min(Math.max(0, base.left + driftRef.current.left.at), Math.max(0, box.scrollWidth - box.clientWidth))),
            top: Math.round(Math.min(Math.max(0, base.top + driftRef.current.top.at), Math.max(0, box.scrollHeight - box.clientHeight))),
        };
        writtenRef.current = next;
        box.scrollLeft = next.left;
        box.scrollTop = next.top;
    }, [scrollRef, heroRef]);

    /** 지금 화면과 주인공을 따르는 자리의 차이를 어긋남으로 든다 — 여기서부터 부드럽게 줄인다 */
    const adopt = useCallback(() => {
        const box = scrollRef.current;
        const camera = cameraRef.current;
        if (!box || !camera) return;
        const base = camera(getRoadWalkPoint(roadRef.current, walkRef.current));
        const { left, top } = driftRef.current;
        writtenRef.current = { left: box.scrollLeft, top: box.scrollTop };
        driftRef.current = {
            left: { at: box.scrollLeft - base.left, speed: left.speed },
            top: { at: box.scrollTop - base.top, speed: top.speed },
        };
    }, [scrollRef]);

    const run = useCallback(() => {
        if (frameRef.current) return;
        let last = performance.now();
        const tick = (now: number) => {
            frameRef.current = 0;
            const box = scrollRef.current;
            if (!box) return;
            const ms = Math.max(0, now - last);
            last = Math.max(last, now);
            const written = writtenRef.current;
            // 다른 것이 굴렸다(초점 옮김 · 보조 기술) — 그 자리에서부터 되돌린다. 서 있으면 그 자리에 둔다
            if (written && !manualRef.current && (Math.abs(box.scrollLeft - written.left) > MOVED_PX || Math.abs(box.scrollTop - written.top) > MOVED_PX)) {
                if (walkRef.current.queue.length > 0) adopt();
                else manualRef.current = true;
            }
            const before = walkRef.current;
            const walk = advanceRoadWalk(before, ms);
            walkRef.current = walk;
            const [head] = walk.queue;
            const facing = getRoadWalkFacing(roadRef.current, walk, facingRef.current);
            if (head && (head !== before.queue[0] || facing !== facingRef.current)) {
                facingRef.current = facing;
                setHero({ tile: head.tile, from: walk.from, walking: true, facing });
            }
            const { left, top } = driftRef.current;
            driftRef.current = { left: settleRoadDrift(left, lookRef.current, ms), top: settleRoadDrift(top, 0, ms) };
            paint();
            if (!head && before.queue.length > 0) {
                window.clearTimeout(standTimerRef.current);
                standTimerRef.current = window.setTimeout(
                    () => setHero((prev) => (prev.walking ? { ...prev, walking: false } : prev)), BALANCE.FIELD_ROAD_STEP_SETTLE_MS,
                );
            }
            const still = manualRef.current
                || (isRoadDriftSettled(driftRef.current.left, lookRef.current) && isRoadDriftSettled(driftRef.current.top, 0));
            if (head || !still) frameRef.current = window.requestAnimationFrame(tick);
        };
        frameRef.current = window.requestAnimationFrame(tick);
    }, [scrollRef, adopt, paint]);

    useLayoutEffect(() => {
        isTallRef.current = isTall;
        onPaintRef.current = onPaint;
    });
    // 선 칸이 바뀌었다 — 그 칸까지 걷는다. 새 지도 · 먼 칸(지도를 되돌렸다) · 움직임 줄이기는 곧바로 선다
    useLayoutEffect(() => {
        const last = lastTileRef.current;
        const sameRoad = roadRef.current === road;
        roadRef.current = road;
        lastTileRef.current = tile;
        if (sameRoad && last === tile) return;
        window.clearTimeout(standTimerRef.current);
        lookRef.current = 0;
        const { steps } = walkRef.current;
        const path = sameRoad ? getFieldTilePath(road, last, tile) : [];
        if (path.length === 0 || path.length > CATCH_UP_TILES || prefersReducedMotion()) {
            walkRef.current = standRoadWalk(tile, steps);
            driftRef.current = { left: NO_DRIFT, top: NO_DRIFT };
            manualRef.current = false;
            facingRef.current = sameRoad ? getFieldRoadHeroFacing(road, last, tile, facingRef.current) : 'up';
            setHero({ tile, from: tile, walking: false, facing: facingRef.current });
            return;
        }
        const idle = walkRef.current.queue.length === 0;
        if (idle) {
            manualRef.current = false;
            adopt();
        }
        walkRef.current = path.reduce((walk, step) => pushRoadWalk(walk, { tile: step, ms: stepMs }), walkRef.current);
        if (idle) {
            facingRef.current = getRoadWalkFacing(road, walkRef.current, facingRef.current);
            setHero({ tile: path[0], from: last, walking: true, facing: facingRef.current });
        }
        run();
    }, [road, tile, stepMs, adopt, run]);
    // React가 주인공을 다음 칸으로 옮긴 그 그림에서 지금 자리로 되돌려 놓는다
    useLayoutEffect(() => {
        renderedTileRef.current = hero.tile;
        paint();
    }, [hero.tile, road, paint]);

    const heroPoint = useCallback((): RoadPoint => getRoadWalkPoint(roadRef.current, walkRef.current), []);
    const aim = useCallback((camera: FieldRoadCamera, instant: boolean) => {
        cameraRef.current = camera;
        manualRef.current = false;
        lookRef.current = 0;
        if (instant || prefersReducedMotion()) {
            driftRef.current = { left: NO_DRIFT, top: NO_DRIFT };
            paint();
            return;
        }
        adopt();
        run();
    }, [adopt, paint, run]);
    const panTo = useCallback((left: number) => {
        const camera = cameraRef.current;
        if (!camera) return;
        manualRef.current = false;
        adopt();
        lookRef.current = left - camera(heroPoint()).left;
        if (prefersReducedMotion()) {
            driftRef.current = { ...driftRef.current, left: { at: lookRef.current, speed: 0 } };
            paint();
            return;
        }
        run();
    }, [adopt, heroPoint, paint, run]);

    // 휠로 직접 굴리면 그 자리를 존중한다 — 다음에 주인공이 걸을 때 다시 따라간다
    useEffect(() => {
        const box = scrollRef.current;
        const onWheel = () => {
            manualRef.current = true;
        };
        box?.addEventListener('wheel', onWheel, { passive: true });
        return () => box?.removeEventListener('wheel', onWheel);
    }, [scrollRef]);
    useEffect(() => () => {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
        window.clearTimeout(standTimerRef.current);
    }, []);

    return { hero, heroPoint, aim, panTo };
}
