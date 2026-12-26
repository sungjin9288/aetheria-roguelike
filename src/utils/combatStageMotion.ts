import {
    STAGE_HIT_STOP, STAGE_KNOCKBACK, STAGE_POSE, STAGE_STRIKE_BACK_MS, STAGE_STRIKE_OUT_MS,
} from '../data/combatStage';
import type { CombatMarkId } from '../data/combatMarks';
import type { HeroPose, MonsterPose } from '../data/spriteSheets';
import type { CombatFeedback } from '../types/index.js';

/**
 * 2026-12 전투 무대의 몸짓 — 한 차례의 사실(`CombatFeedback`)에서 누가 언제 나서고, 맞는 순간 얼마나 멈추고, 얼마나 밀리는지를 정한다.
 * 순수 함수다: 기록 글을 읽지 않고, 판정 · 난수 · 적 반격 박자(`ENEMY_TURN_DELAY_MS`)를 바꾸지 않는다. 시간은 모두 전투 속도 배율을 곱한다.
 *
 *   나서기(out) → 맞는 순간 둘 다 멈춤(stop) → 때린 쪽은 돌아오고 맞은 쪽은 밀렸다 돌아온다(back)
 */
export interface StageStrike {
    /** 차례 시작에서 나서기까지(ms) */
    delayMs: number;
    outMs: number;
    /** 타격 멈춤 */
    stopMs: number;
    backMs: number;
    /** 맞은 쪽이 밀리는 칸 — 빗나갔으면 0(멈춤도 없다) */
    push: number;
}

export interface StageTurnMotion {
    hero: StageStrike | null;
    enemy: StageStrike | null;
}

export interface StageTurnInput {
    feedback: Pick<CombatFeedback, 'strikeDamage' | 'playerHpDelta' | 'playerCrit' | 'enemyHeavy' | 'enemyActed' | 'defeatedEnemy' | 'marks'>;
    enemyMaxHp: number;
    playerMaxHp: number;
    /** 무대에 선 적이 쓰러진 그 적이다 — 처치와 함께 다음 적(진 보스)이 섰으면 거짓이다 */
    defeated: boolean;
    /** 차례 뒤의 적이 방어 자세이거나 힘을 모으고 있다 — 이번 행동에 때리지 않았다 */
    enemyHeld: boolean;
    /** 적 반격이 시작되는 시각 — `getCounterStagger`의 값(배율이 이미 곱해져 있다) */
    counterDelayMs: number;
    timeScale: number;
}

const clampRatio = (damage: number, max: number): number => (max > 0 ? Math.min(1, Math.max(0, damage / max)) : 0);

/** 타격 멈춤 — 치명타 · 강타와 큰 피해일수록 길고, 상한이 있다. */
export const getHitStopMs = (ratio: number, heavy: boolean): number => Math.round(
    Math.min(STAGE_HIT_STOP.max, STAGE_HIT_STOP.base + (heavy ? STAGE_HIT_STOP.heavy : 0) + ratio * STAGE_HIT_STOP.perRatio),
);

const buildStrike = (delayMs: number, timeScale: number, hit: { ratio: number; heavy: boolean } | null): StageStrike => ({
    delayMs,
    outMs: STAGE_STRIKE_OUT_MS * timeScale,
    stopMs: hit ? getHitStopMs(hit.ratio, hit.heavy) * timeScale : 0,
    backMs: STAGE_STRIKE_BACK_MS * timeScale,
    push: hit ? Math.round(Math.min(STAGE_KNOCKBACK.max, STAGE_KNOCKBACK.base + hit.ratio * STAGE_KNOCKBACK.perRatio)) : 0,
});

/**
 * 한 차례의 몸짓 — 직접 피해를 준 쪽만 나선다(지속 피해만 들어간 물약 · 보조 기술 차례에는 덤비지 않는다). 적의 공격을 피했으면(회피 표식) 적은 나서되 주인공은 밀리지 않는다.
 * 쓰러진 적은 나서지 않고(반사 피해로 쓰러진 차례), 방어 · 충전 · 충전이 끊긴 차례에 잃은 생명은 지속 피해라 적이 나서지 않는다.
 * 맞은 적이 이미 무대를 떠났으면 아무도 나서지 않는다 — 새로 선 적은 맞은 적이 없다.
 */
