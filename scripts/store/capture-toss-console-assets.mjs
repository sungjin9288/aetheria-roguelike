#!/usr/bin/env node
// 앱인토스 콘솔 자산을 만든다: 로고 600×600 · 썸네일 1932×828 · 실제 플레이 세로 스크린샷 636×1048.
// 규격은 저장소 검증기(scripts/tossReleaseEvidence.mjs의 review 단계)가 정한다.
//
// - 프로덕션 빌드(dist/)를 vite preview로 띄우고, 테스트 API 없이 화면의 단추로만 플레이한다.
//   사냥 지역은 노드 지도라 탐험 단추가 없다 — 위쪽 노드를 눌러 오르고(조우 먼저, 상자는 다른 길이 없을 때만) 조우를 만난다.
// - 같은 시드와 같은 빌드 = 같은 PNG(SHA)다: Math.random은 시드, 시계는 멈춘 가짜 시계(이 스크립트가 넘긴 만큼만 흐른다),
//   미리보기 서버 밖 요청은 응답 없이 둔다(실제 Firebase에 쓰지 않는다).
// - 결과는 --out 폴더에만 쓴다. 저장소에 커밋하지 않는다(docs/store/APPS_IN_TOSS_LISTING_DRAFT.md §4).
// - 글꼴은 이 명령을 돌린 기기의 시스템 글꼴이다. 콘솔에 올릴 최종본은 소유자 Mac에서 만든다.
//
// 사용: npm run build && node scripts/store/capture-toss-console-assets.mjs --out <폴더> [--name 에테리아]
//       [--tagline <한 줄>] [--hero <캐릭터 이름>] [--seed <정수>]

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';

import { chromium, devices } from '@playwright/test';

const repoRoot = process.cwd();
const ICON_MASTER = path.join(repoRoot, 'scripts/art_sources/app-brand/aetheria-app-icon-master.png');
const PORTRAIT = { width: 636, height: 1048 };
const CAPTURE_VIEWPORT = { width: 390, height: 643 };
const THUMBNAIL = { width: 1932, height: 828 };
const LOGO = { width: 600, height: 600 };
const MAX_STEPS = 80;

const parseArgs = (argv) => {
    const args = {};
    for (let index = 0; index < argv.length; index += 1) {
        const key = argv[index];
        if (!key.startsWith('--')) throw new Error(`알 수 없는 인자: ${key}`);
        args[key.slice(2)] = argv[index + 1];
        index += 1;
    }
    return args;
};

const args = parseArgs(process.argv.slice(2));
if (!args.out) throw new Error('사용: --out <폴더> [--name 에테리아] [--tagline <한 줄>] [--hero <이름>] [--seed <정수>]');
const outDir = path.resolve(args.out);
const displayName = args.name || '에테리아';
const tagline = args.tagline || '쓰러지면 처음부터 — 다시 오르는 판타지 로그라이크';
const heroName = args.hero || '아리아';
const seed = Number.parseInt(args.seed || '20261021', 10) >>> 0;

if (!existsSync(path.join(repoRoot, 'dist/index.html'))) {
    throw new Error('dist/index.html이 없다 — 먼저 npm run build');
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const freePort = () => new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => resolve(port));
    });
});

const waitForHttp = async (url, timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url);
            if (response.ok) return;
        } catch {
            // 서버가 아직 뜨지 않았다
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`미리보기 서버가 ${timeoutMs}ms 안에 뜨지 않았다: ${url}`);
};

// mulberry32 — 앱이 읽기 전에 Math.random을 바꾼다(장면 재현용, 게임 코드는 그대로다).
const seededRandomInit = (initialSeed) => {
    let state = initialSeed;
    Math.random = () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
};

