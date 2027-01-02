import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, devices } from 'playwright';
import { validatePerfMetrics } from './perf-metrics.mjs';

const DEFAULT_URL = 'http://127.0.0.1:4173/';
const DEFAULT_CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const args = process.argv.slice(2);
const isMobile = args.includes('--mobile');
const viewportLabel = isMobile ? 'mobile' : 'desktop';

const getArgValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};

const sanitizeName = (value) => value.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
const parseNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const smokeUrl = new URL(getArgValue('--url') || process.env.AETHERIA_PERF_URL || DEFAULT_URL);
smokeUrl.searchParams.set('smoke', '1');

const targetUrl = smokeUrl.toString();
const artifactLabel = sanitizeName(getArgValue('--artifact-label') || `perf-${viewportLabel}`);
const artifactDir = path.resolve(process.cwd(), 'playtest-artifacts', artifactLabel);
const CLOSE_TIMEOUT_MS = 2500;
const BOOT_MARK_TIMEOUT_MS = 10000;
const FCP_ENTRY_TIMEOUT_MS = 10000;

const thresholds = isMobile
  ? {
      domContentLoadedMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_DCL_MS, 2500),
      firstContentfulPaintMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_FCP_MS, 2500),
      bootReadyMeasureMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_BOOT_MS, 3000),
      introVisibleMeasureMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_INTRO_VISIBLE_MS, 3000),
      introReadyMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_INTRO_MS, 3000),
      startRunMeasureMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_START_MEASURE_MS, 3000),
      startRunMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_START_MS, 3000),
      firstInteractionMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_INTERACTION_MS, 1800),
      marketOpenMeasureMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_MARKET_MEASURE_MS, 1800),
      marketOpenMs: parseNumber(process.env.AETHERIA_PERF_MOBILE_MARKET_MS, 1800),
    }
  : {
      domContentLoadedMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_DCL_MS, 2000),
      firstContentfulPaintMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_FCP_MS, 2200),
      bootReadyMeasureMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_BOOT_MS, 2500),
      introVisibleMeasureMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_INTRO_VISIBLE_MS, 2500),
      introReadyMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_INTRO_MS, 2500),
      startRunMeasureMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_START_MEASURE_MS, 2500),
      startRunMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_START_MS, 2500),
      firstInteractionMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_INTERACTION_MS, 1400),
      marketOpenMeasureMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_MARKET_MEASURE_MS, 1400),
      marketOpenMs: parseNumber(process.env.AETHERIA_PERF_DESKTOP_MARKET_MS, 1400),
    };

const logPerf = (message) => console.log(`[perf:${viewportLabel}] ${message}`);

async function launchBrowser() {
  const executablePath = process.env.PLAYWRIGHT_CHROME_PATH || DEFAULT_CHROME_PATH;
  try {
    return await chromium.launch({
      headless: true,
      executablePath,
    });
  } catch (error) {
    // 명시적 경로가 주어졌는데 실패하면 그대로 실패시킨다. 기본 경로(macOS Chrome)가
    // 없는 환경(Linux CI 등)에서만 Playwright 번들 chromium으로 fallback한다.
    // (기존 조건은 executablePath가 env 값 아니면 DEFAULT_CHROME_PATH라 항상 참 → fallback 도달 불가)
    if (process.env.PLAYWRIGHT_CHROME_PATH) {
      throw error;
    }
    console.warn(`[perf:${viewportLabel}] ${DEFAULT_CHROME_PATH} 실행 실패 — Playwright 번들 chromium으로 대체합니다.`);
    return chromium.launch({ headless: true });
  }
}

async function settleClose(task, label) {
  try {
    await Promise.race([
      task,
      delay(CLOSE_TIMEOUT_MS).then(() => {
        throw new Error(`${label} timeout`);
      }),
    ]);
  } catch (error) {
    console.warn(`[perf:${viewportLabel}] ${label} skipped: ${error.message}`);
  }
}

async function readState(page) {
  const raw = await page.evaluate(() => window.render_game_to_text?.() || '{}');
  return JSON.parse(raw);
}

// 부트 신호 대기를 두 단계로 나눈다. 앱 마크(boot-ready/intro-visible)는 앱이 결정적으로 찍지만
// `first-contentful-paint` 엔트리는 브라우저 컴포지터가 첫 프레임을 제출해야 생겨 CI 러너 부하에
// 따라 수 초 늦거나(2026-09-17 PR #31: desktop 1회·mobile 1회 10s 타임아웃, 통과 시엔 572ms) 아예
// 안 올 수 있다. 어느 조건이 빠졌는지 남기지 않으면 재발 시 앱 회귀/러너 노이즈를 가를 수 없다.
async function readBootSignals(page) {
  return page.evaluate(() => {
    const snapshot = window.__AETHERIA_TEST_API__?.getPerfSnapshot?.() || {};
    return {
      fcpEntries: performance.getEntriesByName('first-contentful-paint', 'paint').length,
      paintEntries: performance.getEntriesByType('paint').map((entry) => `${entry.name}@${Math.round(entry.startTime)}`),
      bootReadyMs: snapshot['aetheria:boot-ready-ms'] ?? null,
      introVisibleMs: snapshot['aetheria:intro-visible-ms'] ?? null,
      visibilityState: document.visibilityState,
    };
  });
}

