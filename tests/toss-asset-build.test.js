import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getSpriteSheetSrcs, getStillSrcs } from '../src/utils/spriteArt.ts';

import {
    buildTossAssetCatalog,
    normalizePublicAssetPath,
    stageTossAssets,
} from '../scripts/tossAssetCatalog.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

test('Toss asset paths are normalized inside public and reject traversal', () => {
    assert.equal(normalizePublicAssetPath('/assets/items/potion.png'), 'public/assets/items/potion.png');
    assert.throws(() => normalizePublicAssetPath('../secret.txt'), /safe public asset path/i);
    assert.throws(() => normalizePublicAssetPath('/assets/../secret.txt'), /safe public asset path/i);
    assert.throws(() => normalizePublicAssetPath('\\assets\\secret.txt'), /safe public asset path/i);
});

test('Toss asset catalog includes every canonical player surface and excludes legacy art', async () => {
    const catalog = await buildTossAssetCatalog({ repoRoot });

    assert.deepEqual(catalog.counts, {
        characters: 18,
        equipment: 229,
        equipmentFamilies: 22,
        signatureOverlays: 25,
        monsters: 254,
        nonEquipment: 77,
    });
    assert.equal(catalog.missing.length, 0);
    // 2026-12 V5: 전투 표식 아이콘 16장(public/assets/combat-marks), V4: 사건 화면 삽화 79장(public/assets/scenes)이 더해졌다. 화면 고도화 2차: 마을 전경 6장(scenes/town).
    // 2026-12 조우 무대: 전투용 주인공 18장(public/assets/avatars/combat)이 더해졌다.
    // 2026-12-25 동작 시트 · 정지 그림(public/assets/sprites) — 표에 적힌 만큼 더해진다(표 = 파일은 sprite-sheet-contract).
    const sheets = [...getSpriteSheetSrcs(), ...getStillSrcs()].map((src) => `public${src}`);
    assert.deepEqual(catalog.files.filter((file) => file.startsWith('public/assets/sprites/')).sort(), [...sheets].sort());
    const others = catalog.files.filter((file) => !file.startsWith('public/assets/sprites/'));
    assert.equal(others.length, 828);
    assert.equal(createHash('sha256').update(others.join('\n')).digest('hex'), '7c16eab1ef84684023883c03993657590b7cf8b9fa3bcaac078edb01cf243f7d');
    assert.ok(catalog.files.includes('public/assets/scenes/story/lost_wizard-1.webp'));
    assert.ok(catalog.files.includes('public/assets/combat-marks/relic.png'));
    assert.ok(catalog.files.includes('public/assets/avatars/combat/warrior.png'));
    assert.equal(new Set(catalog.files).size, catalog.files.length);
    assert.ok(catalog.files.includes('public/assets/avatars/canonical/adventurer.png'));
    assert.ok(catalog.files.includes('public/assets/equipment-exact/signature-weapon-ragnarok.png'));
    assert.ok(catalog.files.includes('public/assets/equipment-family/items/armor-plate.png'));
    assert.ok(catalog.files.includes('public/assets/equipment-wearable-exact/signature-weapon-ragnarok.png'));
    assert.ok(catalog.files.includes('public/assets/items/potion.png'));
    assert.ok(catalog.files.includes('public/assets/node-map/forest.webp'), '노드 지도 바이옴 배경');
    assert.ok(!catalog.files.includes('public/sw.js'));
    assert.ok(!catalog.files.includes('public/assets/locations/unknown-route.png'));
    assert.ok(!catalog.files.some((file) => file.startsWith('public/assets/regions/')));
    assert.ok(!catalog.files.includes('public/assets/equipment-exact/item-weapon-078.png'));
    assert.ok(!catalog.files.some((file) => file.startsWith('public/assets/avatars/layers/')));
    // 2026-11: 옛 무장별 초상화(public/assets/avatars/*.png 52장, 52 MiB)는 토스 번들에 싣지 않는다 — 미리보기도 정식 초상화를 쓴다.
    assert.ok(!catalog.files.some((file) => /^public\/assets\/avatars\/[^/]+\.png$/.test(file)));
});

test('Toss asset catalog stays below the 80 MiB uncompressed working budget', async () => {
    const catalog = await buildTossAssetCatalog({ repoRoot });

    assert.ok(
        catalog.totalBytes <= 80 * 1024 * 1024,
        `Toss asset catalog is ${catalog.totalBytes} bytes`,
    );
});

test('Toss asset staging copies only allowlisted files', async (t) => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'aetheria-toss-assets-'));
    t.after(() => rm(temporaryRoot, { recursive: true, force: true }));

    const result = await stageTossAssets({ repoRoot, outputRoot: temporaryRoot });

    assert.equal(result.copiedFiles, result.catalog.files.length);
    assert.equal(
        await readFile(path.join(temporaryRoot, 'manifest.webmanifest'), 'utf8'),
        await readFile(path.join(repoRoot, 'public/manifest.webmanifest'), 'utf8'),
    );
    await assert.rejects(readFile(path.join(temporaryRoot, 'sw.js')));
    await assert.rejects(readFile(path.join(temporaryRoot, 'assets/equipment-exact/item-weapon-078.png')));
});
