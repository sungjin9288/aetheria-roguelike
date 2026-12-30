import { useEffect, useState } from 'react';
import type { Player } from '../types/index.js';

/** 묘비 앞에서 기도하는 시간 — 표시 연출 값(밸런스가 아니다). `index.css`의 `ae-road-kneel`과 같은 길이이고 전투 속도 '빠르게'면 절반이다. */
export const PRAYER_MS = 1200;

const countPrayers = (player: Player | null | undefined): number => Number(player?.stats?.gravePrayers) || 0;

/**
 * 기도하는 박자 — 다른 차원의 묘비 앞에서 기도한 순간부터 잠깐 참이다. 자동 걷기는 끝날 때까지 기다리고, 얻은 것은 그 뒤에 머무는 시간을 센다.
 * 직접 걷는 것은 막지 않는다. 복원(`epoch`)으로 바뀐 수는 기도가 아니다.
 */
export const usePrayerBeat = (player: Player | null | undefined, epoch: number, timeScale: number): boolean => {
    const count = countPrayers(player);
    const [tracking, setTracking] = useState(() => ({ count, epoch, praying: false }));
    if (epoch !== tracking.epoch || count !== tracking.count) {
        setTracking({ count, epoch, praying: epoch === tracking.epoch && count > tracking.count });
    }
    const { praying } = tracking;
    useEffect(() => {
        if (!praying) return undefined;
        const timer = window.setTimeout(() => setTracking((current) => (current.count === count ? { ...current, praying: false } : current)), PRAYER_MS * timeScale);
        return () => window.clearTimeout(timer);
    }, [praying, count, timeScale]);
    return praying;
};
