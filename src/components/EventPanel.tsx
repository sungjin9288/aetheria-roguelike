import { stripPictographs } from '../utils/logText';
import { useState } from 'react';
import { motion as Motion } from 'framer-motion';
import { ChevronDown, ChevronUp } from 'lucide-react';
import EventChoices from './event/EventChoices';
import Chip from './ui/Chip';
import SceneWeather from './ui/SceneWeather';
import FocusPanelHeader from './FocusPanelHeader';
import type { FieldRoadWeather } from '../data/fieldRoadAtmosphere';
import { MSG } from '../data/messages';
import { formatEventText, getEventPanelCopy } from '../utils/eventPresentation';
import { getEventSceneArt } from '../utils/sceneArt';
import { getStorySceneExcerpt } from '../utils/storySceneLedger';
import type { GameActions } from '../hooks/actionDeps';
import type { GameEvent } from '../types/session.js';
import type { Player } from '../types/index.js';

/**
 * EventPanel - Dynamic event choice UI
 * Separated from ControlPanel for cleaner architecture
 */
// cycle 489: 모바일 포커스 prop 인터페이스 제거 — cycle 486 cascade로 caller 0건
//   이라 항상 truthy 전달이었음. fallback 분기 26줄 unreachable 함께 cleanup.
interface EventPanelProps {
    currentEvent?: GameEvent | null;
    actions?: Pick<GameActions, 'dismissEvent' | 'handleEventChoice'>;
    location?: string;
    /** 걷던 하늘의 날씨(`getVisibleSky`) — 삽화 위에 같은 비 · 눈이 내린다. */
    weather?: FieldRoadWeather;
    /** 지금 걸린 강화 — 미리보기가 "더 센 강화가 있어 붙지 않음"을 판정하는 입력(Wave 62 C6, 판정은 eventPresentation 소유). */
    activeBuff?: Player['tempBuff'] | null;
    /** 도전 조건 — 미리보기의 골드 금액이 실제로 받는 금액('빈손의 시작'이면 절반)이 되게 한다(판정은 eventPresentation 소유). */
    challengeModifiers?: Player['challengeModifiers'];
    /** 지난 여정에서 이미 지나간 이야기 단계인가(2026-11 G2, 판정은 `isStorySceneSeen`) — 참이면 상황 글을 첫 문장으로 접는다. */
    sceneSeen?: boolean;
}

interface EventSituationProps {
    situation: string;
    /** 지난 여정에서 본 장면이면 접어 보일 첫 문장, 아니면 null. */
    excerpt: string | null;
    folded: boolean;
    onToggle: () => void;
}

/** 상황 글 — 이름표 없이 글만. 지난 여정에서 본 장면은 첫 문장으로 접고 다시 읽기를 준다. */
const EventSituation = ({ situation, excerpt, folded, onToggle }: EventSituationProps) => (
    <div data-testid="event-situation" data-scene-folded={folded ? 'true' : 'false'} className="ae-ornate shrink-0 px-4 py-3.5">
        <div className="font-readable text-[15px] leading-relaxed text-ae-ink">
            {folded ? excerpt : situation}
        </div>
        {excerpt && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
                <button
                    type="button"
                    data-testid="event-scene-reread"
                    aria-expanded={!folded}
                    onClick={onToggle}
                    className="inline-flex min-h-11 items-center gap-1 font-readable text-[12px] font-semibold text-ae-ether-hi"
                >
                    {folded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
                    {folded ? MSG.STORY_SCENE_REREAD : MSG.STORY_SCENE_FOLD}
                </button>
                <span data-testid="event-scene-seen" className="font-readable text-[11px] text-ae-ink-3">{MSG.STORY_SCENE_SEEN}</span>
            </div>
        )}
    </div>
);

const EventPanel = ({ currentEvent, actions, location, weather, activeBuff, challengeModifiers, sceneSeen = false }: EventPanelProps) => {
    // 펼친 장면은 그 장면에만 — 다음 이벤트가 오면 다시 접힌다.
    const [rereadKey, setRereadKey] = useState<string | null>(null);
    if (!currentEvent) return null;
    const sceneKey = currentEvent._chainId ? `${currentEvent._chainId}:${currentEvent._chainStep ?? ''}` : null;
    const situation = stripPictographs(formatEventText(currentEvent.desc));
    const excerpt = sceneSeen && sceneKey ? getStorySceneExcerpt(situation) : null;
    const folded = Boolean(excerpt) && rereadKey !== sceneKey;
    const panelCopy = getEventPanelCopy(currentEvent);
    // 제목이 이미 말한 종류('뜻밖의 조우' · '앞길 정찰')는 칩으로 되풀이하지 않는다.
    const showKind = !panelCopy.title.includes(panelCopy.kind);
    // 2026-12 글 흔적 걷어내기 V4: 이야기 단계는 그 장면, 그 밖의 사건은 지역의 큰 그림이 화면 위쪽을 채운다.
    const sceneArt = getEventSceneArt(currentEvent, location);

    return (
        <Motion.div
            initial={false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="aether-focus-panel ae-event-panel relative z-20 flex min-h-0 flex-1 flex-col overflow-hidden p-3"
        >
            <div data-testid="event-panel" className="relative flex flex-1 min-h-0 flex-col overflow-x-hidden overflow-y-auto custom-scrollbar">
                <FocusPanelHeader
                    title={panelCopy.title}
                    titleClassName="text-[1.2rem]"
                    onBack={() => actions?.dismissEvent?.()}
                    backLabel={MSG.UI_BACK}
                    backTestId="event-close"
                    rightSlot={showKind ? <Chip tone="ether">{panelCopy.kind}</Chip> : null}
                    bleedClassName=""
                />

                {sceneArt && (
                    <Motion.figure
                        data-testid="event-scene-art"
                        data-scene-kind={sceneArt.kind}
                        data-scene-key={sceneArt.key}
                        aria-hidden="true"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.28 }}
                        className="ae-event-scene-art pointer-events-none mt-1 shrink-0"
                    >
                        <img src={sceneArt.src} alt="" decoding="async" />
                        <SceneWeather weather={weather} />
                    </Motion.figure>
                )}

                <EventSituation
                    situation={situation}
                    excerpt={excerpt}
                    folded={folded}
                    onToggle={() => setRereadKey(folded ? sceneKey : null)}
                />

                <EventChoices currentEvent={currentEvent} actions={actions} activeBuff={activeBuff} challengeModifiers={challengeModifiers} className="mt-3" />
            </div>
        </Motion.div>
    );
};

export default EventPanel;
