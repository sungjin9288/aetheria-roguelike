import type { ReactNode } from 'react';
import { motion as Motion } from 'framer-motion';
import {
    ArrowRight,
    Backpack,
    BookOpen,
    CheckCircle2,
    Coins,
    Compass,
    HeartPulse,
    ListChecks,
    MapPin,
    Sparkles,
    Swords,
} from 'lucide-react';
import type { ClassJourneyRecord, ExpeditionSummary } from '../types/player.js';
import type { ExpeditionReturnAction } from '../utils/expeditionReturnFlow.js';
import type { DailyMissionSummary } from '../utils/protocolCycle.js';
import type { MilestoneStoryBeat } from '../utils/milestoneStory.js';
import ClassJourneySummary from './ClassJourneySummary';
import ChapterRecapSection from './ChapterRecapSection';
import type { ChapterRecap } from '../utils/chapterRecap.js';
import ActionButton from './ui/ActionButton';
import Chip, { type ChipTone } from './ui/Chip';
import Gauge from './ui/Gauge';
import MomentCloseButton from './moments/MomentCloseButton';
import MomentFold from './moments/MomentFold';
import MomentStage from './moments/MomentStage';
import { MOMENT_DUR_PANEL, MOMENT_EASE } from './moments/momentMotion';
import { usePlatformBackHandler } from '../platform/platformBackRegistry';
import type { ReturnSupplyRewardViewModel } from '../hooks/useReturnSupplyRewardedAd';
import { MSG } from '../data/messages';
import { useOverlayDialog } from '../hooks/useOverlayDialog';

interface ExpeditionDebriefCardProps {
    summary: ExpeditionSummary;
    recommendation: ExpeditionReturnAction;
    journeyJob?: string | null;
    journey?: ClassJourneyRecord;
    storyBeat?: MilestoneStoryBeat | null;
    onClose: () => void;
    onPrimaryAction: () => void;
    returnSupplyReward?: ReturnSupplyRewardViewModel;
    /** 오늘의 임무 완료 수(2026-11 고도화 E2). */
    daily?: DailyMissionSummary;
    /** 이 원정 중에 넘은 장의 결산(2026-11 B1, 최신이 먼저) — 시트 맨 위 칸. */
    chapterRecaps?: readonly ChapterRecap[];
}

const formatDuration = (durationMs: number) => {
    const minutes = Math.floor(durationMs / 60_000);
    if (minutes < 1) return MSG.EXPEDITION_DEBRIEF_UNDER_MINUTE;
    if (minutes < 60) return MSG.EXPEDITION_DEBRIEF_MINUTES(minutes);
    const hours = Math.floor(minutes / 60);
    return MSG.EXPEDITION_DEBRIEF_HOURS(hours, minutes % 60);
};

const signedNumber = (value: number) => `${value > 0 ? '+' : ''}${value.toLocaleString('ko-KR')}`;

const summarizeItems = (items: string[]) => {
    const counts = new Map<string, number>();
    items.forEach((name) => counts.set(name, (counts.get(name) || 0) + 1));
    return [...counts.entries()].map(([name, count]) => count > 1 ? `${name} x${count}` : name);
};

/** 원정의 수치 한 묶음 — 0인 칸은 그리지 않는다(골드는 준 것도 말한다). */
const DebriefStats = ({ summary }: { summary: ExpeditionSummary }) => {
    const chips: Array<{ label: string; show: boolean; value: string; icon: ReactNode; tone: ChipTone }> = [
        { label: MSG.EXPEDITION_DEBRIEF_BATTLES, show: summary.battles > 0, value: MSG.EXPEDITION_DEBRIEF_TIMES(summary.battles), icon: <Swords size={12} />, tone: 'neutral' },
        { label: MSG.EXPEDITION_DEBRIEF_EXPLORES, show: summary.explores > 0, value: MSG.EXPEDITION_DEBRIEF_TIMES(summary.explores), icon: <Compass size={12} />, tone: 'neutral' },
        { label: MSG.EXPEDITION_RETURN_EXP, show: summary.expGained > 0, value: `+${summary.expGained.toLocaleString('ko-KR')}`, icon: <Sparkles size={12} />, tone: 'ether' },
        { label: MSG.EXPEDITION_DEBRIEF_GOLD, show: summary.goldDelta !== 0, value: signedNumber(summary.goldDelta), icon: <Coins size={12} />, tone: 'gold' },
    ];
    const shown = chips.filter((chip) => chip.show);
    if (shown.length === 0) return null;
    return (
        <div data-testid="expedition-debrief-stats" className="flex flex-wrap gap-1.5">
            {shown.map((chip) => (
                <Chip key={chip.label} tone={chip.tone} icon={chip.icon} className="min-h-7 text-[12px] tabular-nums">{`${chip.label} ${chip.value}`}</Chip>
            ))}
        </div>
    );
};