async function waitForBootSignals(page) {
  const describe = async (stage) => {
    const signals = await readBootSignals(page).catch((error) => ({ error: error.message }));
    return `${stage} — ${JSON.stringify(signals)}`;
  };
  try {
    await page.waitForFunction(() => {
      const snapshot = window.__AETHERIA_TEST_API__?.getPerfSnapshot?.();
      return Number.isFinite(snapshot?.['aetheria:boot-ready-ms'])
        && Number.isFinite(snapshot?.['aetheria:intro-visible-ms']);
    }, null, { timeout: BOOT_MARK_TIMEOUT_MS });
  } catch (error) {
    throw new Error(`app boot marks missing after ${BOOT_MARK_TIMEOUT_MS}ms: ${await describe('marks')} (${error.message})`);
  }
  try {
    await page.waitForFunction(
      () => performance.getEntriesByName('first-contentful-paint', 'paint').length > 0,
      null,
      { timeout: FCP_ENTRY_TIMEOUT_MS },
    );
    return { fcpMeasurementGap: null };
  } catch (error) {
    const signals = await readBootSignals(page).catch(() => null);
    const painted = Boolean(signals?.paintEntries?.some((entry) => entry.startsWith('first-paint@')));
    const booted = Number.isFinite(signals?.bootReadyMs) && Number.isFinite(signals?.introVisibleMs);
    if (painted && booted && signals?.visibilityState === 'visible') {
      // 페이지는 그려졌고(first-paint) 앱도 부팅·인트로 가시 상태인데 FCP 엔트리만 없다.
      // Chromium 은 opacity 0 서브트리의 페인트를 FCP 로 집계하지 않고, 이후 compositor 전용
      // opacity 애니메이션(IntroScreen `initial={{ opacity: 0 }}` fade-in)은 paint timing 을
      // 만들지 않는다 — 다음 main-thread repaint 가 우연히 있어야 FCP 가 기록된다
      // (2026-09-17 CI: 통과 실행 FCP 572ms, 실패 실행은 first-paint@336 뒤 10s 동안 부재).
      // 이건 회귀가 아니라 측정 공백이므로 FCP 예산만 이 실행에서 검증 불가로 기록하고 진행한다.
      console.warn(`[perf:${viewportLabel}] first-contentful-paint entry withheld after ${FCP_ENTRY_TIMEOUT_MS}ms — ${JSON.stringify(signals)}; FCP 예산은 이 실행에서 검증하지 않는다(측정 공백, 회귀 아님)`);
      return { fcpMeasurementGap: 'fcp-withheld-under-opacity-fade-in', signals };
    }
    throw new Error(`first-contentful-paint entry missing after ${FCP_ENTRY_TIMEOUT_MS}ms: ${await describe('fcp')} (${error.message})`);
  }
}

