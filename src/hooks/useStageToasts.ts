import { useEffect, useState } from 'react';
import { getStageToasts, STAGE_TOAST_MAX, type StageToast, type StageToastContext } from '../utils/stageToast';
import type { Player } from '../types/index.js';

/**
 * 표식 하나가 머무는 시간 — 표시 연출 값(밸런스가 아니다). 근거가 없어 유물 획득 띠(1.4초)보다 조금 길게 두고
 * 실기기 테스트에서 다시 정한다(설계 §2-4).
 */
export const STAGE_TOAST_HOLD_MS = 1800;

/** 떠 있는 표식 — `serial`은 새 표식마다 오른다(같은 이름을 두 번 얻어도 다른 표식). */
export interface StageToastMoment extends StageToast {
    serial: number;
}

interface StageToastTracking {
    player: Player | null | undefined;
    epoch: number;
    toasts: StageToastMoment[];
    serial: number;
}

/**
 * 무대 알림층의 표식 목록 — 2026-12 V1. 판정은 `getStageToasts`(직전 · 지금 플레이어 비교)이고 여기는 직전 플레이어의 기억 ·
 * 표식마다의 해제 타이머만 갖는다. 처음 렌더와 복원(`presentationEpoch`가 바뀐 렌더)은 알리지 않고 떠 있던 표식도 내린다.
 * 기록 줄은 남기지 않는다.
 */
export const useStageToasts = (
    player: Player | null | undefined,
    presentationEpoch: number,
    context: StageToastContext = {},
): StageToastMoment[] => {
    const [tracking, setTracking] = useState<StageToastTracking>(() => ({
        player,
        epoch: presentationEpoch,
        toasts: [],
        serial: 0,
    }));

    // 이전 렌더와 다르면 렌더 중에 바로 갱신한다(React의 "이전 props에서 상태 도출" 패턴 — `useRelicAcquisitionMoment`와 같다).
    if (presentationEpoch !== tracking.epoch) {
        setTracking({ player, epoch: presentationEpoch, toasts: [], serial: tracking.serial });
    } else if (player !== tracking.player) {
        const fresh = getStageToasts(tracking.player, player, context);
        const moments = fresh.map((toast, index) => ({ ...toast, serial: tracking.serial + index + 1 }));
        setTracking({
            player,
            epoch: presentationEpoch,
            toasts: [...tracking.toasts, ...moments].slice(-STAGE_TOAST_MAX),
            serial: tracking.serial + moments.length,
        });
    }

    const oldest = tracking.toasts[0]?.serial ?? null;
    useEffect(() => {
        if (oldest === null) return undefined;
        const timer = window.setTimeout(() => {
            setTracking((current) => ({ ...current, toasts: current.toasts.filter((toast) => toast.serial !== oldest) }));
        }, STAGE_TOAST_HOLD_MS);
        return () => window.clearTimeout(timer);
    }, [oldest]);

    if (tracking.epoch !== presentationEpoch) return [];
    return tracking.toasts;
};
