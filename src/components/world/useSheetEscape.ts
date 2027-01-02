import { useEffect } from 'react';
import { usePlatformBackHandler } from '../../platform/platformBackRegistry';

const OPEN_DIALOG = '[data-overlay-dialog="true"]';
// 시트 위에 뜨는 것(기록 창 30 · 확인 창 40 이상)이 먼저 닫힌다
const SHEET_BACK_PRIORITY = 20;

/**
 * 세계 위로 올라온 시트(시설 · 갈림길)를 Escape · 기기의 뒤로가기로 닫는다 — '뒤로' 단추와 같은 길이다. 갈림길을 고르던 뒤로가기가 앱을 닫지 않는다.
 * 시트 위에 확인 창이 떠 있으면 그 창이 먼저다.
 */
export function useSheetEscape(open: boolean, close: () => void): void {
    usePlatformBackHandler(open, close, SHEET_BACK_PRIORITY);
    useEffect(() => {
        if (!open) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector(OPEN_DIALOG)) return;
            close();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open, close]);
}