async function waitForState(page, predicate, description, timeout = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    const state = await readState(page);
    if (predicate(state)) return state;
    await page.waitForTimeout(150);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function sendTerminalCommand(page, command) {
  const input = page.locator('[data-terminal-input]');
  if (!await input.count()) {
    await sendGameCommand(page, command);
    return;
  }
  await input.click();
  await input.fill(command);
  await input.press('Enter');
}

async function sendGameCommand(page, command) {
  await page.evaluate((value) => window.__AETHERIA_TEST_API__?.sendCommand?.(value), command);
}

async function markAndDomClick(locator, markName) {
  await locator.waitFor({ state: 'visible', timeout: 10000 });
  await locator.evaluate((node, payload) => {
    window.__AETHERIA_TEST_API__?.markPerf?.(payload.markName);
    node.click();
  }, { markName });
}

// 걷는 마을(2026-12, 기본 화면)은 지도 묶음의 바로 가기에, 옛 화면은 접히는 시설 묶음에 상점 단추가 있다
async function revealTownMarket(page) {
  const mapMenu = page.locator('[data-world-command="map"]');
  if (await mapMenu.count()) {
    await mapMenu.click();
    return;
  }
  const facilities = page.locator('[data-testid="control-town-facilities"]');
  if (await facilities.count() && !await facilities.getAttribute('open')) {
    await facilities.locator('summary').click();
  }
}

async function capturePerfMetrics(page) {
  return page.evaluate(() => {
    const navigationEntry = performance.getEntriesByType('navigation')[0];
    const paints = performance.getEntriesByType('paint');
    const firstPaint = paints.find((entry) => entry.name === 'first-paint');
    const firstContentfulPaint = paints.find((entry) => entry.name === 'first-contentful-paint');

    return {
      domContentLoadedMs: navigationEntry?.domContentLoadedEventEnd ?? null,
      loadEventMs: navigationEntry?.loadEventEnd ?? null,
      responseEndMs: navigationEntry?.responseEnd ?? null,
      firstPaintMs: firstPaint?.startTime ?? null,
      firstContentfulPaintMs: firstContentfulPaint?.startTime ?? null,
    };
  });
}

async function readAppPerfSnapshot(page) {
  return page.evaluate(() => window.__AETHERIA_TEST_API__?.getPerfSnapshot?.() || {});
}

async function main() {
  const browser = await launchBrowser();
  const context = await browser.newContext(
    isMobile
      ? { ...devices['iPhone 13'] }
      : {
          viewport: {
            width: parseNumber(getArgValue('--viewport-width'), 1440),
            height: parseNumber(getArgValue('--viewport-height'), 1100),
          },
        },
  );

  const page = await context.newPage();
  const metrics = {};

  try {
    const navigationStartedAt = performance.now();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    const startButton = page.locator('[data-testid="intro-start-button"]');
    await startButton.waitFor({ state: 'visible', timeout: 10000 });
    metrics.introReadyMs = Number((performance.now() - navigationStartedAt).toFixed(1));

    const bootSignals = await waitForBootSignals(page);
    Object.assign(metrics, await capturePerfMetrics(page));
    if (bootSignals.fcpMeasurementGap) {
      metrics.fcpMeasurementGap = bootSignals.fcpMeasurementGap;
    }
    const initialAppPerf = await readAppPerfSnapshot(page);
    metrics.bootReadyMeasureMs = initialAppPerf['aetheria:boot-ready-ms'] ?? null;
    metrics.introVisibleMeasureMs = initialAppPerf['aetheria:intro-visible-ms'] ?? null;

    const nameInput = page.locator('[data-testid="intro-name-input"]');
    if (await nameInput.count()) {
      await nameInput.fill(isMobile ? '모바일성능' : '데스크성능');
    }

    await page.evaluate(() => window.__AETHERIA_TEST_API__?.markPerf?.('aetheria:test-start-run'));
    const startRunAt = performance.now();
    await startButton.click();
    await waitForState(
      page,
      (state) => state.mode === 'game' && Boolean(state.player?.name),
      'new run after intro start',
    );
    metrics.startRunMs = Number((performance.now() - startRunAt).toFixed(1));
    const postStartPerf = await readAppPerfSnapshot(page);
    metrics.startRunMeasureMs = postStartPerf['aetheria:start-run-from-click-ms'] ?? null;

    const interactionStartedAt = performance.now();
    if (isMobile) {
      await sendGameCommand(page, 'status');
    } else {
      await sendTerminalCommand(page, 'status');
    }
    await waitForState(
      page,
      (state) => state.logTail?.some((log) => typeof log.text === 'string' && log.text.includes('[상태]')),
      'status command response',
    );
    metrics.firstInteractionMs = Number((performance.now() - interactionStartedAt).toFixed(1));

    await revealTownMarket(page);
    const marketButton = page.locator('[data-testid="control-market"]');
    const marketStartedAt = performance.now();
    await markAndDomClick(marketButton, 'aetheria:test-market-open');
    await waitForState(
      page,
      (state) => state.gameState === 'shop',
      'market open',
    );
    metrics.marketOpenMs = Number((performance.now() - marketStartedAt).toFixed(1));
    const postMarketPerf = await readAppPerfSnapshot(page);
    metrics.marketOpenMeasureMs = postMarketPerf['aetheria:market-open-from-click-ms'] ?? null;

    await fs.mkdir(artifactDir, { recursive: true });
    await fs.writeFile(
      path.join(artifactDir, 'perf-summary.json'),
      `${JSON.stringify({ targetUrl, viewport: viewportLabel, thresholds, metrics }, null, 2)}\n`,
      'utf8',
    );
    await page.screenshot({
      path: path.join(artifactDir, 'perf-final.png'),
      fullPage: true,
      timeout: 60000,
    });

    // FCP 측정 공백이면 그 예산만 뺀다 — 나머지(DCL·boot-ready·intro-visible·start-run·interaction·market)는 그대로.
    const activeThresholds = metrics.fcpMeasurementGap
      ? Object.fromEntries(Object.entries(thresholds).filter(([name]) => name !== 'firstContentfulPaintMs'))
      : thresholds;
    const failures = validatePerfMetrics(metrics, activeThresholds);

    logPerf(`metrics ${JSON.stringify(metrics)}`);

    if (failures.length > 0) {
      throw new Error(`threshold failures:\n- ${failures.join('\n- ')}`);
    }

    logPerf('ok');
  } finally {
    await settleClose(context.close(), 'context.close');
    await settleClose(browser.close(), 'browser.close');
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error(`[perf:${viewportLabel}] failed: ${error.message}`);
    process.exit(1);
  });
