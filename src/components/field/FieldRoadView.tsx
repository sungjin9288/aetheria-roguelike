import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CloudFog, Flag, Flower2, Gem, Mountain, Shrub, TreePine } from 'lucide-react';
import Chip from '../ui/Chip';
import { SummitCard } from './NodeMapView';
import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import { FIELD_BIOME_ART, getFieldBiome } from '../../systems/fieldBiome';
import { getFieldRoadRoute, getFieldRoadShadowMonster } from '../../systems/fieldRoad';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName, isBlindMap } from '../../utils/challengeRules';
import { getChapterOf } from '../../utils/chapters';
import { getFieldNodeViewModel, type FieldNodeViewNode } from '../../utils/fieldNodeView';
import { getMonsterVisual } from '../../utils/monsterVisuals';
import { getCombatTimeScale } from '../../utils/playerSettings';
import { BALANCE } from '../../data/constants';
import type { FieldMapState, FieldSummitChoice } from '../../types/fieldMap';
import type { FieldNodeLayout } from '../../types/fieldNodeMap';
import type { FieldRoadLayout, FieldRoadTileKind } from '../../types/fieldRoad';
import type { Player } from '../../types/index.js';

/**
 * 2026-12 길 필드 시제품(소유자 결정 "C안 숲 시제품", docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 노드 지도를 숲길로 그린다.
 * 표시만 한다: 누를 수 있는 노드 · 걸음 · 마당의 고르기는 노드 지도와 같은 판정(`utils/fieldNodeView.ts`)과 같은 콜백이다.
 * 다른 것은 (1) 길 · 나무 · 풀숲 격자 (2) 조우 노드에 선 이 지역 몬스터의 그림자 (3) 다음 노드까지 오솔길을 한 칸씩 걷는 말이다.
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

// 말이 화면의 이 높이 비율에 오도록 굴린다(위로 오를 곳이 더 보이게 아래쪽). 마당 카드가 열리면 위쪽.
const FOCUS_RATIO = 0.62;
const FOCUS_RATIO_SUMMIT = 0.2;

const DECOR_ICON: Record<Exclude<FieldRoadTileKind, 'path'>, typeof TreePine> = {
    tree: TreePine,
    bush: Shrub,
    rock: Mountain,
    flowers: Flower2,
};

const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

/** 칸 중심의 자리(%) — 아래(입구)가 y = 0이므로 위에서부터 거꾸로 센다. */
const tilePosition = (road: FieldRoadLayout, index: number): { left: string; top: string; topRatio: number } => {
    const x = index % road.width;
    const y = Math.floor(index / road.width);
    const topRatio = (road.height - 1 - y + 0.5) / road.height;
    return { left: `${((x + 0.5) / road.width) * 100}%`, top: `${topRatio * 100}%`, topRatio };
};

const RoadNode = ({ node, road, shadowSrc, target, onTap }: {
    node: FieldNodeViewNode;
    road: FieldRoadLayout;
    shadowSrc: string | null;
    target: boolean;
    onTap?: (id: number) => void;
}) => {
    const clickable = Boolean(onTap) && node.tappable;
    const pos = tilePosition(road, road.nodeTiles[node.id]);
    const showShadow = node.kind === 'encounter' && node.state !== 'visited' && node.state !== 'current' && shadowSrc;
    let mark: ReactNode = null;
    if (showShadow) mark = <img src={shadowSrc} alt="" aria-hidden="true" className="ae-road-shadow" />;
    else if (node.kind === 'chest') mark = <Gem size={20} aria-hidden="true" />;
    else if (node.kind === 'fog') mark = <CloudFog size={20} aria-hidden="true" />;
    else if (node.kind === 'summit') mark = <Mountain size={22} aria-hidden="true" />;
    else if (node.kind === 'entrance') mark = <Flag size={18} aria-hidden="true" />;
    return (
        <button
            type="button"
            data-testid={`field-node-${node.id}`}
            data-node-id={node.id}
            data-node-kind={node.kind}
            data-node-state={node.state}
            data-node-target={target ? 'true' : undefined}
            aria-label={node.label}
            aria-current={node.state === 'current' ? 'location' : undefined}
            disabled={!clickable}
            onClick={clickable ? () => onTap?.(node.id) : undefined}
            className={`ae-road-node is-${node.kind} is-${node.state}${target ? ' is-target' : ''}`}
            style={{ left: pos.left, top: pos.top }}
        >
            {mark}
        </button>
    );
};

/** 말이 선 칸 — 다음 노드까지의 오솔길을 한 칸씩 걷는다(움직임 줄이기면 곧바로 도착한다). */
const useHeroTile = (road: FieldRoadLayout, pos: number, stepping: number | null, stepMs: number): number => {
    const [heroTile, setHeroTile] = useState(() => road.nodeTiles[pos]);
    const heroNodeRef = useRef(pos);
    useEffect(() => {
        const dest = stepping ?? pos;
        const from = heroNodeRef.current;
        heroNodeRef.current = dest;
        const route = from === dest ? [] : getFieldRoadRoute(road, from, dest);
        if (route.length < 2 || prefersReducedMotion()) {
            setHeroTile(road.nodeTiles[dest]);
            return undefined;
        }
        let index = 1;
        setHeroTile(route[index]);
        const timer = window.setInterval(() => {
            index += 1;
            if (index >= route.length) {
                window.clearInterval(timer);
                return;
            }
            setHeroTile(route[index]);
        }, stepMs);
        return () => window.clearInterval(timer);
    }, [road, pos, stepping, stepMs]);
    return heroTile;
};

