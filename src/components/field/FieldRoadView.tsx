import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import Chip from '../ui/Chip';
import { SummitCard } from './NodeMapView';
import RoadHero from './RoadHero';
import RoadPillarGlow from './RoadPillarGlow';
import RoadNode from './RoadNode';
import { useFieldRoadInput } from './useFieldRoadInput';
import { useFieldRoadMotion } from './useFieldRoadMotion';
import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import { FIELD_BIOME_ART, getFieldBiome, type FieldBiome } from '../../systems/fieldBiome';
import { getVisibleFieldRoadAtmosphere } from '../../systems/fieldRoadAtmosphere';
import {
    FIELD_ROAD_FOCUS_EDGE_PX, FIELD_ROAD_NODE_HALF_PX, FIELD_ROAD_OVERLAY_GAP_PX, fieldRoadEdgeKey, getFieldRoadCameraX, getFieldRoadFocusX, getFieldRoadFocusY,
} from '../../systems/fieldRoad';
import {
    getFieldWalkDirection, getNeighborFieldTile, getOpenFieldDirections, type FieldStepFeedback, type FieldWalkDirection,
} from '../../systems/fieldTileWalk';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName, isBlindMap } from '../../utils/challengeRules';
import { getChapterOf } from '../../utils/chapters';
import { getFieldNodeViewModel } from '../../utils/fieldNodeView';
import { paintFieldRoad, type FieldRoadChestMark } from '../../utils/fieldRoadPaint';
import { buildFieldRoadTilemap, roadTileToCell, type FieldRoadTilemap } from '../../utils/fieldRoadScene';
import { isKeyboardShortcutsEnabled } from '../../utils/playerSettings';
import { BALANCE } from '../../data/constants';
import type { FieldMapState, FieldSummitChoice } from '../../types/fieldMap';
import type { FieldNodeLayout } from '../../types/fieldNodeMap';
import type { FieldRoadLayout } from '../../types/fieldRoad';
import type { Player } from '../../types/index.js';

/**
 * 2026-12 길 필드 시제품(소유자 결정 "C안 숲 시제품", docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 노드 지도를 숲길로 그린다.
 * 걸음 · 마당의 고르기는 노드 지도와 같은 판정(`utils/fieldNodeView.ts`)과 같은 콜백이다.
 * 다른 것은 (1) 잔디 · 흙길 · 풀숲 · 연못 · 나무의 픽셀 타일 지도(`utils/fieldRoadScene.ts` 배치 + `utils/fieldRoadPaint.ts` 그림) (2) 노드가 바닥의 물건 · 흔들리는 풀숲인 것(`RoadNode`, 종은 그리지 않는다 — 원장 §202)
 * (3) **입력 한 번 = 한 칸**(누르기 · 밀기 · 방향키 · WASD, `useFieldRoadInput`) — 다음 노드의 칸을 밟는 순간이 노드 지도의 한 걸음이다 (4) 지도 한 장의 날씨 · 시간대 빛(원장 §209)이다.
 */

interface FieldRoadViewProps {
    player: Player;
    field: FieldMapState;
    layout: FieldNodeLayout;
    road: FieldRoadLayout;
    canWalk: boolean;
    seasonActive: boolean;
    /** 노드 단추(키보드 · 화면 읽기)로 고른 곳까지 한 칸씩 걷는다 */
    onNodeTap?: (nodeId: number) => void;
    onSummitChoose?: (choice: FieldSummitChoice) => void;
    target?: number | null;
    /** 주인공이 선 칸(노드 사이일 수 있다) — 없으면 지금 노드의 칸 */
    tile?: number | null;
    /** 한 방향으로 한 칸 걷는다 */
    onStep?: (direction: FieldWalkDirection) => FieldStepFeedback;
    /** 다음 칸을 이어 붙일 때까지 남은 시간 */
    nextStepIn?: () => number;
    /** 한 칸 걷는 시간 — 걸음을 부르는 쪽(`useFieldMap`)과 같은 값이다 */
    stepMs?: number;
}

// 칸이 넉넉하면 말이 화면의 이 높이 비율에 오도록 굴린다(위로 오를 곳이 더 보이게 아래쪽). 칸이 짧아 갈 곳이 잘리면 `getFieldRoadFocusY`가 더 내린다.
const FOCUS_RATIO = 0.62;
// 스크롤 자리는 기기 화소에 맞춰 반올림된다 — 단추가 화면 끝에 꼭 맞으면 1px 안쪽 어긋남은 잘린 것으로 세지 않는다
const OFFSCREEN_TOLERANCE_PX = 1;