const visible = (page, testId) => page.getByTestId(testId).first().isVisible().catch(() => false);
// 시계는 가짜다 — 시각 · 타이머 · 애니메이션 프레임이 이 스크립트가 넘긴 만큼만 흐른다. 실제 시간으로 흐르면 타이머가 도는 횟수가
//   실행마다 달라지고, 기록 id 같은 곳이 그때마다 Math.random을 써서 뒤의 전투 · 전리품 난수가 밀렸다(같은 시드 · 다른 장면).
const FIXED_START = new Date('2026-12-17T10:00:00+09:00');
const TICK_MS = 50;
const BOOT_DRAIN_MS = 20_000;
const advance = (page, ms) => page.clock.runFor(ms);
const settle = (page) => advance(page, 900);
/** 가짜 시간을 조금씩 흘리며 보일 때까지 기다린다 */
const waitVisible = async (page, locator, maxMs, label) => {
    for (let waited = 0; waited <= maxMs; waited += TICK_MS) {
        if (await locator.first().isVisible().catch(() => false)) return;
        await advance(page, TICK_MS);
    }
    throw new Error(`${label}이(가) ${maxMs}ms(가짜 시간) 안에 보이지 않았다`);
};

/** 지도에서 지금 누를 수 있는 오를 노드 — 조우를 먼저, 상자(미믹 · 첫 상자 유물)는 다른 길이 없을 때만 고른다 */
const pickNextNode = async (page) => {
    const nodes = await page.locator('[data-field-shape] [data-node-state="next"]:enabled').evaluateAll((elements) => (
        elements.map((element) => ({ id: element.getAttribute('data-node-id'), kind: element.getAttribute('data-node-kind') }))
    ));
    const rank = (kind) => (kind === 'encounter' ? 0 : kind === 'chest' ? 2 : 1);
    return [...nodes].sort((a, b) => rank(a.kind) - rank(b.kind) || Number(a.id) - Number(b.id))[0] ?? null;
};

const SCENES = ['01-town', '02-field', '03-combat', '04-result', '05-event', '05-relic'];
const hasPlayScenes = (shots) => shots.has('03-combat') && shots.has('04-result') && (shots.has('05-event') || shots.has('05-relic'));

