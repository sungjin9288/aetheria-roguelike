import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import monsterArt from '../src/data/monsterArtManifest.json' with { type: 'json' };
import stageArt from '../src/data/combatStageArt.json' with { type: 'json' };
import { DB } from '../src/data/db.ts';
import { FACING_FRONT, FACING_LEFT, FACING_RIGHT, FLOATING_MONSTERS, MONSTER_FACING } from '../src/data/monsterFacing.ts';
import { STAGE_HERO_ROWS } from '../src/data/combatStage.ts';
import { getAvatarSpriteCandidates } from '../src/utils/avatarSpriteCandidates.ts';
import { getStageHeroArt, getStageMonsterArt } from '../src/utils/combatStageLayout.ts';
import { pickStageFrames } from '../src/hooks/useStageMonsterPixels.ts';
import { getSpriteSheet } from '../src/utils/spriteArt.ts';
import { getMonsterVisual } from '../src/utils/monsterVisuals.ts';
import { planPixelGrid, rasterizeToGrid } from '../src/utils/pixelGrid.ts';
import { buildCombatStageArt } from '../scripts/build_combat_stage_art.mjs';

/**
 * 2026-12 조우 무대(STEP_WALK_ENCOUNTER_PLAN §3) — 무대에 서는 그림의 계약. 새 종 · 새 직업을 더하면 여기가 붉어진다:
 * 그림을 보고 보는 쪽을 `monsterFacing.ts`에 적고, `node --import tsx scripts/build_combat_stage_art.mjs`로 자리표 · 전투용 주인공을 다시 만든다.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const NAMES = Object.keys(monsterArt.entries);

test('[방향] 전투가 그리는 몬스터 그림 전부에 보는 쪽이 한 번씩 적혀 있다', () => {
    assert.ok(NAMES.length >= 250, `그림 ${NAMES.length}장`);
    assert.deepEqual(Object.keys(MONSTER_FACING).sort(), [...NAMES].sort(), '빠진 종 · 없는 종');
    const listed = [...FACING_LEFT, ...FACING_RIGHT, ...FACING_FRONT];
    assert.equal(new Set(listed).size, listed.length, '두 목록에 적힌 종');
    for (const name of Object.keys(DB.MONSTERS)) {
        assert.ok(getMonsterVisual(name) === null || MONSTER_FACING[name], `${name}: 그림이 있는데 방향이 없다`);
    }
});

test('[방향] 한 장짜리 그림은 오른쪽을 보는 것만 뒤집고, 동작 시트는 이미 왼쪽을 본다 — 무대의 적은 왼쪽의 주인공을 본다', () => {
    for (const name of NAMES) {
        const hasSheet = getSpriteSheet('monster', getMonsterVisual(name).src) !== null;
        assert.equal(getStageMonsterArt(name)?.flip, !hasSheet && MONSTER_FACING[name] === 'right', name);
    }
    assert.equal(getStageMonsterArt('없는 몬스터'), null, '모르는 종은 실루엣으로 그린다');
});

test('[자리표] 모든 그림의 몸 · 발 자리가 그림 안이고, 떠다니는 종은 실제 종이다', () => {
    assert.deepEqual(Object.keys(stageArt.monsters).sort(), [...NAMES].sort());
    for (const [name, { body: [x, y, w, h], foot }] of Object.entries(stageArt.monsters)) {
        assert.ok(x >= 0 && y >= 0 && w > 20 && h > 20 && x + w <= 160 && y + h <= 160, `${name} 몸 ${[x, y, w, h]}`);
        assert.ok(foot[0] >= x && foot[1] <= x + w && foot[1] > foot[0], `${name} 발 ${foot}`);
    }
    assert.ok(FLOATING_MONSTERS.length > 0);
    for (const name of FLOATING_MONSTERS) assert.ok(NAMES.includes(name), `떠다니는 종 ${name}`);
});

test('[주인공] 모든 직업의 정식 초상화에 전투용 그림이 있고 키가 같은 칸 수다', () => {
    const jobs = Object.keys(DB.CLASSES);
    assert.ok(jobs.length >= 18);
    for (const job of jobs) {
        const portrait = getAvatarSpriteCandidates({ job })[0];
        const row = stageArt.heroes[portrait];
        assert.ok(row, `${job}: ${portrait}`);
        const art = getStageHeroArt(portrait);
        assert.match(art.src, art.frames ? /^\/assets\/sprites\/battle\/[a-z-]+\.png$/ : /^\/assets\/avatars\/combat\/[a-z-]+\.png$/, job);
        assert.ok(fs.existsSync(path.join(ROOT, 'public', art.src)), art.src);
        // 머리 끝 ~ 발끝이 기준 키이고, 지팡이 · 불꽃처럼 머리 위로 솟은 것만 더해진다.
        assert.ok(Math.abs(art.body.h - STAGE_HERO_ROWS) <= 1 || art.body.h > STAGE_HERO_ROWS, `${job} ${art.body.h}칸`);
        assert.ok(art.body.h <= STAGE_HERO_ROWS * 1.35, `${job} ${art.body.h}칸`);
    }
    const unknown = getStageHeroArt('/hero.png');
    assert.equal(unknown.src, '/hero.png', '모르는 그림은 그 그림 그대로');
    assert.equal(unknown.body.h, STAGE_HERO_ROWS);
});

test('[주인공] 동작 시트를 불러오지 못하면 모든 직업이 한 장짜리 그림으로 적을 보고 선다', () => {
    for (const job of Object.keys(DB.CLASSES)) {
        const art = getStageHeroArt(getAvatarSpriteCandidates({ job })[0], false);
        assert.match(art.src, /^\/assets\/avatars\/combat\/[a-z-]+\.png$/, job);
        assert.ok(fs.existsSync(path.join(ROOT, 'public', art.src)), art.src);
        assert.deepEqual([art.frames, art.flip], [undefined, true], job);
    }
});

test('[재생성] 자리표 · 전투용 주인공은 스크립트가 만든 그대로다(결정론)', async () => {
    const built = await buildCombatStageArt();
    assert.ok(built.size > 18);
    for (const [file, bytes] of built) {
        const actual = fs.readFileSync(path.resolve(ROOT, file));
        assert.ok(Buffer.from(bytes).equals(actual), `${path.basename(file)} — scripts/build_combat_stage_art.mjs를 다시 돌릴 것`);
    }
});

test('[격자] 새 격자를 옮기는 동안 같은 그림의 직전 격자를 보인다 — 다른 적의 그림은 쓰지 않는다', () => {
    const [first, latest, other] = [[{ width: 1 }], [{ width: 2 }], [{ width: 3 }]];
    const stored = new Map([['/wolf.png|60x40', first], ['/wolf.png|50x30', latest], ['/slime.png|40x40', other]]);
    assert.equal(pickStageFrames(stored, '/wolf.png', '/wolf.png|60x40'), first, '있으면 그 격자');
    assert.equal(pickStageFrames(stored, '/wolf.png', '/wolf.png|44x26'), latest, '없으면 가장 최근 격자');
    assert.equal(pickStageFrames(stored, '/bat.png', '/bat.png|44x26'), undefined, '처음 보는 적');
});

test('[격자] 그림을 옮기면 몸이 약속한 칸을 채우고 반투명 화소가 없다', () => {
    const size = 160;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 30; y < 150; y += 1) for (let x = 20; x < 110; x += 1) data.set([200, 80, 60, y % 2 ? 255 : 180], (y * size + x) * 4);
    const body = { x: 20, y: 30, w: 90, h: 120 };
    const plan = planPixelGrid({ width: size, height: size }, body, 0.5);
    const out = rasterizeToGrid({ width: size, height: size, data }, body, plan);
    assert.deepEqual([plan.body.w, plan.body.h], [45, 60]);
    let solid = 0;
    for (let i = 3; i < out.data.length; i += 4) {
        assert.ok(out.data[i] === 0 || out.data[i] === 255);
        if (out.data[i]) solid += 1;
    }
    assert.equal(solid, 45 * 60);
});
