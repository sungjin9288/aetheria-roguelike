import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, devices } from 'playwright';

const DEFAULT_URL = 'http://127.0.0.1:4173/';
const DEFAULT_CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ALLOWED_404_PATHS = new Set(['/favicon.ico', '/api/ai-proxy']);
const args = process.argv.slice(2);
const isMobile = args.includes('--mobile');
const firstFiveOnly = args.includes('--first-five');
const viewportLabel = isMobile ? 'mobile' : 'desktop';
const ensure = (condition, message) => {
  if (!condition) throw new Error(message);
};

const sanitizeName = (value) => value.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
const getArgValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};
const parseDimension = (name, fallback) => {
  const raw = Number(getArgValue(name));
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
};

const smokeUrl = new URL(getArgValue('--url') || process.env.AETHERIA_SMOKE_URL || DEFAULT_URL);
smokeUrl.searchParams.set('smoke', '1');

const targetUrl = smokeUrl.toString();
const targetOrigin = smokeUrl.origin;
const artifactLabel = sanitizeName(getArgValue('--artifact-label') || viewportLabel);
const desktopViewport = {
  width: parseDimension('--viewport-width', 1440),
  height: parseDimension('--viewport-height', 1100),
};
const artifactDir = path.resolve(process.cwd(), 'playtest-artifacts', artifactLabel);
const logSmoke = (message) => console.log(`[smoke:${viewportLabel}] ${message}`);
const CLOSE_TIMEOUT_MS = 2500;
const DEFAULT_ACTION_VISIBLE_RATIO = 0.72;

async function launchBrowser() {
  const executablePath = process.env.PLAYWRIGHT_CHROME_PATH || DEFAULT_CHROME_PATH;
  try {
    return await chromium.launch({
      headless: true,
      executablePath,
    });
  } catch (error) {
    // 경로를 직접 준 때만 멈춘다 — 이 Mac에 Chrome이 없으면 Playwright가 받아 둔 브라우저로 잇는다(perf-guard와 같다)
    if (process.env.PLAYWRIGHT_CHROME_PATH) {
      throw error;
    }
    console.warn(`[smoke:${viewportLabel}] ${DEFAULT_CHROME_PATH} 실행 실패 — Playwright 번들 chromium으로 대체합니다.`);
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
    console.warn(`[smoke:${viewportLabel}] ${label} skipped: ${error.message}`);
  }
}

async function readState(page) {
  const raw = await page.evaluate(() => window.render_game_to_text?.() || '{}');
  return JSON.parse(raw);
}

