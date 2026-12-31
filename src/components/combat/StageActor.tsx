import { useMemo, type CSSProperties, type ReactNode, type RefObject } from 'react';
import PixelCanvas from './PixelCanvas';
import { spriteStyle } from './stageActorStyle';
import MonsterIcon from '../icons/MonsterIcon';
import { HERO_POSE, MONSTER_POSE, type MonsterPose } from '../../data/spriteSheets';
import { useStageMonsterPixels } from '../../hooks/useStageMonsterPixels';
import type { StageActorBox, StageArtSpec } from '../../utils/combatStageLayout';
import { getDuelStillSrc } from '../../utils/duelStage';
import { paintActorShadow } from '../../utils/combatStageEffects';
import { getTintClass } from '../../systems/rustlingGrass';
import type { EnemyRank } from '../../utils/enemyRank';
import type { Monster } from '../../types/index.js';

/** 전투 무대에 선 한 사람의 조각 — 주인공 · 적(`CombatStage`)과 무리의 동료(`StagePack`)가 같은 몸짓 · 같은 화소로 선다. */

interface ActorProps {
  actor: StageActorBox;
  cell: number;
  rank: EnemyRank | 'hero';
  /** 차례의 움직임(나서기 · 밀리기)을 거는 자리 — 동료처럼 움직이지 않으면 없다 */
  stepRef?: RefObject<HTMLSpanElement | null>;
  children: ReactNode;
}

/** 한 사람 — 나서기 · 밀리기(step)는 그림자까지, 튀어나오기 · 쓰러지기(pose)와 숨쉬기(idle)는 그림만 움직인다. */
export const StageActor = ({ actor, cell, rank, stepRef, children }: ActorProps) => {
  const shadowCells = Math.round(actor.shadowWidth / cell);
  const shadow = useMemo(() => paintActorShadow(shadowCells, rank), [shadowCells, rank]);
  return (
    <span ref={stepRef} className="ae-stage-step">
      <PixelCanvas
        pixels={shadow}
        cell={cell}
        className="ae-stage-shadow"
        style={{
          left: actor.width / 2 + actor.shadowX - (shadow.width * cell) / 2,
          top: actor.height + actor.lift - Math.round(shadow.height * 0.62) * cell,
        }}
      />
      <span className="ae-stage-pose">
        <span className="ae-stage-idle">{children}</span>
      </span>
    </span>
  );
};

interface MonsterSpriteProps {
  enemy: Pick<Monster, 'name' | 'baseName' | 'isBoss' | 'tinted' | 'duelJob'>;
  actor: StageActorBox;
  spec: StageArtSpec | null;
  cell: number;
  pose: MonsterPose;
  testId?: string;
}

/** 비무 상대는 주인공의 여섯 자세 시트를 쓴다 — 적의 세 자세를 그 칸으로 읽는다. */
const DUEL_POSE: Readonly<Record<MonsterPose, number>> = { ready: HERO_POSE.ready, attack: HERO_POSE.strike, hurt: HERO_POSE.hurt };

/** 적의 그림 — 원본(`MonsterIcon`)을 무대 격자로 옮긴 캔버스다. 옮기지 못하면(모르는 종 · 불러오기 실패) 원본을 몸 상자에 그대로 그린다. */
export const MonsterSprite = ({ enemy, actor, spec, cell, pose, testId = 'combat-stage-foe-pixels' }: MonsterSpriteProps) => {
  const { pixels, failed } = useStageMonsterPixels(spec, actor.plan, enemy.duelJob ? DUEL_POSE[pose] : MONSTER_POSE[pose]);
  // 새 격자를 옮기는 동안의 직전 그림도 지금 격자의 자리에 맞춘다.
  const gridStyle: CSSProperties = pixels ? { width: actor.plan.cols * cell, height: actor.plan.rows * cell } : {};
  return (
    <>
      <span className={`ae-stage-source${failed ? ' is-shown' : ''}`} style={failed && spec?.flip ? { transform: 'scaleX(-1)' } : undefined}>
        {enemy.duelJob ? <img src={getDuelStillSrc(enemy.duelJob)} alt="" height={Math.round(actor.height)} /> : (
          <MonsterIcon
            name={enemy.baseName || enemy.name || ''}
            discovered
            isBoss={Boolean(enemy.isBoss)}
            size={Math.round(Math.max(actor.width, actor.height))}
          />
        )}
      </span>
      {!failed && <PixelCanvas pixels={pixels} cell={cell} testId={testId} className={`ae-stage-sprite${enemy.tinted ? ` ${getTintClass(enemy.baseName || enemy.name || '')}` : ''}`} style={{ ...spriteStyle(actor, cell, Boolean(spec?.flip)), ...gridStyle }} />}
    </>
  );
};
