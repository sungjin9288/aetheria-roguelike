import { useMemo, type CSSProperties } from 'react';
import PixelCanvas from './PixelCanvas';
import type { FoeAct } from '../../data/foeMotion';
import type { CombatAct } from '../../data/skillMotion';
import type { PlayedFoeStrike } from '../../hooks/useStageTurnMotion';
import { getFoeEffectPieces } from '../../utils/combatFoeEffects';
import type { CombatStageLayout } from '../../utils/combatStageLayout';
import { getSkillEffectPieces, type EffectPiece } from '../../utils/combatSkillEffects';

interface EffectLayerProps {
  testId: string;
  act: { motion: string; tint: string };
  pieces: readonly EffectPiece[];
  cell: number;
  startMs?: number;
}

/** 효과 조각의 층 — 차례마다 새로 끼워 넣어 한 번 움직이고 사라진다. 움직임 줄이기면 끝 모습만 잠깐 보인다(CSS). */
const EffectLayer = ({ testId, act, pieces, cell, startMs = 0 }: EffectLayerProps) => (
  <span data-testid={testId} data-skill-motion={act.motion} data-skill-tint={act.tint} className="ae-stage-fx-layer" style={{ '--ae-fx-start': `${startMs}ms` } as CSSProperties}>
    {pieces.map((piece) => (
      <PixelCanvas
        key={piece.id}
        pixels={piece.pixels}
        cell={cell}
        className={`ae-stage-fx is-${piece.move}`}
        style={{
          left: piece.x - (piece.pixels.width * cell) / 2,
          top: piece.y - (piece.pixels.height * cell) / 2,
          '--ae-fx-x': `${piece.dx.toFixed(1)}px`,
          '--ae-fx-y': `${piece.dy.toFixed(1)}px`,
          '--ae-fx-delay': `${piece.delayMs}ms`,
          '--ae-fx-time': `${piece.durationMs}ms`,
        } as CSSProperties}
      />
    ))}
  </span>
);

/** 주인공이 이번에 쓴 기술의 효과(`utils/combatSkillEffects`) */
export const StageSkillEffect = ({ act, layout }: { act: CombatAct; layout: CombatStageLayout }) => {
  const { motion, tint } = act;
  const pieces = useMemo(() => getSkillEffectPieces({ motion, tint }, layout), [motion, tint, layout]);
  return <EffectLayer testId="combat-stage-effect" act={act} pieces={pieces} cell={layout.cell} />;
};

/** 적의 이번 공격(`utils/combatFoeEffects`) — 반격 박자만큼 기다렸다 시작한다. */
export const StageFoeEffect = ({ act, strike, layout }: { act: FoeAct; strike: PlayedFoeStrike; layout: CombatStageLayout }) => {
  const { motion, tint } = act;
  const { hit, startMs } = strike;
  const pieces = useMemo(() => getFoeEffectPieces({ motion, tint }, layout, hit), [motion, tint, layout, hit]);
  return <EffectLayer testId="combat-stage-foe-effect" act={act} pieces={pieces} cell={layout.cell} startMs={startMs} />;
};
