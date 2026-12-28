import { useMemo, type CSSProperties } from 'react';
import { MonsterSprite, StageActor } from './StageActor';
import { boxStyle } from './stageActorStyle';
import { STAGE_COMPANION_STAGGER_MS } from '../../data/combatStage';
import { getStageCompanions, type CombatStageLayout, type StageArtSpec } from '../../utils/combatStageLayout';
import type { SlicePackView } from '../../utils/sliceCombatView';
import type { Monster } from '../../types/index.js';

interface StagePackProps {
  enemy: Monster;
  pack: SlicePackView;
  layout: CombatStageLayout;
  spec: StageArtSpec | null;
  stageWidth: number;
}

/**
 * 숲 조각의 무리(FOREST_SLICE_SPEC §7) — 우두머리 옆에 작게 선 같은 종의 동료. 이번 차례에 쓰러진 동료는 그 자리에서 한 번 튀었다 사라지고,
 * 다음 차례에는 없다. 그림만이다 — 수와 피해는 예고 · 생명 막대 옆의 표시가 말한다.
 */
const StagePack = ({ enemy, pack, layout, spec, stageWidth }: StagePackProps) => {
  const spots = useMemo(() => getStageCompanions(layout, spec, stageWidth), [layout, spec, stageWidth]);
  return (
    <>
      {spots.slice(0, pack.left + pack.felled).map((actor, index) => {
        const felled = index >= pack.left;
        return (
          <div
            // 자리가 곧 그 동료다 — 뒤의 자리부터 쓰러진다
            key={index}
            data-testid="combat-stage-companion"
            data-companion-felled={felled ? 'true' : undefined}
            data-floating={actor.lift > 0 ? 'true' : undefined}
            aria-hidden="true"
            className={`ae-stage-companion${felled ? ' is-felled' : ''}`}
            style={{ ...boxStyle(actor, actor.floorY), zIndex: 1 + actor.floorY - layout.floorY, '--ae-companion-delay': `${(spots.length - 1 - index) * STAGE_COMPANION_STAGGER_MS}ms` } as CSSProperties}
          >
            <StageActor actor={actor} cell={layout.cell} rank="normal">
              <MonsterSprite enemy={enemy} actor={actor} spec={spec} cell={layout.cell} pose={felled ? 'hurt' : 'ready'} testId="combat-stage-companion-pixels" />
            </StageActor>
          </div>
        );
      })}
    </>
  );
};

export default StagePack;