async function waitForState(page, predicate, description, timeout = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    const state = await readState(page);
    if (predicate(state)) return state;
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function waitForVisualAssets(page) {
  await page.evaluate(async () => {
    await document.fonts?.ready;

    const visibleImages = [...document.images].filter((image) => {
      const rect = image.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    await Promise.all(visibleImages.map(async (image) => {
      if (!image.complete) {
        await new Promise((resolve) => {
          const finish = () => resolve();
          image.addEventListener('load', finish, { once: true });
          image.addEventListener('error', finish, { once: true });
          window.setTimeout(finish, 2000);
        });
      }
      // 스크롤 아래의 지연 로딩 그림은 아직 받지 않는다 — decode()를 걸면 끝없이 기다린다
      if (image.complete) await image.decode?.().catch(() => {});
    }));

    const finiteAnimations = document.getAnimations().filter((animation) => {
      const timing = animation.effect?.getComputedTiming?.();
      return timing && Number.isFinite(timing.endTime) && timing.endTime <= 2000;
    });
    await Promise.race([
      Promise.allSettled(finiteAnimations.map((animation) => animation.finished)),
      new Promise((resolve) => window.setTimeout(resolve, 2200)),
    ]);

    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function writeStateArtifact(name, state, page, {
  screenshotSelector = null,
  screenshotAnimations = 'disabled',
  screenshotFullPage = true,
} = {}) {
  const basename = sanitizeName(name);
  if (/^(02[b-e]|08a|08b|08|09|10)-/.test(basename)) {
    for (const testId of ['level-up-banner', 'phase-banner']) {
      await page.locator(`[data-testid="${testId}"]`).waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
  }
  if (/^(08a|08|08b|09)-/.test(basename)) await delay(1000);
  await waitForVisualAssets(page);
  const domMetrics = await page.evaluate(() => window.__AETHERIA_TEST_API__?.getDomMetrics?.() || null);
  const artifactState = domMetrics ? { ...state, domMetrics } : state;
  await fs.mkdir(artifactDir, { recursive: true });
  await fs.writeFile(path.join(artifactDir, `${basename}.json`), `${JSON.stringify(artifactState, null, 2)}\n`, 'utf8');
  const screenshotTarget = screenshotSelector ? page.locator(screenshotSelector).first() : page;
  const screenshotOptions = {
    path: path.join(artifactDir, `${basename}.png`),
    animations: screenshotAnimations,
    timeout: 60000,
  };
  if (!screenshotSelector) screenshotOptions.fullPage = screenshotFullPage;
  await screenshotTarget.screenshot(screenshotOptions);
}

async function getReachabilityMetrics(locator) {
  return locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportWidth = viewport?.width || window.innerWidth;
    const viewportHeight = viewport?.height || window.innerHeight;
    const visibleLeft = Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0));
    const visibleTop = Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0));
    const area = Math.max(1, rect.width * rect.height);
    const style = window.getComputedStyle(node);
    return {
      rect: {
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        right: Math.round(rect.right),
        bottom: Math.round(rect.bottom),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      viewport: {
        width: Math.round(viewportWidth),
        height: Math.round(viewportHeight),
      },
      visibleWidth: Math.round(visibleLeft),
      visibleHeight: Math.round(visibleTop),
      visibleRatio: Number(((visibleLeft * visibleTop) / area).toFixed(3)),
      disabled: node.matches('button:disabled, [aria-disabled="true"], [disabled]'),
      pointerEvents: style.pointerEvents,
      visibility: style.visibility,
      opacity: Number(style.opacity || 1),
    };
  });
}

const formatReachability = (metrics) => JSON.stringify(metrics);

async function verifyActionReachable(locator, label, options = {}) {
  const target = locator.first();
  const minVisibleRatio = options.minVisibleRatio ?? DEFAULT_ACTION_VISIBLE_RATIO;
  const minHitWidth = options.minHitWidth ?? 32;
  const minHitHeight = options.minHitHeight ?? 32;
  await target.waitFor({ state: 'visible', timeout: options.timeout || 5000 });

  let metrics = await getReachabilityMetrics(target);
  const needsScroll = (
    metrics.visibleRatio < minVisibleRatio
    || metrics.visibleWidth < minHitWidth
    || metrics.visibleHeight < minHitHeight
  );
  if (needsScroll && options.allowScroll !== false) {
    await target.scrollIntoViewIfNeeded({ timeout: options.timeout || 5000 });
    await delay(120);
    metrics = await getReachabilityMetrics(target);
  }

  ensure(
    metrics.visibleRatio >= minVisibleRatio,
    `${label} is not sufficiently visible in viewport: ${formatReachability(metrics)}`
  );
  ensure(
    metrics.visibleWidth >= minHitWidth,
    `${label} visible width is below ${minHitWidth}px: ${formatReachability(metrics)}`
  );
  ensure(
    metrics.visibleHeight >= minHitHeight,
    `${label} visible height is below ${minHitHeight}px: ${formatReachability(metrics)}`
  );
  ensure(
    options.allowDisabled || !metrics.disabled,
    `${label} should be enabled: ${formatReachability(metrics)}`
  );
  ensure(
    metrics.pointerEvents !== 'none' && metrics.visibility !== 'hidden' && metrics.opacity > 0,
    `${label} should be interactable: ${formatReachability(metrics)}`
  );
  return metrics;
}

/**
 * 적 초상(MonsterIcon)은 canonical 몬스터면 <img src="/assets/monsters/catalog/*.png">를
 * 렌더한다. 이 PNG는 public/sw.js의 stale-while-revalidate 경로를 타므로 첫 조우에서는
 * 항상 캐시 미스 → (서비스 워커 기동 + 네트워크) 왕복이 필요하고, DOM 삽입 시점과
 * 디코드 완료 시점이 분리된다. 로드 완료를 기다리지 않고 naturalWidth를 읽으면
 * 머신 부하에 따라 "portraitRendered:false"로 깜빡이는 위양성이 난다.
 * 실루엣(svg path) fallback은 로드가 필요 없으므로 즉시 통과한다.
 * 타임아웃은 삼키고 실제 단정은 verifyCombatEnemyStage의 ensure가 하도록 둔다 —
 * 아트가 진짜로 깨졌을 때(404/디코드 실패) 진단 가능한 메시지를 유지하기 위함이다.
 */
async function waitForEnemyPortraitArt(page, timeout = 10000) {
  try {
    await page.waitForFunction(() => {
      const portrait = document.querySelector('[data-testid="enemy-portrait"]');
      if (!portrait) return false;
      const image = portrait.querySelector('img');
      if (!image) return Boolean(portrait.querySelector('svg path')?.getAttribute('d'));
      return image.complete && image.naturalWidth > 0 && image.naturalHeight > 0;
    }, undefined, { timeout });
  } catch (error) {
    console.warn(`[smoke:${viewportLabel}] enemy portrait art wait timed out: ${error.message}`);
  }
}

async function verifyCombatEnemyStage(page) {
  const enemyStatus = page.locator('[data-testid="enemy-status"]');
  const enemyPortrait = page.locator('[data-testid="enemy-portrait"]');
  const enemyIntent = page.locator('[data-testid="enemy-intent"]');
  await enemyStatus.waitFor({ state: 'visible', timeout: 5000 });
  await enemyPortrait.waitFor({ state: 'visible', timeout: 5000 });
  await enemyIntent.waitFor({ state: 'visible', timeout: 5000 });
  await waitForEnemyPortraitArt(page);
  const enemyText = await enemyStatus.innerText();
  const intentText = await enemyIntent.innerText();
  const intentKind = await enemyIntent.getAttribute('data-intent-kind');
  ensure(enemyText.includes('교전 대상'), 'Enemy status should use the player-facing target label');
  ensure(enemyText.includes('생명'), 'Enemy status should use the player-facing health label');
  ensure(!/Target Lock|\bHP\b/.test(enemyText), 'Enemy status should not expose mechanical English labels');
  ensure(!/\b(?:HP|MP|CD)\b|\d+T\b/.test(intentText), 'Enemy intent should not expose mechanical abbreviations');
  ensure(!/권장 대응|예상 흐름/.test(intentText), 'Enemy intent should show information, not a recommended response');
  ensure(['attack', 'heavy', 'guard', 'stunned', 'breath', 'phase'].includes(intentKind), `Enemy intent should expose a known kind: ${intentKind}`);

  const layout = await enemyStatus.evaluate((enemy) => {
    const portrait = enemy.querySelector('[data-testid="enemy-portrait"]');
    const portraitPath = portrait?.querySelector('svg path');
    const portraitImage = portrait?.querySelector('img');
    const enemyLabels = [
      enemy.querySelector('[data-testid="enemy-status-label"]'),
      enemy.querySelector('[data-testid="enemy-health-label"]'),
    ].filter(Boolean);
    const enemyValue = enemy.querySelector('[data-testid="enemy-health-value"]');
    const intentLabel = enemy.querySelector('[data-testid="enemy-intent-label"]');
    const fontSizes = (nodes) => nodes.map((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    const portraitBox = portrait?.getBoundingClientRect();
    // 무대 뒤 지역 그림(aria-hidden)은 흐림 가장자리를 숨기려고 일부러 1.06배로 넘친다 — 잘리는 장식이라 글 · 조작만 잰다.
    const enemyBox = enemy.getBoundingClientRect();
    const contentNodes = [...enemy.querySelectorAll('*')].filter((node) => !node.closest('[aria-hidden="true"]'));
    const contentOverflow = contentNodes.reduce((worst, node) => {
      const box = node.getBoundingClientRect();
      if (box.width === 0) return worst;
      return Math.max(worst, box.right - enemyBox.right, enemyBox.left - box.left);
    }, 0);
    return {
      enemyContentOverflow: Math.round(contentOverflow),
      portraitWidth: portraitBox?.width || 0,
      portraitHeight: portraitBox?.height || 0,
      portraitRendered: Boolean(
        portraitPath?.getAttribute('d')
        || (portraitImage?.complete && portraitImage.naturalWidth > 0 && portraitImage.naturalHeight > 0)
      ),
      enemyLabelSizes: fontSizes(enemyLabels),
      enemyValueSize: enemyValue ? Number.parseFloat(getComputedStyle(enemyValue).fontSize) : 0,
      intentLabelSize: intentLabel ? Number.parseFloat(getComputedStyle(intentLabel).fontSize) : 0,
    };
  });
  ensure(layout.enemyContentOverflow <= 1, `Enemy status should not overflow horizontally: ${JSON.stringify(layout)}`);
  ensure(layout.portraitWidth >= 44 && layout.portraitHeight >= 44, `Enemy portrait should remain visually identifiable: ${JSON.stringify(layout)}`);
  ensure(layout.portraitRendered, `Enemy portrait should render a monster family shape: ${JSON.stringify(layout)}`);
  ensure(layout.enemyLabelSizes.length === 2 && layout.enemyLabelSizes.every((size) => size >= 11), `Enemy labels should be at least 11px: ${JSON.stringify(layout)}`);
  ensure(layout.enemyValueSize >= 12, `Enemy health value should be at least 12px: ${JSON.stringify(layout)}`);
  ensure(layout.intentLabelSize >= 11, `Enemy intent should be at least 11px: ${JSON.stringify(layout)}`);

  if (isMobile) {
    const combatSurface = page.locator('[data-testid="combat-focus-panel"]');
    const actionKeys = ['attack', 'skill', 'item', 'escape'];
    const mobileViewport = page.viewportSize();
    await combatSurface.waitFor({ state: 'visible', timeout: 5000 });
    for (const key of actionKeys) {
      const action = page.locator(`[data-testid="combat-action-${key}"]`);
      await action.waitFor({ state: 'visible', timeout: 5000 });
      const box = await action.boundingBox();
      ensure(box && mobileViewport && box.y >= 0 && box.y + box.height <= mobileViewport.height + 1, `Combat ${key} action should stay in the first viewport: ${JSON.stringify(box)}`);
      ensure(box && box.height >= 44, `Combat ${key} action should retain a 44px touch target: ${JSON.stringify(box)}`);
    }
    const intentBox = await enemyIntent.boundingBox();
    const attackBox = await page.locator('[data-testid="combat-action-attack"]').boundingBox();
    ensure(intentBox && attackBox && intentBox.y + intentBox.height <= attackBox.y + 1, 'Enemy intent should appear above the combat actions');
  }
}

async function verifyPostCombatCard(page, options = {}) {
  if (options.inject) {
    if (options.openRecommendation) {
      await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('stats'));
    }
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectPostCombatResult?.());
  }
  const vitals = page.locator('[data-testid="post-combat-vitals"]');
  await vitals.waitFor({ state: 'visible', timeout: 5000 });
  const text = await vitals.innerText();
  ensure(text.includes('생명') && text.includes('기력'), 'Post-combat card should expose life and will bars');
  ensure(await vitals.locator('[role="meter"]').count() === 2, 'Post-combat card should draw two gauges');
  await verifyActionReachable(page.locator('[data-testid="post-combat-close"]'), 'Post-combat close CTA', {
    minHitHeight: 44,
    minHitWidth: 44,
  });
  await verifyActionReachable(page.locator('[data-testid="post-combat-reward-summary"]'), 'Post-combat reward summary', {
    allowDisabled: true,
    minHitHeight: 32,
    minVisibleRatio: 0.8,
  });
  // 2026-10 (감사 UX-10): 카드가 뜬 직후 짧은 입력 무시 시간 동안 주 행동 · 계속 탐험은 비활성이다(연타 실수 방지).
  await page.locator('[data-testid="post-combat-card"][data-input-ready="true"]').waitFor({ state: 'visible', timeout: 5000 });
  await verifyActionReachable(page.locator('[data-testid="post-combat-primary-action"]'), 'Post-combat primary action', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  if (options.artifactName) {
    await writeStateArtifact(options.artifactName, await readState(page), page);
  }
  if (options.openRecommendation) {
    const primaryAction = page.locator('[data-testid="post-combat-primary-action"]');
    ensure(
      (await primaryAction.innerText()).includes('장비 확인'),
      'Post-combat reward recommendation should offer equipment review'
    );
    await primaryAction.click();
    await vitals.waitFor({ state: 'hidden', timeout: 5000 });
    await page.locator('[data-testid="inventory-equipment-disclosure"]').waitFor({ state: 'visible', timeout: 5000 });
  } else if (options.dismiss) {
    // '계속 탐험'은 이제 탐험을 바로 부르고(안전지대에서는 그리지 않는다) — 닿는지만 보고 닫기 아이콘으로 닫는다.
    const continueButton = page.locator('[data-testid="post-combat-continue"]');
    if (await continueButton.count()) {
      await verifyActionReachable(continueButton, 'Post-combat continue CTA', {
        minHitHeight: 44,
        minVisibleRatio: 0.85,
      });
    }
    await page.locator('[data-testid="post-combat-close"]').click();
    await vitals.waitFor({ state: 'hidden', timeout: 5000 });
  }
}

async function verifyRelicChoiceDecisionStrip(page, options = {}) {
  if (options.inject) {
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRelicChoice?.());
  }
  const strip = page.locator('[data-testid="relic-choice-decision-strip"]');
  await strip.waitFor({ state: 'visible', timeout: 5000 });
  const text = await strip.innerText();
  const panel = page.locator('[data-testid="relic-choice-panel"]');
  const panelText = await panel.innerText();
  const tone = await strip.getAttribute('data-relic-tone');
  ensure(text.includes('추천'), 'Relic choice decision strip should expose the recommendation');
  ensure(text.includes('이유'), 'Relic choice decision strip should expose the reason');
  ensure(text.includes('성장 방향'), 'Relic choice decision strip should expose the growth direction');
  ensure(text.includes('난공불락'), 'Relic choice should name the build-aligned relic');
  // Wave 49: 조합 시작 층이 빌드 적합보다 위다 — 가진 유물이 없으면 난공불락은 실제 조합의 첫 조각이라 이유가 '새 조합 시작'이다.
  ensure(text.includes('새 조합 시작'), 'Relic choice should explain the reason in player language');
  ensure(text.includes('방어력 강화'), 'Relic choice should explain the resulting growth direction');
  ensure(panelText.includes('방어력 50%와 최대 생명 20% 증가'), 'Relic descriptions should use player-facing stat language');
  ensure(!/\b(?:ATK|DEF|HP|MP|EXP|CD)\b|저HP|킬 스택|직접 공명|전설까지 -1/.test(panelText), 'Relic choice should hide legacy abbreviations and mechanical placeholders');
  ensure(['legendary', 'synergy', 'potential', 'steady'].includes(tone), 'Relic choice decision strip should expose a known tone');
  ensure(await page.locator('[data-relic-recommended="true"]').count() > 0, 'Relic choice should mark one recommended card');
  const visualCategories = await panel.locator('[data-relic-visual-category]').evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-relic-visual-category')),
  );
  ensure(new Set(visualCategories).size >= 3, 'Relic choice should render distinct visual families for different effects');
  const panelMetrics = await panel.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  ensure(panelMetrics.scrollHeight <= panelMetrics.clientHeight + 1, 'Relic choice shell should keep actions inside the visible panel');
  await verifyActionReachable(strip, 'Relic choice first-scan decision strip', {
    allowDisabled: true,
    minHitHeight: 32,
    minVisibleRatio: 0.6,
  });
  await verifyActionReachable(page.locator('[data-relic-recommended="true"]'), 'Relic choice recommended CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  for (let index = 0; index < 3; index += 1) {
    await verifyActionReachable(page.locator(`[data-testid="relic-choice-${index}"]`), `Relic choice option ${index + 1}`, {
      minHitHeight: 44,
      minVisibleRatio: 0.85,
    });
  }
  await verifyActionReachable(page.locator('[data-testid="relic-choice-skip"]'), 'Relic choice skip CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  if (options.artifactName) {
    await writeStateArtifact(options.artifactName, await readState(page), page);
  }
  if (options.selectRecommended) {
    const recommended = page.locator('[data-relic-recommended="true"]');
    await recommended.click();
    await strip.waitFor({ state: 'hidden', timeout: 5000 });
    await waitForState(page, (state) => state.pendingRelics === null, 'recommended relic selected', 5000);
  } else if (options.dismiss) {
    const skipButton = page.locator('[data-testid="relic-choice-skip"]');
    await verifyActionReachable(skipButton, 'Relic choice skip CTA', {
      minHitHeight: 44,
      minVisibleRatio: 0.85,
    });
    await skipButton.click();
    await strip.waitFor({ state: 'hidden', timeout: 5000 });
  }
}

async function verifyRunSummaryReflectionStrip(page, options = {}) {
  if (options.inject) {
    await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectRunSummary?.());
  }
  const strip = page.locator('[data-testid="run-summary-reflection-strip"]');
  await strip.waitFor({ state: 'visible', timeout: 5000 });
  const text = await strip.innerText();
  const tone = await strip.getAttribute('data-run-tone');
  ensure(text.split('\n').filter((line) => line.trim()).length === 2, 'Run summary reflection strip should say the outcome and the next journey in two lines');
  ensure(text.includes('다음 여정'), 'Run summary reflection strip should expose the next journey');
  ensure(['pressure', 'growth', 'breakthrough', 'steady'].includes(tone), 'Run summary reflection strip should expose a known tone');
  await verifyActionReachable(strip, 'Run summary first-scan reflection strip', {
    allowDisabled: true,
    minHitHeight: 32,
    minVisibleRatio: 0.6,
  });
  const shareButton = page.locator('[data-testid="run-summary-share"]');
  const restartButton = page.locator('[data-testid="run-summary-restart"]');
  await shareButton.waitFor({ state: 'visible', timeout: 5000 });
  await restartButton.waitFor({ state: 'visible', timeout: 5000 });
  if (options.artifactName) {
    await writeStateArtifact(options.artifactName, await readState(page), page);
  }
  await verifyActionReachable(shareButton, 'Run summary share CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await verifyActionReachable(restartButton, 'Run summary restart CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  if (options.restart) {
    await restartButton.click();
    await waitForState(page, (state) => state.mode === 'intro', 'run summary restart to intro');
  }
}

async function scrollToTop(page) {
  await page.evaluate(() => {
    const shell = document.querySelector('[data-app-shell]');
    if (shell instanceof HTMLElement) {
      shell.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  });
  await delay(120);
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

async function settleAfterCommand(page, timeout = 12000) {
  return waitForState(
    page,
    (state) => !state.isAiThinking,
    'AI/event processing to settle',
    timeout
  );
}

function isGeneratedHangulName(value) {
  return /^[가-힣]{2,5}$/.test(String(value || ''));
}

async function verifyIntroNameGenerator(page) {
  const nameInput = page.locator('[data-testid="intro-name-input"]');
  const rerollButton = page.locator('[data-testid="intro-reroll-name"]');

  if (!await nameInput.count()) return;

  await nameInput.waitFor({ state: 'visible', timeout: 10000 });
  await rerollButton.waitFor({ state: 'visible', timeout: 10000 });

  const firstName = await nameInput.inputValue();
  ensure(isGeneratedHangulName(firstName), `Initial intro name did not match 2~5 char Hangul rule: ${firstName}`);

  const seenNames = new Set([firstName]);
  for (let index = 0; index < 3; index += 1) {
    await rerollButton.click();
    await delay(120);
    const nextName = await nameInput.inputValue();
    ensure(isGeneratedHangulName(nextName), `Rerolled intro name did not match 2~5 char Hangul rule: ${nextName}`);
    seenNames.add(nextName);
  }

  ensure(seenNames.size >= 2, 'Intro reroll did not produce at least one distinct generated name');
}

async function resetToIntro(page) {
  let state = await readState(page);
  if (state.mode === 'intro') return state;

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.resetGame?.());
  return waitForState(page, (nextState) => nextState.mode === 'intro', 'intro screen after reset');
}

async function startNewRun(page, { expectFirstStoryMission = false } = {}) {
  await resetToIntro(page);
  const startButton = page.locator('[data-testid="intro-start-button"]');
  const nameInput = page.locator('[data-testid="intro-name-input"]');
  if (await nameInput.count()) {
    await verifyIntroNameGenerator(page);
    await nameInput.fill(isMobile ? '모바일검증' : '데스크검증');
  }
  await startButton.waitFor({ state: 'visible', timeout: 10000 });
  await startButton.evaluate((node) => node.click());

  let state = await waitForState(
    page,
    (nextState) => nextState.mode === 'game' && Boolean(nextState.player?.name),
    'new game state after intro start'
  );

  // 재도전 기록이 있으면 시작 유물 선택을 제공할 수 있다.
  // 신규 세이브는 바로 첫 출발로 이어지고, 이 분기는 재도전 smoke에서만 방어적으로 정리한다.
  const sawBootRelics = await waitForState(page, (s) => Boolean(s.pendingRelics), 'start boot relics to appear', 6000)
    .then(() => true).catch(() => false);
  if (sawBootRelics) {
    const bootRelic = page.locator('[data-testid="relic-choice-0"]');
    await bootRelic.waitFor({ state: 'visible', timeout: 5000 });
    await bootRelic.click();
    state = await waitForState(page, (s) => !s.pendingRelics, 'start boot relic to resolve');
  }

  const startRecord = state.logTail?.map((entry) => entry.text).join(' ') || '';
  ensure(
    ['첫 여정이 시작됩니다', '첫 기술로'].every((text) => startRecord.includes(text)),
    `New run record did not explain the start naturally: ${startRecord}`
  );
  ensure(
    !/(?:초기 기록이 적용|이름을 정하고 다시 시작|\[콜사인\]|초기 스킬|당신의 빌드)/.test(startRecord),
    `New run record retained reset or mechanical copy: ${startRecord}`
  );
  const firstPreparation = await page.locator('[data-testid="control-expedition-prep"]').innerText();
  const firstPrimary = page.locator('[data-testid="control-town-primary"]');
  const firstPrimaryKind = await firstPrimary.getAttribute('data-town-primary-kind');
  const firstPrimaryText = await firstPrimary.innerText();
  if (expectFirstStoryMission) {
    ensure(
      ['목표', '고요한 숲 탐험 1번'].every((text) => firstPreparation.includes(text)),
      `Fresh run did not connect its first story mission to the forest: ${firstPreparation}`
    );
    ensure(
      firstPrimaryKind === 'open_move' && firstPrimaryText.includes('고요한 숲으로 첫 출발'),
      `Fresh run did not keep one direct forest departure: ${firstPrimaryText}`
    );
  }
  ensure(
    !/(?:\+\d+G|EXP|MP)/.test(firstPreparation),
    `New run preparation exposed mechanical reward labels: ${firstPreparation}`
  );

  await scrollToTop(page);
  await writeStateArtifact('01-after-start', state, page);
  return state;
}

const isRunOver = (state) => (
  state?.mode === 'run_summary'
  || state?.gameState === 'dead'
  || Boolean(state?.runSummary)
);

async function restartFromRunOver(page, label = 'recovery') {
  logSmoke(`restart after run-over (${label})`);
  await resetToIntro(page);
  const state = await startNewRun(page);
  const storyClose = page.locator('[data-testid="milestone-story-close"]');
  if (await storyClose.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)) {
    await storyClose.click();
    await storyClose.waitFor({ state: 'hidden', timeout: 5000 });
  }
  await writeStateArtifact(`${label}-restart`, state, page);
  await moveToForest(page);
  return readState(page);
}

async function verifyTerminalStatus(page) {
  if (isMobile) {
    await sendGameCommand(page, 'status');
  } else {
    await sendTerminalCommand(page, 'status');
  }
  const state = await waitForState(
    page,
    (nextState) => nextState.logTail?.some((log) => typeof log.text === 'string' && log.text.includes('[상태]')),
    'status command log'
  );
  const statusLog = state.logTail.find((log) => typeof log.text === 'string' && log.text.includes('[상태]'))?.text || '';
  ensure(
    ['레벨', '생명:', '기력:', '골드:'].every((label) => statusLog.includes(label)),
    `Status command should use direct Korean metric labels: ${statusLog}`
  );
  ensure(
    !/(?:Lv\.|HP:|MP:|Gold:)/.test(statusLog),
    `Status command exposed mechanical English metric labels: ${statusLog}`
  );
  await scrollToTop(page);
  // 2026-12 V2: 휴대폰 띠에는 기록 줄이 없다 — 배지는 '지난 소식' 시트에서 읽는다.
  const sheetOpen = page.locator('[data-testid="log-sheet-open"]');
  const readFromSheet = isMobile && await sheetOpen.isVisible().catch(() => false);
  if (readFromSheet) {
    await sheetOpen.click();
    await page.locator('[data-testid="log-sheet"] [data-testid="log-type-badge"]').first().waitFor({ state: 'visible' });
  }
  const badgeLabels = await page.locator('[data-testid="log-type-badge"]').allTextContents();
  if (readFromSheet) {
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="log-sheet"]').waitFor({ state: 'detached' });
  }
  ensure(badgeLabels.length > 0, 'Field log should expose at least one readable type badge');
  ensure(
    badgeLabels.every((label) => !['COMBAT', 'CRIT', 'AI', 'SYS', 'GAIN', 'EVENT', 'WARN', 'ERROR', 'LEGEND'].includes(label.trim())),
    `Field log exposed a mechanical English badge: ${badgeLabels.join(', ')}`
  );
  await writeStateArtifact('02-status-command', state, page);
}

