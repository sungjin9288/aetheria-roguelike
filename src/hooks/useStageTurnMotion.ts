import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { CombatFeedback } from '../types/index.js';
import { getCounterStagger } from '../utils/combatPresentation';
import { STAGE_LEAP_LAND } from '../data/combatStage';
import type { FoeMotionId } from '../data/foeMotion';
import type { HeroPose, MonsterPose } from '../data/spriteSheets';
import {
    getLungeMove, getRecoilMove, getStagePoseCues, getStageTurnMotion, isStageCast, type StageMove, type StagePoseCue,
} from '../utils/combatStageMotion';

/**
 * 2026-12 싸우는 동작 — 새 차례(`feedback.key`)마다 때린 쪽이 나서고, 맞는 순간 둘이 함께 멈췄다가 맞은 쪽이 밀린다.
 * 시간 · 거리는 `utils/combatStageMotion`이 정하고 여기서는 그 틀을 요소에 건다. 움직이는 것은 그림뿐이다 — 상태 · 입력을 건드리지 않는다.
 * 처음 그린 화면과 복원에 있던 기록은 기준으로만 잡는다. 움직임 줄이기면 걸지 않는다.
 */
export interface StageTurnMotionInput {
    feedback: CombatFeedback | null;
    epoch: number;
    timeScale: number;
    enemyMaxHp: number;
    playerMaxHp: number;
    /** 무대의 적이 쓰러진 적인가 · 방어하거나 힘을 모으고 있는가(`StageTurnInput`) */
    defeated: boolean;
    enemyHeld: boolean;
    /** 때리러 나가는 거리 · 한 칸의 CSS px */
    reach: number;
    cell: number;
    /** 만나는 순간의 길이(ms, 배율이 곱해져 있다) — 만나는 중이 아니면 0 */
    meetingMs: number;
    /** 이 적의 이번 공격 분류(`getFoeAct`) — 표에 없는 종이면 없다 */
    foeMotion?: FoeMotionId;
}

/** 이번 차례에 적이 실제로 덤볐다 — 언제부터(ms, 배율이 곱해져 있다), 맞혔는가(피했으면 거짓) */
export interface PlayedFoeStrike {
    startMs: number;
    hit: boolean;
}

export interface StageActorRefs {
    hero: RefObject<HTMLSpanElement | null>;
    enemy: RefObject<HTMLSpanElement | null>;
    poses: StagePoses;
    /** 지금 효과를 그릴 차례의 열쇠 — 처음 그린 화면 · 복원에 있던 차례는 없다. 움직임 줄이기에서도 준다(CSS가 끝 모습만 보인다). */
    playedKey: string | null;
    /** 그 차례의 적 공격 — 적이 때리지 않은 차례(방어 · 충전 · 지속 피해뿐)에는 없다 */
    playedFoe: PlayedFoeStrike | null;
}

export interface StagePoses {
    hero: HeroPose;
    enemy: MonsterPose;
}

const READY: StagePoses = { hero: 'ready', enemy: 'ready' };

const play = (node: HTMLElement | null, move: StageMove | null): Animation | null => {
    if (!node || !move || typeof node.animate !== 'function') return null;
    return node.animate(move.frames.map((frame) => ({ ...frame })), { delay: move.delay, duration: move.duration });
};

export const useStageTurnMotion = (input: StageTurnMotionInput): StageActorRefs => {
    const reducedMotion = Boolean(useReducedMotion());
    const hero = useRef<HTMLSpanElement | null>(null);
    const enemy = useRef<HTMLSpanElement | null>(null);
    const seen = useRef<{ epoch: number; key: string | null }>({ epoch: input.epoch, key: input.feedback?.key ?? null });
    const running = useRef<Animation[]>([]);
    const [posed, setPosed] = useState<{ epoch: number; poses: StagePoses }>({ epoch: input.epoch, poses: READY });
    const [played, setPlayed] = useState<{ key: string | null; foe: PlayedFoeStrike | null }>({ key: null, foe: null });
    const timers = useRef<number[]>([]);
    const latest = useRef(input);
    const clearTimers = useCallback(() => {
        timers.current.forEach((timer) => window.clearTimeout(timer));
        timers.current = [];
    }, []);
    /** 시간표대로 자세를 바꾼다 — 앞 차례의 남은 자세는 먼저 푼다(빨리 누르면 앞 차례가 끝나기 전에 다음 차례가 온다). */
    const schedule = useCallback((epoch: number, cues: readonly StagePoseCue[]) => {
        clearTimers();
        const change = (next: Partial<StagePoses>) => setPosed((prev) => ({ epoch, poses: { ...(prev.epoch === epoch ? prev.poses : READY), ...next } }));
        timers.current = [
            window.setTimeout(() => change(READY), 0),
            ...cues.map(({ atMs, actor, pose }) => window.setTimeout(() => change({ [actor]: pose }), atMs)),
        ];
    }, [clearTimers]);
    useEffect(() => clearTimers, [clearTimers]);
    useEffect(() => { latest.current = input; });

    const key = input.feedback?.key ?? null;
    useEffect(() => {
        const { feedback, epoch, timeScale, enemyMaxHp, playerMaxHp, defeated, enemyHeld, reach, cell, foeMotion } = latest.current;
        const isNew = seen.current.epoch === epoch && seen.current.key !== key;
        seen.current = { epoch, key };
        if (!isNew || !feedback) return;
        const { delayMs } = getCounterStagger(feedback, reducedMotion, timeScale);
        const turn = getStageTurnMotion({ feedback, enemyMaxHp, playerMaxHp, defeated, enemyHeld, counterDelayMs: delayMs, timeScale, foeMotion });
        const foe = turn.enemy ? { startMs: turn.enemy.delayMs, hit: turn.enemy.push > 0 } : null;
        const shown = window.setTimeout(() => setPlayed({ key: feedback.key, foe }), 0);
        if (reducedMotion) return () => window.clearTimeout(shown);
        running.current.forEach((animation) => animation.cancel());
        running.current = [
            turn.hero && play(hero.current, getLungeMove(turn.hero, reach)),
            turn.hero && play(enemy.current, getRecoilMove(turn.hero, turn.hero.push * cell)),
            turn.enemy && play(enemy.current, getLungeMove(turn.enemy, -reach)),
            turn.enemy && play(hero.current, getRecoilMove(turn.enemy, -turn.enemy.push * cell)),
        ].filter((animation): animation is Animation => Boolean(animation));
        schedule(epoch, getStagePoseCues(turn, { cast: isStageCast(feedback), defeated, timeScale, motion: feedback.act?.motion }));
        return () => window.clearTimeout(shown);
    }, [key, input.epoch, reducedMotion, schedule]);

    const { meetingMs } = input;
    useEffect(() => {
        if (meetingMs <= 0 || reducedMotion) return;
        schedule(latest.current.epoch, [
            { atMs: 0, actor: 'enemy', pose: 'attack' },
            { atMs: meetingMs * STAGE_LEAP_LAND, actor: 'enemy', pose: 'ready' },
        ]);
    }, [meetingMs, reducedMotion, schedule]);

    return { hero, enemy, poses: posed.epoch === input.epoch ? posed.poses : READY, playedKey: played.key, playedFoe: played.foe };
};
