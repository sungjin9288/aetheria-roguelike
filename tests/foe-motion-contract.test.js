import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DB } from '../src/data/db.ts';
import { BALANCE } from '../src/data/constants.ts';
import { STAGE_RANGED_OUT_MS, STAGE_STRIKE_OUT_MS } from '../src/data/combatStage.ts';
import { FOE_HEAVY_MOTION, FOE_MELEE_MOTIONS, FOE_MOTION_IDS, FOE_MOTION_SPECIES, getFoeAct } from '../src/data/foeMotion.ts';
import { getFoeEffectPieces } from '../src/utils/combatFoeEffects.ts';
import { getLungeMove, getStageContactMs, getStagePoseCues, getStageTurnMotion } from '../src/utils/combatStageMotion.ts';

// 2026-12-30 몬스터 공격 연출(docs/design/overhaul-2026-12/SKILL_MOTION_PLAN.md §7)

const layout = {
    cell: 2, floorY: 300,
    hero: { centerX: 90, width: 100, height: 120, lift: 0 },
    enemy: { centerX: 280, width: 120, height: 130, lift: 0 },
};
const RANGED = FOE_MOTION_IDS.filter((motion) => !FOE_MELEE_MOTIONS.has(motion));
const strikeTurn = (foeMotion, over = {}) => getStageTurnMotion({
    feedback: { strikeDamage: 0, playerHpDelta: -20, playerCrit: false, enemyHeavy: false, enemyActed: true, defeatedEnemy: null, marks: [], ...over },
    enemyMaxHp: 100, playerMaxHp: 100, defeated: false, enemyHeld: false, counterDelayMs: 300, timeScale: 1, foeMotion,
});
const pixelsKey = (motion) => getFoeEffectPieces({ motion, tint: 'steel' }, layout).map(({ pixels, move }) => `${move}:${pixels.width}x${pixels.height}:${pixels.data.join('')}`).join('|');

test('모든 몬스터가 분류표에 정확히 한 번 있다', () => {
    const listed = Object.values(FOE_MOTION_SPECIES).flat();
    assert.deepEqual([...listed].sort(), Object.keys(DB.MONSTERS).sort());
});

test('강타의 분류는 평소와 다르고, 쓰지 않는 분류는 없다', () => {
    const used = new Set(Object.values(FOE_HEAVY_MOTION));
    for (const [species, motion] of Object.entries(FOE_HEAVY_MOTION)) {
        assert.ok(DB.MONSTERS[species], species);
        assert.notEqual(getFoeAct({ baseName: species }, false).motion, motion, species);
        assert.equal(getFoeAct({ baseName: species }, true).motion, motion, species);
    }
    for (const motion of FOE_MOTION_IDS) assert.ok(FOE_MOTION_SPECIES[motion].length > 0 || used.has(motion), motion);
});

test('숨결을 데이터로 선언한 보스는 강타 때 숨결을 내뿜는다', () => {
    const breathers = Object.entries(DB.MONSTERS).filter(([, monster]) => monster.mechanics?.breath);
    assert.ok(breathers.length > 0);
    for (const [species] of breathers) assert.equal(getFoeAct({ baseName: species }, true).motion, 'breath', species);
});

test('표시 이름이 아니라 종으로 찾고, 모르는 종은 예전 동작이다', () => {
    assert.equal(getFoeAct({ name: '거대한 늑대', baseName: '늑대' }, false).motion, 'bite');
    assert.equal(getFoeAct({ name: '성진의 망령', baseName: '해골 병사' }, false).motion, 'thrust');
    assert.equal(getFoeAct({ name: '없는 몬스터' }, false), null);
    assert.equal(strikeTurn(undefined).enemy.outMs, STAGE_STRIKE_OUT_MS);
});

test('색은 적의 원소다 — 다가오는 자연 · 대지 공격만 분류의 기본색이다', () => {
    assert.equal(getFoeAct({ baseName: '레드 드래곤', resistance: '화염' }, true).tint, 'fire');
    assert.equal(getFoeAct({ baseName: '늑대', resistance: '자연' }, false).tint, 'steel');
    assert.equal(getFoeAct({ baseName: '정원 요정', resistance: '자연' }, false).tint, 'nature');
    assert.equal(getFoeAct({ baseName: '돌 거인', resistance: '물리' }, false).tint, 'earth');
});

test('색을 같게 해도 분류마다 효과 그림이 다르다', () => {
    const seen = new Map();
    for (const motion of FOE_MOTION_IDS) {
        const key = pixelsKey(motion);
        assert.ok(key.length > 0, motion);
        assert.equal(seen.get(key), undefined, `${motion} = ${seen.get(key)}`);
        seen.set(key, motion);
        assert.equal(pixelsKey(motion), key, '같은 공격은 언제나 같은 그림이다');
    }
});

