import { LockKeyhole, Route, ScrollText, ShieldAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { MSG } from '../../data/messages';

/** 갈림길 하나 — 이동 판(`control/RouteBoard`)과 지도 탭(`RouteTopology`)이 같은 항목을 그린다. */
export interface RouteEntry {
  name: string;
  levelLabel?: string;
  badge?: string;
  isRecommended?: boolean;
  isMissionRoute?: boolean;
  isBoss?: boolean;
  isLocked?: boolean;
}

export interface RouteMarker {
  Icon: LucideIcon;
  label: string;
}

/** 길의 표식 — 막힌 길 > 임무로 가는 길 > 보스가 나오는 길 > 추천. 하나만 단다. */
export const getRouteMarker = (route: RouteEntry): RouteMarker | null => {
  if (route.isLocked) return { Icon: LockKeyhole, label: MSG.ROUTE_MARKER.locked };
  if (route.isMissionRoute) return { Icon: ScrollText, label: MSG.ROUTE_MARKER.mission };
  if (route.isBoss) return { Icon: ShieldAlert, label: MSG.ROUTE_MARKER.boss };
  if (route.isRecommended) return { Icon: Route, label: MSG.ROUTE_MARKER.recommended };
  return null;
};

/** 길의 둘째 줄 — 레벨과 성격. 표식이 이미 말한 낱말은 되풀이하지 않는다('잠김' · '보스'가 한 칸에 두 번 나왔다). */
export const getRouteMeta = (route: RouteEntry, marker: RouteMarker | null): string => (
  [route.levelLabel, route.isLocked || route.badge === marker?.label ? null : route.badge].filter(Boolean).join(' · ')
);
