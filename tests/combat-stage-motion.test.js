import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { BALANCE } from '../src/data/constants.ts';
import {
    STAGE_APPROACH_SCALE, STAGE_HIT_STOP, STAGE_KNOCKBACK, STAGE_LEAP_LAND, STAGE_MEETING_HEAVY_MS, STAGE_MEETING_MS, STAGE_STRIKE_BACK_MS, STAGE_STRIKE_OUT_MS,
} from '../src/data/combatStage.ts';
import { advanceStageGround } from '../src/hooks/useStageGround.ts';
import { advanceStageMeeting } from '../src/hooks/useStageMeeting.ts';
import { getHitStopMs, getLungeMove, getRecoilMove, getStageTurnMotion, isStageCast } from '../src/utils/combatStageMotion.ts';
import { getCombatBeatTiming } from '../src/utils/combatPresentation.ts';

/** 2026-12 조우 무대의 몸짓 — 때린 쪽이 나서고, 맞는 순간 둘이 멈추고, 맞은 쪽이 밀렸다 돌아온다. 표시만이다. */
const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const feedback = (extra = {}) => ({ enemyDamage: 0, strikeDamage: extra.enemyDamage ?? 0, playerHpDelta: 0, playerCrit: false, enemyHeavy: false, enemyActed: false, marks: [], ...extra });
const turn = (extra, options = {}) => getStageTurnMotion({
    feedback: feedback(extra), enemyMaxHp: 100, playerMaxHp: 200, defeated: false, enemyHeld: false, counterDelayMs: BALANCE.ENEMY_TURN_DELAY_MS, timeScale: 1, ...options,
});

test('[타격 멈춤] 치명타 · 큰 피해일수록 길고 상한이 있다', () => {
    assert.equal(getHitStopMs(0, false), STAGE_HIT_STOP.base);
    assert.ok(getHitStopMs(0.05, true) > getHitStopMs(0.05, false));
    assert.ok(getHitStopMs(0.4, false) > getHitStopMs(0.05, false));
    assert.equal(getHitStopMs(1, true), STAGE_HIT_STOP.max);
    // 내 타격의 멈춤까지는 적 반격이 시작되기 전에 끝난다 — 두 차례의 멈춤이 겹치지 않는다.
    assert.ok(STAGE_STRIKE_OUT_MS + STAGE_HIT_STOP.max < BALANCE.ENEMY_TURN_DELAY_MS);
    // 처치의 멈춤 · 쓰러짐은 결과 카드 전에 끝난다.
    assert.ok(STAGE_STRIKE_OUT_MS + STAGE_HIT_STOP.max + STAGE_STRIKE_BACK_MS < BALANCE.KILL_BEAT_MS);
});

test('[차례] 피해를 준 쪽만 나서고, 적은 반격 박자 뒤에 나선다', () => {
    const both = turn({ enemyDamage: 20, playerHpDelta: -30, enemyActed: true });
    assert.equal(both.hero.delayMs, 0);
    assert.equal(both.enemy.delayMs, BALANCE.ENEMY_TURN_DELAY_MS);
    assert.ok(both.hero.push >= STAGE_KNOCKBACK.base && both.enemy.push <= STAGE_KNOCKBACK.max);

    const guarded = turn({ enemyDamage: 20, enemyActed: true });
    assert.equal(guarded.enemy, null, '방어 자세 · 충전 차례의 적은 나서지 않는다');
    const poisoned = turn({ playerHpDelta: -5 });
    assert.equal(poisoned.enemy, null, '적이 행동하지 않은 차례의 지속 피해');
    assert.equal(poisoned.hero, null);

    const dodged = turn({ enemyActed: true, marks: [{ id: 'evade', target: 'hero' }] });
    assert.ok(dodged.enemy, '피한 공격도 적은 나선다');
    assert.equal(dodged.enemy.push, 0);
    assert.equal(dodged.enemy.stopMs, 0, '맞지 않았으면 멈춤이 없다');
    assert.equal(getRecoilMove(dodged.enemy, 0), null);
});

