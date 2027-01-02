import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react';
import { useReducedMotion } from 'framer-motion';
import RoadCompanion, { type RoadCompanionHandle } from '../field/RoadCompanion';
import RoadHero from '../field/RoadHero';
import { useFieldRoadMotion, type HeroWalk } from '../field/useFieldRoadMotion';
import SceneWeather from '../ui/SceneWeather';
import { BALANCE } from '../../data/constants';
import { TOWN_WORLD_TEXT, type TownSpotId } from '../../data/townMaps';
import type { FieldWalkDirection } from '../../systems/fieldTileWalk';
import { getTownSpotAt, getTownSpotTile, getVisibleTownWorld, type TownWorld } from '../../systems/townWalk';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getCombatTimeScale, isKeyboardShortcutsEnabled } from '../../utils/playerSettings';
import { COMPANIONS } from '../../data/companions';
import { getActiveCompanion } from '../../systems/companion';
import { getCompanionLook } from '../../systems/companionGrowth';
import { getPlazaCompanions, getTownGuestsHere, getTownLine, findBesidePlace } from '../../utils/townPeople';
import { isBesideTile } from '../../systems/fieldTileWalk';
import { getTownVisitors, type PlazaGuestBook } from '../../utils/townVisitors';
import { getVisibleSky } from '../../utils/visibleSky';
import { WORLD_SKIRT_TOP_ROWS, getWorldSkirtStyle } from '../../utils/worldRoadScene';
import type { Player } from '../../types/index.js';
import type { WorldInsets } from '../world/useWorldInsets';
import { TownBubble, TownCanvas, TownDoors, TownCompanionFigure, TownGlows, TownGuestFigure, TownPersonFigure, TownVisitorBubble, TownVisitorFigure } from './TownWorldPieces';
import { getTownTilePosition } from './townPosition';
import RoadPickup from '../field/RoadPickup';
import { useMomentApproach } from '../field/useMomentApproach';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';
import type { MediumMoment } from '../../utils/momentScale';
import { useTownCamera } from './useTownCamera';
import type { PlazaRanker } from '../../utils/plazaRankers';
import { useTownInput } from './useTownInput';
import { isTownFacility, useTownVisits, type TownVisitHandlers } from './useTownVisits';
import { useTownWalk } from './useTownWalk';

/**
 * 걷는 마을(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.2) — 화면 전체가 마을이고, 건물이 곧 메뉴다. 걷기 · 조이스틱 · 주인공의 움직임은
 * 길 지도의 것 그대로다(`useFieldRoadInput` · `useFieldRoadMotion` · `RoadHero`).
 * - 건물을 누르면 문 앞까지 걸어가 닿은 순간 `onFacility`를 부른다. 이미 그 앞이면 곧바로 부른다. 열 수 없는 시설은 부르지 않고 그 사람이 이유를 말한다.
 * - 땅을 누르거나 밀어서 문 앞에 서면 `onNearChange`만 부른다 — 여는 것은 바깥의 상황 단추다.
 * - 남쪽 길 끝을 밟으면 `onLeave`를 부른다(어떻게 걸어왔든).
 * 시설의 규칙 · 액션은 부르는 쪽이 소유한다. 마을 안의 위치는 화면 상태다 — 세이브 · 리듀서 · 게임 난수와 무관하다.
 */

