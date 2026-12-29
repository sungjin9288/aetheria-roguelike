import { useEffect, useMemo, useRef } from 'react';
import { CloudFog, DoorClosed, DoorOpen, Flag, Footprints, Gem, Landmark, LogOut, Mountain, PawPrint, RotateCcw, Swords } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import ClimbBlessingChip from './ClimbBlessingChip';
import ClimbSummary from './ClimbSummary';
import RoadPickup from './RoadPickup';
import RoadSlash from './RoadSlash';
import { OMEN_ICON } from './omenIcon';
import Chip from '../ui/Chip';
import { DB } from '../../data/db';
import { MSG } from '../../data/messages';
import { FIELD_BIOME_ART, getFieldBiome } from '../../systems/fieldBiome';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getStillSrc } from '../../utils/spriteArt';
import { getVisibleLocationName, isBlindMap } from '../../utils/challengeRules';
import { getChapterOf } from '../../utils/chapters';
import { getFieldNodeViewModel, type FieldNodeViewNode, type FieldNodeVisibleKind, type FieldSummitView } from '../../utils/fieldNodeView';
import { isTrialPlayer } from '../../utils/trialPlayer';
import type { SlashMoment } from '../../hooks/useCombatFeedbackBeats';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';
import type { FieldMapState, FieldSummitChoice } from '../../types/fieldMap';
import type { FieldNodeLayout } from '../../types/fieldNodeMap';
import type { Player } from '../../types/index.js';

/**
 * 노드 지도(2026-12, docs/design/overhaul-2026-12/NODE_MAP_RULES.md 작업 단위 4) — 아래 입구에서 위로 오르는 세로 지도.
 * 바이옴 배경 그림(오를수록 천천히 따라 오르는 시차) 위에 길(SVG)과 노드(누르는 단추)를 겹쳐 그린다. 표시만 한다 — 걸음 · 마당의 고르기는
 * 리듀서가 소유하고 판정은 `utils/fieldNodeView.ts`가 같은 함수로 읽는다. 노드 단추는 44px 이상이고 저마다 이름(층 · 종류 · 상태)을 단다.
 */

interface NodeMapViewProps {
    player: Player;
    field: FieldMapState;
    layout: FieldNodeLayout;
    /** 지금 노드를 누를 수 있다(대기 상태 · 처리할 일 없음 · 자동 진행 꺼짐 · 덮개 없음) */
    canWalk: boolean;
    seasonActive: boolean;
    /** 노드를 눌렀다 — 없으면 지도는 누를 수 없다 */
    onNodeTap?: (nodeId: number) => void;
    /** 꼭대기 마당의 고르기 — 없으면 카드의 단추가 꺼진다 */
    onSummitChoose?: (choice: FieldSummitChoice) => void;
    /** 지금 오르는 목표 노드 */
    target?: number | null;
    /** 방금 걸으며 벤 적(숲 조각) — 지금 노드 위에서 튀었다 사라진다 */
    slash?: SlashMoment | null;
    /** 그 싸움에서 주운 것(숲 조각) — 주인공 머리 위로 오른다 */
    pickup?: WorldPickupMoment | null;
}

// 층 간격 · 위아래 여백(px) — 노드 단추(52px)가 층마다 겹치지 않고, 위 덧씌움(칩)과 아래 마당 카드 자리를 남긴다.
const ROW_GAP_PX = 76;
const TRACK_PAD_TOP_PX = 56;
const TRACK_PAD_BOTTOM_PX = 48;
// 열(왼 · 가운데 · 오른쪽)의 가로 자리(%) — 390px 폭에서 열 간격 약 117px다(설계 §1 이유).
const COLUMN_X_PCT = [20, 50, 80] as const;
// 지금 자리를 화면의 이 높이 비율에 둔다(위로 오를 곳이 더 많이 보이게 아래쪽). 꼭대기 마당 카드는 지도 아래에 서고 지도 칸이 낮아지므로
//   꼭대기도 같은 쪽에 둔다 — 위쪽(0.2)에 두던 동안 낮아진 칸에서 꼭대기 노드가 위 가장자리에 반쯤 잘렸다.
const FOCUS_RATIO = 0.62;
const FOCUS_RATIO_SUMMIT = 0.62;
// 걸으며 벤 적은 지금 노드의 주인공 그림 위쪽에 선다
const SLASH_RISE_PX = 40;

