import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FACES_TEXT } from '../../data/companionLife';
import { MSG } from '../../data/messages';
import { WORLD_MAP_HEIGHT_PX, getWorldMapPoint } from '../../utils/worldMapView';
import PixelIcon from '../ui/PixelIcon';
import type { PixelIconName } from '../ui/pixelIconMaps';
import WorldMapGround from './WorldMapGround';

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
    /** 그 지역에 사는 종을 모두 만났다(COMPANION_LOOP_SPEC §7.1) */
    faces: boolean;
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

const getMarks = (place: WorldMapPlace): readonly { icon: PixelIconName; label: string }[] => [
    ...(place.mission ? [{ icon: 'scroll' as const, label: MSG.WORLD_MAP_MARK_MISSION }] : []),
    ...(place.daily ? [{ icon: 'star' as const, label: MSG.WORLD_MAP_MARK_DAILY }] : []),
    ...(place.grave ? [{ icon: 'skull' as const, label: MSG.WORLD_MAP_MARK_GRAVE }] : []),
    ...(place.faces ? [{ icon: 'paw' as const, label: FACES_TEXT.ALL_MET }] : []),
];

const getStatus = (place: WorldMapPlace): string | null => {
    if (place.current) return MSG.WORLD_MAP_HERE;
    if (place.exit === null) return null;
    return place.exit === 'open' ? MSG.WORLD_MAP_OPEN : MSG.WORLD_MAP_LOCKED;
};

/** 한 지역 — 표지는 땅 그림에 있고, 여기는 누르는 자리 · 주인공 · 표식 · 이름이다 */
const Place = ({ place, selected, heroSrc, onSelect }: { place: WorldMapPlace; selected: boolean; heroSrc: string | null; onSelect: (name: string) => void }) => {
    const at = getWorldMapPoint(place.name);
    if (!at) return null;
    const marks = getMarks(place);
    return (
        <button
            type="button"
            data-testid="map-row"
            data-place={place.name}
            data-place-state={place.state}
            data-place-exit={place.exit ?? undefined}
            data-active={selected ? 'true' : 'false'}
            aria-pressed={selected}
            aria-current={place.current ? 'location' : undefined}
            aria-label={[place.name, place.level, getStatus(place), ...marks.map(({ label }) => label)].filter(Boolean).join(' · ')}
            onClick={() => onSelect(place.name)}
            className="ae-world-place"
            style={{ left: `${at.x}%`, top: at.y }}
        >
            <span className="ae-world-place-art" aria-hidden="true">
                {place.current && heroSrc && <img src={heroSrc} alt="" draggable={false} data-testid="world-region-hero" className="ae-world-place-hero" />}
                {place.exit === 'locked' && <PixelIcon name="lock" className="ae-world-place-lock" />}
                {place.state === 'completed' && !place.current && place.exit !== 'locked' && <PixelIcon name="check" className="ae-world-place-done" />}
                {marks.length > 0 && <span className="ae-world-place-marks">{marks.map(({ icon }) => <PixelIcon key={icon} name={icon} />)}</span>}
            </span>
            <span className="ae-world-place-name font-readable">{place.name}</span>
        </button>
    );
};

/** 지도 틀의 폭 — 땅 그림을 칸의 정수배로 그리려고 잰다 */
const useTrackWidth = (scrollRef: { readonly current: HTMLDivElement | null }): number => {
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const box = scrollRef.current;
        if (!box) return undefined;
        const sync = () => setWidth(box.clientWidth);
        sync();
        if (typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(sync);
        observer.observe(box);
        return () => observer.disconnect();
    }, [scrollRef]);
    return width;
};

/**
 * 세계 지도(2026-12, ONE_WORLD_PLAN §4.6 · GAME_OVERHAUL_PLAN §5 L5) — 지역 목록 대신 바이옴이 보이는 땅 한 장이다. 지금 자리에 주인공이 서 있고, 걸어갈 수 있는
 * 이웃은 금빛 길로 이어지며, 가 보지 않은 땅은 안개에 잠긴다. 누르면 고를 뿐이다: 고른 곳의 이름 · 이동 단추는 지도 틀 아래(`footer`)에 붙고, 자세한 것은 상세
 * 카드(`MapNavigator`)가 맡는다. 길 잃은 여행에서는 그리지 않는다.
 */
const WorldMap = ({ places, selectedName, heroSrc, onSelect, footer }: WorldMapProps) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const width = useTrackWidth(scrollRef);
    const currentName = places.find(({ current }) => current)?.name ?? null;
    useLayoutEffect(() => {
        const box = scrollRef.current;
        const at = currentName ? getWorldMapPoint(currentName) : null;
        if (box && at) box.scrollTop = at.y - box.clientHeight / 2;
    }, [currentName]);
    // 땅은 밝힌 곳 · 걸어갈 수 있는 곳이 바뀔 때만 다시 칠한다 — 고르기는 다시 칠하지 않는다
    const lit = places.filter(({ state, current }) => state !== 'unexplored' || current).map(({ name }) => name).join('|');
    const open = places.filter(({ exit }) => exit === 'open').map(({ name }) => name).join('|');
    const ground = useMemo(() => ({ lit: new Set(lit.split('|')), open: new Set(open.split('|')) }), [lit, open]);

    return (
        <div data-testid="world-region-map" role="group" aria-label={MSG.WORLD_MAP_ARIA} className="ae-world-atlas">
            <div ref={scrollRef} className="ae-world-atlas-scroll">
                <div className="ae-world-atlas-track" style={{ height: WORLD_MAP_HEIGHT_PX }}>
                    {width > 0 && <WorldMapGround width={width} lit={ground.lit} open={ground.open} current={currentName} />}
                    {places.map((place) => <Place key={place.name} place={place} selected={selectedName === place.name} heroSrc={heroSrc} onSelect={onSelect} />)}
                </div>
            </div>
            <div className="ae-world-atlas-foot ae-stone-slab">{footer}</div>
        </div>
    );
};

export default WorldMap;