const FieldRoadView = ({
    player, field, layout, road, canWalk, seasonActive, onNodeTap, onSummitChoose, target = null, stepping = null,
}: FieldRoadViewProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const view = useMemo(
        () => getFieldNodeViewModel(player, field, layout, { canWalk: canWalk && Boolean(onNodeTap), seasonActive }),
        [player, field, layout, canWalk, onNodeTap, seasonActive],
    );
    const blind = isBlindMap(player);
    const mapData = DB.MAPS[layout.loc];
    const biome = getFieldBiome(layout.loc, mapData, blind);
    const heroSrc = useMemo(() => getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0], [player]);
    const locationName = getVisibleLocationName(player, player.loc) ?? '';
    const chapter = blind ? null : getChapterOf(player.loc);
    const stepMs = BALANCE.FIELD_ROAD_STEP_MS * getCombatTimeScale(player);
    const heroTile = useHeroTile(road, field.pos, stepping, stepMs);
    const heroPos = tilePosition(road, heroTile);
    const summitOpen = view.summit.open;

    const shadows = useMemo(() => new Map(layout.nodes.map((node) => {
        const name = node.kind === 'encounter' ? getFieldRoadShadowMonster(layout, mapData, node.id) : null;
        return [node.id, name ? getMonsterVisual(name)?.src ?? null : null] as const;
    })), [layout, mapData]);

    // 지나온 오솔길 — 두 끝을 모두 밟은 연결의 칸
    const walkedTiles = useMemo(() => {
        const set = new Set<number>();
        view.edges.filter((edge) => edge.walked).forEach((edge) => getFieldRoadRoute(road, edge.from, edge.to).forEach((i) => set.add(i)));
        return set;
    }, [view.edges, road]);

    // 말이 움직이면 화면 아래쪽에 오도록 굴린다(처음은 곧바로). 손으로 굴려 본 위쪽은 말이 움직일 때까지 그대로다.
    const firstScrollRef = useRef(true);
    useEffect(() => {
        const box = scrollRef.current;
        if (!box) return;
        const ratio = summitOpen ? FOCUS_RATIO_SUMMIT : FOCUS_RATIO;
        const top = Math.max(0, heroPos.topRatio * box.scrollHeight - box.clientHeight * ratio);
        const instant = firstScrollRef.current || prefersReducedMotion();
        firstScrollRef.current = false;
        if (typeof box.scrollTo === 'function') box.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' });
        else box.scrollTop = top;
    }, [heroPos.topRatio, summitOpen]);

    const rows = useMemo(() => Array.from({ length: road.height }, (_, r) => road.height - 1 - r), [road.height]);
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
            data-field-summit={summitOpen ? 'open' : undefined}
            aria-label={MSG.FIELD_STAGE_ARIA(locationName)}
            className={`ae-field-map ae-road-map relative h-full min-h-0 w-full overflow-hidden rounded-ae-lg${encounterFlash ? ' is-encounter' : ''}`}
        >
            <div className="ae-node-map-backdrop" aria-hidden="true">
                <img data-testid="field-map-backdrop" data-biome-art={biome} src={FIELD_BIOME_ART[biome]} alt="" decoding="async" />
            </div>
            <div ref={scrollRef} data-testid="field-road-scroll" className="ae-node-map-scroll">
                <div role="group" aria-label={MSG.FIELD_NODE_MAP_ARIA} className="ae-road-track" style={{ gridTemplateColumns: `repeat(${road.width}, 1fr)` }}>
                    {rows.flatMap((y) => Array.from({ length: road.width }, (_, x) => {
                        const index = y * road.width + x;
                        const tile = road.tiles[index];
                        const Icon = tile.kind === 'path' ? null : DECOR_ICON[tile.kind];
                        const cls = tile.kind === 'path'
                            ? `ae-road-tile is-path${tile.grass ? ' is-grass' : ''}${walkedTiles.has(index) ? ' is-walked' : ''}`
                            : `ae-road-tile is-${tile.kind}`;
                        return (
                            <div key={index} aria-hidden="true" className={cls}>
                                {Icon && <Icon aria-hidden="true" />}
                            </div>
                        );
                    }))}
                    {view.nodes.map((node) => (
                        <RoadNode
                            key={node.id}
                            node={node}
                            road={road}
                            shadowSrc={shadows.get(node.id) ?? null}
                            target={node.id === target}
                            onTap={onNodeTap}
                        />
                    ))}
                    {heroSrc && (
                        <img
                            data-testid="field-road-hero"
                            data-hero-tile={heroTile}
                            src={heroSrc}
                            alt=""
                            aria-hidden="true"
                            width={40}
                            height={40}
                            className="ae-road-hero"
                            style={{ left: heroPos.left, top: heroPos.top, transitionDuration: `${stepMs}ms` }}
                        />
                    )}
                </div>
            </div>
            <div className="ae-field-map-top">
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                    <Chip tone="ether" data-testid="field-map-chests">{MSG.FIELD_CHESTS_LEFT(view.chestsOpened, view.chestsMax)}</Chip>
                    {doorBoss && <Chip tone="threat" data-testid="field-door-chip">{MSG.FIELD_DOOR_CHIP(doorBoss)}</Chip>}
                    {chapter !== null && (
                        <Chip data-testid="field-stage-chapter" className="font-fira tabular-nums">{MSG.FIELD_STAGE_CHAPTER_CHIP(chapter)}</Chip>
                    )}
                </div>
            </div>
            {showTapHint && (
                <p data-testid="field-map-tap-hint" className="ae-field-map-news aether-type-meta font-readable">
                    {MSG.FIELD_NODE_TAP_HINT}
                </p>
            )}
            {summitOpen && <SummitCard summit={view.summit} onChoose={canWalk ? onSummitChoose : undefined} />}
        </section>
    );
};

export default FieldRoadView;
