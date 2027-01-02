import { Suspense, lazy, type ReactNode } from 'react';
import { DashboardFallback } from '../MobileGameLayout';
import type { useGameEngine } from '../../../hooks/useGameEngine';
import type { FullStats } from '../../../types/index.js';
import type { InventoryFilterRequest } from '../../../utils/inventoryFilters';

// 휴대폰은 이 칸을 그리지 않는다 — 내려받지도 않는다
const DesktopHeroPanel = lazy(() => import('./DesktopHeroPanel'));

interface DesktopWorldFrameProps {
    /** 데스크톱 폭에서 넓은 지도 화면을 쓰는가 — 아니면 자식을 그대로 그린다(휴대폰) */
    active: boolean;
    /** 지금 세계가 가장자리까지 그려지는가 — 아니면(이야기 삽화 · 결과 화면) 여백을 둔다 */
    bleed: boolean;
    engine: ReturnType<typeof useGameEngine>;
    fullStats: FullStats | null;
    archiveAvailable: boolean;
    mobileConsoleMode: string;
    setMobileConsoleMode: (mode: string) => void;
    inventoryFilterRequest?: InventoryFilterRequest | null;
    children: ReactNode;
}

/** 데스크톱의 두 칸(2026-12, ONE_WORLD_PLAN §4.10) — 왼쪽은 휴대폰과 같은 세계 화면, 오른쪽은 늘 서 있는 영웅 화면이다. */
const DesktopWorldFrame = ({ active, bleed, children, ...panel }: DesktopWorldFrameProps) => (active ? (
    <div data-testid="desktop-world" className="ae-desktop-world">
        <div className={`ae-desktop-world-view${bleed ? '' : ' is-framed'}`}>{children}</div>
        <Suspense fallback={<div className="ae-desktop-hero"><DashboardFallback /></div>}>
            <DesktopHeroPanel {...panel} />
        </Suspense>
    </div>
) : <>{children}</>);

export default DesktopWorldFrame;
