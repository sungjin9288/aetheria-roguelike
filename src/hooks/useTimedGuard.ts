import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { BALANCE } from '../data/constants';
import { getTimedGuardLead, judgeGuardTiming, type GuardTiming } from '../systems/timedGuard';
import type { Monster, Player } from '../types/index.js';

/** 도는 고리 하나 — 막기를 누른 때 생기고, 다시 누르거나 때가 지나면 사라진다 */
export interface TimedGuardRun {
    readonly serial: number;
    readonly leadMs: number;
}

export interface TimedGuardControl {
    readonly run: TimedGuardRun | null;
    /** 막기를 골랐다 — 고리가 뜨는 차례가 아니면 바로 막는다 */
    readonly begin: () => void;
    /** 고리가 도는 동안의 누름 */
    readonly press: () => void;
}

interface TimedGuardInput {
    player: Player;
    enemy: Monster | null;
    /** 싸우는 중인가 — 끝나면 도는 고리를 버린다 */
    live: boolean;
    onGuard: (timing: GuardTiming | null) => void;
}

/**
 * 맞춰 막기의 고리(TIMED_GUARD_SPEC) — 화면 상태뿐이다. 끝나면 막기를 한 번 보낸다: 맞추면 맞춘 정도와 함께, 아니면 보통 막기다. 일찍 눌러도 그
 * 자리에서 끝나므로 연타로 맞추지 못한다. 고리가 도는 동안 화면을 벗어나면 아무 일도 없던 것이다. 움직임 줄이기면 고리 없이 바로 막는다.
 */
export const useTimedGuard = ({ player, enemy, live, onGuard }: TimedGuardInput): TimedGuardControl => {
    const reducedMotion = Boolean(useReducedMotion());
    const [run, setRun] = useState<TimedGuardRun | null>(null);
    const started = useRef<{ at: number; leadMs: number; timer: number } | null>(null);
    const serial = useRef(0);
    const latest = useRef({ player, enemy, onGuard });
    useEffect(() => { latest.current = { player, enemy, onGuard }; });

    const stop = useCallback(() => {
        if (!started.current) return false;
        window.clearTimeout(started.current.timer);
        started.current = null;
        setRun(null);
        return true;
    }, []);
    const press = useCallback(() => {
        const current = started.current;
        if (!current || !stop()) return;
        latest.current.onGuard(judgeGuardTiming(performance.now() - current.at - current.leadMs));
    }, [stop]);
    const begin = useCallback(() => {
        if (started.current) return;
        const leadMs = reducedMotion ? null : getTimedGuardLead(latest.current.player, latest.current.enemy);
        if (leadMs === null) {
            latest.current.onGuard(null);
            return;
        }
        const timer = window.setTimeout(() => { if (stop()) latest.current.onGuard(null); }, leadMs + BALANCE.TIMED_GUARD.SLIP_MS);
        started.current = { at: performance.now(), leadMs, timer };
        serial.current += 1;
        setRun({ serial: serial.current, leadMs });
    }, [reducedMotion, stop]);

    useEffect(() => { if (!live) stop(); }, [live, stop]);
    useEffect(() => {
        const leave = () => { if (document.hidden) stop(); };
        document.addEventListener('visibilitychange', leave);
        return () => {
            document.removeEventListener('visibilitychange', leave);
            stop();
        };
    }, [stop]);
    // 고리가 도는 동안의 키보드 — 스페이스 · 엔터만 누름이고, 다른 단축키(공격 · 물약)는 받지 않는다
    useEffect(() => {
        if (!run) return undefined;
        const onKey = (event: KeyboardEvent) => {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) press();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [run, press]);

    return { run, begin, press };
};
