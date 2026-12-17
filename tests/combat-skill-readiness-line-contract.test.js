import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import CombatPanel from '../src/components/tabs/CombatPanel.tsx';
import { MSG } from '../src/data/messages.ts';
import { getCombatSkillTray, isSkillReadinessLineShown } from '../src/utils/combatSkillTray.ts';
import { getJobSkills } from '../src/utils/gameUtils.ts';
import { calculateFullStats } from '../src/utils/statsCalculator.ts';
import { renderStatic, makePlayerFixture } from './helpers/render.ts';

/**
 * 완성도 로드맵 단계 0-3(R8 b · 원장 §207 관찰): 전투 조작판의 고른 기술 줄('준비한 기술 · 이름 · 기력 N · 사용 가능')은
 * 쓸 수 있을 때 '기술' 단추 둘째 줄(고른 기술 이름)과 칸의 기력을 되풀이한다. 막혔을 때(재사용 대기 · 기력 부족)는 이유를 말하는
 * 유일한 줄이다. 그래서 막혔을 때만 화면에 그리고, 줄 자체는 늘 문서에 남는다 — '기술' 단추의 `aria-describedby`가 읽고,
 * e2e(`combat-focus` · `combat-skill-tray`)가 `combat-skill-readiness`의 상태 · 문구를 읽는다.
 */

const knight = (overrides = {}) => makePlayerFixture({ name: '시험 기사', job: '팔라딘', level: 45, hp: 400, mp: 500, ...overrides });
const enemy = () => ({
    name: '슬라임', baseName: '슬라임', level: 45, hp: 500, maxHp: 500, atk: 40, def: 10, exp: 10, gold: 10,
});
const renderPanel = (player) => renderStatic(createElement(CombatPanel, {
    player,
    actions: {
        getSelectedSkill: () => {
            const skills = getJobSkills(player);
            return skills[(player.skillLoadout?.selected ?? 0) % skills.length] ?? null;
        },
        selectSkill: () => {}, combat: () => {}, combatUseItem: () => {}, useItem: () => {},
    },
    enemy: enemy(),
    stats: calculateFullStats(player),
    isAiThinking: false,
    mobile: true,
}));
const lineTag = (html) => html.match(/<div[^>]*data-testid="combat-skill-readiness-line"[^>]*>/)?.[0] ?? '';
const skillButtonTag = (html) => html.match(/<button[^>]*data-testid="combat-action-skill"[^>]*>/)?.[0] ?? '';

test('판정: 쓸 수 있으면(ready) 그리지 않고, 막힌 상태(재사용 대기 · 기력 부족 · 기술 없음)는 그린다', () => {
    assert.equal(isSkillReadinessLineShown({ state: 'ready' }), false);
    for (const state of ['cooldown', 'energy', 'missing']) assert.equal(isSkillReadinessLineShown({ state }), true, state);
});

test('쓸 수 있는 고른 기술 — 줄은 화면에서 내리고(sr-only) 문서에는 남아 단추 설명이 된다', () => {
    const player = knight({ skillLoadout: { selected: 0, cooldowns: {} } });
    const selected = getCombatSkillTray(player).find((entry) => entry.selected);
    assert.equal(selected.state, 'ready');
    const html = renderPanel(player);
    const tag = lineTag(html);
    assert.ok(tag, '줄이 문서에 있다');
    assert.match(tag, /data-line-shown="false"/);
    assert.match(tag, /\bsr-only\b/, '화면에서 내린다');
    assert.ok(html.includes('data-testid="combat-skill-readiness"'), 'e2e가 읽는 줄 유지');
    assert.ok(html.includes(`${selected.name} · ${selected.detailLabel}`), '문구는 그대로');
    assert.match(skillButtonTag(html), /aria-describedby="combat-skill-readiness"/, '단추 설명은 이 줄을 읽는다');
    assert.ok(html.includes('data-testid="combat-action-skill-name"'), '고른 기술 이름은 단추 둘째 줄이 보인다');
});

test('재사용 대기 · 기력 부족 — 줄을 화면에 그려 막힌 이유를 말한다', () => {
    const skills = getJobSkills(knight());
    const cooling = knight({ skillLoadout: { selected: 0, cooldowns: { [skills[0].name]: 2 } } });
    const costly = [...skills].sort((a, b) => (b.mp || 0) - (a.mp || 0))[0];
    const costlyIndex = skills.findIndex((skill) => skill.name === costly.name);
    const starving = knight({ mp: 0, skillLoadout: { selected: costlyIndex, cooldowns: {} } });
    for (const [label, player, state] of [['대기', cooling, 'cooldown'], ['기력', starving, 'energy']]) {
        const selected = getCombatSkillTray(player).find((entry) => entry.selected);
        assert.equal(selected.state, state, label);
        const tag = lineTag(renderPanel(player));
        assert.match(tag, /data-line-shown="true"/, label);
        assert.doesNotMatch(tag, /\bsr-only\b/, `${label}: 화면에 보인다`);
        assert.ok(renderPanel(player).includes(MSG.COMBAT_SKILL_READY_LABEL), label);
    }
});