test('다가오는 여섯만 주인공에게 닿고 길이 서로 다르다', () => {
    const paths = new Set();
    for (const motion of FOE_MOTION_IDS) {
        const { frames } = getLungeMove(strikeTurn(motion).enemy, -100);
        const farthest = Math.min(...frames.map(({ transform }) => Number(/\((-?[\d.]+)px/.exec(transform)[1])));
        assert.equal(farthest <= -100, FOE_MELEE_MOTIONS.has(motion), motion);
        if (FOE_MELEE_MOTIONS.has(motion)) paths.add(JSON.stringify(frames));
    }
    assert.equal(paths.size, FOE_MELEE_MOTIONS.size);
});

test('닿는 시각은 반격 박자보다 짧고, 날아오는 조각은 그 시각에 주인공에게 닿는다', () => {
    for (const motion of FOE_MOTION_IDS) assert.ok(getStageContactMs(motion) < BALANCE.ENEMY_TURN_DELAY_MS, motion);
    for (const motion of ['shoot', 'bolt']) {
        const [shot] = getFoeEffectPieces({ motion, tint: 'fire' }, layout);
        assert.equal(shot.move, 'travel');
        assert.equal(shot.delayMs + shot.durationMs, STAGE_RANGED_OUT_MS);
        assert.ok(shot.dx > 0, '적 쪽에서 출발한다');
    }
    for (const motion of RANGED) {
        const cues = getStagePoseCues(strikeTurn(motion), { cast: false, defeated: false, timeScale: 1 });
        assert.deepEqual(cues.filter((cue) => cue.actor === 'enemy').map(({ pose }) => pose), ['attack', 'ready'], motion);
        assert.equal(cues.find((cue) => cue.actor === 'hero').atMs, 300 + STAGE_RANGED_OUT_MS, motion);
    }
});

test('내가 때린 차례에도 적의 공격 자세가 끊기지 않는다 — 맞은 자세가 풀리는 때가 반격보다 늦어도 덮지 않는다', () => {
    for (const heroMotion of ['slash', 'smash', 'bolt']) for (const playerCrit of [false, true]) for (const timeScale of [1, 0.5]) for (const motion of FOE_MOTION_IDS) {
        const turn = getStageTurnMotion({
            feedback: { strikeDamage: 60, playerHpDelta: -20, playerCrit, enemyHeavy: false, enemyActed: true, defeatedEnemy: null, marks: [], act: { motion: heroMotion, tint: 'steel' } },
            enemyMaxHp: 100, playerMaxHp: 100, defeated: false, enemyHeld: false, counterDelayMs: 300 * timeScale, timeScale, foeMotion: motion,
        });
        const foe = getStagePoseCues(turn, { cast: false, defeated: false, timeScale, motion: heroMotion }).filter((cue) => cue.actor === 'enemy');
        const attack = foe.findIndex((cue) => cue.pose === 'attack');
        assert.ok(attack > 0, motion);
        assert.ok(foe[attack + 1].atMs >= turn.enemy.delayMs + turn.enemy.outMs, `${heroMotion} → ${motion}: 닿기 전에 자세가 풀린다`);
    }
});

test('맞은 효과는 주인공 몸 위에 있고, 숨결은 적의 입에서 주인공을 지나친다', () => {
    const { hero, enemy } = layout;
    for (const motion of FOE_MOTION_IDS.filter((id) => id !== 'breath')) {
        const { x } = getFoeEffectPieces({ motion, tint: 'steel' }, layout).at(-1);
        assert.ok(Math.abs(x - hero.centerX) < hero.width / 4, `${motion} ${x}`);
    }
    const [breath] = getFoeEffectPieces({ motion: 'breath', tint: 'fire' }, layout);
    const half = (breath.pixels.width * layout.cell) / 2;
    assert.ok(breath.x + half <= enemy.centerX && breath.x + half > enemy.centerX - enemy.width / 2);
    assert.ok(breath.x - half < hero.centerX);
});

test('피한 공격은 맞은 자국을 남기지 않지만 날아온 것은 보인다', () => {
    const dodge = strikeTurn('bolt', { playerHpDelta: 0, marks: [{ id: 'evade', target: 'hero' }] });
    assert.equal(dodge.enemy.push, 0);
    const missed = (motion) => getFoeEffectPieces({ motion, tint: 'steel' }, layout, false).map(({ id }) => id);
    assert.deepEqual(missed('bolt'), ['orb']);
    assert.deepEqual(missed('claw'), []);
    assert.deepEqual(missed('bite'), ['jaw-upper', 'jaw-lower']);
});

test('주인공이 없는 낮은 무대에는 그리지 않는다', () => {
    for (const motion of FOE_MOTION_IDS) assert.deepEqual(getFoeEffectPieces({ motion, tint: 'holy' }, { ...layout, hero: null }), []);
});
