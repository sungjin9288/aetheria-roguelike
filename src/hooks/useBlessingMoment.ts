import { useEffect, useState } from 'react';
import { CLIMB_BLESSINGS, type ClimbBlessingId } from '../data/climbBlessings';
import { getClimbBlessings } from '../systems/climbBlessing';
import type { Player } from '../types/index.js';

/** 받은 축복의 띠가 머무는 시간 — 유물 획득 띠와 같다(표시 연출 값) */
const BLESSING_BANNER_MS = 1400;

export interface BlessingMoment { readonly id: ClimbBlessingId; readonly name: string; readonly desc: string; readonly serial: number }

interface Tracking { ids: readonly ClimbBlessingId[]; epoch: number; moment: BlessingMoment | null; serial: number }

/** 제단에서 축복을 받은 순간 — 처음 렌더 · 복원 · 등반이 끝나 사라진 것은 알리지 않는다(`useRelicAcquisitionMoment`와 같은 규칙). */
export const useBlessingMoment = (player: Player | null | undefined, presentationEpoch: number): BlessingMoment | null => {
    const ids = getClimbBlessings(player);
    const [tracking, setTracking] = useState<Tracking>(() => ({ ids, epoch: presentationEpoch, moment: null, serial: 0 }));
    if (presentationEpoch !== tracking.epoch) {
        setTracking({ ids, epoch: presentationEpoch, moment: null, serial: tracking.serial });
    } else if (ids.join() !== tracking.ids.join()) {
        const gained = ids.find((id) => !tracking.ids.includes(id));
        const serial = tracking.serial + (gained ? 1 : 0);
        setTracking({ ids, epoch: presentationEpoch, moment: gained ? { id: gained, ...CLIMB_BLESSINGS[gained], serial } : null, serial });
    }
    const serial = tracking.moment?.serial ?? null;
    useEffect(() => {
        if (serial === null) return undefined;
        const timer = window.setTimeout(() => setTracking((current) => (current.moment?.serial === serial ? { ...current, moment: null } : current)), BLESSING_BANNER_MS);
        return () => window.clearTimeout(timer);
    }, [serial]);
    return tracking.epoch === presentationEpoch ? tracking.moment : null;
};
