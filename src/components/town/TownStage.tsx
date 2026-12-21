import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollText, X } from 'lucide-react';
import Chip from '../ui/Chip';
import { DB } from '../../data/db';
import { getTownPanorama } from '../../data/townPanoramas';
import { MSG } from '../../data/messages';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName, getVisibleLocationVisual, getVisibleRegionTheme } from '../../utils/challengeRules';
import { FIELD_MOTE_COUNT, isFirstJourneyIntro, selectTownStoryLines } from '../../utils/fieldStage';
import { GS } from '../../reducers/gameStates';
import type { Player } from '../../types/index.js';
import type { LogEntry } from '../../types/session.js';
import { useTownFacilitySlot } from './townFacilitySlot';

/**
 * 2026-11 마을 무대 — 안전지대의 대기 화면은 기록 창 자리의 위쪽이 무대다(필드 무대 A2와 같은 자리 · 같은 컨테이너 쿼리).
 * 마을 그림을 흐린 배경과 선명한 창 하나로 두 번 그리고, 주인공이 그 앞에 선다. 글은 지역 이름과 첫 여정 제목뿐이다
 * (소유자 2026-11-18 "글자의 나열을 최소로"). 표시만 한다 — 판정 · 난수 · 기록 줄은 바꾸지 않는다.
 * 2026-12 살아 있는 마을(컨셉 E): 그림 아래쪽에 시설 배지 자리를 연다 — 배지는 조작판이 그린다(`townFacilitySlot`).
 */

// 입자 자리(가로 %) · 지연 · 길이 — 고정 표라 렌더마다 같다(난수를 쓰지 않는다).
const MOTES = Array.from({ length: FIELD_MOTE_COUNT }, (_, index) => ({
    x: 6 + ((index * 37) % 88),
    delay: (index * 0.9) % 6,
    duration: 6 + ((index * 7) % 4),
}));

interface TownStageProps {
    player: Player;
    logs?: readonly LogEntry[];
    /** 닫은 이야기 카드의 마지막 줄 id — 무대가 다시 마운트돼도(기록 탭을 다녀와도) 닫은 카드가 되살아나지 않게 부모가 든다. */
    dismissedStoryId?: string | null;
    onDismissStory?: (lastLogId: string) => void;
}

