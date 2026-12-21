/**
 * 2026-12 글 흔적 걷어내기 V4 — 사건 · 이야기 화면의 큰 삽화.
 * 그림 목록은 게임 데이터에서 나온다(scripts/visual_first_scenes_manifest.mjs). 화면이 고르는 그림(src/utils/sceneArt.ts)과
 * 생성 목록 · 실제 파일이 같은 집합이어야 한다 — 하나가 빠지면 사건 화면이 빈 그림을 그린다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB } from '../src/data/db.ts';
import { EVENT_CHAINS } from '../src/data/eventChains.ts';
import { getAllSceneArtSrcs, getEventSceneArt, getRegionSceneArt, getStorySceneArt } from '../src/utils/sceneArt.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const webpSize = (bytes) => {
    // VP8 (손실) 헤더: 'VP8 ' 청크의 26바이트째부터 14비트 폭 · 높이.
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 12, 16), 'VP8 ');
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
};

test('화면이 고르는 그림 = 생성 목록 = 실제 파일 (지역 52 · 이야기 장면 27)', async () => {
    const manifest = JSON.parse(execFileSync('node', ['--import', 'tsx', 'scripts/visual_first_scenes_manifest.mjs'], { cwd: root, encoding: 'utf8' }));
    const fromManifest = manifest.map((entry) => `/assets/scenes/${entry.kind}/${entry.slug}.webp`).sort();
    const fromScreen = getAllSceneArtSrcs(Object.keys(DB.MAPS)).sort();
    assert.deepEqual(fromScreen, fromManifest);
    assert.equal(manifest.filter((entry) => entry.kind === 'region').length, Object.keys(DB.MAPS).length);
    const storySteps = EVENT_CHAINS.flatMap((chain) => chain.steps.filter((step) => step.event));
    assert.equal(manifest.filter((entry) => entry.kind === 'story').length, storySteps.length);

    const onDisk = [];
    for (const kind of ['region', 'story']) {
        for (const name of await readdir(path.join(root, 'public/assets/scenes', kind))) onDisk.push(`/assets/scenes/${kind}/${name}`);
    }
    assert.deepEqual(onDisk.sort(), fromManifest);
    for (const src of fromManifest) {
        const bytes = await readFile(path.join(root, 'public', src));
        assert.deepEqual(webpSize(bytes), { width: 640, height: 427 }, src);
        assert.ok(bytes.length < 120 * 1024, `${src} ${bytes.length}B — 토스 번들 예산 안에 두려면 작게`);
        // 원본도 저장소에 있다(다시 만들면 다른 그림이 나온다).
        await readFile(path.join(root, 'scripts/art_sources/scenes', src.replace('/assets/scenes/', '')));
    }
});

test('사건 화면은 이야기 단계면 그 장면, 아니면 지역 그림이다 — 화면이 없는 단계 · 모르는 지역은 그림이 없다', () => {
    assert.equal(getEventSceneArt({ _chainId: 'lost_wizard', _chainStep: 1 }, '수정 동굴')?.key, 'lost_wizard-1');
    assert.equal(getEventSceneArt({}, '수정 동굴')?.key, 'crystal-cave');
    assert.equal(getEventSceneArt(null, '마왕성')?.kind, 'region');
    // 임무로 여는 단계(사건 화면이 없다)는 장면이 없고 지역 그림으로 돌아간다.
    const questOpened = EVENT_CHAINS.flatMap((chain) => chain.steps.filter((step) => !step.event).map((step) => [chain.id, step.step]));
    assert.ok(questOpened.length > 0);
    for (const [chainId, step] of questOpened) assert.equal(getStorySceneArt(chainId, step), null);
    assert.equal(getRegionSceneArt('???'), null);
    assert.equal(getEventSceneArt({}, '???'), null);
});

test('이야기 이정표 카드는 지금 지역의 큰 그림을 머리에 둔다 — 가린 이름이면 그림이 없다', async () => {
    const [{ default: MilestoneStoryCard }, { renderStatic }, React] = await Promise.all([
        import('../src/components/MilestoneStoryCard.tsx'),
        import('./helpers/render.ts'),
        import('react'),
    ]);
    const story = { id: 'first-class', eyebrow: '이야기', title: '제목', body: '본문', closing: '맺음' };
    const html = (location) => renderStatic(React.createElement(MilestoneStoryCard, { story, location, onClose: () => {} }));
    assert.match(html('마왕성'), /data-testid="milestone-story-scene-art"[^>]*data-scene-key="demon-king-castle"/);
    assert.match(html('마왕성'), /src="\/assets\/scenes\/region\/demon-king-castle\.webp"/);
    assert.doesNotMatch(html('???'), /milestone-story-scene-art/);
    assert.doesNotMatch(html(undefined), /milestone-story-scene-art/);
});
