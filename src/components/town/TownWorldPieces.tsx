import { useLayoutEffect, useMemo, useRef, type CSSProperties, type MouseEvent } from 'react';
import PixelIcon from '../ui/PixelIcon';
import CompanionFigure from '../field/CompanionFigure';
import { SheetFigure } from '../field/RoadHero';
import VisitorFigure from '../field/VisitorFigure';
import WalkBubble from '../field/WalkBubble';
import { MSG } from '../../data/messages';
import { TOWN_WORLD_TEXT, type TownLook, type TownPerson, type TownSpotId } from '../../data/townMaps';
import { getRoadTilePoint } from '../../systems/fieldRoadMotion';
import type { TownPlace, TownRect, TownWorld } from '../../systems/townWalk';
import type { TownFacilityState, TownFacilityStates, TownCompanionPlace, TownGuestPlace } from '../../utils/townPeople';
import type { TownVisitorPlace } from '../../utils/townVisitors';
import { getSpriteSheet } from '../../utils/spriteArt';
import { paintTown } from '../../utils/townScene';
import { getTownPosition, getTownTilePosition } from './townPosition';
import { isTownFacility } from './useTownVisits';

/**
 * 걷는 마을의 조각(2026-12, ONE_WORLD_PLAN.md §4.2) — 그림 한 장(캔버스) · 건물 단추와 이름표 · 마을 사람 · 말풍선. 자리는 모두 마을에 대한 %라 칸이
 * 커지는 넓은 화면에서도 그림과 함께 간다. 판정은 하지 않는다.
 */

// 마을 사람은 문 옆으로 비켜, 길 한가운데보다 한 발 뒤(건물 쪽)에 선다 — 걸어오는 주인공은 그 앞을 지나간다
const PERSON_ASIDE_PX = 38;
const PERSON_BACK_PX = 10;
// 말풍선은 머리 위에서 뜨고, 마을 가운데 쪽으로 넓어진다 — 화면 밖으로 나가지 않는다
const BUBBLE_RISE_PX = 66;
// 다른 모험가는 한 발 물러서지 않고 칸 한가운데에 선다
const VISITOR_BUBBLE_RISE_PX = 54;

/** 마을 한 장 — 바뀌는 것이 없어 한 번만 칠한다. 화면에 나오기 전에 칠한다(나온 뒤에 칠하면 뒤의 어두운 바탕이 번쩍인다) */
export const TownCanvas = ({ world, style }: { world: TownWorld; style: CSSProperties }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pixels = useMemo(() => paintTown(world), [world]);
    useLayoutEffect(() => {
        canvasRef.current?.getContext('2d')?.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    }, [pixels]);
    return <canvas ref={canvasRef} aria-hidden="true" data-testid="town-world-scene" className="ae-road-scene" style={style} width={pixels.width} height={pixels.height} />;
};

/** 스스로 빛나는 것 — 에테르 거울(돌기둥)의 룬과 돌문. 칸 단위로 발자국 위 끝에서 빛의 한가운데까지 */
const GLOW_ROWS: Readonly<Partial<Record<TownLook, number>>> = { pillar: 0.05, gate: 1.1 };

/** 제국 돌의 숨 쉬는 청록 빛 — 길 지도 입구의 돌기둥(`field/RoadPillarGlow.tsx`)과 같은 층이다(시간대 빛 위 · 사람 아래) */
export const TownGlows = ({ world }: { world: TownWorld }) => (
    <>
        {world.places.map(({ spot: { id, look }, footprint: { col, row, w } }) => {
            const rows = GLOW_ROWS[look];
            return rows === undefined ? null : <span key={id} aria-hidden="true" className="ae-road-pillar-glow" style={getTownPosition(world, col + w / 2, row + rows)} />;
        })}
    </>
);

interface TownDoorButtonProps {
    world: TownWorld;
    id: TownSpotId;
    /** 눌리는 자리 — 건물 발자국에 지붕 · 이름표가 솟은 만큼(칸)을 더한다 */
    rect: TownRect;
    rise: number;
    name: string;
    state?: TownFacilityState;
    /** 지금 그 앞에 섰거나 그리로 걷는다 */
    active: boolean;
    talking?: boolean;
    onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
}