export const getStageTurnMotion = ({ feedback, enemyMaxHp, playerMaxHp, defeated, enemyHeld, counterDelayMs, timeScale }: StageTurnInput): StageTurnMotion => {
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
        hero: heroHit ? buildStrike(0, timeScale, heroHit) : null,
        enemy: !defeated && (enemyHit || dodged) ? buildStrike(counterDelayMs, timeScale, enemyHit) : null,
    };
};

/** 내가 적에게 건 약화 · 지속 피해의 표식 */
const CAST_ENEMY_MARKS: readonly CombatMarkId[] = ['poison', 'burn', 'bleed', 'stun', 'freeze', 'curse', 'blind', 'fear', 'taunt'];

/**
 * 때리지 않고 무언가를 쓴 차례인가 — 회복했거나, 적에게 약화를 걸었거나, 나를 강화했다.
 * 적의 회피 · 방어 · 회복과 내가 얻은 상태이상 · 회피 · 저항 · 유물 발동은 내가 쓴 것이 아니다(실명으로 빗나간 공격 · 도주 실패).
 */
export const isStageCast = ({ strikeDamage, playerHpDelta, marks }: Pick<CombatFeedback, 'strikeDamage' | 'playerHpDelta' | 'marks'>): boolean => (
    strikeDamage <= 0 && (playerHpDelta > 0 || marks.some(({ id, target }) => (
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
export const getStagePoseCues = (turn: StageTurnMotion, { cast, defeated, timeScale }: { cast: boolean; defeated: boolean; timeScale: number }): StagePoseCue[] => {
    const cues: StagePoseCue[] = [];
    const contactOf = (strike: StageStrike) => strike.delayMs + strike.outMs;
    const releaseOf = (strike: StageStrike, hold: number) => contactOf(strike) + strike.stopMs + strike.backMs * hold;
    if (turn.hero) {
        const { hero } = turn;
        cues.push({ atMs: hero.delayMs, actor: 'hero', pose: 'windup' });
        cues.push({ atMs: hero.delayMs + hero.outMs * STAGE_POSE.windup, actor: 'hero', pose: 'dash' });
        cues.push({ atMs: contactOf(hero), actor: 'hero', pose: 'strike' });
        cues.push({ atMs: contactOf(hero), actor: 'enemy', pose: 'hurt' });
        cues.push({ atMs: releaseOf(hero, STAGE_POSE.strikeHold), actor: 'hero', pose: 'ready' });
        if (!defeated) cues.push({ atMs: releaseOf(hero, turn.enemy ? STAGE_POSE.hurtBeforeCounter : STAGE_POSE.hurtHold), actor: 'enemy', pose: 'ready' });
    } else if (cast) {
        cues.push({ atMs: 0, actor: 'hero', pose: 'cast' });
        const castEndMs = STAGE_POSE.castMs * timeScale;
        // 맞는 순간부터는 피격 자세의 차례다 — 뒤늦은 대기가 그 자세를 끊지 않는다.
        const hurtAtMs = turn.enemy && turn.enemy.push > 0 && !defeated ? contactOf(turn.enemy) : Infinity;
        if (castEndMs < hurtAtMs) cues.push({ atMs: castEndMs, actor: 'hero', pose: 'ready' });
    }
    // 지속 피해 · 반사 피해로 쓰러졌다 — 내가 덤비지 않았어도 쓰러지는 적은 피격 자세다
    if (defeated && !turn.hero) cues.push({ atMs: 0, actor: 'enemy', pose: 'hurt' });
    if (turn.enemy && !defeated) {
        const { enemy } = turn;
        cues.push({ atMs: enemy.delayMs + enemy.outMs * STAGE_POSE.windup, actor: 'enemy', pose: 'attack' });
        if (enemy.push > 0) {
            cues.push({ atMs: contactOf(enemy), actor: 'hero', pose: 'hurt' });
            cues.push({ atMs: releaseOf(enemy, STAGE_POSE.hurtHold), actor: 'hero', pose: 'ready' });
        }
        cues.push({ atMs: releaseOf(enemy, STAGE_POSE.strikeHold), actor: 'enemy', pose: 'ready' });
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

const at = (x: number): string => `translateX(${x.toFixed(2)}px)`;

/** 때린 쪽 — 살짝 물러섰다 나가고, 맞는 순간 멈췄다가 돌아온다. `reach`는 부호 있는 거리(오른쪽이 +)다. */
export const getLungeMove = (strike: StageStrike, reach: number): StageMove => {
    const duration = strike.outMs + strike.stopMs + strike.backMs;
    const contact = strike.outMs / duration;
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
