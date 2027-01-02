import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { STAGE_MEETING_HEAVY_MS, STAGE_MEETING_MS } from '../data/combatStage';

/**
 * 2026-12 만나는 순간 — 적이 없던 무대에 적이 나타난 그 한 번만 참이다(지도에서 다가가고 적이 튀어나온다).
 * 쓰러뜨린 적의 자리에 곧바로 다른 종이 선 때(마왕 뒤의 진 보스)도 만남이다 — 종(`species`)으로 보므로 2페이즈의 이름 바꿈은 아니다.
 * 처음 그린 화면과 복원(`epoch`가 바뀐 렌더)에 이미 있던 적은 만난 것이 아니다 — 기준으로만 잡는다. 움직임 줄이기면 언제나 거짓이다.
 * 입력을 막지 않는다: 그 사이 차례가 지나가면(`turnKey`가 바뀌면) 곧바로 끝난다.
 */
export interface MeetingState {
    epoch: number;
    live: boolean;
    species?: string;
    /** 몇 번째 만남인가 — 타이머가 지난 만남을 닫지 않게 한다 */
    count: number;
    open: boolean;
    turnKey: string | null;
}

export interface StageMeetingInput {
    /** 살아 있는 적이 무대에 있다 */
    live: boolean;
    /** 무대에 선 적의 종(`baseName`) — 넘기지 않으면 적이 바뀐 것은 보지 않는다 */
    species?: string;
    /** 정예 · 우두머리 · 보스 — 조금 더 길다 */
    heavy: boolean;
    epoch: number;
    turnKey: string | null;
    timeScale: number;
}

/** 다음 렌더의 만남 — 적이 없다가(또는 앞의 적이 쓰러진 뒤) 나타났거나 다른 종으로 바뀐 렌더에서만 열린다. 바뀐 것이 없으면 같은 객체다. */
export const advanceStageMeeting = (state: MeetingState, { live, species, epoch, turnKey }: Pick<StageMeetingInput, 'live' | 'species' | 'epoch' | 'turnKey'>): MeetingState => {
    if (state.epoch !== epoch) return { epoch, live, species, count: state.count, open: false, turnKey };
    if (live && (!state.live || state.species !== species)) return { epoch, live, species, count: state.count + 1, open: true, turnKey };
    if (live !== state.live) return { ...state, live, open: false };
    if (state.open && state.turnKey !== turnKey) return { ...state, open: false };
    return state;
};

export const useStageMeeting = (input: StageMeetingInput): boolean => {
    const reducedMotion = Boolean(useReducedMotion());
    const [state, setState] = useState<MeetingState>(() => ({
        epoch: input.epoch, live: input.live, species: input.species, count: 0, open: false, turnKey: input.turnKey,
    }));
    // 적이 나타난 렌더에서 바로 참이어야 한다 — 한 프레임 늦으면 다 선 무대가 번쩍 보인 뒤 연출이 시작된다.
    const current = advanceStageMeeting(state, input);
    if (current !== state) setState(current);
    const { open, count } = current;
    const durationMs = (input.heavy ? STAGE_MEETING_HEAVY_MS : STAGE_MEETING_MS) * input.timeScale;
    useEffect(() => {
        if (!open) return undefined;
        const timer = setTimeout(() => setState((now) => (now.count === count ? { ...now, open: false } : now)), durationMs);
        return () => clearTimeout(timer);
    }, [open, count, durationMs]);
    return open && !reducedMotion;
};
