import CombatMarkStack from './CombatMarkStack';
import SliceCallouts from './SliceCallouts';
import type { SliceLaneView } from '../../utils/sliceCombatView';

const SIDES = ['hero', 'enemy'] as const;

/**
 * 숲 조각 무대의 알림 줄(FOREST_SLICE_SPEC §7) — 생명 막대 바로 위, 왼쪽이 나 · 오른쪽이 적이다. 다음 판단이 읽는 예고는 적 머리 위에 언제나
 * 그대로 있고, 지나간 차례의 일(강타 끊음 · 받아냄 · 동료 쓰러짐 · 표식)은 이 줄에만 뜬다.
 */
const SliceLane = ({ lane }: { lane: SliceLaneView }) => (
  lane.callouts.length + lane.marks.length === 0 ? null : (
    <div data-testid="slice-lane" className="ae-slice-lane">
      {SIDES.map((side) => (
        <div key={side} className={`ae-slice-lane-side is-${side}`}>
          <SliceCallouts callouts={lane.callouts} target={side} />
          <CombatMarkStack marks={lane.marks} target={side} />
        </div>
      ))}
    </div>
  )
);

export default SliceLane;