const getActionName = (id: TownSpotId): string => {
    if (isTownFacility(id)) return MSG.TOWN_FACILITY_LABELS[id];
    return id === 'story' ? TOWN_WORLD_TEXT.STORY_ACTION : TOWN_WORLD_TEXT.LEAVE_ACTION;
};

const getPlateTone = (active: boolean, locked: boolean): string => {
    if (active) return 'ae-stone-tablet is-lit text-ae-ether-hi';
    return `ae-stone-tag ${locked ? 'text-ae-ink-3' : 'text-ae-ink'}`;
};

/** 건물 하나의 단추와 이름표 — 손가락은 땅과 같은 걷기로 받고(`useTownInput`), 이 단추의 클릭은 키보드 · 화면 읽기의 것이다 */
const TownDoorButton = ({ world, id, rect, rise, name, state, active, talking = false, onSelect }: TownDoorButtonProps) => {
    const { road: { width, height } } = world;
    const locked = state?.available === false;
    const badge = state?.badge ?? 0;
    return (
        <button
            type="button"
            data-testid={`town-door-${id}`}
            data-town-available={locked ? 'false' : 'true'}
            data-town-active={active ? 'true' : undefined}
            aria-label={TOWN_WORLD_TEXT.SPOT_ARIA(name, getActionName(id), badge, locked ? state?.reason ?? null : null)}
            onClick={onSelect}
            className="absolute z-[1] flex min-h-11 min-w-11 items-start justify-center rounded-ae-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-ae-ether-hi"
            style={{
                ...getTownPosition(world, rect.col, rect.row - rise),
                width: `${(rect.w / width) * 100}%`,
                height: `${((rect.h + rise) / height) * 100}%`,
            }}
        >
            <span aria-hidden="true" className={`flex shrink-0 items-center gap-1 whitespace-nowrap px-2 text-[12px] font-semibold leading-5 ${getPlateTone(active, locked)} ${talking ? 'invisible' : ''}`.trim()}>
                {locked && <PixelIcon name="lockSmall" />}
                {name}
                {id === 'leave' && <PixelIcon name="downSmall" />}
                {badge > 0 && <span data-testid={`town-badge-${id}`} className="min-w-4 rounded-ae-sm bg-ae-ether-hi px-1 text-center text-[11px] leading-4 tabular-nums text-ae-void">{badge}</span>}
            </span>
        </button>
    );
};

interface TownDoorsProps {
    world: TownWorld;
    places: readonly TownPlace[];
    facilityStates: TownFacilityStates;
    active: TownSpotId | null;
    /** 그 사람이 말하는 자리 — 말풍선이 이름까지 말하므로 이름표를 비운다(둘이 겹쳤다) */
    talking?: TownSpotId | null;
    onSelect: (id: TownSpotId, event: MouseEvent<HTMLButtonElement>) => void;
}

/** 마을의 단추 전부 — 열린 시설 · 돌문 · 남쪽 길 */
export const TownDoors = ({ world, places, facilityStates, active, talking = null, onSelect }: TownDoorsProps) => {
    const { map } = world;
    return (
        <>
            {places.map(({ spot, footprint }) => (
                <TownDoorButton
                    key={spot.id}
                    world={world}
                    id={spot.id}
                    rect={footprint}
                    rise={spot.rise}
                    name={spot.name}
                    state={isTownFacility(spot.id) ? facilityStates[spot.id] : undefined}
                    active={active === spot.id}
                    talking={talking === spot.id}
                    onSelect={(event) => onSelect(spot.id, event)}
                />
            ))}
            <TownDoorButton
                world={world}
                id="leave"
                rect={{ col: map.exit[0], row: map.exit[1], w: 1, h: 1 }}
                rise={map.exitRise ?? 0}
                name={map.exitName}
                active={active === 'leave'}
                // 심연의 계단은 그림이 곧 이름이다 — 방의 맨 위라 이름표가 위 표시에 걸친다(읽기 이름은 그대로)
                talking={map.exitRise !== undefined}
                onSelect={(event) => onSelect('leave', event)}
            />
        </>
    );
};