const KIND_ICON: Record<FieldNodeVisibleKind, typeof Flag | null> = {
    entrance: Flag,
    encounter: Footprints,
    chest: Gem,
    path: null,
    wild: null,
    summit: Mountain,
    fog: CloudFog,
};

/** 숲 조각의 자리 — 제단은 돌기둥, 무리는 여럿의 발자국이다 */
const ROLE_ICON: Readonly<Record<NonNullable<FieldNodeViewNode['role']>, typeof Flag>> = { altar: Landmark, pack: PawPrint };

const nodeTop = (row: number, maxRow: number) => TRACK_PAD_TOP_PX + (maxRow - row) * ROW_GAP_PX;

const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const NodeButton = ({ node, top, target, onTap }: { node: FieldNodeViewNode; top: number; target: boolean; onTap?: (id: number) => void }) => {
    const Icon = node.role ? ROLE_ICON[node.role] : node.omen ? OMEN_ICON[node.omen] : KIND_ICON[node.kind];
    const clickable = Boolean(onTap) && node.tappable;
    return (
        <button
            type="button"
            data-testid={`field-node-${node.id}`}
            data-node-id={node.id}
            data-node-kind={node.kind}
            data-node-state={node.state}
            data-node-omen={node.omen ?? undefined}
            data-node-role={node.role ?? undefined}
            data-role-spent={node.role && node.roleSpent ? 'true' : undefined}
            data-node-target={target ? 'true' : undefined}
            aria-label={node.label}
            aria-current={node.state === 'current' ? 'location' : undefined}
            disabled={!clickable}
            onClick={clickable ? () => onTap?.(node.id) : undefined}
            className={`ae-node is-${node.kind} is-${node.state}${node.omen ? ` is-omen-${node.omen}` : ''}${node.role ? ` is-role-${node.role}` : ''}${target ? ' is-target' : ''}`}
            style={{ left: `${COLUMN_X_PCT[node.col]}%`, top }}
        >
            {Icon ? <Icon size={20} aria-hidden="true" /> : <span aria-hidden="true" className="ae-node-dot" />}
        </button>
    );
};

export const SummitCard = ({ summit, onChoose }: { summit: FieldSummitView; onChoose?: (choice: FieldSummitChoice) => void }) => (
    <div data-testid="field-summit-card" role="group" aria-label={MSG.FIELD_SUMMIT_TITLE} className="ae-card ae-node-summit">
        <p className="font-display text-[15px] font-bold leading-tight text-ae-ink">{MSG.FIELD_SUMMIT_TITLE}</p>
        <p className="aether-type-meta font-readable text-ae-ink-2">{MSG.FIELD_SUMMIT_DESC}</p>
        <ClimbSummary lines={summit.climb} />
        <div className="ae-node-summit-list">
            {summit.door.state === 'open' && (
                <ActionButton
                    data-testid="field-summit-door"
                    icon={<DoorOpen size={18} />}
                    label={MSG.FIELD_SUMMIT_DOOR_OPEN(summit.door.bossName)}
                    disabled={!onChoose}
                    onClick={() => onChoose?.({ kind: 'door' })}
                />
            )}
            {summit.door.state === 'closed' && (
                <ActionButton
                    data-testid="field-summit-door"
                    icon={<DoorClosed size={18} />}
                    label={MSG.FIELD_SUMMIT_DOOR_CLOSED(summit.door.bossName, summit.door.gaugePct)}
                    disabled
                />
            )}
            {summit.guardian && (
                <ActionButton
                    data-testid="field-summit-guardian"
                    icon={<Swords size={18} />}
                    label={MSG.SLICE_GUARDIAN_CHOICE}
                    sublabel={MSG.SLICE_GUARDIAN_CHOICE_HINT(summit.guardian)}
                    disabled={!onChoose}
                    onClick={() => onChoose?.({ kind: 'guardian' })}
                />
            )}
            {summit.exits.map((exit) => (
                <ActionButton
                    key={exit.to}
                    data-testid="field-summit-exit"
                    data-exit-to={exit.to}
                    icon={<LogOut size={18} />}
                    label={MSG.FIELD_SUMMIT_EXIT(exit.name)}
                    sublabel={exit.blockedText ?? undefined}
                    disabled={!onChoose || exit.blockedText !== null}
                    onClick={() => onChoose?.({ kind: 'exit', to: exit.to })}
                />
            ))}
            {summit.reclimb && (
                <ActionButton
                    data-testid="field-summit-reclimb"
                    icon={<RotateCcw size={18} />}
                    label={MSG.FIELD_SUMMIT_RECLIMB}
                    sublabel={MSG.FIELD_SUMMIT_RECLIMB_HINT}
                    disabled={!onChoose}
                    onClick={() => onChoose?.({ kind: 'reclimb' })}
                />
            )}
        </div>
    </div>
);