/** 칸 중심의 자리(%) — 아래(입구)가 y = 0이므로 위에서부터 거꾸로 센다. */
const tilePosition = (road: FieldRoadLayout, index: number): { left: string; top: string } => {
    const x = index % road.width;
    const y = Math.floor(index / road.width);
    const topRatio = (road.height - 1 - y + 0.5) / road.height;
    const leftRatio = (x + 0.5) / road.width;
    return { left: `${leftRatio * 100}%`, top: `${topRatio * 100}%` };
};

const STEP_ICON: Readonly<Record<FieldWalkDirection, typeof ChevronUp>> = { up: ChevronUp, down: ChevronDown, left: ChevronLeft, right: ChevronRight };

/** 길 지도 한 장(색은 지역의 바이옴 팔레트) — 잔디 · 흙길 · 풀숲 · 연못 · 나무 · 상자를 픽셀 타일로 칠한 캔버스(`utils/fieldRoadPaint.ts`). */
const RoadCanvas = ({ tilemap, biome, walkedKeys, chests }: {
    tilemap: FieldRoadTilemap;
    biome: FieldBiome;
    walkedKeys: readonly string[];
    chests: readonly FieldRoadChestMark[];
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pixels = useMemo(() => paintFieldRoad(tilemap, {
        walked: walkedKeys.flatMap((key) => (tilemap.routeCells[key] ? [tilemap.routeCells[key]] : [])),
        chests,
        biome,
    }), [tilemap, walkedKeys, chests, biome]);
    // 픽셀 버퍼(칸당 48픽셀 — 휴대폰에서 칸의 CSS 크기와 같다)를 캔버스와 같은 크기로 곧바로 옮긴다. 화면 폭 · 화소 밀도에는 CSS(`image-rendering: pixelated`)가 맞춘다.
    //   걸음마다 다시 칠한다(지나온 길) — 지도 크기의 임시 캔버스를 걸음마다 만들어 늘이던 동안 넓은 지도에서 한 걸음에 수 MB를 새로 잡았다.
    //   버퍼는 걸음마다 새로 만든 값이라 복사 없이 감싼다.
    //   화면에 나오기 전에 칠한다 — 나온 뒤에 칠하던 동안 전투에서 돌아올 때 뒤의 어두운 풍경이 한순간 번쩍였다.
    useLayoutEffect(() => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        ctx.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    }, [pixels]);
    return (
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="ae-road-scene"
            width={pixels.width}
            height={pixels.height}
            data-testid="field-road-scene"
            data-walked={walkedKeys.length}
        />
    );
};