/** 가장 위험했던 순간 — 생명을 한 번도 잃지 않은 원정에는 그리지 않는다. */
const LowestHpGauge = ({ summary }: { summary: ExpeditionSummary }) => {
    if (summary.lowestHpPercent >= 100) return null;
    const valueText = MSG.EXPEDITION_RETURN_HP(summary.lowestHp, summary.lowestHpPercent);
    return (
        <div data-testid="expedition-debrief-lowest-hp" className="mt-3 px-1">
            <div className="flex flex-wrap items-center justify-between gap-x-3 font-readable text-[12px]">
                <span className="inline-flex items-center gap-1.5 text-ae-ink-2">
                    <HeartPulse size={13} className="text-ae-life" aria-hidden="true" />
                    {MSG.EXPEDITION_DEBRIEF_LOWEST_HP}
                </span>
                <span className="font-bold tabular-nums text-ae-ink">{valueText}</span>
            </div>
            <Gauge kind="life" value={Math.max(2, summary.lowestHpPercent)} max={100} label={MSG.EXPEDITION_DEBRIEF_LOWEST_HP} valueText={valueText} className="mt-1.5" />
        </div>
    );
};

interface DebriefLineProps {
    testId: string;
    icon: ReactNode;
    label: string;
    children: ReactNode;
}

/** 이름 + 값 한 줄 — 긴 값은 말줄임 없이 줄을 넘긴다. */
const DebriefLine = ({ testId, icon, label, children }: DebriefLineProps) => (
    <section data-testid={testId} className="flex items-start gap-2 font-readable text-[13px] leading-snug">
        <span className="mt-0.5 shrink-0" aria-hidden="true">{icon}</span>
        <span className="min-w-0 break-keep text-ae-ink"><span className="text-ae-ink-3">{label}</span> {children}</span>
    </section>
);

/** 새로 챙긴 것 · 달성한 임무 · 오늘의 임무 — 없는 줄은 그리지 않는다. */
const DebriefLines = ({ summary, daily }: { summary: ExpeditionSummary; daily?: DailyMissionSummary }) => {
    const itemLabels = summarizeItems(summary.newItems);
    const items = itemLabels.length > 0
        ? `${itemLabels.slice(0, 3).join(' · ')}${itemLabels.length > 3 ? MSG.EXPEDITION_DEBRIEF_MORE_ITEMS(itemLabels.length - 3) : ''}`
        : '';
    const used = summary.lostItemCount > 0 ? MSG.EXPEDITION_DEBRIEF_USED_ITEMS(summary.lostItemCount) : '';
    return (
        <div className="mt-3 space-y-1.5 px-1 empty:hidden">
            {(items || used) && (
                <DebriefLine testId="expedition-debrief-items" icon={<Backpack size={14} className="text-ae-gold" />} label={items ? MSG.EXPEDITION_DEBRIEF_NEW_ITEMS : ''}>
                    {[items, used].filter(Boolean).join(' · ')}
                </DebriefLine>
            )}
            {summary.completedQuests.length > 0 && (
                <DebriefLine testId="expedition-debrief-quests" icon={<CheckCircle2 size={14} className="text-ae-ether" />} label={MSG.EXPEDITION_DEBRIEF_QUESTS}>
                    {summary.completedQuests.slice(0, 2).join(' · ')}
                </DebriefLine>
            )}
            {daily && (
                <DebriefLine
                    testId="expedition-debrief-daily"
                    icon={<ListChecks size={14} className={daily.done >= daily.total ? 'text-ae-good' : 'text-ae-gold'} />}
                    label={MSG.QUEST_TAB_DAILY_TITLE}
                >
                    {MSG.DAILY_MISSION_PROGRESS(daily.done, daily.total)}
                </DebriefLine>
            )}
        </div>
    );
};

