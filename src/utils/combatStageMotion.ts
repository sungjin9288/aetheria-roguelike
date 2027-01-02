import {
    STAGE_HIT_STOP, STAGE_KNOCKBACK, STAGE_POSE, STAGE_RANGED_OUT_MS, STAGE_STRIKE_BACK_MS, STAGE_STRIKE_OUT_MS,
} from '../data/combatStage';
import type { CombatMarkId } from '../data/combatMarks';
import { FOE_MELEE_MOTIONS, type FoeMotionId } from '../data/foeMotion';
import { MELEE_MOTIONS, RANGED_MOTIONS, type SkillMotionId } from '../data/skillMotion';
import type { HeroPose, MonsterPose } from '../data/spriteSheets';
import type { CombatFeedback } from '../types/index.js';

/**
 * 2026-12 전투 무대의 몸짓 — 한 차례의 사실(`CombatFeedback`)에서 누가 언제 나서고, 맞는 순간 얼마나 멈추고, 얼마나 밀리는지를 정한다.
 * 순수 함수다: 기록 글을 읽지 않고, 판정 · 난수 · 적 반격 박자(`ENEMY_TURN_DELAY_MS`)를 바꾸지 않는다. 시간은 모두 전투 속도 배율을 곱한다.
 *
 *   나서기(out) → 맞는 순간 둘 다 멈춤(stop) → 때린 쪽은 돌아오고 맞은 쪽은 밀렸다 돌아온다(back)
 */
export type StageMotionId = SkillMotionId | FoeMotionId;

export interface StageStrike {
    /** 차례 시작에서 나서기까지(ms) */
    delayMs: number;
    outMs: number;
    /** 타격 멈춤 */
    stopMs: number;
    backMs: number;
    /** 맞은 쪽이 밀리는 칸 — 빗나갔으면 0(멈춤도 없다) */
    push: number;
    /** 몸짓 분류 — 주인공은 기술(`data/skillMotion`), 적은 종(`data/foeMotion`)이 정한다. 없으면 몸으로 나선다. */
    motion?: StageMotionId;
}

export interface StageTurnMotion {
    hero: StageStrike | null;
    enemy: StageStrike | null;
}

export interface StageTurnInput {
    feedback: Pick<CombatFeedback, 'strikeDamage' | 'playerHpDelta' | 'playerCrit' | 'enemyHeavy' | 'enemyActed' | 'defeatedEnemy' | 'marks' | 'act'>;
    enemyMaxHp: number;
    playerMaxHp: number;
    /** 무대에 선 적이 쓰러진 그 적이다 — 처치와 함께 다음 적(진 보스)이 섰으면 거짓이다 */
    defeated: boolean;
    /** 차례 뒤의 적이 방어 자세이거나 힘을 모으고 있다 — 이번 행동에 때리지 않았다 */
    enemyHeld: boolean;
    /** 적 반격이 시작되는 시각 — `getCounterStagger`의 값(배율이 이미 곱해져 있다) */
    counterDelayMs: number;
    timeScale: number;
    /** 이 적의 이번 공격 분류(`getFoeAct`) */
    foeMotion?: FoeMotionId;
}

const clampRatio = (damage: number, max: number): number => (max > 0 ? Math.min(1, Math.max(0, damage / max)) : 0);

/** 타격 멈춤 — 치명타 · 강타와 큰 피해일수록 길고, 상한이 있다. */
export const getHitStopMs = (ratio: number, heavy: boolean): number => Math.round(
    Math.min(STAGE_HIT_STOP.max, STAGE_HIT_STOP.base + (heavy ? STAGE_HIT_STOP.heavy : 0) + ratio * STAGE_HIT_STOP.perRatio),
);

/** 다가가 닿는 몸짓인가 — 분류가 없으면 예전처럼 다가간다. 때린 회복 기술(언데드에게 신성 피해)은 제자리다. */
export const isStageApproach = (motion: StageMotionId | undefined): boolean => (
    !motion || MELEE_MOTIONS.has(motion as SkillMotionId) || FOE_MELEE_MOTIONS.has(motion)
);

