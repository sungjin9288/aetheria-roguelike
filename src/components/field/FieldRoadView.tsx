import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, CloudFog, Footprints } from 'lucide-react';
import Chip from '../ui/Chip';
import { SummitCard } from './NodeMapView';
import { OMEN_ICON } from './omenIcon';
import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import { FIELD_BIOME_ART, getFieldBiome, type FieldBiome } from '../../systems/fieldBiome';
import { getFieldRoadAtmosphere } from '../../systems/fieldRoadAtmosphere';
import {
    FIELD_ROAD_FOCUS_EDGE_PX, FIELD_ROAD_NODE_HALF_PX, FIELD_ROAD_OVERLAY_GAP_PX, fieldRoadEdgeKey, getFieldRoadFocusX, getFieldRoadFocusY, getFieldRoadHeroFacing, getFieldRoadRoute, type FieldRoadFacing,
} from '../../systems/fieldRoad';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName, isBlindMap } from '../../utils/challengeRules';
import { getChapterOf } from '../../utils/chapters';
import { getFieldNodeViewModel, type FieldNodeViewNode } from '../../utils/fieldNodeView';
import { paintFieldRoad, type FieldRoadChestMark } from '../../utils/fieldRoadPaint';
import { buildFieldRoadTilemap, type FieldRoadTilemap } from '../../utils/fieldRoadScene';
import { getCombatTimeScale } from '../../utils/playerSettings';
import { BALANCE } from '../../data/constants';
import type { FieldMapState, FieldSummitChoice } from '../../types/fieldMap';
import type { FieldNodeLayout } from '../../types/fieldNodeMap';
import type { FieldRoadLayout } from '../../types/fieldRoad';
import type { Player } from '../../types/index.js';

/**
 * 2026-12 길 필드 시제품(소유자 결정 "C안 숲 시제품", docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 노드 지도를 숲길로 그린다.
 * 표시만 한다: 누를 수 있는 노드 · 걸음 · 마당의 고르기는 노드 지도와 같은 판정(`utils/fieldNodeView.ts`)과 같은 콜백이다.
 * 다른 것은 (1) 잔디 · 흙길 · 풀숲 · 연못 · 나무의 픽셀 타일 지도(`utils/fieldRoadScene.ts` 배치 + `utils/fieldRoadPaint.ts` 그림) (2) 조우 노드의 '기척' 발자국(종은 그리지 않는다, 원장 §202) (3) 다음 노드까지 오솔길을 한 칸씩 걷는 말 (4) 지도 한 장의 날씨 · 시간대 빛(원장 §209)이다.
 */

interface FieldRoadViewProps {
    player: Player;
    field: FieldMapState;
    layout: FieldNodeLayout;
    road: FieldRoadLayout;
    canWalk: boolean;
    seasonActive: boolean;
    onNodeTap?: (nodeId: number) => void;
    onSummitChoose?: (choice: FieldSummitChoice) => void;
    target?: number | null;
    /** 손으로 오르는 다음 걸음의 노드 — 말이 그 오솔길을 걷는다 */
    stepping?: number | null;
}

// 칸이 넉넉하면 말이 화면의 이 높이 비율에 오도록 굴린다(위로 오를 곳이 더 보이게 아래쪽). 칸이 짧아 갈 곳이 잘리면 `getFieldRoadFocusY`가 더 내린다.
const FOCUS_RATIO = 0.62;
// 스크롤 자리는 기기 화소에 맞춰 반올림된다 — 단추가 화면 끝에 꼭 맞으면 1px 안쪽 어긋남은 잘린 것으로 세지 않는다
const OFFSCREEN_TOLERANCE_PX = 1;

const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

/** 칸 중심의 자리(%) — 아래(입구)가 y = 0이므로 위에서부터 거꾸로 센다. */
const tilePosition = (road: FieldRoadLayout, index: number): { left: string; top: string; topRatio: number; leftRatio: number } => {
    const x = index % road.width;
    const y = Math.floor(index / road.width);
    const topRatio = (road.height - 1 - y + 0.5) / road.height;
    const leftRatio = (x + 0.5) / road.width;
    return { left: `${leftRatio * 100}%`, top: `${topRatio * 100}%`, topRatio, leftRatio };
};

