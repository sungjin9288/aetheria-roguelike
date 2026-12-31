import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { motion as Motion, useReducedMotion } from 'framer-motion';
import PixelIcon from '../ui/PixelIcon';
import { CONSTANTS } from '../../data/constants';
import { MSG } from '../../data/messages';
import type { RunSummary } from '../../reducers/actionTypes';
import type { Player } from '../../types';
import type { MilestoneStoryBeat } from '../../utils/milestoneStory';
import { getUnrecordedClassBranches } from '../../utils/classJourney';
import { useMyLeaderboardRank } from '../../hooks/useMyLeaderboardRank';
import { MOMENT_DUR_PANEL, MOMENT_EASE } from '../moments/momentMotion';

const loadRunSummaryCard = () => import('../RunSummaryCard');
const RunSummaryCard = lazy(loadRunSummaryCard);
// 무대(2026-12 V6)는 그림 매니페스트를 읽는다 — 사망 화면은 첫 화면 청크에 있으므로 무대는 따로 받는다(boot-chunk 계약).
const loadMomentStage = () => import('../moments/MomentStage');
const MomentStage = lazy(loadMomentStage);
const MirrorPanel = lazy(() => import('../MirrorPanel'));

/** 전투가 시작되면 사망 기록 카드를 미리 받아 둔다 — 쓰러진 순간 카드가 늦게 뜨지 않게. */
// eslint-disable-next-line react-refresh/only-export-components
export const preloadDeathScreen = () => {
    void loadRunSummaryCard();
    void loadMomentStage();
};

interface DeathBeatProps {
    killerName: string | null;
    /** 2026-12 V6 무대 — 쓰러진 자리 · 직업 · 쓰러뜨린 적의 종. */
    location?: string | null;
    heroJob?: string | null;
    killerSpecies?: string | null;
    weather?: RunSummary['weather'];
    onDone: () => void;
}

/** 쓰러진 순간 — 잠깐 멈춘 뒤 여정 기록으로 넘어간다. 화면 어디든 누르면 곧바로 넘어간다. */
export const DeathBeat = ({ killerName, location, heroJob, killerSpecies, weather, onDone }: DeathBeatProps) => {
    useEffect(() => {
        const timer = setTimeout(onDone, CONSTANTS.DEATH_BEAT_MS);
        return () => clearTimeout(timer);
    }, [onDone]);

    return (
        <Motion.button
            type="button"
            data-testid="death-beat"
            onClick={onDone}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOMENT_DUR_PANEL, ease: MOMENT_EASE }}
            className="ae-moment-death-beat fixed inset-0 z-50 flex w-full flex-col items-center justify-center gap-3 px-6 text-center"
        >
            <Suspense fallback={null}>
                <MomentStage
                    testId="death-beat-stage"
                    location={location}
                    heroJob={heroJob}
                    foeName={killerSpecies ?? killerName}
                    fallen="hero"
                    weather={weather}
                    className="ae-moment-stage-beat w-full max-w-[24rem]"
                />
            </Suspense>
            <PixelIcon name="skull" scale={2} className="text-ae-threat" />
            <span className="break-keep font-display text-[22px] font-extrabold leading-snug text-ae-ink">
                {killerName ? MSG.DEATH_BEAT_KILLED_BY(killerName) : MSG.DEATH_BEAT_TITLE}
            </span>
            <span className="font-readable text-[12px] text-ae-ink-2">{MSG.DEATH_BEAT_SKIP}</span>
        </Motion.button>
    );
};

interface DeathScreenProps {
    runSummary: RunSummary;
    storyBeat: MilestoneStoryBeat | null;
    player: Player;
    mirrorOpen: boolean;
    onOpenMirror: () => void;
    onCloseMirror: () => void;
    onPurchaseMirror: (nodeId: string) => void;
    onRestart: () => void;
}

/**
 * 사망 화면 — 짧은 순간(누르면 넘어간다, 움직임 줄이기면 없다) 뒤 여정 기록 카드. 카드에서 에테르 거울을 열 수 있다:
 * 게임 화면(GameRoot)은 사망 동안 마운트되지 않으므로 거울도 여기서 마운트한다.
 */
const DeathScreen = ({
    runSummary,
    storyBeat,
    player,
    mirrorOpen,
    onOpenMirror,
    onCloseMirror,
    onPurchaseMirror,
    onRestart,
}: DeathScreenProps) => {
    const reduceMotion = useReducedMotion() === true;
    const leaderboardRank = useMyLeaderboardRank(player);
    const [beatDone, setBeatDone] = useState(false);
    const finishBeat = useCallback(() => setBeatDone(true), []);
    const showBeat = !beatDone && !reduceMotion;

    useEffect(() => {
        preloadDeathScreen();
    }, []);

    if (showBeat) {
        return (
            <DeathBeat
                killerName={runSummary.killer?.name ?? null}
                location={runSummary.loc}
                heroJob={runSummary.job}
                killerSpecies={runSummary.killer?.baseName ?? null}
                weather={runSummary.weather}
                onDone={finishBeat}
            />
        );
    }

    return (
        <>
            <Suspense fallback={null}>
                <RunSummaryCard
                    runSummary={runSummary}
                    storyBeat={storyBeat}
                    essence={Math.max(0, Number(player.meta?.essence) || 0)}
                    onOpenMirror={onOpenMirror}
                    onRestart={onRestart}
                    unrecordedBranches={getUnrecordedClassBranches(player.classJourney, runSummary.job)}
                    leaderboardRank={leaderboardRank}
                />
            </Suspense>
            {mirrorOpen && (
                <Suspense fallback={null}>
                    <MirrorPanel player={player} onClose={onCloseMirror} onPurchase={onPurchaseMirror} />
                </Suspense>
            )}
        </>
    );
};

export default DeathScreen;
