import type { PixelIconName } from '../ui/pixelIconMaps';
import PixelIcon from '../ui/PixelIcon';
import type { SliceCallout } from '../../utils/sliceCombatView';

const CALLOUT_ICON: Readonly<Record<SliceCallout['id'], PixelIconName>> = { broken: 'diamondBroken', timed: 'shield', guarded: 'shield', felled: 'skull', whiffed: 'shield', countered: 'counterStance' };

interface SliceCalloutsProps {
  callouts: readonly SliceCallout[];
  target: SliceCallout['target'];
}

/**
 * 숲 조각 싸움의 짧은 알림(FOREST_SLICE_SPEC §7) — 강타를 끊었다 · 막아 냈다 · 동료가 쓰러졌다. 그 쪽의 그림 위에 전투 표식과 같은 시간 동안
 * 뜬다. 낭독은 차례 요약(`getCombatAnnouncement`)이 같은 글을 읽는다.
 */
const SliceCallouts = ({ callouts, target }: SliceCalloutsProps) => {
  const list = callouts.filter((callout) => callout.target === target);
  if (list.length === 0) return null;
  return (
    <span data-testid={`slice-callouts-${target}`} aria-hidden="true" className="ae-slice-callouts font-readable">
      {list.map(({ id, text }) => (
        <span key={id} data-slice-callout={id} className={`ae-stone-tag ae-slice-callout is-${id}`}>
          <PixelIcon name={CALLOUT_ICON[id]} />
          {text}
        </span>
      ))}
    </span>
  );
};

export default SliceCallouts;