/** 때린 쪽의 행동이 상대에게 닿는 시각(ms, 배율 전) — 피해 숫자 · 번쩍임(`--ae-stage-contact`)과 같은 값을 읽는다. */
export const getStageContactMs = (motion: StageMotionId | undefined): number => (isStageApproach(motion) ? STAGE_STRIKE_OUT_MS : STAGE_RANGED_OUT_MS);

const buildStrike = (delayMs: number, timeScale: number, hit: { ratio: number; heavy: boolean } | null, motion?: StageMotionId): StageStrike => ({
    ...(motion ? { motion } : {}),
    delayMs,
    outMs: getStageContactMs(motion) * timeScale,
    stopMs: hit ? getHitStopMs(hit.ratio, hit.heavy) * timeScale : 0,
    backMs: STAGE_STRIKE_BACK_MS * timeScale,
    push: hit ? Math.round(Math.min(STAGE_KNOCKBACK.max, STAGE_KNOCKBACK.base + hit.ratio * STAGE_KNOCKBACK.perRatio)) : 0,
});

/**
 * 한 차례의 몸짓 — 직접 피해를 준 쪽만 나선다(지속 피해만 들어간 물약 · 보조 기술 차례에는 덤비지 않는다). 적의 공격을 피했으면(회피 표식) 적은 나서되 주인공은 밀리지 않는다.
 * 쓰러진 적은 나서지 않고(반사 피해로 쓰러진 차례), 방어 · 충전 · 충전이 끊긴 차례에 잃은 생명은 지속 피해라 적이 나서지 않는다.
 * 맞은 적이 이미 무대를 떠났으면 아무도 나서지 않는다 — 새로 선 적은 맞은 적이 없다.
 */
export const getStageTurnMotion = ({ feedback, enemyMaxHp, playerMaxHp, defeated, enemyHeld, counterDelayMs, timeScale, foeMotion }: StageTurnInput): StageTurnMotion => {
    if (feedback.defeatedEnemy && !defeated) return { hero: null, enemy: null };
    const heroHit = feedback.strikeDamage > 0
        ? { ratio: clampRatio(feedback.strikeDamage, enemyMaxHp), heavy: feedback.playerCrit }
        : null;
    const enemyStruck = feedback.enemyActed && !enemyHeld && !feedback.marks.some((mark) => mark.id === 'charge-break');
    const enemyHit = enemyStruck && feedback.playerHpDelta < 0
        ? { ratio: clampRatio(-feedback.playerHpDelta, playerMaxHp), heavy: feedback.enemyHeavy }
        : null;
    const dodged = feedback.enemyActed && !enemyHit && feedback.marks.some((mark) => mark.id === 'evade' && mark.target === 'hero');
    return {
        hero: heroHit ? buildStrike(0, timeScale, heroHit, feedback.act?.motion) : null,
        enemy: !defeated && (enemyHit || dodged) ? buildStrike(counterDelayMs, timeScale, enemyHit, foeMotion) : null,
    };
};

/** 내가 적에게 건 약화 · 지속 피해의 표식 */
const CAST_ENEMY_MARKS: readonly CombatMarkId[] = ['poison', 'burn', 'bleed', 'stun', 'freeze', 'curse', 'blind', 'fear', 'taunt'];

const isSupportMotion = (motion: SkillMotionId | undefined): boolean => Boolean(motion && !MELEE_MOTIONS.has(motion) && !RANGED_MOTIONS.has(motion));

/** 제자리에서 쓰는 몸짓의 자세 — 활은 당긴 채, 강화는 무기를 치켜들고, 방어는 겨눈 채 버티고, 은신은 몸을 낮춘다. 나머지는 손을 뻗는다. */
const STANCE_POSE: Partial<Record<SkillMotionId, HeroPose>> = { shoot: 'windup', rain: 'windup', power: 'windup', guard: 'ready', veil: 'dash' };
const stanceOf = (motion: StageMotionId | undefined): HeroPose => (motion && STANCE_POSE[motion as SkillMotionId]) || 'cast';