const FieldRoadView = ({
    player, field, layout, road, canWalk, seasonActive, onNodeTap, onSummitChoose, target = null, tile = null, onStep,
    nextStepIn, stepMs = BALANCE.FIELD_ROAD_STEP_MS,
}: FieldRoadViewProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const heroRef = useRef<HTMLDivElement>(null);
    // 칸 위 · 아래에 덮여 그려지는 줄 — 세로 초점이 그 아래 · 위로 갈 곳과 말을 세운다
    const topRowRef = useRef<HTMLDivElement>(null);
    const hintRef = useRef<HTMLParagraphElement>(null);
    const view = useMemo(
        () => getFieldNodeViewModel(player, field, layout, { canWalk: canWalk && Boolean(onNodeTap), seasonActive }),
        [player, field, layout, canWalk, onNodeTap, seasonActive],
    );
    const blind = isBlindMap(player);
    const mapData = DB.MAPS[layout.loc];
    const biome = getFieldBiome(layout.loc, mapData, blind);
    // 지도 한 장의 하늘(날씨 · 시간대 빛, 원장 §209) — 지도 씨앗에서 고르고 시간대는 그 지역의 장을 따른다(전투 무대와 같은 함수). 표시만이다.
    const atmosphere = useMemo(() => getVisibleFieldRoadAtmosphere(player, layout, biome), [player, layout, biome]);
    const heroSrc = useMemo(() => getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0], [player]);
    const locationName = getVisibleLocationName(player, player.loc) ?? '';
    const chapter = blind ? null : getChapterOf(player.loc);
    const tilemap = useMemo(() => buildFieldRoadTilemap(road), [road]);
    const isTall = useCallback((at: number) => tilemap.ground[roadTileToCell(road, at)] === 'tall', [tilemap, road]);
    const nodeTile = road.nodeTiles[field.pos];
    const standing = tile ?? nodeTile;
    // 걷는 모습 — 주인공의 자리 · 발 · 화면이 한 시계로 움직인다
    const { hero, heroPoint, aim, panTo } = useFieldRoadMotion({ scrollRef, heroRef, road, tile: standing, stepMs, isTall });
    const heroPos = tilePosition(road, hero.tile);
    const summitOpen = view.summit.open;

    const walkable = canWalk && Boolean(onStep) && !summitOpen;
    const openDirections = useMemo(
        () => (walkable ? getOpenFieldDirections(road, layout, field.pos, standing) : []),
        [walkable, road, layout, field.pos, standing],
    );
    // 막힌 쪽 — 그쪽으로 살짝 부딪혔다 돌아온다
    const [bump, setBump] = useState<FieldWalkDirection | null>(null);
    // 막힌 쪽으로 밀면 그쪽을 돌아본다
    const heroFacing = bump ?? hero.facing;
    useEffect(() => {
        if (!bump) return undefined;
        const timer = window.setTimeout(() => setBump(null), BALANCE.FIELD_ROAD_BUMP_MS);
        return () => window.clearTimeout(timer);
    }, [bump]);
    const step = useCallback((direction: FieldWalkDirection): FieldStepFeedback => onStep?.(direction) ?? 'refused', [onStep]);
    const tilePx = () => (trackRef.current?.getBoundingClientRect().width ?? 0) / road.width;
    const { onPointerDown, isPointerClick } = useFieldRoadInput({
        enabled: walkable,
        step,
        nextStepIn: nextStepIn ?? (() => stepMs),
        open: openDirections,
        letterKeys: isKeyboardShortcutsEnabled(player),
        onBump: setBump,
        directionAt: (clientX, clientY) => {
            const track = trackRef.current?.getBoundingClientRect();
            const size = tilePx();
            if (!track || !(size > 0)) return null;
            // 눈에 보이는 주인공에서 잰다 — 걷는 도중이면 선 칸(판정)보다 뒤에 있다
            const from = heroPoint();
            return getFieldWalkDirection((clientX - track.left) / size - from.x, (clientY - track.top) / size - from.y, openDirections);
        },
        directionOf: (dx, dy) => {
            const size = tilePx();
            return size > 0 ? getFieldWalkDirection(dx / size, dy / size, openDirections) : null;
        },
    });
    // 화살표를 키보드 · 화면 읽기로 누르면 초점이 화살표에 남는다 — 누른 쪽이 새 칸에서 막혀 사라지면 남은 화살표로 옮긴다. 노드를 밟으면
    //   도착한 뒤에 화살표가 한 번 더 바뀌므로, 손가락으로 누르거나 초점이 다른 곳으로 갈 때까지 계속 지킨다.
    const arrowsRef = useRef<HTMLDivElement>(null);
    const arrowFocusRef = useRef(false);
    useEffect(() => {
        const arrows = arrowsRef.current;
        const focused = document.activeElement;
        if (!arrowFocusRef.current || !arrows || arrows.contains(focused)) return;
        if (focused && focused !== document.body) arrowFocusRef.current = false;
        else arrows.querySelector('button')?.focus({ preventScroll: true });
    }, [openDirections]);

    // 상자 — 밟은(연) 상자는 열린 그림이다. 목록이 같으면 같은 객체를 써서 지도를 다시 칠하지 않는다
    const chestKey = view.nodes.filter((node) => node.kind === 'chest').map((node) => `${node.id}:${node.state === 'visited' || node.state === 'current' ? 1 : 0}`).join(',');
    const chests = useMemo<FieldRoadChestMark[]>(() => chestKey.split(',').filter(Boolean).map((entry) => {
        const [id, open] = entry.split(':');
        return { cell: tilemap.nodeCells[Number(id)], open: open === '1' };
    }), [chestKey, tilemap]);
    // 지나온 오솔길 — 두 끝을 모두 밟은 연결
    const walkedKey = view.edges.filter((edge) => edge.walked).map((edge) => fieldRoadEdgeKey(edge.from, edge.to)).join('|');
    const walkedKeys = useMemo(
        () => walkedKey.split('|').filter(Boolean),
        [walkedKey],
    );

    // 화면은 주인공에 붙어 간다(`useFieldRoadMotion`) — 세로는 주인공이 늘 같은 높이라 위의 갈 곳이 다 보이고(`getFieldRoadFocusY`), 가로는 노드에서
    // 고른 초점(갈 곳이 가장 많이 다 보이는 자리, `getFieldRoadFocusX`)에 머물다 주인공이 가장자리로 가면 함께 간다(`getFieldRoadCameraX`).
    // 노드에 오르면 새 초점으로 부드럽게 옮겨 간다. 처음 · 새 지도 · 칸 크기가 바뀐 때는 곧바로 선다(새 지도에서 꼭대기 → 입구 1,600px 남짓을 부드럽게
    // 굴리던 동안 주인공이 한동안 화면 밖이었다).
    // 옆 화살표 · 휠로 굴려 본 곳은 주인공이 움직이거나 칸 크기가 바뀔 때까지 그대로다. 손가락은 지도를 굴리지 않는다(한 칸 걷기다).
    const nextKey = !summitOpen ? view.nodes.filter((node) => node.state === 'next').map((node) => node.id).join(',') : '';
    const nextIds = useMemo(() => nextKey.split(',').filter(Boolean).map(Number), [nextKey]);
    const instantScrollRef = useRef(true);
    const focusRoadRef = useRef(road);
    // 칸 크기 — 아래 소식 띠 · 마당 카드 · 화면 회전으로 칸 높이가 바뀌면 지난 초점이 갈 곳을 자른다. 크기가 바뀌면 초점을 다시 맞춘다.
    const viewSizeRef = useRef('');
    const [viewSizeKey, setViewSizeKey] = useState('');
    useEffect(() => {
        const box = scrollRef.current;
        if (!box || typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(() => {
            const key = `${box.clientWidth}x${box.clientHeight}`;
            if (key === viewSizeRef.current) return;
            if (viewSizeRef.current) instantScrollRef.current = true;
            viewSizeRef.current = key;
            setViewSizeKey(key);
        });
        observer.observe(box);
        return () => observer.disconnect();
    }, []);
    const [offscreen, setOffscreen] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
    // 갈 수 있는 노드 단추가 화면 옆으로 잘리면 그쪽 가장자리에 화살표를 세운다(중심이 아니라 단추 가장자리로 잰다)
    const measureOffscreen = useMemo(() => () => {
        const box = scrollRef.current;
        if (!box || box.scrollWidth <= 0) return;
        const size = box.scrollWidth / road.width;
        const centers = nextIds.map((id) => ((road.nodeTiles[id] % road.width) + 0.5) * size);
        const left = centers.some((x) => x - FIELD_ROAD_NODE_HALF_PX < box.scrollLeft - OFFSCREEN_TOLERANCE_PX);
        const right = centers.some((x) => x + FIELD_ROAD_NODE_HALF_PX > box.scrollLeft + box.clientWidth + OFFSCREEN_TOLERANCE_PX);
        setOffscreen((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    }, [road, nextIds]);
    useLayoutEffect(() => {
        const box = scrollRef.current;
        if (!box) return;
        const size = box.scrollWidth / road.width;
        if (!(size > 0)) return;
        // 덮는 줄은 배치 값(offset)으로 잰다 — 첫 걸음 안내의 등장 움직임(translateY)에 흔들리지 않는다. 굴리는 칸과 덮는 줄은 같은 지도 칸 안에 놓인다.
        const topRow = topRowRef.current;
        const hint = hintRef.current;
        const topInset = topRow
            ? Math.max(FIELD_ROAD_FOCUS_EDGE_PX, topRow.offsetTop + topRow.offsetHeight - box.offsetTop + FIELD_ROAD_OVERLAY_GAP_PX)
            : FIELD_ROAD_FOCUS_EDGE_PX;
        const bottomInset = hint
            ? Math.max(FIELD_ROAD_FOCUS_EDGE_PX, box.offsetTop + box.clientHeight - hint.offsetTop + FIELD_ROAD_OVERLAY_GAP_PX)
            : FIELD_ROAD_FOCUS_EDGE_PX;
        // 다음 층 높이만큼 늘 비운다 — 다가갈수록 덜 비우면 걷는 동안 주인공이 화면 위로 떠올랐다가 노드에서 다시 가라앉는다
        const riseY = summitOpen ? 0 : BALANCE.FIELD_ROAD_ROW_STRIDE * size;
        const viewHeight = box.clientHeight;
        const viewTiles = box.clientWidth / size;
        const maxTop = Math.max(0, box.scrollHeight - viewHeight);
        const focusX = getFieldRoadFocusX(road, nodeTile, nextIds, viewTiles, (FIELD_ROAD_NODE_HALF_PX + FIELD_ROAD_FOCUS_EDGE_PX) / size);
        const anchorX = (nodeTile % road.width) + 0.5;
        const newRoad = focusRoadRef.current !== road;
        focusRoadRef.current = road;
        const instant = instantScrollRef.current || newRoad;
        instantScrollRef.current = false;
        aim(({ x, y }) => ({
            left: getFieldRoadCameraX(road, focusX, anchorX, x, viewTiles) * size - box.clientWidth / 2,
            top: Math.min(maxTop, getFieldRoadFocusY({ viewHeight, heroY: y * size, riseY, ratio: FOCUS_RATIO, topInset, bottomInset })),
        }), instant);
        measureOffscreen();
    }, [nodeTile, road, nextIds, summitOpen, measureOffscreen, viewSizeKey, aim]);
    useEffect(() => {
        const box = scrollRef.current;
        if (!box) return undefined;
        box.addEventListener('scroll', measureOffscreen, { passive: true });
        return () => box.removeEventListener('scroll', measureOffscreen);
    }, [measureOffscreen]);
    const revealSide = (side: 'left' | 'right') => {
        const box = scrollRef.current;
        if (!box) return;
        const size = box.scrollWidth / road.width;
        const centers = nextIds.map((id) => ((road.nodeTiles[id] % road.width) + 0.5) * size);
        const edge = side === 'left' ? Math.min(...centers) - size : Math.max(...centers) + size - box.clientWidth;
        panTo(Math.min(Math.max(0, edge), box.scrollWidth - box.clientWidth));
    };

    const showTapHint = Boolean(onNodeTap) && field.visited.length <= 1 && !field.pending && !summitOpen;
    const encounterFlash = field.pending?.kind === 'encounter' || field.pending?.kind === 'mimic';
    const doorBoss = view.summit.door.state === 'open' ? view.summit.door.bossName : null;

    return (
        <section
            data-testid="field-map"
            data-field-shape="road"
            data-field-pos={field.pos}
            data-field-target={target ?? undefined}
            data-field-tile={standing}
            data-field-chests={`${view.chestsOpened}/${view.chestsMax}`}
            data-field-biome={biome}
            data-road-time={atmosphere.time}
            data-road-weather={atmosphere.weather}
            data-field-summit={summitOpen ? 'open' : undefined}
            aria-label={MSG.FIELD_STAGE_ARIA(locationName)}
            className={`ae-field-map ae-road-map relative h-full min-h-0 w-full overflow-hidden rounded-ae-lg${encounterFlash ? ' is-encounter' : ''}`}
        >
            <div className="ae-node-map-backdrop" aria-hidden="true">
                <img data-testid="field-map-backdrop" data-biome-art={biome} src={FIELD_BIOME_ART[biome]} alt="" decoding="async" />
            </div>
            <div
                ref={scrollRef}
                data-testid="field-road-scroll"
                className="ae-node-map-scroll"
                onPointerDown={(event) => {
                    arrowFocusRef.current = false;
                    onPointerDown(event);
                }}
                onContextMenu={(event) => event.preventDefault()}
            >
                <div ref={trackRef} role="group" aria-label={MSG.FIELD_NODE_MAP_ARIA} className="ae-road-track" style={{ aspectRatio: `${road.width} / ${road.height}`, '--ae-road-cols': road.width } as CSSProperties}>
                    <RoadCanvas tilemap={tilemap} biome={biome} walkedKeys={walkedKeys} chests={chests} />
                    {atmosphere.time !== 'day' && <div className="ae-road-light" aria-hidden="true" data-testid="field-road-light" />}
                    <RoadPillarGlow tilemap={tilemap} width={road.width} height={road.height} />
                    {view.nodes.map((node) => (
                        <RoadNode
                            key={node.id}
                            node={node}
                            position={tilePosition(road, road.nodeTiles[node.id])}
                            biome={biome}
                            target={node.id === target}
                            onSelect={onNodeTap}
                            isPointerClick={isPointerClick}
                        />
                    ))}
                    {/* 발먼지 — 떠나온 칸의 땅에 남는다(걸을 때마다 새로) */}
                    {hero.from !== hero.tile && (
                        <span key={`${hero.from}-${hero.tile}`} aria-hidden="true" className="ae-road-hero-dust" style={{ ...tilePosition(road, hero.from), '--ae-road-step-ms': `${stepMs}ms` } as CSSProperties} />
                    )}
                    {heroSrc && (
                        <div
                            ref={heroRef}
                            // 새 지도에서는 말을 새로 세운다 — 지난 지도의 자리가 한 그림이라도 남지 않게
                            key={`${layout.loc}:${layout.seed}`}
                            data-testid="field-road-hero"
                            data-hero-tile={hero.tile}
                            data-hero-walking={hero.walking ? 'true' : 'false'}
                            data-hero-facing={heroFacing}
                            data-hero-bump={bump ?? undefined}
                            aria-hidden="true"
                            className={`ae-road-hero is-facing-${heroFacing}${hero.walking ? ' is-walking' : ''}${bump ? ` is-bump-${bump}` : ''}`}
                            style={{ left: heroPos.left, top: heroPos.top, '--ae-road-step-ms': `${stepMs}ms`, '--ae-road-bump-ms': `${BALANCE.FIELD_ROAD_BUMP_MS}ms` } as CSSProperties}
                        >
                            <span className="ae-road-hero-shadow" />
                            <RoadHero src={heroSrc} facing={heroFacing} />
                        </div>
                    )}
                    {/* 화살표의 자리는 선 칸을 따라 먼저 옮겨 가고 주인공은 다음 그림부터 걷는다 — 그 사이에도 감춘다(다음 칸의 화살표가 몸 위에 떴다) */}
                    <div ref={arrowsRef} className={`ae-road-steps${hero.walking || hero.tile !== standing ? ' is-walking' : ''}`}>
                        {openDirections.map((direction) => {
                            const Icon = STEP_ICON[direction];
                            const at = tilePosition(road, getNeighborFieldTile(road, standing, direction) ?? standing);
                            return (
                                <button
                                    key={direction}
                                    type="button"
                                    data-testid={`field-road-step-${direction}`}
                                    aria-label={MSG.FIELD_ROAD_STEP_ARIA[direction]}
                                    className={`ae-road-step is-${direction}`}
                                    style={{ left: at.left, top: at.top }}
                                    // 누르고 있는 Enter는 클릭을 이어 보낸다 — 노드를 지나치지 않게 한 번 누르면 한 칸이다
                                    onKeyDown={(event) => {
                                        if (event.repeat && event.key === 'Enter') event.preventDefault();
                                    }}
                                    onClick={(event) => {
                                        if (isPointerClick(event)) return;
                                        arrowFocusRef.current = true;
                                        if (step(direction) === 'blocked') setBump(direction);
                                    }}
                                >
                                    <Icon size={22} strokeWidth={3} aria-hidden="true" />
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
            {atmosphere.weather !== 'clear' && <div className="ae-road-weather" aria-hidden="true" data-testid="field-road-weather" />}
            <div className="ae-road-vignette" aria-hidden="true" data-testid="field-road-vignette" />
            {(['left', 'right'] as const).map((side) => offscreen[side] && (
                <button
                    key={side}
                    type="button"
                    data-testid={`field-road-more-${side}`}
                    aria-label={MSG.FIELD_ROAD_MORE_ARIA(side)}
                    className={`ae-road-more is-${side}`}
                    onClick={() => revealSide(side)}
                >
                    {side === 'left' ? <ChevronLeft size={20} aria-hidden="true" /> : <ChevronRight size={20} aria-hidden="true" />}
                </button>
            ))}
            <div ref={topRowRef} className="ae-field-map-top">
                <div className="ae-field-map-chips flex min-w-0 flex-wrap items-center gap-1">
                    <Chip tone="ether" data-testid="field-map-chests">{MSG.FIELD_CHESTS_LEFT(view.chestsOpened, view.chestsMax)}</Chip>
                    {doorBoss && <Chip tone="threat" data-testid="field-door-chip">{MSG.FIELD_DOOR_CHIP(doorBoss)}</Chip>}
                    {chapter !== null && (
                        <Chip data-testid="field-stage-chapter" className="font-fira tabular-nums">{MSG.FIELD_STAGE_CHAPTER_CHIP(chapter)}</Chip>
                    )}
                </div>
            </div>
            {showTapHint && (
                <p ref={hintRef} data-testid="field-map-tap-hint" className="ae-field-map-news aether-type-meta font-readable">
                    {MSG.FIELD_ROAD_WALK_HINT}
                </p>
            )}
            {summitOpen && <SummitCard summit={view.summit} onChoose={canWalk ? onSummitChoose : undefined} />}
        </section>
    );
};

export default FieldRoadView;
