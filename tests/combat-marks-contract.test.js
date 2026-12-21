import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';

import { AT } from '../src/reducers/actionTypes.js';
import { GS } from '../src/reducers/gameStates.js';
import { gameReducer, INITIAL_STATE } from '../src/reducers/gameReducer.js';
import { MSG } from '../src/data/messages.js';
import { COMBAT_MARK_ICONS, COMBAT_MARK_MAX_PER_TARGET, MARK, getCombatMarkIconSrc } from '../src/data/combatMarks.ts';
import { collectCombatMarks } from '../src/reducers/handlers/combatFeedback.js';
import { getCombatAnnouncement } from '../src/utils/combatPresentation.js';
import EnemyStatus from '../src/components/combat/EnemyStatus.tsx';
import TerminalView from '../src/components/TerminalView.tsx';
import { renderStatic } from './helpers/render.ts';

/**
 * 2026-12 글 흔적 걷어내기 V5(전투 표식) + V2(기록 띠 걷어내기).
 * 한 차례에 일어난 일(상태 부여 · 유물 발동 · 회피 · 저항 · 충전 끊기 · 강화)은 무대의 적 · 주인공 위 표식이고,
 * 무대 아래 띠에는 줄이 없다('지난 소식' 단추 + 새 소식 수). 표식은 표시 전용이다 — 기록 줄 · 판정 · 난수는 그대로다.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const NOW = 1_700_000_000_000;

test('아이콘 16종은 그림 스크립트와 같은 목록 · 순서이고 32 × 32 그림이 있다', () => {
    assert.equal(COMBAT_MARK_ICONS.length, 16);
    const script = fs.readFileSync(path.join(ROOT, 'scripts', 'combat_mark_icons.py'), 'utf8');
    const ids = [...script.matchAll(/^\s+\('([a-z-]+)', '/gmu)].map((match) => match[1]);
    assert.deepEqual(ids, [...COMBAT_MARK_ICONS]);
    for (const id of COMBAT_MARK_ICONS) {
        const file = path.join(ROOT, 'public', getCombatMarkIconSrc(id));
        const png = fs.readFileSync(file);
        assert.equal(png.readUInt32BE(16), 32, `${id} 너비`);
        assert.equal(png.readUInt32BE(20), 32, `${id} 높이`);
        assert.ok(MSG.COMBAT_MARK_LABELS[id], `${id} 이름`);
    }
    // 앱 빌드에 들어간다(빌드는 public/을 통째로 복사하지 않는다 — #270).
    const catalog = fs.readFileSync(path.join(ROOT, 'scripts', 'tossAssetCatalog.mjs'), 'utf8');
    assert.match(catalog, /combat-marks/u);
});

test('표식은 기록 줄의 mark(일어난 순서) 다음에 상태 차이다 — 같은 쪽 같은 표식은 한 번, 쪽마다 상한', () => {
    const enemyBefore = { name: '적', hp: 50, maxHp: 100, stunnedTurns: 0, dots: ['poison'] };
    const enemyAfter = { ...enemyBefore, stunnedTurns: 1, cursedTurns: 2, dots: ['poison', 'bleed'], guarding: true };
    const playerBefore = { hp: 50, status: ['burn'], tempBuff: undefined };
    const playerAfter = { hp: 50, status: ['burn', 'curse'], tempBuff: { atk: 0.3, turn: 3 } };
    const marks = collectCombatMarks({
        turnLogs: [{ type: 'success', text: 'a', mark: MARK.heroRelic }, { type: 'x', text: 'b' }, { type: 'y', text: 'c', mark: MARK.heroRelic }],
        playerBefore, playerAfter, enemyBefore, enemyAfter,
    });
    const enemy = marks.filter((mark) => mark.target === 'enemy').map((mark) => mark.id);
    const hero = marks.filter((mark) => mark.target === 'hero').map((mark) => mark.id);
    assert.deepEqual(enemy, ['stun', 'curse', 'bleed'], `쪽마다 ${COMBAT_MARK_MAX_PER_TARGET}개 — 방어 자세는 넘친다`);
    assert.deepEqual(hero, ['relic', 'curse', 'power-up'], '유물은 한 번 · 이미 걸린 화상은 아니다');

    // 이미 걸려 있던 상태 · 줄어든 턴 · 쓰러진 차례(플레이어 없음 · 적 없음)는 표식이 아니다.
    assert.deepEqual(collectCombatMarks({
        turnLogs: [], playerBefore, playerAfter: null,
        enemyBefore: { ...enemyBefore, stunnedTurns: 2 }, enemyAfter: { ...enemyBefore, stunnedTurns: 1 },
    }), []);
    assert.deepEqual(collectCombatMarks({ turnLogs: [], playerBefore, playerAfter: null, enemyBefore, enemyAfter: null }), []);
});

const makeState = (enemy) => ({
    ...structuredClone(INITIAL_STATE),
    player: { ...structuredClone(INITIAL_STATE.player), name: '리베이아', level: 8, loc: '고요한 숲', hp: 900, maxHp: 900, atk: 40 },
    gameState: GS.COMBAT,
    enemy: {
        name: '숲의 정령', baseName: '숲의 정령', level: 3, hp: 100000, maxHp: 100000, atk: 30, def: 0, exp: 1, gold: 1,
        pattern: { guardChance: 0, heavyChance: 0 },
        ...enemy,
    },
});

test('[리듀서] 실명한 적의 공격이 빗나간 차례는 주인공 위 회피 표식이다 — 기록 줄에는 표식이 남지 않는다', () => {
    const state = makeState({ blindTurns: 3 });
    let found = null;
    for (let seed = 1; seed <= 300 && !found; seed += 1) {
        const next = gameReducer(state, { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind: 'attack', expectedTurn: 0, seed, now: NOW } });
        const logs = next.logs.slice(state.logs.length);
        if (logs.some((log) => log.text === MSG.ENEMY_BLIND_MISS(state.enemy.name))) found = next;
    }
    assert.ok(found, '빗나가는 씨앗이 있다');
    assert.ok(found.combatFeedback.marks.some((mark) => mark.id === 'evade' && mark.target === 'hero'), JSON.stringify(found.combatFeedback.marks));
    assert.ok(found.logs.every((log) => !('mark' in log)), '세이브되는 기록 줄은 type · text뿐이다');
    assert.ok(getCombatAnnouncement(found.combatFeedback).includes(MSG.COMBAT_FEEDBACK_MARKS('hero', [MSG.COMBAT_MARK_LABELS.evade])));
});

test('[렌더] 무대는 표식을 그 쪽 위에 아이콘 + 이름으로 그린다 — 11px 하한', () => {
    const html = renderStatic(createElement(EnemyStatus, {
        enemy: { name: '숲의 정령', baseName: '숲의 정령', hp: 50, maxHp: 100 },
        layout: 'stage',
        hero: { src: '/hero.png', hit: false, attack: true },
        marks: [{ id: 'stun', target: 'enemy' }, { id: 'evade', target: 'hero' }],
    }));
    assert.match(html, /data-testid="combat-marks-enemy"[^>]*>.*data-combat-mark="stun"/su);
    assert.match(html, /data-testid="combat-marks-hero"[^>]*>.*data-combat-mark="evade"/su);
    assert.ok(html.includes(getCombatMarkIconSrc('stun')) && html.includes(MSG.COMBAT_MARK_LABELS.stun));
    assert.match(html, /data-hero-attack="true"/u);
    assert.doesNotMatch(html, /text-\[(?:[0-9]|10)px\]/u);
});

test('[V2 렌더] 무대 아래 띠에는 기록 줄이 없고, 단추가 시트를 연 뒤의 새 소식 수를 든다', () => {
    const logs = [{ id: 'a', type: 'system', text: '마을에 도착했다' }, { id: 'b', type: 'success', text: '골드 획득' }];
    const html = renderStatic(createElement(TerminalView, { logs, gameState: GS.IDLE, variant: 'ticker' }));
    assert.match(html, /data-testid="log-sheet-open"/u);
    assert.doesNotMatch(html, /log-ticker-text|data-testid="log-ticker"/u);
    assert.ok(!html.includes('골드 획득'), '줄 글은 띠에 없다(시트에 있다)');
    assert.doesNotMatch(html, /data-testid="log-sheet-unread"/u, '처음 그린 순간은 새 소식이 없다');
});
