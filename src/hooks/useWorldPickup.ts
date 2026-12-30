import { useEffect, useRef, useState } from 'react';
import { getBattlePickup, getChestPickup, getPrayerPickup, type WorldPickup } from '../utils/worldPickup';
import type { PostCombatResult } from '../types/combat';
import type { Player } from '../types/index.js';

/** 주운 것이 머리 위에 머무는 시간 — 표시 연출 값(밸런스가 아니다). 전투 속도 '빠르게'면 절반이다. iPhone 확인에서 다시 정한다. */
export const WORLD_PICKUP_MS = 1600;

/** `serial`은 주울 때마다 오른다 — 같은 것을 두 번 주워도 다시 떠오른다 */
export interface WorldPickupMoment extends WorldPickup {
    readonly serial: number;
}

interface WorldPickupInput {
    /** 넓은 지도 화면의 길 지도가 서 있는가 — 아니면 결과 카드 · 알림이 지금처럼 맡는다 */
    active: boolean;
    /** 상자도 줍는가 — 틀 안의 지도에서 걸으며 벤 싸움만 줍는 동안은 거짓이다(상자는 지금처럼 알림이 맡는다) */
    chests?: boolean;
    /** 묘비 앞의 기도도 보이는가 — 틀 안의 지도도 보인다(기록 줄이 없는 화면에서 골드를 받은 것이 아무 데도 보이지 않는다). 없으면 `active`를 따른다 */
    prayers?: boolean;
    player: Player | null | undefined;
    result: PostCombatResult | null | undefined;
    /** 처치 순간의 박자가 남았다 — 끝난 뒤에 줍는다 */
    held: boolean;
    /** 걸으며 베는 모습이 끝나기를 기다린다 — 그동안은 머무는 시간을 세지 않는다(지도도 그 뒤에 띄운다) */
    waiting?: boolean;
    /** 복원 epoch — 복원으로 바뀐 값은 줍지 않는다 */
    epoch: number;
    timeScale: number;
    /** 결과를 치운다 — 바로 다시 걸을 수 있다 */
    onTaken: () => void;
}

interface Tracking {
    readonly player: Player | null | undefined;
    readonly result: PostCombatResult | null;
    readonly epoch: number;
    readonly moment: WorldPickupMoment | null;
    readonly serial: number;
}

export interface WorldPickupState {
    readonly moment: WorldPickupMoment | null;
    /** 이 결과는 지도에서 줍는다 — 결과 카드를 띄우지 않는다 */
    readonly takesResult: boolean;
}

/** 판단할 것이 없는 승리 · 연 상자를 지도 위에서 줍는 순간 — 판정은 `utils/worldPickup.ts`이고 여기는 직전 값의 기억과 머무는 시간만 갖는다. */
export const useWorldPickup = ({ active, chests = true, prayers = active, player, result, held, waiting = false, epoch, timeScale, onTaken }: WorldPickupInput): WorldPickupState => {
    const [tracking, setTracking] = useState<Tracking>(() => ({ player, result: null, epoch, moment: null, serial: 0 }));
    const battle = active && !held ? getBattlePickup(result, player) : null;
    const taken = battle && result ? result : null;

    // 이전 렌더와 다르면 렌더 중에 바로 갱신한다(`useStageToasts`와 같은 패턴)
    if (epoch !== tracking.epoch) {
        setTracking({ player, result: taken, epoch, moment: null, serial: tracking.serial });
    } else if (player !== tracking.player || taken !== tracking.result) {
        const fresh = taken && taken !== tracking.result ? battle : null;
        const pickup = fresh ?? (prayers ? getPrayerPickup(tracking.player, player) : null) ?? (active && chests && !result ? getChestPickup(tracking.player, player) : null);
        const serial = tracking.serial + (pickup ? 1 : 0);
        setTracking({ player, result: taken, epoch, moment: pickup ? { ...pickup, serial } : tracking.moment, serial });
    }

    const onTakenRef = useRef(onTaken);
    useEffect(() => {
        onTakenRef.current = onTaken;
    });
    useEffect(() => {
        if (taken) onTakenRef.current();
    }, [taken]);

    const serial = tracking.moment?.serial ?? null;
    useEffect(() => {
        if (serial === null || waiting) return undefined;
        const timer = window.setTimeout(() => setTracking((current) => (
            current.moment?.serial === serial ? { ...current, moment: null } : current
        )), WORLD_PICKUP_MS * timeScale);
        return () => window.clearTimeout(timer);
    }, [serial, waiting, timeScale]);

    const shown = tracking.moment?.kind === 'prayer' ? prayers : active;
    return { moment: shown ? tracking.moment : null, takesResult: taken !== null };
};