async function verifyMobileFirstFold(page) {
  if (!isMobile) return;

  const townStage = page.locator('[data-testid="town-stage"]');
  const statusBar = page.locator('[data-testid="persistent-status-bar"]');
  const archiveOpenButton = page.locator('[data-testid="mobile-console-open-archive"]');
  const statusCharacterChip = page.locator('[data-testid="status-character-chip"]');
  const statusPlayerSummary = page.locator('[data-testid="status-player-summary"]');
  const statusLocation = page.locator('[data-testid="status-location"]');
  const statusMetrics = page.locator('[data-testid="status-metrics"]');
  const townPrimary = page.locator('[data-testid="control-town-primary"]');
  const townFacilities = page.locator(TOWN_FACILITY_ENTRY);
  const moveButton = page.locator('[data-testid="control-move"]');

  await townStage.waitFor({ state: 'visible', timeout: 10000 });
  await statusBar.waitFor({ state: 'visible', timeout: 10000 });
  await archiveOpenButton.waitFor({ state: 'visible', timeout: 10000 });
  await statusCharacterChip.waitFor({ state: 'visible', timeout: 10000 });
  await statusPlayerSummary.waitFor({ state: 'visible', timeout: 10000 });
  await statusLocation.waitFor({ state: 'visible', timeout: 10000 });
  await statusMetrics.waitFor({ state: 'visible', timeout: 10000 });
  await townPrimary.waitFor({ state: 'visible', timeout: 10000 });
  await townFacilities.waitFor({ state: 'visible', timeout: 10000 });
  await moveButton.waitFor({ state: 'visible', timeout: 10000 });
  await verifyActionReachable(townPrimary.locator('button'), 'Town primary CTA', {
    minHitHeight: 48,
    minVisibleRatio: 0.85,
  });
  await verifyActionReachable(archiveOpenButton, 'Mobile archive open CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  ensure(
    !await page.locator('[data-testid="control-reset"]').first().isVisible().catch(() => false),
    'Mobile action bar should not render reset after menu consolidation'
  );

  const stageBox = await townStage.boundingBox();
  ensure(stageBox && stageBox.height >= 240, 'Mobile town stage did not retain the expanded first-fold height');
  const statusText = await statusBar.innerText();
  ensure(['모바일검증', '모험가', '레벨 1', '시작의 마을', '생명', '기력', '경험', '골드'].every((label) => statusText.includes(label)), 'Mobile status bar should expose one readable player summary');
  ensure(!/장비 조화|전설 각인|⚔\s*\d+\/\d+|✦\s*\d+/.test(statusText), 'Mobile status should keep equipment detail in the equipment console');
  ensure(!/\b(?:HP|NRG|EXP|CR)\b|Target Lock/.test(statusText), 'Mobile status bar should not expose mechanical English metric labels');

  await waitForVisualAssets(page);
  const statusLayout = await statusBar.evaluate((node) => {
    const avatar = node.querySelector('[data-testid="status-character-chip"] img');
    const metricLabels = [...node.querySelectorAll('[data-testid="status-metric-label"]')];
    const metricValues = [...node.querySelectorAll('[data-testid="status-metric-value"]')];
    return {
      clientWidth: node.clientWidth,
      scrollWidth: node.scrollWidth,
      avatarReady: avatar instanceof HTMLImageElement && avatar.complete && avatar.naturalWidth > 0,
      labelSizes: metricLabels.map((label) => Number.parseFloat(getComputedStyle(label).fontSize)),
      valueSizes: metricValues.map((value) => Number.parseFloat(getComputedStyle(value).fontSize)),
    };
  });
  ensure(statusLayout.scrollWidth <= statusLayout.clientWidth + 1, `Mobile status bar should not overflow horizontally: ${JSON.stringify(statusLayout)}`);
  ensure(statusLayout.avatarReady, 'Mobile status avatar should finish loading before visual evidence');
  ensure(statusLayout.labelSizes.length === 3 && statusLayout.labelSizes.every((size) => size >= 10), `Mobile status labels should be at least 10px: ${JSON.stringify(statusLayout.labelSizes)}`);
  ensure(statusLayout.valueSizes.length === 3 && statusLayout.valueSizes.every((size) => size >= 11), `Mobile status values should be at least 11px: ${JSON.stringify(statusLayout.valueSizes)}`);
}

// 마을 무대가 보이면 시설은 무대 위의 배지이고, 접힌 칸 · 데스크톱에서는 조작판의 접히는 묶음이다(둘 중 하나만 있다)
const TOWN_FACILITY_ENTRY = '[data-testid="town-stage-facilities"]:not(:empty), [data-testid="control-town-facilities"]';

async function openTownFacilities(page) {
  const facilities = page.locator(TOWN_FACILITY_ENTRY);
  await facilities.waitFor({ state: 'visible', timeout: 10000 });
  if (await facilities.getAttribute('data-testid') !== 'control-town-facilities') return;
  if (await facilities.getAttribute('open') === null) {
    await facilities.locator('summary').click();
  }
  await page.waitForFunction(() => document.querySelector('[data-testid="control-town-facilities"]')?.hasAttribute('open'));
}

