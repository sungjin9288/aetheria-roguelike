import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import CombatPanel from '../src/components/tabs/CombatPanel.tsx';
import { CLASSES } from '../src/data/classes.ts';
import { MSG } from '../src/data/messages.ts';
import { getCombatSkillKind, getCombatSkillTray } from '../src/utils/combatSkillTray.ts';
import { getSkillElement, hitsEnemyWeakness, isDamagingSkill } from '../src/systems/skillPower.ts';
import { getJobSkills } from '../src/utils/gameUtils.ts';
import { calculateFullStats } from '../src/utils/statsCalculator.ts';
import { renderStatic, makePlayerFixture } from './helpers/render.ts';

/**
 * 2026-12 컨셉 D 나머지(원장 §207) — 전투 조작판의 정체성. 표시만이고 판정 · 난수 · 세이브는 그대로다.
 *
 *  1. 기술 칸마다 종류 아이콘 — 위력 기술은 엔진이 피해에 쓰는 원소(`getSkillElement`, 원소가 아니면 '물리'), 위력 없는 기술은
 *     회복(`hp_regen`) · 방해(`type: 'debuff'`) · 보조. 아이콘이 말하는 원소는 약점 표시와 같은 판정이다 — 약점 칸이면 그 아이콘이
 *     적의 약점 원소다(다르면 화면이 두 원소를 말한다).
 *  2. 종류는 칸의 접근성 이름에도 실린다.
 *  3. '기술' 단추는 누르면 쓰는 기술(고른 기술)의 이름을 아래 줄에 보인다 — 칸의 고른 기술과 같은 이름이다.
 *  4. 행동 네 개는 자기 이름표(`data-combat-action`)를 들고, 금빛 주 행동은 여전히 공격 하나다(단추 종류는 그대로).
 */

const ELEMENTS = ['냉기', '대지', '물리', '바람', '빛', '어둠', '에테르', '자연', '화염'];
const NONELEMENT = ['heal', 'hinder', 'support'];

const actionsFor = (player) => ({
    getSelectedSkill: () => {
        const skills = getJobSkills(player);
        return skills[(player.skillLoadout?.selected ?? 0) % skills.length] ?? null;
    },
    selectSkill: () => {},
    combat: () => {},
    combatUseItem: () => {},
    useItem: () => {},
});

const enemyWith = (weakness) => ({
    name: '정예 숲의 정령', baseName: '숲의 정령', level: 30, hp: 900, maxHp: 900, atk: 60, def: 20,
    exp: 240, gold: 180, isElite: true, isBoss: false, weakness, pattern: { heavyChance: 0.2, guardChance: 0.1 },
});

const renderPanel = (player, enemy) => renderStatic(createElement(CombatPanel, {
    player, actions: actionsFor(player), enemy, stats: calculateFullStats(player), isAiThinking: false, mobile: true,
}));

const chipTags = (html) => [...html.matchAll(/<button[^>]*data-testid="combat-skill-chip"[^>]*>/g)].map((m) => m[0]);

/** 종류를 가진 기술을 모두 가진 직업 — 18개 직업 전부의 기술을 한 번씩 본다. */
const playersByJob = () => Object.keys(CLASSES).map((job) => makePlayerFixture({ name: '시험', job, level: 60, hp: 400, mp: 900 }));

test('[종류] 위력 기술은 엔진 원소, 위력 없는 기술은 회복 · 방해 · 보조', () => {
    assert.equal(getCombatSkillKind({ mult: 2, type: '화염' }, { elem: '물리' }), '화염');
    assert.equal(getCombatSkillKind({ mult: 2 }, { elem: '빛' }), '빛', '기술 원소가 없으면 무기 원소');
    assert.equal(getCombatSkillKind({ mult: 2 }, null), '물리', '무기 원소도 없으면 물리');
    assert.equal(getCombatSkillKind({ mult: 2, type: 'debuff' }, { elem: '어둠' }), '어둠', '원소가 아닌 종류는 무기 원소');
    assert.equal(getCombatSkillKind({ mult: 0, effect: 'hp_regen' }, { elem: '빛' }), 'heal');
    assert.equal(getCombatSkillKind({ mult: 0, type: 'debuff', effect: 'fear' }, { elem: '빛' }), 'hinder');
    assert.equal(getCombatSkillKind({ mult: 0, type: 'buff', effect: 'atk_up' }, { elem: '빛' }), 'support');
    assert.equal(getCombatSkillKind({ effect: 'stealth' }, { elem: '빛' }), 'support', '위력이 없으면 원소를 말하지 않는다');
});

