import { useState, type ReactNode } from 'react';
import { motion as Motion } from 'framer-motion';
import {
    CheckCircle,
    Coins,
    Compass,
    Flame,
    Footprints,
    Gem,
    Landmark,
    MapPin,
    RotateCcw,
    Share2,
    ShieldCheck,
    Skull,
    Sparkles,
    Trophy,
    Zap,
} from 'lucide-react';
import { getTitleLabel } from '../utils/gameUtils';
import { getRunSummaryAnalysis, getRunSummaryReflectionStrip } from '../utils/outcomeAnalysis';
import { buildRunShareText } from '../utils/runShareText.js';
import type { MilestoneStoryBeat } from '../utils/milestoneStory.js';
import type { RunSummary } from '../reducers/actionTypes.js';
import { getJourneySurfaceText } from '../utils/journeyScope';
import { MSG } from '../data/messages';
import { useOverlayDialog } from '../hooks/useOverlayDialog';
import ActionButton from './ui/ActionButton';
import Chip, { type ChipTone } from './ui/Chip';
import Gauge from './ui/Gauge';
import MomentFold from './moments/MomentFold';
import MomentStage from './moments/MomentStage';
import LeaderboardRankLine from './LeaderboardRankLine';
import { MOMENT_DUR_PANEL, MOMENT_EASE } from './moments/momentMotion';

interface RunSummaryCardProps {
    runSummary: RunSummary;
    storyBeat?: MilestoneStoryBeat | null;
    onRestart?: () => void;
    /** 지금 가진 계승 정수(사망 정산 뒤의 값) — 있으면 계승 정수 칸에 그린다. */
    essence?: number | null;
    /** 사망 화면에서 곧바로 에테르 거울로 — 없으면 단추를 그리지 않는다. */
    onOpenMirror?: () => void;
    /** 직업 여정에 기록이 없는 첫 전직 갈래(2026-11 고도화 E3) — 비었으면 줄을 그리지 않는다. */
    unrecordedBranches?: string[];
    /** 명예의 전당 내 순위(2026-11 E7) — 없으면(오프라인 · 읽기 전) 줄을 그리지 않는다. */
    leaderboardRank?: number | null;
}

const toCount = (value: unknown): number | null => (Number.isFinite(value) ? Math.max(0, Math.floor(Number(value))) : null);

/** 무대 위 막대 — 나를 쓰러뜨린 적의 이름과 그 순간 남은 생명(정보만 — 추천은 붙이지 않는다). */
const KillerPlate = ({ killer }: { killer: NonNullable<RunSummary['killer']> }) => (
    <section data-testid="run-summary-killed-by" aria-label={MSG.RUN_SUMMARY_KILLED_BY_LABEL}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span data-testid="run-summary-killer-name" className="min-w-0 break-keep font-readable text-[14px] font-extrabold text-ae-ink">{killer.name}</span>
            {killer.hpPercent !== null && (
                <span data-testid="run-summary-killer-hp" className="shrink-0 font-readable text-[11px] tabular-nums text-ae-ink-2">
                    {MSG.RUN_SUMMARY_KILLER_HP(killer.hpPercent)}
                </span>
            )}
        </div>
        {killer.hpPercent !== null && (
            <Gauge
                kind="life"
                value={killer.hpPercent}
                max={100}
                label={killer.name}
                valueText={MSG.RUN_SUMMARY_KILLER_HP(killer.hpPercent)}
                className="mt-1"
            />
        )}
    </section>
);

/** 사망 머리말 — 이 화면의 장식 패널 하나. 누구의 · 어디서 끝난 여정인지. */
const RunSummaryHead = ({ s, leaderboardRank }: { s: RunSummary; leaderboardRank: number | null }) => {
    const level = s.level ?? 1;
    const previousBest = toCount(s.previousBestLevel);
    const bestLevelLine = previousBest !== null && previousBest > 0
        ? (level > previousBest ? MSG.RUN_SUMMARY_BEST_LEVEL_NEW(previousBest) : MSG.RUN_SUMMARY_BEST_LEVEL(previousBest, level))
        : null;
    return (
        <header className="ae-ornate px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <h1 className="min-w-0 break-words font-display text-[22px] font-extrabold leading-tight text-ae-ink">
                    {s.activeTitle && <span className="text-ae-exp">[{getTitleLabel(s.activeTitle)}] </span>}
                    {s.job} <span className="tabular-nums text-ae-gold-text">{MSG.LEVEL_LABEL(level)}</span>
                </h1>
                {s.prestigeRank > 0 && (
                    <Chip tone="ether" icon={<Zap size={11} />}>{MSG.PRESTIGE_RANK_LABEL(s.prestigeRank)}</Chip>
                )}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 font-readable text-[12px] text-ae-ink-2">
                <MapPin size={12} className="shrink-0 text-ae-ink-3" aria-hidden="true" />
                <span data-testid="run-summary-ended-at" className="min-w-0 break-keep">{MSG.RUN_SUMMARY_ENDED_AT(s.loc)}</span>
            </div>
            {bestLevelLine && (
                <div data-testid="run-summary-best-level" className="mt-1 flex items-center gap-1.5 font-readable text-[12px] text-ae-ink-2">
                    <Trophy size={12} className="shrink-0 text-ae-gold" aria-hidden="true" />
                    <span className="min-w-0 break-keep">{bestLevelLine}</span>
                </div>
            )}
            <LeaderboardRankLine rank={leaderboardRank} testId="run-summary-leaderboard-rank" className="mt-1" />
        </header>
    );
};

