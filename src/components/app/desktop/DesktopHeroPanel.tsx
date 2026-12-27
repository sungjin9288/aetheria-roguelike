import { Suspense, lazy, useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';
import { MSG } from '../../../data/messages';
import { DashboardFallback } from '../MobileGameLayout';
import HeroStage from '../../world/HeroStage';
import type { useGameEngine } from '../../../hooks/useGameEngine';
import type { FullStats } from '../../../types/index.js';
import type { InventoryFilterRequest } from '../../../utils/inventoryFilters';

const Dashboard = lazy(() => import('../../Dashboard'));

interface DesktopHeroPanelProps {
    engine: ReturnType<typeof useGameEngine>;
    fullStats: FullStats | null;
    /** 지금 모험 기록을 열 수 있는가 — 전투 · 집중 화면 동안은 무대만 보이고 잠긴다 */
    archiveAvailable: boolean;
    /** 모험 기록을 열어 달라는 요청(초상 · 가방 아이콘) — 이 칸은 늘 열려 있으니 초점만 옮기고 끝낸다 */
    mobileConsoleMode: string;
    setMobileConsoleMode: (mode: string) => void;
    inventoryFilterRequest?: InventoryFilterRequest | null;
}

/**
 * 데스크톱의 영웅 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.10) — 세계가 창을 쓰고, 휴대폰에서 가방 · 초상이 여는 영웅 화면이 오른쪽에 늘 서 있다.
 * 같은 부품 · 같은 게이트다(`openArchive`). 여는 조건도 휴대폰과 같아, 전투나 고를 것이 있는 동안에는 무대만 남고 아래가 잠긴다.
 */
const DesktopHeroPanel = ({
    engine, fullStats, archiveAvailable, mobileConsoleMode, setMobileConsoleMode, inventoryFilterRequest = null,
}: DesktopHeroPanelProps) => {
    const panelRef = useRef<HTMLElement | null>(null);
    useEffect(() => {
        if (mobileConsoleMode !== 'archive') return;
        panelRef.current?.focus({ preventScroll: true });
        setMobileConsoleMode('log');
    }, [mobileConsoleMode, setMobileConsoleMode]);

    return (
        <aside
            ref={panelRef}
            tabIndex={-1}
            data-testid="desktop-hero-panel"
            data-archive-available={archiveAvailable ? 'true' : 'false'}
            aria-label={MSG.SHELL_DESKTOP_ARCHIVE_REGION}
            className="ae-desktop-hero focus-visible:outline-none"
        >
            {archiveAvailable ? (
                <Suspense fallback={<DashboardFallback />}>
                    <Dashboard
                        layout="hero"
                        player={engine.player}
                        grave={engine.grave}
                        sideTab={engine.sideTab}
                        setSideTab={engine.actions.setSideTab}
                        actions={engine.actions}
                        stats={fullStats}
                        quickSlots={engine.quickSlots}
                        runtime={{ syncStatus: engine.syncStatus, gameState: engine.gameState, isAiThinking: engine.isAiThinking, viewport: 'desktop' }}
                        inventoryFilterRequest={inventoryFilterRequest}
                    />
                </Suspense>
            ) : (
                <div className="ae-hero-screen">
                    {engine.player && <HeroStage player={engine.player} stats={fullStats} onOpenEquipment={() => engine.actions.openArchive('equipment')} />}
                    <p data-testid="desktop-archive-locked" className="flex flex-col items-center gap-2 px-6 py-10 text-center font-readable text-[13px] leading-relaxed text-ae-ink-2">
                        <Lock size={18} aria-hidden="true" className="text-ae-ink-3" />
                        {MSG.SHELL_DESKTOP_ARCHIVE_LOCKED_BODY}
                    </p>
                </div>
            )}
        </aside>
    );
};

export default DesktopHeroPanel;
