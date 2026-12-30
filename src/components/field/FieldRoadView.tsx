import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Chip from '../ui/Chip';
import CaveDark, { type CaveDarkHandle } from './CaveDark';
import LostGuestFigure from './LostGuestFigure';
import CaveTorches from './CaveTorches';
import ClimbBlessingChip from './ClimbBlessingChip';
import ClimbSummary from './ClimbSummary';
import { SummitCard } from './NodeMapView';
import RoadCanvas from './RoadCanvas';
import RoadCompanion, { type RoadCompanionHandle } from './RoadCompanion';
import RoadLand from './RoadLand';
import RoadSpurs from './RoadSpurs';
import RoadEventActor from './RoadEventActor';
import RoadExits from './RoadExits';
import RoadHero from './RoadHero';
import RoadPickup from './RoadPickup';
import RoadPillarGlow from './RoadPillarGlow';
import RoadNode, { MarkLayer } from './RoadNode';
import RoadSlash from './RoadSlash';
import VisitorFigure from './VisitorFigure';
import WalkBubble from './WalkBubble';
import { useFieldRoadInput } from './useFieldRoadInput';
import { useFieldRoadMotion } from './useFieldRoadMotion';
import { useMomentApproach } from './useMomentApproach';
import { useFieldRoadStick } from './useFieldRoadStick';
import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import { getActiveCompanion, getCompanionRoadWork } from '../../systems/companion';
import { getCompanionLook } from '../../systems/companionGrowth';
import { WANDERERS } from '../../data/wanderers';
import { getRoadWanderer, getWandererLine } from '../../systems/wanderer';
import { isBesideTile } from '../../systems/fieldTileWalk';
import { getLostGuest } from '../../systems/townGuest';
import { getActiveMeal } from '../../systems/townMeal';
import { hasRustle, planRustle } from '../../systems/rustlingGrass';
import { RUSTLE_TEXT } from '../../data/companionLife';
import { getCaveHeroLightAt, getCaveLights, isCaveTileSeen } from '../../systems/caveTorch';
import { FIELD_BIOME_ART, getFieldBiome } from '../../systems/fieldBiome';
import { isGroundToned } from '../../utils/combatStageSetting';
import { getVisibleFieldRoadAtmosphere } from '../../systems/fieldRoadAtmosphere';
import {
    FIELD_ROAD_FOCUS_EDGE_PX, FIELD_ROAD_NODE_HALF_PX, FIELD_ROAD_OVERLAY_GAP_PX, fieldRoadEdgeKey, getFieldRoadCameraX, getFieldRoadFocusX, getFieldRoadFocusY,
} from '../../systems/fieldRoad';
import { getFieldTileNode, type FieldWalkDirection } from '../../systems/fieldTileWalk';
import { createTapDriver, type FieldWalkDriver } from '../../systems/fieldWalkDrivers';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName, isBlindMap } from '../../utils/challengeRules';
import { getChapterOf } from '../../utils/chapters';
import { getFieldNodeViewModel, shadeFieldNode } from '../../utils/fieldNodeView';
import type { FieldRoadChestMark } from '../../utils/fieldRoadPaint';
import { buildFieldRoadTilemap, clearStandingTile, getSolidRoadTiles, roadTileToCell } from '../../utils/fieldRoadScene';
import { WORLD_SKIRT_TOP_ROWS, extendRoadTilemap, getWorldRoadMaxTop, getWorldSkirtStyle } from '../../utils/worldRoadScene';
import { getCombatTimeScale, isKeyboardShortcutsEnabled } from '../../utils/playerSettings';
import type { MediumMoment } from '../../utils/momentScale';
import { isTrialPlayer } from '../../utils/trialPlayer';
import { getEventActorTile, type WorldEventActor } from '../../utils/worldEvent';
import { BALANCE } from '../../data/constants';
import type { FieldMapState, FieldSummitChoice } from '../../types/fieldMap';
import type { FieldNodeLayout } from '../../types/fieldNodeMap';
import type { FieldRoadLayout } from '../../types/fieldRoad';
import type { Player } from '../../types/index.js';
import type { WorldInsets } from '../world/useWorldInsets';
import type { SlashMoment } from '../../hooks/useCombatFeedbackBeats';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';

