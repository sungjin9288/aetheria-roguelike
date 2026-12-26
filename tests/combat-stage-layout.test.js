import test from 'node:test';
import assert from 'node:assert/strict';

import monsterArt from '../src/data/monsterArtManifest.json' with { type: 'json' };
import { STAGE_APPROACH_SCALE, STAGE_HERO_ROWS, STAGE_ROW_MAX_HEIGHT } from '../src/data/combatStage.ts';
import { DB } from '../src/data/db.ts';
import { getAvatarSpriteCandidates } from '../src/utils/avatarSpriteCandidates.ts';
import { getCombatStageLayout, getStageCellPx, getStageHeroArt, getStageMonsterArt } from '../src/utils/combatStageLayout.ts';

/** 2026-12 조우 무대의 자리 — 어느 종 · 직업 · 무대 크기에서도 두 사람이 한 바닥선에 서고, 화소가 정수 배율이고, 무대 안이다. */
const HEROES = Object.keys(DB.CLASSES).map((job) => getStageHeroArt(getAvatarSpriteCandidates({ job })[0]));
const FOES = Object.keys(monsterArt.entries).map((name) => [name, getStageMonsterArt(name)]);
const RANKS = ['normal', 'elite', 'champion', 'boss'];
// 실측한 무대 칸: 390 × 844(일반 · 정예 · 보스), 375 × 667(일반 · 보스), 낮은 화면, 넓은 태블릿
const STAGES = [[374, 520], [374, 488], [374, 406], [359, 347], [359, 237], [359, 190], [414, 608], [752, 640]];

test('[화소] 한 칸은 언제나 기기 화소의 정수배다', () => {
    for (const dpr of [1, 1.5, 2, 2.625, 3, 3.5]) {
        for (const target of [1, 1.5, 2, 3]) {
            const device = getStageCellPx(target, dpr) * dpr;
            assert.ok(Math.abs(device - Math.round(device)) < 1e-6 && device >= 1, `${target}px × ${dpr} = ${device}`);
            assert.ok(getStageCellPx(target, dpr) <= Math.max(target, 1 / dpr) + 1e-6);
        }
    }
    assert.equal(getStageCellPx(2, 0), 2, '배율을 모르면 1배');
});

test('[자리] 모든 종 · 무대 크기에서 주인공이 왼쪽, 적이 오른쪽이고 둘 다 무대 안에서 같은 바닥선에 선다', () => {
    for (const [width, height] of STAGES) {
        for (const rank of RANKS) {
            for (const [name, enemy] of FOES) {
                const hero = HEROES[name.length % HEROES.length];
                const layout = getCombatStageLayout({ width, height, dpr: 2, rank, hero, enemy });
                const label = `${name} ${rank} ${width}x${height}`;
                assert.ok(layout.hero, label);
                const [lead, foe] = [layout.hero, layout.enemy];
                assert.ok(lead.centerX + lead.width / 2 <= foe.centerX - foe.width / 2, `${label}: 겹친다`);
                assert.ok(lead.centerX - lead.width / 2 >= -1 && foe.centerX + foe.width / 2 <= width + layout.cell * 2, `${label}: 무대 밖`);
                assert.ok(layout.floorY / height >= 0.6 && layout.floorY / height <= 0.8, `${label}: 바닥선 ${layout.floorY / height}`);
                assert.ok(layout.floorY - foe.lift - foe.height >= 40, `${label}: 이름 줄을 뚫는다`);
                const gap = foe.centerX - foe.width / 2 - lead.centerX - lead.width / 2;
                assert.ok(layout.reach >= gap && layout.reach <= gap + 12 * layout.cell, `${label}: 나서면 닿는다`);
            }
        }
    }
});

test('[크기] 주인공보다 일반은 1 ~ 1.2배, 정예 1.3배, 보스 1.6배 안팎이고 작은 순서가 뒤집히지 않는다', () => {
    const tall = FOES.filter(([, art]) => art.body.h >= art.body.w).map(([, art]) => art);
    const mean = (rank) => tall.reduce((sum, enemy) => (
        sum + getCombatStageLayout({ width: 374, height: 520, dpr: 2, rank, hero: HEROES[0], enemy }).enemy.height
    ), 0) / tall.length / (STAGE_HERO_ROWS * 2);
    const [normal, elite, champion, boss] = RANKS.map(mean);
    assert.ok(normal >= 1 && normal <= 1.2, `일반 ${normal}`);
    assert.ok(elite >= 1.2 && elite <= 1.4, `정예 ${elite}`);
    assert.ok(boss >= 1.45 && boss <= 1.7, `보스 ${boss}`);
    assert.ok(normal < elite && elite < champion && champion < boss);
});

test('[땅] 가장 멀리서 다가올 때도 땅 그림의 가장자리가 드러나지 않는다', () => {
    const zoom = STAGE_APPROACH_SCALE.heavy;
    for (const [width, height] of [...STAGES, [359, 166], [359, 116]]) {
        for (const [, enemy] of FOES.slice(0, 40)) {
            const { cell, floorY, focusX, shift, scene } = getCombatStageLayout({ width, height, dpr: 2, rank: 'boss', hero: HEROES[3], enemy });
            const screenX = (x) => (x - focusX) * zoom + focusX + shift;
            const screenY = (y) => (y - floorY) * zoom + floorY;
            assert.ok(screenX(scene.left) <= 0 && screenX(scene.left + scene.width * cell) >= width, `가로 ${width}x${height}`);
            assert.ok(screenY(scene.top) <= 0 && screenY(scene.top + (scene.above + scene.below) * cell) >= height, `세로 ${width}x${height}`);
            assert.ok(scene.left <= 0 && scene.left + scene.width * cell >= width, '멈춘 뒤');
        }
    }
});

test('[접힘] 가장 낮은 무대는 주인공 없이 적만 왼쪽 칸에 선다', () => {
    const layout = getCombatStageLayout({ width: 359, height: STAGE_ROW_MAX_HEIGHT, dpr: 2, rank: 'boss', hero: HEROES[0], enemy: getStageMonsterArt('레드 드래곤') });
    assert.equal(layout.mode, 'row');
    assert.equal(layout.hero, null);
    assert.ok(layout.enemy.centerX + layout.enemy.width / 2 <= 110, '왼쪽 96px 칸 안');
    assert.equal(getCombatStageLayout({ width: 374, height: 520, dpr: 2, rank: 'normal', hero: HEROES[0], enemy: null }).enemy.height > 0, true, '모르는 종도 자리가 있다');
});
