import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { MEDIUM_MOMENT_MS, advanceMediumMoment, getMediumMomentMark, startMediumMoments, type MediumMoment, type MediumMomentInput } from '../utils/momentScale';
import type { Player } from '../types/index.js';

interface UseMediumMomentInput extends Pick<MediumMomentInput, 'epoch' | 'climbKey' | 'clear'> {
    player: Player | null | undefined;
}

/**
 * 지금 보일 중간 크기의 순간(레벨 · 축복 · 유물, 설계서 L4) — 없으면 null이다. 판정은 `advanceMediumMoment`이고 여기는 직전 값의 기억과 머무는 시간만
 * 갖는다. 전투 동안 내려가는 지도 화면이 아니라 늘 떠 있는 쪽(`useFieldMap`)이 부른다 — 지도가 기억하면 전투로 오른 레벨이 '처음 값'이 된다.
 * 움직임 줄이기에서는 언제나 null이다.
 */
export const useMediumMoment = ({ player, epoch, climbKey, clear }: UseMediumMomentInput): MediumMoment | null => {
    const reducedMotion = useReducedMotion() === true;
    const mark = getMediumMomentMark(player);
    const [tracking, setTracking] = useState(() => startMediumMoments(mark, epoch));
    // 이전 렌더와 다르면 렌더 중에 바로 갱신한다(`useStageToasts`와 같은 패턴)
    const next = advanceMediumMoment(tracking, { mark, epoch, climbKey, clear });
    if (next !== tracking) setTracking(next);

    const serial = tracking.moment?.serial ?? null;
    useEffect(() => {
        if (serial === null) return undefined;
        const timer = window.setTimeout(() => {
            setTracking((current) => (current.moment?.serial === serial ? { ...current, moment: null } : current));
        }, MEDIUM_MOMENT_MS);
        return () => window.clearTimeout(timer);
    }, [serial]);
    return reducedMotion ? null : tracking.moment;
};
