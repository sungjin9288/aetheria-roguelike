import { stripPictographs } from '../utils/logText';
import { useState } from 'react';
import { motion as Motion } from 'framer-motion';
import {
    Backpack, BookOpen, ChevronDown, ChevronsUp, ChevronUp, CircleHelp, Coins, Droplet, Gem, Gift, Heart, HeartPulse, ShieldAlert,
    Skull, Sparkles, Swords, TrendingUp, type LucideIcon,
} from 'lucide-react';
import Chip, { type ChipTone } from './ui/Chip';
import ChoiceCard, { ChoiceCardLine } from './ui/ChoiceCard';
import SceneWeather from './ui/SceneWeather';
import FocusPanelHeader from './FocusPanelHeader';
import type { FieldRoadWeather } from '../data/fieldRoadAtmosphere';
import { MSG } from '../data/messages';
import {
    formatEventText,
    getEventChoicePreview,
    getEventChoiceStakes,
    getEventPanelCopy,
    getEventPreviewPieces,
    type EventChoicePreview,
    type EventChoiceTone,
    type EventStake,
} from '../utils/eventPresentation';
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

/** 결과의 색은 토큰 하나씩 — 보상 금 · 회복 초록 · 위험 장밋빛 · 이야기 보라 · 미상 잉크. 카드 아이콘 · 계열 빛 · 결과 칩이 같이 읽는다. */
const TONE_STYLE: Readonly<Record<EventChoiceTone, { icon: LucideIcon; className: string; toneRgb: string; chip: ChipTone }>> = {
    reward: { icon: Gift, className: 'text-ae-gold-text', toneRgb: 'var(--aether-gold-rgb)', chip: 'gold' },
    recovery: { icon: HeartPulse, className: 'text-ae-good', toneRgb: 'var(--aether-good-rgb)', chip: 'good' },
    danger: { icon: ShieldAlert, className: 'text-ae-threat', toneRgb: 'var(--aether-threat-rgb)', chip: 'threat' },
    story: { icon: BookOpen, className: 'text-ae-exp', toneRgb: 'var(--aether-exp-rgb)', chip: 'ether' },
    unknown: { icon: CircleHelp, className: 'text-ae-ink-2', toneRgb: 'var(--aether-ink-3-rgb)', chip: 'neutral' },
};

const STAKE_ICON: Readonly<Record<EventStake, LucideIcon>> = {
    combat: Swords, hp: Heart, mp: Droplet, gold: Coins, exp: Sparkles, item: Backpack, relic: Gem, buff: ChevronsUp, stat: TrendingUp, status: Skull,
};

interface EventChoiceCardProps {
    index: number;
    title: string;
    preview: EventChoicePreview;
    /** 걸린 것(전투 · 생명 · 골드 …) — 방향 · 크기는 말하지 않는다. */
    stakes: EventStake[];
    /** 리듀서가 이 선택을 거부한 뒤 열어 둔 이유 — 언제나 온전한 한 줄로 보인다(이 화면에는 기록 창이 없다). */
    refused: boolean;
    onChoose: () => void;
}

/**
 * 선택지 카드 = 결과 아이콘 + 제목 + 보상 · 대가 칩(2026-12 화면 정리 C). '선택 N' · '예상 결과' 이름표는 화면에 없고 카드의
 * 읽기 이름이 말한다. 짧은 결과는 칩, 문장(거부 이유 · 결과를 숨기는 도박 · 한정 조우의 대가)은 잘리지 않는 한 줄이다.
 */
const EventChoiceCard = ({ index, title, preview, stakes, refused, onChoose }: EventChoiceCardProps) => {
    const style = TONE_STYLE[preview.tone];
    const PreviewIcon = style.icon;
    const pieces = refused ? null : getEventPreviewPieces(preview);
    const previewTestId = `event-choice-preview-${index}`;
    // 결과 글이 이미 말한 자원은 칩으로 되풀이하지 않는다.
    const stakeChips = stakes.filter((stake) => !preview.text.includes(MSG.EVENT_STAKE_LABELS[stake]));
    return (
        <ChoiceCard
            data-testid={`event-choice-${index}`}
            aria-label={MSG.EVENT_CHOICE_ARIA(index + 1, title, preview.text, stakes.map((stake) => MSG.EVENT_STAKE_LABELS[stake]))}
            onClick={(event) => {
                event.currentTarget.blur();
                onChoose();
            }}
            toneRgb={style.toneRgb}
            icon={<span className="ae-choice-card-well"><PreviewIcon size={20} strokeWidth={2} /></span>}
            title={title}
            lines={(
                <>
                    {!pieces && <ChoiceCardLine data-testid={previewTestId} className={style.className}>{preview.text}</ChoiceCardLine>}
                    {(pieces || stakeChips.length > 0) && (
                        <span className="ae-choice-chips">
                            {pieces && (
                                <span data-testid={previewTestId} className="ae-choice-chip-group">
                                    {pieces.map((piece, pieceIndex) => (
                                        <Chip key={`${pieceIndex}:${piece.text}`} tone={TONE_STYLE[piece.tone].chip}>
                                            {pieceIndex > 0 && <span className="sr-only"> · </span>}
                                            {piece.text}
                                        </Chip>
                                    ))}
                                </span>
                            )}
                            {stakeChips.length > 0 && (
                                <span data-testid={`event-choice-stakes-${index}`} className="ae-choice-chip-group">
                                    {stakeChips.map((stake) => {
                                        const StakeIcon = STAKE_ICON[stake];
                                        return <Chip key={stake} icon={<StakeIcon size={12} />}>{MSG.EVENT_STAKE_LABELS[stake]}</Chip>;
                                    })}
                                </span>
                            )}
                        </span>
                    )}
                </>
            )}
        />
    );
};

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
    const choices = Array.isArray(currentEvent.choices) ? currentEvent.choices.slice(0, 3) : [];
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

                <div data-testid="event-choice-list" role="group" aria-label={MSG.EVENT_CHOICES_ARIA} className="mt-3 flex shrink-0 flex-col gap-2">
                    {choices.length > 0 ? choices.map((choice, idx) => (
                        <EventChoiceCard
                            key={`${choice}_${idx}`}
                            index={idx}
                            title={formatEventText(choice)}
                            preview={getEventChoicePreview(currentEvent, idx, { activeBuff, player: { challengeModifiers } })}
                            stakes={getEventChoiceStakes(currentEvent, idx)}
                            refused={currentEvent.choiceFeedback?.choiceIndex === idx}
                            onChoose={() => actions?.handleEventChoice(idx)}
                        />
                    )) : (
                        <ChoiceCard
                            data-testid="event-dismiss"
                            onClick={() => actions?.dismissEvent?.()}
                            title="이곳을 떠납니다."
                        />
                    )}
                </div>
            </div>
        </Motion.div>
    );
};

export default EventPanel;