const playAndCapture = async (browser, baseUrl) => {
    const context = await browser.newContext({
        ...devices['iPhone 12'],
        viewport: CAPTURE_VIEWPORT,
        screen: CAPTURE_VIEWPORT,
        deviceScaleFactor: 2,
        locale: 'ko-KR',
        timezoneId: 'Asia/Seoul',
        reducedMotion: 'reduce',
    });
    await context.addInitScript(seededRandomInit, seed);
    // 미리보기 서버 밖으로는 나가지 않는다 — 캡처가 실제 Firebase에 익명 사용자 · 세이브를 만들지 않고, 응답이 도착하는 때가
    //   실행마다 달라 그 뒤의 난수(기록 id)가 밀리는 일도 없다. 게임은 오프라인 경로로 돈다.
    const origin = new URL(baseUrl).origin;
    let blocked = 0;
    // 막은 요청은 실패로 돌려주지 않고 응답 없이 둔다 — 실패가 실제 시간의 어느 때 도착하느냐에 따라 재시도 지터가 난수를 쓴다.
    //   응답이 없으면 SDK는 자기 시한(가짜 시계의 타이머)으로만 움직인다.
    await context.route('**/*', (route) => {
        if (new URL(route.request().url()).origin === origin) return route.continue();
        blocked += 1;
        return undefined;
    });
    const page = await context.newPage();
    // install만 하면 가짜 시간이 실제 시간에 맞춰 흐른다 — 멈춰 두고 이 스크립트가 넘긴 만큼만 흐르게 한다.
    await page.clock.install({ time: FIXED_START.getTime() - 60_000 });
    await page.clock.pauseAt(FIXED_START);
    const shots = new Map();
    const shoot = async (key) => {
        if (shots.has(key)) return;
        await settle(page);
        shots.set(key, await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' }));
    };

    await page.goto(baseUrl, { waitUntil: 'load' });
    await waitVisible(page, page.getByTestId('intro-start-button'), 30_000, '시작 단추');
    // 부트가 몇 틱 걸렸는지는 실제 적재 속도를 따른다 — 부트 타이머를 넉넉히 다 흘린 뒤 시각을 시작 시각으로 되돌린다.
    //   여정 시작 시각(첫 상자 유물 후보의 씨앗)이 실행마다 같아야 한다.
    await advance(page, BOOT_DRAIN_MS);
    await page.clock.setSystemTime(FIXED_START);
    await page.getByTestId('intro-name-input').fill(heroName);
    await page.getByTestId('intro-start-button').click();
    await waitVisible(page, page.getByTestId('control-expedition-start'), 30_000, '첫 출발 단추');
    await shoot('01-town');

    // 첫 출발 — 사냥 지역은 모두 노드 지도다(탐험 단추가 없다). 노드를 눌러 오르면 조우 노드가 탐험 1회다.
    await page.getByTestId('control-expedition-start').click();
    await waitVisible(page, page.locator('[data-field-shape] [data-node-state="next"]:enabled'), 15_000, '오를 노드');
    await shoot('02-field');

    let attacks = 0;
    for (let step = 0; step < MAX_STEPS; step += 1) {
        if (hasPlayScenes(shots)) break;
        if (await visible(page, 'run-summary-card')) break;
        if (await visible(page, 'relic-choice-panel')) {
            await shoot('05-relic');
            await page.getByTestId('relic-choice-0').click();
        } else if (await visible(page, 'event-panel')) {
            if (await visible(page, 'event-choice-0')) {
                await shoot('05-event');
                await page.getByTestId('event-choice-0').click();
            } else if (await visible(page, 'event-dismiss')) {
                await page.getByTestId('event-dismiss').click();
            }
        } else if (await visible(page, 'post-combat-card')) {
            await shoot('04-result');
            if (await visible(page, 'post-combat-close')) await page.getByTestId('post-combat-close').click();
            else await page.getByTestId('post-combat-primary-action').click();
        } else if (await visible(page, 'combat-action-attack')) {
            if (attacks >= 1) await shoot('03-combat');
            await page.getByTestId('combat-action-attack').click();
            attacks += 1;
        } else if (await visible(page, 'field-trait-skip')) {
            await page.getByTestId('field-trait-skip').click();
        } else if (await visible(page, 'field-summit-reclimb')) {
            // 꼭대기 마당 — 같은 지역을 다시 오른다(장면을 다 찍기 전에는 지역을 떠나지 않는다).
            await page.getByTestId('field-summit-reclimb').click();
        } else if (await visible(page, 'field-summit-exit')) {
            await page.getByTestId('field-summit-exit').first().click();
        } else {
            const node = await pickNextNode(page);
            if (node) await page.getByTestId(`field-node-${node.id}`).click();
        }
        await settle(page);
    }
    await context.close();
    if (blocked > 0) console.error(`외부 요청 ${blocked}건을 막았다(응답 없이 두고 찍었다)`);
    return shots;
};

const renderHtml = async (browser, size, html) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ type: 'png' });
    await context.close();
    return png;
};

