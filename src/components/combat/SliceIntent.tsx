import { MSG } from '../../data/messages.js';
import type { PixelIconName } from '../ui/pixelIconMaps';
import PixelIcon from '../ui/PixelIcon';
import type { SliceIntentKind, SliceIntentView } from '../../utils/sliceCombatView';

const INTENT_ICON: Readonly<Record<SliceIntentKind, PixelIconName>> = { attack: 'sword', heavy: 'hammer', guard: 'shield', counter: 'counterStance', stunned: 'star', broken: 'diamondBroken' };

/**
 * 숲 조각 싸움의 확정 예고(FOREST_SLICE_SPEC §7) — 적 머리 위의 그림과 숫자. 세 행동은 색만이 아니라 모양으로도 갈린다: 공격은 둥근 판의 검,
 * 강타는 마름모의 망치, 방어 자세는 방패 모양 판이다. 강타에는 끊는 데 필요한 피해가 붙는다. 우두머리가 기절했거나 강타가 끊겨도 동료가
 * 남았으면 그 피해를 말한다. 정보만이다(Wave 88).
 */
const SliceIntent = ({ view }: { view: SliceIntentView }) => (
  <div
    role="img"
    data-testid="enemy-intent"
    data-intent-kind={view.kind}
    aria-label={view.aria}
    className={`ae-stone-tag ae-slice-intent is-${view.kind} font-readable`}
  >
    <span aria-hidden="true" className="ae-slice-intent-mark"><PixelIcon name={INTENT_ICON[view.kind]} scale={2} /></span>
    <span aria-hidden="true" className="ae-slice-intent-text">
      <span className="ae-slice-intent-line">
        <span data-testid="enemy-intent-label">{view.name}</span>
        {view.fromPack && <span data-testid="enemy-intent-source" className="ae-slice-intent-source">· {MSG.SLICE_INTENT_FROM_PACK}</span>}
        {view.ifStruck && <span data-testid="enemy-intent-if-struck" className="ae-slice-intent-source">{MSG.SLICE_INTENT_IF_STRUCK}</span>}
        {view.hit !== null && <b data-testid="enemy-intent-hit" className="ae-slice-intent-hit tabular-nums">{view.hit}</b>}
      </span>
      {view.breakDamage !== null && (
        <span data-testid="enemy-intent-break" className="ae-slice-intent-break tabular-nums">
          <PixelIcon name="diamondBrokenSmall" />
          {MSG.SLICE_BREAK_NEED(view.breakDamage)}
        </span>
      )}
      {view.status && <span data-testid="enemy-intent-status" className="ae-slice-intent-status">{view.status}</span>}
    </span>
  </div>
);

export default SliceIntent;