/**
 * 2026-12 길 필드 시제품(소유자 결정 "C안 숲 시제품", docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 노드 지도를 숲길로 그린다.
 * 걸음 · 마당의 고르기는 노드 지도와 같은 판정(`utils/fieldNodeView.ts`)과 같은 콜백이다.
 * 다른 것은 (1) 잔디 · 흙길 · 풀숲 · 연못 · 나무의 픽셀 타일 지도(`utils/fieldRoadScene.ts` 배치 + `utils/fieldRoadPaint.ts` 그림) (2) 조우 자리를 그리지 않는 것 — 풀숲은 조우와 무관하게 자라고 걷다가 만난다(WILD_WALK_PLAN §1). 상자 · 제단 · 모닥불 · 사건만 보인다(`RoadNode`)
 * (3) **길로 그린 칸은 어디든 걷는다**(누르기 · 조이스틱 · 방향키, `useFieldRoadInput`) — 노드의 칸을 밟는 순간이 노드 지도의 한 걸음이다 (4) 지도 한 장의 날씨 · 시간대 빛(원장 §209)이다.
 */

interface FieldRoadViewProps {
    player: Player;
    field: FieldMapState;
    layout: FieldNodeLayout;
    road: FieldRoadLayout;
    canWalk: boolean;
    /** 다른 것이 열렸다(전투 · 사건 · 창 · 이동 고르기 · 자동 진행) — 누르기를 받지 않고, 누르던 입력은 무효다 */
    interrupted?: boolean;
    /** 이동할 곳을 고르는 중이다 — WASD를 가로채지 않는다 */
    choosingRoute?: boolean;
    seasonActive: boolean;
    /** 노드 단추(키보드 · 화면 읽기)로 고른 곳까지 걷는다 */
    onNodeTap?: (nodeId: number) => void;
    onSummitChoose?: (choice: FieldSummitChoice) => void;
    target?: number | null;
    /** 주인공이 선 칸(노드 사이일 수 있다) — 없으면 지금 노드의 칸 */
    tile?: number | null;
    /** 이제부터 이것이 주인공을 몬다 — 없으면 걷지 않는 그림이다 */
    onDrive?: (driver: FieldWalkDriver) => void;
    /** 모는 것을 놓는다 */
    onRelease?: (driver?: FieldWalkDriver) => void;
    /** 한 칸 걷는 시간 — 걸음을 부르는 쪽(`useFieldMap`)과 같은 값이다 */
    stepMs?: number;
    /** 넓은 지도 화면(ONE_WORLD_PLAN 1단계) — 화면 전체를 채우고, 지도 위 · 아래를 덮는 것의 높이(px)를 비켜 초점을 잡는다. 없으면 틀 안의 지도다 */
    insets?: WorldInsets;
    /** 방금 주운 것 — 주인공 머리 위에 뜬다(넓은 지도 화면) */
    pickup?: WorldPickupMoment | null;
    /** 지금 보일 순간(레벨 · 축복 · 유물) — 화면이 주인공에게 다가가고, 오른 레벨이면 그 자리에서 빛이 터진다 */
    moment?: MediumMoment | null;
    /** 지도 위 사건의 배우 — 주인공 옆 칸에 선다(넓은 지도 화면) */
    actor?: WorldEventActor | null;
    /** 방금 걸으며 벤 적(숲 조각) — 주인공 옆 칸에서 튀었다 사라진다. 걷기는 기다리지 않는다 */
    slash?: SlashMoment | null;
}

// 칸이 넉넉하면 말이 화면의 이 높이 비율에 오도록 굴린다(위로 오를 곳이 더 보이게 아래쪽). 칸이 짧아 갈 곳이 잘리면 `getFieldRoadFocusY`가 더 내린다.
const FOCUS_RATIO = 0.62;
// 스크롤 자리는 기기 화소에 맞춰 반올림된다 — 단추가 화면 끝에 꼭 맞으면 1px 안쪽 어긋남은 잘린 것으로 세지 않는다
const OFFSCREEN_TOLERANCE_PX = 1;
// 길가의 사람 머리 위
const WANDERER_BUBBLE_RISE_PX = 54;

/** 칸 중심의 자리(%) — 아래(입구)가 y = 0이므로 위에서부터 거꾸로 센다. */
const tilePosition = (road: FieldRoadLayout, index: number): { left: string; top: string } => {
    const x = index % road.width;
    const y = Math.floor(index / road.width);
    const topRatio = (road.height - 1 - y + 0.5) / road.height;
    const leftRatio = (x + 0.5) / road.width;
    return { left: `${leftRatio * 100}%`, top: `${topRatio * 100}%` };
};

const stay = (): void => undefined;

/** 벤 적이 선 쪽 — 주인공이 그쪽으로 한 걸음 내딛는다 */
const getSlashSide = (offset: number): 'left' | 'right' | 'up' => (offset === 1 ? 'right' : offset === -1 ? 'left' : 'up');