interface RunStatChip {
    id: string;
    show: boolean;
    icon: ReactNode;
    tone: ChipTone;
    text: string;
}

/** 이번 여정의 수치 한 묶음 — 0인 칸은 그리지 않는다. */
const RunSummaryStats = ({ s }: { s: RunSummary }) => {
    const chips: RunStatChip[] = [
        { id: 'kills', show: s.kills > 0, icon: <Skull size={12} />, tone: 'neutral', text: `${MSG.RUN_SUMMARY_STAT_KILLS} ${s.kills.toLocaleString('ko-KR')}` },
        { id: 'bosses', show: s.bossKills > 0, icon: <Trophy size={12} />, tone: 'neutral', text: `${MSG.RUN_SUMMARY_STAT_BOSSES} ${s.bossKills}` },
        { id: 'relics', show: s.relicsFound > 0, icon: <Gem size={12} />, tone: 'ether', text: `${MSG.RUN_SUMMARY_STAT_RELICS} ${s.relicsFound}` },
        { id: 'gold', show: s.totalGold > 0, icon: <Coins size={12} />, tone: 'gold', text: `${MSG.RUN_SUMMARY_STAT_GOLD} ${s.totalGold.toLocaleString('ko-KR')}` },
        { id: 'streak', show: s.maxKillStreak > 0, icon: <Flame size={12} />, tone: 'gold', text: MSG.RUN_SUMMARY_STREAK(s.maxKillStreak) },
        { id: 'discovery', show: s.discoveries > 0, icon: <Compass size={12} />, tone: 'good', text: MSG.RUN_SUMMARY_DISCOVERIES(s.discoveries) },
        { id: 'escape', show: s.escapes > 0, icon: <Footprints size={12} />, tone: 'neutral', text: MSG.RUN_SUMMARY_ESCAPES(s.escapes) },
    ];
    const shown = chips.filter((chip) => chip.show);
    if (shown.length === 0) return null;
    return (
        <section data-testid="run-summary-stats" aria-label={MSG.RUN_SUMMARY_STATS_ARIA} className="mt-3 flex flex-wrap gap-1.5">
            {shown.map((chip) => (
                <Chip key={chip.id} data-testid={`run-summary-${chip.id}`} tone={chip.tone} icon={chip.icon} className="min-h-7 text-[12px] tabular-nums">{chip.text}</Chip>
            ))}
        </section>
    );
};

/** 돌기둥의 증언(2026-11 B6) 한 칸. */
const DeathLorePanel = ({ lore }: { lore: NonNullable<RunSummary['deathLore']> }) => (
    <section data-testid="run-summary-death-lore" data-lore-new={lore.isNew ? 'true' : 'false'} className="ae-well mt-3 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-readable text-[11px] font-bold text-ae-ether">
                <Landmark size={13} aria-hidden="true" />{MSG.DEATH_LORE_HEADING}
            </span>
            <span
                data-testid="run-summary-death-lore-count"
                aria-label={MSG.DEATH_LORE_ARIA(lore.collected, lore.total)}
                className="text-[11px] tabular-nums text-ae-ink-2"
            >
                {MSG.DEATH_LORE_COUNT(lore.collected, lore.total)}
            </span>
            <Chip tone={lore.isNew ? 'gold' : 'neutral'} className="ml-auto">{lore.isNew ? MSG.DEATH_LORE_NEW : MSG.DEATH_LORE_KNOWN}</Chip>
        </div>
        <p data-testid="run-summary-death-lore-text" className="mt-1.5 font-readable text-[13px] leading-[1.5] text-ae-ink">{lore.text}</p>
    </section>
);