const RoadNode = ({ node, road, target, onTap }: {
    node: FieldNodeViewNode;
    road: FieldRoadLayout;
    target: boolean;
    onTap?: (id: number) => void;
}) => {
    const clickable = Boolean(onTap) && node.tappable;
    const pos = tilePosition(road, road.nodeTiles[node.id]);
    // 조우 노드는 종을 그리지 않는다 — 결과(전투 · 사건 · 빈 결과)는 닿았을 때 탐험이 정하므로 종을 그리면 그림과 결과가 어긋난다
    //   (원장 §202, 소유자 결정 "정체 모를 실루엣으로"). 노드 지도와 같은 '기척' 발자국이다.
    let mark: ReactNode = null;
    const showTrace = node.kind === 'encounter' && node.state !== 'visited' && node.state !== 'current';
    // 기척이 붙은 노드는 기운 쪽의 상징이다(원장 §204) — 노드 지도와 같은 표. 밟은 뒤에도 남겨 지나온 길을 읽게 한다.
    const OmenIcon = node.omen ? OMEN_ICON[node.omen] : null;
    if (OmenIcon) mark = <OmenIcon size={20} aria-hidden="true" className="ae-road-trace" />;
    else if (showTrace) mark = <Footprints size={20} aria-hidden="true" className="ae-road-trace" />;
    // 상자 · 입구 푯말 · 마당의 돌문은 지도 그림에 있다 — 여기는 누르는 자리 · 기척 · 안개 표시뿐이다
    else if (node.kind === 'fog') mark = <CloudFog size={20} aria-hidden="true" />;
    return (
        <button
            type="button"
            data-testid={`field-node-${node.id}`}
            data-node-id={node.id}
            data-node-kind={node.kind}
            data-node-state={node.state}
            data-node-omen={node.omen ?? undefined}
            data-node-target={target ? 'true' : undefined}
            aria-label={node.label}
            aria-current={node.state === 'current' ? 'location' : undefined}
            disabled={!clickable}
            onClick={clickable ? () => onTap?.(node.id) : undefined}
            className={`ae-road-node is-${node.kind} is-${node.state}${node.omen ? ` is-omen-${node.omen}` : ''}${target ? ' is-target' : ''}`}
            style={{ left: pos.left, top: pos.top }}
        >
            {mark}
        </button>
    );
};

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
    useEffect(() => {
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

/** 말이 선 칸 — 다음 노드까지의 오솔길을 한 칸씩 걷는다(움직임 줄이기면 곧바로 도착한다). */
interface HeroWalk {
    tile: number;
    /** 오솔길을 걷는 중이다(한 걸음의 칸들을 지나는 동안) — 움직임 줄이기 · 새 지도 · 곧바로 서는 걸음은 거짓 */
    walking: boolean;
    facing: FieldRoadFacing;
}

/**
 * 주인공이 서 있는 칸 · 걷는 중인지 · 보는 쪽(2026-12 걷는 모습). 한 걸음은 오솔길 칸을 `stepMs`마다 하나씩 지나고, 칸마다 가로로
 * 움직인 쪽을 본다(`getFieldRoadHeroFacing`). 표시만이다.
 */
const useHeroWalk = (road: FieldRoadLayout, pos: number, stepping: number | null, stepMs: number): HeroWalk => {
    const [hero, setHero] = useState<HeroWalk>(() => ({ tile: road.nodeTiles[pos], walking: false, facing: 'left' }));
    // 새 지도는 바뀐 그 그림에서 곧바로 말 자리를 맞춘다 — 효과에서 맞추던 동안 한 그림은 지난 지도의 칸 번호로 서서, 초점이 그 자리에
    //   곧바로 섰다가 다음 그림에 제자리까지 부드럽게 굴렀다(그동안 말이 칸 밖이었다).
    const [tileRoad, setTileRoad] = useState(road);
    if (tileRoad !== road) {
        setTileRoad(road);
        setHero({ tile: road.nodeTiles[stepping ?? pos], walking: false, facing: hero.facing });
    }
    const heroNodeRef = useRef(pos);
    const heroRoadRef = useRef(road);
    useEffect(() => {
        const dest = stepping ?? pos;
        const from = heroNodeRef.current;
        // 새 지도(다시 오르기 · 다른 지역)의 노드 번호는 지난 지도의 번호와 이어지지 않는다 — 걷지 않고 곧바로 선다
        const sameRoad = heroRoadRef.current === road;
        heroNodeRef.current = dest;
        heroRoadRef.current = road;
        const route = from === dest || !sameRoad ? [] : getFieldRoadRoute(road, from, dest);
        if (route.length < 2 || prefersReducedMotion()) {
            setHero((prev) => ({
                tile: road.nodeTiles[dest],
                walking: false,
                facing: route.length >= 2 ? getFieldRoadHeroFacing(road, route[0], route[route.length - 1], prev.facing) : prev.facing,
            }));
            return undefined;
        }
        let index = 1;
        const stepTo = (at: number) => setHero((prev) => ({
            tile: route[at],
            walking: at < route.length - 1,
            facing: getFieldRoadHeroFacing(road, route[at - 1], route[at], prev.facing),
        }));
        stepTo(index);
        const timer = window.setInterval(() => {
            index += 1;
            if (index >= route.length) {
                window.clearInterval(timer);
                setHero((prev) => ({ ...prev, walking: false }));
                return;
            }
            stepTo(index);
        }, stepMs);
        return () => window.clearInterval(timer);
    }, [road, pos, stepping, stepMs]);
    return hero;
};

const FieldRoadView = ({
    player, field, layout, road, canWalk, seasonActive, onNodeTap, onSummitChoose, target = null, stepping = null,
}: FieldRoadViewProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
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
    // 지도 한 장의 하늘(날씨 · 시간대 빛, 원장 §209) — 지도 씨앗에서 고른다. 표시만이다.
    const atmosphere = useMemo(() => getFieldRoadAtmosphere(layout, biome), [layout, biome]);
    const heroSrc = useMemo(() => getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0], [player]);
    const locationName = getVisibleLocationName(player, player.loc) ?? '';
    const chapter = blind ? null : getChapterOf(player.loc);
    const stepMs = BALANCE.FIELD_ROAD_STEP_MS * getCombatTimeScale(player);
    const hero = useHeroWalk(road, field.pos, stepping, stepMs);
    const heroTile = hero.tile;
    const heroPos = tilePosition(road, heroTile);
    const summitOpen = view.summit.open;


    const tilemap = useMemo(() => buildFieldRoadTilemap(road), [road]);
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

    // 말이 움직이면 굴린다 — 세로는 위의 갈 곳 단추가 다 보이게(`getFieldRoadFocusY`), 가로는 갈 곳이 가장 많이 다 보이게(`getFieldRoadFocusX`).
    // 처음 · 새 지도 · 칸 크기가 바뀐 때는 곧바로 선다(새 지도에서 꼭대기 → 입구 1,600px 남짓을 부드럽게 굴리던 동안 말이 한동안 화면 밖이었다).
    // 손으로 굴려 본 곳은 말이 움직이거나 칸 크기가 바뀔 때까지 그대로다.
    const nextKey = stepping === null && !summitOpen ? view.nodes.filter((node) => node.state === 'next').map((node) => node.id).join(',') : '';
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
        const tile = box.scrollWidth / road.width;
        const centers = nextIds.map((id) => ((road.nodeTiles[id] % road.width) + 0.5) * tile);
        const left = centers.some((x) => x - FIELD_ROAD_NODE_HALF_PX < box.scrollLeft - OFFSCREEN_TOLERANCE_PX);
        const right = centers.some((x) => x + FIELD_ROAD_NODE_HALF_PX > box.scrollLeft + box.clientWidth + OFFSCREEN_TOLERANCE_PX);
        setOffscreen((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    }, [road, nextIds]);
    useEffect(() => {
        const box = scrollRef.current;
        if (!box) return;
        const tile = box.scrollWidth / road.width;
        if (!(tile > 0)) return;
        const heroRow = Math.floor(heroTile / road.width);
        const rises = nextIds.map((id) => Math.floor(road.nodeTiles[id] / road.width) - heroRow).filter((rows) => rows > 0);
        // 걷는 동안(갈 곳을 아직 모른다)도 다음 층 높이만큼 위를 비워 둔다 — 도착해서 초점이 다시 뛰지 않는다
        let riseRows = rises.length > 0 ? Math.max(...rises) : BALANCE.FIELD_ROAD_ROW_STRIDE;
        if (summitOpen) riseRows = 0;
        // 덮는 줄은 배치 값(offset)으로 잰다 — 첫 걸음 안내의 등장 움직임(translateY)에 흔들리지 않는다. 굴리는 칸과 덮는 줄은 같은 지도 칸 안에 놓인다.
        const topRow = topRowRef.current;
        const hint = hintRef.current;
        const topInset = topRow
            ? Math.max(FIELD_ROAD_FOCUS_EDGE_PX, topRow.offsetTop + topRow.offsetHeight - box.offsetTop + FIELD_ROAD_OVERLAY_GAP_PX)
            : FIELD_ROAD_FOCUS_EDGE_PX;
        const bottomInset = hint
            ? Math.max(FIELD_ROAD_FOCUS_EDGE_PX, box.offsetTop + box.clientHeight - hint.offsetTop + FIELD_ROAD_OVERLAY_GAP_PX)
            : FIELD_ROAD_FOCUS_EDGE_PX;
        const top = getFieldRoadFocusY({
            viewHeight: box.clientHeight, heroY: heroPos.topRatio * box.scrollHeight, riseY: riseRows * tile, ratio: FOCUS_RATIO, topInset, bottomInset,
        });
        const focusX = getFieldRoadFocusX(road, heroTile, nextIds, box.clientWidth / tile, (FIELD_ROAD_NODE_HALF_PX + FIELD_ROAD_FOCUS_EDGE_PX) / tile);
        const left = Math.max(0, focusX * tile - box.clientWidth / 2);
        const newRoad = focusRoadRef.current !== road;
        focusRoadRef.current = road;
        const instant = instantScrollRef.current || newRoad || prefersReducedMotion();
        instantScrollRef.current = false;
        if (typeof box.scrollTo === 'function') box.scrollTo({ top, left, behavior: instant ? 'auto' : 'smooth' });
        else {
            box.scrollTop = top;
            box.scrollLeft = left;
        }
        measureOffscreen();
    }, [heroPos.topRatio, heroTile, road, nextIds, summitOpen, measureOffscreen, viewSizeKey]);
    useEffect(() => {
        const box = scrollRef.current;
        if (!box) return undefined;
        box.addEventListener('scroll', measureOffscreen, { passive: true });
        return () => box.removeEventListener('scroll', measureOffscreen);
    }, [measureOffscreen]);
    const revealSide = (side: 'left' | 'right') => {
        const box = scrollRef.current;
        if (!box) return;
        const tile = box.scrollWidth / road.width;
        const centers = nextIds.map((id) => ((road.nodeTiles[id] % road.width) + 0.5) * tile);
        const edge = side === 'left' ? Math.min(...centers) - tile : Math.max(...centers) + tile - box.clientWidth;
        const left = Math.max(0, edge);
        if (typeof box.scrollTo === 'function') box.scrollTo({ left, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        else box.scrollLeft = left;
    };

    const showTapHint = Boolean(onNodeTap) && field.visited.length <= 1 && !field.pending && !summitOpen && stepping === null;
    const encounterFlash = field.pending?.kind === 'encounter' || field.pending?.kind === 'mimic';
    const doorBoss = view.summit.door.state === 'open' ? view.summit.door.bossName : null;

    return (
        <section
            data-testid="field-map"
            data-field-shape="road"
            data-field-pos={field.pos}
            data-field-target={target ?? undefined}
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
            <div ref={scrollRef} data-testid="field-road-scroll" className="ae-node-map-scroll">
                <div role="group" aria-label={MSG.FIELD_NODE_MAP_ARIA} className="ae-road-track" style={{ aspectRatio: `${road.width} / ${road.height}`, '--ae-road-cols': road.width } as CSSProperties}>
                    <RoadCanvas tilemap={tilemap} biome={biome} walkedKeys={walkedKeys} chests={chests} />
                    {atmosphere.time !== 'day' && <div className="ae-road-light" aria-hidden="true" data-testid="field-road-light" />}
                    {view.nodes.map((node) => (
                        <RoadNode
                            key={node.id}
                            node={node}
                            road={road}
                            target={node.id === target}
                            onTap={onNodeTap}
                        />
                    ))}
                    {heroSrc && (
                        <div
                            // 새 지도에서는 말을 새로 세운다 — 같은 그림을 두면 꼭대기 자리에서 입구까지 한 걸음 시간 동안 날아 내려온다
                            key={`${layout.loc}:${layout.seed}`}
                            data-testid="field-road-hero"
                            data-hero-tile={heroTile}
                            data-hero-walking={hero.walking ? 'true' : 'false'}
                            data-hero-facing={hero.facing}
                            aria-hidden="true"
                            className={`ae-road-hero is-facing-${hero.facing}${hero.walking ? ' is-walking' : ''}`}
                            style={{ left: heroPos.left, top: heroPos.top, transitionDuration: `${stepMs}ms`, '--ae-road-step-ms': `${stepMs}ms` } as CSSProperties}
                        >
                            <span className="ae-road-hero-shadow" />
                            {/* 칸을 옮길 때마다 발먼지를 새로 일으킨다(같은 칸이면 그대로) */}
                            {hero.walking && <span key={heroTile} className="ae-road-hero-dust" />}
                            <img src={heroSrc} alt="" width={48} height={48} className="ae-road-hero-sprite" />
                        </div>
                    )}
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
                    {MSG.FIELD_NODE_TAP_HINT}
                </p>
            )}
            {summitOpen && <SummitCard summit={view.summit} onChoose={canWalk ? onSummitChoose : undefined} />}
        </section>
    );
};

export default FieldRoadView;