/**
 * 때리지 않고 무언가를 쓴 차례인가 — 회복했거나, 적에게 약화를 걸었거나, 나를 강화했다.
 * 적의 회피 · 방어 · 회복과 내가 얻은 상태이상 · 회피 · 저항 · 유물 발동은 내가 쓴 것이 아니다(실명으로 빗나간 공격 · 도주 실패).
 */
export const isStageCast = ({ strikeDamage, playerHpDelta, marks, act }: Pick<CombatFeedback, 'strikeDamage' | 'playerHpDelta' | 'marks' | 'act'>): boolean => (
    strikeDamage <= 0 && (isSupportMotion(act?.motion) || playerHpDelta > 0 || marks.some(({ id, target }) => (
        target === 'enemy' ? CAST_ENEMY_MARKS.includes(id) : id === 'power-up'
    )))
);

/** 자세 바꾸기 한 번 — 차례 시작에서 `atMs` 뒤 그 사람이 이 자세가 된다. */
export type StagePoseCue =
    | { atMs: number; actor: 'hero'; pose: HeroPose }
    | { atMs: number; actor: 'enemy'; pose: MonsterPose };

/**
 * 한 차례의 자세 시간표(시간 순) — 주인공은 들기 → 돌진 → 베기 → 대기, 적은 덤비기 → 대기, 맞은 쪽은 닿는 순간부터 피격 자세다.
 * 때리지 않고 무언가를 쓴 차례(`isStageCast`)는 주인공이 손을 뻗고, 그사이 맞으면 피격 자세가 이어받는다. 쓰러뜨린 적은 피격 자세로 남는다.
 */
export const getStagePoseCues = (turn: StageTurnMotion, { cast, defeated, timeScale, motion }: { cast: boolean; defeated: boolean; timeScale: number; motion?: SkillMotionId }): StagePoseCue[] => {
    const cues: StagePoseCue[] = [];
    const contactOf = (strike: StageStrike) => strike.delayMs + strike.outMs;
    const releaseOf = (strike: StageStrike, hold: number) => contactOf(strike) + strike.stopMs + strike.backMs * hold;
    // 제자리에서 쓰는 공격은 움직이기 시작할 때부터 겨눈다
    const foeApproaches = isStageApproach(turn.enemy?.motion);
    const foeAttackAtMs = turn.enemy && !defeated ? turn.enemy.delayMs + (foeApproaches ? turn.enemy.outMs * STAGE_POSE.windup : 0) : Infinity;
    if (turn.hero) {
        const { hero } = turn;
        if (!isStageApproach(hero.motion)) {
            cues.push({ atMs: hero.delayMs, actor: 'hero', pose: stanceOf(hero.motion) });
        } else if (hero.motion === 'thrust') {
            // 베는 궤적이 그려진 `strike`를 쓰지 않는다 — 몸을 낮춰 곧게 찌른다
            cues.push({ atMs: hero.delayMs, actor: 'hero', pose: 'dash' });
        } else {
            cues.push({ atMs: hero.delayMs, actor: 'hero', pose: 'windup' });
            // 내려치기는 닿을 때까지 무기를 치켜든다
            if (hero.motion !== 'smash') cues.push({ atMs: hero.delayMs + hero.outMs * STAGE_POSE.windup, actor: 'hero', pose: 'dash' });
            cues.push({ atMs: contactOf(hero), actor: 'hero', pose: 'strike' });
        }
        cues.push({ atMs: contactOf(hero), actor: 'enemy', pose: 'hurt' });
        cues.push({ atMs: releaseOf(hero, STAGE_POSE.strikeHold), actor: 'hero', pose: 'ready' });
        // 맞은 자세가 풀리기 전에 반격이 시작되면 곧바로 공격 자세로 넘어간다 — 뒤늦은 대기가 공격 자세를 덮지 않는다
        const recoverAtMs = releaseOf(hero, turn.enemy ? STAGE_POSE.hurtBeforeCounter : STAGE_POSE.hurtHold);
        if (!defeated && recoverAtMs < foeAttackAtMs) cues.push({ atMs: recoverAtMs, actor: 'enemy', pose: 'ready' });
    } else if (cast) {
        cues.push({ atMs: 0, actor: 'hero', pose: stanceOf(motion) });
        const castEndMs = STAGE_POSE.castMs * timeScale;
        // 맞는 순간부터는 피격 자세의 차례다 — 뒤늦은 대기가 그 자세를 끊지 않는다.
        const hurtAtMs = turn.enemy && turn.enemy.push > 0 && !defeated ? contactOf(turn.enemy) : Infinity;
        if (castEndMs < hurtAtMs) cues.push({ atMs: castEndMs, actor: 'hero', pose: 'ready' });
    }
    // 지속 피해 · 반사 피해로 쓰러졌다 — 내가 덤비지 않았어도 쓰러지는 적은 피격 자세다
    if (defeated && !turn.hero) cues.push({ atMs: 0, actor: 'enemy', pose: 'hurt' });
    if (turn.enemy && !defeated) {
        const { enemy } = turn;
        cues.push({ atMs: foeAttackAtMs, actor: 'enemy', pose: 'attack' });
        if (enemy.push > 0) {
            cues.push({ atMs: contactOf(enemy), actor: 'hero', pose: 'hurt' });
            cues.push({ atMs: releaseOf(enemy, STAGE_POSE.hurtHold), actor: 'hero', pose: 'ready' });
        }
        cues.push({ atMs: releaseOf(enemy, foeApproaches ? STAGE_POSE.strikeHold : STAGE_POSE.hurtHold), actor: 'enemy', pose: 'ready' });
    }
    return cues.map((cue, order) => ({ cue, order })).sort((a, b) => a.cue.atMs - b.cue.atMs || a.order - b.order).map(({ cue }) => cue);
};

