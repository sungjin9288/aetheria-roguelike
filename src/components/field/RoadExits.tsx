import { Lock } from 'lucide-react';
import type { CSSProperties } from 'react';
import { MSG } from '../../data/messages';
import type { FieldRoadLayout } from '../../types/fieldRoad';
import type { FieldSummitView } from '../../utils/fieldNodeView';

/**
 * 꼭대기 마당에서 걸어 나가는 길의 이름표(2026-12, ONE_WORLD_PLAN §4.5) — 푯말 위의 지역 이름이고, 누르면 그 길 끝까지 걸어가 떠난다.
 * 들어갈 수 없는 지역은 자물쇠를 달고, 걸어가면 까닭을 말한다(리듀서의 거부 줄). 화면 읽기에는 까닭까지 읽어 준다.
 */
const RoadExits = ({ road, exits, positionOf, open, onSelect, isPointerClick }: {
    road: FieldRoadLayout;
    exits: FieldSummitView['exits'];
    positionOf: (tile: number) => CSSProperties;
    /** 마당에 올랐다 — 그 전에는 이름만 보인다 */
    open: boolean;
    onSelect: (tile: number) => void;
    isPointerClick: (event: { readonly detail: number; readonly timeStamp: number }) => boolean;
}) => (road.exits ?? []).map(({ to, tile }) => {
    const exit = exits.find((entry) => entry.to === to);
    if (!exit) return null;
    const label = MSG.FIELD_SUMMIT_EXIT(exit.name);
    return (
        <button
            key={to}
            type="button"
            data-testid="field-summit-exit"
            data-exit-to={to}
            data-exit-blocked={exit.blockedText ? 'true' : undefined}
            aria-label={exit.blockedText ? `${label} — ${exit.blockedText}` : label}
            disabled={!open}
            onClick={(event) => { if (!isPointerClick(event)) onSelect(tile); }}
            className="ae-road-exit"
            style={positionOf(tile)}
        >
            <span className="ae-road-exit-name font-readable">
                {exit.blockedText && <Lock size={11} aria-hidden="true" />}
                {exit.name}
            </span>
        </button>
    );
});

export default RoadExits;