async function verifyMobileArchiveConsole(page) {
  if (!isMobile) return;

  const statusCharacterChip = page.locator('[data-testid="status-character-chip"]');
  const archiveOpenButton = page.locator('[data-testid="mobile-console-open-archive"]');
  const archiveConsole = page.locator('[data-testid="mobile-archive-console"]');
  const archiveReturnButton = page.locator('[data-testid="mobile-console-return-log"]');
  const equipmentPreview = page.locator('[data-testid="equipment-character-preview"]');

  await statusCharacterChip.click();
  await archiveConsole.waitFor({ state: 'visible', timeout: 10000 });
  await equipmentPreview.waitFor({ state: 'visible', timeout: 5000 });
  await verifyActionReachable(archiveReturnButton, 'Mobile archive return CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await archiveReturnButton.click();
  await page.locator('[data-testid="terminal-panel"]').waitFor({ state: 'attached', timeout: 10000 });

  await archiveOpenButton.click();
  await archiveConsole.waitFor({ state: 'visible', timeout: 10000 });
  const archiveLayout = await archiveConsole.evaluate((node) => {
    const consoleRect = node.getBoundingClientRect();
    const rail = node.querySelector('[data-testid="archive-tab-rail"]');
    const content = node.querySelector('[data-testid="mobile-archive-console-content"]');
    const railRect = rail?.getBoundingClientRect();
    const contentRect = content?.getBoundingClientRect();
    const tabHeights = Array.from(rail?.querySelectorAll('button') || []).map((button) => button.getBoundingClientRect().height);
    return {
      contentOffset: contentRect ? contentRect.top - consoleRect.top : null,
      contentHeight: contentRect?.height || 0,
      railHeight: railRect?.height || 0,
      tabCount: tabHeights.length,
      tabHeights,
      duplicateTownActions: node.querySelectorAll('[data-testid^="menu-town-"]').length,
      resetActions: node.querySelectorAll('[data-testid="menu-reset"]').length,
    };
  });
  ensure(archiveLayout.tabCount === 11, `Archive rail should expose all 11 records in one row: ${JSON.stringify(archiveLayout)}`);
  ensure(archiveLayout.tabHeights.every((height) => height >= 44), `Archive tabs should keep 44px touch targets: ${JSON.stringify(archiveLayout.tabHeights)}`);
  ensure(archiveLayout.contentOffset != null && archiveLayout.contentOffset <= 150, `Selected archive content should begin near the top of the console: ${JSON.stringify(archiveLayout)}`);
  ensure(archiveLayout.contentHeight >= 240, `Selected archive content should receive useful first-viewport height: ${JSON.stringify(archiveLayout)}`);
  ensure(archiveLayout.duplicateTownActions === 0, 'Archive should not duplicate town actions from the field action surface');
  ensure(archiveLayout.resetActions === 0, 'Progress reset should stay inside the settings record');
  const initialPageWidth = await page.evaluate(() => ({
    scrollX: window.scrollX,
    viewportWidth: window.innerWidth,
    pageWidth: document.documentElement.scrollWidth,
  }));
  ensure(initialPageWidth.scrollX === 0, `Archive tab rail should not move the page horizontally: ${JSON.stringify(initialPageWidth)}`);
  ensure(initialPageWidth.pageWidth <= initialPageWidth.viewportWidth, `Archive should not create page-level horizontal overflow: ${JSON.stringify(initialPageWidth)}`);

  await page.locator('[data-testid="archive-tab-equipment"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="archive-tab-stats"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="archive-tab-equipment"]').click();
  await page.locator('[data-testid="equipment-detail-toggle"]').waitFor({ state: 'visible', timeout: 5000 });
  ensure(
    await page.locator('[data-testid="equipment-panel"]').getAttribute('data-equipment-view') === 'summary',
    'Early equipment panel should begin with the summary decision surface'
  );
  const equipmentSurfaceText = await page.locator('[data-testid="equipment-panel"]').innerText();
  ensure(equipmentSurfaceText.includes('공격력') && equipmentSurfaceText.includes('방어력'), 'Equipment summary should use readable Korean stat labels');
  ensure(!/\b(?:ATK|DEF|HP|MP|CRIT)\b/.test(equipmentSurfaceText), 'Equipment panel should not expose legacy stat abbreviations');
  await page.locator('[data-testid="equipment-detail-toggle"]').click();
  await page.locator('[data-testid="equipment-slot-weapon"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="equipment-slot-armor"]').waitFor({ state: 'visible', timeout: 5000 });
  const weaponSlot = page.locator('[data-testid="equipment-slot-weapon"]');

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({ gold: 100, materialCount: 0, weaponEnhance: 0 }));
  await weaponSlot.getByText('골드 부족').waitFor({ state: 'visible', timeout: 5000 });
  const enhancePreviewButton = page.locator('[data-testid="equipment-enhance-weapon"]');
  ensure(!await enhancePreviewButton.isDisabled(), 'Enhancement preview should stay available when gold is insufficient');
  await enhancePreviewButton.click();
  await page.locator('[data-testid="enhance-decision-card"]').getByText('골드 부족').waitFor({ state: 'visible', timeout: 5000 });
  ensure(await page.locator('[data-testid="enhance-decision-confirm"]').isDisabled(), 'Enhancement execution should stay blocked when gold is insufficient');
  await page.locator('[data-testid="enhance-decision-cancel"]').click();

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({ gold: 500, materialCount: 0, weaponEnhance: 0 }));
  await weaponSlot.getByText('재료 부족').waitFor({ state: 'visible', timeout: 5000 });
  ensure(!await enhancePreviewButton.isDisabled(), 'Enhancement preview should stay available when material is insufficient');
  await enhancePreviewButton.click();
  await page.locator('[data-testid="enhance-decision-card"]').getByText('재료 부족').waitFor({ state: 'visible', timeout: 5000 });
  ensure(await page.locator('[data-testid="enhance-decision-confirm"]').isDisabled(), 'Enhancement execution should stay blocked when material is insufficient');
  await page.locator('[data-testid="enhance-decision-cancel"]').click();

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.seedEnhanceScenario?.({ gold: 500, materialCount: 1, weaponEnhance: 0 }));
  await weaponSlot.getByText('강화 가능').waitFor({ state: 'visible', timeout: 5000 });
  ensure(!await enhancePreviewButton.isDisabled(), 'Enhancement preview should stay available when requirements are met');

  await page.locator('[data-testid="archive-tab-inventory"]').click();
  await page.locator('[data-testid="mobile-archive-console-content"]').waitFor({ state: 'visible', timeout: 5000 });
  const returnText = await page.locator('[data-testid="mobile-console-return-log"]').textContent();
  ensure(String(returnText || '').includes('닫기'), 'Mobile menu close affordance should use 닫기 label');

  const avatarPresets = [
    { id: 'paladin-plate', job: '팔라딘' },
    { id: 'archmage-robe', job: '아크메이지' },
    { id: 'shadow-lord-leather', job: '그림자 주군' },
    { id: 'ranger-coat', job: '레인저' },
    { id: 'berserker-plate', job: '버서커' },
    { id: 'adventurer-straw-hat', job: '모험가' },
    { id: 'adventurer-travel-tunic', job: '모험가' },
  ];

  const avatarStates = {};

  for (const preset of avatarPresets) {
    const seeded = await page.evaluate((value) => window.__AETHERIA_TEST_API__?.seedAvatarScenario?.(value), preset.id);
    ensure(seeded, `Avatar preset ${preset.id} could not be injected`);
    const avatarState = await waitForState(
      page,
      (nextState) => nextState.player?.job === preset.job
        && nextState.sideTab === 'equipment'
        && nextState.player.hp <= nextState.player.maxHp
        && nextState.player.mp <= nextState.player.maxMp,
      `${preset.id} avatar scenario to load`
    );
    ensure(
      avatarState.player.hp <= avatarState.player.maxHp && avatarState.player.mp <= avatarState.player.maxMp,
      `${preset.id} avatar scenario should keep current health and energy within their maximums`
    );
    if (!await archiveConsole.isVisible().catch(() => false)) {
      const reopenedWith = await page.evaluate(() => {
        const chip = document.querySelector('[data-testid="status-character-chip"]');
        if (chip instanceof HTMLElement) {
          chip.click();
          return 'status-character-chip';
        }
        const archiveButton = document.querySelector('[data-testid="mobile-console-open-archive"]');
        if (archiveButton instanceof HTMLElement) {
          archiveButton.click();
          return 'mobile-console-open-archive';
        }
        return null;
      });
      ensure(reopenedWith, `Avatar preset ${preset.id} could not reopen the archive console`);
    }
    await archiveConsole.waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="equipment-character-preview"]').waitFor({ state: 'visible', timeout: 5000 });
    const statusAvatar = page.locator('[data-testid="status-character-chip"]');
    const enhanceBadge = statusAvatar.locator('[data-testid="avatar-enhance-badge"]');
    await enhanceBadge.waitFor({ state: 'visible', timeout: 5000 });
    ensure(/^강화 \+\d+$/.test((await enhanceBadge.innerText()).trim()), `${preset.id} avatar enhancement should name the upgraded gear signal`);
    const [statusAvatarBox, enhanceBadgeBox] = await Promise.all([statusAvatar.boundingBox(), enhanceBadge.boundingBox()]);
    ensure(
      statusAvatarBox && enhanceBadgeBox
        && enhanceBadgeBox.x >= statusAvatarBox.x
        && enhanceBadgeBox.x + enhanceBadgeBox.width <= statusAvatarBox.x + statusAvatarBox.width,
      `${preset.id} avatar enhancement label should stay inside the avatar frame`
    );
    const avatarMeta = await page.locator('[data-testid="equipment-character-preview"]').evaluate((node) => ({
      weapon: node.getAttribute('data-avatar-weapon'),
      offhand: node.getAttribute('data-avatar-offhand'),
      armor: node.getAttribute('data-avatar-armor'),
      headgear: node.getAttribute('data-avatar-headgear'),
    }));
    avatarStates[preset.id] = avatarMeta;
    await writeStateArtifact(`02b-avatar-${preset.id}`, avatarState, page);
  }

  ensure(
    avatarStates['adventurer-straw-hat']?.headgear === 'straw-hat',
    'Adventurer straw-hat scenario did not expose straw-hat avatar state'
  );
  ensure(
    avatarStates['adventurer-travel-tunic']?.headgear === 'none',
    'Adventurer travel-tunic scenario should not expose a headgear state'
  );
  ensure(
    avatarStates['adventurer-straw-hat']?.armor !== avatarStates['adventurer-travel-tunic']?.armor
      || avatarStates['adventurer-straw-hat']?.weapon !== avatarStates['adventurer-travel-tunic']?.weapon
      || avatarStates['adventurer-straw-hat']?.offhand !== avatarStates['adventurer-travel-tunic']?.offhand,
    'Avatar state attributes did not change between same-job equipment presets'
  );

  await page.locator('[data-testid="archive-tab-system"]').click();
  await page.locator('[data-testid="system-reset-section"]').waitFor({ state: 'visible', timeout: 5000 });
  await verifyActionReachable(page.locator('[data-testid="menu-reset"]'), 'Settings reset CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await page.locator('[data-testid="menu-reset"]').click();
  await page.locator('[data-testid="menu-reset-confirm"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="menu-reset-cancel"]').waitFor({ state: 'visible', timeout: 5000 });
  await verifyActionReachable(page.locator('[data-testid="menu-reset-confirm"]'), 'Town reset confirm CTA', {
    allowDisabled: true,
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await verifyActionReachable(page.locator('[data-testid="menu-reset-cancel"]'), 'Town reset cancel CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await page.locator('[data-testid="menu-reset-cancel"]').click();
  await page.locator('[data-testid="archive-tab-equipment"]').click();
  await page.locator('[data-testid="equipment-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  await writeStateArtifact('02-archive-console-open', await readState(page), page, {
    screenshotSelector: '[data-testid="mobile-archive-console"]',
    screenshotAnimations: 'disabled',
  });

  await archiveReturnButton.click();
  await page.locator('[data-testid="terminal-panel"]').waitFor({ state: 'attached', timeout: 10000 });
  await openTownFacilities(page);
  await verifyActionReachable(page.locator('[data-testid="control-class"]'), 'Town class CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await verifyActionReachable(page.locator('[data-testid="control-quests"]'), 'Town quest CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await verifyActionReachable(page.locator('[data-testid="control-craft"]'), 'Town craft CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
}

async function verifyShopFlow(page) {
  await openTownFacilities(page);
  const marketButton = page.locator('[data-testid="control-market"]');
  if (!await marketButton.count()) return;

  await marketButton.click();
  const openState = await waitForState(
    page,
    (nextState) => nextState.gameState === 'shop',
    'shop panel to open'
  );
  const shopSurfaceText = await page.locator('[data-testid="shop-panel"]').innerText();
  ensure(shopSurfaceText.includes('마을 상점') && shopSurfaceText.includes('골드'), 'Shop should expose the Korean commerce vocabulary');
  ensure(!/Broker Ledger|MARKET|Daily Deals|Weekly Special|\bCR\b/.test(shopSurfaceText), 'Shop should not expose legacy commerce labels');
  await writeStateArtifact('02a-shop-open', openState, page);

  if (isMobile) {
    const archiveOpenButton = page.locator('[data-testid="mobile-console-open-archive"]');
    const shopCards = page.locator('[data-testid="shop-buy-item"]');
    const inlineBuyButton = page.locator('[data-testid="shop-buy-inline"]').first();
    const anyItemIcons = page.locator('[data-item-icon-style]');
    const equipmentAssetIcons = page.locator('[data-item-icon-style="equipment-asset"]');

    ensure(!await archiveOpenButton.isVisible(), 'Archive console trigger should hide while the mobile shop overlay is open');
    ensure(await page.locator('[data-testid="shop-close-footer"]').count() === 0, 'Mobile shop should not render the desktop footer close control');
    ensure(await shopCards.count() > 0, 'Mobile shop did not render compact buy cards');
    ensure(await anyItemIcons.count() > 0, 'Mobile shop did not render any item icon cards');
    ensure(await equipmentAssetIcons.count() > 0, 'Mobile shop should render standalone equipment asset illustrations for gear items');

    await inlineBuyButton.waitFor({ state: 'visible', timeout: 5000 });
    await verifyActionReachable(inlineBuyButton, 'Shop first inline buy CTA', {
      allowDisabled: true,
      minHitHeight: 34,
      minVisibleRatio: 0.85,
    });
  }

  const closeButton = page.locator('[data-testid="shop-close"]');
  await verifyActionReachable(closeButton, 'Shop close CTA', {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });
  await closeButton.click();
  await waitForState(
    page,
    (nextState) => nextState.gameState === 'idle',
    'shop panel to close'
  );
  if (isMobile) {
    await page.locator('[data-testid="mobile-console-open-archive"]').waitFor({ state: 'visible', timeout: 10000 });
  }
}

async function verifyMobileFocusPanelFlow(page, {
  trigger,
  openPredicate,
  openDescription,
  artifactName,
  closeTestId = null,
  decisionSelector = null,
  primarySelector = null,
  allowDisabledPrimary = false,
  readabilitySelector = null,
  requiredText = [],
  forbiddenPattern = null,
  artifactScreenshotSelector = undefined,
  screenshotFullPage = true,
  closePredicate = (nextState) => nextState.gameState === 'idle',
}) {
  const archiveOpenButton = page.locator('[data-testid="mobile-console-open-archive"]');
  const backButton = closeTestId
    ? page.locator(`[data-testid="${closeTestId}"]`).first()
    : page.getByRole('button', { name: /뒤로/i }).first();

  await trigger();
  const openState = await waitForState(page, openPredicate, openDescription);

  await backButton.waitFor({ state: 'visible', timeout: 5000 });
  ensure(!await archiveOpenButton.isVisible(), `${artifactName} should hide archive console trigger while open`);
  if (readabilitySelector) {
    await verifySurfaceLanguage(page, {
      selector: readabilitySelector,
      requiredText,
      forbiddenPattern,
      label: artifactName,
    });
  }
  const screenshotSelector = artifactScreenshotSelector === undefined
    ? readabilitySelector
    : artifactScreenshotSelector;
  await writeStateArtifact(artifactName, openState, page, { screenshotSelector, screenshotFullPage });
  if (decisionSelector) {
    await verifyActionReachable(page.locator(decisionSelector).first(), `${artifactName} first-scan decision area`, {
      allowDisabled: true,
      minHitHeight: 32,
      minVisibleRatio: 0.35,
    });
  }
  if (primarySelector) {
    await verifyActionReachable(page.locator(primarySelector).first(), `${artifactName} primary CTA`, {
      allowDisabled: allowDisabledPrimary,
      minHitHeight: 44,
      minVisibleRatio: 0.45,
    });
  }
  await verifyActionReachable(backButton, `${artifactName} close CTA`, {
    minHitHeight: 44,
    minVisibleRatio: 0.85,
  });

  await backButton.click();
  await waitForState(page, closePredicate, `${artifactName} to close`);
  const returnToLogButton = page.locator('[data-testid="mobile-console-return-log"]');
  if (await returnToLogButton.isVisible().catch(() => false)) {
    await returnToLogButton.click();
  }
  await archiveOpenButton.waitFor({ state: 'visible', timeout: 10000 });
}

async function verifySurfaceLanguage(page, {
  selector,
  requiredText = [],
  forbiddenPattern = null,
  label,
}) {
  const surface = page.locator(selector).first();
  await surface.waitFor({ state: 'visible', timeout: 8000 });
  const surfaceText = await surface.innerText();
  for (const expected of requiredText) {
    ensure(surfaceText.includes(expected), `${label} should include player-facing text: ${expected}`);
  }
  if (forbiddenPattern) {
    ensure(!forbiddenPattern.test(surfaceText), `${label} should not include legacy text: ${forbiddenPattern}`);
  }
}

async function verifyMobileFocusPanels(page) {
  if (!isMobile) return;

  const openTownAction = async (testId) => {
    await openTownFacilities(page);
    const action = page.locator(`[data-testid="${testId}"]`);
    await action.waitFor({ state: 'visible', timeout: 10000 });
    await action.click();
  };

  await verifyMobileFocusPanelFlow(page, {
    trigger: async () => {
      await openTownAction('control-class');
    },
    openPredicate: (nextState) => nextState.gameState === 'job_change',
    openDescription: 'job change panel to open',
    artifactName: '02b-class-open',
    closeTestId: 'job-change-close',
    decisionSelector: '[data-testid="job-change-option"]',
    primarySelector: '[data-testid="job-change-confirm"]',
    readabilitySelector: '[data-testid="job-change-panel"]',
    requiredText: ['전직 선택', '현재 직업', '다음 성장', '대표 기술', '다음 계보'],
    forbiddenPattern: /Class Circuit|Class Advancement|Current Class|skills|MAXIMUM POTENTIAL|INV/,
  });

  await verifyMobileFocusPanelFlow(page, {
    trigger: async () => {
      await openTownAction('control-quests');
    },
    openPredicate: (nextState) => nextState.gameState === 'quest_board',
    openDescription: 'quest board panel to open',
    artifactName: '02c-quest-board-open',
    closeTestId: 'quest-board-close',
    decisionSelector: '[data-testid="quest-decision-row"]',
    primarySelector: '[data-testid="quest-board-start-operation"]',
    readabilitySelector: '[data-testid="quest-board-panel"]',
    requiredText: ['임무 선택', '추천 임무', '목적지', '위험', '보상', '수락'],
    forbiddenPattern: /MISSION|OPERATION|SCOUT|ROUTE|RISK|PAYOFF|RETURN|Lv\./,
  });

  await verifyMobileFocusPanelFlow(page, {
    trigger: async () => {
      await openTownAction('control-craft');
    },
    openPredicate: (nextState) => nextState.gameState === 'crafting',
    openDescription: 'crafting panel to open',
    artifactName: '02d-craft-open',
    closeTestId: 'crafting-close',
    decisionSelector: '[data-testid="crafting-recipe-action"]',
    primarySelector: '[data-testid="crafting-recipe-action"]',
    allowDisabledPrimary: true,
    readabilitySelector: '[data-testid="crafting-panel"]',
    requiredText: ['장비 제작소', '제작', '합성', '가방'],
    forbiddenPattern: /FORGE|CRAFT|SYNTH|LOCKED|INV/,
  });

  await verifyMobileFocusPanelFlow(page, {
    trigger: async () => {
      await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectEvent?.());
    },
    openPredicate: (nextState) => nextState.gameState === 'event' && Boolean(nextState.currentEvent),
    openDescription: 'event panel to open',
    artifactName: '02e-event-open',
    closeTestId: 'event-close',
    decisionSelector: '[data-testid="event-panel"]',
    primarySelector: '[data-testid="event-choice-0"], [data-testid="event-dismiss"]',
    closePredicate: (nextState) => nextState.gameState === 'idle' && !nextState.currentEvent,
    readabilitySelector: '[data-testid="event-panel"]',
    requiredText: [
      '뜻밖의 조우',
      '봉인을 조사한다',
      '보상 가능',
      '회복 가능',
    ],
    forbiddenPattern: /탐험 중 마주친 일|지금 상황|예상 결과|선택 \d|Decision Window|\bEVENT\b|\bPROMPT\b|\bCHOICE\b|\bCOMMIT\b|TEST EVENT|\d+G\b|\bEXP\b|\bHP\b|\bMP\b/,
    artifactScreenshotSelector: null,
    screenshotFullPage: false,
  });
}

async function moveToForest(page) {
  if (isMobile) {
    await sendGameCommand(page, 'move 고요한 숲');
  } else {
    await sendTerminalCommand(page, 'move 고요한 숲');
  }
  const state = await waitForState(
    page,
    (nextState) => nextState.player?.loc === '고요한 숲',
    'arrival at 고요한 숲'
  );
  const arrivalRecord = state.logTail?.map((entry) => entry.text).join(' ') || '';
  const hasNaturalArrival = [
    '고요한 숲에 도착했습니다',
    '고요한 숲에 처음 발을 들였습니다',
  ].some((text) => arrivalRecord.includes(text));
  ensure(
    hasNaturalArrival && ['처음 발견한 지역은 고요한 숲입니다', '골드 100 · 경험 25']
      .every((text) => arrivalRecord.includes(text)),
    `First arrival record did not read naturally: ${arrivalRecord}`
  );
  ensure(
    !/(?:고요한 숲로|\+\d+G|EXP|🗺️|⚠️|📖)/.test(arrivalRecord),
    `First arrival record retained mechanical copy: ${arrivalRecord}`
  );
  await scrollToTop(page);
  await writeStateArtifact('03-arrived-forest', state, page);
  return state;
}

async function resolveRelic(page, observations) {
  const firstRelic = page.locator('[data-testid="relic-choice-0"]');
  if (await firstRelic.count()) {
    observations.relic = true;
    await firstRelic.click();
    await waitForState(page, (state) => !state.pendingRelics, 'relic overlay to close');
  }
}

async function resolveEvent(page, observations) {
  observations.event = true;
  await sendGameCommand(page, '1');
  await settleAfterCommand(page);
}

/**
 * 2026-09 D3: 실제 승리 후에는 전투 결과 카드(PostCombatCard)가 하단 고정 오버레이로 열린다.
 * 다음 조작(탐험 버튼, 탭, 상점 CTA)을 가리지 않도록 카드가 있으면 실제 CTA로 닫는다
 * (장식 shell 대신 CTA 기준 — lessons R8). 주 행동 버튼은 추천에 따라 인벤토리를 열 수 있고,
 * 2026-10 (감사 UX-10)부터 '계속 탐험'은 탐험을 바로 부르므로 '닫기'를 먼저 누른다.
 */
async function dismissPostCombatCardIfPresent(page) {
  const card = page.locator('[data-testid="post-combat-card"]');
  if (!(await card.count())) return false;

  for (const testId of ['post-combat-close', 'post-combat-continue']) {
    const cta = page.locator(`[data-testid="${testId}"]`);
    if (!(await cta.count())) continue;
    await cta.click();
    await waitForState(page, (state) => !state.postCombatResult, 'post-combat card to close');
    logSmoke(`post-combat card dismissed via ${testId}`);
    return true;
  }
  throw new Error('Post-combat card is open without a reachable dismissal CTA');
}

async function resolveCombat(page, observations) {
  observations.combat = true;
  for (let turn = 0; turn < 18; turn += 1) {
    const state = await readState(page);
    if (isRunOver(state)) {
      await restartFromRunOver(page, '05-run-over');
      return;
    }
    if (state.gameState !== 'combat') return;

    await sendGameCommand(page, 'attack');
    await delay(900);
  }

  const finalState = await readState(page);
  if (finalState.gameState === 'combat') {
    throw new Error('Combat did not resolve within the expected turn budget');
  }
}

function hasVictorySignal(state) {
  return state.logTail?.some((entry) => (
    typeof entry.text === 'string'
    && (
      entry.text.includes('승리했습니다.')
      || entry.text.includes('전투 정리:')
    )
  ));
}

function verifyRewardRecordLanguage(state) {
  const record = state.logTail?.map((entry) => entry.text).join(' ') || '';
  ensure(
    !/(?:승리! EXP|Gold \+|레거시 에센스|칭호 획득:|Lv\.|ATK|HP|MP|🏆)/.test(record),
    `Reward record exposed mechanical labels: ${record}`
  );
}

async function driveExploreLoop(page, { requireEvent = true } = {}) {
  const observations = {
    event: false,
    relic: false,
    combat: false,
    victory: false,
    syntheticEvent: false,
    postCombatCard: false,
  };

  for (let attempt = 0; attempt < 60; attempt += 1) {
    await sendGameCommand(page, 'explore');
    await settleAfterCommand(page, 18000);

    let state = await readState(page);
    // Debug logging removed after smoke fix
    if (isRunOver(state)) {
      state = await restartFromRunOver(page, `04-run-over-${attempt + 1}`);
      continue;
    }

    if (state.pendingRelics?.length) {
      await resolveRelic(page, observations);
      state = await readState(page);
    }

    if (state.gameState === 'event' && state.currentEvent) {
      await writeStateArtifact(`04-event-${attempt + 1}`, state, page);
      await resolveEvent(page, observations);
      state = await readState(page);
    }

    if (state.gameState === 'combat' && state.enemy) {
      await verifyCombatEnemyStage(page);
      await writeStateArtifact(`05-combat-${attempt + 1}`, state, page);
      await resolveCombat(page, observations);
      state = await waitForState(
        page,
        (nextState) =>
          isRunOver(nextState) ||
          (nextState.gameState !== 'combat' && !nextState.enemy && !nextState.isAiThinking) ||
          hasVictorySignal(nextState),
        'combat resolution to settle'
      );
      if (isRunOver(state)) {
        state = await restartFromRunOver(page, `06-run-over-${attempt + 1}`);
        continue;
      }
      if (!state.enemy && state.mode === 'game' && state.gameState !== 'combat') {
        observations.victory = true;
      }
    }

    if (hasVictorySignal(state)) {
      observations.victory = true;
    }

    // 실제 승리 카드는 다음 탐험/탭 조작 전에 닫는다.
    if (await dismissPostCombatCardIfPresent(page)) {
      observations.postCombatCard = true;
      state = await readState(page);
    }

    if (observations.combat && observations.victory && !requireEvent) {
      verifyRewardRecordLanguage(state);
      await writeStateArtifact('07-core-loop-complete', state, page);
      return observations;
    }

    if (observations.combat && observations.victory && !observations.event) {
      await page.evaluate(() => window.__AETHERIA_TEST_API__?.injectEvent?.());
      const forcedEventState = await waitForState(
        page,
        (nextState) => nextState.gameState === 'event' && Boolean(nextState.currentEvent),
        'synthetic event injection'
      );
      observations.syntheticEvent = true;
      await writeStateArtifact('06-forced-event', forcedEventState, page);
      await resolveEvent(page, observations);
      const completedState = await readState(page);
      verifyRewardRecordLanguage(completedState);
      await writeStateArtifact('07-core-loop-complete', completedState, page);
      return observations;
    }

    if (observations.event && observations.combat && observations.victory) {
      verifyRewardRecordLanguage(state);
      await writeStateArtifact('07-core-loop-complete', state, page);
      return observations;
    }
  }

  throw new Error(`Core loop smoke did not observe all required states: ${JSON.stringify(observations)}`);
}

async function verifyTossFirstFiveReturnAndRestore(page) {
  const beforeReturn = await readState(page);
  ensure(beforeReturn.player?.activeExpeditionId, 'Toss first-five run did not retain an active expedition');

  await sendGameCommand(page, 'move 시작의 마을');
  const returned = await waitForState(
    page,
    (state) => state.player?.loc === '시작의 마을'
      && !state.player?.activeExpeditionId
      && Boolean(state.player?.lastExpeditionSummaryId),
    'safe expedition return with summary',
    15000,
  );
  const expected = {
    name: returned.player.name,
    location: returned.player.loc,
    summaryId: returned.player.lastExpeditionSummaryId,
  };
  const productionSnapshotBefore = await page.evaluate(() => ({
    legacy: localStorage.getItem('aetheria.game.snapshot.v1'),
    primary: localStorage.getItem('aetheria.game.snapshot.v2.primary'),
    staged: localStorage.getItem('aetheria.game.snapshot.v2.staged'),
  }));
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(({ summaryId }) => {
    const raw = localStorage.getItem('aetheria.device-qa.toss-first-five.snapshot.v1');
    if (!raw) return false;
    try {
      return JSON.parse(raw)?.player?.lastExpeditionSummary?.id === summaryId;
    } catch {
      return false;
    }
  }, { summaryId: expected.summaryId }, { timeout: 10000 });
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const productionSnapshotAfter = await page.evaluate(() => ({
    legacy: localStorage.getItem('aetheria.game.snapshot.v1'),
    primary: localStorage.getItem('aetheria.game.snapshot.v2.primary'),
    staged: localStorage.getItem('aetheria.game.snapshot.v2.staged'),
  }));
  ensure(
    JSON.stringify(productionSnapshotAfter) === JSON.stringify(productionSnapshotBefore),
    'Toss first-five rehearsal changed the production browser snapshot',
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.render_game_to_text === 'function', undefined, { timeout: 10000 });
  const restored = await waitForState(
    page,
    (state) => state.bootStage === 'ready'
      && state.player?.name === expected.name
      && state.player?.loc === expected.location
      && state.player?.lastExpeditionSummaryId === expected.summaryId,
    'restored Toss first-five snapshot',
    10000,
  );
  await page.locator('[data-testid="expedition-debrief-card"]').waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('[data-testid="expedition-debrief-primary-action"]').waitFor({ state: 'visible', timeout: 10000 });
  const surface = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="expedition-debrief-card"]');
    const primary = document.querySelector('[data-testid="expedition-debrief-primary-action"]');
    const modalBounds = modal?.getBoundingClientRect();
    const primaryBounds = primary?.getBoundingClientRect();
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      safeTop: getComputedStyle(document.documentElement).getPropertyValue('--aether-safe-area-top').trim(),
      safeBottom: getComputedStyle(document.documentElement).getPropertyValue('--aether-safe-area-bottom').trim(),
      modal: modalBounds ? {
        top: modalBounds.top,
        right: modalBounds.right,
        bottom: modalBounds.bottom,
        left: modalBounds.left,
      } : null,
      primary: primaryBounds ? { width: primaryBounds.width, height: primaryBounds.height } : null,
    };
  });
  ensure(surface.innerWidth === 390 && surface.innerHeight === 844, `Unexpected Toss rehearsal viewport: ${JSON.stringify(surface)}`);
  ensure(surface.scrollWidth <= surface.clientWidth, `Toss rehearsal overflowed horizontally: ${JSON.stringify(surface)}`);
  ensure(surface.safeTop === '47px' && surface.safeBottom === '34px', `Toss rehearsal safe area was not applied: ${JSON.stringify(surface)}`);
  ensure(
    surface.modal && surface.modal.top >= 0 && surface.modal.left >= 0
      && surface.modal.right <= surface.innerWidth && surface.modal.bottom <= surface.innerHeight,
    `Toss return modal crossed the viewport: ${JSON.stringify(surface)}`,
  );
  ensure(
    surface.primary && surface.primary.width >= 44 && surface.primary.height >= 44,
    `Toss return action missed the touch target: ${JSON.stringify(surface)}`,
  );
  await writeStateArtifact('08-safe-return-restored', restored, page, {
    screenshotFullPage: false,
  });
  logSmoke('restored Toss first-five snapshot');
}

