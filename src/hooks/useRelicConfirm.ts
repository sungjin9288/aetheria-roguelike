import { useEffect, useState, type Dispatch } from 'react';
import { useReducedMotion } from 'framer-motion';
import { AT } from '../reducers/actionTypes';
import type { GameAction } from '../reducers/gameReducer';
import type { Relic } from '../types/index.js';

/**
 * 고른 카드가 확정되기 전 빛나는 시간 — 표시 연출 값(밸런스가 아니다). 2026-10 (감사 GF-08): 카드를 누르면 패널이 그대로
 *   사라져 무엇을 받았는지 보이는 순간이 없었다. 모션 감소 설정에서는 기다리지 않고 바로 받는다.
 */
const RELIC_CONFIRM_BEAT_MS = 200;

/** 고른 유물이 짧게 빛난 뒤 받는다 — 확정 중에는 다른 카드 · 넘기기를 받지 않는다. 받는 판정은 리듀서(ADD_RELIC)다. */
export const useRelicConfirm = (offer: readonly Relic[] | null | undefined, dispatch: Dispatch<GameAction>) => {
    // 확정 중인 카드 — 고른 그 제안 객체가 그대로일 때만 유효하다. 제안이 바뀌거나 화면이 내려가면 타이머가 함께 지워져 지난 제안의 유물을
    //   받지 않는다. 받는 유물은 지금 제안에서 다시 찾는다.
    const [confirming, setConfirming] = useState<{ id: string; offer: readonly Relic[] } | null>(null);
    const prefersReducedMotion = useReducedMotion() === true;
    useEffect(() => {
        if (!confirming || confirming.offer !== offer) return undefined;
        const relic = offer.find((candidate) => candidate.id === confirming.id);
        if (!relic) return undefined;
        const timer = window.setTimeout(() => {
            // 리듀서가 거부해 화면이 남아도 다시 고를 수 있게 확정 표시를 먼저 내린다.
            setConfirming(null);
            dispatch({ type: AT.ADD_RELIC, payload: relic });
        }, RELIC_CONFIRM_BEAT_MS);
        return () => window.clearTimeout(timer);
    }, [confirming, offer, dispatch]);
    const confirmingId = confirming && confirming.offer === offer ? confirming.id : null;

    const take = (relic: Relic) => {
        if (confirmingId || !offer) return;
        if (prefersReducedMotion || !relic.id) {
            dispatch({ type: AT.ADD_RELIC, payload: relic });
            return;
        }
        setConfirming({ id: relic.id, offer });
    };
    const decline = () => {
        if (!confirmingId) dispatch({ type: AT.DECLINE_RELIC });
    };
    return { confirmingId, take, decline };
};