interface EssencePanelProps {
    gained: number | null;
    held: number | null;
    onOpenMirror?: () => void;
}

/** 이번 여정에 모은 계승 정수 · 지금 가진 양 · 에테르 거울로 가는 단추. */
const EssencePanel = ({ gained, held, onOpenMirror }: EssencePanelProps) => (
    <section data-testid="run-summary-essence" className="ae-well mt-3 px-3 py-2.5 font-readable">
        <div className="flex items-start gap-2">
            <Sparkles size={14} className="mt-0.5 shrink-0 text-ae-exp" aria-hidden="true" />
            <div className="min-w-0">
                {gained !== null && (
                    <p data-testid="run-summary-essence-gained" className="text-[13px] font-semibold tabular-nums text-ae-ink">{MSG.RUN_SUMMARY_ESSENCE_GAINED(gained)}</p>
                )}
                {held !== null && (
                    <p data-testid="run-summary-essence-held" className="mt-0.5 text-[11px] tabular-nums text-ae-ink-2">{MSG.RUN_SUMMARY_ESSENCE_HELD(held)}</p>
                )}
            </div>
        </div>
        {onOpenMirror && (
            <button type="button" data-testid="run-summary-open-mirror" onClick={onOpenMirror} className="ae-btn ae-btn-glass mt-2 min-h-11 w-full">
                <span className="ae-btn-icon text-ae-exp" aria-hidden="true"><Sparkles size={15} /></span>
                {MSG.MIRROR_CTA_LABEL}
            </button>
        )}
    </section>
);