const FieldRoadView = ({
    player, field, layout, road, canWalk, interrupted = false, choosingRoute = false, seasonActive, onNodeTap, onSummitChoose, target = null, tile = null,
    onDrive, onRelease, stepMs = BALANCE.FIELD_ROAD_STEP_MS, insets, pickup = null, moment = null, actor = null, slash = null,
}: FieldRoadViewProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const heroRef = useRef<HTMLDivElement>(null);
    // 칸 위 · 아래에 덮여 그려지는 줄 — 세로 초점이 그 아래 · 위로 갈 곳과 말을 세운다
    const topRowRef = useRef<HTMLDivElement>(null);
    const hintRef = useRef<HTMLParagraphElement>(null);
    // 넓은 지도 화면에서 아래 아이콘 위에 서는 것(첫 걸음 안내 · 꼭대기 고르기)
    const floorRef = useRef<HTMLDivElement>(null);
    const wide = insets !== undefined;
    const coveredTop = insets?.top ?? 0;
    const coveredBottom = insets?.bottom ?? 0;
    const view = useMemo(
        () => getFieldNodeViewModel(player, field, layout, { canWalk: canWalk && Boolean(onNodeTap), seasonActive, hideMonsters: true }),
        [player, field, layout, canWalk, onNodeTap, seasonActive],
    );
    const blind = isBlindMap(player);
    const mapData = DB.MAPS[layout.loc];
    const biome = getFieldBiome(layout.loc, mapData, blind);
    // 숲 조각(설계서 L1) — 땅과 나무만 한 단계 가라앉혀 주인공 · 상자 · 제단 · 위험이 앞으로 나온다
    const toned = isGroundToned(player);
    // 지도 한 장의 하늘(날씨 · 시간대 빛, 원장 §209) — 지도 씨앗에서 고르고 시간대는 그 지역의 장을 따른다(전투 무대와 같은 함수). 표시만이다.
    const atmosphere = useMemo(() => getVisibleFieldRoadAtmosphere(player, layout, biome), [player, layout, biome]);
    const heroSrc = useMemo(() => getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0], [player]);
    const locationName = getVisibleLocationName(player, player.loc) ?? '';
    const chapter = blind ? null : getChapterOf(player.loc);
    const lostGuest = useMemo(() => getLostGuest(player, layout), [player, layout]);
    // 땅 그림은 칸 번호에만 걸어 둔다 — 플레이어가 바뀔 때마다 지도를 다시 칠하지 않는다
    const lostTile = lostGuest?.tile ?? null;
    const tilemap = useMemo(() => {
        const drawn = buildFieldRoadTilemap(road);
        return lostTile !== null && biome !== 'cave' ? clearStandingTile(road, drawn, lostTile) : drawn;
    }, [road, lostTile, biome]);
    const groundSolid = useMemo(() => {
        const solid = getSolidRoadTiles(road, tilemap);
        return lostTile !== null ? new Set([...solid, lostTile]) : solid;
    }, [road, tilemap, lostTile]);
    // 길가의 떠돌이(SHARED_WORLD_PLAN §4) — 표시만이다. 어두운 굴에는 부르지 않는다
    const wanderer = useMemo(() => (biome === 'cave' ? null : getRoadWanderer(player, layout, road, groundSolid)), [biome, player, layout, road, groundSolid]);
    // 사건의 배우 · 벤 적이 그 사람 위에 겹쳐 서지 않는다
    const solidTiles = useMemo(() => (wanderer ? new Set([...groundSolid, wanderer.tile]) : groundSolid), [groundSolid, wanderer]);
    // 그리는 지도 — 넓은 지도 화면은 위 · 아래로 숲을 이어 그린다. 걷는 칸 · 노드의 자리는 `tilemap` 그대로다
    const scene = useMemo(() => (wide ? extendRoadTilemap(tilemap) : tilemap), [wide, tilemap]);
    const sceneStyle = useMemo(() => (wide ? getWorldSkirtStyle(road.height) : undefined), [wide, road.height]);
    const isTall = useCallback((at: number) => tilemap.ground[roadTileToCell(road, at)] === 'tall', [tilemap, road]);
    const nodeTile = road.nodeTiles[field.pos];
    const standing = tile ?? nodeTile;
    // 굴의 어둠(LIVING_LOOP_SPEC §2) — 주인공 둘레와 켠 횃불 둘레만 보인다. 위치를 가린 회차는 굴을 그리지 않으므로 어둠도 없다
    const cave = biome === 'cave';
    const caveDarkRef = useRef<CaveDarkHandle>(null);
    const companion = getActiveCompanion(player);
    const companionRef = useRef<RoadCompanionHandle>(null);
    // 등불씨 볶음과 화염 길동무는 같은 밝기다 — 겹쳐도 더 넓어지지 않는다
    const caveSight = getActiveMeal(player) === 'lantern' || getCompanionRoadWork(player) === 'glow' ? BALANCE.FIELD_CAVE.LANTERN_SIGHT : BALANCE.FIELD_CAVE.HERO_SIGHT;
    const caveLights = useMemo(() => getCaveLights(road, field.visited), [road, field.visited]);
    // 흔들리는 풀숲(COMPANION_LOOP_SPEC §7.3) — 그 조우를 만나기 전까지만이다
    const spot = useMemo(() => (hasRustle(player, layout.loc) ? planRustle(layout, road) : null), [player, layout, road]);
    const rustle = spot && !field.visited.includes(spot.nodeId) ? spot : null;
    const nodes = useMemo(() => {
        if (!cave) return view.nodes;
        const lights = [...caveLights, getCaveHeroLightAt(road, standing, caveSight)];
        return view.nodes.map((node) => (isCaveTileSeen(road, lights, road.nodeTiles[node.id]) ? node : shadeFieldNode(node)));
    }, [cave, view, caveLights, road, standing, caveSight]);
    // 걷는 모습 — 주인공의 자리 · 발 · 화면이 한 시계로 움직인다
    const { hero, heroPoint, aim, panTo } = useFieldRoadMotion({
        scrollRef, heroRef, road, tile: standing, stepMs, isTall, onPaint: (at) => {
            caveDarkRef.current?.follow(at);
            companionRef.current?.follow(at);
        },
    });
    useMomentApproach({ scrollRef, heroRef, moment, timeScale: getCombatTimeScale(player) });
    const heroPos = tilePosition(road, hero.tile);
    // 마당의 고르기는 마당에 서 있는 동안만이다 — 걸어 내려가면 닫히고, 다시 밟으면 다시 뜬다
    const summitOpen = view.summit.open && getFieldTileNode(road, standing) === field.pos;
    // 넓은 지도 화면의 마당 — 카드 대신 위로 난 길로 걸어 나간다(`systems/fieldRoadExits.ts`)
    const walkOut = Boolean(road.exits);
    const atTop = walkOut && view.summit.open;

    // 그쪽으로 길이 없다 — 그쪽으로 살짝 부딪혔다 돌아온다
    const [bump, setBump] = useState<FieldWalkDirection | null>(null);
    useEffect(() => {
        if (!bump) return undefined;
        const timer = window.setTimeout(() => setBump(null), BALANCE.FIELD_ROAD_BUMP_MS);
        return () => window.clearTimeout(timer);
    }, [bump]);
    const { stickRef, show: showStick, hide: hideStick } = useFieldRoadStick();
    const walkMap = useMemo(() => ({ road, layout, visited: field.visited }), [road, layout, field.visited]);
    const { onPointerDown, isPointerClick, goal } = useFieldRoadInput({
        accepts: Boolean(onDrive) && !interrupted,
        // 걸어 나가는 출구가 있는 마당은 고르기 카드가 없다 — 누르던 걷기를 끊지 않는다
        choosing: summitOpen && !walkOut,
        map: walkMap,
        tile: standing,
        drive: onDrive ?? stay,
        release: onRelease ?? stay,
        pointAt: ({ x, y }) => {
            const track = trackRef.current?.getBoundingClientRect();
            const size = (track?.width ?? 0) / road.width;
            return track && size > 0 ? { x: (x - track.left) / size, y: (y - track.top) / size } : null;
        },
        heroPoint,
        stick: { show: showStick, hide: hideStick },
        letterKeys: isKeyboardShortcutsEnabled(player),
        choosingRoute,
        onBump: setBump,
    });

    /** 키보드 · 화면 읽기로 고른 출구까지 걷는다 — 손가락은 그 자리를 누른 것으로 이미 걷는다 */
    const walkToTile = (at: number) => onDrive?.(createTapDriver(() => walkMap, at, stay));

    // 상자 — 밟은(연) 상자는 열린 그림이다. 목록이 같으면 같은 객체를 써서 지도를 다시 칠하지 않는다
    const chestKey = nodes.filter((node) => node.kind === 'chest').map((node) => `${node.id}:${node.state === 'visited' || node.state === 'current' ? 1 : 0}`).join(',');
    const chests = useMemo<FieldRoadChestMark[]>(() => chestKey.split(',').filter(Boolean).map((entry) => {
        const [id, open] = entry.split(':');
        return { cell: scene.nodeCells[Number(id)], open: open === '1' };
    }), [chestKey, scene]);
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
    // 옆 화살표 · 휠로 굴려 본 곳은 주인공이 움직이거나 칸 크기가 바뀔 때까지 그대로다. 손가락은 지도를 굴리지 않는다(조이스틱이다).
    const nextKey = !summitOpen ? view.nodes.filter((node) => node.state === 'next').map((node) => node.id).join(',') : '';
    const nextIds = useMemo(() => nextKey.split(',').filter(Boolean).map(Number), [nextKey]);
    // 어둠 속의 갈 곳은 화살표로도 가리키지 않는다
    const seenNextKey = nodes.filter((node) => nextIds.includes(node.id) && !(cave && node.kind === 'fog')).map((node) => node.id).join(',');
    const seenNextIds = useMemo(() => seenNextKey.split(',').filter(Boolean).map(Number), [seenNextKey]);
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
        const centers = seenNextIds.map((id) => ((road.nodeTiles[id] % road.width) + 0.5) * size);
        const left = centers.some((x) => x - FIELD_ROAD_NODE_HALF_PX < box.scrollLeft - OFFSCREEN_TOLERANCE_PX);
        const right = centers.some((x) => x + FIELD_ROAD_NODE_HALF_PX > box.scrollLeft + box.clientWidth + OFFSCREEN_TOLERANCE_PX);
        setOffscreen((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    }, [road, seenNextIds]);
    useLayoutEffect(() => {
        const box = scrollRef.current;
        if (!box) return;
        const size = box.scrollWidth / road.width;
        if (!(size > 0)) return;
        // 덮는 줄은 배치 값(offset)으로 잰다 — 첫 걸음 안내의 등장 움직임(translateY)에 흔들리지 않는다. 굴리는 칸과 덮는 줄은 같은 지도 칸 안에 놓인다.
        const topRow = topRowRef.current;
        const hint = hintRef.current;
        const floor = floorRef.current;
        const topInset = topRow
            ? Math.max(FIELD_ROAD_FOCUS_EDGE_PX, topRow.offsetTop + topRow.offsetHeight - box.offsetTop + FIELD_ROAD_OVERLAY_GAP_PX)
            : coveredTop + FIELD_ROAD_FOCUS_EDGE_PX;
        const bottomInset = floor
            // 넓은 지도 화면 — 아래 아이콘과 그 위에 선 것 가운데 높은 쪽
            ? Math.max(coveredBottom, box.clientHeight - floor.offsetTop) + FIELD_ROAD_OVERLAY_GAP_PX
            : hint
            ? Math.max(FIELD_ROAD_FOCUS_EDGE_PX, box.offsetTop + box.clientHeight - hint.offsetTop + FIELD_ROAD_OVERLAY_GAP_PX)
            : FIELD_ROAD_FOCUS_EDGE_PX;
        // 다음 층 높이만큼 늘 비운다 — 다가갈수록 덜 비우면 걷는 동안 주인공이 화면 위로 떠올랐다가 노드에서 다시 가라앉는다
        // 갈림길을 고르는 동안은 갈 곳을 누를 수 없다 — 낮아진 칸에서 갈 곳을 비추느라 주인공을 자르지 않는다
        // 걸어 나가는 마당은 위로 난 길이 갈 곳이다
        const viewHeight = box.clientHeight;
        // 다음 층과 주인공을 다 담을 수 있으면 다음 층까지, 아니면(낮은 칸) 그 앞까지 비춘다
        const holdsNextRow = BALANCE.FIELD_ROAD_ROW_STRIDE * size + 2 * (FIELD_ROAD_NODE_HALF_PX + FIELD_ROAD_FOCUS_EDGE_PX) <= viewHeight;
        const ahead = holdsNextRow ? BALANCE.FIELD_ROAD_ROW_STRIDE : BALANCE.FIELD_ROAD_FOCUS_ROWS;
        const riseTiles = atTop ? road.height - 1 - Math.floor(nodeTile / road.width) : summitOpen ? 0 : ahead;
        const riseY = choosingRoute ? 0 : riseTiles * size;
        const viewTiles = box.clientWidth / size;
        const maxTop = wide
            ? getWorldRoadMaxTop({ mapRows: road.height, tilePx: size, viewHeight, clearance: bottomInset + FIELD_ROAD_NODE_HALF_PX })
            : Math.max(0, box.scrollHeight - viewHeight);
        // 넓은 지도 화면의 지도는 위쪽 숲만큼 내려서 시작한다
        const skirtY = wide ? WORLD_SKIRT_TOP_ROWS * size : 0;
        const focusX = getFieldRoadFocusX(road, nodeTile, nextIds, viewTiles, (FIELD_ROAD_NODE_HALF_PX + FIELD_ROAD_FOCUS_EDGE_PX) / size);
        const anchorX = (nodeTile % road.width) + 0.5;
        const newRoad = focusRoadRef.current !== road;
        focusRoadRef.current = road;
        const instant = instantScrollRef.current || newRoad;
        instantScrollRef.current = false;
        aim(({ x, y }) => ({
            left: getFieldRoadCameraX(road, focusX, anchorX, x, viewTiles) * size - box.clientWidth / 2,
            top: Math.min(maxTop, getFieldRoadFocusY({ viewHeight, heroY: skirtY + y * size, riseY, ratio: FOCUS_RATIO, topInset, bottomInset })),
        }), instant);
        measureOffscreen();
    }, [nodeTile, road, nextIds, summitOpen, atTop, choosingRoute, measureOffscreen, viewSizeKey, aim, wide, coveredTop, coveredBottom]);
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
        const centers = seenNextIds.map((id) => ((road.nodeTiles[id] % road.width) + 0.5) * size);
        const edge = side === 'left' ? Math.min(...centers) - size : Math.max(...centers) + size - box.clientWidth;
        panTo(Math.min(Math.max(0, edge), box.scrollWidth - box.clientWidth));
    };

    // 걸으며 벤 자리 — 벤 순간의 칸에 남는다(주인공은 계속 걷는다)
    const [slashSpot, setSlashSpot] = useState<{ key: string; tile: number; from: number } | null>(null);
    if (slash && slashSpot?.key !== slash.key) setSlashSpot({ key: slash.key, tile: getEventActorTile(road, standing, solidTiles), from: standing });
    const slashSide = slash && slashSpot ? getSlashSide(slashSpot.tile - slashSpot.from) : null;

    // 기도한 자리 — 묘비는 그 칸에 잠깐 더 서 있고, 주인공은 걷기 전까지 묘비를 향해 무릎을 꿇는다
    const prayer = pickup?.kind === 'prayer' ? pickup.serial : null;
    const [graveSpot, setGraveSpot] = useState<{ serial: number; tile: number; from: number } | null>(null);
    if (prayer !== null && graveSpot?.serial !== prayer) setGraveSpot({ serial: prayer, tile: getEventActorTile(road, standing, solidTiles), from: standing });
    const grave = prayer !== null && !actor ? graveSpot : null;
    const kneeling = grave !== null && !hero.walking && standing === grave.from;
    // 막힌 쪽으로 밀면 그쪽을, 기도하면 묘비 쪽을 돌아본다
    const heroFacing = bump ?? (kneeling ? getSlashSide(grave.tile - grave.from) : hero.facing);

    // 걷는 법은 입구에 서 있는 동안만 알린다 — 걷기 시작했거나 갈림길을 고르는 동안 남아 있으면 주인공을 덮는다
    const actorTile = getEventActorTile(road, standing, solidTiles);
    const showTapHint = Boolean(onNodeTap) && !interrupted && standing === nodeTile && field.visited.length <= 1 && !field.pending && !summitOpen;
    const greeting = wanderer && !interrupted && !actor && !hero.walking && !summitOpen && isBesideTile(road.width, wanderer.tile, hero.tile)
        ? getWandererLine(player, wanderer.id, 'road') : null;
    const encounterFlash = field.pending?.kind === 'encounter' || field.pending?.kind === 'mimic';
    // 마당 카드가 열리면 '…의 문 열기' 단추가 같은 말을 한다 — 긴 칩이 꼭대기에 선 주인공의 머리를 가렸다
    const doorBoss = !summitOpen && view.summit.door.state === 'open' ? view.summit.door.bossName : null;

    // 걷는 법 한 줄 · 꼭대기 마당의 고르기 — 지도 틀의 아래쪽, 넓은 지도 화면에서는 아래 아이콘 위다
    const notes = (
        <>
            {showTapHint && (
                <p ref={hintRef} data-testid="field-map-tap-hint" className="ae-field-map-news aether-type-meta font-readable">
                    {MSG.FIELD_ROAD_WALK_HINT}
                </p>
            )}
            {summitOpen && walkOut && <ClimbSummary lines={view.summit.climb} className="ae-card" />}
            {summitOpen && view.summit.exits.length > 0 && walkOut && (
                <p data-testid="field-summit-hint" className="ae-field-map-news aether-type-meta font-readable">{isTrialPlayer(player) ? MSG.WORLD_SUMMIT_TRIAL_HINT : MSG.WORLD_SUMMIT_HINT}</p>
            )}
            {summitOpen && !walkOut && <SummitCard summit={view.summit} onChoose={canWalk ? onSummitChoose : undefined} />}
        </>
    );

    return (
        <section
            data-testid="field-map"
            data-field-shape="road"
            data-field-pos={field.pos}
            data-field-target={target ?? undefined}
            data-field-tile={standing}
            data-field-goal={goal ?? undefined}
            data-field-chests={`${view.chestsOpened}/${view.chestsTotal}`}
            data-field-biome={biome}
            data-road-time={atmosphere.time}
            data-road-weather={atmosphere.weather}
            data-field-summit={summitOpen ? 'open' : undefined}
            aria-label={MSG.FIELD_STAGE_ARIA(locationName)}
            className={`ae-field-map ae-road-map relative h-full min-h-0 w-full overflow-hidden ${wide ? 'is-world' : 'rounded-ae-lg'}${cave ? ' is-cave' : ''}${encounterFlash ? ' is-encounter' : ''}`}
        >
            <div className="ae-node-map-backdrop" aria-hidden="true">
                <img data-testid="field-map-backdrop" data-biome-art={biome} src={FIELD_BIOME_ART[biome]} alt="" decoding="async" />
            </div>
            <div
                ref={scrollRef}
                data-testid="field-road-scroll"
                className="ae-node-map-scroll"
                onPointerDown={onPointerDown}
                onContextMenu={(event) => event.preventDefault()}
            >
                <div ref={trackRef} role="group" aria-label={MSG.FIELD_NODE_MAP_ARIA} className="ae-road-track" style={{ aspectRatio: `${road.width} / ${road.height}`, '--ae-road-cols': road.width, ...(wide ? { '--ae-world-skirt-top': WORLD_SKIRT_TOP_ROWS } : {}) } as CSSProperties}>
                    <RoadCanvas tilemap={scene} biome={biome} walkedKeys={walkedKeys} chests={chests} toned={toned} style={sceneStyle} />
                    {atmosphere.time !== 'day' && <div className="ae-road-light" aria-hidden="true" data-testid="field-road-light" style={sceneStyle} />}
                    <RoadPillarGlow tilemap={tilemap} width={road.width} height={road.height} doorOpen={walkOut && view.summit.door.state === 'open'} />
                    {lostGuest && <LostGuestFigure guest={lostGuest} torchNodeTile={cave ? road.nodeTiles[lostGuest.nodeId] : null} positionOf={(at) => tilePosition(road, at)} />}
                    {cave && <CaveTorches layer="stand" torches={road.torches ?? []} visited={field.visited} biome={biome} toned={toned} positionOf={(at) => tilePosition(road, at)} />}
                    {road.land && <RoadLand land={road.land} width={road.width} biome={biome} toned={toned} positionOf={(at) => tilePosition(road, at)} />}
                    {road.spurs && <RoadSpurs spurs={road.spurs} visited={field.visited} caches={field.caches ?? []} biome={biome} toned={toned} positionOf={(at) => tilePosition(road, at)} />}
                    {rustle && (
                        <span aria-hidden="true" data-testid="road-rustle" data-rustle-tile={rustle.tile} className="ae-road-rustle" style={tilePosition(road, rustle.tile)}>
                            <MarkLayer layer="grassBack" biome={biome} toned={toned} />
                            <MarkLayer layer="grassLow" biome={biome} toned={toned} />
                        </span>
                    )}
                    {nodes.map((node) => (
                        <RoadNode
                            key={node.id}
                            node={rustle?.nodeId === node.id && !(cave && node.kind === 'fog') ? { ...node, label: `${node.label}, ${RUSTLE_TEXT.ARIA}` } : node}
                            position={tilePosition(road, road.nodeTiles[node.id])}
                            biome={biome}
                            toned={toned}
                            target={node.id === target}
                            onSelect={onNodeTap}
                            isPointerClick={isPointerClick}
                        />
                    ))}
                    {walkOut && (
                        <RoadExits road={road} exits={view.summit.exits} positionOf={(at) => tilePosition(road, at)} open={atTop && canWalk} onSelect={walkToTile} isPointerClick={isPointerClick} />
                    )}
                    {cave && (
                        <>
                            <CaveDark ref={caveDarkRef} width={road.width} height={scene.height} skirtTop={wide ? WORLD_SKIRT_TOP_ROWS : 0} lights={caveLights} sight={caveSight} style={sceneStyle} />
                            <CaveTorches layer="fire" torches={road.torches ?? []} visited={field.visited} biome={biome} toned={toned} positionOf={(at) => tilePosition(road, at)} />
                        </>
                    )}
                    {goal !== null && <span key={goal} aria-hidden="true" data-testid="field-road-goal" className="ae-road-goal" style={tilePosition(road, goal)} />}
                    {/* 발먼지 — 떠나온 칸의 땅에 남는다(걸을 때마다 새로) */}
                    {hero.from !== hero.tile && (
                        <span key={`${hero.from}-${hero.tile}`} aria-hidden="true" className="ae-road-hero-dust" style={{ ...tilePosition(road, hero.from), '--ae-road-step-ms': `${stepMs}ms` } as CSSProperties} />
                    )}
                    {wanderer && (
                        <VisitorFigure kind="wanderer" name={WANDERERS[wanderer.id].name} figure={{ cell: WANDERERS[wanderer.id].cell }} talking={greeting !== null} testId="road-wanderer" style={tilePosition(road, wanderer.tile)} />
                    )}
                    {actor && <RoadEventActor actor={actor} biome={biome} ahead={actorTile === standing + road.width} style={tilePosition(road, actorTile)} />}
                    {grave && <RoadEventActor key={grave.serial} actor="gravestone" biome={biome} prayed ahead={grave.tile === grave.from + road.width} style={tilePosition(road, grave.tile)} />}
                    {slash && slashSpot && <RoadSlash key={slash.key} moment={slash} style={tilePosition(road, slashSpot.tile)} heroStyle={tilePosition(road, slashSpot.from)} side={slashSide ?? 'up'} />}
                    {companion && <RoadCompanion key={`${companion}:${layout.loc}:${layout.seed}`} ref={companionRef} road={road} tile={standing} name={companion} look={getCompanionLook(player, companion)} />}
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
                            className={`ae-road-hero is-facing-${heroFacing}${hero.walking ? ' is-walking' : ''}${kneeling ? ' is-praying' : bump ? ` is-bump-${bump}` : slashSide ? ` is-slash-${slashSide}` : ''}`}
                            style={{ left: heroPos.left, top: heroPos.top, '--ae-road-step-ms': `${stepMs}ms`, '--ae-road-bump-ms': `${BALANCE.FIELD_ROAD_BUMP_MS}ms` } as CSSProperties}
                        >
                            <span className="ae-road-hero-shadow" />
                            <RoadHero src={heroSrc} facing={heroFacing} />
                            {/* 베는 모습이 끝난 뒤에 줍는다 — 벤 숫자와 얻은 것이 같은 자리에 겹치지 않는다 */}
                            {pickup && !slash && <RoadPickup moment={pickup} />}
                            {moment !== null && moment.level !== null && <span key={moment.serial} aria-hidden="true" data-testid="world-level-burst" className="ae-road-burst" />}
                        </div>
                    )}
                    {wanderer && greeting && (
                        <WalkBubble
                            testId="road-wanderer-bubble" name={WANDERERS[wanderer.id].name} line={greeting} opensRight={wanderer.facing === 'right'}
                            left={tilePosition(road, wanderer.tile).left} top={`calc(${tilePosition(road, wanderer.tile).top} - ${WANDERER_BUBBLE_RISE_PX}px)`}
                        />
                    )}
                </div>
            </div>
            <p role="status" data-testid="road-wanderer-status" className="sr-only">{wanderer && greeting && `${WANDERERS[wanderer.id].name} · ${greeting}`}</p>
            {atmosphere.weather !== 'clear' && <div className="ae-road-weather" aria-hidden="true" data-testid="field-road-weather" />}
            <div className="ae-road-vignette" aria-hidden="true" data-testid="field-road-vignette" />
            <div ref={stickRef} aria-hidden="true" data-testid="field-road-stick" data-stick="off" className="ae-road-stick"><span className="ae-road-stick-knob" /></div>
            {(['left', 'right'] as const).map((side) => offscreen[side] && !choosingRoute && (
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
            {/* 넓은 지도 화면에서는 상자 · 문을 위 표시(WorldHudChips)가 보인다 */}
            {!wide && (
                <div ref={topRowRef} className="ae-field-map-top">
                    <div className="ae-field-map-chips flex min-w-0 flex-wrap items-center gap-1">
                        <Chip tone="ether" data-testid="field-map-chests">{MSG.FIELD_CHESTS_LEFT(view.chestsOpened, view.chestsTotal)}</Chip>
                        {doorBoss && <Chip tone="threat" data-testid="field-door-chip">{MSG.FIELD_DOOR_CHIP(doorBoss)}</Chip>}
                        <ClimbBlessingChip player={player} />
                        {chapter !== null && (
                            <Chip data-testid="field-stage-chapter" className="tabular-nums">{MSG.FIELD_STAGE_CHAPTER_CHIP(chapter)}</Chip>
                        )}
                    </div>
                </div>
            )}
            {/* 갈림길 시트가 올라와 있는 동안은 그 아래에 깔리므로 비운다 */}
            {wide ? <div ref={floorRef} className="ae-world-floor" style={{ '--ae-world-covered': `${coveredBottom}px` } as CSSProperties}>{!choosingRoute && notes}</div> : notes}
        </section>
    );
};

export default FieldRoadView;