const ExpeditionDebriefCard = ({
    summary,
    recommendation,
    journeyJob,
    journey,
    storyBeat,
    onClose,
    onPrimaryAction,
    returnSupplyReward,
    daily,
    chapterRecaps = [],
}: ExpeditionDebriefCardProps) => {
    usePlatformBackHandler(true, onClose, 70);
    const dialog = useOverlayDialog({ label: MSG.A11Y_DIALOG_EXPEDITION_DEBRIEF, onEscape: onClose });

    return (
        <Motion.div
            {...dialog}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-[70] flex items-center justify-center px-3 py-[max(var(--aether-safe-area-top),0.5rem)] pb-[max(var(--aether-safe-area-bottom),0.5rem)]"
        >
            <div className="ae-scrim ae-moment-scrim" />
            <Motion.section
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: MOMENT_DUR_PANEL, ease: MOMENT_EASE }}
                data-testid="expedition-debrief-card"
                aria-label={MSG.A11Y_DIALOG_EXPEDITION_DEBRIEF}
                style={{
                    maxHeight: 'calc(100dvh - max(var(--aether-safe-area-top), 0.5rem) - max(var(--aether-safe-area-bottom), 0.5rem))',
                }}
                className="ae-sheet relative z-10 flex w-full max-w-[25rem] flex-col overflow-hidden lg:max-w-[30rem]"
            >
                <header className="px-4 pb-3 pt-4">
                    {/* 감사 VD-09: 화면의 장식 패널 하나 — 귀환 제목. 닫기도 이 줄의 오른쪽 위다. */}
                    <div className="ae-ornate flex items-start gap-2 py-3 pl-4 pr-2">
                        <div className="min-w-0 flex-1">
                            <h2 className="font-display text-[20px] font-extrabold leading-tight text-ae-ink">{MSG.EXPEDITION_DEBRIEF_TITLE}</h2>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-readable text-[13px] text-ae-ink-2">
                                <span className="inline-flex min-w-0 items-start gap-1.5">
                                    <MapPin size={13} className="mt-0.5 shrink-0 text-ae-ether" aria-hidden="true" />
                                    <span className="min-w-0 break-keep">{summary.destination} · {formatDuration(summary.durationMs)}</span>
                                </span>
                                <span className="font-bold tabular-nums text-ae-gold-text">{MSG.EXPEDITION_RETURN_LEVEL(summary.startLevel, summary.endLevel)}</span>
                            </div>
                        </div>
                        <MomentCloseButton data-testid="expedition-debrief-close-icon" aria-label={MSG.UI_CLOSE} onClick={onClose} />
                    </div>
                    {/* 2026-12 V6: 다녀온 지역의 큰 그림(보이는 이름일 때만) 위에 선 주인공 */}
                    <MomentStage
                        testId="expedition-debrief-stage"
                        location={summary.destination}
                        heroJob={journeyJob}
                        className="ae-moment-stage-compact mt-2"
                    />
                </header>

                <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                    <ChapterRecapSection recaps={chapterRecaps} className="mb-3" />
                    <DebriefStats summary={summary} />
                    <LowestHpGauge summary={summary} />
                    <DebriefLines summary={summary} daily={daily} />

                    {storyBeat && (
                        <section data-testid="expedition-debrief-story" data-story-id={storyBeat.id} className="ae-well mt-3 px-3.5 py-3">
                            <div className="flex items-center gap-2 text-ae-gold-text">
                                <BookOpen size={14} aria-hidden="true" />
                                <span className="font-readable text-[11px] font-bold">{storyBeat.eyebrow}</span>
                            </div>
                            <h3 className="mt-1 font-display text-[15px] font-extrabold text-ae-ink">{storyBeat.title}</h3>
                            <p className="mt-1.5 break-keep font-readable text-[13px] leading-relaxed text-ae-ink-2">{storyBeat.body}</p>
                        </section>
                    )}

                    {journeyJob && (
                        <MomentFold testId="expedition-debrief-journey" label={MSG.EXPEDITION_DEBRIEF_JOURNEY_FOLD} className="mt-3">
                            <ClassJourneySummary job={journeyJob} record={journey} latestSummary={summary} />
                        </MomentFold>
                    )}
                </div>

                <footer className="ae-moment-foot px-4 pb-4 pt-3">
                    {recommendation.detail && (
                        <p data-testid="expedition-return-recommendation" className="mb-2.5 break-keep px-1 font-readable text-[12px] text-ae-ink-2">
                            {recommendation.detail}
                        </p>
                    )}
                    {returnSupplyReward?.visible && (
                        <div data-testid="return-supply-reward" className="ae-well mb-2.5 min-w-0 p-2">
                            <button
                                type="button"
                                data-testid="return-supply-reward-action"
                                disabled={returnSupplyReward.disabled}
                                onClick={returnSupplyReward.onPress}
                                className="ae-btn ae-btn-glass min-h-[44px] w-full font-readable text-[13px]"
                            >
                                {returnSupplyReward.label}
                            </button>
                            <p className="mt-1.5 break-words px-1 font-readable text-[12px] text-ae-ink-2">
                                {returnSupplyReward.detail}
                            </p>
                        </div>
                    )}
                    <ActionButton
                        variant="primary"
                        data-testid="expedition-debrief-primary-action"
                        data-return-action={recommendation.kind}
                        onClick={onPrimaryAction}
                        icon={<ArrowRight size={17} />}
                        label={recommendation.label}
                        className="w-full"
                    />
                </footer>
            </Motion.section>
        </Motion.div>
    );
};

export default ExpeditionDebriefCard;
