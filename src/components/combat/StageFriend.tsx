import { useMemo, type CSSProperties } from 'react';
import { MonsterSprite, StageActor } from './StageActor';
import { boxStyle } from './stageActorStyle';
import { getStageFriend, getStageMonsterArt, type CombatStageLayout } from '../../utils/combatStageLayout';

interface StageFriendProps {
  name: string;
  /** 이 싸움에서 방금 도왔다(`slice.aided`) — 한 번 앞으로 나섰다 돌아온다 */
  aided: boolean;
  layout: CombatStageLayout;
}

/** 주인공 뒤에 선 길동무(COMPANION_LOOP_SPEC §3) — 그림만이다. 몬스터 그림은 왼쪽을 보므로 우리 쪽에서는 뒤집는다. 가장 낮은 무대에는 없다. */
const StageFriend = ({ name, aided, layout }: StageFriendProps) => {
  const spec = useMemo(() => getStageMonsterArt(name), [name]);
  const actor = useMemo(() => getStageFriend(layout, spec), [layout, spec]);
  if (!actor) return null;
  return (
    <div
      data-testid="combat-stage-friend"
      data-companion={name}
      data-friend-aided={aided ? 'true' : undefined}
      data-floating={actor.lift > 0 ? 'true' : undefined}
      aria-hidden="true"
      className={`ae-stage-friend${aided ? ' is-aiding' : ''}`}
      style={boxStyle(actor, actor.floorY) as CSSProperties}
    >
      <StageActor actor={actor} cell={layout.cell} rank="normal">
        <span className="ae-stage-friend-flip">
          <MonsterSprite enemy={{ name, baseName: name }} actor={actor} spec={spec} cell={layout.cell} pose={aided ? 'attack' : 'ready'} testId="combat-stage-friend-pixels" />
        </span>
      </StageActor>
    </div>
  );
};

export default StageFriend;