const NodeMapView = ({ player, field, layout, canWalk, seasonActive, onNodeTap, onSummitChoose, target = null, slash = null, pickup = null }: NodeMapViewProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const view = useMemo(
        () => getFieldNodeViewModel(player, field, layout, { canWalk: canWalk && Boolean(onNodeTap), seasonActive }),
        [player, field, layout, canWalk, onNodeTap, seasonActive],
    );
    const blind = isBlindMap(player);
    const mapData = DB.MAPS[layout.loc];
    const biome = getFieldBiome(layout.loc, mapData, blind);
    const backdropSrc = FIELD_BIOME_ART[biome];
    const portraitSrc = useMemo(() => getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0], [player]);
    const heroSrc = getStillSrc('hero', portraitSrc);
    const locationName = getVisibleLocationName(player, player.loc) ?? '';
    const chapter = blind || isTrialPlayer(player) ? null : getChapterOf(player.loc);

    const maxRow = view.rows + 1;
    const trackHeight = TRACK_PAD_TOP_PX + maxRow * ROW_GAP_PX + TRACK_PAD_BOTTOM_PX;
    const byId = useMemo(() => new Map(view.nodes.map((node) => [node.id, node])), [view.nodes]);
    const current = byId.get(field.pos);
    const currentRow = current?.row ?? 0;
    const summitOpen = view.summit.open;

    // 지금 자리가 바뀌면 그 노드가 화면 아래쪽에 오도록 굴린다(처음은 곧바로, 그 뒤는 부드럽게 — 움직임 줄이기 설정이면 곧바로).
    //   자리 · 마당이 바뀔 때만 굴린다 — 플레이어가 손으로 굴려 본 위쪽을 다른 상태 변화가 되돌리지 않는다.
    const firstScrollRef = useRef(true);
    useEffect(() => {
        const box = scrollRef.current;
        if (!box) return;
        const ratio = summitOpen ? FOCUS_RATIO_SUMMIT : FOCUS_RATIO;
        const top = Math.max(0, nodeTop(currentRow, maxRow) - box.clientHeight * ratio);
        const instant = firstScrollRef.current || prefersReducedMotion();
        firstScrollRef.current = false;
        if (typeof box.scrollTo === 'function') box.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' });
        else box.scrollTop = top;
    }, [field.pos, currentRow, maxRow, summitOpen]);

    // 시차: 굴린 위치(0 = 꼭대기, 1 = 입구)를 배경에 넘긴다 — 배경은 지도보다 덜 움직인다(CSS가 옮긴다, 움직임 줄이기면 멈춘다).
    const sectionRef = useRef<HTMLElement>(null);
    useEffect(() => {
        const box = scrollRef.current;
        const section = sectionRef.current;
        if (!box || !section) return undefined;
        let frame = 0;
        const update = () => {
            frame = 0;
            const max = box.scrollHeight - box.clientHeight;
            const progress = max > 0 ? Math.min(1, Math.max(0, box.scrollTop / max)) : 1;
            section.style.setProperty('--ae-node-parallax', progress.toFixed(4));
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        update();
        box.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            box.removeEventListener('scroll', onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, [trackHeight]);

    const showTapHint = Boolean(onNodeTap) && field.visited.length <= 1 && !field.pending && !summitOpen;
    const encounterFlash = field.pending?.kind === 'encounter' || field.pending?.kind === 'mimic';
    // 마당 카드가 열리면 '…의 문 열기' 단추가 같은 말을 한다
    const doorBoss = !summitOpen && view.summit.door.state === 'open' ? view.summit.door.bossName : null;

    return (
        <section
            ref={sectionRef}
            data-testid="field-map"
            data-field-shape="node"
            data-field-pos={field.pos}
            data-field-target={target ?? undefined}
            data-field-chests={`${view.chestsOpened}/${view.chestsMax}`}
            data-field-biome={biome}
            data-field-summit={summitOpen ? 'open' : undefined}
            aria-label={MSG.FIELD_STAGE_ARIA(locationName)}
            className={`ae-field-map ae-node-map relative h-full min-h-0 w-full overflow-hidden rounded-ae-lg${encounterFlash ? ' is-encounter' : ''}`}
        >
            <div className="ae-node-map-backdrop" aria-hidden="true">
                <img data-testid="field-map-backdrop" data-biome-art={biome} src={backdropSrc} alt="" decoding="async" />
            </div>
            <div ref={scrollRef} data-testid="field-node-scroll" className="ae-node-map-scroll">
                <div role="group" aria-label={MSG.FIELD_NODE_MAP_ARIA} className="ae-node-map-track" style={{ height: trackHeight }}>
                    <svg
                        aria-hidden="true"
                        className="ae-node-map-paths"
                        viewBox={`0 0 100 ${trackHeight}`}
                        preserveAspectRatio="none"
                    >
                        {view.edges.map((edge) => {
                            const from = byId.get(edge.from);
                            const to = byId.get(edge.to);
                            if (!from || !to) return null;
                            return (
                                <line
                                    key={`${edge.from}-${edge.to}`}
                                    x1={COLUMN_X_PCT[from.col]}
                                    y1={nodeTop(from.row, maxRow)}
                                    x2={COLUMN_X_PCT[to.col]}
                                    y2={nodeTop(to.row, maxRow)}
                                    vectorEffect="non-scaling-stroke"
                                    className={`ae-node-path${edge.walked ? ' is-walked' : ''}`}
                                />
                            );
                        })}
                    </svg>
                    {view.nodes.map((node) => (
                        <NodeButton key={node.id} node={node} top={nodeTop(node.row, maxRow)} target={node.id === target} onTap={onNodeTap} />
                    ))}
                    {current && heroSrc && (
                        <img
                            data-testid="field-node-hero"
                            src={heroSrc}
                            alt=""
                            aria-hidden="true"
                            width={44}
                            height={44}
                            className="ae-node-hero"
                            style={{ left: `${COLUMN_X_PCT[current.col]}%`, top: nodeTop(current.row, maxRow) }}
                        />
                    )}
                    {pickup && !slash && current && (
                        <span className="ae-node-pickup" style={{ left: `${COLUMN_X_PCT[current.col]}%`, top: nodeTop(current.row, maxRow) }}><RoadPickup moment={pickup} /></span>
                    )}
                    {slash && current && <RoadSlash key={slash.key} moment={slash} style={{ left: `${COLUMN_X_PCT[current.col]}%`, top: nodeTop(current.row, maxRow) - SLASH_RISE_PX }} heroStyle={{ left: `${COLUMN_X_PCT[current.col]}%`, top: nodeTop(current.row, maxRow) }} />}
                </div>
            </div>
            <div className="ae-field-map-top">
                <div className="ae-field-map-chips flex min-w-0 flex-wrap items-center gap-1">
                    <Chip tone="ether" data-testid="field-map-chests">{MSG.FIELD_CHESTS_LEFT(view.chestsOpened, view.chestsMax)}</Chip>
                    {doorBoss && <Chip tone="threat" data-testid="field-door-chip">{MSG.FIELD_DOOR_CHIP(doorBoss)}</Chip>}
                    <ClimbBlessingChip player={player} />
                    {chapter !== null && (
                        <Chip data-testid="field-stage-chapter" className="tabular-nums">{MSG.FIELD_STAGE_CHAPTER_CHIP(chapter)}</Chip>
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

export default NodeMapView;
