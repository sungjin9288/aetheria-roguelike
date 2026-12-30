import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DB } from '../src/data/db.ts';
import * as traits from '../src/data/traits.ts';
import { CLASS_SKILL_MOTION, SKILL_MOTION_IDS, TRAIT_SKILL_MOTION, getCombatAct, getSkillMotion, MELEE_MOTIONS, RANGED_MOTIONS } from '../src/data/skillMotion.ts';

const activeSkills = (job) => DB.CLASSES[job].skills.filter((skill) => !skill.passive);
const findTraitSkills = (value, found = new Map()) => {
    if (!value || typeof value !== 'object') return found;
    if (value.skill?.name && value.skill?.type) found.set(value.skill.name, value.skill);
    Object.values(value).forEach((child) => findTraitSkills(child, found));
    return found;
};
const traitSkills = findTraitSkills({ ...traits });

test('패시브가 아닌 모든 직업 기술에 분류가 있고, 없는 기술의 줄은 없다', () => {
    assert.deepEqual(Object.keys(CLASS_SKILL_MOTION).sort(), Object.keys(DB.CLASSES).sort());
    for (const job of Object.keys(DB.CLASSES)) {
        assert.deepEqual(Object.keys(CLASS_SKILL_MOTION[job]).sort(), activeSkills(job).map((skill) => skill.name).sort(), job);
    }
});

test('특성 기술도 모두 분류가 있다', () => {
    assert.ok(traitSkills.size >= 8);
    assert.deepEqual(Object.keys(TRAIT_SKILL_MOTION).sort(), [...traitSkills.keys()].sort());
});

test('피해를 주는 기술만 적에게 닿는 분류이고, 피해 없는 기술은 때리는 분류가 아니다', () => {
    const check = (job, skill) => {
        const motion = getSkillMotion(job, skill);
        assert.ok(SKILL_MOTION_IDS.includes(motion), `${job} ${skill.name}`);
        const strikes = MELEE_MOTIONS.has(motion) || RANGED_MOTIONS.has(motion);
        assert.equal(strikes, (skill.mult ?? 0) > 0, `${job} ${skill.name} → ${motion}`);
    };
    for (const job of Object.keys(DB.CLASSES)) activeSkills(job).forEach((skill) => check(job, skill));
    traitSkills.forEach((skill) => check('모험가', skill));
});

test('때리지 않는 기술의 분류는 효과와 맞는다', () => {
    const allowed = {
        hp_regen: ['heal'], def_up: ['guard'], counter: ['guard'], stealth: ['veil'], escape_100: ['flee'],
        atk_up: ['power'], berserk: ['power'], all_up: ['power'], mp_regen: ['power'], extraTurn: ['power'], resetCooldowns: ['power'],
        fear: ['hex'], blind: ['hex'], taunt: ['hex'], stun: ['hex'],
    };
    for (const job of Object.keys(DB.CLASSES)) {
        activeSkills(job).filter((skill) => !(skill.mult > 0)).forEach((skill) => {
            assert.ok(allowed[skill.effect]?.includes(getSkillMotion(job, skill)), `${job} ${skill.name} (${skill.effect})`);
        });
    }
});

test('활 직업의 일반 공격은 쏘기이고, 무기 마법은 무기의 원소를 따른다', () => {
    assert.equal(getCombatAct('레인저', { kind: 'attack' }).motion, 'shoot');
    assert.equal(getCombatAct('전사', { kind: 'attack' }).motion, 'slash');
    assert.deepEqual(getCombatAct('전사', { kind: 'skill', skill: { name: '루멘 스피어 · 성검', type: '빛', fromWeapon: true } }), { motion: 'bolt', tint: 'holy' });
    assert.equal(getCombatAct('전사', { kind: 'skill', skill: { name: '없는 기술' } }), null);
});
