import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import monsterArt from '../src/data/monsterArtManifest.json' with { type: 'json' };
import stageArt from '../src/data/combatStageArt.json' with { type: 'json' };
import { BALANCE } from '../src/data/constants.ts';
import { DB } from '../src/data/db.ts';
import { getHuntContract } from '../src/data/huntContracts.ts';
import { FLOATING_MONSTERS } from '../src/data/monsterFacing.ts';
import { MONSTER_POSE } from '../src/data/spriteSheets.ts';
import { STAGE_HERO_ROWS } from '../src/data/combatStage.ts';
import { getAvatarSpriteCandidates } from '../src/utils/avatarSpriteCandidates.ts';
import { getStageHeroArt, getStageMonsterArt } from '../src/utils/combatStageLayout.ts';
import { pickStageFrames } from '../src/hooks/useStageMonsterPixels.ts';
import { buildFieldMimic, isFieldMimicRegion } from '../src/systems/fieldChest.ts';
import { isEncounterBoss } from '../src/utils/bossPresence.ts';
import { spawnEnemy } from '../src/utils/exploreUtils.ts';
import { applyHuntChampion, HUNT_STAGE_CHAMPION } from '../src/utils/huntContracts.ts';
import { getSpriteSheet } from '../src/utils/spriteArt.ts';
import { getMonsterVisual } from '../src/utils/monsterVisuals.ts';
import { planPixelGrid, rasterizeToGrid } from '../src/utils/pixelGrid.ts';
import { createDomainRandom } from '../src/utils/seededRandom.ts';
import { buildCombatStageArt } from '../scripts/build_combat_stage_art.mjs';
import { decodePng } from '../scripts/pngPixels.mjs';
import sheetFacing from './fixtures/monster-sheet-facing.json' with { type: 'json' };

/**
 * 2026-12 조우 무대(STEP_WALK_ENCOUNTER_PLAN §3) — 무대에 서는 그림의 계약. 새 종 · 새 직업을 더하면 여기가 붉어진다:
 * `node --import tsx scripts/build_combat_stage_art.mjs`로 자리표 · 전투용 주인공을 다시 만들고, 몬스터 시트는 세 자세를 보고 보는 쪽을
 * `fixtures/monster-sheet-facing.json`에 적는다(종 → [화소 해시, 대기, 공격, 피격]).
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const NAMES = Object.keys(monsterArt.entries);

/** 대기 자세가 아직 정면인 종 — 돌려도 옆얼굴이 되지 않은 그림이다. 다시 그리면 지운다(늘리지 말 것). */
const IDLE_FRONT = ['고목 골렘', '눈보라 정령', '무한의 화신', '박쥐 떼', '살아있는 마법서', '서리 골렘', '수정 지킴이', '함정 수호자', '허무의 전령'];
const FACINGS = ['left', 'front', 'none'];

/** 크기를 뺀 화소만 — 압축이 달라도 같은 그림이면 같은 값이다. */
const pixelHash = (file) => createHash('sha256').update(decodePng(fs.readFileSync(file)).data).digest('hex').slice(0, 16);

test('[방향] 무대의 적은 왼쪽의 주인공을 본다 — 모든 종의 세 자세를 보고 적었고 오른쪽을 보는 자세는 없다', () => {
    assert.ok(NAMES.length >= 250, `그림 ${NAMES.length}장`);
    assert.deepEqual(Object.keys(sheetFacing).sort(), [...NAMES].sort(), '빠진 종 · 없는 종');
    const wrong = Object.entries(sheetFacing).filter(([, [, ...poses]]) => (
        poses.length !== Object.keys(MONSTER_POSE).length || poses.some((facing) => !FACINGS.includes(facing))
    ));
    assert.deepEqual(wrong, [], '오른쪽을 보는 자세는 scripts/build_character_sprites.mjs의 SHEET_FIXES로 돌린다');
    const idleFront = Object.keys(sheetFacing).filter((name) => sheetFacing[name][1 + MONSTER_POSE.ready] === 'front');
    assert.deepEqual(idleFront.sort(), [...IDLE_FRONT].sort(), '가장 오래 보이는 대기 자세가 정면인 종');
});

