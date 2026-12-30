import { useMemo, type CSSProperties } from 'react';
import PixelCanvas from './PixelCanvas';
import type { CombatAct } from '../../data/skillMotion';
import type { CombatStageLayout } from '../../utils/combatStageLayout';
import { getSkillEffectPieces } from '../../utils/combatSkillEffects';

interface StageSkillEffectProps {
  act: CombatAct;
  layout: CombatStageLayout;
}

/** 이번 기술의 효과 조각(`utils/combatSkillEffects`) — 차례마다 새로 끼워 넣어 한 번 움직이고 사라진다. 움직임 줄이기면 끝 모습만 잠깐 보인다(CSS). */
const StageSkillEffect = ({ act, layout }: StageSkillEffectProps) => {
  const { motion, tint } = act;
  const pieces = useMemo(() => getSkillEffectPieces({ motion, tint }, layout), [motion, tint, layout]);
  return (
    <span data-testid="combat-stage-effect" data-skill-motion={motion} data-skill-tint={tint} className="ae-stage-fx-layer">
      {pieces.map((piece) => (
        <PixelCanvas
          key={piece.id}
          pixels={piece.pixels}
          cell={layout.cell}
          className={`ae-stage-fx is-${piece.move}`}
          style={{
            left: piece.x - (piece.pixels.width * layout.cell) / 2,
            top: piece.y - (piece.pixels.height * layout.cell) / 2,
            '--ae-fx-x': `${piece.dx.toFixed(1)}px`,
            '--ae-fx-y': `${piece.dy.toFixed(1)}px`,
            '--ae-fx-delay': `${piece.delayMs}ms`,
            '--ae-fx-time': `${piece.durationMs}ms`,
          } as CSSProperties}
        />
      ))}
    </span>
  );
};

export default StageSkillEffect;
