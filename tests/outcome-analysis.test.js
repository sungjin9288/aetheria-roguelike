import test from 'node:test';
import assert from 'node:assert/strict';

import {
    getPostCombatRecommendation,
    getPostCombatVitalsLow,
    getRunSummaryAnalysis,
} from '../src/utils/outcomeAnalysis.js';

test('post combat vitals and recommendation flag risky wins and recovery actions', () => {
    const result = {
        enemy: '재앙의 망령',
        enemyTier: 'ELITE',
        playerHp: 28,
        playerMaxHp: 180,
        playerMp: 12,
        playerMaxMp: 80,
        invFull: true,
        items: ['검은 수정'],
    };
    assert.deepEqual(getPostCombatVitalsLow(result), { hpLow: true, mpLow: true });
    assert.deepEqual(getPostCombatRecommendation(result), { target: 'inventory', label: '회복 아이템 확인', inventoryFilter: 'hp' });
});

test('post combat vitals respect explicit hp/mp flags when ratios are absent', () => {
    const vitals = getPostCombatVitalsLow({
        enemy: '테스트 골렘',
        exp: 22,
        gold: 18,
        items: ['룬 마도서', '강철 롱소드'],
        hpLow: false,
        mpLow: false,
    });
    const recommendation = getPostCombatRecommendation({
        enemy: '테스트 골렘',
        exp: 22,
        gold: 18,
        items: [],
        hpLow: false,
        mpLow: false,
    });

    assert.deepEqual(vitals, { hpLow: false, mpLow: false });
    assert.deepEqual(recommendation, { target: 'continue', label: '계속 탐험' });
});

test('run summary analysis recommends a next-run focus from weak runs', () => {
    const analysis = getRunSummaryAnalysis({
        level: 9,
        kills: 18,
        bossKills: 0,
        relicsFound: 1,
        totalGold: 900,
        primaryBuild: '균형형 성장',
        difficultyLabel: '위기',
        recentWinRate: 42,
    });

    assert.equal(analysis.headline, '초반에 멈춘 여정');
    assert.ok(analysis.notes.some((note) => note.includes('균형형 성장')));
    assert.ok(analysis.focus.some((focus) => focus.includes('유물')));
});
