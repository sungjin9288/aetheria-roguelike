import { useEffect, useState } from 'react';
import { getStageToasts, STAGE_TOAST_MAX, type StageToast, type StageToastContext } from '../utils/stageToast';
import type { Player } from '../types/index.js';

/**
 * 표식 하나가 머무는 시간 — 표시 연출 값(밸런스가 아니다). 근거가 없어 유물 획득 띠(1.4초)보다 조금 길게 두고
 * 실기기 테스트에서 다시 정한다(설계 §2-4).
 */
export const STAGE_TOAST_HOLD_MS = 1800;

/**
 * 이만큼 보인 표식은 가려져도(다음 전투 · 더 큰 띠) 본 것으로 친다 — 다시 띄우지 않는다. 빠르게 이어 싸우면 전투 사이마다
 * 같은 표식이 처음부터 다시 깜박였다.
 */
const STAGE_TOAST_SEEN_MS = 500;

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
 *
 * `held`면 표식을 쌓아 두고 보이지 않는다(머무는 시간도 흐르지 않는다) — 싸우는 동안과 더 큰 순간 띠(레벨 상승 · 보스 등장 · 유물)가
 * 떠 있는 동안이다. 한꺼번에 띄우던 동안 업적 알약 셋과 띠 둘이 적과 생명 막대를 가렸다.
 */
export const useStageToasts = (
    player: Player | null | undefined,
    presentationEpoch: number,
    context: StageToastContext = {},
    held = false,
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
        if (oldest === null || held) return undefined;
        const dismiss = () => setTracking((current) => (
            current.toasts.some((toast) => toast.serial === oldest)
                ? { ...current, toasts: current.toasts.filter((toast) => toast.serial !== oldest) }
                : current
        ));
        const shownAt = Date.now();
        const timer = window.setTimeout(dismiss, STAGE_TOAST_HOLD_MS);
        return () => {
            window.clearTimeout(timer);
            if (Date.now() - shownAt >= STAGE_TOAST_SEEN_MS) dismiss();
        };
    }, [oldest, held]);

    if (held || tracking.epoch !== presentationEpoch) return [];
    return tracking.toasts;
};