const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`;
const FONT_STACK = "-apple-system, 'Apple SD Gothic Neo', 'Pretendard', 'Noto Sans KR', sans-serif";

const portraitHtml = (raw) => `<!doctype html><html><body style="margin:0;background:#03070d">
<img src="${dataUrl(raw)}" style="display:block;width:${PORTRAIT.width}px;height:${PORTRAIT.height}px;object-fit:cover;object-position:top">
</body></html>`;

const logoHtml = (icon) => `<!doctype html><html><body style="margin:0;background:#03070d">
<img src="${dataUrl(icon)}" style="display:block;width:${LOGO.width}px;height:${LOGO.height}px">
</body></html>`;

const escapeHtml = (text) => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

const thumbnailHtml = (icon, portraits) => `<!doctype html><html><body style="margin:0">
<div style="position:relative;width:${THUMBNAIL.width}px;height:${THUMBNAIL.height}px;overflow:hidden;font-family:${FONT_STACK};
  background:radial-gradient(circle at 18% 50%, rgba(125,212,216,0.16), transparent 42%),
             radial-gradient(circle at 78% 30%, rgba(213,177,128,0.10), transparent 46%), #03070d">
  <div style="position:absolute;left:72px;top:0;bottom:0;width:600px;display:flex;flex-direction:column;justify-content:center;align-items:center">
    <img src="${dataUrl(icon)}" style="width:340px;height:340px;border-radius:68px;box-shadow:0 0 80px rgba(125,212,216,0.28)">
    <div style="margin-top:32px;font-size:96px;font-weight:800;line-height:1.08;color:#f6e7c8;letter-spacing:0.02em;text-align:center;word-break:keep-all">${escapeHtml(displayName)}</div>
    <div style="margin-top:16px;font-size:36px;font-weight:600;line-height:1.35;color:#dff7f5;opacity:0.86;text-align:center;word-break:keep-all">${escapeHtml(tagline)}</div>
  </div>
  <div style="position:absolute;right:64px;top:${Math.round((THUMBNAIL.height - Math.round(352 * PORTRAIT.height / PORTRAIT.width)) / 2)}px;display:flex;gap:24px">
    ${portraits.map((png) => `<img src="${dataUrl(png)}" style="width:352px;height:${Math.round(352 * PORTRAIT.height / PORTRAIT.width)}px;border-radius:28px;border:2px solid rgba(255,255,255,0.14);box-shadow:0 24px 60px rgba(0,0,0,0.55)">`).join('')}
  </div>
</div></body></html>`;

const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

const main = async () => {
    await mkdir(outDir, { recursive: true });
    const port = await freePort();
    const baseUrl = `http://127.0.0.1:${port}/`;
    const preview = spawn(path.join(repoRoot, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
        cwd: repoRoot,
        stdio: 'ignore',
    });
    const browser = await chromium.launch();
    try {
        await waitForHttp(baseUrl, 30_000);
        const shots = await playAndCapture(browser, baseUrl);
        const order = SCENES.filter((key) => shots.has(key));
        if (!hasPlayScenes(shots)) throw new Error(`전투 · 결과 · 이벤트(또는 유물) 장면을 다 찍지 못했다(${order.join(', ')}) — --seed를 바꿔 다시 실행한다`);

        const assets = [];
        const write = async (file, png, kind, originalPlay) => {
            await writeFile(path.join(outDir, file), png);
            const { width, height } = pngSize(png);
            assets.push({ kind, path: `assets/${file}`, width, height, sha256: sha256(png), candidateId: null, releaseId: null, originalPlay, testMarker: false });
        };

        const icon = await readFile(ICON_MASTER);
        await write('logo-600.png', await renderHtml(browser, LOGO, logoHtml(icon)), 'logo', false);
        const portraits = [];
        for (const key of order) {
            const png = await renderHtml(browser, PORTRAIT, portraitHtml(shots.get(key)));
            portraits.push(png);
            await write(`screenshot-${key}.png`, png, 'portrait_screenshot', true);
        }
        await write('thumbnail-1932x828.png', await renderHtml(browser, THUMBNAIL, thumbnailHtml(icon, portraits.slice(0, 3))), 'thumbnail', false);

        const manifest = { schemaVersion: 1, seed, displayName, tagline, heroName, capturedAt: new Date().toISOString(), assets };
        await writeFile(path.join(outDir, 'prepared-console-assets.json'), `${JSON.stringify(manifest, null, 4)}\n`);
        for (const asset of assets) console.log(`${asset.kind}\t${asset.width}x${asset.height}\t${asset.path}`);
    } finally {
        await browser.close();
        preview.kill();
    }
};

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