/** 문 앞 칸에서 사람이 선 자리의 가로 */
const getPersonLeft = (left: string, side: TownPerson['side']): string => `calc(${left} ${side === 'left' ? '-' : '+'} ${PERSON_ASIDE_PX}px)`;

/** 마을 사람 — 주인공의 걷기 시트와 같은 화소 · 같은 키로 서서 숨을 쉰다 */
export const TownPersonFigure = ({ world, place }: { world: TownWorld; place: TownPlace }) => {
    const { person, id } = place.spot;
    const { left, top } = getTownTilePosition(world, place.door);
    return (
        <div
            aria-hidden="true"
            data-testid={`town-person-${id}`}
            className="ae-road-hero is-facing-down"
            style={{ left: getPersonLeft(left, person.side), top: `calc(${top} - ${PERSON_BACK_PX}px)` }}
        >
            <span className="ae-road-hero-shadow" />
            <SheetFigure sheet={getSpriteSheet('town', person.sheet)} cell={person.cell} />
        </div>
    );
};

/** 데려온 사람(LIVING_LOOP_SPEC §3) — 마을 사람과 같은 모습으로 자기 자리에 선다 */
export const TownGuestFigure = ({ world, guest: { id, def, tile } }: { world: TownWorld; guest: TownGuestPlace }) => {
    const { left, top } = getTownTilePosition(world, tile);
    return (
        <div aria-hidden="true" data-testid={`town-guest-${id}`} className="ae-road-hero is-facing-down" style={{ left: getPersonLeft(left, def.side), top: `calc(${top} - ${PERSON_BACK_PX}px)` }}>
            <span className="ae-road-hero-shadow" />
            <SheetFigure sheet={getSpriteSheet('town', def.sheet)} cell={def.cell} />
        </div>
    );
};

/** 광장에서 기다리는 길동무(COMPANION_LOOP_SPEC §4) */
export const TownCompanionFigure = ({ world, place: { name, look, tile, facing } }: { world: TownWorld; place: TownCompanionPlace }) => (
    <div aria-hidden="true" data-testid="town-companion-figure" data-companion={name} data-companion-scale={look.scale} data-companion-facing={facing} className="ae-road-companion is-waiting" style={getTownTilePosition(world, tile)}>
        <CompanionFigure name={name} look={look} />
    </div>
);

/** 광장의 다른 모험가(SHARED_WORLD_PLAN §4) — 명예의 전당의 플레이어와 떠돌이 */
export const TownVisitorFigure = ({ world, place: { kind, name, figure, tile }, talking }: { world: TownWorld; place: TownVisitorPlace; talking: boolean }) => (
    <VisitorFigure kind={kind} name={name} figure={figure} talking={talking} testId="town-visitor" style={getTownTilePosition(world, tile)} />
);

const opensRightAt = (world: TownWorld, tile: number): boolean => getRoadTilePoint(world.road, tile).x < world.road.width / 2;

/** 다른 모험가의 말풍선 — 문 옆으로 비켜서지 않으므로 선 칸 바로 위다 */
export const TownVisitorBubble = ({ world, place: { tile, title, line } }: { world: TownWorld; place: TownVisitorPlace }) => {
    const { left, top } = getTownTilePosition(world, tile);
    return <WalkBubble testId="town-bubble" left={left} top={`calc(${top} - ${VISITOR_BUBBLE_RISE_PX}px)`} opensRight={opensRightAt(world, tile)} name={title} line={line} />;
};

/** 문 앞에 섰을 때 그 사람의 한 줄 — 화면 읽기는 늘 있는 알림 줄(`TownWorldView`)이 읽는다 */
export const TownBubble = ({ world, door, side, name, line }: { world: TownWorld; door: number; side: TownPerson['side']; name: string; line: string }) => {
    const { left, top } = getTownTilePosition(world, door);
    return (
        <WalkBubble testId="town-bubble" left={getPersonLeft(left, side)} top={`calc(${top} - ${BUBBLE_RISE_PX}px)`} opensRight={opensRightAt(world, door)} name={name} line={line} />
    );
};