test('[방향] 적어 둔 방향은 지금 그 그림의 것이다 — 시트가 바뀌면 세 자세를 다시 보고 적는다', () => {
    const changed = NAMES.flatMap((name) => {
        const sheet = getSpriteSheet('monster', getMonsterVisual(name).src);
        assert.ok(sheet, `${name}: 동작 시트가 없다 — 옛 그림은 보는 쪽을 모른다`);
        const hash = pixelHash(path.join(ROOT, 'public', sheet.src));
        return hash === sheetFacing[name][0] ? [] : [`${name} ${sheet.src} ${hash}`];
    });
    assert.deepEqual(changed, [], '그림이 바뀌었다 — 눈으로 보고 방향과 해시를 함께 고친다');
});

test('[방향] 화면은 시트를 뒤집지 않는다 — 방향은 시트에 구워져 있어 한 번 더 뒤집으면 등을 돌린다', () => {
    const flipped = NAMES.filter((name) => getStageMonsterArt(name)?.flip !== false);
    assert.deepEqual(flipped, []);
    assert.equal(getStageMonsterArt('없는 몬스터'), null, '모르는 종은 실루엣으로 그린다');
});

test('[방향] 접두어 · 심연 층 · 구역 보스 · 토벌 우두머리 · 미믹도 종의 그림으로 선다', () => {
    const base = { level: 30, relics: [], stats: {}, meta: { prestigeRank: 3 } };
    const log = { addLog: () => {} };
    // 무대(`CombatStage`)가 그림을 고르는 이름과 같다 — 꾸민 이름(`name`)이 아니라 종(`baseName`)이다.
    const drawn = (enemy) => getStageMonsterArt(enemy.baseName || enemy.name)?.src;
    const sheetOf = (species) => getSpriteSheet('monster', getMonsterVisual(species).src).src;
    const decorated = new Set();
    for (const [loc, map] of Object.entries(DB.MAPS)) {
        const player = { ...base, loc };
        for (let turn = 0; turn < 24 && map.monsters?.length; turn += 1) {
            const { mStats } = spawnEnemy(map, player, [], log, { rng: createDomainRandom(turn, loc, 'facing') });
            assert.ok(NAMES.includes(mStats.baseName), `${loc} ${mStats.name}: 종 이름이 없다`);
            assert.equal(drawn(mStats), sheetOf(mStats.baseName), mStats.name);
            if (mStats.name !== mStats.baseName) decorated.add(mStats.name);
        }
        if (typeof map.boss === 'string') {
            const { mStats } = spawnEnemy(map, player, [], log, { rng: () => 0.5, forceAreaBoss: true });
            assert.deepEqual([mStats.baseName, drawn(mStats)], [map.boss, sheetOf(map.boss)], `${loc} 구역 보스`);
        }
        if (getHuntContract(loc)) {
            const progress = { stage: HUNT_STAGE_CHAMPION, progress: BALANCE.HUNT_CHAMPION_OMEN_KILLS, round: 1 };
            const hunter = { ...player, huntContracts: { [loc]: progress } };
            const species = map.monsters.find((name) => !isEncounterBoss(name, map));
            const { mStats } = spawnEnemy(map, hunter, [], log, { rng: () => 0.5, storyMonster: species });
            const champion = applyHuntChampion(mStats, hunter, map);
            assert.notEqual(champion.name, species, `${loc}: 우두머리가 아니다`);
            assert.equal(drawn(champion), sheetOf(species), champion.name);
        }
    }
    assert.ok([...decorated].some((name) => /^\[\d+층\]/.test(name)) && decorated.size > 50, `꾸민 이름 ${decorated.size}가지`);
    const [region] = Object.keys(DB.MAPS).filter(isFieldMimicRegion);
    const mimic = buildFieldMimic({ ...base, loc: region }, DB.MAPS[region], { seed: 7, loc: region, chestId: 1 });
    assert.equal(drawn(mimic), sheetOf('미믹'));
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
