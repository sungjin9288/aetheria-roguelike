import type { CSSProperties } from 'react';
import type { StageActorBox } from '../../utils/combatStageLayout';

/** 한 사람의 몸 상자 — 아래 끝이 바닥선(떠다니는 종은 그 위)이다. */
export const boxStyle = (actor: StageActorBox, floorY: number): CSSProperties => ({
  left: actor.centerX - actor.width / 2,
  top: floorY - actor.lift - actor.height,
  width: actor.width,
  height: actor.height,
});

/** 그림을 몸 상자에 맞춰 놓는다 — 뒤집을 때는 몸의 가운데를 축으로 */
export const spriteStyle = (actor: StageActorBox, cell: number, flip: boolean): CSSProperties => ({
  left: -actor.plan.body.x * cell,
  top: -actor.plan.body.y * cell,
  transformOrigin: `${(actor.plan.body.x + actor.plan.body.w / 2) * cell}px 50%`,
  transform: flip ? 'scaleX(-1)' : undefined,
});
