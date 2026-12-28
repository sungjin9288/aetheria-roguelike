import { useCallback, useMemo, useState } from 'react';
import type { ClimbBlessingId } from '../../data/climbBlessings';
import { getAltarOffer } from '../../systems/fieldClimb';
import type { Player } from '../../types/index.js';

export interface AltarSheetState {
    /** 고르기를 기다리는 축복 — 없으면 null */
    offer: ClimbBlessingId[] | null;
    /** 시트가 열려 있는가 — 닫아 두어도 `offer`는 남고, 화면은 다시 여는 단추를 세운다 */
    open: boolean;
    close: () => void;
    reopen: () => void;
}

/**
 * 숲 조각의 제단 시트가 열려 있는가 — 제단을 밟으면 열리고, Escape · 뒤로가기로 닫아도 고르기는 그대로 남는다(고르기 전에는 걷지 못한다).
 * 닫아 둔 것은 그 지도 · 그 노드의 것이라 다음 제단은 다시 열린 채로 나온다. 화면 상태다(세이브 밖 — 다시 불러오면 열려 있다).
 */
export const useAltarSheet = (player: Player): AltarSheetState => {
    const offer = useMemo(() => getAltarOffer(player), [player]);
    const field = player.fieldMap;
    const key = offer && field ? `${field.seed}:${field.pos}` : null;
    const [closedKey, setClosedKey] = useState<string | null>(null);
    const close = useCallback(() => setClosedKey(key), [key]);
    const reopen = useCallback(() => setClosedKey(null), []);
    return { offer, open: key !== null && closedKey !== key, close, reopen };
};
