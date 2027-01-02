import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/data/constants.ts';
import { INITIAL_STATE } from '../src/reducers/gameReducer.ts';
import { STAGE_RANGED_OUT_MS, STAGE_STRIKE_OUT_MS } from '../src/data/combatStage.ts';
import { MELEE_MOTIONS, RANGED_MOTIONS, SKILL_MOTION_IDS } from '../src/data/skillMotion.ts';
import { buildCombatFeedback } from '../src/reducers/handlers/combatFeedback.ts';
import { resolveCombatActionTurn } from '../src/systems/combatActionTurn.ts';
import { createSeededRandom } from '../src/utils/seededRandom.ts';
import { getSkillEffectPieces } from '../src/utils/combatSkillEffects.ts';
import { getLungeMove, getStageContactMs, getStagePoseCues, getStageTurnMotion, isStageCast } from '../src/utils/combatStageMotion.ts';

const DRAWN = SKILL_MOTION_IDS.filter((motion) => motion !== 'flee');
const layout = {
    cell: 2, floorY: 300,
    hero: { centerX: 90, width: 100, height: 120, lift: 0 },
    enemy: { centerX: 280, width: 120, height: 130, lift: 0 },
};
const feedbackOf = (motion) => ({
    strikeDamage: MELEE_MOTIONS.has(motion) || RANGED_MOTIONS.has(motion) ? 40 : 0,
    playerHpDelta: 0, playerCrit: false, enemyHeavy: false, enemyActed: false, defeatedEnemy: null, marks: [], act: { motion, tint: 'steel' },
});
const turnOf = (motion) => {
    const feedback = feedbackOf(motion);
    const turn = getStageTurnMotion({ feedback, enemyMaxHp: 100, playerMaxHp: 100, defeated: false, enemyHeld: false, counterDelayMs: 300, timeScale: 1 });
    return { turn, cues: getStagePoseCues(turn, { cast: isStageCast(feedback), defeated: false, timeScale: 1, motion }) };
};
const heroPoses = (motion) => turnOf(motion).cues.filter((cue) => cue.actor === 'hero').map((cue) => cue.pose);
const pixelsKey = (motion) => getSkillEffectPieces({ motion, tint: 'steel' }, layout).map(({ pixels, move }) => `${move}:${pixels.width}x${pixels.height}:${pixels.data.join('')}`).join('|');

test('색을 같게 해도 분류마다 효과 그림이 다르다', () => {
    const seen = new Map();
    for (const motion of DRAWN) {
        const key = pixelsKey(motion);
        assert.ok(key.length > 0, motion);
        assert.equal(seen.get(key), undefined, `${motion} = ${seen.get(key)}`);
        seen.set(key, motion);
        assert.equal(pixelsKey(motion), key, '같은 기술은 언제나 같은 그림이다');
    }
});

test('다가가는 것은 베기 · 찌르기 · 내려치기뿐이고 셋의 길이 서로 다르다', () => {
    const paths = new Set();
    for (const motion of [...MELEE_MOTIONS, ...RANGED_MOTIONS]) {
        const { frames } = getLungeMove(turnOf(motion).turn.hero, 100);
        const farthest = Math.max(...frames.map(({ transform }) => Number(/\((-?[\d.]+)px/.exec(transform)[1])));
        assert.equal(farthest >= 100, MELEE_MOTIONS.has(motion), motion);
        if (MELEE_MOTIONS.has(motion)) paths.add(JSON.stringify(frames));
    }
    assert.equal(paths.size, MELEE_MOTIONS.size);
});

test('베는 궤적이 그려진 자세(strike)는 베기 · 내려치기만 쓴다', () => {
    for (const motion of DRAWN) assert.equal(heroPoses(motion).includes('strike'), ['slash', 'smash'].includes(motion), motion);
    assert.equal(heroPoses('shoot')[0], 'windup');
    assert.equal(heroPoses('bolt')[0], 'cast');
    assert.equal(heroPoses('heal')[0], 'cast');
});

test('닿는 시각은 적 반격 박자보다 앞이고, 날아가는 조각은 그 시각에 닿는다', () => {
    assert.equal(getStageContactMs(undefined), STAGE_STRIKE_OUT_MS);
    for (const motion of DRAWN) assert.ok(getStageContactMs(motion) < BALANCE.ENEMY_TURN_DELAY_MS, motion);
    for (const motion of ['shoot', 'bolt']) {
        const [shot] = getSkillEffectPieces({ motion, tint: 'fire' }, layout);
        assert.equal(shot.move, 'travel');
        assert.equal(shot.delayMs + shot.durationMs, STAGE_RANGED_OUT_MS);
        assert.ok(shot.dx < 0, '주인공 쪽에서 출발한다');
    }
});

test('때린 효과는 적의 몸 위에서 주인공 쪽으로 치우치고, 약화 고리는 가운데를 조인다', () => {
    const { centerX, width } = layout.enemy;
    for (const motion of ['slash', 'thrust', 'smash', 'bolt', 'burst']) {
        const { x } = getSkillEffectPieces({ motion, tint: 'steel' }, layout).at(-1);
        assert.ok(x < centerX && x > centerX - width / 4, `${motion} ${x}`);
    }
    for (const { x } of getSkillEffectPieces({ motion: 'hex', tint: 'dark' }, layout)) assert.equal(x, centerX);
});

test('주인공이 없는 낮은 무대에서도 던지지 않고 그린다', () => {
    for (const motion of SKILL_MOTION_IDS) assert.ok(Array.isArray(getSkillEffectPieces({ motion, tint: 'holy' }, { ...layout, hero: null })), motion);
});

test('실제 차례: 고른 기술이 몸짓으로 나오고, 기절로 잃은 차례에는 없다', () => {
    const play = (player) => {
        const enemy = { name: '늑대', baseName: '늑대', hp: 5000, maxHp: 5000, atk: 10, def: 5, exp: 1, gold: 1, level: 5, pattern: { guardChance: 0, heavyChance: 0 } };
        const result = resolveCombatActionTurn({ player, enemy, initialPlayer: INITIAL_STATE.player, seed: 1, now: 0, rng: createSeededRandom(1), kind: 'skill' });
        return buildCombatFeedback({ key: 'k', kind: result.kind, playerBefore: player, enemyBefore: enemy, playerHpAfter: result.player.hp, enemyAfter: result.enemy, signals: result.signals });
    };
    const mage = { ...structuredClone(INITIAL_STATE.player), job: '마법사', level: 20, hp: 900, maxHp: 900, mp: 400, maxMp: 400, skillLoadout: { selected: 0, cooldowns: {} } };
    assert.deepEqual(play(mage).act, { motion: 'bolt', tint: 'fire' });
    assert.equal(play({ ...mage, status: ['stun'] }).act, undefined);
});
