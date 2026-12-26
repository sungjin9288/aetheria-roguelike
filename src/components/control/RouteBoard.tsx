import { ChevronLeft, CircleHelp, LockKeyhole, Undo2 } from 'lucide-react';
import ActionButton from '../ui/ActionButton';
import type { MoveRecommendation } from '../../utils/adventureGuide';
import { getRegionSceneArt } from '../../utils/sceneArt';
import { MSG } from '../../data/messages';
import { getRouteMarker, getRouteMeta, type RouteEntry } from './routeMarker';

interface RouteBoardProps {
  routes: RouteEntry[];
  recommendation: MoveRecommendation | null;
  blindMap: boolean;
  onSelect: (route: RouteEntry) => void;
  onCancel: () => void;
}

/**
 * 갈림길 고르기 — 칸마다 그 지역의 큰 그림(사건 삽화와 같은 그림)이고, 지금 서 있는 곳은 위쪽 무대가 그대로 보인다.
 *   막힌 길은 자물쇠와 들어갈 수 있는 레벨만 말한다. 길 잃은 여행이면 이름 · 그림 · 레벨을 가린다(Wave 62).
 *   아래 줄은 뒤로 단추와 추천한 길의 이유 · 귀환이다(안내 문구 계약 — 추천의 글은 그리는 곳에서만 만든다).
 */
const RouteBoard = ({ routes, recommendation, blindMap, onSelect, onCancel }: RouteBoardProps) => {
  const recommendedIndex = routes.findIndex((route) => route.isRecommended);
  const guide = recommendedIndex >= 0 && recommendation?.isRecommended ? recommendation : null;

  return (
    <section data-testid="control-route-board" aria-label={MSG.ROUTE_BOARD_ARIA} className="ae-card is-quiet ae-route-board font-readable">
      <div data-testid="control-route-topology" data-route-count={routes.length} className="ae-route-choices">
        {routes.map((route, index) => {
          const marker = getRouteMarker(route);
          const scene = blindMap ? null : getRegionSceneArt(route.name);
          const displayName = blindMap ? MSG.BLIND_MAP_ROUTE_CHOICE(index + 1) : route.name;
          const meta = blindMap ? MSG.BLIND_MAP_ROUTE_UNKNOWN : getRouteMeta(route, marker);
          return (
            <button
              key={route.name}
              type="button"
              data-testid={`control-route-option-${route.name}`}
              data-scene-key={scene?.key}
              aria-label={[displayName, marker?.label, meta].filter(Boolean).join(', ')}
              disabled={route.isLocked}
              onClick={() => onSelect(route)}
              className={`ae-route-choice ${route.isMissionRoute ? 'is-mission' : ''} ${route.isBoss ? 'is-boss' : ''} ${route.isLocked ? 'is-locked' : ''}`}
            >
              {scene
                ? <img src={scene.src} alt="" draggable={false} decoding="async" className="ae-route-choice-art" />
                : <CircleHelp size={26} aria-hidden="true" className="ae-route-choice-unknown" />}
              {marker && !route.isLocked && (
                <span className="ae-route-choice-marker aether-type-label">
                  <marker.Icon size={12} aria-hidden="true" />
                  {marker.label}
                </span>
              )}
              <span className="ae-route-choice-text">
                <strong className="ae-route-choice-name aether-type-body">{displayName}</strong>
                <span className="ae-route-choice-meta aether-type-meta">
                  {route.isLocked && <LockKeyhole size={12} aria-hidden="true" className="shrink-0" />}
                  {meta}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <ActionButton
          variant="ghost"
          data-testid="control-move-cancel"
          onClick={onCancel}
          icon={<ChevronLeft size={16} />}
          label={MSG.UI_BACK}
          className="shrink-0"
        />
        {guide && (
          <div data-testid="control-route-guide" className="min-w-0 flex-1 aether-type-meta text-ae-ink-2">
            <p className="font-semibold text-ae-ether-hi">
              {MSG.ROUTE_GUIDE_TITLE(blindMap ? MSG.BLIND_MAP_ROUTE_CHOICE(recommendedIndex + 1) : guide.name)}
            </p>
            <p>
              {guide.reason}
              <span className="ml-2 inline-flex items-center gap-1 whitespace-nowrap text-ae-ink-3">
                <Undo2 size={12} aria-hidden="true" className="shrink-0" />
                <span className="sr-only">{MSG.ROUTE_RETURN_LABEL}</span>
                {guide.routePlan.returnLabel}
              </span>
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

export default RouteBoard;
