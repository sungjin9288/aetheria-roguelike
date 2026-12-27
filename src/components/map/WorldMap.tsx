import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Check, LockKeyhole, ScrollText, Skull, Star, type LucideIcon } from 'lucide-react';
import { MSG } from '../../data/messages';
import { getLocationVisual } from '../../utils/locationVisuals';
import { WORLD_MAP_HEIGHT_PX, WORLD_MAP_ROADS, getWorldMapPoint } from '../../utils/worldMapView';

export interface WorldMapPlace {
    name: string;
    level: string;
    state: 'unexplored' | 'exploring' | 'completed';
    /** 지금 서 있는 곳 */
    current: boolean;
    /** 지금 자리에서 바로 이어진 곳 — 들어갈 수 있으면 'open', 아니면 'locked' */
    exit: 'open' | 'locked' | null;
    mission: boolean;
    grave: boolean;
    daily: boolean;
}

interface WorldMapProps {
    places: readonly WorldMapPlace[];
    selectedName: string;
    /** 지금 자리에 선 주인공의 그림 */
    heroSrc: string | null;
    onSelect: (name: string) => void;
    /** 고른 지역의 이름 · 이동 단추 — 지도 틀 아래쪽에 붙어 누른 자리에서 바로 보인다 */
    footer: ReactNode;
}

const getMarks = (place: WorldMapPlace): readonly { key: string; Icon: LucideIcon; label: string }[] => [
    ...(place.mission ? [{ key: 'mission', Icon: ScrollText, label: MSG.WORLD_MAP_MARK_MISSION }] : []),
    ...(place.daily ? [{ key: 'daily', Icon: Star, label: MSG.WORLD_MAP_MARK_DAILY }] : []),
    ...(place.grave ? [{ key: 'grave', Icon: Skull, label: MSG.WORLD_MAP_MARK_GRAVE }] : []),
];

/**
 * 세계 지도(2026-12, ONE_WORLD_PLAN §4.6) — 지역 목록 대신 길로 이어진 땅이다. 지금 자리에 주인공이 서 있고, 걸어갈 수 있는 이웃은 밝은 길로 이어진다.
 * 누르면 고를 뿐이다: 고른 곳의 이름 · 이동 단추는 지도 틀 아래(`footer`)에 붙고, 자세한 것은 상세 카드(`MapNavigator`)가 맡는다. 길 잃은 여행에서는 그리지 않는다.
 */
const WorldMap = ({ places, selectedName, heroSrc, onSelect, footer }: WorldMapProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const currentName = places.find(({ current }) => current)?.name ?? null;
    useLayoutEffect(() => {
        const box = scrollRef.current;
        const at = currentName ? getWorldMapPoint(currentName) : null;
        if (box && at) box.scrollTop = at.y - box.clientHeight / 2;
    }, [currentName]);
    const open = new Set(places.filter(({ exit }) => exit === 'open').map(({ name }) => name));

    return (
        <div data-testid="world-region-map" role="group" aria-label={MSG.WORLD_MAP_ARIA} className="ae-world-atlas">
            <div ref={scrollRef} className="ae-world-atlas-scroll">
                <div className="ae-world-atlas-track" style={{ height: WORLD_MAP_HEIGHT_PX }}>
                    <svg aria-hidden="true" className="ae-world-atlas-roads">
                        {WORLD_MAP_ROADS.map(({ from, to }) => {
                            const [a, b] = [getWorldMapPoint(from), getWorldMapPoint(to)];
                            if (!a || !b) return null;
                            const lit = (from === currentName && open.has(to)) || (to === currentName && open.has(from));
                            return <line key={`${from}|${to}`} data-road-open={lit ? 'true' : undefined} x1={`${a.x}%`} y1={a.y} x2={`${b.x}%`} y2={b.y} />;
                        })}
                    </svg>
                    {places.map((place) => {
                        const at = getWorldMapPoint(place.name);
                        if (!at) return null;
                        const visual = getLocationVisual(place.name);
                        const marks = getMarks(place);
                        const status = place.current ? MSG.WORLD_MAP_HERE : place.exit === 'open' ? MSG.WORLD_MAP_OPEN : place.exit === 'locked' ? MSG.WORLD_MAP_LOCKED : null;
                        return (
                            <button
                                key={place.name}
                                type="button"
                                data-testid="map-row"
                                data-place={place.name}
                                data-place-state={place.state}
                                data-place-exit={place.exit ?? undefined}
                                data-active={selectedName === place.name ? 'true' : 'false'}
                                aria-pressed={selectedName === place.name}
                                aria-current={place.current ? 'location' : undefined}
                                aria-label={[place.name, place.level, status, ...marks.map(({ label }) => label)].filter(Boolean).join(' · ')}
                                onClick={() => onSelect(place.name)}
                                className="ae-world-place"
                                style={{ left: `${at.x}%`, top: at.y }}
                            >
                                <span className="ae-world-place-art" aria-hidden="true">
                                    {visual && <img src={visual.src} alt="" draggable={false} />}
                                    {place.current && heroSrc && <img src={heroSrc} alt="" draggable={false} data-testid="world-region-hero" className="ae-world-place-hero" />}
                                    {place.exit === 'locked' && <LockKeyhole size={14} className="ae-world-place-lock" />}
                                    {place.state === 'completed' && !place.current && <Check size={12} className="ae-world-place-done" />}
                                    {marks.length > 0 && <span className="ae-world-place-marks">{marks.map(({ key, Icon }) => <Icon key={key} size={12} />)}</span>}
                                </span>
                                <span className="ae-world-place-name font-readable">{place.name}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
            <div className="ae-world-atlas-foot">{footer}</div>
        </div>
    );
};

export default WorldMap;