interface TownWorldViewProps extends TownVisitHandlers {
    player: Player;
    /** 시설 · 이동 고르기가 위에 열렸다 — 마을은 뒤에 남고 입력 · 초점을 받지 않는다 */
    inert?: boolean;
    /** 위 · 아래를 덮는 것의 높이(px, 안전 영역 포함 — `useWorldInsets`) — 주인공이 그 사이에 선다. 시설 시트가 열리면 시트의 높이를 넘긴다 */
    insets?: WorldInsets;
    /** 걸을 곳 — 없으면 지금 안전지대의 마을이다. 혼돈의 심연은 그 층의 방을 넘긴다(`systems/abyssRoom.ts`) */
    world?: TownWorld;
    /** 방금 주운 것 — 주인공 머리 위로 오른다 */
    pickup?: WorldPickupMoment | null;
    /** 지금 보일 순간(레벨 · 축복 · 유물) — 화면이 주인공에게 다가가고, 오른 레벨이면 그 자리에서 빛이 터진다 */
    moment?: MediumMoment | null;
    /** 처음 서는 자리 — 마을 화면이 내려갔다 돌아올 때 그 문 앞에 다시 선다. 없으면 입구 */
    startAt?: TownSpotId | null;
    /** 잃어버린 것이 남은 곳 — 돌문의 사람이 말한다 */
    graveLoc?: string | null;
    /** 광장의 길동무 곁에 섰다(떠나면 null) */
    onMeetCompanion?: (name: string | null) => void;
    /** 광장의 다른 플레이어 곁에 섰다(떠나면 null) */
    onMeetRanker?: (ranker: PlazaRanker | null) => void;
    /** 명예의 전당에서 읽은 것 — 광장에 다른 플레이어가 선다. 없으면 떠돌이만 선다 */
    guestBook?: PlazaGuestBook | null;
}

const NO_INSETS: WorldInsets = { top: 0, bottom: 0 };
// 마을에는 풀숲이 없다
const isTall = (): boolean => false;

const TownHero = ({ world, hero, bump, src, stepMs, heroRef, pickup, moment }: {
    world: TownWorld;
    hero: HeroWalk;
    bump: FieldWalkDirection | null;
    src: string;
    stepMs: number;
    heroRef: RefObject<HTMLDivElement | null>;
    pickup: WorldPickupMoment | null;
    moment: MediumMoment | null;
}) => {
    const facing = bump ?? hero.facing;
    const timing = { '--ae-road-step-ms': `${stepMs}ms`, '--ae-road-bump-ms': `${BALANCE.FIELD_ROAD_BUMP_MS}ms` };
    return (
        <>
            {hero.from !== hero.tile && (
                <span key={`${hero.from}-${hero.tile}`} aria-hidden="true" className="ae-road-hero-dust" style={{ ...getTownTilePosition(world, hero.from), ...timing } as CSSProperties} />
            )}
            <div
                ref={heroRef}
                aria-hidden="true"
                data-testid="town-world-hero"
                data-hero-walking={hero.walking ? 'true' : 'false'}
                className={`ae-road-hero is-facing-${facing}${hero.walking ? ' is-walking' : ''}${pickup?.kind === 'prayer' && !hero.walking ? ' is-praying' : bump ? ` is-bump-${bump}` : ''}`}
                style={{ ...getTownTilePosition(world, hero.tile), ...timing } as CSSProperties}
            >
                <span className="ae-road-hero-shadow" />
                <RoadHero src={src} facing={facing} />
                {pickup && <RoadPickup moment={pickup} />}
                {moment !== null && moment.level !== null && <span key={moment.serial} aria-hidden="true" data-testid="world-level-burst" className="ae-road-burst" />}
            </div>
        </>
    );
};

