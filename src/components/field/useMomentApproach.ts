import { useEffect, type RefObject } from 'react';
import { MOMENT_APPROACH_MS, MOMENT_APPROACH_SCALE, type MediumMoment } from '../../utils/momentScale';

interface MomentApproachInput {
    /** 굴리는 칸 — 통째로 커졌다 돌아온다 */
    scrollRef: RefObject<HTMLElement | null>;
    heroRef: RefObject<HTMLElement | null>;
    moment: MediumMoment | null;
    /** 전투 속도 설정의 배율 */
    timeScale: number;
}

/** 중간 크기의 순간에 화면이 주인공에게 다가갔다 물러난다(설계서 L4). 걷기의 초점 · 굴림은 건드리지 않는다. */
export const useMomentApproach = ({ scrollRef, heroRef, moment, timeScale }: MomentApproachInput): void => {
    const serial = moment?.serial ?? null;
    useEffect(() => {
        const box = scrollRef.current;
        const hero = heroRef.current;
        if (serial === null || !box || !hero || typeof box.animate !== 'function') return undefined;
        const frame = box.getBoundingClientRect();
        const at = hero.getBoundingClientRect();
        const transformOrigin = `${at.left + at.width / 2 - frame.left}px ${at.top + at.height / 2 - frame.top}px`;
        const near = { transform: `scale(${MOMENT_APPROACH_SCALE})`, transformOrigin };
        const far = { transform: 'scale(1)', transformOrigin };
        const approach = box.animate(
            [{ ...far, easing: 'cubic-bezier(.2,.8,.2,1)' }, { ...near, offset: 0.3 }, { ...near, offset: 0.62, easing: 'ease-in-out' }, far],
            { duration: MOMENT_APPROACH_MS * timeScale },
        );
        return () => approach.cancel();
    }, [serial, timeScale, scrollRef, heroRef]);
};