async function verifyTabs(page) {
  const current = await readState(page);
  if (isRunOver(current)) {
    await restartFromRunOver(page, '08-tabs-run-over');
  }

  const archiveOpenButton = page.locator('[data-testid="mobile-console-open-archive"]');
  if (await archiveOpenButton.isVisible().catch(() => false)) {
    await archiveOpenButton.click();
  } else {
    const fieldMapButton = page.locator('[data-testid="control-map-open"]');
    await fieldMapButton.waitFor({ state: 'visible', timeout: 10000 });
    await fieldMapButton.click();
  }
  await page.locator('[data-testid="mobile-archive-console-content"]').waitFor({ state: 'visible', timeout: 10000 });

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('map'));
  const mapState = await waitForState(page, (state) => state.sideTab === 'map', 'map tab activation');
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="map-navigator"]',
    requiredText: ['세계 지도', '전체 경로', '레벨', '위험', '예상', '보상', '귀환'],
    forbiddenPattern: /불러오는 중|\bLv\.|\d+G\b|ATLAS|CURRENT POSITION|WORLD ROUTES/,
    label: 'map tab',
  });
  await page.locator('[data-testid="map-topology"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="map-current-location-card"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="map-primary-route"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="map-topology-route-1"]').waitFor({ state: 'visible', timeout: 8000 });
  const mapGeometry = await page.evaluate(() => {
    const readRect = (testId) => {
      const node = document.querySelector(`[data-testid="${testId}"]`);
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      return {
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
      };
    };
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      current: readRect('map-current-location-card'),
      primary: readRect('map-primary-route'),
      secondary: readRect('map-topology-route-1'),
    };
  });
  for (const [label, rect] of Object.entries({
    current: mapGeometry.current,
    primary: mapGeometry.primary,
    secondary: mapGeometry.secondary,
  })) {
    ensure(rect, `Map ${label} node should exist: ${JSON.stringify(mapGeometry)}`);
    ensure(rect.top >= 0 && rect.bottom <= mapGeometry.viewportHeight,
      `Map ${label} node should be inside first viewport: ${JSON.stringify(mapGeometry)}`);
    ensure(rect.left >= 0 && rect.right <= mapGeometry.viewportWidth,
      `Map ${label} node should not overflow horizontally: ${JSON.stringify(mapGeometry)}`);
  }
  await writeStateArtifact('08a-map-tab', mapState, page, {
    screenshotFullPage: false,
  });

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('skills'));
  const skillsState = await waitForState(page, (state) => state.sideTab === 'skills', 'skills tab activation');
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="skill-tree-preview"]',
    requiredText: ['기술 구성', '현재 기술', '기력', '기술 성장 선택', '선택 결과', '전직 계보', '다음 전직 기술 미리보기'],
    forbiddenPattern: /Skill Ledger|Current Loadout|Effect|Advancement Preview|Skill Branches|\bMP\b|\bLv\.|\d+G\b|x\d|\bBUFF\b|\bDEBUFF\b|\bESCAPE\b/,
    label: 'skills tab',
  });
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  await page.waitForTimeout(350);
  await writeStateArtifact('08c-skills-tab', skillsState, page, {
    screenshotFullPage: false,
  });
  const firstGrowthChoice = page.locator('[data-testid="skill-branch-choice-강타-B"]');
  await firstGrowthChoice.waitFor({ state: 'visible', timeout: 8000 });
  await firstGrowthChoice.click();
  ensure(await firstGrowthChoice.getAttribute('data-selected') === 'true', 'Skill growth preview should update before commit');
  const firstGrowthConfirm = page.locator('[data-testid="skill-growth-confirm-강타"]');
  await firstGrowthConfirm.waitFor({ state: 'visible', timeout: 8000 });
  await firstGrowthConfirm.click();
  await firstGrowthConfirm.waitFor({ state: 'hidden', timeout: 8000 });
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="skill-tree-preview"]',
    requiredText: ['성장 · 기절 배시'],
    forbiddenPattern: /분기 B|Skill Branches/,
    label: 'selected skill growth',
  });
  const selectedGrowthState = await readState(page);
  await writeStateArtifact('08d-skills-growth-selected', selectedGrowthState, page, {
    screenshotSelector: '[data-testid="mobile-archive-console"]',
  });

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('achievements'));
  const achievementState = await waitForState(page, (state) => state.sideTab === 'achievements', 'achievement tab activation');
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="achievement-panel"]',
    requiredText: ['업적', '다음 목표', '업적 여정', '전투', '탐험', '성장', '수집', '생존'],
    forbiddenPattern: /Achievement Ledger|Unlocked|Locked Records|Claimed|Reward|>claim</,
    label: 'achievement tab',
  });
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  const achievementLayout = await page.locator('[data-testid="achievement-panel"]').evaluate((root) => {
    const leaves = [...root.querySelectorAll('*')]
      .filter((node) => node.children.length === 0 && (node.textContent || '').trim());
    const fontSizes = leaves.map((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    const visibleButtonHeights = [...root.querySelectorAll('button')]
      .map((button) => button.getBoundingClientRect().height)
      .filter((height) => height > 0);
    const categoryButtons = [...root.querySelectorAll('[data-testid^="achievement-category-"]')];
    const bounds = root.getBoundingClientRect();
    return {
      panelHeight: Math.round(bounds.height),
      minFont: Math.min(...fontSizes),
      minButtonHeight: Math.min(...visibleButtonHeights),
      nextGoalCount: root.querySelectorAll('[data-testid^="achievement-next-goal-"]').length,
      journeyCount: root.querySelectorAll('[data-testid^="achievement-journey-"]').length,
      categoryCount: categoryButtons.length,
      categoriesInside: categoryButtons.every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
      }),
      openJourneyCount: root.querySelectorAll('details[open]').length,
    };
  });
  ensure(achievementLayout.panelHeight < 1800, `Achievement panel should group milestones instead of rendering all 73 rows: ${JSON.stringify(achievementLayout)}`);
  ensure(achievementLayout.minFont >= 11, `Achievement text should keep the mobile 11px floor: ${JSON.stringify(achievementLayout)}`);
  ensure(achievementLayout.minButtonHeight >= 44, `Achievement actions should keep 44px touch targets: ${JSON.stringify(achievementLayout)}`);
  ensure(achievementLayout.nextGoalCount === 3, `Achievement panel should expose three near-term goals: ${JSON.stringify(achievementLayout)}`);
  ensure(achievementLayout.journeyCount <= 5, `Achievement panel should expose only the selected journey category: ${JSON.stringify(achievementLayout)}`);
  ensure(achievementLayout.categoryCount === 5 && achievementLayout.categoriesInside, `All achievement categories should fit without horizontal hunting: ${JSON.stringify(achievementLayout)}`);
  ensure(achievementLayout.openJourneyCount === 0, `Achievement milestones should stay collapsed until requested: ${JSON.stringify(achievementLayout)}`);
  await writeStateArtifact('08e-achievements-tab', achievementState, page, {
    screenshotSelector: '[data-testid="mobile-archive-console"]',
    screenshotAnimations: 'disabled',
  });

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('pass'));
  const seasonState = await waitForState(page, (state) => state.sideTab === 'pass', 'season tab activation');
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="season-journey-panel"]',
    requiredText: ['시즌 여정', '다음 보상', '성장하는 방법', '전체 여정', '여정의 시작', '깊어지는 모험', '시즌의 완성'],
    forbiddenPattern: /SEASON PASS|PREMIUM|FREE|추후 업데이트 예정/,
    label: 'season journey tab',
  });
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  const seasonLayout = await page.locator('[data-testid="season-journey-panel"]').evaluate((root) => {
    const leaves = [...root.querySelectorAll('*')]
      .filter((node) => node.children.length === 0 && (node.textContent || '').trim());
    const fontSizes = leaves.map((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    const summaryHeights = [...root.querySelectorAll('summary')]
      .map((summary) => summary.getBoundingClientRect().height)
      .filter((height) => height > 0);
    return {
      panelHeight: Math.round(root.getBoundingClientRect().height),
      minFont: Math.min(...fontSizes),
      minSummaryHeight: Math.min(...summaryHeights),
      nextRewardCount: root.querySelectorAll('[data-testid^="season-next-reward-"]').length,
      chapterCount: root.querySelectorAll('[data-testid^="season-chapter-"]').length,
      activityCount: root.querySelectorAll('[data-testid="season-activity-sources"] > div:last-child > div').length,
      openChapterCount: root.querySelectorAll('details[open]').length,
      nestedScrollCount: root.querySelectorAll('.custom-scrollbar').length,
      horizontalOverflow: root.scrollWidth - root.clientWidth,
    };
  });
  ensure(seasonLayout.panelHeight < 1200, `Season journey should prioritize current and nearby rewards: ${JSON.stringify(seasonLayout)}`);
  ensure(seasonLayout.minFont >= 11, `Season journey text should keep the mobile 11px floor: ${JSON.stringify(seasonLayout)}`);
  ensure(seasonLayout.minSummaryHeight >= 44, `Season chapter disclosures should keep 44px touch targets: ${JSON.stringify(seasonLayout)}`);
  ensure(seasonLayout.nextRewardCount > 0 && seasonLayout.nextRewardCount <= 3, `Season journey should expose up to three nearby rewards: ${JSON.stringify(seasonLayout)}`);
  ensure(seasonLayout.chapterCount === 3 && seasonLayout.openChapterCount === 0, `Season rewards should stay in three collapsed chapters: ${JSON.stringify(seasonLayout)}`);
  ensure(seasonLayout.activityCount === 7, `Season journey should explain all seven normal-play XP sources: ${JSON.stringify(seasonLayout)}`);
  ensure(seasonLayout.nestedScrollCount === 0 && seasonLayout.horizontalOverflow <= 1, `Season journey should avoid nested or horizontal scrolling: ${JSON.stringify(seasonLayout)}`);
  await writeStateArtifact('08f-season-tab', seasonState, page, {
    screenshotSelector: '[data-testid="mobile-archive-console"]',
    screenshotAnimations: 'disabled',
  });

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('stats'));
  const statsState = await waitForState(page, (state) => state.sideTab === 'stats', 'stats tab activation');
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="stats-panel"]',
    requiredText: ['현재 성장', '다음 성장', '추천 임무', '총 처치', '보스 처치'],
    forbiddenPattern: /Statistics|TOTAL KILLS|DEATHS|K\/D RATIO|LEGACY ESSENCE/,
    label: 'stats tab',
  });
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  const statsLayout = await page.locator('[data-testid="stats-panel"]').evaluate((root) => {
    const leaves = [...root.querySelectorAll('*')]
      .filter((node) => node.children.length === 0 && (node.textContent || '').trim());
    const fontSizes = leaves.map((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    const summaryHeights = [...root.querySelectorAll('summary')]
      .map((summary) => summary.getBoundingClientRect().height)
      .filter((height) => height > 0);
    const bounds = root.getBoundingClientRect();
    return {
      panelHeight: Math.round(bounds.height),
      minFont: Math.min(...fontSizes),
      minSummaryHeight: Math.min(...summaryHeights),
      detailCount: root.querySelectorAll('details').length,
      openDetailCount: root.querySelectorAll('details[open]').length,
      nestedScrollCount: root.querySelectorAll('.custom-scrollbar').length,
      horizontalOverflow: root.scrollWidth - root.clientWidth,
    };
  });
  ensure(statsLayout.panelHeight < 900, `Stats panel should prioritize current growth over lifetime telemetry: ${JSON.stringify(statsLayout)}`);
  ensure(statsLayout.minFont >= 11, `Stats text should keep the mobile 11px floor: ${JSON.stringify(statsLayout)}`);
  ensure(statsLayout.minSummaryHeight >= 44, `Stats disclosure actions should keep 44px touch targets: ${JSON.stringify(statsLayout)}`);
  ensure(statsLayout.detailCount === 3 && statsLayout.openDetailCount === 0, `Stats details should stay collapsed until requested: ${JSON.stringify(statsLayout)}`);
  ensure(statsLayout.nestedScrollCount === 0 && statsLayout.horizontalOverflow <= 1, `Stats panel should avoid nested or horizontal scrolling: ${JSON.stringify(statsLayout)}`);
  await writeStateArtifact('08-stats-tab', statsState, page, {
    screenshotSelector: '[data-testid="mobile-archive-console"]',
    screenshotAnimations: 'allow',
  });

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('codex'));
  const codexState = await waitForState(page, (state) => state.sideTab === 'codex', 'codex tab activation');
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="codex-panel"]',
    requiredText: ['모험 도감', '다음 수집 목표', '장비', '몬스터', '제작법', '소재', '전설'],
    forbiddenPattern: /EQUIP|MONSTER|RECIPE|MATERIAL|LEGEND|WEAPONS|ARMORS|SHIELDS/,
    label: 'codex tab',
  });
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  const codexLayout = await page.locator('[data-testid="codex-panel"]').evaluate((root) => {
    const leaves = [...root.querySelectorAll('*')]
      .filter((node) => node.children.length === 0 && (node.textContent || '').trim());
    const fontSizes = leaves.map((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    const visibleButtonHeights = [...root.querySelectorAll('button')]
      .map((button) => button.getBoundingClientRect().height)
      .filter((height) => height > 0);
    const categoryButtons = [...root.querySelectorAll('[data-testid^="codex-tab-"]')];
    const bounds = root.getBoundingClientRect();
    return {
      panelHeight: Math.round(bounds.height),
      minFont: Math.min(...fontSizes),
      minButtonHeight: Math.min(...visibleButtonHeights),
      nextGoalCount: root.querySelectorAll('[data-testid^="codex-next-goal-"]').length,
      categoryCount: categoryButtons.length,
      categoriesInside: categoryButtons.every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
      }),
      openEquipmentTierCount: root.querySelectorAll('[data-testid^="codex-equipment-tier-"][open]').length,
      nestedScrollCount: root.querySelectorAll('.custom-scrollbar').length,
    };
  });
  ensure(codexLayout.panelHeight < 1500, `Codex should prioritize goals instead of rendering all 599 records: ${JSON.stringify(codexLayout)}`);
  ensure(codexLayout.minFont >= 11, `Codex text should keep the mobile 11px floor: ${JSON.stringify(codexLayout)}`);
  ensure(codexLayout.minButtonHeight >= 44, `Codex actions should keep 44px touch targets: ${JSON.stringify(codexLayout)}`);
  ensure(codexLayout.nextGoalCount === 3, `Codex should expose three near-term collection goals: ${JSON.stringify(codexLayout)}`);
  ensure(codexLayout.categoryCount === 5 && codexLayout.categoriesInside, `All codex categories should fit in one row: ${JSON.stringify(codexLayout)}`);
  ensure(codexLayout.openEquipmentTierCount === 0, `Codex equipment records should stay collapsed until requested: ${JSON.stringify(codexLayout)}`);
  ensure(codexLayout.nestedScrollCount === 0, `Codex should rely on the archive scroll instead of nested lists: ${JSON.stringify(codexLayout)}`);
  await writeStateArtifact('08b-codex-tab', codexState, page, {
    screenshotSelector: '[data-testid="mobile-archive-console"]',
    screenshotAnimations: 'disabled',
  });

  await page.locator('[data-testid="codex-tab-monster"]').click();
  await page.locator('[data-testid="codex-monster-research-goals"]').waitFor({ state: 'visible', timeout: 8000 });
  const monsterCodexLayout = await page.locator('[data-testid="codex-monsters"]').evaluate((root) => ({
    undiscoveredSummaryCount: root.querySelectorAll('[data-testid="codex-monster-undiscovered"]').length,
    renderedMonsterButtons: root.querySelectorAll('[data-testid^="codex-monster-detail-"] button').length,
    totalButtons: root.querySelectorAll('button').length,
  }));
  ensure(monsterCodexLayout.undiscoveredSummaryCount === 1, `Monster codex should summarize undiscovered records once: ${JSON.stringify(monsterCodexLayout)}`);
  ensure(monsterCodexLayout.totalButtons < 40, `Monster codex should not render the 254-record unknown wall: ${JSON.stringify(monsterCodexLayout)}`);

  await page.evaluate(() => window.__AETHERIA_TEST_API__?.setSideTab?.('system'));
  const systemState = await waitForState(page, (state) => state.sideTab === 'system', 'system tab activation');
  await verifySurfaceLanguage(page, {
    selector: '[data-testid="system-tab"]',
    requiredText: ['화면 선명도', '저장과 기기 점검'],
    forbiddenPattern: /QA READOUT|READABILITY|EXPORT|ADMIN CONTROLS/,
    label: 'system tab',
  });
  ensure(
    await page.locator('[data-testid="archive-tab-system"][data-active="true"]').isVisible(),
    'System tab should stay visible and selected in the archive rail'
  );
  const finalPageWidth = await page.evaluate(() => ({
    scrollX: window.scrollX,
    viewportWidth: window.innerWidth,
    pageWidth: document.documentElement.scrollWidth,
  }));
  ensure(finalPageWidth.scrollX === 0, `Archive tab changes should not move the page horizontally: ${JSON.stringify(finalPageWidth)}`);
  ensure(finalPageWidth.pageWidth <= finalPageWidth.viewportWidth, `Archive tab changes should not create page-level horizontal overflow: ${JSON.stringify(finalPageWidth)}`);
  await page.locator('[data-testid="mobile-archive-console-content"]').evaluate((node) => { node.scrollTop = 0; });
  await writeStateArtifact('09-system-tab', systemState, page, {
    screenshotSelector: '[data-testid="mobile-archive-console"]',
    screenshotAnimations: 'allow',
  });

  const state = await readState(page);
  await delay(500);
  await writeStateArtifact('10-tabs-verified', state, page, {
    screenshotAnimations: 'disabled',
    screenshotFullPage: false,
  });
}