const RunSummaryCard = ({ runSummary: s, storyBeat, onRestart, essence = null, onOpenMirror, unrecordedBranches = [], leaderboardRank = null }: RunSummaryCardProps) => {
    const [copied, setCopied] = useState(false);
    const dialog = useOverlayDialog({ label: MSG.RUN_SUMMARY_EYEBROW });
    const analysis = getRunSummaryAnalysis(s);
    const reflection = getRunSummaryReflectionStrip(s, analysis);
    const killer = s.killer ?? null;
    const essenceGained = toCount(s.essenceGained);
    const heldEssence = toCount(essence);
    const showEssence = essenceGained !== null || heldEssence !== null || Boolean(onOpenMirror);

    const handleShare = async () => {
        try {
            await navigator.clipboard.writeText(buildRunShareText(s));
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
        } catch {
            setCopied(false);
        }
    };

    return (
        <Motion.div
            {...dialog}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-50 flex items-center justify-center px-3 py-[max(var(--aether-safe-area-top),0.5rem)] pb-[max(var(--aether-safe-area-bottom),0.5rem)] sm:px-4"
        >
            <div className="ae-scrim ae-moment-scrim" />
            <Motion.div
                initial={{ opacity: 0, y: 16, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: MOMENT_DUR_PANEL, ease: MOMENT_EASE }}
                data-testid="run-summary-card"
                className="ae-sheet relative z-10 flex max-h-[calc(100svh-1rem)] w-full max-w-[34rem] flex-col overflow-hidden lg:max-w-[38rem]"
            >
                <div className="custom-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-4 sm:px-5 sm:pt-5">
                    {/* 2026-12 V6: 쓰러진 자리의 큰 그림 위에 쓰러진 주인공과 쓰러뜨린 적 — 적의 이름 · 남은 생명은 그 위의 막대다. */}
                    <MomentStage
                        testId="run-summary-stage"
                        location={s.loc}
                        heroJob={s.job}
                        foeName={killer ? (killer.baseName ?? killer.name) : null}
                        fallen="hero"
                        weather={s.weather}
                        plate={killer ? <KillerPlate killer={killer} /> : null}
                        className="mb-3"
                    />
                    <RunSummaryHead s={s} leaderboardRank={leaderboardRank} />
                    <RunSummaryStats s={s} />
                    {s.runTrackingComplete === false && (
                        <p className="mt-1.5 px-1 font-readable text-[11px] text-ae-ink-2">{MSG.RUN_SUMMARY_PARTIAL_TRACKING}</p>
                    )}

                    {/* 전설 각인 — 전설 등급은 산호색 하나(위험 장미색과 섞지 않는다) */}
                    {s.signaturesAcquired > 0 && (
                        <section data-testid="run-summary-signatures" className="ae-moment-legendary mt-3 rounded-ae-sm px-3 py-2.5">
                            <div className="flex items-center gap-1.5 font-readable text-[11px] font-bold text-ae-rarity-legendary">
                                <Sparkles size={12} aria-hidden="true" />{MSG.RUN_SUMMARY_SIGNATURES(s.signaturesAcquired)}
                            </div>
                            <div className="mt-1 break-keep font-readable text-[12px] font-semibold text-ae-ink">
                                {(s.signatureNames || []).join(' · ')}
                            </div>
                        </section>
                    )}

                    <section
                        data-testid="run-summary-reflection-strip"
                        data-run-tone={reflection.tone}
                        aria-label={MSG.RUN_SUMMARY_REFLECTION_ARIA}
                        className="ae-moment-advice mt-3 px-3.5 py-2.5"
                    >
                        <p className="ae-moment-advice-label break-keep font-display text-[15px] font-extrabold leading-snug">
                            {MSG.RUN_REFLECTION_LINE(reflection.cause, reflection.lesson)}
                        </p>
                        <p className="mt-1 break-keep font-readable text-[12px] text-ae-ink-2">{MSG.RUN_REFLECTION_NEXT(reflection.next)}</p>
                    </section>

                    {unrecordedBranches.length > 0 && (
                        <p data-testid="run-summary-unrecorded-branches" className="mt-2 px-1 font-readable text-[12px] text-ae-ink-2">
                            {MSG.RUN_SUMMARY_UNRECORDED_BRANCHES(unrecordedBranches)}
                        </p>
                    )}

                    {s.deathLore && <DeathLorePanel lore={s.deathLore} />}
                    {showEssence && <EssencePanel gained={essenceGained} held={heldEssence} onOpenMirror={onOpenMirror} />}

                    <section data-testid="run-summary-persistent-growth" className="mt-3 flex items-start gap-2.5 px-1 font-readable text-[11px] leading-relaxed text-ae-ink-2">
                        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-ae-ether" aria-hidden="true" />
                        <span className="min-w-0">
                            <span data-testid="run-summary-kept" className="block">{MSG.JOURNEY_KEPT_LINE(getJourneySurfaceText('death', 'kept'))}</span>
                            <span data-testid="run-summary-reset" className="mt-1 block text-ae-ink-3">{MSG.JOURNEY_RESET_LINE(getJourneySurfaceText('death', 'reset'))}</span>
                        </span>
                    </section>

                    <MomentFold testId="run-summary-details" className="mt-3" label={MSG.RUN_SUMMARY_DETAILS_LABEL}>
                        <p data-testid="run-summary-headline" className="break-keep font-bold text-ae-gold-text">{analysis.headline}</p>
                        <p className="mt-1 break-keep text-ae-ink">{analysis.focus[0]}</p>
                        {analysis.notes.length > 0 && (
                            <p data-testid="run-summary-notes" className="mt-1 break-keep text-[11px] text-ae-ink-3">{analysis.notes.join(' · ')}</p>
                        )}
                    </MomentFold>

                    {storyBeat && (
                        <MomentFold testId="run-summary-milestone-story" storyId={storyBeat.id} label={`${storyBeat.eyebrow} · ${storyBeat.title}`}>
                            <p>{storyBeat.body}</p>
                            <p className="mt-1.5 text-ae-gold-text">{storyBeat.closing}</p>
                        </MomentFold>
                    )}
                </div>

                <footer className="ae-moment-foot relative grid grid-cols-[3rem_1fr] gap-2 px-4 py-3 pb-[max(var(--aether-safe-area-bottom),0.75rem)] sm:px-5">
                    <button
                        type="button"
                        data-testid="run-summary-share"
                        onClick={handleShare}
                        aria-label={copied ? MSG.RUN_SUMMARY_SHARE_COPIED_ARIA : MSG.RUN_SUMMARY_SHARE_ARIA}
                        title={copied ? MSG.RUN_SUMMARY_SHARE_COPIED : MSG.RUN_SUMMARY_SHARE_ARIA}
                        className={`ae-btn ae-btn-ghost h-12 w-12 px-0 ${copied ? 'text-ae-good' : ''}`}
                    >
                        {copied ? <CheckCircle size={18} aria-hidden="true" /> : <Share2 size={18} aria-hidden="true" />}
                    </button>
                    <ActionButton
                        variant="primary"
                        data-testid="run-summary-restart"
                        onClick={onRestart}
                        icon={<RotateCcw size={17} />}
                        label={MSG.RUN_SUMMARY_RESTART}
                        className="w-full"
                    />
                </footer>
            </Motion.div>
        </Motion.div>
    );
};

export default RunSummaryCard;