test('[차례] 때리지 않은 적은 나서지 않는다 — 방어 · 충전 · 충전이 끊긴 차례에 잃은 생명은 지속 피해다', () => {
    const poisoned = { enemyActed: true, playerHpDelta: -5 };
    assert.ok(turn(poisoned).enemy.push > 0, '때린 차례');
    assert.equal(turn(poisoned, { enemyHeld: true }).enemy, null, '방어 자세 · 힘을 모은 차례');
    assert.equal(turn({ ...poisoned, marks: [{ id: 'charge-break', target: 'enemy' }] }).enemy, null, '충전이 끊긴 차례');
    // 방어 자세가 남은 채 덤볐다가 빗나간 공격은 그대로 나선다.
    assert.equal(turn({ ...poisoned, marks: [{ id: 'evade', target: 'hero' }] }, { enemyHeld: true }).enemy.push, 0);
});

test('[차례] 물약 · 보조 기술 차례에 들어간 지속 피해로는 덤비지 않는다 — 내 행동이 직접 준 피해만 센다', () => {
    const healed = { enemyDamage: 12, strikeDamage: 0, playerHpDelta: 40, enemyActed: true };
    assert.equal(turn(healed).hero, null);
    assert.equal(isStageCast(feedback(healed)), true, '물약은 손을 뻗는 차례다');
    // 때린 차례의 세기는 지속 피해를 섞지 않는다.
    assert.equal(turn({ enemyDamage: 60, strikeDamage: 20 }).hero.push, turn({ enemyDamage: 20 }).hero.push);
});

test('[차례] 반사 피해로 쓰러진 적은 덤비지 않고, 처치와 함께 선 다음 적은 맞은 몸짓을 하지 않는다', () => {
    const killed = { enemyDamage: 40, enemyActed: true, playerHpDelta: -30, defeatedEnemy: { name: '마왕', baseName: '마왕', hp: 0, maxHp: 40 } };
    const reflected = turn(killed, { defeated: true, counterDelayMs: 0 });
    assert.ok(reflected.hero, '주인공의 마지막 일격은 그대로');
    assert.equal(reflected.enemy, null);
    assert.deepEqual(turn(killed, { defeated: false }), { hero: null, enemy: null }, '무대의 적은 쓰러진 적이 아니다');
});

test('[속도] 전투 속도 배율은 나서기 · 멈춤 · 돌아오기에 모두 걸린다', () => {
    const normal = turn({ enemyDamage: 50, playerCrit: true }).hero;
    const fast = turn({ enemyDamage: 50, playerCrit: true }, { timeScale: BALANCE.COMBAT_FAST_TIME_SCALE }).hero;
    for (const key of ['outMs', 'stopMs', 'backMs']) assert.equal(fast[key], normal[key] * BALANCE.COMBAT_FAST_TIME_SCALE, key);
    assert.equal(fast.push, normal.push, '거리는 그대로');
});

test('[틀] 맞는 순간부터 멈춘 동안 두 사람이 움직이지 않고, 끝나면 제자리다', () => {
    const strike = turn({ enemyDamage: 40, playerCrit: true }).hero;
    const lunge = getLungeMove(strike, 60);
    const recoil = getRecoilMove(strike, 10);
    for (const move of [lunge, recoil]) {
        const offsets = move.frames.map((frame) => frame.offset);
        assert.deepEqual(offsets, [...offsets].sort((a, b) => a - b));
        assert.equal(offsets[0], 0);
        assert.equal(offsets.at(-1), 1);
        assert.equal(move.frames.at(-1).transform, 'translateX(0.00px)');
    }
    const at = (move, index) => move.delay + move.frames[index].offset * move.duration;
    assert.equal(lunge.frames[2].transform, lunge.frames[3].transform, '때린 쪽이 멈춘다');
    assert.equal(recoil.frames[0].transform, recoil.frames[1].transform, '맞은 쪽이 멈춘다');
    assert.ok(Math.abs(at(lunge, 2) - at(recoil, 0)) < 1e-6 && Math.abs(at(lunge, 3) - at(recoil, 1)) < 1e-6, '함께 멈추고 함께 풀린다');
});

