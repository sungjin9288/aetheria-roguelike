import { createContext, useContext } from 'react';
import type { TimedGuardControl } from '../../hooks/useTimedGuard';

/** 맞춰 막기의 고리 — 막기 단추(조작판)가 열고 무대가 그린다. 싸움 화면 밖(시험 렌더 등)에서는 null이고 막기는 바로 나간다. */
export const TimedGuardContext = createContext<TimedGuardControl | null>(null);

export const useTimedGuardControl = (): TimedGuardControl | null => useContext(TimedGuardContext);