export interface StageMoveFrame {
    offset: number;
    transform: string;
    easing?: string;
}

export interface StageMove {
    delay: number;
    duration: number;
    frames: StageMoveFrame[];
}

const at = (x: number, y = 0): string => (y === 0 ? `translateX(${x.toFixed(2)}px)` : `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`);

/** 찌르기 · 내려치기의 길 — 물러서는 몫 · 더 들어가는 몫 · 뛰어오르는 높이(나가는 거리의 비율) */
const THRUST = { pull: -0.2, pullEnd: 0.5, deep: 1.12 } as const;
const SMASH = { rise: -0.55, riseAt: 0.55, along: 0.55 } as const;
const SHOT_KICK = -0.07;
/** 적의 물기 · 할퀴기 · 들이받기 — 낮게 뛰어들기 · 높이 덮치기 · 길게 물러섰다 밀고 들어가기 */
const BITE = { crouch: -0.1, crouchAt: 0.4, leapAt: 0.72, along: 0.7, rise: -0.2, deep: 1.1 } as const;
const CLAW = { leapAt: 0.6, along: 0.6, rise: -0.38 } as const;
const RAM = { pull: -0.3, pullEnd: 0.55, deep: 1.2 } as const;

/** 때린 쪽 — 살짝 물러섰다 나가고, 맞는 순간 멈췄다가 돌아온다. `reach`는 부호 있는 거리(오른쪽이 +)다. */
export const getLungeMove = (strike: StageStrike, reach: number): StageMove => {
    const duration = strike.outMs + strike.stopMs + strike.backMs;
    const contact = strike.outMs / duration;
    const stopped = contact + strike.stopMs / duration;
    const build = (frames: StageMoveFrame[]): StageMove => ({ delay: strike.delayMs, duration, frames });
    if (!isStageApproach(strike.motion)) {
        // 제자리에서 쓴다 — 놓는 순간 몸이 조금 밀릴 뿐이다
        return build([
            { offset: 0, transform: at(0), easing: 'ease-in' },
            { offset: contact * 0.35, transform: at(reach * SHOT_KICK), easing: 'ease-out' },
            { offset: 1, transform: at(0) },
        ]);
    }
    if (strike.motion === 'thrust') {
        return build([
            { offset: 0, transform: at(0), easing: 'ease-out' },
            { offset: contact * THRUST.pullEnd, transform: at(reach * THRUST.pull), easing: 'cubic-bezier(.7, 0, 1, .6)' },
            { offset: contact, transform: at(reach * THRUST.deep), easing: 'linear' },
            { offset: stopped, transform: at(reach * THRUST.deep), easing: 'cubic-bezier(.2, .7, .3, 1)' },
            { offset: 1, transform: at(0) },
        ]);
    }
    if (strike.motion === 'smash') {
        return build([
            { offset: 0, transform: at(0), easing: 'cubic-bezier(.2, .7, .4, 1)' },
            { offset: contact * SMASH.riseAt, transform: at(reach * SMASH.along, Math.abs(reach) * SMASH.rise), easing: 'cubic-bezier(.6, 0, .9, .5)' },
            { offset: contact, transform: at(reach), easing: 'linear' },
            { offset: stopped, transform: at(reach), easing: 'cubic-bezier(.2, .7, .3, 1)' },
            { offset: 1, transform: at(0) },
        ]);
    }
    if (strike.motion === 'bite') {
        return build([
            { offset: 0, transform: at(0), easing: 'ease-out' },
            { offset: contact * BITE.crouchAt, transform: at(reach * BITE.crouch), easing: 'cubic-bezier(.4, 0, .8, .8)' },
            { offset: contact * BITE.leapAt, transform: at(reach * BITE.along, Math.abs(reach) * BITE.rise), easing: 'linear' },
            { offset: contact, transform: at(reach * BITE.deep), easing: 'linear' },
            { offset: stopped, transform: at(reach * BITE.deep), easing: 'cubic-bezier(.2, .7, .3, 1)' },
            { offset: 1, transform: at(0) },
        ]);
    }
    if (strike.motion === 'claw') {
        return build([
            { offset: 0, transform: at(0), easing: 'cubic-bezier(.3, .5, .6, 1)' },
            { offset: contact * CLAW.leapAt, transform: at(reach * CLAW.along, Math.abs(reach) * CLAW.rise), easing: 'cubic-bezier(.5, 0, .9, .6)' },
            { offset: contact, transform: at(reach), easing: 'linear' },
            { offset: stopped, transform: at(reach), easing: 'cubic-bezier(.2, .7, .3, 1)' },
            { offset: 1, transform: at(0) },
        ]);
    }
    if (strike.motion === 'ram') {
        return build([
            { offset: 0, transform: at(0), easing: 'ease-out' },
            { offset: contact * RAM.pullEnd, transform: at(reach * RAM.pull), easing: 'cubic-bezier(.7, 0, 1, .5)' },
            { offset: contact, transform: at(reach * RAM.deep), easing: 'linear' },
            { offset: stopped, transform: at(reach * RAM.deep), easing: 'cubic-bezier(.2, .7, .3, 1)' },
            { offset: 1, transform: at(0) },
        ]);
    }
    return {
        delay: strike.delayMs,
        duration,
        frames: [
            { offset: 0, transform: at(0), easing: 'ease-out' },
            { offset: contact * 0.35, transform: at(reach * -0.08), easing: 'cubic-bezier(.55, 0, .9, .45)' },
            { offset: contact, transform: at(reach), easing: 'linear' },
            { offset: contact + strike.stopMs / duration, transform: at(reach), easing: 'cubic-bezier(.2, .7, .3, 1)' },
            { offset: 1, transform: at(0) },
        ],
    };
};

/** 맞은 쪽 — 닿는 순간부터 함께 멈췄다가 `push`(부호 있는 px)만큼 밀리고 제자리로 온다. */
export const getRecoilMove = (strike: StageStrike, push: number): StageMove | null => {
    if (push === 0) return null;
    const duration = strike.stopMs + strike.backMs;
    const stop = strike.stopMs / duration;
    return {
        delay: strike.delayMs + strike.outMs,
        duration,
        frames: [
            { offset: 0, transform: at(push * 0.18), easing: 'linear' },
            { offset: stop, transform: at(push * 0.18), easing: 'cubic-bezier(.1, .8, .4, 1)' },
            { offset: stop + (1 - stop) * 0.4, transform: at(push), easing: 'ease-in-out' },
            { offset: 1, transform: at(0) },
        ],
    };
};