test('[만남] 적이 없던 무대에 나타난 그 한 번만 열리고, 첫 그림 · 복원 · 차례가 지난 뒤에는 닫힌다', () => {
    const start = { epoch: 1, live: false, count: 0, open: false, turnKey: null };
    const met = advanceStageMeeting(start, { live: true, epoch: 1, turnKey: null });
    assert.deepEqual([met.open, met.count], [true, 1]);
    assert.equal(advanceStageMeeting(met, { live: true, epoch: 1, turnKey: null }), met, '바뀐 것이 없으면 같은 객체(다시 그리지 않는다)');
    assert.equal(advanceStageMeeting(met, { live: true, epoch: 1, turnKey: 'turn-1' }).open, false, '바로 공격하면 끝난다');
    assert.equal(advanceStageMeeting(start, { live: true, epoch: 2, turnKey: null }).open, false, '전투로 복원');
    const restored = { epoch: 2, live: true, count: 0, open: false, turnKey: null };
    assert.equal(advanceStageMeeting(restored, { live: true, epoch: 2, turnKey: null }), restored, '전투로 처음 그린 화면');
    const down = advanceStageMeeting({ ...met, open: false }, { live: false, epoch: 1, turnKey: 'k' });
    assert.equal(down.open, false);
    assert.equal(advanceStageMeeting(down, { live: true, epoch: 1, turnKey: 'k' }).count, 2, '이어지는 다음 적은 새 만남');
});

test('[만남] 쓰러뜨린 적의 자리에 곧바로 선 다른 종도 만남이고, 2페이즈의 이름 바꿈은 아니다', () => {
    const fight = { epoch: 1, live: true, species: '마왕', count: 0, open: false, turnKey: 'a' };
    assert.equal(advanceStageMeeting(fight, { live: true, species: '마왕', epoch: 1, turnKey: 'b' }), fight, '종이 같으면 이름이 바뀌어도 그대로');
    const next = advanceStageMeeting(fight, { live: true, species: '원시의 신', epoch: 1, turnKey: 'b' });
    assert.deepEqual([next.open, next.count], [true, 1]);
    assert.equal(advanceStageMeeting(next, { live: true, species: '원시의 신', epoch: 1, turnKey: 'b' }), next, '한 번만');
    assert.equal(advanceStageMeeting(fight, { live: false, species: '마왕', epoch: 1, turnKey: 'b' }).open, false, '쓰러지는 동안');
    assert.equal(advanceStageMeeting(fight, { live: true, species: '원시의 신', epoch: 2, turnKey: null }).open, false, '복원');
});

test('[자리] 싸우는 땅은 적이 나타난 순간의 것이다 — 승리 정산이 탐험 수 · 지도를 바꿔도 쓰러지는 적의 뒤가 바뀌지 않는다', () => {
    let reads = 0;
    const read = () => { reads += 1; return { biome: 'forest', seed: reads, time: 'day', weather: 'clear' }; };
    const empty = { epoch: 1, live: false, setting: null };
    assert.equal(advanceStageGround(empty, { present: false, live: false, epoch: 1 }, read), empty);
    const fight = advanceStageGround(empty, { present: true, live: true, epoch: 1 }, read);
    assert.equal(fight.setting.seed, 1);
    assert.equal(advanceStageGround(fight, { present: true, live: true, epoch: 1 }, read), fight, '차례가 지나도 같은 객체');
    const down = advanceStageGround(fight, { present: true, live: false, epoch: 1 }, read);
    assert.equal(down.setting, fight.setting, '쓰러지는 동안');
    assert.equal(advanceStageGround(down, { present: true, live: true, epoch: 1 }, read).setting.seed, 2, '이어지는 다음 적은 새 자리');
    assert.equal(advanceStageGround(fight, { present: true, live: true, epoch: 2 }, read).setting.seed, 3, '복원');
    assert.equal(advanceStageGround(down, { present: false, live: false, epoch: 1 }, read).setting, null);
    assert.equal(reads, 3);
});