/** 걷기 · 문 앞 · 입력 · 화면을 잇는다 */
const useTownStreet = ({ world, player, inert = false, insets = NO_INSETS, startAt = null, moment = null, ...handlers }: TownWorldViewProps & { world: TownWorld }) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const heroRef = useRef<HTMLDivElement>(null);
    const companionRef = useRef<RoadCompanionHandle>(null);
    const timeScale = getCombatTimeScale(player);
    const stepMs = BALANCE.FIELD_ROAD_STEP_MS * timeScale;
    const { facilityStates } = handlers;
    const places = useMemo(
        () => world.places.filter(({ spot: { id } }) => !isTownFacility(id) || facilityStates[id] !== undefined),
        [world, facilityStates],
    );
    const start = (startAt ? getTownSpotTile(world, startAt) : null) ?? world.entrance;
    const walk = useTownWalk({ world, start, inert, stepMs, reducedMotion: useReducedMotion() === true });
    const { hero, heroPoint, aim } = useFieldRoadMotion({ scrollRef, heroRef, road: world.road, tile: walk.tile, stepMs, isTall, onPaint: (at) => companionRef.current?.follow(at) });
    // 그림이 다 걸은 뒤에 문 앞에 선 것이다 — 지나가는 동안 단추 · 말풍선이 깜박이지 않는다
    const standing = !hero.walking && hero.tile === walk.tile ? getTownSpotAt(world, walk.tile) : null;
    const near = standing === 'leave' || places.some(({ spot }) => spot.id === standing) ? standing : null;
    const visits = useTownVisits({ world, walk, near, inert, ...handlers });
    const input = useTownInput({ world, trackRef, walk, visits, places, heroPoint, inert, letterKeys: isKeyboardShortcutsEnabled(player) });
    useTownCamera({ scrollRef, world, insets, aim });
    useMomentApproach({ scrollRef, heroRef, moment, timeScale });
    return { ...input, scrollRef, trackRef, heroRef, companionRef, stepMs, places, tile: walk.tile, hero, near, heading: visits.heading, goTo: visits.goTo };
};