test('[일치] 모든 직업의 모든 기술 — 종류는 닫힌 집합이고, 위력 기술의 아이콘은 엔진 원소 · 약점 판정과 같은 원소다', () => {
    const kinds = new Set();
    for (const player of playersByJob()) {
        const stats = calculateFullStats(player);
        const skills = getJobSkills(player);
        for (const weakness of ELEMENTS) {
            const enemy = enemyWith(weakness);
            const tray = getCombatSkillTray(player, { enemy, stats });
            for (const entry of tray) {
                const skill = skills.find((candidate) => candidate.name === entry.name);
                kinds.add(entry.kind);
                assert.ok(ELEMENTS.includes(entry.kind) || NONELEMENT.includes(entry.kind), `${player.job} ${entry.name}: ${entry.kind}`);
                assert.equal(ELEMENTS.includes(entry.kind), isDamagingSkill(skill), `${entry.name}: 원소 아이콘 ⇔ 위력 기술`);
                if (isDamagingSkill(skill) && ELEMENTS.includes(getSkillElement(skill, stats))) {
                    assert.equal(entry.kind, getSkillElement(skill, stats), `${entry.name}: 엔진이 피해에 쓰는 원소`);
                }
                // 약점 칸이면 아이콘이 그 약점 원소다 — 화면이 한 칸에서 두 원소를 말하지 않는다.
                if (entry.weak) assert.equal(entry.kind, weakness, `${player.job} ${entry.name}: 약점 ${weakness} 칸의 아이콘`);
                assert.equal(entry.weak, hitsEnemyWeakness(skill, enemy, stats));
            }
        }
    }
    // 실제 데이터가 세 비원소 종류와 여러 원소를 모두 쓴다 — 한 종류로 무너지면 아이콘이 정보가 아니다.
    for (const kind of NONELEMENT) assert.ok(kinds.has(kind), `비원소 종류 ${kind}가 실제 기술에 있다`);
    assert.ok(ELEMENTS.filter((element) => kinds.has(element)).length >= 5, `원소 종류 ${[...kinds].join(',')}`);
});

test('[화면] 칸마다 종류 아이콘 · data-skill-kind, 접근성 이름에 종류가 실린다', () => {
    for (const player of playersByJob()) {
        const html = renderPanel(player, enemyWith('빛'));
        const tray = getCombatSkillTray(player, { enemy: enemyWith('빛'), stats: calculateFullStats(player) });
        const chips = chipTags(html);
        assert.equal(chips.length, tray.length, player.job);
        assert.equal(html.split('data-testid="combat-skill-chip-kind"').length - 1, tray.length, `${player.job}: 칸마다 아이콘 하나`);
        for (const [index, tag] of chips.entries()) {
            const entry = tray[index];
            assert.match(tag, new RegExp(`data-skill-kind="${entry.kind}"`), `${player.job} ${entry.name}`);
            const label = NONELEMENT.includes(entry.kind) ? MSG.COMBAT_SKILL_KIND_NONELEMENT[entry.kind] : entry.kind;
            assert.ok(tag.includes(`aria-label="${entry.name} · ${label} · `), `${entry.name}: 접근성 이름에 종류 '${label}'`);
        }
    }
});

test('[단추] 기술 단추는 고른 기술의 이름을 아래 줄에 보인다 — 칸의 고른 기술과 같다', () => {
    const base = makePlayerFixture({ name: '시험 기사', job: '팔라딘', level: 45, hp: 400, mp: 500 });
    const skills = getJobSkills(base);
    for (const selected of [0, 1, skills.length - 1]) {
        const player = { ...base, skillLoadout: { selected, cooldowns: {} } };
        const html = renderPanel(player, enemyWith('어둠'));
        const button = html.match(/<button[^>]*data-testid="combat-action-skill"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? '';
        const name = button.match(/data-testid="combat-action-skill-name"[^>]*>([^<]+)</)?.[1];
        assert.equal(name, skills[selected].name, `고른 기술 ${selected}`);
        const currentChip = chipTags(html).find((tag) => tag.includes('aria-current="true"'));
        assert.match(currentChip ?? '', new RegExp(`data-skill-name="${skills[selected].name}"`), '칸의 고른 기술과 같은 이름');
    }
    // 기술이 없으면 아래 줄도 없다.
    const novice = makePlayerFixture({ name: '시험', job: '모험가', level: 1, hp: 100, mp: 30, skills: [] });
    const noSkill = renderStatic(createElement(CombatPanel, {
        player: novice,
        actions: { ...actionsFor(novice), getSelectedSkill: () => null },
        enemy: enemyWith('빛'),
        stats: calculateFullStats(novice),
        isAiThinking: false,
        mobile: true,
    }));
    assert.doesNotMatch(noSkill, /data-testid="combat-action-skill-name"/);
});

test('[행동] 네 행동은 자기 이름표를 들고 금빛 주 행동은 공격 하나다', () => {
    const player = makePlayerFixture({ name: '시험 기사', job: '팔라딘', level: 45, hp: 400, mp: 500 });
    const html = renderPanel(player, enemyWith('빛'));
    const tags = Object.fromEntries(['attack', 'skill', 'item', 'escape'].map((key) => [
        key, html.match(new RegExp(`<button[^>]*data-testid="combat-action-${key}"[^>]*>`))?.[0] ?? '',
    ]));
    for (const [key, tag] of Object.entries(tags)) assert.match(tag, new RegExp(`data-combat-action="${key}"`), key);
    assert.deepEqual(
        Object.fromEntries(Object.entries(tags).map(([key, tag]) => [key, tag.match(/data-variant="([a-z]+)"/)?.[1]])),
        { attack: 'primary', skill: 'glass', item: 'glass', escape: 'ghost' },
    );
    assert.equal(html.split('data-variant="primary"').length - 1, 1, '금빛 주 행동은 하나');
});