test('[만남] 적은 튀어나와 내려앉는 순간 덤비는 자세를 푼다 — CSS의 착지와 같은 때다', () => {
    const [, length, delay] = css.match(/animation: ae-stage-leap calc\(var\(--ae-stage-beat\) \* ([\d.]+)\) linear calc\(var\(--ae-stage-beat\) \* ([\d.]+)\)/);
    assert.ok(Math.abs(Number(length) + Number(delay) - STAGE_LEAP_LAND) < 1e-9);
});

test('[처치] 쓰러지기는 칼이 닿은 뒤에 시작해 처치 박자 안에 끝난다', () => {
    const [, length, delay] = css.match(/animation: ae-stage-dissolve calc\((\d+)ms [^)]*\)\) ease-in calc\((\d+)ms/).map(Number);
    assert.ok(delay >= STAGE_STRIKE_OUT_MS + STAGE_HIT_STOP.base, `쓰러지기 시작 ${delay}`);
    assert.ok(delay + length <= BALANCE.KILL_BEAT_MS, `${delay + length} > ${BALANCE.KILL_BEAT_MS}`);
});

test('[처치] 도장은 처치 박자가 끝나기 전에 찍힌다 — 전투 속도 ×2 · 움직임 줄이기도 같다', () => {
    const delay = Number(css.match(/\.ae-stage-stamp \.aether-defeated-stamp \{ animation-delay: calc\((\d+)ms \* var\(--ae-combat-time, 1\)\)/)[1]);
    // 전역 움직임 줄이기 규칙은 길이만 줄이고 지연은 남긴다 — 도장의 애니메이션을 꺼야 지연이 없다.
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{\n([\s\S]*?)\n\}/g)].map(([, body]) => body).join('\n');
    const reducedDelay = /\.ae-stage-stamp \.aether-defeated-stamp \{\s*animation: none;/.test(reduced) ? 0 : delay;
    for (const timeScale of [1, BALANCE.COMBAT_FAST_TIME_SCALE]) {
        const [beat, reducedBeat] = [false, true].map((still) => getCombatBeatTiming(still, timeScale).killBeatMs);
        assert.ok(delay * timeScale < beat, `×${timeScale}: ${delay * timeScale} ≥ ${beat}`);
        assert.ok(reducedDelay * timeScale < reducedBeat, `움직임 줄이기 ×${timeScale}: ${reducedDelay * timeScale} ≥ ${reducedBeat}`);
    }
});

test('[만남] 전체가 1초 안이고 정예 · 보스만 조금 더 무겁다', () => {
    assert.ok(STAGE_MEETING_MS < STAGE_MEETING_HEAVY_MS && STAGE_MEETING_HEAVY_MS <= 1000);
    assert.ok(STAGE_APPROACH_SCALE.heavy < STAGE_APPROACH_SCALE.normal && STAGE_APPROACH_SCALE.normal < 1);
    // 조각마다 시작 + 길이가 전체 안이다 — 속성이 사라질 때 끊기는 조각이 없다.
    const block = css.slice(css.indexOf('/* 만나는 순간(한 번'), css.indexOf('/* V5 전투 표식'));
    const pieces = [...block.matchAll(/ae-stage-[a-z-]+ calc\(var\(--ae-stage-beat\) \* ([\d.]+)\) [^;,]*?(?:cubic-bezier\([^)]*\) )?(?:calc\(var\(--ae-stage-beat\) \* ([\d.]+)\))?/g)];
    assert.ok(pieces.length >= 9, `조각 ${pieces.length}`);
    for (const [text, length, delay] of pieces) assert.ok(Number(length) + Number(delay ?? 0) <= 1.0001, text);
    assert.match(block, /--ae-stage-beat: calc\(var\(--ae-stage-meet\) \* var\(--ae-combat-time, 1\)\)/, '전투 속도');
    assert.match(block, /@keyframes ae-stage-approach \{[^}]*\}\s*100% \{ transform: translateX\(0\) scale\(1\); \}/, '끝은 제 배율');
});
