import { FOE_MOTION_IDS, type FoeAct, type FoeMotionId } from '../data/foeMotion';
import { getCombatAct } from '../data/skillMotion';
import { DB } from '../data/db';
import type { Monster } from '../types';
import { getAvatarSpriteCandidates } from './avatarSpriteCandidates';
import { getStillSrc } from './spriteArt';
import { getStageHeroArt, type StageArtSpec } from './combatStageLayout';

/** 비무 상대의 모습 — 몬스터 그림 대신 그 직업의 전투 시트를 뒤집어 세운다. 비무가 아니면 null이다. 표시만이다. */

type DuelEnemy = Pick<Monster, 'duelJob' | 'mechanics'>;

export const getDuelStageArt = (enemy: DuelEnemy): StageArtSpec | null => (
    enemy.duelJob ? { ...getStageHeroArt(getAvatarSpriteCandidates({ job: enemy.duelJob })[0]), flip: true, natural: true } : null
);

/** 움직이지 않는 자리의 상대 — 상대를 겨눈 정지 그림. 원본은 오른쪽을 보므로 적의 자리에서는 뒤집는다. */
export const getDuelStillSrc = (job: string): string => getStillSrc('stance', getAvatarSpriteCandidates({ job })[0]);

const isFoeMotion = (motion: string): motion is FoeMotionId => (FOE_MOTION_IDS as readonly string[]).includes(motion);

/** 보통 공격은 그 직업의 공격, 강타는 모아 둔 기술의 몸짓이다 — 상대 쪽 효과가 없는 몸짓(회복 · 흡수 …)이면 내려치기로 그린다. */
export const getDuelAct = (enemy: DuelEnemy, heavy: boolean): FoeAct | null => {
    if (!enemy.duelJob) return null;
    const name = enemy.mechanics?.charge?.name;
    const skill = heavy ? DB.CLASSES[enemy.duelJob]?.skills?.find((entry) => entry.name === name) : undefined;
    const act = getCombatAct(enemy.duelJob, skill ? { kind: 'skill', skill } : { kind: 'attack' });
    return act && isFoeMotion(act.motion) ? { motion: act.motion, tint: act.tint } : { motion: 'smash', tint: act?.tint ?? 'steel' };
};