async function main() {
  logSmoke('start');
  const navigationStartedAt = Date.now();
  const browser = await launchBrowser();
  let context;
  const errors = [];
  const consoleErrors = [];
  const responseFailures = [];
  const requestFailures = [];

  try {
    context = isMobile
      ? await browser.newContext({
          ...devices['iPhone 13'],
          ...(firstFiveOnly ? {
            viewport: { width: 390, height: 844 },
            screen: { width: 390, height: 844 },
          } : {}),
        })
      : await browser.newContext({
          viewport: desktopViewport,
        });

    const page = await context.newPage();
    if (firstFiveOnly) {
      await page.addInitScript(() => {
        const marker = 'aetheria.toss-first-five.rehearsal.initialized';
        if (!sessionStorage.getItem(marker)) {
          localStorage.removeItem('aetheria.device-qa.toss-first-five.snapshot.v1');
          localStorage.setItem('aetheria.game.snapshot.v1', 'first-five-production-legacy-sentinel');
          localStorage.setItem('aetheria.game.snapshot.v2.primary', 'first-five-production-primary-sentinel');
          localStorage.setItem('aetheria.game.snapshot.v2.staged', 'first-five-production-staged-sentinel');
          sessionStorage.setItem(marker, '1');
        }
        const applyInsets = () => {
          document.documentElement?.style.setProperty('--aether-safe-area-top', '47px');
          document.documentElement?.style.setProperty('--aether-safe-area-bottom', '34px');
        };
        applyInsets();
        document.addEventListener('DOMContentLoaded', applyInsets, { once: true });
      });
    }
    page.on('pageerror', (error) => {
      errors.push(error.stack || error.message || String(error));
    });
    page.on('console', (message) => {
      if (message.type() === 'error') {
        const text = message.text();
        if (text.startsWith('Failed to load resource:')) return;
        consoleErrors.push(text);
      }
    });
    page.on('response', (response) => {
      if (response.status() < 400) return;
      try {
        const url = new URL(response.url());
        if (url.origin !== targetOrigin) return;
        const pathname = url.pathname;
        if (ALLOWED_404_PATHS.has(pathname) && response.status() === 404) return;
        responseFailures.push(`${response.status()} ${pathname}`);
      } catch {
        responseFailures.push(`${response.status()} ${response.url()}`);
      }
    });
    page.on('requestfailed', (request) => {
      try {
        const url = new URL(request.url());
        if (url.origin !== targetOrigin) return;
        if (ALLOWED_404_PATHS.has(url.pathname)) return;
        requestFailures.push(`${request.failure()?.errorText || 'REQUEST_FAILED'} ${url.pathname}`);
      } catch {
        requestFailures.push(`${request.failure()?.errorText || 'REQUEST_FAILED'} ${request.url()}`);
      }
    });

    // cycle 65: preview 서버가 미기동이거나 다른 포트에 떠 있을 때 명확한 안내
    // 메시지를 제공한다. 기존에는 ERR_CONNECTION_REFUSED만 보여 디버깅이 느렸음.
    try {
      // 이 스모크는 옛 화면(기록 띠 · 조작판)의 이름표로 움직인다 — 넓은 지도 화면(2026-12, 기본 켬)이 서면 설정에서 끈다(`tests/e2e/classicScreen.ts`와 같은 방법)
      await page.addInitScript(() => {
        window.setInterval(() => {
          if (document.querySelector('[data-testid="world-shell"], [data-testid="desktop-world"], .ae-world-combat, .ae-hero-screen')) window.__AETHERIA_TEST_API__?.setWorldShellEnabled?.(false);
        }, 20);
      });
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    } catch (error) {
      const msg = error?.message || '';
      if (msg.includes('ERR_CONNECTION_REFUSED') || msg.includes('net::')) {
        throw new Error(
          `${msg}\n\n` +
          `[smoke] preview 서버에 연결할 수 없습니다 (${targetUrl}).\n` +
          `[smoke] 다음 중 하나를 먼저 실행하세요:\n` +
          `[smoke]   - npm run preview -- --port 4173 --host 127.0.0.1 (백그라운드)\n` +
          `[smoke]   - 또는 --url http://localhost:5173 같은 활성 dev/preview URL\n` +
          `[smoke]   - 또는 AETHERIA_SMOKE_URL 환경변수로 다른 포트 지정`
        );
      }
      throw error;
    }
    await page.waitForFunction(() => typeof window.render_game_to_text === 'function', undefined, { timeout: 25000 });
    await waitForState(page, (state) => state.bootStage === 'ready', 'boot stage ready', 25000);

    if (firstFiveOnly) {
      const firstScreenElapsed = Date.now() - navigationStartedAt;
      ensure(firstScreenElapsed <= 10000, `first screen exceeded 10 seconds: ${firstScreenElapsed}ms`);
      await page.locator('[data-testid="intro-start-button"]').waitFor({ state: 'visible', timeout: 10000 });
      const firstActionElapsed = Date.now() - navigationStartedAt;
      ensure(firstActionElapsed <= 10000, `first action exceeded 10 seconds: ${firstActionElapsed}ms`);
      logSmoke(`first screen ${firstScreenElapsed}ms; first action ${firstActionElapsed}ms`);
    }

    logSmoke('boot ready');
    await startNewRun(page, { expectFirstStoryMission: true });
    if (firstFiveOnly) {
      await verifyMobileFirstFold(page);
      await moveToForest(page);
      const observations = await driveExploreLoop(page, { requireEvent: false });
      ensure(observations.combat, 'Toss first-five rehearsal did not cover combat');
      ensure(observations.victory, 'Toss first-five rehearsal did not finish combat');
      await verifyTossFirstFiveReturnAndRestore(page);
      ensure(errors.length === 0, `Page errors detected:\n${errors.join('\n')}`);
      ensure(responseFailures.length === 0, `HTTP failures detected:\n${responseFailures.join('\n')}`);
      ensure(requestFailures.length === 0, `Request failures detected:\n${requestFailures.join('\n')}`);
      ensure(consoleErrors.length === 0, `Console errors detected:\n${consoleErrors.join('\n')}`);
      console.log(`[smoke:${viewportLabel}] first-five ok`);
      return;
    }
    await verifyMobileFirstFold(page);
    await verifyMobileArchiveConsole(page);
    await verifyShopFlow(page);
    await verifyMobileFocusPanels(page);
    await verifyTerminalStatus(page);
    await verifyPostCombatCard(page, {
      inject: true,
      openRecommendation: true,
      artifactName: '02d-post-combat-card',
    });
    await verifyRelicChoiceDecisionStrip(page, {
      inject: true,
      selectRecommended: true,
      artifactName: '02e-relic-choice-decision-strip',
    });
    await verifyRunSummaryReflectionStrip(page, {
      inject: true,
      restart: true,
      artifactName: '02f-run-summary-reflection-strip',
    });
    await startNewRun(page);
    logSmoke('field ready');
    await moveToForest(page);
    logSmoke('core loop');
    const observations = await driveExploreLoop(page);
    logSmoke('tab verification');
    await verifyTabs(page);

    let finalState = await readState(page);
    if (isRunOver(finalState)) {
      finalState = await restartFromRunOver(page, '09-final-run-over');
    }
    await writeStateArtifact('09-final-state', finalState, page);

    ensure(observations.combat, 'Smoke did not cover combat');
    ensure(observations.victory, 'Smoke did not cover post-combat victory flow');
    ensure(observations.event, 'Smoke did not cover event flow');
    ensure(finalState.mode === 'game' && !isRunOver(finalState), 'Smoke ended outside the main game loop');
    ensure(errors.length === 0, `Page errors detected:\n${errors.join('\n')}`);
    ensure(responseFailures.length === 0, `HTTP failures detected:\n${responseFailures.join('\n')}`);
    ensure(requestFailures.length === 0, `Request failures detected:\n${requestFailures.join('\n')}`);
    ensure(consoleErrors.length === 0, `Console errors detected:\n${consoleErrors.join('\n')}`);

    console.log(`[smoke:${viewportLabel}] ok`);
  } finally {
    if (context) {
      await settleClose(context.close(), 'context.close');
    }
    await settleClose(browser.close(), 'browser.close');
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error(`[smoke:${viewportLabel}] failed`);
    console.error(error.stack || error.message || String(error));
    process.exit(1);
  });
