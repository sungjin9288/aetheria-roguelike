import { useCallback, useEffect, useState } from 'react';
import { MSG } from '../data/messages';
import type { EncounterBannerMoment } from './useEncounterBanner';
import { LARGE_MOMENT_MS, isPromotion } from '../utils/momentScale';

/** 화면 전체를 쓰는 순간 — 전설 획득은 제 화면(`LegendaryDropOverlay`)이 맡는다 */
export interface LargeMoment {
    readonly kind: 'boss' | 'champion' | 'class';
    readonly name: string;
    readonly serial: number;
}

/** 큰 연출의 이름표 — 돌판(`MomentSplash`)과 알림 칸(`MomentBanners`)이 같은 말을 한다 */
export const LARGE_MOMENT_LABEL: Readonly<Record<LargeMoment['kind'], string>> = {
    boss: MSG.BOSS_ENTRY_BANNER, champion: MSG.HUNT_CHAMPION_ENTRY_BANNER, class: MSG.CLASS_CHANGE_SPLASH_LABEL,
};

interface LargeMomentInput {
    encounter: EncounterBannerMoment | null;
    /** 등반 하나의 열쇠(`getClimbKey`) — 같은 등반에서 두 번째 보스는 띠로 알린다 */
    climbKey: string;
    job: string | null | undefined;
    presentationEpoch: number;
    reducedMotion: boolean;
    timeScale: number;
}

export interface LargeMomentState {
    readonly moment: LargeMoment | null;
    /** 이 조우의 등장은 큰 연출이 맡았다 — 걷힌 뒤에도 띠를 띄우지 않는다 */
    readonly coversEncounter: boolean;
    readonly dismiss: () => void;
}

interface ClassTracking { job: string | null | undefined; epoch: number; name: string | null; serial: number }

/** 큰 연출이 지금 무엇인가. 움직임 줄이기면 언제나 없다 — 등장은 띠가, 전직은 화면이 바뀐 것이 말한다. 누르면 곧바로 걷힌다. */
export const useLargeMoment = ({ encounter, climbKey, job, presentationEpoch, reducedMotion, timeScale }: LargeMomentInput): LargeMomentState => {
    // 이번 등반에서 크게 알린 조우 — 등반이 바뀌면 다시 한 번이다
    const [shown, setShown] = useState<{ climbKey: string; serial: number } | null>(null);
    if (encounter && shown?.climbKey !== climbKey) setShown({ climbKey, serial: encounter.serial });
    const first = encounter !== null && (shown?.climbKey !== climbKey || shown.serial === encounter.serial);

    // 직전 직업의 기억 — 처음 렌더와 복원으로 바뀐 직업은 알리지 않는다(`useEncounterBanner`와 같은 규칙)
    const [tracking, setTracking] = useState<ClassTracking>(() => ({ job, epoch: presentationEpoch, name: null, serial: 0 }));
    if (presentationEpoch !== tracking.epoch) {
        setTracking({ job, epoch: presentationEpoch, name: null, serial: tracking.serial });
    } else if (job !== tracking.job) {
        // 움직임 줄이기 동안의 전직은 기억하지 않는다 — 설정을 끈 뒤에 지난 전직이 뜨지 않는다
        const promoted = !reducedMotion && isPromotion(tracking.job, job);
        setTracking({ job, epoch: presentationEpoch, name: promoted ? job ?? null : null, serial: tracking.serial + (promoted ? 1 : 0) });
    }

    const [dismissed, setDismissed] = useState<string | null>(null);
    const moment: LargeMoment | null = reducedMotion ? null
        : first && encounter ? { kind: encounter.kind, name: encounter.name, serial: encounter.serial }
            : tracking.name !== null ? { kind: 'class', name: tracking.name, serial: tracking.serial } : null;
    const key = moment ? `${moment.kind}:${moment.serial}` : null;
    const dismiss = useCallback(() => {
        setDismissed(key);
        // 전직은 한 번 알리면 끝이다 — 다음 보스가 지나간 뒤 다시 뜨지 않는다
        if (key?.startsWith('class:')) setTracking((current) => ({ ...current, name: null }));
    }, [key]);
    useEffect(() => {
        if (key === null) return undefined;
        const timer = window.setTimeout(dismiss, LARGE_MOMENT_MS * timeScale);
        return () => window.clearTimeout(timer);
    }, [key, timeScale, dismiss]);
    return { moment: key !== null && key !== dismissed ? moment : null, coversEncounter: first && !reducedMotion, dismiss };
};