const TownStage = ({ player, logs = [], dismissedStoryId = null, onDismissStory }: TownStageProps) => {
    const locationName = getVisibleLocationName(player, player.loc) ?? '';
    const visual = getVisibleLocationVisual(player);
    const theme = getVisibleRegionTheme(player, player.loc ? DB.MAPS[player.loc] : null);
    const heroSrc = useMemo(() => getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0], [player]);
    const firstJourney = isFirstJourneyIntro(player, GS.IDLE);
    // 길 잃은 여행이면 지역 그림이 없다(visual null) — 전경 그림도 그리지 않는다.
    const panorama = visual ? getTownPanorama(player.loc) : null;
    const storyLines = selectTownStoryLines(logs);
    const storyLastId = storyLines.length > 0 ? storyLines[storyLines.length - 1].id : null;
    const showStory = storyLastId !== null && storyLastId !== dismissedStoryId;
    const setFacilitySlot = useTownFacilitySlot()?.setSlot ?? null;
    // 무대가 접히면(칸이 185px 이하 — 필드 무대와 같은 규칙) 배지도 보이지 않는다. 그때는 자리를 내려놓아 조작판이 접히는 시설 묶음을 그린다.
    //   묶음이 생기면 칸이 더 줄어들 뿐이라 왕복하지 않는다(묶음이 사라질 때만 칸이 다시 늘어난다).
    const stageRef = useRef<HTMLElement | null>(null);
    const [facilityElement, setFacilityElement] = useState<HTMLDivElement | null>(null);
    useEffect(() => {
        const stage = stageRef.current;
        if (!setFacilitySlot || !stage || !facilityElement) return undefined;
        const publish = () => setFacilitySlot(stage.getClientRects().length > 0 ? facilityElement : null);
        publish();
        if (typeof ResizeObserver === 'undefined') return () => setFacilitySlot(null);
        const observer = new ResizeObserver(publish);
        observer.observe(stage);
        return () => {
            observer.disconnect();
            setFacilitySlot(null);
        };
    }, [setFacilitySlot, facilityElement]);

    return (
        <section
            ref={stageRef}
            data-testid="town-stage"
            data-region-theme={theme?.key ?? undefined}
            aria-label={MSG.FIELD_STAGE_ARIA(locationName)}
            data-town-scene={panorama ? 'panorama' : 'window'}
            data-town-story={showStory ? 'open' : undefined}
            className="ae-town-stage relative h-full min-h-0 w-full overflow-hidden rounded-ae-lg"
        >
            {panorama ? (
                <img
                    data-testid="town-stage-panorama"
                    src={panorama}
                    alt=""
                    aria-hidden="true"
                    className="ae-town-stage-panorama"
                />
            ) : visual && (
                <img
                    src={visual.src}
                    alt=""
                    aria-hidden="true"
                    className="ae-town-stage-backdrop"
                />
            )}
            {theme && (
                <div aria-hidden="true" className="ae-field-motes">
                    {MOTES.map((mote) => (
                        <span
                            key={mote.x}
                            className="ae-field-mote"
                            style={{ left: `${mote.x}%`, animationDelay: `${mote.delay}s`, animationDuration: `${mote.duration}s` }}
                        />
                    ))}
                </div>
            )}

            <header className="ae-town-stage-title">
                <h2 data-testid="town-stage-location" className="min-w-0 break-words font-display text-[20px] font-bold leading-tight text-ae-ink">
                    {locationName}
                </h2>
                <Chip tone="good">{MSG.FIELD_REGION_KIND.safe}</Chip>
            </header>

            <div className="ae-town-stage-scene" aria-hidden="true">
                {visual && !panorama && (
                    <div className="ae-town-stage-window">
                        <img
                            data-testid="town-stage-art"
                            data-location-visual={visual.key}
                            src={visual.src}
                            alt=""
                            width={96}
                            height={96}
                        />
                    </div>
                )}
                <div className="ae-town-stage-hero">
                    <span className="ae-field-hero-ground" />
                    <img src={heroSrc} alt="" width={96} height={96} className="ae-field-hero-art" />
                </div>
            </div>

            {showStory && (
                <article data-testid="town-story-card" aria-label={MSG.TOWN_STORY_CARD_TITLE} className="ae-town-story-card">
                    <header className="ae-town-story-card-head">
                        {visual ? (
                            <img src={visual.src} alt="" aria-hidden="true" width={40} height={40} className="ae-town-story-card-art" />
                        ) : (
                            <ScrollText size={18} aria-hidden="true" className="shrink-0 text-ae-gold-text" />
                        )}
                        <h3 className="min-w-0 flex-1 font-display text-[15px] font-bold leading-tight text-ae-gold-text">{MSG.TOWN_STORY_CARD_TITLE}</h3>
                        <button
                            type="button"
                            data-testid="town-story-card-close"
                            aria-label={MSG.TOWN_STORY_CARD_CLOSE_ARIA}
                            onClick={() => storyLastId && onDismissStory?.(storyLastId)}
                            className="ae-town-story-card-close"
                        >
                            <X size={18} aria-hidden="true" />
                        </button>
                    </header>
                    <div className="ae-town-story-card-body">
                        {storyLines.map((line) => (
                            <p key={line.id} data-story-line-type={line.type} className="ae-town-story-card-line">{line.text}</p>
                        ))}
                    </div>
                </article>
            )}

            {setFacilitySlot && (
                <div
                    ref={setFacilityElement}
                    role="group"
                    aria-label={MSG.TOWN_FACILITIES_TITLE}
                    data-testid="town-stage-facilities"
                    className="ae-town-stage-facilities"
                />
            )}

            {firstJourney && (
                <p data-testid="town-stage-story" className="ae-town-stage-story">
                    <ScrollText size={14} aria-hidden="true" className="shrink-0" />
                    <span className="min-w-0 break-words">{MSG.FIRST_JOURNEY_TITLE}</span>
                </p>
            )}
        </section>
    );
};

export default TownStage;
