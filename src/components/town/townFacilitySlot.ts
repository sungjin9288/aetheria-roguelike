import { createContext, useContext } from 'react';

/**
 * 살아 있는 마을(2026-12 컨셉 E) — 마을 무대가 시설 배지 자리를 열고, 조작판이 그 자리에 시설 단추를 그린다(portal).
 *   단추 · 동작은 조작판(`buildControlButtons`)이 그대로 소유한다 — 무대는 자리만 내준다.
 *   자리가 없으면(무대가 비켜선 이야기 기록 · 데스크톱 · 무대가 없는 화면) 조작판은 접히는 '마을 시설' 묶음을 그린다.
 *   그래서 마을 시설의 입구는 언제나 화면에 하나다.
 */
export interface TownFacilitySlot {
  slot: HTMLElement | null;
  setSlot: (element: HTMLElement | null) => void;
}

export const TownFacilitySlotContext = createContext<TownFacilitySlot | null>(null);

export const useTownFacilitySlot = (): TownFacilitySlot | null => useContext(TownFacilitySlotContext);