const TownStreet = (props: TownWorldViewProps & { world: TownWorld }) => {
    const { world, player, facilityStates, inert = false, pickup = null, moment = null, graveLoc = null, guestBook = null } = props;
    const { map, road } = world;
    const active = getActiveCompanion(player);
    const { scrollRef, trackRef, heroRef, companionRef, stickRef, stepMs, places, tile, hero, near, heading, goTo, goal: pressed, bump, onPress, isPointerClick } = useTownStreet(props);
    const sky = useMemo(() => getVisibleSky(player), [player]);
    const appearance = useMemo(() => deriveCharacterAppearance(player), [player]);
    const sceneStyle = useMemo(() => getWorldSkirtStyle(road.height), [road]);
    const goal = heading ? getTownSpotTile(world, heading) : pressed;
    const speaker = inert ? null : places.find(({ spot }) => spot.id === near) ?? null;
    const line = speaker && getTownLine(player, speaker.spot.id, isTownFacility(speaker.spot.id) ? facilityStates[speaker.spot.id] : undefined, graveLoc);
    // 데려온 사람 — 시설이 아니라 단추가 없다. 곁에 서면 말한다
    const guests = useMemo(() => getTownGuestsHere(player, world), [player, world]);
    // 광장에서 기다리는 길동무 — 곁에 서면 버릇을 보이고, 바깥이 고르는 단추를 세운다
    const waiting = useMemo(() => getPlazaCompanions(player, world), [player, world]);
    // 명예의 전당의 다른 플레이어와 떠돌이 — 곁에 서면 기록이나 한마디를 보인다
    const visitors = useMemo(() => getTownVisitors(player, world, guestBook), [player, world, guestBook]);
    const met = inert || speaker || hero.walking ? null : guests.find(({ tile: stand }) => isBesideTile(road.width, stand, hero.tile)) ?? null;
    // 광장에서는 가장 가까운 쪽이 말한다 — 같으면 길동무다
    const beside = inert || speaker || met || hero.walking ? null : findBesidePlace(road.width, [...waiting, ...visitors], hero.tile);
    const visitor = beside && 'kind' in beside ? beside : null;
    const greeted = beside && !('kind' in beside) ? beside : null;
    const greetedName = greeted?.name ?? null;
    const { onMeetCompanion, onMeetRanker } = props;
    const metRanker = visitor?.ranker ?? null;
    useEffect(() => {
        onMeetRanker?.(metRanker);
    }, [onMeetRanker, metRanker]);
    useEffect(() => {
        onMeetCompanion?.(greetedName);
    }, [onMeetCompanion, greetedName]);
    const said = line ?? met?.def.line ?? (greeted && COMPANIONS[greeted.name].habit) ?? (visitor && `${visitor.title} · ${visitor.line}`);
    return (
        <section
            data-testid="town-world"
            data-town-loc={map.loc}
            data-town-tile={tile}
            data-town-near={near ?? undefined}
            data-town-heading={heading ?? undefined}
            data-road-time={sky.time}
            data-road-weather={sky.weather}
            aria-label={TOWN_WORLD_TEXT.ARIA(map.loc)}
            inert={inert}
            className="ae-road-map is-world relative isolate h-full min-h-0 w-full overflow-hidden bg-ae-bg"
        >
            <div ref={scrollRef} data-testid="town-world-scroll" className="ae-node-map-scroll" onPointerDown={onPress} onContextMenu={(event) => event.preventDefault()}>
                <div ref={trackRef} className="ae-road-track" style={{ aspectRatio: `${road.width} / ${road.height}`, '--ae-road-cols': road.width, '--ae-world-skirt-top': WORLD_SKIRT_TOP_ROWS } as CSSProperties}>
                    <TownCanvas world={world} style={sceneStyle} />
                    {sky.time !== 'day' && <div className="ae-road-light" aria-hidden="true" style={sceneStyle} />}
                    <TownGlows world={world} />
                    <TownDoors
                        world={world}
                        places={places}
                        facilityStates={facilityStates}
                        active={heading ?? near}
                        talking={speaker && line ? speaker.spot.id : null}
                        onSelect={(id, event) => { if (!isPointerClick(event)) goTo(id); }}
                    />
                    {places.map((place) => <TownPersonFigure key={place.spot.id} world={world} place={place} />)}
                    {guests.map((guest) => <TownGuestFigure key={guest.id} world={world} guest={guest} />)}
                    {visitors.map((place) => <TownVisitorFigure key={place.key} world={world} place={place} talking={place === visitor} />)}
                    {waiting.map((place) => <TownCompanionFigure key={place.name} world={world} place={place} />)}
                    {active && <RoadCompanion key={active} ref={companionRef} road={road} tile={tile} name={active} look={getCompanionLook(player, active)} />}
                    {goal !== null && <span key={goal} aria-hidden="true" data-testid="town-world-goal" className="ae-road-goal" style={getTownTilePosition(world, goal)} />}
                    <TownHero world={world} hero={hero} bump={bump} src={getAvatarSpriteCandidates(appearance)[0]} stepMs={stepMs} heroRef={heroRef} pickup={pickup} moment={moment} />
                    {speaker && line && <TownBubble world={world} door={speaker.door} side={speaker.spot.person.side} name={speaker.spot.name} line={line} />}
                    {met && <TownBubble world={world} door={met.tile} side={met.def.side} name={met.def.homeName} line={met.def.line} />}
                    {greeted && <TownBubble world={world} door={greeted.tile} side={greeted.facing} name={greeted.name} line={COMPANIONS[greeted.name].habit} />}
                    {visitor && <TownVisitorBubble world={world} place={visitor} />}
                </div>
            </div>
            <p role="status" data-testid="town-world-status" className="sr-only">{said}</p>
            <SceneWeather weather={sky.weather} />
            <div className="ae-road-vignette" aria-hidden="true" />
            <div ref={stickRef} aria-hidden="true" data-testid="town-world-stick" data-stick="off" className="ae-road-stick"><span className="ae-road-stick-knob" /></div>
        </section>
    );
};

/** 걷는 마을이 없는 곳이면 아무것도 그리지 않는다 — 부르는 쪽이 `getVisibleTownWorld`로 먼저 고른다 */
const TownWorldView = (props: TownWorldViewProps) => {
    const world = props.world ?? getVisibleTownWorld(props.player);
    return world ? <TownStreet key={world.map.loc} {...props} world={world} /> : null;
};

export default TownWorldView;
