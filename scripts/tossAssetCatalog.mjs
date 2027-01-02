import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const readJson = async (filePath) => JSON.parse(await readFile(filePath, 'utf8'));

export const normalizePublicAssetPath = (runtimePath) => {
    if (typeof runtimePath !== 'string' || !runtimePath || runtimePath.includes('\\')) {
        throw new Error('Expected a safe public asset path');
    }

    const relativePath = runtimePath.replace(/^\/+/, '');
    const normalizedPath = path.posix.normalize(relativePath);
    if (
        !relativePath
        || normalizedPath !== relativePath
        || normalizedPath === '.'
        || normalizedPath.startsWith('../')
    ) {
        throw new Error('Expected a safe public asset path');
    }

    return `public/${normalizedPath}`;
};

const listFiles = async (directory, repoRoot) => {
    const entries = await readdir(path.join(repoRoot, directory), { withFileTypes: true });
    const files = [];

    for (const entry of entries) {
        const relativePath = path.posix.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await listFiles(relativePath, repoRoot));
        else if (entry.isFile()) files.push(relativePath);
    }

    return files;
};

const codePointSort = (left, right) => left < right ? -1 : left > right ? 1 : 0;

export const buildTossAssetCatalog = async ({ repoRoot }) => {
    const characterManifest = await readJson(path.join(repoRoot, 'src/data/characterArtManifest.json'));
    const equipmentManifest = await readJson(path.join(repoRoot, 'src/data/equipmentArtManifest.json'));
    const nonEquipmentManifest = await readJson(path.join(repoRoot, 'src/data/consumableArtManifest.json'));
    const monsterManifest = await readJson(path.join(repoRoot, 'src/data/monsterArtManifest.json'));

    const characterFiles = Object.values(characterManifest.entries)
        .map((entry) => normalizePublicAssetPath(entry.runtimePath));
    const equipmentFiles = Object.values(equipmentManifest.entries)
        .map((assetKey) => `public/assets/equipment-exact/${assetKey}.png`);
    const equipmentFamilyFiles = Object.values(equipmentManifest.art.families)
        .map((entry) => normalizePublicAssetPath(entry.runtimePath));
    const signatureOverlayFiles = Object.values(equipmentManifest.art.signatureOverlays)
        .map((entry) => normalizePublicAssetPath(entry.runtimePath));
    const monsterFiles = Object.values(monsterManifest.entries)
        .map((entry) => normalizePublicAssetPath(entry.runtimePath));
    const nonEquipmentFiles = Object.values(nonEquipmentManifest.entries)
        .map((assetKey) => `public/assets/items/${assetKey}.png`);
    const genericItemFiles = [
        'potion', 'material', 'ore', 'crystal', 'scale', 'fang',
        'bone', 'core', 'relic', 'herb', 'pouch', 'key',
    ].map((assetKey) => `public/assets/items/${assetKey}.png`);

    // 노드 지도 바이옴 배경(src/systems/fieldBiome.ts FIELD_BIOME_ART) · 전투 표식 아이콘(src/data/combatMarks.ts, 2026-12 V5)
    //   · 사건 화면 삽화(src/utils/sceneArt.ts, 2026-12 V4) — 매니페스트가 없는 그림이라 폴더째 담는다.
    const staticDirectories = [
        'public/assets/avatars/combat',
        'public/assets/combat-marks',
        'public/assets/locations',
        'public/assets/node-map',
        'public/assets/relics',
        'public/assets/scenes/region',
        'public/assets/scenes/story',
        'public/assets/scenes/town',
        'public/assets/sprites/actor',
        'public/assets/sprites/battle',
        'public/assets/sprites/monster',
        'public/assets/sprites/prop',
        'public/assets/sprites/still/hero',
        'public/assets/sprites/still/monster',
        'public/assets/sprites/still/stance',
        'public/assets/sprites/town',
        'public/assets/sprites/walk',
    ];
    const staticFiles = (await Promise.all(
        staticDirectories.map((directory) => listFiles(directory, repoRoot)),
    )).flat();
    const shellFiles = [
        'public/apple-touch-icon.png',
        'public/icons/icon-192.png',
        'public/icons/icon-512.png',
        'public/manifest.webmanifest',
        'public/assets/intro/aetheria-starting-village.webp',
    ];

    const files = [...new Set([
        ...characterFiles,
        ...equipmentFiles,
        ...equipmentFamilyFiles,
        ...signatureOverlayFiles,
        ...monsterFiles,
        ...nonEquipmentFiles,
        ...genericItemFiles,
        ...staticFiles,
        ...shellFiles,
    ])]
        .filter((file) => file !== 'public/assets/locations/unknown-route.png')
        .sort(codePointSort);

    const missing = [];
    let totalBytes = 0;
    for (const file of files) {
        const absolutePath = path.join(repoRoot, file);
        try {
            const fileStat = await lstat(absolutePath);
            if (!fileStat.isFile() || fileStat.isSymbolicLink()) throw new Error('Not a regular file');
            totalBytes += fileStat.size;
        } catch {
            missing.push(file);
        }
    }

    return {
        version: 1,
        counts: {
            characters: characterFiles.length,
            equipment: equipmentFiles.length,
            equipmentFamilies: equipmentFamilyFiles.length,
            signatureOverlays: signatureOverlayFiles.length,
            monsters: monsterFiles.length,
            nonEquipment: nonEquipmentFiles.length,
        },
        files,
        filesSha256: createHash('sha256').update(files.join('\n')).digest('hex'),
        missing,
        totalBytes,
    };
};

/** Copies repo `public/…` files to the same relative paths under `outputRoot` (regular files only). */
export const copyPublicFiles = async ({ repoRoot, files, outputRoot }) => {
    for (const file of files) {
        const relativePath = file.replace(/^public\//, '');
        const destination = path.join(outputRoot, relativePath);
        const source = path.join(repoRoot, normalizePublicAssetPath(`/${relativePath}`));
        const sourceStat = await lstat(source);
        if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
            throw new Error(`Unsafe public asset source: ${file}`);
        }
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(source, destination);
    }

    return files.length;
};

export const stageTossAssets = async ({ repoRoot, outputRoot }) => {
    const catalog = await buildTossAssetCatalog({ repoRoot });
    if (catalog.missing.length > 0) {
        throw new Error(`Missing Toss assets: ${catalog.missing.join(', ')}`);
    }

    const copiedFiles = await copyPublicFiles({ repoRoot, files: catalog.files, outputRoot });
    return { catalog, copiedFiles };
};
