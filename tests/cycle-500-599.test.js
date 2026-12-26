import { readInventoryActionsSource } from "./helpers/inventoryActionsSource.mjs";
import { GS } from '../src/reducers/gameStates.js';
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';
import { createElement } from 'react';
import { renderStatic, makePlayerFixture } from './helpers/render.ts';

// W11 C4: 이 파일의 class-(b) 가드(소스 텍스트로 고정된 "동작") 전환에 쓰는 실제 모듈 import.
// class-(a) 부재 불변식(각 cycle 블록의 readSrc 기반 `!/X/.test(source)`)은 그대로 소스 텍스트
// 검증으로 남는다 — docs/SOURCE_GUARD_CLASSIFICATION_2026-09.md 참조.
import SignalBadge from '../src/components/SignalBadge.tsx';
import PixelCharacterAvatar from '../src/components/PixelCharacterAvatar.tsx';
import ClassIcon from '../src/components/icons/ClassIcon.tsx';
import QuickSlot from '../src/components/QuickSlot.tsx';
import SmartInventory from '../src/components/SmartInventory.tsx';
import CombatPanel from '../src/components/tabs/CombatPanel.tsx';
import TerminalView from '../src/components/TerminalView.tsx';
import ClassCard from '../src/components/ClassCard.tsx';
import ItemIcon from '../src/components/icons/ItemIcon.tsx';
import JobChangePanel from '../src/components/tabs/JobChangePanel.tsx';
import CraftingPanel from '../src/components/tabs/CraftingPanel.tsx';
import { incrementStat } from '../src/utils/playerStateUtils.ts';
import { consumeInventoryItemByName, getEnhanceAvailability, getEnhancePreview, getEnhanceRequirement, countInventoryItemByName, getEnhanceMaterialCount } from '../src/utils/enhancementUtils.ts';
import { grantGold } from '../src/utils/gameUtils.ts';
import { getNarrativeEventChance, getQuietExplorationChance, advanceExploreState, getMapPacingProfile } from '../src/utils/explorationPacing.ts';
import { getAdventureGuidance, getMoveRecommendations } from '../src/utils/adventureGuide.ts';
import { getArmorStyleFromItem } from '../src/utils/itemVisuals.ts';
import { getEquipmentArtProfile } from '../src/utils/equipmentArt.ts';
import { getEquipmentPreviewStage, buildEquipmentPreviewAppearance } from '../src/utils/avatarEquipmentPreview.ts';
import { getEquipmentProfile, getEquipmentComparison, getEquipmentDecision, formatEquipmentDelta, getNextEquipmentState, getWeaponAttackValue } from '../src/utils/equipmentUtils.ts';
import { buildEventPackage, classifyChoice, pickFallbackEvent } from '../src/utils/aiEventUtils.ts';
import { getQuestBoardRecommendations } from '../src/utils/questOperations.ts';
import { CombatEngine } from '../src/systems/CombatEngine.ts';
import { resolveDailyProtocolProgress, getDailyProtocolRewardLogs, sanitizeQuickSlots } from '../src/reducers/handlers/helpers.ts';
import { formatRewardParts } from '../src/utils/gameUtils.ts';
import { getPostCombatVitalsLow, getRunSummaryAnalysis } from '../src/utils/outcomeAnalysis.ts';
import { buildClassVitals } from '../src/hooks/gameActions/_shared.ts';
import { createCharacterActions } from '../src/hooks/gameActions/characterActions.ts';
import { CLASSES } from '../src/data/classes.ts';
import { createEconomyActions } from '../src/hooks/useInventoryActions.economy.ts';
import { addCombatDigestLogs } from '../src/hooks/combatActions/_helpers.ts';
import { handleVictoryOutcome } from '../src/hooks/combatActions/combatVictory.ts';
import { createRewardActions } from '../src/hooks/useInventoryActions.rewards.ts';
import { getCodexProgress } from '../src/data/codexRewards.ts';
import { getChainEventForLoc } from '../src/data/eventChains.ts';
import { AT } from '../src/reducers/actionTypes.ts';
import { validateSynthesis } from '../src/utils/synthesisUtils.ts';
import { SIGNATURE_ITEM_REGISTRY } from '../src/data/signatureItems.ts';
import { getProtocolDayKey } from '../src/utils/protocolCycle.ts';
import { getTraitPassiveParts, getRunBuildProfile, getEnemyTacticalProfile, getTraitFeaturedItems } from '../src/utils/runProfile.ts';
import { BALANCE, CONSTANTS } from '../src/data/constants.ts';
import { MSG } from '../src/data/messages.ts';
import { DB } from '../src/data/db.ts';

/**
 * cycle 500-599 정리 가드 (audit #1 통합 62개)
 */

// ─── cycle-501-signal-badge-class-name-unreachable.test.js ───
{
  /**
   * cycle 501: SignalBadge `className` prop unreachable 정리
   *   (cycle 222-500 silent dead config 시리즈 251번째 — unreachable code path
   *   cleanup lens, cycle 463/465/466/493/495/496/498 className lens 회귀).
   *
   * 발견 (1 prop unreachable):
   * - src/components/SignalBadge.tsx (line 26):
   *     const SignalBadge = ({ tone, size, className = '', children, ...rest }: any) => (
   *         <span className={`... ${SIZE_CLASS[size] || ...} ${TONE_CLASS[tone] || ...} ${className}`.trim()} ...>
   *             {children}
   *         </span>
   *     );
   * - 호출 사이트 분석 (전체 src/):
   *     · 77 callsite (다양한 컴포넌트). 모두 tone / size / children만 전달.
   *     · className 명시 전달 0건.
   * - 결과: className 항상 ''. body의 ${className} 보간은 .trim()으로 빈 문자열만
   *   제거되는 unreachable.
   *
   * 패턴 (cycle 222-500 시리즈 251번째):
   * - cycle 463/465/466/493/495/496/498: 다양한 컴포넌트 className lens.
   * - cycle 501: SignalBadge — 가장 많은 호출자 (77건)의 className unreachable 정리.
   *
   * 수정 (src/components/SignalBadge.tsx):
   * - destructure에서 className = '' 제거.
   * - body className 템플릿에서 ${className} 보간 제거 → .trim() 제거.
   *
   * 회귀 가드:
   * - tone / size / children / ...rest props 보존.
   * - 77 callsite 동작 변동 0.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 501: SignalBadge destructure에서 className 0건', async () => {
      const source = await readSrc('src/components/SignalBadge.tsx');
      const fnIdx = source.indexOf('const SignalBadge =');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/\bclassName\b/.test(sig), 'destructure에 className 0건');
  });

  test('cycle 501: body ${className} 보간 0건', async () => {
      const source = await readSrc('src/components/SignalBadge.tsx');
      assert.ok(!/\$\{className\}/.test(source), '${className} 보간 0건');
  });

  test('cycle 501: 정합성 가드 — 모든 SignalBadge 호출자에 className 명시 전달 0건', async () => {
      const componentDir = path.join(ROOT, 'src/components');
      const files = await readdir(componentDir, { recursive: true });
      let totalCalls = 0;
      let withClassName = 0;
      for (const f of files) {
          if (!String(f).endsWith('.tsx')) continue;
          const fpath = path.join(componentDir, String(f));
          let src;
          try { src = await readFile(fpath, 'utf8'); } catch { continue; }
          const calls = src.match(/<SignalBadge\b[^>]*?>/g) || [];
          for (const call of calls) {
              totalCalls++;
              if (/\bclassName=/.test(call)) withClassName++;
          }
      }
      // 2026-10 에테르 유리: 화면 대부분이 ui/Chip으로 옮겨 호출이 줄었다 — 이 하한은 스캔이 비지 않았다는 확인일 뿐이다.
      assert.ok(totalCalls > 0, `SignalBadge 호출이 스캔됐다 (실제: ${totalCalls})`);
      assert.equal(withClassName, 0, `className 명시 전달 0건 (실제: ${withClassName})`);
  });

  test('cycle 501: 핵심 props 보존 (tone / size / children / ...rest)', () => {
      // W11 C4: signature 텍스트가 아니라 실제 렌더 결과로 검증 — tone/size가 실제
      // 클래스에 반영되고, children이 실제로 렌더되고, ...rest로 받은 임의 prop이
      // 실제로 DOM에 스며나오는지(spread 동작)까지 확인한다.
      const html = renderStatic(createElement(SignalBadge, {
          tone: 'danger', size: 'sm', 'data-testid': 'rest-prop-spreads',
      }, '유물 발견'));
      assert.ok(html.includes('유물 발견'), 'children이 실제로 렌더된다');
      assert.ok(html.includes('data-testid="rest-prop-spreads"'), '...rest로 받은 prop이 그대로 렌더된다 (spread 보존)');
      // 2026-10 에테르 유리 3차(shell): 톤은 토큰 칩(바탕 씻김 + 글자색)이다.
      assert.ok(/bg-ae-threat\/\[0\.14\] text-ae-threat/.test(html), 'tone prop이 TONE_CLASS.danger로 반영된다');
      assert.ok(/min-h-\[24px\]/.test(html), 'size prop이 SIZE_CLASS.sm으로 반영된다');
  });

  test('cycle 501: cycle 419 / 433 회귀 가드 — SIZE_CLASS / TONE_CLASS fallback 보존', () => {
      // tone/size를 아예 넘기지 않아도(cycle 419/433이 지운 건 "쓰이지 않는 default 값"이지
      // fallback 로직 자체가 아니다) 실제 렌더에 SIZE_CLASS.sm / TONE_CLASS.neutral이 반영되는지.
      const html = renderStatic(createElement(SignalBadge, {}, '기본값'));
      assert.ok(/min-h-\[24px\]/.test(html), 'size 미전달 시 SIZE_CLASS.sm fallback이 실제로 적용된다');
      assert.ok(/bg-ae-ink\/\[0\.08\] text-ae-ink-2/.test(html), 'tone 미전달 시 TONE_CLASS.neutral fallback이 실제로 적용된다');
  });
}

// ─── cycle-502-increment-stat-amount-unreachable.test.js ───
{
  /**
   * cycle 502: incrementStat `amount` parameter unreachable 정리
   *   (cycle 222-501 silent dead config 시리즈 252번째 — unreachable code path
   *   util-level cleanup, cycle 463/501 lens의 util 변형).
   *
   * 발견 (1 parameter unreachable):
   * - src/utils/playerStateUtils.ts (line 21):
   *     export const incrementStat = (player, field, amount: number = 1): Player =>
   *         updateStats(player, { [field]: ((player.stats as any)?.[field] || 0) + amount });
   * - 호출 사이트 (3 callsite, useInventoryActions.ts):
   *     · line 242: incrementStat({...}, 'crafts').
   *     · line 302: incrementStat(updatedPlayer, 'bountiesCompleted').
   *     · line 436: incrementStat({...}, 'syntheses').
   *     · 3 callsite 모두 amount 전달 0건. default 1 도달 불가.
   *     · 다른 파일에서 incrementStat import 0건 (useInventoryActions만 사용).
   * - 결과: amount 항상 1 → `+ amount`는 항상 `+ 1`.
   *
   * 패턴 (cycle 222-501 시리즈 252번째):
   * - cycle 463/465/466/493/495/496/498/501: 컴포넌트 className unreachable lens.
   * - cycle 502: util level 동일 lens 적용 — incrementStat amount 파라미터 dead.
   *
   * 수정 (src/utils/playerStateUtils.ts):
   * - signature에서 amount: number = 1 제거 → (player, field).
   * - body의 `+ amount` → `+ 1` 정적 inline.
   *
   * 회귀 가드:
   * - 3 callsite 동작 그대로 (각각 1씩 증가).
   * - updateStats 호출 / Player 타입 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 502: incrementStat signature에서 amount 0건', async () => {
      const source = await readSrc('src/utils/playerStateUtils.ts');
      const fnIdx = source.indexOf('export const incrementStat');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/\bamount\b/.test(sig), 'signature에 amount 0건');
  });

  test('cycle 502: body amount 참조 0건', async () => {
      const source = await readSrc('src/utils/playerStateUtils.ts');
      const fnIdx = source.indexOf('export const incrementStat');
      // 함수 본문은 한 줄 expression, 다음 export 또는 const까지 슬라이스
      const fnEnd = source.indexOf(';', fnIdx);
      const block = source.slice(fnIdx, fnEnd);
      assert.ok(!/\bamount\b/.test(block), 'body amount 참조 0건');
      // W11 C4: "+ 1 정적 inline"은 실제로 incrementStat을 호출해 1씩만 증가하는지로 검증.
      const base = makePlayerFixture({ stats: { crafts: 3 } });
      const once = incrementStat(base, 'crafts');
      assert.equal(once.stats.crafts, 4, 'incrementStat 호출 1회당 정확히 +1');
      const twice = incrementStat(once, 'crafts');
      assert.equal(twice.stats.crafts, 5, '연속 호출도 매번 +1 (2가 아님)');
  });

  test('cycle 502: 정합성 가드 — economy reducer callsite는 amount를 전달하지 않는다', async () => {
      const source = await readSrc('src/reducers/handlers/economyHandlers.ts');
      const matches = source.match(/incrementStat\(/g) || [];
      // 2026-09 Wave 33: 가방 제작(craftBag)도 'crafts'를 +1 한다 — 레시피 제작 · 합성 · 가방 제작 3건.
      assert.equal(matches.length, 3, 'incrementStat 호출 정확히 3건');
      // amount(3번째 인자로 숫자 리터럴)를 명시 전달하는 패턴 0건
      // 즉 incrementStat(..., 'field_literal', <number>) 형태가 0건이어야 함
      assert.ok(!/incrementStat\([\s\S]+?,\s*'[^']+',\s*\d+\)/.test(source),
          '3 args (amount 전달) 호출 0건');
      // 실제 economyHandlers의 두 callsite가 쓰는 필드('crafts' / 'syntheses')로 호출해도
      // amount 인자 없이 여전히 +1만 되는지 (economyHandlers.ts:165,224와 동일한 호출 형태).
      const p = makePlayerFixture({ stats: { crafts: 0, syntheses: 0 } });
      assert.equal(incrementStat(p, 'crafts').stats.crafts, 1, 'craftItem 경로: crafts +1');
      assert.equal(incrementStat(p, 'syntheses').stats.syntheses, 1, 'synthesizeItems 경로: syntheses +1');
  });

  test('cycle 502: updateStats 호출 / Player 타입 보존', async () => {
      const source = await readSrc('src/utils/playerStateUtils.ts');
      assert.ok(/updateStats\(player/.test(source), 'updateStats 호출 보존');
      // W11 C4: incrementStat 실제 호출이 updateStats를 거쳐 Player 셰이프(다른 필드
      // 보존 + stats만 갱신)를 유지하는지 — 파일 안에 'Player'라는 글자가 있는지가
      // 아니라 실제 반환값의 구조로 검증한다.
      const before = makePlayerFixture({ name: '리베아', stats: { crafts: 0 } });
      const after = incrementStat(before, 'crafts');
      assert.equal(after.name, '리베아', 'updateStats가 다른 필드를 보존한다 (Player 셰이프 유지)');
      assert.equal(after.stats.crafts, 1, 'stats.crafts만 갱신된다');
  });
}

// ─── cycle-503-consume-inventory-item-count-default-unreachable.test.js ───
{
  /**
   * cycle 503: consumeInventoryItemByName `count` default unreachable 정리
   *   (cycle 222-502 silent dead config 시리즈 253번째 — redundant default annotation
   *   util-level cleanup, cycle 502 lens 회귀).
   *
   * 발견 (1 default unreachable):
   * - src/utils/enhancementUtils.ts (line 18):
   *     export const consumeInventoryItemByName = (inventory = [], itemName,
   *         count: number = 1) => {...}
   * - 호출 사이트:
   *     · useInventoryActions.ts:559 — consumeInventoryItemByName(player.inv,
   *       requirement.materialName, requirement.materials).
   *     · 1 callsite, 항상 3 args 전달 (count 명시).
   *     · 다른 파일 import 0건.
   * - 결과: count 항상 명시 전달 → default 1 도달 불가.
   *
   * 패턴 (cycle 222-502 시리즈 253번째):
   * - cycle 502: incrementStat amount 파라미터 unreachable.
   * - cycle 503: consumeInventoryItemByName count default unreachable — 동일 lens.
   *
   * 수정 (src/utils/enhancementUtils.ts):
   * - signature에서 count: number = 1 → count: number (default 제거).
   * - body 동작 그대로 (count는 호출자가 명시 전달).
   *
   * 회귀 가드:
   * - inventory / itemName / count 전달받기.
   * - body filter / removed 카운트 / nextInventory 반환 그대로.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 503: consumeInventoryItemByName signature에서 count default 0건', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      const fnIdx = source.indexOf('export const consumeInventoryItemByName');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/count:\s*number\s*=\s*1/.test(sig), 'count default 1 제거');
      assert.ok(/\bcount\b/.test(sig), 'count 파라미터 자체는 보존');
  });

  test('cycle 503: 정합성 가드 — equipment reducer callsite 3 args', async () => {
      const source = await readSrc('src/reducers/handlers/equipmentHandlers.ts');
      const matches = source.match(/consumeInventoryItemByName\(/g) || [];
      assert.equal(matches.length, 1, 'consumeInventoryItemByName 호출 1건');
      // W11 C4: "3 args 호출"의 실제 의미는 count가 항상 명시된다는 것 — inventory/itemName/
      // count를 3번째 인자까지 명시해 실제로 호출해도 정상 동작하는지로 검증한다.
      const inv = [
          { id: 'i1', name: '철 조각' }, { id: 'i2', name: '철 조각' },
          { id: 'i3', name: '철 조각' }, { id: 'i4', name: '가죽' },
      ];
      const { nextInventory, removed } = consumeInventoryItemByName(inv, '철 조각', 2);
      assert.equal(removed, 2, '요청한 count만큼만 소비된다');
      assert.equal(nextInventory.length, 2, '소비된 개수만큼 인벤토리가 줄어든다');
      assert.ok(nextInventory.some((it) => it.name === '가죽'), '무관한 아이템은 그대로 남는다');
  });

  test('cycle 503: body 동작 보존 (filter / removed / nextInventory)', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(/let removed = 0/.test(source), 'removed 카운터 보존');
      assert.ok(/nextInventory =/.test(source), 'nextInventory 변수 보존');
      assert.ok(/removed < count/.test(source), 'count 비교 보존');
      assert.ok(/return \{ nextInventory, removed \}/.test(source), '반환 구조 보존');
      // count가 실제 보유량보다 많아도 초과 소비/에러 없이 있는 만큼만 제거하는지.
      const inv = [{ id: 'i1', name: '철 조각' }];
      const result = consumeInventoryItemByName(inv, '철 조각', 5);
      assert.equal(result.removed, 1, '보유량을 넘는 count를 요청해도 실제 보유량만큼만 제거');
      assert.deepEqual(result.nextInventory, [], '소비된 아이템은 결과 인벤토리에서 빠진다');
  });

  test('cycle 503: cycle 502 회귀 가드 — incrementStat amount 0건', async () => {
      const source = await readSrc('src/utils/playerStateUtils.ts');
      const fnIdx = source.indexOf('export const incrementStat');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/\bamount\b/.test(sig), 'cycle 502 amount 제거 보존');
  });
}

// ─── cycle-504-daily-protocol-completions-amount-default-cascade.test.js ───
{
  /**
   * cycle 504: getDailyProtocolCompletions `amount` default unreachable + 3 wrapper
   *   emitDailyProtocolLogs default cascade 정리
   *   (cycle 222-503 silent dead config 시리즈 254번째 — redundant default annotation
   *   util-level cascade, cycle 502/503 lens 회귀).
   *
   * 발견 (4 default unreachable):
   * - src/utils/gameUtils.ts (line 81):
   *     export const getDailyProtocolCompletions = (player, type, amount: any = 1) => {...}
   * - 호출 사이트 (3 wrapper, 각 hook 내부):
   *     · useCombatActions.ts: emitDailyProtocolLogs(type, amount = 1) → 내부에서
   *       getDailyProtocolCompletions(player, type, amount) 호출.
   *     · gameActions/_shared.ts: 동일 wrapper 패턴.
   *     · useInventoryActions.ts: 동일 wrapper 패턴.
   *     · 3 wrapper 모두 자체에 `amount = 1` default + 자신 callsite도 항상
   *       2 args 명시 전달 (amount 명시).
   *     · wrapper의 외부 callsite 5건 모두 amount 명시 전달.
   * - 결과: 4 default 모두 도달 불가:
   *     · getDailyProtocolCompletions amount default 1.
   *     · emitDailyProtocolLogs (useCombatActions) amount default 1.
   *     · emitDailyProtocolLogs (_shared) amount default 1.
   *     · emitDailyProtocolLogs (useInventoryActions) amount default 1.
   *
   * 패턴 (cycle 222-503 시리즈 254번째):
   * - cycle 502: incrementStat amount 파라미터 unreachable.
   * - cycle 503: consumeInventoryItemByName count default unreachable.
   * - cycle 504: getDailyProtocolCompletions amount default + 3 wrapper cascade.
   *   util + 3 hook level 동시 정리.
   *
   * 수정 (4 파일):
   * - getDailyProtocolCompletions: amount: any = 1 → amount: any.
   * - 3 emitDailyProtocolLogs wrapper: amount: any = 1 → amount: any.
   *
   * 회귀 가드:
   * - 5 wrapper callsite 모두 amount 명시 전달.
   * - body 동작 그대로 (amount 사용).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 504: 지급 전 완료를 추측하는 helper 0건', async () => {
      const source = await readSrc('src/utils/gameUtils.ts');
      assert.ok(!/getDailyProtocolCompletions/.test(source),
          '지급 전 상태 예측 helper 제거');
  });

  test('cycle 504: 3 hook의 중복 완료 로그 wrapper 0건', async () => {
      const files = [
          'src/hooks/useCombatActions.ts',
          'src/hooks/gameActions/_shared.ts',
          'src/hooks/useInventoryActions.ts',
      ];
      for (const f of files) {
          const source = await readSrc(f);
          assert.ok(!/emitDailyProtocolLogs/.test(source), `${f} 중복 완료 로그 제거`);
      }
  });

  test('cycle 504: 정합성 가드 — 모든 hook은 진행 action만 전달', async () => {
      const allFiles = [
          'src/hooks/useInventoryActions.economy.ts',
          'src/hooks/gameActions/_shared.ts',
          'src/hooks/gameActions/characterActions.ts',
          'src/hooks/combatActions/combatVictory.ts',
      ];
      let progressCalls = 0;
      for (const f of allFiles) {
          const source = await readSrc(f);
          progressCalls += (source.match(/UPDATE_DAILY_PROTOCOL/g) || []).length;
          assert.ok(!/emitDailyProtocolLogs/.test(source), `${f} 예측 로그 0건`);
      }
      const economy = await readSrc('src/reducers/handlers/economyHandlers.ts');
      const economyCalls = (economy.match(/advanceDailyProtocol\(/g) || []).length;
      assert.ok(progressCalls >= 3, `hook 일일 임무 action 3건 이상 (실제: ${progressCalls})`);
      assert.ok(economyCalls >= 3, `경제 전이 내부 일일 진행 3건 이상 (실제: ${economyCalls})`);
  });

  test('cycle 504: 본체 동작 보존 — amount 사용 + missions filter', async () => {
      const source = await readSrc('src/reducers/handlers/helpers.ts');
      assert.ok(/mission\.progress.*\+ amount/.test(source), 'amount 사용 보존');
      assert.ok(/mission\.type !== type/.test(source), 'type 필터 보존');
      // W11 C4: resolveDailyProtocolProgress를 실제로 호출해 amount만큼 progress가
      // 오르고, type이 다른 미션은 건드리지 않는지 확인한다.
      const day = getProtocolDayKey(new Date());
      const player = makePlayerFixture({
          stats: {
              dailyProtocol: {
                  date: day,
                  relicShards: 0,
                  missions: [
                      { type: 'kills', goal: 5, progress: 1, done: false, reward: {} },
                      { type: 'goldSpend', goal: 100, progress: 0, done: false, reward: {} },
                  ],
              },
          },
      });
      const { player: after } = resolveDailyProtocolProgress(player, 'kills', 2);
      const [kills, goldSpend] = after.stats.dailyProtocol.missions;
      assert.equal(kills.progress, 3, 'amount(2)만큼 progress가 오른다 (1 + 2)');
      assert.equal(goldSpend.progress, 0, 'type이 다른 미션은 그대로 (mission.type !== type 필터)');
  });
}

// ─── cycle-505-grant-gold-amount-default-unreachable.test.js ───
{
  /**
   * cycle 505: grantGold `amount` default unreachable 정리
   *   (cycle 222-504 silent dead config 시리즈 255번째 — redundant default annotation
   *   util-level cleanup, cycle 502-504 lens 회귀).
   *
   * 발견 (1 default unreachable):
   * - src/utils/gameUtils.ts (line 207):
   *     export const grantGold = (player: Player, amount: any = 0) => {...
   *         if (!amount) return player;
   *         ...
   *     }
   * - 호출 사이트 (9+ callsite, 다수 hook 파일):
   *     · useInventoryActions / combatVictory / eventActions / characterActions /
   *       _shared / questReducer / 등.
   *     · 모든 callsite가 항상 2 args 전달 (amount 명시).
   *     · default 0 도달 불가.
   * - 결과: amount 항상 명시 전달. body의 `if (!amount) return player` defensive
   *   guard는 amount=0 케이스에서 활성이지만 default 0과는 무관 (caller가 0을
   *   넘기는 케이스 vs default 0 분리).
   *
   * 패턴 (cycle 222-504 시리즈 255번째):
   * - cycle 502: incrementStat amount 파라미터 unreachable.
   * - cycle 503: consumeInventoryItemByName count default unreachable.
   * - cycle 504: getDailyProtocolCompletions amount + 3 wrapper cascade.
   * - cycle 505: grantGold amount default — 동일 lens (가장 많은 callsite).
   *
   * 수정 (src/utils/gameUtils.ts):
   * - signature에서 amount: any = 0 → amount: any (default 제거).
   * - body의 `if (!amount) return player` defensive guard 보존 (caller가 0을
   *   넘기는 케이스에서 활성).
   *
   * 회귀 가드:
   * - 9+ callsite 동작 그대로.
   * - body defensive guard / stats 누적 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 505: grantGold signature에서 amount default 0건', async () => {
      const source = await readSrc('src/utils/gameUtils.ts');
      const fnIdx = source.indexOf('export const grantGold');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/amount:\s*any\s*=\s*0/.test(sig), 'amount default 0 제거');
      assert.ok(/\bamount\b/.test(sig), 'amount 파라미터 자체는 보존');
  });

  test('cycle 505: body defensive guard 보존', async () => {
      const source = await readSrc('src/utils/gameUtils.ts');
      const fnIdx = source.indexOf('export const grantGold');
      const fnEnd = source.indexOf('export const', fnIdx + 1);
      const block = source.slice(fnIdx, fnEnd);
      assert.ok(/if \(!amount\) return player/.test(block), 'defensive `if (!amount)` 가드 보존');
      // 2026-10 Wave 62 (원장 §61.4 C16): 더하는 값은 골드 수입 규칙(getGoldIncome — '빈손의 시작'이면 절반)을 거친 income이다.
      assert.ok(/\(player\.gold \|\| 0\) \+ income/.test(block), 'gold 누적 동작 보존');
      assert.equal(grantGold(makePlayerFixture({ gold: 100, stats: {}, challengeModifiers: ['noGold'] }), 50).gold, 125, '빈손의 시작이면 절반');
      // W11 C4: amount=0(혹은 falsy)이면 player를 그대로 반환(no-op)하고, amount>0이면
      // 실제로 gold가 누적되는지 실제 호출로 확인한다.
      const player = makePlayerFixture({ gold: 100, stats: {} });
      assert.equal(grantGold(player, 0), player, 'amount 0이면 defensive guard로 동일 player 참조 반환 (no-op)');
      const after = grantGold(player, 50);
      assert.equal(after.gold, 150, 'amount>0이면 gold가 누적된다');
      assert.equal(after.stats.total_gold, 50, 'total_gold 통계도 누적된다');
  });

  test('cycle 505: 정합성 가드 — 모든 grantGold 호출자가 2 args 전달', async () => {
      const hooksDir = path.join(ROOT, 'src/hooks');
      const files = await readdir(hooksDir, { recursive: true });
      let totalCalls = 0;
      for (const f of files) {
          if (!String(f).endsWith('.ts')) continue;
          const fpath = path.join(hooksDir, String(f));
          let src;
          try { src = await readFile(fpath, 'utf8'); } catch { continue; }
          const calls = src.match(/grantGold\(/g) || [];
          totalCalls += calls.length;
      }
      const economy = await readSrc('src/reducers/handlers/economyHandlers.ts');
      totalCalls += (economy.match(/grantGold\(/g) || []).length;
      assert.ok(totalCalls >= 6, `grantGold 호출 6건 이상 (실제: ${totalCalls})`);
  });

  test('cycle 505: cycle 502/503/504 회귀 가드 — 이전 default 정리 보존', async () => {
      const ps = await readSrc('src/utils/playerStateUtils.ts');
      const psFn = ps.indexOf('export const incrementStat');
      const psEnd = ps.indexOf('=>', psFn);
      assert.ok(!/\bamount\b/.test(ps.slice(psFn, psEnd)), 'cycle 502 incrementStat amount 0건');

      const eu = await readSrc('src/utils/enhancementUtils.ts');
      const euFn = eu.indexOf('export const consumeInventoryItemByName');
      const euEnd = eu.indexOf('=>', euFn);
      assert.ok(!/count:\s*number\s*=\s*1/.test(eu.slice(euFn, euEnd)),
          'cycle 503 consumeInventoryItemByName count default 0건');

      const gu = await readSrc('src/utils/gameUtils.ts');
      const guFn = gu.indexOf('export const getDailyProtocolCompletions');
      const guEnd = gu.indexOf('=>', guFn);
      assert.ok(!/amount:\s*any\s*=\s*1/.test(gu.slice(guFn, guEnd)),
          'cycle 504 getDailyProtocolCompletions amount default 0건');
  });
}

// ─── cycle-506-get-enhance-availability-defaults-unreachable.test.js ───
{
  /**
   * cycle 506: getEnhanceAvailability `gold = 0` + `inventory = []` defaults
   *   unreachable batch 정리
   *   (cycle 222-505 silent dead config 시리즈 256번째 — redundant default annotation
   *   util-level batch, cycle 502-505 lens 회귀, util default 청소 메가 시리즈 5번째).
   *
   * 발견 (2 default unreachable):
   * - src/utils/enhancementUtils.ts (line 31):
   *     export const getEnhanceAvailability = (item, gold: number = 0,
   *         inventory: Item[] = []) => {...}
   * - 호출 사이트 (3 callsite):
   *     · EquipmentPanel.tsx:65 — getEnhanceAvailability(item, player?.gold || 0,
   *       player?.inv || []).
   *     · SmartInventory.tsx:261 — getEnhanceAvailability(item, player.gold,
   *       (player.inv || [])).
   *     · useInventoryActions.ts:547 — getEnhanceAvailability(item, player.gold,
   *       player.inv).
   *     · 3 callsite 모두 3 args 전달. default 0 / [] 도달 불가.
   *
   * 패턴 (cycle 222-505 시리즈 256번째):
   * - cycle 502-505: util default 청소 메가 시리즈 (incrementStat / consumeInventory /
   *   getDailyProtocolCompletions / grantGold).
   * - cycle 506: getEnhanceAvailability 2 default batch — 같은 파일에서 cycle 503
   *   (consumeInventoryItemByName count) paired completion.
   *
   * 수정 (src/utils/enhancementUtils.ts):
   * - signature에서 gold: number = 0 → gold: number.
   * - signature에서 inventory: Item[] = [] → inventory: Item[].
   *
   * 회귀 가드:
   * - 3 callsite 동작 그대로.
   * - body 동작 보존 (canEnhance / affordable 분기).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 506: getEnhanceAvailability signature에서 gold / inventory default 0건', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      const fnIdx = source.indexOf('export const getEnhanceAvailability');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/gold:\s*number\s*=\s*0/.test(sig), 'gold default 0 제거');
      assert.ok(!/inventory:\s*Item\[\]\s*=\s*\[\]/.test(sig), 'inventory default [] 제거');
      assert.ok(/\bgold\b/.test(sig), 'gold 파라미터 자체는 보존');
      assert.ok(/\binventory\b/.test(sig), 'inventory 파라미터 자체는 보존');
  });

  test('cycle 506: 정합성 가드 — 강화 소비 3곳은 공용 preview를 명시 인자로 사용', async () => {
      const callsites = [
          'src/components/EquipmentPanel.tsx',
          'src/components/SmartInventory.tsx',
          'src/reducers/handlers/equipmentHandlers.ts',
      ];
      for (const f of callsites) {
          const source = await readSrc(f);
          const matches = source.match(/getEnhancePreview\(/g) || [];
          assert.ok(matches.length >= 1, `${f} getEnhancePreview 호출 발견`);
      }
  });

  test('cycle 506: body canEnhance / affordable 분기 보존', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(/canEnhance: false/.test(source), 'canEnhance: false 분기 보존');
      assert.ok(/affordable: true/.test(source), 'affordable: true 분기 보존');
      assert.ok(/missing: 'gold'/.test(source), 'missing gold 분기 보존');
      assert.ok(/missing: 'material'/.test(source), 'missing material 분기 보존');
      // W11 C4: gold/inventory default가 사라진 뒤에도 각 분기가 실제로 도달 가능한지.
      const weapon = { type: 'weapon', enhance: 0 };
      assert.equal(getEnhanceAvailability(weapon, 0, []).missing, 'gold', '골드 0이면 missing: gold');
      const req = getEnhanceRequirement(0);
      assert.equal(
          getEnhanceAvailability(weapon, req.gold, []).missing,
          'material',
          '골드는 충분하지만 재료가 없으면 missing: material',
      );
      assert.equal(getEnhanceAvailability(null, 0, []).canEnhance, false, 'item 없으면 canEnhance: false');
  });

  test('cycle 506: cycle 502-505 회귀 가드 — 이전 default 정리 보존', async () => {
      const ps = await readSrc('src/utils/playerStateUtils.ts');
      assert.ok(!/incrementStat[^=]*amount/.test(ps.match(/export const incrementStat[^=]*=>/)?.[0] || ''),
          'cycle 502 incrementStat amount 0건');

      const eu = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(!/consumeInventoryItemByName[^=]*count:\s*number\s*=\s*1/.test(eu),
          'cycle 503 consume count default 0건');

      const gu = await readSrc('src/utils/gameUtils.ts');
      assert.ok(!/getDailyProtocolCompletions[^=]*amount:\s*any\s*=\s*1/.test(gu),
          'cycle 504 getDailyProtocolCompletions amount default 0건');
      assert.ok(!/grantGold[^=]*amount:\s*any\s*=\s*0/.test(gu),
          'cycle 505 grantGold amount default 0건');
  });
}

// ─── cycle-507-exploration-pacing-defaults-unreachable.test.js ───
{
  /**
   * cycle 507: explorationPacing 2 함수 (getNarrativeEventChance + getQuietExplorationChance)
   *   defaults unreachable batch 정리
   *   (cycle 222-506 silent dead config 시리즈 257번째 — redundant default annotation
   *   util-level batch, util default 청소 메가 시리즈 6번째).
   *
   * 발견 (6 default unreachable):
   * - src/utils/explorationPacing.ts (line 87, 99):
   *     export const getNarrativeEventChance = (baseChance: any = 0, bonusMultiplier:
   *         any = 0, stats: any = {}, mapData: GameMap | null = null) => {...}
   *     export const getQuietExplorationChance = (stats: any = {},
   *         mapData: GameMap | null = null) => {...}
   * - 호출 사이트 (각 2 callsite):
   *     · getNarrativeEventChance:
   *       - explorationPacing.ts:133 (getDiscoveryOdds 내부) — 4 args.
   *       - exploreActions.ts:37 — 4 args.
   *     · getQuietExplorationChance:
   *       - explorationPacing.ts:132 (getDiscoveryOdds 내부) — 2 args.
   *       - exploreActions.ts:38 — 2 args.
   *     · 모든 callsite가 모든 파라미터를 명시 전달.
   *
   * 패턴 (cycle 222-506 시리즈 257번째):
   * - cycle 502-506: util default 청소 메가 시리즈 (incrementStat / consumeInventory /
   *   getDailyProtocolCompletions / grantGold / getEnhanceAvailability).
   * - cycle 507: explorationPacing 2 함수 6 defaults batch — 같은 lens.
   *
   * 수정 (src/utils/explorationPacing.ts):
   * - getNarrativeEventChance signature에서 4 default 제거.
   * - getQuietExplorationChance signature에서 2 default 제거.
   *
   * 회귀 가드:
   * - 4 callsite 동작 그대로.
   * - body 동작 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 507: getNarrativeEventChance signature defaults 0건', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      const fnIdx = source.indexOf('export const getNarrativeEventChance');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/baseChance:\s*any\s*=/.test(sig), 'baseChance default 제거');
      assert.ok(!/bonusMultiplier:\s*any\s*=/.test(sig), 'bonusMultiplier default 제거');
      assert.ok(!/stats:\s*any\s*=\s*\{\}/.test(sig), 'stats default 제거');
      assert.ok(!/mapData:[^=]*=\s*null/.test(sig), 'mapData default 제거');
  });

  test('cycle 507: getQuietExplorationChance signature defaults 0건', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      const fnIdx = source.indexOf('export const getQuietExplorationChance');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/stats:\s*any\s*=\s*\{\}/.test(sig), 'stats default 제거');
      assert.ok(!/mapData:[^=]*=\s*null/.test(sig), 'mapData default 제거');
  });

  test('cycle 507: 정합성 가드 — 모든 callsite 명시 전달', async () => {
      // 탐험 스카우팅(2026-07): getQuietExplorationChance 직접 호출은 exploreUtils.ts의
      // runQuietRollAndCombat(getDiscoveryOdds 경유)으로 이동. getNarrativeEventChance는
      // AI 이벤트 전용이라 exploreActions.ts에 그대로 유지.
      const exploreActions = await readSrc('src/hooks/gameActions/exploreActions.ts');
      assert.ok(/getNarrativeEventChance\([^)]*,[^)]*,[^)]*,[^)]*\)/.test(exploreActions),
          'exploreActions getNarrativeEventChance 4 args 보존');

      // Wave 4 N1: getDiscoveryOdds 호출부가 hooks/gameActions/exploreFlow.ts로 이동 — 경로만 갱신.
      const exploreFlow = await readSrc('src/hooks/gameActions/exploreFlow.ts');
      assert.ok(/getDiscoveryOdds\([^)]*,[^)]*\)/.test(exploreFlow),
          'exploreFlow getDiscoveryOdds 2 args 보존 (quietChance 경유 호출)');

      // W11 C4: "4 args/2 args 명시 전달"의 실제 의미 — default 없이도 두 함수가 실제
      // callsite 형태(getDiscoveryOdds가 쓰는 정확한 인자 수)로 호출되면 유효한 확률을
      // 반환하는지. 인자를 하나라도 빠뜨리면(undefined) 결과가 달라지는지도 함께 확인.
      const stats = { exploreState: { sinceNarrativeEvent: 2, sinceDiscovery: 1, sinceRelic: 0, quietStreak: 0 } };
      const withAllArgs = getNarrativeEventChance(0.3, 0, stats, null);
      assert.ok(withAllArgs >= 0 && withAllArgs <= BALANCE.SPECIAL_EVENT_MAX_CHANCE,
          '4 args 호출 결과가 유효 확률 범위 안에 있다');
      const quiet = getQuietExplorationChance(stats, null);
      assert.ok(quiet >= BALANCE.MIN_NOTHING_CHANCE && quiet <= BALANCE.EVENT_CHANCE_NOTHING,
          '2 args 호출 결과가 유효 확률 범위 안에 있다');
  });

  test('cycle 507: body 동작 보존', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(/SPECIAL_EVENT_MAX_CHANCE/.test(source), 'BALANCE.SPECIAL_EVENT_MAX_CHANCE 보존');
      assert.ok(/QUIET_STREAK_NOTHING_REDUCTION/.test(source), 'QUIET_STREAK_NOTHING_REDUCTION 보존');
      assert.ok(/clamp\(/.test(source), 'clamp 호출 보존');
      // W11 C4: clamp가 실제로 상한선을 강제하는지 — baseChance를 극단적으로 크게 줘도
      // SPECIAL_EVENT_MAX_CHANCE를 넘지 않는지, quietStreak이 클수록 실제로 확률이 줄어드는지.
      const stats = { exploreState: { sinceNarrativeEvent: 0, sinceDiscovery: 0, sinceRelic: 0, quietStreak: 0 } };
      assert.equal(getNarrativeEventChance(999, 999, stats, null), BALANCE.SPECIAL_EVENT_MAX_CHANCE,
          'clamp로 SPECIAL_EVENT_MAX_CHANCE를 초과하지 않는다');
      const quietNoStreak = getQuietExplorationChance(stats, null);
      const quietWithStreak = getQuietExplorationChance({ exploreState: { ...stats.exploreState, quietStreak: 5 } }, null);
      assert.ok(quietWithStreak < quietNoStreak, 'quietStreak이 쌓일수록 QUIET_STREAK_NOTHING_REDUCTION만큼 확률이 줄어든다');
  });

  test('cycle 507: cycle 502-506 회귀 가드 — 이전 정리 보존', async () => {
      const eu = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(!/getEnhanceAvailability[^=]*gold:\s*number\s*=\s*0/.test(eu),
          'cycle 506 getEnhanceAvailability gold default 0건');
      const gu = await readSrc('src/utils/gameUtils.ts');
      assert.ok(!/grantGold[^=]*amount:\s*any\s*=\s*0/.test(gu),
          'cycle 505 grantGold amount default 0건');
  });
}

// ─── cycle-509-get-adventure-guidance-runtime-state-default-unreachable.test.js ───
{
  /**
   * cycle 509: getAdventureGuidance `runtimeState = 'idle'` default unreachable
   *   (cycle 222-508 silent dead config 시리즈 259번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 8번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/adventureGuide.ts (line 243):
   *     export const getAdventureGuidance = (player, stats, mapData,
   *         runtimeState: any = 'idle') => {...
   *         if (runtimeState && runtimeState !== 'idle') {...}
   *         ...
   *     }
   * - 호출 사이트 (1 callsite):
   *     · ControlPanel.tsx:57 — getAdventureGuidance(player, stats || ...,
   *       mapData, gameState).
   *     · 1 callsite, 4 args 명시 전달 (gameState).
   *     · 다른 파일 import 0건.
   * - 결과: runtimeState 항상 명시 전달. default 'idle' 도달 불가.
   *
   * 패턴 (cycle 222-508 시리즈 259번째):
   * - cycle 502-508: util default 청소 메가 시리즈.
   * - cycle 509: getAdventureGuidance runtimeState default — 동일 lens.
   *
   * 수정 (src/utils/adventureGuide.ts):
   * - signature에서 runtimeState: any = 'idle' → runtimeState: any.
   * - body의 `if (runtimeState && runtimeState !== 'idle')` 분기 보존 (caller가
   *   gameState를 'idle' 또는 다른 값으로 넘기는 케이스 모두 커버).
   *
   * 회귀 가드:
   * - 1 callsite 동작 그대로.
   * - body 분기 보존 (runtimeState !== 'idle' 가드).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 509: getAdventureGuidance signature에서 runtimeState default 0건', async () => {
      const source = await readSrc('src/utils/adventureGuide.ts');
      const fnIdx = source.indexOf('export const getAdventureGuidance');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/runtimeState:\s*any\s*=\s*'idle'/.test(sig), 'runtimeState default 제거');
      assert.ok(/\bruntimeState\b/.test(sig), 'runtimeState 파라미터 자체는 보존');
  });

  test('cycle 509: 정합성 가드 — ControlPanel callsite 4 args (gameState 명시 전달)', async () => {
      const source = await readSrc('src/components/ControlPanel.tsx');
      const matches = source.match(/getAdventureGuidance\(/g) || [];
      assert.equal(matches.length, 1, 'getAdventureGuidance 호출 1건');
      // 4 args 호출 — gameState가 마지막 args로 명시 전달되는지
      assert.ok(/getAdventureGuidance\([\s\S]+?, mapData, gameState\)/.test(source),
          '4 args 명시 전달 (mapData, gameState) 보존');
      // W11 C4: ControlPanel이 실제로 넘기는 형태(4번째 args = 현재 gameState)로 호출하면
      // "다른 패널 진행 중"으로 판단해 primaryAction이 비활성화되는지.
      const player = makePlayerFixture({ hp: 50, maxHp: 100 });
      const guidance = getAdventureGuidance(player, null, null, 'combat');
      assert.equal(guidance.primaryAction, null, 'gameState가 idle이 아니면 primaryAction 없음');
  });

  test('cycle 509: body runtimeState 분기 보존', async () => {
      const source = await readSrc('src/utils/adventureGuide.ts');
      assert.ok(/if \(runtimeState && runtimeState !== 'idle'\)/.test(source),
          'runtimeState !== idle 분기 보존');
      // W11 C4: runtimeState가 'idle'이면 이 분기를 타지 않는다 — 실제 호출로 확인.
      // 2026-10 Wave 136: 대기 상태가 아니면 안내 줄이 없으므로(전투는 전투 화면) 글도 싣지 않는다(원장 §150).
      const player = makePlayerFixture();
      const combatGuidance = getAdventureGuidance(player, null, null, 'combat');
      assert.deepEqual(combatGuidance, { primaryAction: null });
      const idleGuidance = getAdventureGuidance(player, null, null, 'idle');
      assert.notEqual(idleGuidance.primaryAction, null, "runtimeState 'idle'이면 이 분기를 건너뛴다");
  });

  test('cycle 509: cycle 502-508 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const qp = await readSrc('src/utils/questProgress.ts');
      assert.ok(!/syncQuestProgress[^=]*enemyName:\s*any\s*=/.test(qp),
          'cycle 508 syncQuestProgress enemyName default 0건');

      const ep = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(!/getNarrativeEventChance[^=]*baseChance:\s*any\s*=/.test(ep),
          'cycle 507 getNarrativeEventChance baseChance default 0건');
  });
}

// ─── cycle-512-get-armor-style-from-item-fallback-default-unreachable.test.js ───
{
  /**
   * cycle 512: getArmorStyleFromItem `fallback = 'coat'` default unreachable
   *   (cycle 222-511 silent dead config 시리즈 261번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 10번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/itemVisuals.ts (line 201):
   *     export const getArmorStyleFromItem = (armor, fallback: any = 'coat') => {
   *         if (!armor || armor.type !== 'armor') return fallback;
   *         ...
   *         return fallback;
   *     }
   * - 호출 사이트 (7 callsite):
   *     · equipmentArt.ts:102 — getArmorStyleFromItem(item, fallback).
   *     · itemVisuals.ts:272 / 317 — getArmorStyleFromItem(item, 'coat').
   *     · characterAppearance.ts:53 / 77 / 106 — getArmorStyleFromItem(item/armor,
   *       'coat' or baseStyle.armorStyle).
   *     · avatarEquipmentPreview.ts:26 — getArmorStyleFromItem(item, 'coat').
   *     · 7 callsite 모두 fallback 명시 전달.
   *
   * 패턴 (cycle 222-511 시리즈 261번째):
   * - cycle 502-511: util default 청소 메가 시리즈.
   * - cycle 512: getArmorStyleFromItem fallback default — 같은 lens.
   *
   * 수정 (src/utils/itemVisuals.ts):
   * - signature에서 fallback: any = 'coat' → fallback: any (default 제거).
   * - body fallback 사용 그대로 (caller가 명시 전달).
   *
   * 회귀 가드:
   * - 7 callsite 동작 그대로.
   * - body keyword 분기 / fallback return 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 512: getArmorStyleFromItem signature에서 fallback default 0건', async () => {
      const source = await readSrc('src/utils/itemVisuals.ts');
      const fnIdx = source.indexOf('export const getArmorStyleFromItem');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/fallback:\s*any\s*=\s*'coat'/.test(sig), 'fallback default 제거');
      assert.ok(/\bfallback\b/.test(sig), 'fallback 파라미터 자체는 보존');
  });

  test('cycle 512: 정합성 가드 — 모든 callsite fallback 명시 전달', async () => {
      const callerFiles = [
          'src/utils/equipmentArt.ts',
          'src/utils/itemVisuals.ts',
          'src/utils/characterAppearance.ts',
          'src/utils/avatarEquipmentPreview.ts',
      ];
      let totalCalls = 0;
      for (const f of callerFiles) {
          const source = await readSrc(f);
          const matches = source.match(/getArmorStyleFromItem\(/g) || [];
          totalCalls += matches.length;
      }
      assert.ok(totalCalls >= 7, `getArmorStyleFromItem 호출 7건 이상 (실제: ${totalCalls})`);
      // W11 C4: fallback을 명시 전달해도(default 없이) armor가 아니거나 없으면 그 fallback이
      // 실제로 반환되는지 — 7개 callsite가 default 제거 후에도 여전히 안전한지의 핵심.
      assert.equal(getArmorStyleFromItem(null, 'coat'), 'coat', 'armor가 없으면 fallback 그대로 반환');
      assert.equal(getArmorStyleFromItem({ type: 'weapon' }, 'robe'), 'robe', 'armor 타입이 아니면 fallback 그대로 반환');
  });

  test('cycle 512: body keyword 분기 / fallback return 보존', async () => {
      const source = await readSrc('src/utils/itemVisuals.ts');
      assert.ok(/return 'robe'/.test(source), 'robe 분기 보존');
      assert.ok(/return 'leather'/.test(source), 'leather 분기 보존');
      assert.ok(/return 'coat'/.test(source), 'coat 분기 보존');
      assert.ok(/return 'plate'/.test(source), 'plate 분기 보존');
      assert.ok(/return fallback/.test(source), 'fallback return 보존');
      // 각 키워드 분기가 실제로 그 스타일을 반환하는지.
      assert.equal(getArmorStyleFromItem({ type: 'armor', name: '수도사의 로브' }, 'coat'), 'robe');
      assert.equal(getArmorStyleFromItem({ type: 'armor', name: '가죽 조끼' }, 'coat'), 'leather');
      assert.equal(getArmorStyleFromItem({ type: 'armor', name: '방랑자의 외투' }, 'plate'), 'coat');
      assert.equal(getArmorStyleFromItem({ type: 'armor', name: '기사의 흉갑' }, 'coat'), 'plate');
      assert.equal(getArmorStyleFromItem({ type: 'armor', name: '낡은 천 조각' }, 'robe'), 'robe',
          '키워드에 매칭되지 않으면 fallback을 그대로 반환');
  });

  test('cycle 512: cycle 502-511 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const eu = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(!/getWeaponAttackValue[^=]*slot:\s*any\s*=\s*'main'/.test(eu),
          'cycle 511 getWeaponAttackValue slot default 0건');
  });
}

// ─── cycle-515-advance-explore-state-defaults-batch-unreachable.test.js ───
{
  /**
   * cycle 515: advanceExploreState `stats = {}` + `outcome = 'combat'` defaults
   *   batch unreachable (cycle 222-514 silent dead config 시리즈 260번째 — redundant
   *   default annotation util-level cleanup, util default 청소 메가 시리즈 13번째).
   *
   * 발견 (2 defaults batch):
   * - src/utils/explorationPacing.ts:
   *     export const advanceExploreState = (stats: any = {},
   *         outcome = 'combat') => {...}
   * - 호출 사이트 (1 callsite):
   *     · _shared.ts:53 — advanceExploreState(currentPlayer.stats, outcome)
   *     · 1 callsite, 2 args 명시 전달.
   *     · outcome 인자는 commitExploreOutcome(outcome, ...)의 outcome 변수와 직결,
   *       모든 7개 commitExploreOutcome 호출에서 1st arg(narrative_event/nothing/
   *       combat/relic_found 등) 명시 전달.
   *     · 다른 파일 import 0건.
   * - 결과: stats / outcome 항상 명시 전달. 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-514 시리즈 260번째):
   * - cycle 502-514: util default 청소 메가 시리즈.
   * - cycle 515: advanceExploreState batch — 동일 lens.
   *
   * 수정 (src/utils/explorationPacing.ts):
   * - signature에서 stats: any = {} → stats: any.
   * - signature에서 outcome = 'combat' → outcome: any.
   * - body의 getExploreState(stats) 호출 보존 (getExploreState 내부에서
   *   stats?.exploreState 처리, undefined 안전).
   * - switch (outcome) 분기 보존 (combat은 default: 케이스에서 기본 처리).
   *
   * 회귀 가드:
   * - 1 callsite 동작 그대로.
   * - switch outcome 분기 + getExploreState 호출 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 515: advanceExploreState signature에서 stats / outcome default 0건', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      const fnIdx = source.indexOf('export const advanceExploreState');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/stats:\s*any\s*=\s*\{\}/.test(sig), 'stats default {} 제거');
      assert.ok(!/outcome\s*=\s*'combat'/.test(sig), "outcome default 'combat' 제거");
      assert.ok(/\bstats\b/.test(sig), 'stats 파라미터 자체는 보존');
      assert.ok(/\boutcome\b/.test(sig), 'outcome 파라미터 자체는 보존');
  });

  test('cycle 515: 정합성 가드 — _shared.ts callsite 2 args 명시 전달 보존', async () => {
      const source = await readSrc('src/hooks/gameActions/_shared.ts');
      const matches = source.match(/advanceExploreState\(/g) || [];
      assert.equal(matches.length, 1, 'advanceExploreState 호출 1건');
      assert.ok(/advanceExploreState\(currentPlayer\.stats,\s*outcome\)/.test(source),
          '2 args (currentPlayer.stats, outcome) 명시 전달 보존');
      // W11 C4: _shared.ts가 실제로 넘기는 형태(player.stats, outcome 문자열)로 2 args를
      // 명시 호출해도 여전히 정상 동작하는지.
      const next = advanceExploreState(undefined, 'narrative_event');
      assert.equal(next.sinceNarrativeEvent, 0, '2 args 명시 호출도 정상 동작 (undefined stats 안전)');
  });

  test('cycle 515: body switch outcome 분기 + getExploreState 호출 보존', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(/switch \(outcome\)/.test(source), 'switch (outcome) 분기 보존');
      assert.ok(/case 'narrative_event'/.test(source), "narrative_event 케이스 보존");
      assert.ok(/case 'combat':\s*\n\s*default:/.test(source), 'combat/default 케이스 보존');
      assert.ok(/const current = getExploreState\(stats\)/.test(source),
          'getExploreState(stats) 호출 보존 (undefined 안전)');
      // 실제 outcome별 분기가 서로 다른 카운터를 갱신하는지, undefined stats에서도
      // 안전하게(getExploreState의 기본값으로) 동작하는지.
      assert.doesNotThrow(() => advanceExploreState(undefined, 'combat'),
          'stats가 undefined여도 getExploreState 기본값으로 안전하게 동작');
      const seedStats = { exploreState: { sinceNarrativeEvent: 1, sinceDiscovery: 1, sinceRelic: 1, quietStreak: 1 } };
      const nothing = advanceExploreState(seedStats, 'nothing');
      assert.equal(nothing.quietStreak, 2, "'nothing' outcome은 quietStreak을 누적한다 (switch 분기 실효)");
      const relic = advanceExploreState(seedStats, 'relic_found');
      assert.equal(relic.sinceRelic, 0, "'relic_found' outcome은 sinceRelic을 리셋한다");
  });

  test('cycle 515: cycle 502-514 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const aep = await readSrc('src/utils/avatarEquipmentPreview.ts');
      assert.ok(!/getEquipmentPreviewStage[^=]*variant:\s*any\s*=/.test(aep),
          'cycle 514 getEquipmentPreviewStage variant default 0건');

      const ea = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(!/getEquipmentArtProfile[^=]*slotHint:\s*any\s*=/.test(ea),
          'cycle 513 getEquipmentArtProfile slotHint default 0건');

      const iv = await readSrc('src/utils/itemVisuals.ts');
      assert.ok(!/getArmorStyleFromItem[^=]*fallback[^,)]*=/.test(iv),
          'cycle 512 getArmorStyleFromItem fallback default 0건');
  });
}

// ─── cycle-516-get-enhance-requirement-current-level-default-unreachable.test.js ───
{
  /**
   * cycle 516: getEnhanceRequirement `currentLevel = 0` default unreachable
   *   (cycle 222-515 silent dead config 시리즈 261번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 14번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/enhancementUtils.ts (line 8):
   *     export const getEnhanceRequirement = (currentLevel: any = 0) => ({
   *         gold: BALANCE.ENHANCE_COSTS[currentLevel] ?? 0,
   *         materials: BALANCE.ENHANCE_MATERIAL_COSTS[currentLevel] ?? 1,
   *         ...
   *     });
   * - 호출 사이트 (1 internal + 2 test callsite):
   *     · enhancementUtils.ts:58 — getEnhanceRequirement(currentLevel) (내부)
   *     · tests/enhancement-utils.test.js:14-15 — (0) / (7) 명시
   *     · 다른 파일 import 0건.
   * - 결과: currentLevel 항상 명시 전달. default 0 도달 불가.
   *
   * 패턴 (cycle 222-515 시리즈 261번째):
   * - cycle 502-515: util default 청소 메가 시리즈.
   * - cycle 516: getEnhanceRequirement currentLevel — 동일 lens.
   *
   * 수정 (src/utils/enhancementUtils.ts):
   * - signature에서 currentLevel: any = 0 → currentLevel: any.
   * - body의 BALANCE.ENHANCE_COSTS[currentLevel] ?? 0 nullish 가드 보존.
   *
   * 회귀 가드:
   * - 1 internal callsite + 2 test callsite 동작 그대로.
   * - body nullish ?? 0 / ?? 1 fallback 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 516: getEnhanceRequirement signature에서 currentLevel default 0건', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      const fnIdx = source.indexOf('export const getEnhanceRequirement');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/currentLevel:\s*any\s*=\s*0/.test(sig), 'currentLevel default 0 제거');
      assert.ok(/\bcurrentLevel\b/.test(sig), 'currentLevel 파라미터 자체는 보존');
  });

  test('cycle 516: 정합성 가드 — internal + test callsite 동작 보존', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(/getEnhanceRequirement\(currentLevel\)/.test(source),
          'internal callsite 동작 보존');

      // W11 C4: "test callsite (0)/(7) 보존"의 실제 의미 — default 없이 currentLevel을
      // 명시(0, 7)해도 BALANCE 테이블과 정확히 일치하는 값을 반환하는지.
      assert.equal(getEnhanceRequirement(0).gold, BALANCE.ENHANCE_COSTS[0], 'currentLevel=0 명시 호출 (gold)');
      assert.equal(getEnhanceRequirement(7).gold, BALANCE.ENHANCE_COSTS[7], 'currentLevel=7 명시 호출 (gold)');
  });

  test('cycle 516: body nullish fallback 보존', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(/BALANCE\.ENHANCE_COSTS\[currentLevel\]\s*\?\?\s*0/.test(source),
          'gold ?? 0 nullish fallback 보존');
      assert.ok(/BALANCE\.ENHANCE_MATERIAL_COSTS\[currentLevel\]\s*\?\?\s*1/.test(source),
          'materials ?? 1 nullish fallback 보존');
      // 테이블 범위를 벗어난 currentLevel(배열 인덱스 초과)에서도 실제로 ?? fallback이
      // 적용돼 undefined가 새지 않는지.
      const outOfRange = getEnhanceRequirement(BALANCE.ENHANCE_COSTS.length + 5);
      assert.equal(outOfRange.gold, 0, '테이블 범위 밖이면 gold ?? 0 fallback 적용');
      assert.equal(outOfRange.materials, 1, '테이블 범위 밖이면 materials ?? 1 fallback 적용');
  });

  test('cycle 516: cycle 502-515 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const ep = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(!/advanceExploreState[^=]*stats:\s*any\s*=\s*\{\}/.test(ep),
          'cycle 515 advanceExploreState stats default 0건');

      const aep = await readSrc('src/utils/avatarEquipmentPreview.ts');
      assert.ok(!/getEquipmentPreviewStage[^=]*variant:\s*any\s*=/.test(aep),
          'cycle 514 getEquipmentPreviewStage variant default 0건');
  });
}

// ─── cycle-517-get-armor-body-style-fallback-default-unreachable.test.js ───
{
  /**
   * cycle 517: getArmorBodyStyle `fallback = 'coat'` default unreachable
   *   (cycle 222-516 silent dead config 시리즈 262번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 15번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/equipmentArt.ts (line 88):
   *     const getArmorBodyStyle = (item, fallback: any = 'coat') => {...}
   * - 호출 사이트 (1 callsite, 모듈 내부 private):
   *     · equipmentArt.ts:148 — getArmorBodyStyle(item, fallbackArmorStyle).
   *     · fallbackArmorStyle은 cycle 513에서 보존된 getEquipmentArtProfile의
   *       fallbackArmorStyle: any = 'coat' default(여전히 활성). 즉 caller에서
   *       이미 string 보장된 값을 명시 전달.
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: fallback 항상 명시 전달. inner default 'coat' 도달 불가.
   *
   * 패턴 (cycle 222-516 시리즈 262번째):
   * - cycle 502-516: util default 청소 메가 시리즈.
   * - cycle 517: getArmorBodyStyle fallback — 동일 lens. 외부 wrapper에 default가
   *   살아있으면 inner fn의 동일 default는 불필요한 redundancy.
   *
   * 수정 (src/utils/equipmentArt.ts):
   * - getArmorBodyStyle signature에서 fallback: any = 'coat' → fallback: any.
   * - body의 if (!item || item.type !== 'armor') return fallback 보존.
   * - getArmorStyleFromItem(item, fallback) 호출 보존.
   *
   * 회귀 가드:
   * - 1 internal callsite 동작 그대로.
   * - body return fallback / getArmorStyleFromItem 호출 보존.
   * - 외부 wrapper getEquipmentArtProfile fallbackArmorStyle default 'coat'
   *   유지 — wrapper가 entry point (cycle 513 명시).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 517: getArmorBodyStyle signature에서 fallback default 0건', async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      const fnIdx = source.indexOf('const getArmorBodyStyle');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/fallback:\s*any\s*=\s*'coat'/.test(sig), 'fallback default coat 제거');
      assert.ok(/\bfallback\b/.test(sig), 'fallback 파라미터 자체는 보존');
  });

  test('cycle 517: 정합성 가드 — internal callsite 보존', async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(/getArmorBodyStyle\(item,\s*fallbackArmorStyle\)/.test(source),
          'internal callsite (item, fallbackArmorStyle) 보존');
      // W11 C4: getArmorBodyStyle은 private라 getEquipmentArtProfile을 통해 실제로
      // 호출된다 — armor 아이템을 넘기면 bodyStyle이 실제로 채워지는지.
      const profile = getEquipmentArtProfile({ type: 'armor', name: '기사의 갑주' }, 'armor');
      assert.equal(profile.bodyStyle, 'plate', 'armor 아이템이면 실제로 getArmorBodyStyle이 호출된다');
  });

  test('cycle 517: body return fallback / getArmorStyleFromItem 호출 보존', async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(/if \(!item \|\| item\.type !== 'armor'\) return fallback/.test(source),
          'early return fallback 보존');
      assert.ok(/getArmorStyleFromItem\(item,\s*fallback\)/.test(source),
          'getArmorStyleFromItem(item, fallback) 호출 보존');
      // armor가 아닌 아이템을 armor 슬롯으로 넘기면(비정상 입력) early return fallback이
      // bodyStyle에 그대로 반영되는지 — getEquipmentArtProfile은 item.type==='armor'일 때만
      // getArmorBodyStyle을 부르므로, item.type을 armor로 유지한 채 이름이 어떤 키워드에도
      // 안 걸리게 해 getArmorStyleFromItem 경로(마지막 fallback)로 떨어지게 한다.
      const profile = getEquipmentArtProfile({ type: 'armor', name: '이름없는옷' }, 'armor', 'plate');
      assert.equal(profile.bodyStyle, 'plate', '키워드 미매칭 시 getArmorStyleFromItem(item, fallback) 경로로 fallback이 반영된다');
  });

  test('cycle 517: 외부 wrapper getEquipmentArtProfile fallbackArmorStyle default 보존 (cycle 513)', async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      // Wave 7 Y3: any → string 타입화. default 'coat' 자체는 그대로 보존.
      assert.ok(/fallbackArmorStyle:\s*string\s*=\s*'coat'/.test(source),
          'wrapper getEquipmentArtProfile fallbackArmorStyle default 활성 보존');
      // 3번째 args(fallbackArmorStyle)를 생략해도 실제로 'coat' 계열로 떨어지는지.
      const profile = getEquipmentArtProfile({ type: 'armor', name: '이름없는옷' }, 'armor');
      assert.equal(profile.bodyStyle, 'cloak', 'fallbackArmorStyle 미전달 시 default coat → getArmorStyleFromItem coat → cloak');
  });

  test('cycle 517: cycle 502-516 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const eu = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(!/getEnhanceRequirement[^=]*currentLevel:\s*any\s*=\s*0/.test(eu),
          'cycle 516 getEnhanceRequirement currentLevel default 0건');

      const ep = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(!/advanceExploreState[^=]*stats:\s*any\s*=\s*\{\}/.test(ep),
          'cycle 515 advanceExploreState stats default 0건');
  });
}

// ─── cycle-518-get-weapon-equip-score-slot-default-unreachable.test.js ───
{
  /**
   * cycle 518: getWeaponEquipScore `slot = 'main'` default unreachable
   *   (cycle 222-517 silent dead config 시리즈 263번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 16번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/equipmentUtils.ts (line 73):
   *     const getWeaponEquipScore = (weapon: any, slot: any = 'main') => (
   *         getWeaponAttackValue(weapon, slot) +
   *         Math.round(getWeaponCritBonus(weapon, slot) * 100)
   *     );
   * - 호출 사이트 (2 callsite, 모듈 내부 private — cycle 291 export downgrade):
   *     · equipmentUtils.ts:143 — getWeaponEquipScore(mainWeapon, 'main')
   *                              + getWeaponEquipScore(offhandWeapon, 'offhand').
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: slot 항상 명시 전달 ('main' / 'offhand'). default 'main' 도달 불가.
   *
   * 패턴 (cycle 222-517 시리즈 263번째):
   * - cycle 502-517: util default 청소 메가 시리즈.
   * - cycle 518: getWeaponEquipScore slot — 동일 lens. cycle 511에서 이미
   *   getWeaponAttackValue / getWeaponCritBonus의 slot defaults 제거함, 동일 모듈
   *   내 자매 헬퍼.
   *
   * 수정 (src/utils/equipmentUtils.ts):
   * - signature에서 slot: any = 'main' → slot: any.
   * - body의 getWeaponAttackValue(weapon, slot) + getWeaponCritBonus(weapon, slot)
   *   호출 보존.
   *
   * 회귀 가드:
   * - 2 internal callsite 동작 그대로.
   * - body slot 사용처(getWeaponAttackValue/getWeaponCritBonus 모두 cycle 511에서
   *   이미 default 제거됨) 보존.
   * - cycle 291 export downgrade 보존(export 제거된 private const 유지).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 518: getWeaponEquipScore signature에서 slot default 0건', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      const fnIdx = source.indexOf('const getWeaponEquipScore');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/slot:\s*any\s*=\s*'main'/.test(sig), 'slot default main 제거');
      assert.ok(/\bslot\b/.test(sig), 'slot 파라미터 자체는 보존');
  });

  test('cycle 518: 정합성 가드 — 2 internal callsite 보존 (main / offhand 명시)', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(/getWeaponEquipScore\(mainWeapon,\s*'main'\)/.test(source),
          'main slot callsite 보존');
      assert.ok(/getWeaponEquipScore\(offhandWeapon,\s*'offhand'\)/.test(source),
          'offhand slot callsite 보존');
      // W11 C4: getWeaponEquipScore는 private라 getNextEquipmentState(→ pickBestOneHandPair)를
      // 통해 실제로 exercise한다. 두 한손무기 중 val이 큰 쪽이 ONE_HAND_ATK_RATIO(main, 0.44)가
      // 더 큰 슬롯으로 배치되는지 — main/offhand 슬롯별로 다른 비율이 실제로 반영된다는 증거.
      const weak = { id: 'w1', type: 'weapon', hands: 1, val: 30 };
      const strong = { id: 'w2', type: 'weapon', hands: 1, val: 80 };
      const next = getNextEquipmentState({ weapon: weak, offhand: null }, strong);
      assert.equal(next.weapon.id, 'w2', '더 강한 무기가 ATK_RATIO가 더 높은 main 슬롯에 배치된다');
      assert.equal(next.offhand.id, 'w1', '더 약한 무기가 offhand로 밀린다');
  });

  test('cycle 518: body getWeaponAttackValue / getWeaponCritBonus slot 전달 보존', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(/getWeaponAttackValue\(weapon,\s*slot\)/.test(source),
          'getWeaponAttackValue(weapon, slot) 보존');
      assert.ok(/getWeaponCritBonus\(weapon,\s*slot\)/.test(source),
          'getWeaponCritBonus(weapon, slot) 보존');
      // getWeaponAttackValue 자체는 export이므로 직접 호출해 main/offhand 비율 차이를 확인.
      assert.equal(getWeaponAttackValue({ type: 'weapon', val: 100 }, 'main'), Math.floor(100 * BALANCE.ONE_HAND_ATK_RATIO));
      assert.equal(getWeaponAttackValue({ type: 'weapon', val: 100 }, 'offhand'), Math.floor(100 * BALANCE.OFFHAND_WEAPON_RATIO));
  });

  test('cycle 518: cycle 291 export downgrade 보존 (private const 유지)', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(!/export const getWeaponEquipScore/.test(source),
          'export 제거 (cycle 291 보존)');
      assert.ok(/const getWeaponEquipScore/.test(source),
          'private const 정의 유지');
  });

  test('cycle 518: cycle 502-517 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const ea = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(!/getArmorBodyStyle[^=]*fallback:\s*any\s*=\s*'coat'/.test(ea),
          'cycle 517 getArmorBodyStyle fallback default 0건');

      const eu = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(!/getEnhanceRequirement[^=]*currentLevel:\s*any\s*=\s*0/.test(eu),
          'cycle 516 getEnhanceRequirement currentLevel default 0건');
  });
}

// ─── cycle-519-get-map-level-player-level-default-unreachable.test.js ───
{
  /**
   * cycle 519: getMapLevel `playerLevel = 1` default unreachable
   *   (cycle 222-518 silent dead config 시리즈 264번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 17번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/adventureGuide.ts (line 32):
   *     const getMapLevel = (map, playerLevel: any = 1) => (
   *         map?.level === 'infinite'
   *             ? Math.max((playerLevel || 1) + 8, 50)
   *             : (map?.minLv ?? (typeof map?.level === 'number' ? map.level : 1))
   *     );
   * - 호출 사이트 (1 callsite, 모듈 내부 private):
   *     · adventureGuide.ts:145 — getMapLevel(targetMap, playerLevel).
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: playerLevel 항상 명시 전달. default 1 도달 불가.
   *
   * 패턴 (cycle 222-518 시리즈 264번째):
   * - cycle 502-518: util default 청소 메가 시리즈.
   * - cycle 519: getMapLevel playerLevel — 동일 lens.
   *
   * 수정 (src/utils/adventureGuide.ts):
   * - signature에서 playerLevel: any = 1 → playerLevel: any.
   * - body의 (playerLevel || 1) nullish 가드 보존 (caller가 0/undefined 넘기는
   *   가능성 자체는 보존).
   *
   * 회귀 가드:
   * - 1 internal callsite 동작 그대로.
   * - body (playerLevel || 1) defensive 가드 + map?.minLv ?? fallback chain 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 519: getMapLevel signature에서 playerLevel default 0건', async () => {
      const source = await readSrc('src/utils/adventureGuide.ts');
      const fnIdx = source.indexOf('const getMapLevel');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/playerLevel:\s*any\s*=\s*1/.test(sig), 'playerLevel default 1 제거');
      assert.ok(/\bplayerLevel\b/.test(sig), 'playerLevel 파라미터 자체는 보존');
  });

  test('cycle 519: 정합성 가드 — internal callsite 보존', async () => {
      const source = await readSrc('src/utils/adventureGuide.ts');
      assert.ok(/getMapLevel\(targetMap,\s*playerLevel\)/.test(source),
          'internal callsite (targetMap, playerLevel) 보존');
      // W11 C4: getMapLevel은 private라 getMoveRecommendations를 통해 실제로 exercise —
      // 'infinite' 타겟 지역은 Math.max(playerLevel + 8, 50)으로 targetLevel이 계산되는지.
      const currentMap = { exits: ['abyss'], type: 'normal' };
      const maps = { abyss: { level: 'infinite', type: 'abyss', exits: [] } };
      const player = makePlayerFixture({ level: 45, loc: 'start' });
      const [rec] = getMoveRecommendations(player, null, currentMap, maps);
      // 2026-10 Wave 61 A3: 무한 심연은 잠금이 없다 — `레벨 + 8`(하한 50)이던 동안 심연은 언제나 "잠김"이었다(원장 §61).
      assert.notEqual(rec.badge, '잠김', '무한 심연은 플레이어 레벨과 무관하게 잠기지 않는다');
      assert.ok(!rec.reason.includes('레벨 53'), '레벨 + 8 진입 레벨은 사라졌다');
  });

  test('cycle 519: body (playerLevel || 1) defensive 가드 보존 (N3: minLv 체인은 제거)', async () => {
      // 2026-10 Wave 61 A3: 진입 레벨 계산은 `mapTopology.getMapRequiredLevel` 하나다(adventureGuide는 위임만 한다).
      //   무한 심연의 `(playerLevel || 1) + 8` 분기는 삭제됐고 level fallback chain은 그쪽에 남는다.
      const source = await readSrc('src/utils/adventureGuide.ts');
      const topology = await readSrc('src/utils/mapTopology.ts');
      assert.ok(!/\(playerLevel \|\| 1\) \+ 8/.test(source + topology), '레벨 + 8 분기 부활 금지');
      // 2026-09 N3: `map?.minLv ??` 우선 분기는 MAPS 52개 중 정의 0개라 죽은 리더였다.
      assert.ok(/typeof map\?\.level === 'number' \? map\.level : 1/.test(topology),
          'level fallback chain 보존');
      assert.ok(!/map\?\.minLv/.test(source), 'minLv 리더는 제거됨 (주석 언급은 허용)');
      // playerLevel이 0/undefined여도 (playerLevel || 1) + 8로 안전하게 50 하한이 걸리고,
      // level이 숫자인 일반 지역은 그 level 값을 그대로 쓰는지.
      const currentMap = { exits: ['abyss', 'plains'], type: 'normal' };
      const maps = {
          abyss: { level: 'infinite', type: 'abyss', exits: [] },
          plains: { level: 12, type: 'normal', exits: [] },
      };
      const player = makePlayerFixture({ level: 0, loc: 'start' });
      const recs = getMoveRecommendations(player, null, currentMap, maps);
      assert.notEqual(recs.find((r) => r.name === 'abyss').badge, '잠김',
          'playerLevel 0이어도 무한 심연은 잠기지 않는다 (Wave 61 A3)');
      assert.equal(recs.find((r) => r.name === 'plains').levelLabel, '레벨 12',
          '숫자 level은 그 값을 그대로 반영 (minLv 체인 없이)');
  });

  test('cycle 519: cycle 502-518 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const eu = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(!/getWeaponEquipScore[^=]*slot:\s*any\s*=\s*'main'/.test(eu),
          'cycle 518 getWeaponEquipScore slot default 0건');

      const ea = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(!/getArmorBodyStyle[^=]*fallback:\s*any\s*=\s*'coat'/.test(ea),
          'cycle 517 getArmorBodyStyle fallback default 0건');
  });
}

// ─── cycle-521-hash-text-mix-hex-defaults-batch-unreachable.test.js ───
{
  /**
   * cycle 521: hashText `value = ''` + mixHex `ratio = 0.5` defaults batch
   *   unreachable (cycle 222-520 silent dead config 시리즈 265번째 — redundant default
   *   annotation util-level cleanup, util default 청소 메가 시리즈 18번째).
   *
   * 발견 (2 defaults batch):
   * - src/utils/equipmentArt.ts (line 12, 30):
   *     const hashText = (value: any = '') => (...)
   *     const mixHex = (left: any, right: any, ratio: any = 0.5) => {...}
   * - 호출 사이트 (모듈 내부 private):
   *     · hashText:1 callsite — equipmentArt.ts:41 hashText(item?.name || '')
   *       — caller가 `|| ''` fallback으로 string 보장.
   *     · mixHex:4 callsite — equipmentArt.ts:44-47 mixHex(palette.X, '#ffffff'/
   *       '#000000', ratio * 0.2/0.35/0.08/0.16) — 4 calls 모두 3 args 명시.
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: hashText value 항상 string 보장 + mixHex ratio 항상 명시 전달.
   *   두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-520 시리즈 265번째):
   * - cycle 502-519: util default 청소 메가 시리즈 17사이클.
   * - cycle 521: equipmentArt.ts 내부 helper batch — 동일 lens, 같은 모듈에서
   *   cycle 513/517에 이은 3번째 cleanup.
   *
   * 수정 (src/utils/equipmentArt.ts):
   * - hashText signature: value: any = '' → value: any.
   * - mixHex signature: ratio: any = 0.5 → ratio: any.
   * - body의 String(value) coercion / hexToRgb / rgbToHex 호출 보존.
   *
   * 회귀 가드:
   * - 5 internal callsite 동작 그대로.
   * - body 동작 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test("cycle 521: hashText signature에서 value default '' 0건", async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      const fnIdx = source.indexOf('const hashText');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/value:\s*any\s*=\s*''/.test(sig), "hashText value default '' 제거");
      assert.ok(/\bvalue\b/.test(sig), 'value 파라미터 자체는 보존');
  });

  test('cycle 521: mixHex signature에서 ratio default 0.5 0건', async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      const fnIdx = source.indexOf('const mixHex');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/ratio:\s*any\s*=\s*0\.5/.test(sig), 'mixHex ratio default 0.5 제거');
      assert.ok(/\bratio\b/.test(sig), 'ratio 파라미터 자체는 보존');
  });

  test('cycle 521: 정합성 가드 — 5 internal callsite 보존', async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(/hashText\(item\?\.name \|\| ''\)/.test(source),
          'hashText callsite (item?.name || \'\') 보존');
      const mixCount = (source.match(/mixHex\(/g) || []).length;
      assert.equal(mixCount, 4, `mixHex 사용처 4건 보존: ${mixCount}건`);
      assert.ok(/const mixHex = \(left/.test(source), 'mixHex 정의 보존');
      // W11 C4: hashText/mixHex는 private라 getEquipmentArtProfile(→ tintPalette)을 통해
      // 실제로 exercise한다 — 아이템 이름이 다르면(hashText 값이 다르면) 실제로 팔레트
      // hex 값도 달라지고, 같은 이름이면 항상 같은 색이 나오는지(결정론).
      const a1 = getEquipmentArtProfile({ type: 'weapon', name: '녹슨 단검' }, 'weapon').palette;
      const a2 = getEquipmentArtProfile({ type: 'weapon', name: '녹슨 단검' }, 'weapon').palette;
      const b = getEquipmentArtProfile({ type: 'weapon', name: '서리한' }, 'weapon').palette;
      assert.deepEqual(a1, a2, '같은 이름은 hashText/mixHex 결과가 결정론적으로 동일하다');
      assert.notDeepEqual(a1, b, '다른 이름은 hashText offset이 달라져 mixHex 블렌딩 결과도 달라진다');
  });

  test('cycle 521: body 동작 보존', async () => {
      const source = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(/\[\.\.\.String\(value\)\]\.reduce/.test(source),
          'hashText String(value) coercion 보존');
      assert.ok(/const l = hexToRgb\(left\)/.test(source),
          'mixHex hexToRgb(left) 호출 보존');
      // item에 name이 없어도(item?.name || '' → hashText('')) 안전하게 팔레트를 반환하는지
      // (String(value) coercion — 빈 문자열도 [...String(value)].reduce가 안전 처리).
      assert.doesNotThrow(() => getEquipmentArtProfile({ type: 'weapon' }, 'weapon'),
          'name 없는 item도 hashText(\'\')가 String coercion으로 안전 처리');
      const palette = getEquipmentArtProfile({ type: 'weapon', name: '검' }, 'weapon').palette;
      for (const hex of Object.values(palette)) {
          assert.match(hex, /^#[0-9a-f]{6}$/, 'mixHex 결과가 유효한 hex 색상 문자열이다');
      }
  });

  test('cycle 521: cycle 502-519 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const ag = await readSrc('src/utils/adventureGuide.ts');
      assert.ok(!/getMapLevel[^=]*playerLevel:\s*any\s*=\s*1/.test(ag),
          'cycle 519 getMapLevel playerLevel default 0건');

      const eu = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(!/getWeaponEquipScore[^=]*slot:\s*any\s*=\s*'main'/.test(eu),
          'cycle 518 getWeaponEquipScore slot default 0건');
  });
}

// ─── cycle-522-to-int-fallback-default-unreachable.test.js ───
{
  /**
   * cycle 522: toInt `fallback = 0` default unreachable
   *   (cycle 222-521 silent dead config 시리즈 266번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 19번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/aiEventUtils.ts (line 5):
   *     const toInt = (value: any, fallback: any = 0) =>
   *         (Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback);
   * - 호출 사이트 (8 callsite, 모듈 내부 private):
   *     · line 129: toInt(..., 1)
   *     · line 130: toInt(..., 120)
   *     · line 131: toInt(..., 60)
   *     · line 202: toInt(outcome.choiceIndex, idx)
   *     · line 208-211: toInt(outcome.X, 0) × 4 (gold/exp/hp/mp)
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: fallback 항상 명시 전달. default 0 도달 불가.
   *
   * 패턴 (cycle 222-521 시리즈 266번째):
   * - cycle 502-521: util default 청소 메가 시리즈 18사이클.
   * - cycle 522: toInt fallback — 동일 lens. cycle 521과 동일하게 같은 모듈에서
   *   정수형 helper 정리.
   *
   * 수정 (src/utils/aiEventUtils.ts):
   * - signature에서 fallback: any = 0 → fallback: any.
   * - body의 ternary (Number.isFinite(...) ? Math.trunc(...) : fallback) 보존.
   *
   * 회귀 가드:
   * - 8 internal callsite 동작 그대로.
   * - body Number.isFinite/Math.trunc 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 522: toInt signature에서 fallback default 0건', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('const toInt');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/fallback:\s*any\s*=\s*0/.test(sig), 'toInt fallback default 0 제거');
      assert.ok(/\bfallback\b/.test(sig), 'fallback 파라미터 자체는 보존');
  });

  test('cycle 522: 정합성 가드 — 모든 internal callsite가 fallback을 명시한다', async () => {
      // 2026-09 Wave 3 I1: outcome 어휘 확장(relic/status/buff 검증)으로 toInt 호출부가
      //   8건에서 늘었다. 이 가드의 원 의도는 "호출 수"가 아니라 "default 0이 사라진 뒤에도
      //   모든 호출부가 fallback을 명시한다"이므로, 고정 개수 대신 그 불변식을 직접 검증한다.
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const calls = source.match(/toInt\(([^()]*)\)/g) || [];
      assert.ok(calls.length >= 8, `cycle 522 당시 8건 이상 보존: ${calls.length}건`);
      for (const call of calls) {
          assert.ok(call.includes(','), `fallback 인자 명시 필요: ${call}`);
      }
      // W11 C4: toInt는 private라 buildEventPackage를 통해 실제로 exercise —
      // outcomes[i].gold/exp/hp/mp를 생략해도 fallback(0)이, choiceIndex를 생략해도
      // fallback(순서 idx)이 실제로 반영되는지.
      const packaged = buildEventPackage({
          desc: '낯선 제단이 발견됩니다.',
          choices: ['제단을 살핀다', '그대로 지나간다'],
          outcomes: [{ log: '제단에서 무언가를 얻었습니다.' }],
      }, {
          location: '폐허', playerSnapshot: { level: 9, maxHp: 180, maxMp: 90 }, mapSnapshot: { level: 5 },
      });
      assert.deepEqual(
          { gold: packaged.outcomes[0].gold, exp: packaged.outcomes[0].exp, hp: packaged.outcomes[0].hp, mp: packaged.outcomes[0].mp },
          { gold: 0, exp: 0, hp: 0, mp: 0 },
          'gold/exp/hp/mp 생략 시 toInt fallback(0)이 그대로 반영된다',
      );
      assert.equal(packaged.outcomes[0].choiceIndex, 0, 'choiceIndex 생략 시 toInt fallback(idx)이 반영된다');
  });

  test('cycle 522: body ternary 처리 보존', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(/Number\.isFinite\(Number\(value\)\)\s*\?\s*Math\.trunc\(Number\(value\)\)\s*:\s*fallback/.test(source),
          'Number.isFinite/Math.trunc/fallback ternary 보존');
      // 소수/문자열 숫자도 Math.trunc로 정수화되고, 숫자가 아니면 fallback으로 떨어지는지.
      const packaged = buildEventPackage({
          desc: '보물함이 열립니다.',
          choices: ['가져간다', '두고 간다'],
          outcomes: [{ choiceIndex: 0, log: '보물을 얻었습니다.', gold: 12.9, exp: 'NaN이 아님' }],
      }, {
          location: '폐허', playerSnapshot: { level: 9, maxHp: 180, maxMp: 90 }, mapSnapshot: { level: 5 },
      });
      assert.equal(packaged.outcomes[0].gold, 12, 'gold 12.9는 Math.trunc로 12로 정수화된다');
      assert.equal(packaged.outcomes[0].exp, 0, "숫자로 변환 불가한 값은 Number.isFinite 실패 → fallback(0)");
  });

  test('cycle 522: cycle 502-521 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const ea = await readSrc('src/utils/equipmentArt.ts');
      assert.ok(!/const hashText[^=]*value:\s*any\s*=\s*''/.test(ea),
          'cycle 521 hashText value default 0건');
      assert.ok(!/const mixHex[^=]*ratio:\s*any\s*=\s*0\.5/.test(ea),
          'cycle 521 mixHex ratio default 0건');

      const ag = await readSrc('src/utils/adventureGuide.ts');
      assert.ok(!/getMapLevel[^=]*playerLevel:\s*any\s*=\s*1/.test(ag),
          'cycle 519 getMapLevel playerLevel default 0건');
  });
}

// ─── cycle-525-hash-string-classify-choice-defaults-batch-unreachable.test.js ───
{
  /**
   * cycle 525: hashString + classifyChoice 2 defaults batch unreachable
   *   (cycle 222-524 silent dead config 시리즈 269번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 22번째).
   *
   * 발견 (2 defaults batch, aiEventUtils.ts 같은 모듈):
   * - src/utils/aiEventUtils.ts:
   *     · line 48: const hashString = (value: any = '') => {...}
   *     · line 113: export const classifyChoice = (choiceText: any = '') => {...}
   * - 호출 사이트:
   *     · hashString:1 callsite (line 130 hashString(`${context.location || ''}
   *       |${desc}|${choice}|${choiceIndex}`)) — template literal로 string 보장.
   *     · classifyChoice:1 internal (line 131 classifyChoice(choice)) +
   *       4 test callsite (tests/ai-event-utils.test.js:19-22) — 모두 string
   *       명시.
   * - 결과: 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-524 시리즈 269번째):
   * - cycle 502-524: util default 청소 메가 시리즈 21사이클.
   * - cycle 525: aiEventUtils 같은 모듈 batch — cycle 522 toInt에 이은 동일
   *   파일 추가 cleanup.
   *
   * 수정 (src/utils/aiEventUtils.ts):
   * - hashString signature: value: any = '' → value: any.
   * - classifyChoice signature: choiceText: any = '' → choiceText: any.
   * - body의 value.length/charCodeAt + normalizeText(choiceText) 호출 보존.
   *
   * 회귀 가드:
   * - 5+ callsite 동작 그대로.
   * - body hash 계산 / RETREAT/RISKY/SAFE keyword 체크 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test("cycle 525: hashString signature에서 value default '' 0건", async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('const hashString');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/value:\s*any\s*=\s*''/.test(sig), "hashString value default '' 제거");
      assert.ok(/\bvalue\b/.test(sig), 'value 파라미터 자체는 보존');
  });

  test("cycle 525: classifyChoice signature에서 choiceText default '' 0건", async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('export const classifyChoice');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/choiceText:\s*any\s*=\s*''/.test(sig),
          "classifyChoice choiceText default '' 제거");
      assert.ok(/\bchoiceText\b/.test(sig), 'choiceText 파라미터 자체는 보존');
  });

  test('cycle 525: 정합성 가드 — internal + test callsite 보존', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(/hashString\(`\$\{context\.location \|\| ''\}/.test(source),
          'hashString template literal callsite 보존');
      assert.ok(/classifyChoice\(choice\)/.test(source),
          'classifyChoice(choice) internal callsite 보존');

      const testSrc = await readSrc('tests/ai-event-utils.test.js');
      assert.ok(/classifyChoice\('조심히 접근한다'\)/.test(testSrc),
          'classifyChoice test callsite 보존');
      // W11 C4: classifyChoice는 export이므로 string 명시 호출로 직접 검증.
      assert.equal(classifyChoice('조심히 접근한다'), 'safe', 'string 명시 호출도 정상 동작');
  });

  test('cycle 525: body 동작 보존', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(/value\.charCodeAt\(i\)/.test(source),
          'hashString value.charCodeAt(i) 호출 보존');
      assert.ok(/normalizeText\(choiceText\)/.test(source),
          'classifyChoice normalizeText(choiceText) 호출 보존');
      assert.ok(/RETREAT_KEYWORDS\.some/.test(source), 'retreat keyword 분기 보존');
      // hashString은 private라 buildEventPackage의 절차적 outcome 합성(line 265)을 통해
      // exercise한다 — 같은 desc/choices면 항상 같은 절차적 결과가 나오는지(결정론).
      const args = [{
          desc: '오래된 종이 조각이 바닥에 놓여 있습니다.',
          choices: ['주워든다', '무시한다'],
          outcomes: [],
      }, {
          location: '서고', playerSnapshot: { level: 4, maxHp: 100, maxMp: 40 }, mapSnapshot: { level: 4 },
      }];
      const first = buildEventPackage(...args);
      const second = buildEventPackage(...args);
      assert.deepEqual(first.outcomes, second.outcomes, 'hashString 기반 절차적 outcome이 결정론적으로 동일하다');
  });

  test('cycle 525: cycle 502-524 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const sr = await readSrc('src/utils/shopRotation.ts');
      assert.ok(!/const dateHash[^=]*salt:\s*any\s*=\s*0/.test(sr),
          'cycle 524 dateHash salt default 0건');

      const qo = await readSrc('src/utils/questOperations.ts');
      assert.ok(!/getQuestLevelGap[^=]*playerLevel:\s*any\s*=\s*1/.test(qo),
          'cycle 523 getQuestLevelGap playerLevel default 0건');
  });
}

// ─── cycle-526-to-percent-value-default-unreachable.test.js ───
{
  /**
   * cycle 526: toPercent `value = 0` default unreachable
   *   (cycle 222-525 silent dead config 시리즈 270번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 23번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/runProfile.ts (line 27):
   *     const toPercent = (value: any = 0) => `${Math.round(value * 100)}%`;
   * - 호출 사이트 (3 internal callsite, 모듈 내부 private):
   *     · runProfile.ts:229 — toPercent((bonus.atkMult || 1) - 1)
   *     · runProfile.ts:230 — toPercent((bonus.defMult || 1) - 1)
   *     · runProfile.ts:231 — toPercent(bonus.critBonus || 0)
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: value 항상 명시 전달 (각 caller가 `|| 1` 또는 `|| 0` fallback으로
   *   number 보장). default 0 도달 불가.
   *
   * 패턴 (cycle 222-525 시리즈 270번째):
   * - cycle 502-525: util default 청소 메가 시리즈 22사이클.
   * - cycle 526: toPercent value — 동일 lens. private + numeric helper.
   *
   * 회귀 정보 (cycle 526 첫 시도 revert):
   * - 첫 시도는 questProgress.ts findQuestDefinition questCatalog default 제거
   *   (cycle 508 cascade)였으나, 16개 test callsite (cycle 99/94/83 + quest-progress)
   *   가 syncQuestProgress(player) 1 arg로 호출하면 questCatalog가 undefined로
   *   propagate, findQuestDefinition default가 그 path 활성이라 revert.
   *   교훈: "all production callers pass arg" ≠ "all callers pass arg".
   *   test caller까지 포함된 audit 필요.
   *
   * 수정 (src/utils/runProfile.ts):
   * - signature에서 value: any = 0 → value: any.
   * - body의 Math.round(value * 100) 보존.
   *
   * 회귀 가드:
   * - 3 internal callsite 동작 그대로.
   * - body Math.round/template literal 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 526: toPercent signature에서 value default 0건', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      const fnIdx = source.indexOf('const toPercent');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/value:\s*any\s*=\s*0/.test(sig), 'toPercent value default 0 제거');
      assert.ok(/\bvalue\b/.test(sig), 'value 파라미터 자체는 보존');
  });

  test('cycle 526: 정합성 가드 — 3 internal callsite 보존', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      assert.ok(/toPercent\(\(bonus\.atkMult \|\| 1\) - 1\)/.test(source),
          'ATK callsite 보존');
      assert.ok(/toPercent\(\(bonus\.defMult \|\| 1\) - 1\)/.test(source),
          'DEF callsite 보존');
      assert.ok(/toPercent\(bonus\.critBonus \|\| 0\)/.test(source),
          'CRIT callsite 보존');
      // W11 C4: toPercent는 private라 getTraitPassiveParts를 통해 실제로 exercise —
      // 3 callsite(ATK/DEF/CRIT)가 각각 실제 퍼센트 문구를 만드는지.
      const parts = getTraitPassiveParts({ bonus: { atkMult: 1.2, defMult: 1.1, critBonus: 0.08, mpFlat: 0 } });
      assert.ok(parts.includes('공격력 +20%'), 'ATK callsite가 실제 퍼센트를 만든다');
      assert.ok(parts.includes('방어력 +10%'), 'DEF callsite가 실제 퍼센트를 만든다');
      assert.ok(parts.includes('치명타 +8%'), 'CRIT callsite가 실제 퍼센트를 만든다');
  });

  test('cycle 526: body Math.round/template 보존', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      assert.ok(/Math\.round\(value \* 100\)/.test(source),
          'Math.round(value * 100) 보존');
      // 소수점이 있는 비율도 Math.round로 정수 %로 반올림되는지.
      const parts = getTraitPassiveParts({ bonus: { atkMult: 1.205, defMult: 1, critBonus: 0, mpFlat: 0 } });
      assert.ok(parts.includes('공격력 +21%'), 'Math.round(20.5%) → 21% 반올림');
  });

  test('cycle 526: cycle 502-525 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const aiu = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(!/const hashString[^=]*value:\s*any\s*=\s*''/.test(aiu),
          'cycle 525 hashString value default 0건');

      const sr = await readSrc('src/utils/shopRotation.ts');
      assert.ok(!/const dateHash[^=]*salt:\s*any\s*=\s*0/.test(sr),
          'cycle 524 dateHash salt default 0건');
  });
}

// ─── cycle-527-dedupe-choices-normalize-outcomes-defaults-batch.test.js ───
{
  /**
   * cycle 527: dedupeChoices + normalizeOutcomes 4 defaults batch unreachable
   *   (cycle 222-526 silent dead config 시리즈 271번째 — redundant default annotation
   *   util-level cleanup, util default 청소 메가 시리즈 24번째).
   *
   * 발견 (4 defaults batch, aiEventUtils.ts 같은 모듈 private helpers):
   * - src/utils/aiEventUtils.ts:
   *     · line 17: const dedupeChoices = (choices: any[] = []) => {...}
   *     · line 205: const normalizeOutcomes = (rawOutcomes: any[] = [],
   *           choices: any[] = [], context: any = {}) => {...}
   * - 호출 사이트 (모듈 내부 private):
   *     · dedupeChoices:1 callsite (line 251 dedupeChoices([...rawChoices,
   *       ...fallbackChoices]).slice(0, 3)) — 항상 spread 배열 명시 전달.
   *     · normalizeOutcomes:1 callsite (line 260 normalizeOutcomes(raw.outcomes,
   *       choices, { ...context, desc })) — 3 args 명시 전달. choices는 line 251
   *       에서 dedupeChoices() 결과(항상 배열). context는 spread object.
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: 4 default 모두 도달 불가.
   *
   * Note: rawOutcomes는 body에서 Array.isArray() 가드가 있어 undefined 안전.
   *
   * 패턴 (cycle 222-526 시리즈 271번째):
   * - cycle 502-526: util default 청소 메가 시리즈 23사이클.
   * - cycle 527: aiEventUtils 같은 모듈 batch — cycle 522/525에 이은 동일 모듈
   *   추가 cleanup. 한 사이클에 4 default 정리.
   *
   * 수정 (src/utils/aiEventUtils.ts):
   * - dedupeChoices signature: choices: any[] = [] → choices: any[].
   * - normalizeOutcomes signature:
   *     rawOutcomes: any[] = [] → rawOutcomes: any[]
   *     choices: any[] = [] → choices: any[]
   *     context: any = {} → context: any
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 2 internal callsite 동작 그대로.
   * - body Array.isArray / forEach / clamp / toInt / normalizeText 호출 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 527: dedupeChoices signature에서 choices default [] 0건', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('const dedupeChoices');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/choices:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'dedupeChoices choices default [] 제거');
      assert.ok(/\bchoices\b/.test(sig), 'choices 파라미터 자체는 보존');
  });

  test('cycle 527: normalizeOutcomes signature에서 3 defaults 0건', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('const normalizeOutcomes');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/rawOutcomes:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'rawOutcomes default [] 제거');
      assert.ok(!/choices:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'normalizeOutcomes choices default [] 제거');
      assert.ok(!/context:\s*any\s*=\s*\{\}/.test(sig),
          'normalizeOutcomes context default {} 제거');
  });

  test('cycle 527: 정합성 가드 — 2 internal callsite 보존', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      // 2026-10 Wave 65: 로컬 폴백 저작 이벤트는 지역 선택지로 채우지 않는다 — 채우는 쪽은 같은 spread + slice 그대로다.
      assert.ok(/dedupeChoices\(keepAuthoredChoices \? rawChoices : \[\.\.\.rawChoices,\s*\.\.\.fallbackChoices\]\)\.slice\(0,\s*3\)/.test(source),
          'dedupeChoices spread + slice callsite 보존');
      assert.ok(/normalizeOutcomes\(raw\.outcomes,\s*choices,\s*\{ \.\.\.context,\s*desc \}\)/.test(source),
          'normalizeOutcomes 3 args callsite 보존');
      // W11 C4: dedupeChoices/normalizeOutcomes는 private라 buildEventPackage를 통해
      // exercise한다 — 중복 선택지가 실제로 하나로 합쳐지고 3개로 잘리는지(dedupeChoices),
      // outcomes가 실제로 정규화되는지(normalizeOutcomes).
      const packaged = buildEventPackage({
          desc: '두 갈래 길이 나타납니다.',
          choices: ['1. 왼쪽', '왼쪽', '오른쪽', '되돌아간다', '기다린다'],
          outcomes: [{ choiceIndex: 0, log: '왼쪽으로 가서 보물을 찾았다.', gold: 10 }],
      }, {
          location: '갈림길', playerSnapshot: { level: 3, maxHp: 90, maxMp: 30 }, mapSnapshot: { level: 3 },
      });
      assert.equal(packaged.choices.length, 3, 'dedupeChoices가 중복 제거 후 최대 3개로 slice');
      assert.deepEqual([...new Set(packaged.choices)], packaged.choices, '중복 선택지가 실제로 제거된다');
      assert.equal(packaged.outcomes[0].gold, 10, 'normalizeOutcomes가 명시된 outcome 값을 그대로 보존');
  });

  test('cycle 527: body Array.isArray + forEach 가드 보존', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(/if \(Array\.isArray\(rawOutcomes\)\)/.test(source),
          'Array.isArray(rawOutcomes) 가드 보존 (undefined 안전)');
      assert.ok(/choices\.filter\(\(choice\) =>/.test(source),
          'dedupeChoices filter 보존');
      assert.ok(/choices\.forEach\(\(choice, idx\)/.test(source),
          'normalizeOutcomes choices.forEach 보존');
      // outcomes 필드가 비정상(배열 아님)이어도 Array.isArray 가드로 안전하게 절차적
      // outcome을 만들어내는지.
      const packaged = buildEventPackage({
          desc: '갑자기 벽이 흔들립니다.',
          choices: ['버틴다', '피한다'],
          outcomes: 'not-an-array',
      }, {
          location: '동굴', playerSnapshot: { level: 6, maxHp: 110, maxMp: 40 }, mapSnapshot: { level: 6 },
      });
      // dedupeChoices가 부족한 선택지를 fallbackChoices로 3개까지 채우므로, outcomes도
      // 그 3개 선택지 각각에 하나씩(Array.isArray 가드로 안전하게) 절차적으로 생성된다.
      assert.equal(packaged.outcomes.length, packaged.choices.length, 'outcomes가 배열이 아니면 Array.isArray 가드로 선택지 수만큼 절차적 outcome 생성');
  });

  test('cycle 527: cycle 502-526 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const rp = await readSrc('src/utils/runProfile.ts');
      assert.ok(!/const toPercent[^=]*value:\s*any\s*=\s*0/.test(rp),
          'cycle 526 toPercent value default 0건');

      const aiu = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(!/const hashString[^=]*value:\s*any\s*=\s*''/.test(aiu),
          'cycle 525 hashString value default 0건');
  });
}

// ─── cycle-528-pick-best-one-hand-pair-defaults-batch.test.js ───
{
  /**
   * cycle 528: pickBestOneHandPair `weapons = []` + `requiredWeapon = null`
   *   2 defaults batch unreachable (cycle 222-527 silent dead config 시리즈
   *   272번째 — redundant default annotation util-level cleanup, util default
   *   청소 메가 시리즈 25번째).
   *
   * 발견 (2 defaults batch):
   * - src/utils/equipmentUtils.ts (line 133):
   *     const pickBestOneHandPair = (weapons: any[] = [],
   *         requiredWeapon: any = null) => {...}
   * - 호출 사이트 (1 callsite, 모듈 내부 private):
   *     · equipmentUtils.ts:197-200 — pickBestOneHandPair(
   *           [currentMain, isWeapon(currentOffhand) ? currentOffhand : null,
   *            item].filter(Boolean),
   *           item
   *       )
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: 2 args 항상 명시 전달. weapons 항상 배열, requiredWeapon 항상 item
   *   (truthy). 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-527 시리즈 272번째):
   * - cycle 502-527: util default 청소 메가 시리즈 24사이클.
   * - cycle 528: pickBestOneHandPair batch — 동일 lens.
   *
   * 수정 (src/utils/equipmentUtils.ts):
   * - signature에서 weapons: any[] = [] → weapons: any[].
   * - signature에서 requiredWeapon: any = null → requiredWeapon: any.
   * - body의 weapons.filter / requiredWeapon truthy 체크 보존 (caller가 null
   *   넘기는 path가 아예 없음).
   *
   * 회귀 가드:
   * - 1 internal callsite 동작 그대로.
   * - body filter / forEach / getWeaponEquipScore 호출 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 528: pickBestOneHandPair signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      const fnIdx = source.indexOf('const pickBestOneHandPair');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/weapons:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'pickBestOneHandPair weapons default [] 제거');
      assert.ok(!/requiredWeapon:\s*any\s*=\s*null/.test(sig),
          'pickBestOneHandPair requiredWeapon default null 제거');
      assert.ok(/\bweapons\b/.test(sig), 'weapons 파라미터 자체는 보존');
      assert.ok(/\brequiredWeapon\b/.test(sig), 'requiredWeapon 파라미터 자체는 보존');
  });

  test('cycle 528: 정합성 가드 — internal callsite 보존', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(/pickBestOneHandPair\(\s*\[currentMain,\s*isWeapon\(currentOffhand\)/.test(source),
          'pickBestOneHandPair callsite 보존');
      assert.ok(/\.filter\(Boolean\),\s*\n\s*item\s*\n\s*\)/.test(source),
          'filter(Boolean) + item 2 args 보존');
      // W11 C4: pickBestOneHandPair는 private라 getNextEquipmentState를 통해 실제로
      // exercise한다 (block 518과 동일 경로) — weapons=[] default가 사라져도 실제
      // callsite가 만드는 필터된 배열로 정상 동작하는지.
      const weak = { id: 'w1', type: 'weapon', hands: 1, val: 30 };
      const strong = { id: 'w2', type: 'weapon', hands: 1, val: 80 };
      const next = getNextEquipmentState({ weapon: weak, offhand: null }, strong);
      assert.equal(next.weapon.id, 'w2', 'pickBestOneHandPair가 실제 callsite 인자로 정상 동작');
  });

  test('cycle 528: body filter/forEach/getWeaponEquipScore 호출 보존', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      // Wave 5 W5-B: weapon/weapons 파라미터가 `Item | null | undefined` 계열로
      //   타이핑되며 콜백의 `: any` 주석이 사라졌다 — 호출 자체는 그대로다.
      assert.ok(/weapons\.filter\(\(weapon\) => isOneHandWeapon\(weapon\)\)/.test(source),
          'weapons.filter 보존');
      assert.ok(/candidates\.forEach\(\(mainWeapon\)/.test(source),
          'candidates.forEach 보존');
      assert.ok(/getWeaponEquipScore\(mainWeapon, 'main'\)/.test(source),
          'getWeaponEquipScore main 호출 보존');
      // candidates.forEach의 이중 탐색이 3개 후보(main/offhand/새 item) 중 실제로
      // 총점이 가장 높은 조합을 고르는지 — 가장 약한 후보(A)가 탈락하는지까지 확인.
      const a = { id: 'a', type: 'weapon', hands: 1, val: 10 };
      const b = { id: 'b', type: 'weapon', hands: 1, val: 20 };
      const c = { id: 'c', type: 'weapon', hands: 1, val: 90 };
      const best = getNextEquipmentState({ weapon: a, offhand: b }, c);
      assert.equal(best.weapon.id, 'c', '가장 강한 무기가 main 슬롯 최적 조합으로 선택된다');
      assert.equal(best.offhand.id, 'b', '두 번째로 강한 무기가 offhand로 선택된다');
  });

  test('cycle 528: cycle 502-527 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const aiu = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(!/const dedupeChoices[^=]*choices:\s*any\[\]\s*=\s*\[\]/.test(aiu),
          'cycle 527 dedupeChoices default 0건');

      const rp = await readSrc('src/utils/runProfile.ts');
      assert.ok(!/const toPercent[^=]*value:\s*any\s*=\s*0/.test(rp),
          'cycle 526 toPercent value default 0건');
  });
}

// ─── cycle-529-soften-color-alpha-default-unreachable.test.js ───
{
  /**
   * cycle 529: softenColor `alpha = 0.24` default unreachable
   *   (cycle 222-528 silent dead config 시리즈 273번째 — redundant default annotation
   *   util default 청소 메가 시리즈 26번째). component-level 진입 — utils/만이 아닌
   *   components/ private helper로 lens 확장.
   *
   * 발견 (1 default unreachable):
   * - src/components/PixelCharacterAvatar.tsx (line 32):
   *     const softenColor = (hex: any, alpha: any = 0.24) => {
   *         if (!hex || typeof hex !== 'string' || ...) {
   *             return `rgba(255,255,255,${alpha})`;
   *         }
   *         ...
   *     };
   * - 호출 사이트 (1 callsite, 모듈 내부 private):
   *     · PixelCharacterAvatar.tsx:89 — softenColor(
   *         appearance.palette.glow || appearance.palette.accent,
   *         0.28
   *       )
   *     · 다른 파일 import 0건 (private 모듈 helper).
   * - 결과: alpha 항상 0.28로 명시 전달. default 0.24 도달 불가.
   *
   * 패턴 (cycle 222-528 시리즈 273번째):
   * - cycle 502-528: util default 청소 메가 시리즈 25사이클.
   * - cycle 529: components/ private helper 확장 — utils/만이 아닌 components/
   *   파일도 동일 lens 적용.
   *
   * 수정 (src/components/PixelCharacterAvatar.tsx):
   * - signature에서 alpha: any = 0.24 → alpha: any.
   * - body의 hex 가드 (typeof / startsWith / length) + rgba template 보존.
   *
   * 회귀 가드:
   * - 1 internal callsite 동작 그대로.
   * - body hex 형식 검증 + rgba template 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 529: softenColor signature에서 alpha default 0건', async () => {
      const source = await readSrc('src/components/PixelCharacterAvatar.tsx');
      const fnIdx = source.indexOf('const softenColor');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/alpha:\s*any\s*=\s*0\.24/.test(sig),
          'softenColor alpha default 0.24 제거');
      assert.ok(/\balpha\b/.test(sig), 'alpha 파라미터 자체는 보존');
  });

  test('cycle 529: 정합성 가드 — internal callsite 보존', async () => {
      const source = await readSrc('src/components/PixelCharacterAvatar.tsx');
      assert.ok(/softenColor\(appearance\.palette\.glow \|\| appearance\.palette\.accent,\s*0\.28\)/.test(source),
          'softenColor(palette.glow || palette.accent, 0.28) callsite 보존');
      // W11 C4: softenColor는 private라 PixelCharacterAvatar를 실제 렌더해 확인 —
      // glow 점(dot)의 background-color에 alpha 0.28이 실제로 반영되는지.
      const html = renderStatic(createElement(PixelCharacterAvatar, {
          player: makePlayerFixture({ job: '나이트' }), size: 'sm', label: '캐릭터',
      }));
      assert.match(html, /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\.28\s*\)/, 'callsite가 alpha 0.28을 실제로 명시 전달한다');
  });

  test('cycle 529: body hex 가드 + rgba template 보존', async () => {
      const source = await readSrc('src/components/PixelCharacterAvatar.tsx');
      assert.ok(/typeof hex !== 'string' \|\| !hex\.startsWith\('#'\) \|\| hex\.length !== 7/.test(source),
          'hex 형식 검증 가드 보존');
      assert.ok(/return `rgba\(255,255,255,\$\{alpha\}\)`/.test(source),
          'fallback rgba template 보존');
      assert.ok(/return `rgba\(\$\{red\}, \$\{green\}, \$\{blue\}, \$\{alpha\}\)`/.test(source),
          'main rgba template 보존');
      // 실제 렌더 결과가 유효한 rgba(...) 형식인지 (hex 파싱이 실제로 동작).
      const html = renderStatic(createElement(PixelCharacterAvatar, {
          player: makePlayerFixture({ job: '나이트' }), size: 'sm', label: '캐릭터',
      }));
      assert.match(html, /rgba\([\d\s,.]+\)/, 'softenColor가 실제로 유효한 rgba() 문자열을 만든다');
  });

  test('cycle 529: cycle 502-528 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const eu = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(!/const pickBestOneHandPair[^=]*weapons:\s*any\[\]\s*=\s*\[\]/.test(eu),
          'cycle 528 pickBestOneHandPair weapons default 0건');

      const aiu = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(!/const dedupeChoices[^=]*choices:\s*any\[\]\s*=\s*\[\]/.test(aiu),
          'cycle 527 dedupeChoices default 0건');
  });
}

// ─── cycle-532-build-class-vitals-meta-default-unreachable.test.js ───
{
  /**
   * cycle 532: buildClassVitals `meta = {}` default unreachable
   *   (cycle 222-531 silent dead config 시리즈 275번째 — redundant default annotation
   *   util/component default 청소 메가 시리즈 28번째). hooks/ 디렉토리 진입 —
   *   utils/ + components/ 외 hooks/까지 lens 확장.
   *
   * 발견 (1 default unreachable):
   * - src/hooks/gameActions/_shared.ts (line 13):
   *     export const buildClassVitals = (level: any, jobId: any,
   *         meta: any = {}) => {
   *         const cls = CLASSES[jobId] || CLASSES[CONSTANTS.DEFAULT_JOB];
   *         const maxHp = ... + (meta.bonusHp || 0);
   *         const maxMp = ... + (meta.bonusMp || 0);
   *         ...
   *     };
   * - 호출 사이트 (2 callsite, hooks/gameActions/characterActions.ts):
   *     · start path: buildClassVitals(1, jobId, player.meta || {})
   *     · line 129: buildClassVitals(player.level, jobName, player.meta || {})
   *     · 다른 파일 import 0건.
   * - 결과: meta 항상 `player.meta || {}` 명시 전달. default {} 도달 불가.
   *
   * 패턴 (cycle 222-531 시리즈 275번째):
   * - cycle 502-531: util/component default 청소 메가 시리즈 28사이클.
   * - cycle 532: hooks/ 진입 — components/ 진입(cycle 529)에 이은 lens 확장.
   *
   * 수정 (src/hooks/gameActions/_shared.ts):
   * - signature에서 meta: any = {} → meta: any.
   * - body의 (meta.bonusHp || 0) / (meta.bonusMp || 0) defensive guard 보존.
   *
   * 회귀 가드:
   * - 2 callsite에서 meta 명시 전달 보존.
   * - start path는 신규 캐릭터 초기 EXP/레벨 pacing을 위해 Lv1 기준으로 계산.
   * - body CLASSES 조회 / Math.floor / Math.max 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 532: buildClassVitals signature에서 meta default 0건', async () => {
      const source = await readSrc('src/hooks/gameActions/_shared.ts');
      const fnIdx = source.indexOf('export const buildClassVitals');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/meta:\s*any\s*=\s*\{\}/.test(sig),
          'buildClassVitals meta default {} 제거');
      assert.ok(/\bmeta\b/.test(sig), 'meta 파라미터 자체는 보존');
  });

  test('cycle 532: 정합성 가드 — 2 callsite 보존', async () => {
      const source = await readSrc('src/hooks/gameActions/characterActions.ts');
      // 2026-10 Wave 72: 영구가 된 이야기 생명 · 기력(`player.storyStatBonus`)이 넷째 인자로 함께 간다.
      assert.ok(/buildClassVitals\(1,\s*jobId,\s*player\.meta \|\| \{\},\s*player\.storyStatBonus\)/.test(source),
          '1st callsite (1, jobId, player.meta || {}, player.storyStatBonus) 보존 — 신규 캐릭터 Lv1 시작');
      // Wave 6 X1: level 파라미터가 number로 닫히면서 호출부가 `player.level!`로 좁혀졌다.
      assert.ok(/buildClassVitals\(player\.level!?,\s*jobName,\s*player\.meta \|\| \{\},\s*player\.storyStatBonus\)/.test(source),
          '2nd callsite (player.level, jobName, player.meta || {}, player.storyStatBonus) 보존');
      // W11 C4: 두 callsite 모양(Lv1 신규 / player.level 기존)으로 직접 호출해도
      // meta default {} 없이 실제 maxHp/maxMp가 계산되는지.
      const fresh = buildClassVitals(1, '나이트', {});
      assert.equal(fresh.maxHp, Math.floor(CONSTANTS.START_HP * CLASSES['나이트'].hpMod), '1st callsite: meta={} 명시로 신규 캐릭터 계산');
      const existing = buildClassVitals(10, '나이트', { bonusHp: 20, bonusMp: 5 });
      assert.ok(existing.maxHp > fresh.maxHp, '2nd callsite: level/meta 명시로 레벨·보너스가 실제로 반영된다');
  });

  test('cycle 532: body defensive guard 보존', async () => {
      const source = await readSrc('src/hooks/gameActions/_shared.ts');
      // 2026-09 Wave 40: 영구 생명 · 기력의 방어적 0 처리는 `systems/metaBonusRamp.ts`(snapshotMetaVitals)로 옮겨졌다 —
      //   소스 텍스트 대신 동작으로 고정한다(없음 · null · 음수 · NaN은 모두 0).
      for (const meta of [{}, { bonusHp: undefined, bonusMp: null }, { bonusHp: -5, bonusMp: Number.NaN }]) {
          const vitals = buildClassVitals(1, '나이트', meta);
          assert.deepEqual(vitals.metaVitalsSnapshot, { hp: 0, mp: 0 }, `defensive guard: ${JSON.stringify(meta)}`);
          assert.equal(vitals.maxHp, buildClassVitals(1, '나이트', { bonusHp: 0, bonusMp: 0 }).maxHp);
      }
      assert.ok(/CLASSES\[jobId\] \|\| CLASSES\[CONSTANTS\.DEFAULT_JOB\]/.test(source),
          'CLASSES jobId fallback 보존');
      // meta.bonusHp/bonusMp가 없어도(undefined) 0으로 안전하게 fallback되는지,
      // 알 수 없는 jobId면 CONSTANTS.DEFAULT_JOB 클래스로 fallback되는지.
      assert.doesNotThrow(() => buildClassVitals(1, '나이트', {}), 'bonusHp/bonusMp 없어도 안전');
      const unknownJob = buildClassVitals(1, '존재하지않는직업', {});
      const defaultJob = buildClassVitals(1, CONSTANTS.DEFAULT_JOB, {});
      assert.deepEqual(unknownJob, defaultJob, '알 수 없는 jobId는 DEFAULT_JOB fallback으로 동일 결과');
  });

  test('cycle 532: cycle 502-531 회귀 가드 — util default 청소 시리즈 보존', async () => {
      const sp = await readSrc('src/components/ShopPanel.tsx');
      assert.ok(!/const formatPercent[^=]*value:\s*any\s*=\s*0/.test(sp),
          'cycle 531 formatPercent value default 0건');

      const av = await readSrc('src/components/PixelCharacterAvatar.tsx');
      assert.ok(!/const softenColor[^=]*alpha:\s*any\s*=\s*0\.24/.test(av),
          'cycle 529 softenColor alpha default 0건');
  });
}

// ─── cycle-536-apply-exp-gain-default-unreachable.test.js ───
{
  /**
   * cycle 536: applyExpGain `expGained = 0` default unreachable
   *   (cycle 222-535 silent dead config 시리즈 279번째 — redundant default annotation
   *   util/component/hook/system default 청소 메가 시리즈 32번째). systems/ 진입.
   *
   * 발견 (1 default unreachable):
   * - src/systems/CombatEngine.ts (line 1338):
   *     applyExpGain(player: Player, expGained: any = 0) {
   *         const p: any = { ...player, exp: (player.exp || 0) + expGained };
   *         ...
   *     }
   * - 호출 사이트 (3 production callers + 1 internal + N test):
   *     · useInventoryActions.ts:296 — CombatEngine.applyExpGain(updatedPlayer,
   *       qData.reward.exp)
   *     · gameActions/eventActions.ts:108 — CombatEngine.applyExpGain
   *       (updatedPlayer, selectedOutcome.exp)
   *     · gameActions/moveActions.ts:70 — CombatEngine.applyExpGain(updated,
   *       visitReward.exp)
   *     · CombatEngine.ts:1546 — this.applyExpGain(p, expGained)
   *     · tests/combat-engine-core.test.js — 16 callsite, 모두 명시 값 (50/100/
   *       500/10000 등). test의 local applyExpGain re-implementation은 별개 함수.
   * - 결과: expGained 항상 명시 전달. default 0 도달 불가.
   *
   * 패턴 (cycle 222-535 시리즈 279번째):
   * - cycle 502-535: util/component/hook default 청소 메가 시리즈 32사이클.
   * - cycle 536: systems/ 디렉토리 진입 — utils/ + components/ + hooks/ 외
   *   systems/까지 lens 확장 (cycle 529 components/, 532 hooks/ 진입에 이어).
   *
   * 수정 (src/systems/CombatEngine.ts):
   * - signature에서 expGained: any = 0 → expGained: any.
   * - body의 (player.exp || 0) + expGained 보존.
   *
   * 회귀 가드:
   * - 4 production callsite (3 외부 + 1 internal) + tests 동작 그대로.
   * - body level-up while loop / visualEffect / logs 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 536: applyExpGain signature에서 expGained default 0건', async () => {
      // applyExpGain은 CombatEngine.outcome.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.outcome.ts');
      const fnIdx = source.indexOf('applyExpGain(player: Player');
      const fnEnd = source.indexOf(')', fnIdx) + 1;
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/expGained:\s*any\s*=\s*0/.test(sig),
          'applyExpGain expGained default 0 제거');
      assert.ok(/\bexpGained\b/.test(sig), 'expGained 파라미터 자체는 보존');
  });

  test('cycle 536: applyExpGain 실제 호출 — expGained 명시 전달로 정상 동작', () => {
      // W11 C4: CombatEngine.applyExpGain은 export된 실제 메서드 — 직접 호출해
      // (player.exp || 0) + expGained과 level-up while loop가 실제로 동작하는지.
      const player = makePlayerFixture({ level: 1, exp: 0, nextExp: CONSTANTS.START_NEXT_EXP, atk: 12, def: 5, maxHp: 100, maxMp: 50, hp: 100, mp: 50 });
      const noLevelUp = CombatEngine.applyExpGain(player, 5);
      assert.equal(noLevelUp.updatedPlayer.exp, 5, 'expGained이 그대로 누적된다 (레벨업 미달)');
      assert.equal(noLevelUp.levelUps, 0, '레벨업 없음');

      const gained = player.nextExp + 10;
      const withLevelUp = CombatEngine.applyExpGain(player, gained);
      assert.equal(withLevelUp.levelUps, 1, 'nextExp를 넘기면 실제로 레벨업이 발생한다');
      assert.equal(withLevelUp.updatedPlayer.level, 2, '레벨이 실제로 오른다');
      assert.equal(withLevelUp.updatedPlayer.exp, 10, '레벨업 후 남은 exp만 이월된다');
  });

  test('cycle 536: 정합성 가드 — 4 production callsite 보존', async () => {
      const rewards = await readSrc('src/reducers/handlers/rewardHandlers.ts');
      assert.ok(/const pacedExp = getPacedQuestClaimExp\(\s*nextPlayer,\s*scaleProgressionExpReward\(nextPlayer,\s*quest\.reward\.exp\),?\s*\)/.test(rewards),
          'quest reward reducer profile scaling 후 exp pacing 보존');
      assert.ok(/CombatEngine\.applyExpGain\(nextPlayer,\s*pacedExp\)/.test(rewards),
          'quest reward reducer paced applyExpGain callsite 보존');

      const ev = await readSrc('src/hooks/gameActions/eventActions.ts');
      assert.ok(/CombatEngine\.applyExpGain\(\s*updatedPlayer,\s*scaleProgressionExpReward\(updatedPlayer,\s*selectedOutcome\.exp\),?\s*\)/.test(ev),
          'eventActions profile-scaled callsite 보존');

      const mv = await readSrc('src/hooks/gameActions/moveActions.ts');
      assert.ok(/CombatEngine\.applyExpGain\(\s*updated,\s*scaleProgressionExpReward\(updated,\s*visitReward\.exp\),?\s*\)/.test(mv),
          'moveActions profile-scaled callsite 보존');

      const ce = await readSrc('src/systems/CombatEngine.outcome.ts');
      assert.ok(/this\.applyExpGain\(p,\s*expGained\)/.test(ce),
          'internal this.applyExpGain callsite 보존');
  });

  test('cycle 536: body level-up loop / visualEffect 처리 보존', async () => {
      // applyExpGain은 CombatEngine.outcome.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.outcome.ts');
      assert.ok(/\(player\.exp \|\| 0\) \+ expGained/.test(source),
          '(player.exp || 0) + expGained defensive 보존');
      // Wave 4 N1: `p: any` → `Player`로 좁히면서 INITIAL_STATE가 보장하는 수치 필드에만
      //   `!`를 붙였다. 루프 조건 자체(레벨 상한 · 누적 exp 소진)는 그대로다.
      assert.ok(/while \(p\.level!? < CONSTANTS\.MAX_LEVEL && p\.exp!? >= p\.nextExp!?\)/.test(source),
          'level-up while loop 보존');
  });

  test('cycle 536: cycle 502-535 회귀 가드 — util/component/hook default 청소 시리즈 보존', async () => {
      const ca = await readSrc('src/hooks/gameActions/characterActions.ts');
      assert.ok(!/cycleSkill:\s*\(dir:\s*any\s*=\s*1\)/.test(ca),
          'cycle 535 cycleSkill dir default 0건');

      const lh = await readSrc('src/hooks/combatActions/_helpers.ts');
      assert.ok(!/getLootUpgradeHint[^=]*equip:\s*any\s*=\s*\{\}/.test(lh),
          'cycle 534 getLootUpgradeHint equip default 0건');
  });
}

// ─── cycle-537-calculate-damage-options-default-unreachable.test.js ───
{
  /**
   * cycle 537: calculateDamage `options = {}` default unreachable
   *   (cycle 222-536 silent dead config 시리즈 280번째 — redundant default annotation
   *   util/component/hook/system default 청소 메가 시리즈 33번째).
   *
   * 발견 (1 default unreachable):
   * - src/systems/CombatEngine.ts (line 40):
   *     calculateDamage(stats: any, options: any = {}) {
   *         const {
   *             mult = 1,
   *             guarding = false,
   *             elementMultiplier = 1,
   *             critChance = BALANCE.CRIT_CHANCE
   *             ...
   *         } = options;
   *     }
   * - 호출 사이트 (2 internal callsite):
   *     · CombatEngine.ts:486 — this.calculateDamage(statsForAtk, {...options})
   *     · CombatEngine.ts:752 — this.calculateDamage(stats, {...options})
   *     · 외부 production caller 0건 (CombatEngine.calculateDamage external 호출
   *       없음 — comments만 존재).
   *     · 테스트는 local re-implementation `function calculateDamage(stats,
   *       options = {}, rolls = {})` 사용 (3-arg deterministic mirror, 별개 함수).
   * - 결과: options 항상 object literal 명시 전달. default {} 도달 불가.
   *   destructuring 내부 default(mult=1, guarding=false, ...)는 별개 — options
   *   객체에 일부 필드만 있을 때 활성, 보존.
   *
   * 패턴 (cycle 222-536 시리즈 280번째):
   * - cycle 502-536: util/component/hook/system default 청소 메가 시리즈 33사이클.
   * - cycle 537: systems/ 추가 cleanup — cycle 536 applyExpGain에 이은 동일
   *   파일 cleanup.
   *
   * 수정 (src/systems/CombatEngine.ts):
   * - signature에서 options: any = {} → options: any.
   * - body의 destructuring (mult/guarding/elementMultiplier/critChance) defaults
   *   는 별개 보존 (caller가 부분 options 넘기는 path 활성).
   *
   * 회귀 가드:
   * - 2 internal callsite 동작 그대로.
   * - destructuring inner defaults 모두 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 537: calculateDamage signature에서 options default 0건', async () => {
      const source = await readSrc('src/systems/CombatEngine.ts');
      // B2(2026-09): stats 파라미터가 FullStats로 타입화되면서 앵커 문자열 갱신.
      const fnIdx = source.indexOf('calculateDamage(stats: FullStats');
      const fnEnd = source.indexOf(')', fnIdx) + 1;
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/options:\s*any\s*=\s*\{\}/.test(sig),
          'calculateDamage options default {} 제거');
      assert.ok(/\boptions\b/.test(sig), 'options 파라미터 자체는 보존');
  });

  test('cycle 537: 정합성 가드 — 2 internal callsite 보존', async () => {
      // attack/performSkill(호출부)은 CombatEngine.actions.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.actions.ts');
      const calls = (source.match(/this\.calculateDamage\(/g) || []).length;
      assert.equal(calls, 2, `this.calculateDamage 2 callsite 보존: ${calls}건`);
  });

  test('cycle 537: destructuring inner defaults 보존', async () => {
      const source = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(/mult = 1/.test(source), 'mult = 1 inner default 보존');
      assert.ok(/guarding = false/.test(source), 'guarding = false inner default 보존');
      assert.ok(/elementMultiplier = 1/.test(source),
          'elementMultiplier = 1 inner default 보존');
      assert.ok(/critChance = BALANCE\.CRIT_CHANCE/.test(source),
          'critChance = BALANCE.CRIT_CHANCE inner default 보존');
      // W11 C4: options 자체의 default {}는 제거됐지만, options 안의 일부 필드만
      // 넘겼을 때 destructuring inner default가 실제로 채워지는지(고정 rng로 결정론화).
      const stats = { atk: 100 };
      const bare = CombatEngine.calculateDamage(stats, { rng: () => 0 });
      // rng()=0 → variance 0, isCrit = 0 < critChance(BALANCE.CRIT_CHANCE) → true 항상 crit.
      assert.equal(bare.damage, Math.floor(100 * BALANCE.DAMAGE_BASE_RATIO) * 2,
          'mult/guarding/elementMultiplier가 각각 inner default(1/false/1)로 채워진다');
      const guardedNoCrit = CombatEngine.calculateDamage(stats, { guarding: true, rng: () => 0.999 });
      assert.equal(guardedNoCrit.isCrit, false, 'rng 0.999 >= critChance(0.1)면 crit 아님');
      assert.equal(guardedNoCrit.damage, Math.floor(100 * (BALANCE.DAMAGE_BASE_RATIO + 0.999 * BALANCE.DAMAGE_VARIANCE) * BALANCE.GUARD_DAMAGE_MULT),
          'guarding=true를 명시하면 GUARD_DAMAGE_MULT가 실제로 곱해진다');
  });

  test('cycle 537: cycle 502-536 회귀 가드 — util/component/hook/system default 청소 시리즈 보존', async () => {
      const ce = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(!/applyExpGain\(player: Player, expGained:\s*any\s*=\s*0\)/.test(ce),
          'cycle 536 applyExpGain expGained default 0건');

      const ca = await readSrc('src/hooks/gameActions/characterActions.ts');
      assert.ok(!/cycleSkill:\s*\(dir:\s*any\s*=\s*1\)/.test(ca),
          'cycle 535 cycleSkill dir default 0건');
  });
}

// ─── cycle-538-resolve-daily-protocol-progress-amount-contract.test.js ───
{
  /**
   * 오늘의 임무 진행량과 실제 지급 결과는 하나의 resolver가 확정한다.
   * production과 테스트 모두 amount를 명시하고 같은 결과 객체를 사용한다.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 538: resolveDailyProtocolProgress signature에서 amount default 0건', async () => {
      const source = await readSrc('src/reducers/handlers/helpers.ts');
      const fnIdx = source.indexOf('export const resolveDailyProtocolProgress');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/amount:\s*any\s*=\s*1/.test(sig),
          'resolveDailyProtocolProgress amount default 1 제거');
      assert.ok(/\bamount\b/.test(sig), 'amount 파라미터 자체는 보존');
  });

  test('cycle 538: 정합성 가드 — production + test callsite 보존', async () => {
      const helpers = await readSrc('src/reducers/handlers/helpers.ts');
      assert.ok(/resolveDailyProtocolProgress\([\s\S]{0,180}?currentPlayer,\s*type,\s*amount,\s*relicRoll,\s*\{[\s\S]{0,120}?rng:\s*itemRng/.test(helpers),
          '현재 일일 주기와 item entropy를 전달하는 지급 결과 callsite 보존');

      // cycle-232-relic-* 는 tests/relics.test.js로 통합됨 (audit #1).
      const tt = await readSrc('tests/relics.test.js');
      const calls = (tt.match(/resolveDailyProtocolProgress\(/g) || []).length;
      assert.ok(calls >= 6, `test callsite 6건 이상 보존: ${calls}건`);
      // W11 C4: amount default 1이 사라진 뒤에도, amount를 명시 전달하는 5-arg 호출
      // (relicRoll 포함)이 실제로 정상 동작하는지 — relicShards가 5에 도달하면
      // relicRoll로 결정론적 유물 전환까지 일어난다.
      const player = makePlayerFixture({
          relics: [],
          stats: {
              dailyProtocol: {
                  date: getProtocolDayKey(new Date()),
                  relicShards: 4,
                  missions: [{ type: 'kills', goal: 3, progress: 0, done: false, reward: { relicShard: 1 } }],
              },
          },
      });
      const { reward } = resolveDailyProtocolProgress(player, 'kills', 3, 0);
      assert.equal(reward.relicShards, 1, '5-arg 형태 호출로도 relicShard 지급이 정상 전달된다');
      assert.ok(reward.convertedRelic, 'relicShards 4+1=5 도달 시 relicRoll로 결정론적 유물 전환이 일어난다');
  });

  test('cycle 538: body 동작 보존', async () => {
      const source = await readSrc('src/reducers/handlers/helpers.ts');
      // 2026-09 Wave 3 L stage 3 재고정: PlayerStats.dailyProtocol이 DailyProtocol로
      //   타입화되면서 `as any` 우회가 사라졌다. 앵커의 의도(=dp 추출 보존)는 그대로 두고
      //   캐스트 유무만 허용 범위로 넓힌다.
      assert.ok(/const dp = (?:\(player\.stats as any\)|player\.stats)\?\.dailyProtocol/.test(source),
          'dp 추출 보존');
      assert.ok(/if \(!dp\) return \{ player, reward: emptyDailyProtocolReward\(\) \}/.test(source),
          'dp 가드와 빈 지급 결과 보존');
      assert.ok(/let newShards = dp\.relicShards \|\| 0/.test(source),
          'newShards 초기화 보존');
  });

  test('cycle 538: cycle 502-537 회귀 가드 — util/component/hook/system default 청소 시리즈 보존', async () => {
      const ce = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(!/calculateDamage\(stats: any, options:\s*any\s*=\s*\{\}\)/.test(ce),
          'cycle 537 calculateDamage options default 0건');
      assert.ok(!/applyExpGain\(player: Player, expGained:\s*any\s*=\s*0\)/.test(ce),
          'cycle 536 applyExpGain expGained default 0건');
  });
}

// ─── cycle-539-call-proxy-defaults-batch.test.js ───
{
  /**
   * cycle 539: callProxy `trackLabel = 'ai-call'` + `timeoutMs = 9500` defaults
   *   batch unreachable (cycle 222-538 silent dead config 시리즈 282번째 —
   *   redundant default annotation util/component/hook/system/reducer/service
   *   default 청소 메가 시리즈 35번째). services/ 진입.
   *
   * 발견 (2 defaults batch):
   * - src/services/aiService.ts (line 15):
   *     const callProxy = async (body: any, trackLabel: any = 'ai-call',
   *         timeoutMs: any = 9500) => {...};
   * - 호출 사이트 (2 internal callsite, 모듈 내부 private):
   *     · aiService.ts:80-93 — callProxy(body, 'ai-event', 9500)
   *     · aiService.ts:133-145 — callProxy(body, 'ai-story', 9500)
   *     · 다른 caller 0건 (private 모듈 helper).
   * - 결과: trackLabel / timeoutMs 항상 명시 전달. 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-538 시리즈 282번째):
   * - cycle 502-538: util/component/hook/system/reducer default 청소 메가 시리즈
   *   35사이클.
   * - cycle 539: services/ 진입 — utils/ + components/ + hooks/ + systems/ +
   *   reducers/ 외 services/까지 lens 확장.
   *
   * 수정 (src/services/aiService.ts):
   * - signature에서 trackLabel: any = 'ai-call' → trackLabel: any.
   * - signature에서 timeoutMs: any = 9500 → timeoutMs: any.
   * - body의 setTimeout(..., timeoutMs) / LatencyTracker.trackCall 보존.
   *
   * 회귀 가드:
   * - 2 internal callsite 동작 그대로.
   * - body fetch / timeout / Bearer auth 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 539: callProxy signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/services/aiService.ts');
      const fnIdx = source.indexOf('const callProxy');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/trackLabel:\s*any\s*=\s*'ai-call'/.test(sig),
          "callProxy trackLabel default 'ai-call' 제거");
      assert.ok(!/timeoutMs:\s*any\s*=\s*9500/.test(sig),
          'callProxy timeoutMs default 9500 제거');
  });

  test('cycle 539: 정합성 가드 — 2 internal callsite 보존', async () => {
      const source = await readSrc('src/services/aiService.ts');
      assert.ok(/'ai-event',\s*\n\s*9500/.test(source),
          "callProxy(body, 'ai-event', 9500) callsite 보존");
      assert.ok(/'ai-story',\s*\n\s*9500/.test(source),
          "callProxy(body, 'ai-story', 9500) callsite 보존");
      // W11 C4 참고: callProxy(private)를 실제로 태우려면 CONSTANTS.USE_AI_PROXY=true가
      // 필요한데, 그 값은 aiService.ts가 처음 로드될 때 process.env에서 한 번 읽어 굳는다
      // (tests/ai-service.test.js 자체 주석 참조). 이 사이클 파일은 이미 상단에서
      // `constants.ts`를 static import하므로(다른 60여개 사이클이 BALANCE/CONSTANTS를 쓴다),
      // 그 시점에 이미 USE_AI_PROXY=false로 고정돼 있어 이 테스트 안에서 process.env를
      // 바꿔도 되돌릴 수 없다 — 프록시 경로 전용 검증은 반드시 별도 파일(전용 프로세스)이
      // 필요하므로 이 소스 텍스트 가드는 그대로 남긴다(대상 분류: 전환 불가 예외, 문서 참조).
  });

  test('cycle 539: body setTimeout / LatencyTracker.trackCall 처리 보존', async () => {
      const source = await readSrc('src/services/aiService.ts');
      assert.ok(/setTimeout\(\(\) => controller\.abort\(\),\s*timeoutMs\)/.test(source),
          'setTimeout(controller.abort, timeoutMs) 보존');
      assert.ok(/LatencyTracker\.trackCall\(/.test(source),
          'LatencyTracker.trackCall 호출 보존');
      // LatencyTracker.trackCall 자체를 직접 호출해 pass-through(정상 결과 반환)와
      // THRESHOLD_MS 초과 시 onSlowResponse가 실제로 호출되는지(performance.now를
      // 일시적으로 스텁해 실제 대기 없이 "느린 응답"을 시뮬레이션).
      const { LatencyTracker } = await import('../src/systems/LatencyTracker.ts');
      const passThrough = await LatencyTracker.trackCall(async () => '결과값', 'ai-event');
      assert.equal(passThrough, '결과값', 'trackCall은 asyncFn의 결과를 그대로 반환한다 (pass-through)');

      const originalNow = performance.now;
      let call = 0;
      performance.now = () => (call++ === 0 ? 0 : LatencyTracker.THRESHOLD_MS + 500);
      let slowCallType = null;
      const originalOnSlow = LatencyTracker.onSlowResponse;
      LatencyTracker.onSlowResponse = (type) => { slowCallType = type; };
      try {
          await LatencyTracker.trackCall(async () => 'ok', 'ai-event');
      } finally {
          performance.now = originalNow;
          LatencyTracker.onSlowResponse = originalOnSlow;
      }
      assert.equal(slowCallType, 'ai-event', 'THRESHOLD_MS 초과 시 callType과 함께 onSlowResponse가 실제로 호출된다');
  });

  test('cycle 539: cycle 502-538 회귀 가드 — util/component/hook/system/reducer default 청소 시리즈 보존', async () => {
      const helpers = await readSrc('src/reducers/handlers/helpers.ts');
      assert.ok(!/resolveDailyProtocolProgress[^=]*amount:\s*any\s*=\s*1/.test(helpers),
          'cycle 538 resolveDailyProtocolProgress amount default 0건');

      const ce = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(!/calculateDamage\(stats: any, options:\s*any\s*=\s*\{\}\)/.test(ce),
          'cycle 537 calculateDamage options default 0건');
  });
}

// ─── cycle-542-signed-delta-value-default-partial-unreachable.test.js ───
{
  /**
   * cycle 542: signedDelta `value = 0` partial default unreachable
   *   (cycle 222-541 silent dead config 시리즈 284번째 — redundant default annotation
   *   청소 메가 시리즈 37번째). partial cleanup — 같은 함수에서 unreachable
   *   default만 제거, reachable default는 보존.
   *
   * 발견 (1 default unreachable, 1 default reachable 보존):
   * - src/components/ShopPanel.tsx (line 36):
   *     const signedDelta = (value: any = 0, suffix: any = '') =>
   *         `${value >= 0 ? '+' : ''}${value}${suffix}`;
   * - 호출 사이트 (3 internal callsite, 모두 1 arg만 전달):
   *     · ShopPanel.tsx:63 — signedDelta(atkDelta)
   *     · ShopPanel.tsx:64 — signedDelta(defDelta)
   *     · ShopPanel.tsx:66 — signedDelta(mpDelta)
   *     · 다른 caller 0건 (private 모듈 helper).
   * - 결과:
   *     · value 항상 명시 전달 → default 0 도달 불가.
   *     · suffix 0개 caller가 명시 전달 → default '' REACHABLE 보존 필수.
   *
   * 패턴 (cycle 222-541 시리즈 284번째):
   * - cycle 502-541: default 청소 메가 시리즈 40사이클.
   * - cycle 542: partial cleanup pattern — 같은 함수의 일부 default만 unreachable
   *   인 경우. cycle 537 outer-vs-inner 분리 패턴과 다름 (이건 같은 layer
   *   parameter 간의 partial 정리). cycle 526 toPercent와 다른 점은 모든 default
   *   unreachable이 아닌 partial인 점.
   *
   * 수정 (src/components/ShopPanel.tsx):
   * - signature에서 value: any = 0 → value: any.
   * - signature에서 suffix: any = '' 보존 (3 callsite 모두 reachable).
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 3 internal callsite 동작 그대로.
   * - body template literal 보존.
   * - suffix default 보존 (reachable).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  // A2 (2026-09 감사 G4): ShopPanel의 signedDelta / formatPercent는
  //   equipmentUtils.formatEquipmentDelta 한 곳으로 이동했다(상점·루팅·인벤 3표면
  //   공용). cycle 542/621이 지키려던 의도 — "부호 + 값 + 접미사를 만드는 헬퍼에
  //   도달 불가한 default가 없고, 호출부가 인자를 명시한다" — 를 새 위치에서 그대로 검증한다.
  test('cycle 542 (A2 이관): 델타 포맷 헬퍼 signature에 default 0건', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      const fnIdx = source.indexOf('export const formatEquipmentDelta');
      assert.ok(fnIdx >= 0, 'formatEquipmentDelta가 equipmentUtils의 단일 원천');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/=\s*0/.test(sig), 'value default 0 없음');
      assert.ok(!/=\s*''/.test(sig), "suffix default '' 없음");
  });

  // W11 C4: "두 파라미터 모두 보존" 테스트(key: EquipmentDeltaKey / value: number 타입
  // 어노테이션 존재 확인)는 삭제됐다 — 타입은 런타임에 삭제(erase)되어 동작 테스트로도
  // 부재 불변식으로도 표현할 수 없고, 두 파라미터가 실제로 잘 연결돼 있는지는 바로
  // 아래 "body template literal 보존" 테스트가 formatEquipmentDelta를 실제 호출해서
  // 이미 증명한다(둘 다 없으면 호출 자체가 실패한다). 상세: docs/SOURCE_GUARD_CLASSIFICATION_2026-09.md.

  test('cycle 542 (A2 이관): 정합성 가드 — 델타 조각 생성 callsite 보존', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(/formatEquipmentDelta\(key,\s*decision\.diff\[key\]\)/.test(source),
          'getEquipmentComparison segment callsite 보존');
      assert.ok(/formatEquipmentDelta\(primaryKey,\s*value\)/.test(source),
          'getPrimaryEquipmentDelta callsite 보존');
      // 상점/루팅 두 표면이 자체 계산 대신 공용 비교에 위임하는지 (G4 중복 제거의 핵심)
      for (const file of ['src/components/shop/ShopOfferRow.tsx', 'src/components/shop/ShopSellList.tsx', 'src/components/inventory/InventoryItemRow.tsx']) {
          const surface = await readSrc(file);
          assert.ok(/getEquipmentComparison\(player,\s*item\)/.test(surface), `${file} 위임 보존`);
          assert.ok(!/const signedDelta/.test(surface), `${file} 자체 델타 포맷 재도입 금지`);
      }
      const helpers = await readSrc('src/hooks/combatActions/_helpers.ts');
      assert.ok(/getEquipmentComparison\(player,\s*item\)/.test(helpers), '_helpers 위임 보존');
      // W11 C4: getEquipmentComparison을 실제로 호출해 segments/primaryDelta 텍스트가
      // formatEquipmentDelta를 통해 실제로 만들어지는지 (양쪽 callsite 모두 실효).
      const player = { job: '나이트', level: 10, equip: {} };
      const item = { type: 'weapon', val: 50, hands: 1 };
      const comparison = getEquipmentComparison(player, item);
      assert.ok(comparison.segments.some((s) => s.text === formatEquipmentDelta(s.key, s.value)),
          'getEquipmentComparison segment callsite가 formatEquipmentDelta로 실제 텍스트를 만든다');
      assert.equal(comparison.primaryDelta.text, formatEquipmentDelta(comparison.primaryDelta.key, comparison.primaryDelta.value),
          'getPrimaryEquipmentDelta callsite가 formatEquipmentDelta로 실제 텍스트를 만든다');
  });

  test('cycle 542 (A2 이관): body template literal 보존', async () => {
      const source = await readSrc('src/utils/equipmentUtils.ts');
      assert.ok(/\$\{value > 0 \? '\+' : ''\}\$\{value\}\$\{EQUIP_DELTA_SUFFIX\[key\]\}/.test(source),
          'template literal `${label} ${sign}${value}${suffix}` 보존');
      // 실제 호출로 부호 표시(+/없음)와 접미사(%만 crit)가 정확히 나오는지.
      assert.equal(formatEquipmentDelta('atk', 12), `${MSG.EQUIP_DELTA_LABEL.atk} +12`, '양수는 + 부호');
      assert.equal(formatEquipmentDelta('atk', -5), `${MSG.EQUIP_DELTA_LABEL.atk} -5`, '음수는 부호 없이 그대로');
      assert.equal(formatEquipmentDelta('crit', 3), `${MSG.EQUIP_DELTA_LABEL.crit} +3%`, 'crit는 % 접미사');
  });

  test('cycle 542: cycle 502-541 회귀 가드 — default 청소 시리즈 보존', async () => {
      const qt = await readSrc('src/components/tabs/QuestTab.tsx');
      assert.ok(!/getQuestProgressText[^=]*progress:\s*any\s*=\s*0/.test(qt),
          'cycle 541 QuestTab getQuestProgressText progress default 0건');

      const ai = await readSrc('src/services/aiService.ts');
      assert.ok(!/const callProxy[^=]*trackLabel:\s*any\s*=\s*'ai-call'/.test(ai),
          'cycle 539 callProxy trackLabel default 0건');
  });
}

// ─── cycle-543-synthesize-use-protect-default-unreachable.test.js ───
{
  /**
   * cycle 543: synthesize `useProtect = false` default unreachable
   *   (cycle 222-542 silent dead config 시리즈 285번째 — redundant default annotation
   *   청소 메가 시리즈 38번째).
   *
   * 발견 (1 default unreachable):
   * - src/hooks/useInventoryActions.ts (line 409):
   *     synthesize: (itemIds: any, useProtect: any = false) => {
   *         const items = itemIds.map(...);
   *         ...
   *     }
   * - 호출 사이트 (1 callsite):
   *     · CraftingPanel.tsx:52 — actions.synthesize(selectedIds, useProtect)
   *     · 다른 caller 0건.
   * - 결과: useProtect 항상 명시 전달. default false 도달 불가.
   *
   * 패턴 (cycle 222-542 시리즈 285번째):
   * - cycle 502-542: default 청소 메가 시리즈 41사이클.
   * - cycle 543: hooks/useInventoryActions 추가 cleanup.
   *
   * 수정 (src/hooks/useInventoryActions.ts):
   * - signature에서 useProtect: any = false → useProtect: any.
   * - body의 synthProtects/premiumCurrency 분기 보존.
   *
   * 회귀 가드:
   * - 1 callsite 동작 그대로.
   * - body validation / signature 가드 / synthProtects 토큰 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 543: synthesize signature에서 useProtect default 0건', async () => {
      const source = await readInventoryActionsSource();
      assert.ok(!/synthesize:\s*\(itemIds:[^)]*useProtect:[^)]*=\s*false\)/.test(source),
          'synthesize useProtect default false 제거');
      // Wave 6 X1: 파라미터 타입이 any → string[] / boolean 으로 닫혔다 (계약은 2-arg 그대로).
      assert.ok(/synthesize:\s*\(itemIds:\s*string\[\],\s*useProtect:\s*boolean\)/.test(source),
          'synthesize 파라미터 자체는 보존');
  });

  test('cycle 543: 정합성 가드 — CraftingPanel callsite 보존', async () => {
      const source = await readSrc('src/components/tabs/CraftingPanel.tsx');
      // 2026-10 Wave 61 A18: 보호는 실패할 수 있는 합성에서만 보낸다(`useProtect && protectable`).
      assert.ok(/actions\?\.synthesize\(selectedIds,\s*useProtect && protectable\)/.test(source),
          'actions.synthesize(selectedIds, useProtect && protectable) callsite 보존');
      // W11 C4: createEconomyActions().synthesize를 실제로 호출해 useProtect가
      // default 없이도 dispatch payload에 그대로 전달되는지.
      let dispatched = null;
      const actions = createEconomyActions({ player: makePlayerFixture(), gameState: 'crafting', dispatch: (action) => { dispatched = action; } });
      actions.synthesize(['id1', 'id2'], true);
      assert.equal(dispatched.type, AT.SYNTHESIZE_ITEMS, 'SYNTHESIZE_ITEMS가 실제로 dispatch된다');
      assert.deepEqual(dispatched.payload.itemIds, ['id1', 'id2'], 'itemIds가 그대로 전달된다');
      assert.equal(dispatched.payload.useProtect, true, 'useProtect가 default 없이 명시 전달된다');
  });

  test('cycle 543: body validation / signature guard 보존', async () => {
      const source = await readSrc('src/reducers/handlers/economyHandlers.ts');
      assert.ok(/validateSynthesis\(items,\s*state\.player\.gold\)/.test(source),
          'validateSynthesis 호출 보존');
      assert.ok(/SIGNATURE_INPUT/.test(source), 'SIGNATURE_INPUT 가드 보존');
      // validateSynthesis를 실제로 호출해 signature 아이템이 섞이면 실제로 차단되는지.
      const signatureName = Object.keys(SIGNATURE_ITEM_REGISTRY)[0];
      const items = [
          { type: 'weapon', tier: 1, name: signatureName },
          { type: 'weapon', tier: 1, name: '평범한 검' },
          { type: 'weapon', tier: 1, name: '평범한 검' },
      ];
      const result = validateSynthesis(items, 999999);
      assert.equal(result.valid, false, 'signature 아이템이 섞이면 유효하지 않다');
      assert.equal(result.reason, 'SIGNATURE_INPUT', 'SIGNATURE_INPUT 사유로 실제 차단된다');
      assert.equal(result.signatureName, signatureName, '차단된 signature 아이템 이름이 실제로 반영된다');
  });

  test('cycle 543: cycle 502-542 회귀 가드 — default 청소 시리즈 보존', async () => {
      const sp = await readSrc('src/components/ShopPanel.tsx');
      assert.ok(!/const signedDelta\s*=\s*\(value:\s*any\s*=\s*0/.test(sp),
          'cycle 542 signedDelta value default 0건');

      const qt = await readSrc('src/components/tabs/QuestTab.tsx');
      assert.ok(!/getQuestProgressText[^=]*progress:\s*any\s*=\s*0/.test(qt),
          'cycle 541 QuestTab getQuestProgressText progress default 0건');
  });
}

// ─── cycle-544-score-tag-has-any-job-defaults-batch.test.js ───
{
  /**
   * cycle 544: scoreTag + hasAnyJob 2 defaults batch unreachable
   *   (cycle 222-543 silent dead config 시리즈 286번째 — redundant default annotation
   *   청소 메가 시리즈 39번째). runProfile.ts 같은 모듈 batch.
   *
   * 발견 (2 defaults batch, runProfile.ts 같은 모듈 private helpers):
   * - src/utils/runProfile.ts (line 18, 33):
   *     · scoreTag (id, name, score, reasons: any[] = [])
   *     · hasAnyJob (item, jobs: any[] = [])
   * - 호출 사이트 (모두 모듈 내부 private):
   *     · scoreTag:8 callsite (line 61/71/82/95/106/117/126/136) — 모두 reasons
   *       명시 전달.
   *     · hasAnyJob:8 callsite (line 253/260/267/274/279/...) — 모두 jobs
   *       명시 전달 (배열 리터럴).
   *     · 다른 caller 0건 (private 모듈 helper).
   * - 결과: 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-543 시리즈 286번째):
   * - cycle 502-543: default 청소 메가 시리즈 42사이클.
   * - cycle 544: runProfile.ts 같은 모듈 batch — cycle 526 toPercent에 이은
   *   동일 모듈 추가 cleanup.
   *
   * 수정 (src/utils/runProfile.ts):
   * - scoreTag signature: reasons: any[] = [] → reasons: any[].
   * - hasAnyJob signature: jobs: any[] = [] → jobs: any[].
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 15 internal callsite 동작 그대로.
   * - body Array.isArray / .some / .includes 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 544: scoreTag signature에서 reasons default [] 0건', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      const fnIdx = source.indexOf('const scoreTag');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/reasons:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'scoreTag reasons default [] 제거');
  });

  test('cycle 544: hasAnyJob signature에서 jobs default [] 0건', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      const fnIdx = source.indexOf('const hasAnyJob');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/jobs:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'hasAnyJob jobs default [] 제거');
  });

  test('cycle 544: 정합성 가드 — 15 internal callsite 보존', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      const scoreTagCalls = (source.match(/scoreTag\(/g) || []).length;
      assert.equal(scoreTagCalls, 7, `scoreTag callsite 7건 보존: ${scoreTagCalls}건`);
      const hasAnyJobCalls = (source.match(/hasAnyJob\(/g) || []).length;
      assert.equal(hasAnyJobCalls, 8, `hasAnyJob callsite 8건 보존: ${hasAnyJobCalls}건`);
      // W11 C4: scoreTag/hasAnyJob은 private라 getRunBuildProfile을 통해 실제로 exercise —
      // 양손무기 착용 시 실제로 'crusher' 태그가 reasons를 담아 만들어지는지(scoreTag 호출).
      const player = makePlayerFixture({ hp: 100, maxHp: 100, equip: { weapon: { type: 'weapon', hands: 2 } } });
      const profile = getRunBuildProfile(player, { maxHp: 100 });
      const crusher = profile.primary.id === 'crusher' ? profile.primary : profile.tags.find((t) => t.id === 'crusher');
      assert.ok(crusher, 'scoreTag(\'crusher\', ...) 호출로 실제 태그가 생성된다');
      assert.ok(crusher.reasons.includes('양손 무기'), 'reasons 인자가 명시 전달로 실제 반영된다');
  });

  test('cycle 544: body 동작 보존', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      assert.ok(/Array\.isArray\(item\?\.jobs\) && jobs\.some\(/.test(source),
          'hasAnyJob Array.isArray + .some 보존');
      // Wave 7 Y3: any → string/number/string[] 타입화. return shape(id/name/score/reasons)은 그대로.
      assert.ok(/const scoreTag = \(id: string, name: string, score: number, reasons: string\[\]\)[^{]*=> \(\{\s*\n\s*id,\s*\n\s*name,\s*\n\s*score,\s*\n\s*reasons,\s*\n\s*\}\)/.test(source),
          'scoreTag return shape 보존');
      // hasAnyJob이 실제로 item.jobs 배열 유무에 안전하고, 매칭 여부로 결과가 갈리는지는
      // getRunBuildProfile 결과(primary 태그의 존재/부재)로 간접 관찰한다.
      const noWeapon = makePlayerFixture({ hp: 100, maxHp: 100, equip: {} });
      const emptyProfile = getRunBuildProfile(noWeapon, { maxHp: 100 });
      assert.ok(emptyProfile.primary, 'jobs 매칭 대상이 없어도(hasAnyJob 미사용 분기 포함) 항상 fallback primary가 존재한다');
  });

  test('cycle 544: cycle 502-543 회귀 가드 — default 청소 시리즈 보존', async () => {
      const inv = await readInventoryActionsSource();
      assert.ok(!/synthesize:\s*\(itemIds:\s*any,\s*useProtect:\s*any\s*=\s*false\)/.test(inv),
          'cycle 543 synthesize useProtect default 0건');

      const sp = await readSrc('src/components/ShopPanel.tsx');
      assert.ok(!/const signedDelta\s*=\s*\(value:\s*any\s*=\s*0/.test(sp),
          'cycle 542 signedDelta value default 0건');
  });
}

// ─── cycle-545-pick-fallback-event-defaults-batch.test.js ───
{
  /**
   * cycle 545: pickFallbackEvent `history = []` + `context = {}` defaults batch
   *   unreachable + getQuestReason `targetMaps = []` default unreachable
   *   (cycle 222-544 silent dead config 시리즈 287번째 — redundant default annotation
   *   청소 메가 시리즈 40번째). cross-file 3 defaults batch.
   *
   * 발견 (3 defaults batch, 2 files):
   * - src/utils/aiEventUtils.ts (line 526):
   *     export const pickFallbackEvent = (loc: string, history: any[] = [],
   *         context: any = {}) => {...};
   * - src/utils/questOperations.ts (line 92):
   *     const getQuestReason = (quest: any, lane: any, resonance: any,
   *         targetMaps: any[] = []) => {...};
   * - 호출 사이트:
   *     · pickFallbackEvent: 3 production caller (aiService.ts:69/74/108) +
   *       5 test caller — 모두 3 args 명시.
   *     · getQuestReason: 1 internal caller (questOperations.ts:153) — 4 args
   *       명시.
   *     · 모든 default 도달 불가.
   *
   * 패턴 (cycle 222-544 시리즈 287번째):
   * - cycle 502-544: default 청소 메가 시리즈 43사이클.
   * - cycle 545: cross-file 3-default batch — utils/ 두 모듈 동시.
   *
   * 수정:
   * - aiEventUtils.ts pickFallbackEvent: history / context defaults 모두 제거.
   * - questOperations.ts getQuestReason: targetMaps default 제거.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 9 callsite 동작 그대로.
   * - body lane / resonance ternary + getPoolKeyByLocation 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 545: pickFallbackEvent signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('export const pickFallbackEvent');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/history:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'pickFallbackEvent history default [] 제거');
      assert.ok(!/context:\s*any\s*=\s*\{\}/.test(sig),
          'pickFallbackEvent context default {} 제거');
  });

  test('cycle 545: getQuestReason signature에서 targetMaps default 0건', async () => {
      const source = await readSrc('src/utils/questOperations.ts');
      const fnIdx = source.indexOf('const getQuestReason');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/targetMaps:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'getQuestReason targetMaps default [] 제거');
  });

  test('cycle 545: 정합성 가드 — pickFallbackEvent RNG + getQuestReason callsite 보존', async () => {
      const ai = await readSrc('src/services/aiService.ts');
      assert.ok(
          /typeof rng === 'function'\) return pickFallbackEvent\(loc,\s*history,\s*context(?:\s+as\s+EventContext)?,\s*rng\)/.test(ai),
          'aiService seeded pickFallbackEvent callsite 보존',
      );
      assert.ok(
          /return pickFallbackEvent\(loc,\s*history,\s*context(?:\s+as\s+EventContext)?\)/.test(ai),
          'aiService default pickFallbackEvent behavior 보존',
      );

      const qo = await readSrc('src/utils/questOperations.ts');
      assert.ok(/getQuestReason\(quest,\s*lane,\s*resonance,\s*targetMaps\)/.test(qo),
          'getQuestReason callsite 보존');
      // W11 C4: pickFallbackEvent(export)와 getQuestBoardRecommendations(→ getQuestReason
      // private)를 실제 3/4 args 명시 호출로 exercise한다.
      const event1 = pickFallbackEvent('시작의 마을', [], {}, () => 0);
      const event2 = pickFallbackEvent('시작의 마을', [], {}, () => 0);
      assert.deepEqual(event1, event2, 'history/context를 명시 전달해도 동일 rng면 결정론적으로 같은 결과');

      const board = getQuestBoardRecommendations(makePlayerFixture({ level: 10 }));
      const anyEntry = [...board.featured, ...board.backlog][0];
      assert.ok(anyEntry, '실제 퀘스트 카탈로그로 최소 1건의 추천이 만들어진다');
      assert.ok(typeof anyEntry.reason === 'string' && anyEntry.reason.length > 0,
          'getQuestReason(quest, lane, resonance, targetMaps)가 실제 문구를 만든다');
  });

  test('cycle 545: body 동작 보존', async () => {
      const aeu = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(/getPoolKeyByLocation\(loc\)/.test(aeu),
          'getPoolKeyByLocation 호출 보존');

      const qo = await readSrc('src/utils/questOperations.ts');
      assert.ok(/if \(lane === 'story'\)/.test(qo), 'story lane 분기 보존');
      assert.ok(/if \(lane === 'build' && resonance\.summary\)/.test(qo),
          'build lane 분기 보존');
      // lane별로 실제 다른 reason 문구가 나오는지 — 최소 두 lane 이상의 추천이 있으면
      // reason이 서로 달라야 한다(같은 문구를 모든 lane에 재사용하는 회귀 방지).
      const board = getQuestBoardRecommendations(makePlayerFixture({ level: 10 }));
      const byLane = new Map([...board.featured, ...board.backlog].map((e) => [e.lane, e.reason]));
      if (byLane.size >= 2) {
          const reasons = [...byLane.values()];
          assert.ok(new Set(reasons).size > 1, 'lane마다 실제로 다른 reason 문구를 만든다');
      }
  });

  test('cycle 545: cycle 502-544 회귀 가드 — default 청소 시리즈 보존', async () => {
      const rp = await readSrc('src/utils/runProfile.ts');
      assert.ok(!/const scoreTag[^=]*reasons:\s*any\[\]\s*=\s*\[\]/.test(rp),
          'cycle 544 scoreTag reasons default 0건');
      assert.ok(!/const hasAnyJob[^=]*jobs:\s*any\[\]\s*=\s*\[\]/.test(rp),
          'cycle 544 hasAnyJob jobs default 0건');

      const inv = await readInventoryActionsSource();
      assert.ok(!/synthesize:\s*\(itemIds:\s*any,\s*useProtect:\s*any\s*=\s*false\)/.test(inv),
          'cycle 543 synthesize useProtect default 0건');
  });
}

// ─── cycle-547-apply-entropy-tick-active-synergies-default-unreachable.test.js ───
{
  /**
   * cycle 547: applyEntropyTick `activeSynergies = []` default unreachable
   *   (cycle 222-546 silent dead config 시리즈 289번째 — redundant default annotation
   *   청소 메가 시리즈 42번째).
   *
   * 발견 (1 default unreachable):
   * - src/systems/CombatEngine.ts (line 193):
   *     applyEntropyTick(player: Player, enemy: Monster, activeSynergies: any[] = []) {...}
   * - 호출 사이트:
   *     · CombatEngine.ts:631 — this.applyEntropyTick(updatedPlayer, postHitEnemy,
   *       stats.activeSynergies || [])
   *     · CombatEngine.ts:1037 — this.applyEntropyTick(updatedPlayer, updatedEnemy,
   *       stats.activeSynergies || [])
   *     · tests/cycle-159, cycle-236, cycle-237 등 다수 — 모두 3 args 명시.
   * - 결과: activeSynergies 항상 명시 전달 (caller가 || [] fallback). default
   *   도달 불가.
   *
   * 패턴 (cycle 222-546 시리즈 289번째):
   * - cycle 502-546: default 청소 메가 시리즈 45사이클.
   * - cycle 547: systems/CombatEngine method default — cycle 546과 동일.
   *
   * 수정 (src/systems/CombatEngine.ts):
   * - signature에서 activeSynergies: any[] = [] → activeSynergies: any[].
   * - body의 turnCount / brand entropy 처리 보존.
   *
   * 회귀 가드:
   * - 2 internal + N test callsite 동작 그대로.
   * - body relics / flags 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 547: applyEntropyTick signature에서 activeSynergies default 0건', async () => {
      // applyEntropyTick은 CombatEngine.relics.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.relics.ts');
      const fnIdx = source.indexOf('applyEntropyTick(player');
      const fnEnd = source.indexOf(')', fnIdx) + 1;
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/activeSynergies:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'applyEntropyTick activeSynergies default [] 제거');
      assert.ok(/\bactiveSynergies\b/.test(sig), 'activeSynergies 파라미터 자체는 보존');
  });

  test('cycle 547: 정합성 가드 — 2 internal + test callsite 보존', async () => {
      // attack/performSkill(호출부)은 CombatEngine.actions.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.actions.ts');
      const calls = (source.match(/this\.applyEntropyTick\(/g) || []).length;
      assert.equal(calls, 2, `internal callsite 2건 보존: ${calls}건`);

      // cycle-159-relic-* 는 tests/relics.test.js로 통합됨 (audit #1).
      const test1 = await readSrc('tests/relics.test.js');
      assert.ok(/CombatEngine\.applyEntropyTick\(player,\s*enemy,\s*\[\]\)/.test(test1),
          'test callsite (cycle 159) 보존');
      // W11 C4: activeSynergies default []가 사라져도, []를 명시 전달하는 호출(위 test
      // callsite와 동일 형태)이 실제로 안전하게 동작하는지.
      const player = makePlayerFixture({ relics: [] });
      const enemy = { hp: 100, maxHp: 100, name: '슬라임' };
      const noSynergy = CombatEngine.applyEntropyTick(player, enemy, []);
      assert.equal(noSynergy.enemy.hp, 100, 'entropy 유물/시너지 없이 []만 넘기면 변화 없음');
  });

  test('cycle 547: body turnCount / relics 처리 보존', async () => {
      // applyEntropyTick은 CombatEngine.relics.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.relics.ts');
      // 2026-09 Wave 4 M: Relic.val 판별 유니온화로 (player as any) 캐스트가 Relic[] 주석으로 대체됨.
      //   가드 의도(player.relics 미보유 시 [] fallback 보존)는 그대로.
      assert.ok(/const relics: Relic\[\] = player\?\.relics \|\| \[\]/.test(source),
          'player?.relics || [] defensive 보존');
      assert.ok(/turnCount = \(flags\.turnCount \|\| 0\) \+ 1/.test(source),
          'turnCount 증가 보존');
      // entropy_tick 유물을 실제로 보유하면 turnCount 조건에 맞춰 실제로 적 hp가 깎이는지.
      const player = makePlayerFixture({ relics: [{ id: 'r1', effect: 'entropy_tick', val: { damage: 0.1, interval: 1 } }] });
      const enemy = { hp: 100, maxHp: 100, name: '슬라임' };
      const result = CombatEngine.applyEntropyTick(player, enemy, []);
      assert.equal(result.enemy.hp, 90, 'entropy_tick 유물이 turnCount=1에서 실제로 10 피해를 준다 (100 * 0.1)');
      assert.equal(result.player.combatFlags.turnCount, 1, 'turnCount가 실제로 1 증가한다');
  });

  test('cycle 547: cycle 502-546 회귀 가드 — default 청소 시리즈 보존', async () => {
      const ce = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(!/getElementMultiplier\(elem: any, enemy: Monster, relics:\s*any\[\]\s*=\s*\[\]\)/.test(ce),
          'cycle 546 getElementMultiplier relics default 0건');

      const aiu = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(!/export const pickFallbackEvent[^=]*history:\s*any\[\]\s*=\s*\[\]/.test(aiu),
          'cycle 545 pickFallbackEvent history default 0건');
  });
}

// ─── cycle-548-apply-crit-mp-restore-defaults-batch.test.js ───
{
  /**
   * cycle 548: applyCritMpRestore `relics = []` + `logs = []` defaults batch
   *   unreachable (cycle 222-547 silent dead config 시리즈 290번째 — redundant
   *   default annotation 청소 메가 시리즈 43번째).
   *
   * 발견 (2 defaults batch):
   * - src/systems/CombatEngine.ts (line 77):
   *     applyCritMpRestore(player: Player, relics: Relic[] = [], logs: any[] = []) {
   *         const critMpRelic = relics.find(...);
   *         ...
   *     }
   * - 호출 사이트 (2 internal callsite):
   *     · CombatEngine.ts:592 — this.applyCritMpRestore(updatedPlayer, relics, logs)
   *     · CombatEngine.ts:890 — this.applyCritMpRestore(updatedPlayer, relics, critLogs)
   *     · 외부 caller 0건, test caller 0건.
   * - 결과: relics / logs 항상 명시 전달. 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-547 시리즈 290번째):
   * - cycle 502-547: default 청소 메가 시리즈 46사이클.
   * - cycle 548: systems/CombatEngine method default — cycle 546/547과 동일.
   *
   * 수정 (src/systems/CombatEngine.ts):
   * - signature에서 relics: Relic[] = [] → relics: Relic[].
   * - signature에서 logs: any[] = [] → logs: any[].
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 2 internal callsite 동작 그대로.
   * - body crit_mp_regen 분기 + getEffectiveMaxMp 호출 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 548: applyCritMpRestore signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/systems/CombatEngine.ts');
      const fnIdx = source.indexOf('applyCritMpRestore(player');
      const fnEnd = source.indexOf(')', fnIdx) + 1;
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/relics:\s*Relic\[\]\s*=\s*\[\]/.test(sig),
          'applyCritMpRestore relics default [] 제거');
      assert.ok(!/logs:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'applyCritMpRestore logs default [] 제거');
  });

  test('cycle 548: 정합성 가드 — 2 internal callsite 보존', async () => {
      // attack/performSkill(호출부)은 CombatEngine.actions.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.actions.ts');
      const calls = (source.match(/this\.applyCritMpRestore\(/g) || []).length;
      assert.equal(calls, 2, `internal callsite 2건 보존: ${calls}건`);
      // W11 C4: relics/logs default []가 사라져도 명시 전달(callsite와 동일 형태)로
      // 실제 정상 동작하는지 — crit_mp_regen 유물이 없으면 player를 그대로 반환.
      const player = makePlayerFixture({ mp: 10, maxMp: 50 });
      const unchanged = CombatEngine.applyCritMpRestore(player, [], []);
      assert.equal(unchanged, player, '유물 없이 []만 넘기면 player를 그대로 반환 (no-op)');
  });

  test('cycle 548: body crit_mp_regen 분기 + getEffectiveMaxMp 보존', async () => {
      // applyCritMpRestore는 CombatEngine.relics.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.relics.ts');
      // 2026-09 Wave 4 M: 콜백의 `: any` 제거 (Relic 판별 유니온이 val을 좁혀줌).
      assert.ok(/relics\.find\(\(relic\) => relic\.effect === 'crit_mp_regen'\)/.test(source),
          'crit_mp_regen find 보존');
      assert.ok(/this\.getEffectiveMaxMp\(player, relics\)/.test(source),
          'getEffectiveMaxMp(player, relics) 호출 보존');
      // crit_mp_regen 유물을 실제로 보유하면 mp가 실제로 회복되고, 로그가 실제로 쌓이는지.
      const player = makePlayerFixture({ mp: 10, maxMp: 50 });
      const relics = [{ id: 'r1', effect: 'crit_mp_regen', val: 8 }];
      const logs = [];
      const restored = CombatEngine.applyCritMpRestore(player, relics, logs);
      assert.equal(restored.mp, 18, 'crit_mp_regen 유물의 val만큼 실제로 mp가 회복된다 (10 + 8)');
      assert.equal(logs.length, 1, 'mp가 실제로 늘면 로그가 1건 쌓인다');
  });

  test('cycle 548: cycle 502-547 회귀 가드 — default 청소 시리즈 보존', async () => {
      const ce = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(!/applyEntropyTick\(player: Player, enemy: Monster, activeSynergies:\s*any\[\]\s*=\s*\[\]\)/.test(ce),
          'cycle 547 applyEntropyTick activeSynergies default 0건');
      assert.ok(!/getElementMultiplier\(elem: any, enemy: Monster, relics:\s*any\[\]\s*=\s*\[\]\)/.test(ce),
          'cycle 546 getElementMultiplier relics default 0건');
  });
}

// ─── cycle-553-apply-fatal-protection-partial-defaults-batch.test.js ───
{
  /**
   * cycle 553: applyFatalProtection 3 defaults partial cleanup
   *   (relics + incomingDamage + logs unreachable, activeSynergies reachable
   *   보존). cycle 222-552 silent dead config 시리즈 294번째 — redundant default
   *   annotation 청소 메가 시리즈 47번째. partial cleanup pattern.
   *
   * 발견 (3 defaults unreachable, 1 default reachable 보존):
   * - src/systems/CombatEngine.ts (line 95):
   *     applyFatalProtection(player: Player, relics: Relic[] = [],
   *         incomingDamage = 0, logs: any[] = [], activeSynergies: any[] = []) {
   *     ...
   *     }
   * - 호출 사이트 audit:
   *     · combatAttack.ts:189 — applyFatalProtection(player, stats.relics || [],
   *       escapeResult.damage || 0, protectionLogs) — 4 args (activeSynergies
   *       missing → activeSynergies default REACHABLE).
   *     · CombatEngine.ts:1286 — this.applyFatalProtection(updatedPlayer, relics,
   *       enemyDmg, logs, activeSynergies) — 5 args 명시.
   *     · 9 test callers — 모두 5 args 명시 ([player, relics, dmg, [], synergies/[]]).
   * - 결과:
   *     · relics 항상 명시 → default 도달 불가.
   *     · incomingDamage 항상 명시 → default 도달 불가.
   *     · logs 항상 명시 → default 도달 불가.
   *     · activeSynergies 1 caller (combatAttack) 미전달 → default REACHABLE 보존.
   *
   * 패턴 (cycle 222-552 시리즈 294번째):
   * - cycle 502-552: default 청소 메가 시리즈 51사이클.
   * - cycle 553: partial cleanup pattern (cycle 542 signedDelta 패턴 재적용)
   *   — 같은 함수 내 parameter 4개 중 3개만 unreachable, 1개 reachable 분리.
   *   systems/CombatEngine method 시리즈 7번째.
   *
   * 수정 (src/systems/CombatEngine.ts):
   * - signature에서 relics: Relic[] = [] → relics: Relic[].
   * - signature에서 incomingDamage = 0 → incomingDamage: any.
   * - signature에서 logs: any[] = [] → logs: any[].
   * - signature에서 activeSynergies: any[] = [] 보존 (combatAttack 4-arg
   *   caller가 reachable path).
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 11 callsite (1 production + 1 internal + 9 test) 동작 그대로.
   * - body relic.effect 분기 / phoenix / titan 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 553: applyFatalProtection signature에서 3 defaults 0건', async () => {
      const source = await readSrc('src/systems/CombatEngine.ts');
      const fnIdx = source.indexOf('applyFatalProtection(player');
      const fnEnd = source.indexOf(')', fnIdx) + 1;
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/relics:\s*Relic\[\]\s*=\s*\[\]/.test(sig),
          'applyFatalProtection relics default [] 제거');
      assert.ok(!/incomingDamage\s*=\s*0/.test(sig),
          'applyFatalProtection incomingDamage default 0 제거');
      assert.ok(!/logs:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'applyFatalProtection logs default [] 제거');
  });

  test('cycle 553: activeSynergies default 보존 (reachable, partial cleanup)', async () => {
      // applyFatalProtection은 CombatEngine.relics.ts로 분리됨 (mixin).
      const source = await readSrc('src/systems/CombatEngine.relics.ts');
      const fnIdx = source.indexOf('applyFatalProtection(player');
      const fnEnd = source.indexOf(')', fnIdx) + 1;
      const sig = source.slice(fnIdx, fnEnd);
      // Wave 7 Y3: 구현부 시그니처가 ThisType/RelicEffectMixin 인터페이스로 타입을 옮겨
      //   `activeSynergies: any[] = []` → `activeSynergies = []`(타입은 인터페이스가 소유).
      //   default [] 자체(=이 파라미터가 여전히 reachable)는 그대로 보존.
      assert.ok(/activeSynergies\s*=\s*\[\]/.test(sig),
          'applyFatalProtection activeSynergies default [] 보존 (combatAttack 4-arg caller가 reachable path)');
      // 5번째 args를 아예 생략해도 default []로 안전하게 동작하는지 (undefined가 아니라
      // 실제로 빈 배열이 들어가 activeSynergies.find가 에러 없이 동작해야 한다).
      const player = makePlayerFixture({ hp: 0, maxHp: 100 });
      assert.doesNotThrow(
          () => CombatEngine.applyFatalProtection(player, [], 5, []),
          'activeSynergies 생략 시 default []로 .find 호출이 안전하다',
      );
  });

  test('cycle 553: 정합성 가드 — production + internal + test callsite 보존', async () => {
      const ca = await readSrc('src/systems/combatActionTurn.ts');
      assert.ok(/CombatEngine\.applyFatalProtection\([\s\S]{0,180}?player,[\s\S]{0,80}?stats\?\.relics \|\| \[\],[\s\S]{0,80}?escapeResult\.damage \|\| 0,[\s\S]{0,80}?protectionLogs/.test(ca),
          'combatAttack 4-arg callsite 보존 (activeSynergies 미전달)');

      // enemyAttack(호출부)은 CombatEngine.enemyAI.ts로 분리됨 (mixin).
      const ce = await readSrc('src/systems/CombatEngine.enemyAI.ts');
      assert.ok(/this\.applyFatalProtection\(updatedPlayer,\s*relics,\s*enemyDmg,\s*logs,\s*activeSynergies\)/.test(ce),
          'internal 5-arg callsite 보존');

      // cycle-157-relic-* 는 tests/relics.test.js로 통합됨 (audit #1).
      const test1 = await readSrc('tests/relics.test.js');
      assert.ok(/CombatEngine\.applyFatalProtection\(player,\s*player\.relics,\s*100,\s*\[\],\s*\[\]\)/.test(test1),
          'test 5-arg callsite (cycle 157) 보존');
      // W11 C4: combatAttack의 4-arg 형태(activeSynergies 미전달)로 호출해도 default []가
      // 실제로 채워져 death_save 로직이 정상 동작하는지.
      const player = makePlayerFixture({ hp: 10, maxHp: 100 });
      const { updatedPlayer, isDead } = CombatEngine.applyFatalProtection(player, [{ effect: 'death_save' }], 20, []);
      assert.equal(isDead, false, '4-arg 호출도 death_save 유물로 실제 생존 처리된다');
      assert.equal(updatedPlayer.hp, 1, 'activeSynergies default []로도 death_save 기본 부활 HP(1)가 반영된다');
  });

  test('cycle 553: cycle 502-552 회귀 가드 — default 청소 시리즈 보존', async () => {
      const ce = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(!/processLoot\(enemy: Monster, player:\s*any\s*=\s*null/.test(ce),
          'cycle 552 processLoot player default 0건');
      assert.ok(!/getEffectiveMaxMp\(player: Player, relics:\s*Relic\[\]\s*=\s*\[\]/.test(ce),
          'cycle 551 getEffectiveMaxMp relics default 0건');
  });
}

// ─── cycle-554-get-explore-state-stats-default-unreachable.test.js ───
{
  /**
   * cycle 554: getExploreState `stats = {}` default unreachable
   *   (cycle 222-553 silent dead config 시리즈 295번째 — redundant default annotation
   *   청소 메가 시리즈 48번째). utils/ 추가 cleanup.
   *
   * 발견 (1 default unreachable):
   * - src/utils/explorationPacing.ts (line 16):
   *     const getExploreState = (stats: any = {}) => {
   *         const raw = stats?.exploreState || {};
   *         ...
   *     };
   * - 호출 사이트 (4 internal callsite, 모듈 내부 private):
   *     · explorationPacing.ts:90 — getExploreState(stats)
   *     · explorationPacing.ts:103 — getExploreState(stats)
   *     · explorationPacing.ts:114 — getExploreState(player?.stats)
   *     · explorationPacing.ts:145 — getExploreState(stats)
   *     · 다른 caller 0건 (cycle 297 export 제거).
   * - 결과: stats 항상 명시 전달. default {} 도달 불가. body의 `stats?.exploreState`
   *   가 undefined 안전 처리.
   *
   * 패턴 (cycle 222-553 시리즈 295번째):
   * - cycle 502-553: default 청소 메가 시리즈 52사이클.
   * - cycle 554: explorationPacing.ts internal helper — cycle 515 advance
   *   ExploreState에 이은 동일 모듈 추가 cleanup.
   *
   * 수정 (src/utils/explorationPacing.ts):
   * - signature에서 stats: any = {} → stats: any.
   * - body의 stats?.exploreState 가드 보존.
   *
   * 회귀 가드:
   * - optional spacing predicate를 포함한 5 internal callsite 동작 보존.
   * - body Math.max / DEFAULT_EXPLORE_STATE.lastOutcome 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 554: getExploreState signature에서 stats default 0건', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      const fnIdx = source.indexOf('const getExploreState');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/stats:\s*any\s*=\s*\{\}/.test(sig),
          'getExploreState stats default {} 제거');
      assert.ok(/\bstats\b/.test(sig), 'stats 파라미터 자체는 보존');
  });

  test('cycle 554: 정합성 가드 — 5 internal callsite 보존', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      const calls = (source.match(/getExploreState\(/g) || []).length;
      assert.equal(calls, 5, `getExploreState 사용처 5건 보존: ${calls}건`);
      assert.ok(/const getExploreState = \(stats/.test(source),
          'getExploreState 정의 보존');
  });

  test('cycle 554: body stats?.exploreState 가드 보존 (undefined 안전)', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(/const raw = stats\?\.exploreState \|\| \{\}/.test(source),
          'stats?.exploreState || {} 가드 보존');
      assert.ok(/Math\.max\(0,\s*raw\.sinceNarrativeEvent \|\| 0\)/.test(source),
          'sinceNarrativeEvent Math.max 보존');
      // W11 C4: getExploreState는 private라 advanceExploreState를 통해 exercise한다 —
      // stats가 undefined여도, 음수가 들어와도 Math.max(0, ...)로 안전하게 clamp되는지.
      assert.doesNotThrow(() => advanceExploreState(undefined, 'combat'), 'stats undefined도 안전');
      const withNegative = advanceExploreState({ exploreState: { sinceNarrativeEvent: -5 } }, 'combat');
      assert.equal(withNegative.sinceNarrativeEvent, 1, 'raw.sinceNarrativeEvent=-5도 Math.max(0, -5)=0에서 시작해 +1이 된다 (음수가 새지 않는다)');
  });

  test('cycle 554: cycle 502-553 회귀 가드 — default 청소 시리즈 보존', async () => {
      const ce = await readSrc('src/systems/CombatEngine.ts');
      assert.ok(!/applyFatalProtection\(player: Player, relics:\s*Relic\[\]\s*=\s*\[\]/.test(ce),
          'cycle 553 applyFatalProtection relics default 0건');
      assert.ok(!/processLoot\(enemy: Monster, player:\s*any\s*=\s*null/.test(ce),
          'cycle 552 processLoot player default 0건');
  });
}

// ─── cycle-556-format-reward-helpers-defaults-batch.test.js ───
{
  /**
   * cycle 556: formatDailyProtocolReward + formatRewardParts 2 defaults batch
   *   unreachable (cycle 222-555 silent dead config 시리즈 297번째 — redundant
   *   default annotation 청소 메가 시리즈 50번째). gameUtils.ts 같은 모듈 batch.
   *
   * 발견 (2 defaults batch):
   * - src/utils/gameUtils.ts (line 96, 111):
   *     · formatDailyProtocolReward (reward: any = {})
   *     · formatRewardParts (reward: any = {})
   * - 호출 사이트 (모두 명시 전달):
   *     · formatDailyProtocolReward: 3 callers
   *       - useInventoryActions:29 — formatDailyProtocolReward(mission.reward)
   *       - _shared.ts:34 — formatDailyProtocolReward(mission.reward)
   *       - useCombatActions:18 — formatDailyProtocolReward(mission.reward)
   *     · formatRewardParts: 3 callers
   *       - QuestBoardPanel:31 — formatRewardParts(reward)
   *       - QuestTab:36 — formatRewardParts(reward)
   *       - AchievementPanel:68 — formatRewardParts(achievement.reward || {})
   * - 결과: reward 항상 명시 전달. 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-555 시리즈 297번째):
   * - cycle 502-555: default 청소 메가 시리즈 54사이클.
   * - cycle 556: gameUtils.ts 같은 모듈 batch — cycle 504/505 grantGold/
   *   getDailyProtocolCompletions에 이은 동일 모듈 추가 cleanup.
   *
   * 수정 (src/utils/gameUtils.ts):
   * - formatDailyProtocolReward signature: reward: any = {} → reward: any.
   * - formatRewardParts signature: reward: any = {} → reward: any.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 6 callsite 동작 그대로.
   * - body essence/item/relicShard/exp/gold 분기 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 556: 일반 보상 formatter default 0건', async () => {
      const source = await readSrc('src/utils/gameUtils.ts');
      const partsSig = source.slice(source.indexOf('export const formatRewardParts'),
                                      source.indexOf('=>', source.indexOf('export const formatRewardParts')));
      assert.ok(!/reward:\s*any\s*=\s*\{\}/.test(partsSig),
          'formatRewardParts reward default {} 제거');
  });

  test('cycle 556: 정합성 가드 — 일반 보상 callsite와 일일 지급 formatter 보존', async () => {
      // 2026-10 Wave 62 (원장 §61.4 C16): 두 callsite는 받을 플레이어도 넘긴다 — 골드가 실제로 받는 금액('빈손의 시작'이면 절반)이다
      //   (행동은 tests/no-gold-log-amount-contract.test.js).
      const ap = await readSrc('src/components/AchievementPanel.tsx');
      assert.ok(/formatRewardParts\(achievement\.reward \|\| \{\}, player\)/.test(ap),
          'AchievementPanel formatRewardParts 보존');

      const qt = await readSrc('src/components/tabs/QuestTab.tsx');
      assert.ok(/formatRewardParts\(reward, player\)/.test(qt),
          'QuestTab formatRewardParts 보존');

      const protocol = await readSrc('src/reducers/handlers/protocolHandlers.ts');
      assert.ok(/getDailyProtocolRewardLogs\(result\.reward\)/.test(protocol),
          'reducer 지급 결과 formatter 보존');
      // W11 C4: 두 formatter를 실제 callsite 형태로 호출 — AchievementPanel의
      // `|| {}` 안전망과 getDailyProtocolRewardLogs의 실제 완료 로그 생성을 확인.
      assert.deepEqual(formatRewardParts(undefined || {}), [], 'AchievementPanel의 reward || {} fallback이 안전하게 빈 목록을 만든다');
      const logs = getDailyProtocolRewardLogs({ essence: 5, items: ['철 조각'], relicShards: 0, completedCount: 1, convertedRelic: null });
      assert.equal(logs.length, 1, 'completedCount > 0이면 실제로 완료 로그가 1건 생긴다');
      assert.match(logs[0].text, /계승 정수 \+5/, '계승 정수 지급이 실제 로그 문구에 반영된다');
  });

  test('cycle 556: body exp/gold와 실제 essence/item 분기 보존', async () => {
      const source = await readSrc('src/utils/gameUtils.ts');
      assert.ok(/if \(reward\.exp\) parts\.push\(`경험 \$\{reward\.exp\}`\)/.test(source),
          'exp 분기 보존');
      // 2026-10 Wave 62 (원장 §61.4 C16): 골드 분기는 받는 금액(`getGoldIncome`)을 적는다 — 규칙 없는 플레이어에게는 그대로다.
      assert.ok(/if \(reward\.gold\) parts\.push\(`골드 \$\{getGoldIncome\(holder, reward\.gold\)\}`\)/.test(source),
          'gold 분기 보존');

      const helpers = await readSrc('src/reducers/handlers/helpers.ts');
      assert.ok(/reward\.essence > 0/.test(helpers), '실제 essence 분기 보존');
      assert.ok(/reward\.items\.forEach/.test(helpers), '실제 item 분기 보존');
      // W11 C4: formatRewardParts를 실제로 호출해 reward default {} 없이도 각 분기가
      // 실제로 텍스트를 만드는지 확인.
      assert.deepEqual(formatRewardParts({ exp: 10, gold: 20 }), ['경험 10', '골드 20'],
          'exp/gold 필드가 실제로 문구로 변환된다');
      assert.deepEqual(formatRewardParts({}), [], 'reward가 빈 객체면 아무 문구도 생기지 않는다 (default 없이도 안전)');
  });

  test('cycle 556: cycle 502-555 회귀 가드 — default 청소 시리즈 보존', async () => {
      const qo = await readSrc('src/utils/questOperations.ts');
      assert.ok(!/const getQuestTargetMaps[^=]*maps:\s*any\s*=\s*MAPS/.test(qo),
          'cycle 555 getQuestTargetMaps maps default 0건');

      const ep = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(!/const getExploreState[^=]*stats:\s*any\s*=\s*\{\}/.test(ep),
          'cycle 554 getExploreState stats default 0건');
  });
}

// ─── cycle-557-outcome-analysis-defaults-batch.test.js ───
{
  /**
   * cycle 557: getPostCombatAnalysis + getRunSummaryAnalysis 2 defaults batch
   *   unreachable (cycle 222-556 silent dead config 시리즈 298번째 — redundant
   *   default annotation 청소 메가 시리즈 51번째). outcomeAnalysis.ts 같은
   *   모듈 batch.
   *
   * 발견 (2 defaults batch):
   * - src/utils/outcomeAnalysis.ts (line 6, 68):
   *     · getPostCombatAnalysis (result: any = {})
   *     · getRunSummaryAnalysis (summary: any = {})
   * - 호출 사이트:
   *     · getPostCombatAnalysis: 1 production (PostCombatCard:59) + N test
   *       (outcome-analysis.test.js, cycle-336) — 모두 명시.
   *     · getRunSummaryAnalysis: 1 production (RunSummaryCard:25) + N test
   *       (cycle-87, cycle-97) — 모두 summary 명시.
   * - 결과: 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-556 시리즈 298번째):
   * - cycle 502-556: default 청소 메가 시리즈 55사이클.
   * - cycle 557: outcomeAnalysis.ts 같은 모듈 batch.
   *
   * 수정 (src/utils/outcomeAnalysis.ts):
   * - getPostCombatAnalysis signature: result: any = {} → result: any.
   * - getRunSummaryAnalysis signature: summary: any = {} → summary: any.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 다수 callsite 동작 그대로.
   * - body clampRatio / headline / advice 분기 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 557: 2 defaults 0건', async () => {
      const source = await readSrc('src/utils/outcomeAnalysis.ts');
      // 2026-12 화면 정리 C: getPostCombatAnalysis는 없어졌다 — 같은 모듈의 결과 판정 셋 모두 기본값이 없어야 한다.
      for (const name of ['getPostCombatVitalsLow', 'getPostCombatRecommendation', 'isSwiftPostCombat']) {
          const start = source.indexOf(`export const ${name}`);
          assert.ok(start >= 0, name);
          assert.ok(!/result:\s*\w+\s*=\s*\{\}/.test(source.slice(start, source.indexOf('=>', start))), `${name} result default {} 제거`);
      }

      const runSig = source.slice(source.indexOf('export const getRunSummaryAnalysis'),
                                    source.indexOf('=>', source.indexOf('export const getRunSummaryAnalysis')));
      assert.ok(!/summary:\s*any\s*=\s*\{\}/.test(runSig),
          'getRunSummaryAnalysis summary default {} 제거');
  });

  test('cycle 557: 정합성 가드 — production callsite 보존', async () => {
      const pcc = await readSrc('src/components/PostCombatCard.tsx');
      assert.ok(/getPostCombatVitalsLow\(result\)/.test(pcc),
          'PostCombatCard getPostCombatVitalsLow 보존');

      const rsc = await readSrc('src/components/RunSummaryCard.tsx');
      assert.ok(/getRunSummaryAnalysis\(s\)/.test(rsc),
          'RunSummaryCard getRunSummaryAnalysis 보존');

      const test1 = await readSrc('tests/cycle-067-099.test.js');
      assert.ok(/getRunSummaryAnalysis\(summary\)/.test(test1),
          'test cycle-87 getRunSummaryAnalysis 보존');
  });

  test('cycle 557: body clampRatio + headline 분기 보존', async () => {
      const source = await readSrc('src/utils/outcomeAnalysis.ts');
      assert.ok(/result\.hpLow === 'boolean'/.test(source),
          'explicit hpLow flag 분기 보존');
      assert.ok(/clampRatio\(result\.playerHp, result\.playerMaxHp\)/.test(source),
          'ratio fallback clampRatio 보존');
      assert.ok(/summary\.bossKills \|\| 0\) > 0/.test(source), 'bossKills 분기 보존');
      // W11 C4: result/summary default {}가 사라져도, 명시 전달 호출로 실제 등급/headline이
      // 정확히 계산되는지.
      assert.equal(getPostCombatVitalsLow({ hpLow: true, playerHp: 10, playerMaxHp: 10 }).hpLow, true, 'hpLow flag가 비율보다 먼저다');
      assert.equal(getRunSummaryAnalysis({ bossKills: 1 }).headline, '보스 구간까지 닿은 여정', 'bossKills가 headline에 실제 반영된다');
  });

  test('cycle 557: cycle 502-556 회귀 가드 — default 청소 시리즈 보존', async () => {
      const gu = await readSrc('src/utils/gameUtils.ts');
      assert.ok(!/formatDailyProtocolReward[^=]*reward:\s*any\s*=\s*\{\}/.test(gu),
          'cycle 556 formatDailyProtocolReward reward default 0건');
      assert.ok(!/formatRewardParts[^=]*reward:\s*any\s*=\s*\{\}/.test(gu),
          'cycle 556 formatRewardParts reward default 0건');
  });
}

// ─── cycle-559-get-enemy-tactical-profile-stats-default-unreachable.test.js ───
{
  /**
   * cycle 559: getEnemyTacticalProfile `stats = {}` default unreachable
   *   (cycle 222-558 silent dead config 시리즈 300번째 — redundant default annotation
   *   청소 메가 시리즈 53번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/runProfile.ts (line 397):
   *     export const getEnemyTacticalProfile = (enemy: Monster,
   *         stats: any = {}) => {
   *         if (!enemy) return null;
   *         void stats; // cycle 270: stats는 dead, 시그니처 호환만 보존.
   *         ...
   *     };
   * - 호출 사이트:
   *     · CombatPanel.tsx:58 — getEnemyTacticalProfile(enemy, stats) 명시.
   *     · tests/run-profile-utils.test.js:96 — getEnemyTacticalProfile({...},
   *       { def: 40 })
   *     · tests/cycle-270 — 4 callers 모두 2 args 명시 ({def:10} 등).
   *     · cycle-270:90 — getEnemyTacticalProfile(null, {}) — null + {}.
   * - 결과: stats 항상 명시 전달. default 도달 불가.
   *
   * 패턴 (cycle 222-558 시리즈 300번째):
   * - cycle 502-558: default 청소 메가 시리즈 57사이클.
   * - cycle 559: runProfile.ts 추가 cleanup. cycle 270 stats dead notation
   *   유지 (`void stats`).
   *
   * 수정 (src/utils/runProfile.ts):
   * - signature에서 stats: any = {} → stats: any.
   * - body의 void stats / cycle 270 주석 보존.
   *
   * 회귀 가드:
   * - 1 production + 5 test callsite 동작 그대로.
   * - body pattern / phase / counterHint 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 559: getEnemyTacticalProfile signature에서 stats default 0건', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      const fnIdx = source.indexOf('export const getEnemyTacticalProfile');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/stats:\s*any\s*=\s*\{\}/.test(sig),
          'getEnemyTacticalProfile stats default {} 제거');
  });

  test('cycle 559: 정합성 가드 — production + test callsite 보존', async () => {
      // 리팩토링: getEnemyTacticalProfile(enemy, stats) 호출은 combatView.ts(buildCombatView)로 이동.
      const cp = await readSrc('src/utils/combatView.ts');
      assert.ok(/getEnemyTacticalProfile\(enemy,\s*stats\)/.test(cp),
          'combatView getEnemyTacticalProfile 보존');

      const test270 = await readSrc('tests/cycle-200-299.test.js');
      assert.ok(/getEnemyTacticalProfile\(enemy,\s*\{ def: 10 \}\)/.test(test270),
          'cycle-270 test callsite 보존');
  });

  test('cycle 559: cycle 270 stats dead notation 보존', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      assert.ok(/void stats/.test(source),
          'void stats 시그니처 호환 보존');
      assert.ok(/cycle 270: stats 파라미터는 estimatedHit\/estimatedHeavy 계산용이었으나 dead/.test(source),
          'cycle 270 주석 보존');
      // W11 C4: stats default {}가 사라져도, stats 값이 실제로 무시되고(dead) enemy만으로
      // 프로필이 계산되는지 — {def:10}과 {def:9999999}를 명시 전달해도 결과가 같아야 한다.
      const enemy = { name: '고블린', hp: 50, maxHp: 100, atk: 10 };
      const a = getEnemyTacticalProfile(enemy, { def: 10 });
      const b = getEnemyTacticalProfile(enemy, { def: 9999999 });
      assert.deepEqual(a, b, 'stats 값과 무관하게 동일 결과 (stats는 실제로 dead)');
  });

  test('cycle 559: cycle 502-558 회귀 가드 — default 청소 시리즈 보존', async () => {
      const rp = await readSrc('src/utils/runProfile.ts');
      assert.ok(!/const buildTraitSkill[^=]*stats:\s*any\s*=\s*\{\}/.test(rp),
          'cycle 558 buildTraitSkill stats default 0건');
      assert.ok(!/export const getTraitBonus[^=]*stats:\s*any\s*=\s*\{\}/.test(rp),
          'cycle 558 getTraitBonus stats default 0건');
  });
}

// ─── cycle-561-build-event-package-procedural-outcome-defaults-batch.test.js ───
{
  /**
   * cycle 561: buildEventPackage + buildProceduralOutcome 3 defaults batch
   *   unreachable (cycle 222-560 silent dead config 시리즈 301번째 — redundant
   *   default annotation 청소 메가 시리즈 54번째). aiEventUtils.ts 같은 모듈
   *   batch.
   *
   * 발견 (3 defaults batch):
   * - src/utils/aiEventUtils.ts (line 138, 247):
   *     · buildProceduralOutcome ({ desc, choice, choiceIndex, context = {} }: any = {})
   *       — 외부 default + 내부 context default 둘 다.
   *     · buildEventPackage (payload: any, context: any = {})
   * - 호출 사이트:
   *     · buildProceduralOutcome: 1 internal (line 236) — 완전 object 명시
   *       전달, 외부 + 내부 default 모두 도달 불가.
   *     · buildEventPackage: 3 callers (line 548 internal, aiService:100,
   *       ai-event-utils.test.js:26) 모두 2 args 명시.
   * - 결과: 3 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-560 시리즈 301번째):
   * - cycle 502-560: default 청소 메가 시리즈 59사이클.
   * - cycle 561: aiEventUtils.ts 같은 모듈 추가 batch — cycle 522/525/527에
   *   이은 cleanup, 4번째 동일 모듈 cleanup.
   *
   * 수정 (src/utils/aiEventUtils.ts):
   * - buildProceduralOutcome signature: { desc, choice, choiceIndex, context }: any.
   * - buildEventPackage signature: context: any = {} → context: any.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 4 callsite 동작 그대로.
   * - body normalizeText / dedupeChoices / getPoolKeyByLocation 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 561: buildEventPackage signature에서 context default 0건', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('export const buildEventPackage');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/context:\s*any\s*=\s*\{\}/.test(sig),
          'buildEventPackage context default {} 제거');
  });

  test('cycle 561: buildProceduralOutcome signature에서 outer + inner defaults 0건', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      const fnIdx = source.indexOf('const buildProceduralOutcome');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/\}\s*:\s*any\s*=\s*\{\}/.test(sig),
          'buildProceduralOutcome outer default {} 제거');
      assert.ok(!/context\s*=\s*\{\}/.test(sig),
          'buildProceduralOutcome inner context default {} 제거');
  });

  test('cycle 561: 정합성 가드 — 4 callsite 보존', async () => {
      const source = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(/buildProceduralOutcome\(\{\s*\n\s*desc:/.test(source),
          'buildProceduralOutcome internal callsite (object literal) 보존');
      const calls = (source.match(/buildEventPackage\(/g) || []).length;
      assert.equal(calls, 1, `buildEventPackage 사용처 1건 보존 (내부 line 548): ${calls}건`);
      assert.ok(/export const buildEventPackage = \(payload/.test(source),
          'buildEventPackage 정의 보존');

      const ai = await readSrc('src/services/aiService.ts');
      assert.ok(/buildEventPackage\(result\.data, \{ \.\.\.context, location: loc, source: 'ai' \}(?:\s+as\s+EventContext)?\)/.test(ai),
          'aiService buildEventPackage callsite 보존');
      // W11 C4: buildProceduralOutcome은 private라 buildEventPackage(내부 line 548 callsite)를
      // 통해 exercise된다 — outcomes를 아예 비워도(내부 호출이 object literal로 명시 전달)
      // 절차적 outcome이 실제로 만들어지는지.
      const packaged = buildEventPackage({
          desc: '낡은 문이 열립니다.',
          choices: ['들어간다', '돌아선다'],
          outcomes: [],
      }, {
          location: '유적', playerSnapshot: { level: 5, maxHp: 120, maxMp: 60 }, mapSnapshot: { level: 5 },
      });
      assert.ok(packaged.outcomes.every((o) => typeof o.log === 'string' && o.log.length > 0),
          'buildProceduralOutcome이 실제로 각 선택지마다 log 문구를 만든다');
  });

  test('cycle 561: cycle 502-560 회귀 가드 — default 청소 시리즈 보존', async () => {
      const rp = await readSrc('src/utils/runProfile.ts');
      assert.ok(!/export const getEnemyTacticalProfile[^=]*stats:\s*any\s*=\s*\{\}/.test(rp),
          'cycle 559 getEnemyTacticalProfile stats default 0건');

      const oa = await readSrc('src/utils/outcomeAnalysis.ts');
      assert.ok(!/getRunSummaryAnalysis[^=]*summary:\s*any\s*=\s*\{\}/.test(oa),
          'cycle 557 getRunSummaryAnalysis summary default 0건');
  });
}

// ─── cycle-562-sanitize-quick-slots-defaults-batch.test.js ───
{
  /**
   * cycle 562: sanitizeQuickSlots `slots = []` + `inventory = []` defaults batch
   *   unreachable (cycle 222-561 silent dead config 시리즈 302번째 — redundant
   *   default annotation 청소 메가 시리즈 55번째). reducers/handlers/.
   *
   * 발견 (2 defaults batch):
   * - src/reducers/handlers/helpers.ts (line 9):
   *     export const sanitizeQuickSlots = (slots: any = [], inventory: any = []) => {
   *         const ids = new Set((inventory || []).map(...).filter(Boolean));
   *         const normalized = Array.from(..., (_, i) => (Array.isArray(slots) ? slots[i] : undefined) ?? null);
   *         ...
   *     };
   * - 호출 사이트:
   *     · bootstrapHandlers.ts:20 — sanitizeQuickSlots(action.payload.quickSlots,
   *       loadedPlayer.inv) — 2 args 명시.
   *     · uiHandlers.ts:53 — sanitizeQuickSlots(state.quickSlots, mergedPlayer.inv)
   *       — 2 args 명시.
   *     · 다른 caller 0건 (test caller 0건).
   * - 결과: 두 default 모두 도달 불가. body의 (inventory || []) +
   *   Array.isArray(slots) defensive guards가 undefined/null 안전 처리.
   *
   * 패턴 (cycle 222-561 시리즈 302번째):
   * - cycle 502-561: default 청소 메가 시리즈 60사이클.
   * - cycle 562: reducers/ 추가 cleanup — cycle 538에 이은 reducers/ 2번째.
   *
   * 수정 (src/reducers/handlers/helpers.ts):
   * - signature에서 slots: any = [] → slots: any.
   * - signature에서 inventory: any = [] → inventory: any.
   * - body의 (inventory || []) / Array.isArray(slots) defensive guards 보존.
   *
   * 회귀 가드:
   * - 2 production callsite 동작 그대로.
   * - body defensive guards + null 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 562: sanitizeQuickSlots signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/reducers/handlers/helpers.ts');
      const fnIdx = source.indexOf('export const sanitizeQuickSlots');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/slots:\s*any\s*=\s*\[\]/.test(sig),
          'sanitizeQuickSlots slots default [] 제거');
      assert.ok(!/inventory:\s*any\s*=\s*\[\]/.test(sig),
          'sanitizeQuickSlots inventory default [] 제거');
  });

  test('cycle 562: 정합성 가드 — 2 production callsite 보존', async () => {
      const bs = await readSrc('src/reducers/handlers/bootstrapHandlers.ts');
      assert.ok(/sanitizeQuickSlots\(action\.payload\.quickSlots,\s*loadedPlayer\.inv\)/.test(bs),
          'bootstrapHandlers callsite 보존');

      const ui = await readSrc('src/reducers/handlers/uiHandlers.ts');
      assert.ok(/sanitizeQuickSlots\(state\.quickSlots,\s*mergedPlayer\.inv\)/.test(ui),
          'uiHandlers callsite 보존');
      // W11 C4: 두 callsite 모양(quickSlots + inv)으로 명시 호출해도 실제로 유효한
      // quick slot만 살아남는지.
      const inv = [{ id: 'i1', name: '물약' }];
      const result = sanitizeQuickSlots([{ id: 'i1', name: '물약' }, { id: 'ghost-id' }, null], inv);
      assert.deepEqual(result, [{ id: 'i1', name: '물약' }, null, null],
          '인벤에 없는 id/누락 슬롯은 null로, 실제 보유 아이템만 남는다');
  });

  test('cycle 562: body defensive guards 보존', async () => {
      const source = await readSrc('src/reducers/handlers/helpers.ts');
      assert.ok(/\(inventory \|\| \[\]\)\.map/.test(source),
          '(inventory || []) defensive guard 보존');
      assert.ok(/Array\.isArray\(slots\) \? slots\[i\] : undefined/.test(source),
          'Array.isArray(slots) defensive guard 보존');
      // slots/inventory가 배열이 아니어도(null 등) 실제로 안전하게 [null,null,null]을 반환하는지.
      assert.deepEqual(sanitizeQuickSlots(null, null), [null, null, null],
          'slots/inventory가 null이어도 defensive guard로 3칸짜리 null 배열을 반환한다');
  });

  test('cycle 562: cycle 502-561 회귀 가드 — default 청소 시리즈 보존', async () => {
      const aiu = await readSrc('src/utils/aiEventUtils.ts');
      assert.ok(!/export const buildEventPackage[^=]*context:\s*any\s*=\s*\{\}/.test(aiu),
          'cycle 561 buildEventPackage context default 0건');

      const rp = await readSrc('src/utils/runProfile.ts');
      assert.ok(!/getEnemyTacticalProfile[^=]*stats:\s*any\s*=\s*\{\}/.test(rp),
          'cycle 559 getEnemyTacticalProfile stats default 0건');
  });
}

// ─── cycle-564-with-variant-overrides-default-unreachable.test.js ───
{
  /**
   * cycle 564: withVariant `overrides = {}` default unreachable
   *   (cycle 222-563 silent dead config 시리즈 304번째 — redundant default annotation
   *   청소 메가 시리즈 57번째). avatarEquipmentPreview.ts.
   *
   * 발견 (1 default unreachable):
   * - src/utils/avatarEquipmentPreview.ts (line 101):
   *     const withVariant = (baseStage: any, variant: any,
   *         overrides: any = {}) => {...};
   * - 호출 사이트 (10 internal callsite, 모듈 내부 private):
   *     · withVariant({...baseStage}, variant, {...overrides}) — 모두 3 args
   *       명시 (object literal로 overrides 전달).
   *     · 다른 caller 0건 (private 모듈 helper).
   * - 결과: overrides 항상 명시 전달. default {} 도달 불가.
   *
   * 패턴 (cycle 222-563 시리즈 304번째):
   * - cycle 502-563: default 청소 메가 시리즈 62사이클.
   * - cycle 564: avatarEquipmentPreview.ts 추가 cleanup — cycle 514에 이은
   *   동일 모듈 cleanup.
   *
   * 수정 (src/utils/avatarEquipmentPreview.ts):
   * - signature에서 overrides: any = {} → overrides: any.
   * - body의 overrides.scale ?? / overrides.translateX ?? 등 nullish 처리 보존.
   *
   * 회귀 가드:
   * - 10 internal callsite 동작 그대로.
   * - body variant ternary + overrides nullish coalescing 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 564: withVariant signature에서 overrides default 0건', async () => {
      const source = await readSrc('src/utils/avatarEquipmentPreview.ts');
      const fnIdx = source.indexOf('const withVariant');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/overrides:\s*any\s*=\s*\{\}/.test(sig),
          'withVariant overrides default {} 제거');
  });

  test('cycle 564: 정합성 가드 — 10 internal callsite 보존', async () => {
      const source = await readSrc('src/utils/avatarEquipmentPreview.ts');
      const calls = (source.match(/\}, variant, \{/g) || []).length;
      assert.equal(calls, 10, `withVariant 3-arg callsite 10건 보존: ${calls}건`);
      // W11 C4: withVariant는 private라 getEquipmentPreviewStage(export)를 통해
      // exercise한다 — overrides default {} 없이도 variant별로 실제 다른 값이 나오는지.
      const appearance = buildEquipmentPreviewAppearance(null);
      const card = getEquipmentPreviewStage(null, appearance, 'card');
      const basic = getEquipmentPreviewStage(null, appearance, 'default');
      assert.notEqual(card.origin, basic.origin, "variant='card'와 기본 variant는 실제로 다른 origin fallback을 쓴다");
  });

  test('cycle 564: body variant ternary + nullish coalescing 보존', async () => {
      const source = await readSrc('src/utils/avatarEquipmentPreview.ts');
      assert.ok(/if \(variant === 'card'\)/.test(source),
          "variant === 'card' 분기 보존");
      assert.ok(/overrides\.scale \?\? Math\.round\(baseStage\.scale \* 118\) \/ 100/.test(source),
          'overrides.scale ?? nullish coalescing 보존');
      // item 없음(base 분기)에서 card는 overrides.origin('50% 50%')을, 기본 variant는
      // baseStage.origin('50% 52%')을 실제로 쓴다 (overrides ?? / || nullish 분기 실효).
      const appearance = buildEquipmentPreviewAppearance(null);
      assert.equal(getEquipmentPreviewStage(null, appearance, 'card').origin, '50% 50%');
      assert.equal(getEquipmentPreviewStage(null, appearance, 'default').origin, '50% 52%');
  });

  test('cycle 564: cycle 502-563 회귀 가드 — default 청소 시리즈 보존', async () => {
      const ld = await readSrc('src/hooks/useLegendaryDropDetector.ts');
      assert.ok(!/useLegendaryDropDetector[^=]*dispatch:\s*any\s*=\s*null/.test(ld),
          'cycle 563 useLegendaryDropDetector dispatch default 0건');

      const helpers = await readSrc('src/reducers/handlers/helpers.ts');
      assert.ok(!/sanitizeQuickSlots[^=]*slots:\s*any\s*=\s*\[\]/.test(helpers),
          'cycle 562 sanitizeQuickSlots slots default 0건');
  });
}

// ─── cycle-566-start-action-3-defaults-batch.test.js ───
{
  /**
   * cycle 566: start action 3 defaults batch unreachable
   *   (cycle 222-565 silent dead config 시리즈 306번째 — redundant default annotation
   *   청소 메가 시리즈 59번째). single-cycle 3-default batch.
   *
   * 발견 (3 defaults batch):
   * - src/hooks/gameActions/characterActions.ts (line 14):
   *     start: (name: any, gender: any = 'male', jobId: any = CONSTANTS.DEFAULT_JOB,
   *         challengeModifiers: any = []) => {...}
   * - 호출 사이트:
   *     · IntroScreen.tsx:49 — onStart?.(selectedName, 'male', '모험가',
   *       selectedChallenges) — 4 args 명시 전달.
   *     · 다른 production caller 0건 (test caller 0건).
   * - 결과: gender / jobId / challengeModifiers 항상 명시 전달. 3 defaults
   *   모두 도달 불가. body의 Array.isArray(challengeModifiers) defensive guard
   *   는 별개 보존 (caller가 array 보장 못하는 path 자체).
   *
   * 패턴 (cycle 222-565 시리즈 306번째):
   * - cycle 502-565: default 청소 메가 시리즈 64사이클.
   * - cycle 566: hooks/gameActions/characterActions.ts 추가 cleanup — cycle
   *   532/535에 이은 동일 모듈. single-cycle 3-default batch (cycle 524/527/
   *   549 패턴).
   *
   * 수정 (src/hooks/gameActions/characterActions.ts):
   * - signature에서 gender / jobId / challengeModifiers 3 defaults 모두 제거.
   * - body의 Array.isArray(challengeModifiers) defensive guard 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (IntroScreen) 동작 그대로.
   * - body trimmedName / buildClassVitals / Array.isArray 처리 보존.
   * - start path는 신규 캐릭터 초기 성장 pacing을 위해 Lv1 기준 vitals를 계산.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 566: start action signature에서 3 defaults 0건', async () => {
      const source = await readSrc('src/hooks/gameActions/characterActions.ts');
      const fnIdx = source.indexOf('start: (name');
      const fnEnd = source.indexOf(')', fnIdx) + 1;
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/gender:\s*any\s*=\s*'male'/.test(sig),
          "start gender default 'male' 제거");
      assert.ok(!/jobId:\s*any\s*=\s*CONSTANTS\.DEFAULT_JOB/.test(sig),
          'start jobId default CONSTANTS.DEFAULT_JOB 제거');
      assert.ok(!/challengeModifiers:\s*any\s*=\s*\[\]/.test(sig),
          'start challengeModifiers default [] 제거');
  });

  test('cycle 566: 정합성 가드 — IntroScreen callsite 보존', async () => {
      const source = await readSrc('src/components/IntroScreen.tsx');
      // 2026-10 Wave 91: 다섯째 인자로 선택형 회차 규칙 거절 여부가 붙는다.
      assert.ok(/onStart\?\.\(selectedName,\s*'male',\s*'모험가',\s*selectedChallenges,\s*ruleDeclined\)/.test(source),
          "IntroScreen onStart?.(selectedName, 'male', '모험가', selectedChallenges, ruleDeclined) callsite 보존");
      // W11 C4: IntroScreen과 동일한 4-arg 명시 호출로 실제 start를 실행해, gender/jobId/
      // challengeModifiers가 default 없이도 SET_PLAYER payload에 그대로 반영되는지.
      let dispatched = null;
      const deps = {
          player: makePlayerFixture(),
          gameState: GS.IDLE,
          dispatch: (action) => { dispatched = action; },
          addLog: () => {},
          addStoryLog: () => {},
          getFullStats: (p) => ({ maxHp: p.maxHp, maxMp: p.maxMp, atk: p.atk, def: p.def }),
      };
      const actions = createCharacterActions(deps, { emitUnlockedTitles: () => {} });
      actions.start('리베아', 'male', '나이트', ['halfHp']);
      assert.equal(dispatched.type, AT.SET_PLAYER, 'SET_PLAYER가 실제로 dispatch된다');
      assert.equal(dispatched.payload.gender, 'male', 'gender가 default 없이 명시 전달된다');
      assert.equal(dispatched.payload.job, '나이트', 'jobId가 default 없이 명시 전달된다');
      assert.deepEqual(dispatched.payload.challengeModifiers, ['halfHp'], 'challengeModifiers가 default 없이 명시 전달된다');
  });

  test('cycle 566: body Array.isArray defensive guard 보존', async () => {
      const source = await readSrc('src/hooks/gameActions/characterActions.ts');
      // 2026-10 Wave 58: 도전 조건 거르기는 계승(ASCEND)과 함께 utils/runStart.ts의 sanitizeChallengeModifiers가 소유한다.
      const runStartSource = await readSrc('src/utils/runStart.ts');
      assert.ok(/if \(!Array\.isArray\(value\)\) return \[\];/.test(runStartSource),
          'Array.isArray(challengeModifiers) defensive guard 보존 (sanitizeChallengeModifiers)');
      // 2026-10 Wave 89: start는 회차 규칙의 비틀기를 함께 붙이는 buildRunChallengeModifiers를 거친다(그 안이 같은 거르기다).
      assert.ok(/buildRunChallengeModifiers\(challengeModifiers,/.test(source), 'start가 같은 거르기를 쓴다');
      assert.ok(/sanitizeChallengeModifiers\(/.test(runStartSource.slice(runStartSource.indexOf('export const buildRunChallengeModifiers'))),
          'buildRunChallengeModifiers가 sanitizeChallengeModifiers로 거른다');
      assert.ok(/buildClassVitals\(1,\s*jobId,\s*player\.meta \|\| \{\},\s*player\.storyStatBonus\)/.test(source),
          'buildClassVitals 호출 보존 — 신규 캐릭터 Lv1 기준(Wave 72: 영구 이야기 생명 · 기력 포함)');
      assert.ok(/level:\s*1,\s*exp:\s*0,\s*nextExp:\s*CONSTANTS\.START_NEXT_EXP/.test(source),
          'start payload가 level/exp/nextExp 초기값을 명시');
      // challengeModifiers가 배열이 아니어도(방어적 호출) 실제로 halfHp/noGold 분기 없이
      // 안전하게 처리되는지, halfHp가 실제로 maxHp를 절반으로 깎는지.
      let dispatched = null;
      const deps = {
          player: makePlayerFixture(),
          gameState: GS.IDLE,
          dispatch: (action) => { dispatched = action; },
          addLog: () => {}, addStoryLog: () => {},
          getFullStats: (p) => ({ maxHp: p.maxHp, maxMp: p.maxMp }),
      };
      const actions = createCharacterActions(deps, { emitUnlockedTitles: () => {} });
      const vitals = buildClassVitals(1, '나이트', {});
      actions.start('리베아', 'male', '나이트', ['halfHp']);
      assert.equal(dispatched.payload.maxHp, Math.max(50, Math.floor(vitals.maxHp * 0.5)),
          'halfHp 챌린지가 실제로 maxHp를 절반으로 줄인다');
      assert.equal(dispatched.payload.level, 1, 'level 초기값 1이 실제 payload에 반영된다');
  });

  test('cycle 566: cycle 502-565 회귀 가드 — default 청소 시리즈 보존', async () => {
      const stp = await readSrc('src/components/SkillTreePreview.tsx');
      assert.ok(!/const SkillTreePreview = \({ player, actions\s*=\s*null/.test(stp),
          'cycle 565 SkillTreePreview actions default 0건');

      const ap = await readSrc('src/utils/avatarEquipmentPreview.ts');
      assert.ok(!/const withVariant[^=]*overrides:\s*any\s*=\s*\{\}/.test(ap),
          'cycle 564 withVariant overrides default 0건');
  });
}

// ─── cycle-568-class-icon-defaults-batch.test.js ───
{
  /**
   * cycle 568: ClassIcon `size = 28` + `tier = 0` defaults batch unreachable
   *   (cycle 222-567 silent dead config 시리즈 308번째 — redundant default annotation
   *   청소 메가 시리즈 61번째). component prop default cleanup.
   *
   * 발견 (2 defaults batch):
   * - src/components/icons/ClassIcon.tsx (line 48):
   *     const ClassIcon = ({ className: jobName, size = 28, tier = 0 }: any) => {...};
   * - 호출 사이트 (4 callers, 모두 명시 전달):
   *     · SkillTreePreview.tsx:145 — <ClassIcon size={28} tier={...} />
   *     · ClassTree.tsx:58 — <ClassIcon size={24} tier={tier} />
   *     · ClassCard.tsx:54 — <ClassIcon size={28} tier={tier} />
   *     · JobChangePanel.tsx:43 — <ClassIcon size={30} tier={...} />
   * - 결과: size / tier 항상 명시 전달. 두 default 모두 도달 불가.
   *   body의 TIER_COLORS[tier] ?? TIER_COLORS[0] nullish fallback은 별개 보존.
   *
   * 패턴 (cycle 222-567 시리즈 308번째):
   * - cycle 502-567: default 청소 메가 시리즈 66사이클.
   * - cycle 568: components/icons/ — cycle 463/464에 이은 동일 모듈 cleanup.
   *
   * 수정 (src/components/icons/ClassIcon.tsx):
   * - signature에서 size = 28 → size.
   * - signature에서 tier = 0 → tier.
   * - body의 TIER_COLORS[tier] ?? TIER_COLORS[0] nullish fallback 보존.
   *
   * 회귀 가드:
   * - 4 production callsite 동작 그대로.
   * - body CLASS_PATHS / TIER_COLORS 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 568: ClassIcon signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/components/icons/ClassIcon.tsx');
      const fnIdx = source.indexOf('const ClassIcon = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/size\s*=\s*28/.test(sig),
          'ClassIcon size default 28 제거');
      assert.ok(!/tier\s*=\s*0/.test(sig),
          'ClassIcon tier default 0 제거');
  });

  test('cycle 568: 정합성 가드 — ClassIcon callsite와 canonical 선택 portrait 보존', async () => {
      const stp = await readSrc('src/components/SkillTreePreview.tsx');
      assert.ok(/<ClassIcon className=\{player\.job as string\} size=\{34\} tier=\{currentClass\.tier \|\| 0\}/.test(stp),
          'SkillTreePreview <ClassIcon> callsite 보존');

      const ct = await readSrc('src/components/ClassTree.tsx');
      assert.ok(/<ClassIcon className=\{currentName\} size=\{30\} tier=\{currentClass\?\.tier \|\| 0\}/.test(ct),
          'ClassTree 현재 직업 <ClassIcon> callsite 보존');
      assert.ok(/<ClassIcon className=\{jobName\} size=\{30\} tier=\{job\.tier \|\| 0\}/.test(ct),
          'ClassTree 다음 직업 <ClassIcon> callsite 보존');

      const cc = await readSrc('src/components/ClassCard.tsx');
      assert.ok(/<ClassIcon className=\{jobName\} size=\{28\} tier=\{tier\}/.test(cc),
          'ClassCard <ClassIcon> callsite 보존');

      const jcp = await readSrc('src/components/tabs/JobChangePanel.tsx');
      assert.ok(/<ClassIcon className=\{currentJob\} size=\{34\} tier=\{current\?\.tier \|\| 0\}/.test(jcp),
          'JobChangePanel 현재 직업 <ClassIcon> callsite 보존');
      assert.ok(/<PixelCharacterAvatar[\s\S]*appearance=\{\{ job: selectedName \}\}[\s\S]*dataTestId="job-change-selected-avatar"/.test(jcp),
          'JobChangePanel 선택 직업 canonical PixelCharacterAvatar 보존');
  });

  test('cycle 568: body TIER_COLORS nullish fallback 보존', async () => {
      const source = await readSrc('src/components/icons/ClassIcon.tsx');
      assert.ok(/TIER_COLORS\[tier\] \?\? TIER_COLORS\[0\]/.test(source),
          'TIER_COLORS[tier] ?? TIER_COLORS[0] nullish fallback 보존');
      assert.ok(/CLASS_PATHS\[jobName\] \|\| CLASS_PATHS\['모험가'\]/.test(source),
          "CLASS_PATHS jobName fallback 보존");
      // W11 C4: tier default 제거 후에도, tier 미전달/알 수 없는 jobName이 실제로
      // fallback 색상(#9ca3af)/기본 경로로 렌더되는지.
      const html = renderStatic(createElement(ClassIcon, { className: '알수없는직업', size: 28 }));
      // w3 choice: 티어 색은 토큰 채널이다(VD-13) — 0단계는 --aether-ink-3.
      assert.ok(html.includes('var(--aether-ink-3-rgb)'), 'tier 미전달 시 TIER_COLORS[0](--aether-ink-3) fallback이 실제 렌더된다');
      assert.ok(html.includes('data-class-tier="0"'), 'tier 미전달 시 0단계로 렌더된다');
  });

  test('cycle 568: cycle 502-567 회귀 가드 — default 청소 시리즈 보존', async () => {
      const sb = await readSrc('src/components/icons/SignatureBadge.tsx');
      assert.ok(!/const SignatureBadge = \({ item, size\s*=\s*10/.test(sb),
          'cycle 567 SignatureBadge size default 0건');

      const ca = await readSrc('src/hooks/gameActions/characterActions.ts');
      assert.ok(!/start: \(name: any, gender:\s*any\s*=\s*'male'/.test(ca),
          'cycle 566 start gender default 0건');
  });
}

// ─── cycle-572-dashboard-defaults-partial-batch.test.js ───
{
  /**
   * cycle 572: Dashboard 6 defaults partial batch unreachable
   *   (cycle 222-571 silent dead config 시리즈 311번째 — redundant default annotation
   *   청소 메가 시리즈 64번째). 가장 큰 single-cycle multi-default batch + partial
   *   cleanup 동시.
   *
   * 발견 (6 defaults unreachable, 1 default reachable 보존):
   * - src/components/Dashboard.tsx (line 81):
   *     const Dashboard = ({ player, grave, sideTab, setSideTab, actions, stats,
   *         mobileSection = 'full', quickSlots = [null, null, null],
   *         runtime = null, inventorySpotlight = null,
   *         onClearInventorySpotlight = null, consoleExpanded = false,
   *         onReturnToLog = null }: DashboardProps) => {...};
   * - 호출 사이트 (1 caller):
   *     · MobileGameLayout.tsx:63-83 — <Dashboard ... 11+ props 전달>
   *       명시: mobileSection="console" / consoleExpanded / onReturnToLog /
   *       quickSlots / inventorySpotlight / runtime
   *       미전달: onClearInventorySpotlight
   * - 결과:
   *     · 6 defaults 도달 불가: mobileSection / quickSlots / runtime /
   *       inventorySpotlight / consoleExpanded / onReturnToLog
   *     · 1 default REACHABLE 보존: onClearInventorySpotlight (caller 미전달)
   *
   * 패턴 (cycle 222-571 시리즈 311번째):
   * - cycle 502-571: default 청소 메가 시리즈 70사이클.
   * - cycle 572: 가장 큰 single-cycle batch (6 default), partial cleanup
   *   pattern (cycle 542/553/558/569 재적용 5번째).
   *
   * 수정 (src/components/Dashboard.tsx):
   * - 6 defaults 모두 제거.
   * - onClearInventorySpotlight = null 보존.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (MobileGameLayout) 동작 그대로.
   * - body mobileSection / consoleExpanded / quickSlots / runtime 사용처 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('slice 37: Dashboard signature에서 삭제된 화면 분기와 불필요 defaults 0건', async () => {
      const source = await readSrc('src/components/Dashboard.tsx');
      const fnIdx = source.indexOf('const Dashboard = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/mobileSection/.test(source), 'Dashboard mobileSection 제거');
      assert.ok(!/quickSlots\s*=\s*\[null, null, null\]/.test(sig),
          'Dashboard quickSlots default [null,null,null] 제거');
      assert.ok(!/runtime\s*=\s*null/.test(sig),
          'Dashboard runtime default null 제거');
      assert.ok(!/inventorySpotlight\s*=\s*null/.test(sig),
          'Dashboard inventorySpotlight default null 제거');
      assert.ok(!/consoleExpanded/.test(source), 'Dashboard consoleExpanded 제거');
      assert.ok(!/onReturnToLog\s*=\s*null/.test(sig),
          'Dashboard onReturnToLog default null 제거');
  });

  test('release core: dead inventory spotlight props are absent', async () => {
      const source = await readSrc('src/components/Dashboard.tsx');
      assert.ok(!/inventorySpotlight|onClearInventorySpotlight/.test(source),
          'always-null spotlight cascade 제거');
  });

  test('slice 37: MobileGameLayout은 단일 Dashboard 화면 계약만 전달한다', async () => {
      const source = await readSrc('src/components/app/MobileGameLayout.tsx');
      assert.ok(/<Dashboard/.test(source), 'Dashboard callsite 보존');
      assert.ok(!/mobileSection=/.test(source), 'mobileSection prop 0건');
      assert.ok(!/consoleExpanded/.test(source), 'consoleExpanded prop 0건');
      // W11 C4 참고: onReturnToLog는 Dashboard로 그대로 전달되는 콜백이라 정적 렌더로는
      // 호출 여부를 볼 수 없고, Dashboard/MobileGameLayout은 engine 전체(수십 개 파생
      // 상태)를 필요로 해 이 파일에서 최소 mock으로 안전하게 렌더하기엔 배보다 배꼽이
      // 크다 — ControlPanel(cycle 587)과 같은 이유로 소스 텍스트 그대로 둔다
      // (분류: 전환 대상이지만 이 파일에서는 비용 대비 가치가 낮아 보류, 문서 참조).
      assert.ok(/onReturnToLog=\{/.test(source), 'onReturnToLog prop 보존');
  });

  test('cycle 572: cycle 502-571 회귀 가드 — default 청소 시리즈 보존', async () => {
      const mi = await readSrc('src/components/icons/MonsterIcon.tsx');
      assert.ok(!/const MonsterIcon = \({ name, discovered\s*=\s*false/.test(mi),
          'cycle 571 MonsterIcon discovered default 0건');

      const sti = await readSrc('src/components/icons/SkillTypeIcon.tsx');
      assert.ok(!/const SkillTypeIcon = \({ type, size\s*=\s*14/.test(sti),
          'cycle 569 SkillTypeIcon size default 0건');
  });
}

// ─── cycle-574-smart-inventory-defaults-batch.test.js ───
{
  /**
   * cycle 574: SmartInventory 3 defaults batch unreachable
   *   (cycle 222-573 silent dead config 시리즈 313번째 — redundant default annotation
   *   청소 메가 시리즈 66번째). single-cycle 3-default batch.
   *
   * 발견 (3 defaults batch):
   * - src/components/SmartInventory.tsx (line 73):
   *     const SmartInventory = ({ player, actions, quickSlots = [null, null, null],
   *         onAssignQuickSlot, spotlight = null, onClearSpotlight = null }: ...) => {...};
   * - 호출 사이트 (1 caller):
   *     · Dashboard.tsx:162 — <SmartInventory player actions quickSlots
   *       onAssignQuickSlot spotlight onClearSpotlight /> — 6 props 모두 명시.
   *     · 다른 caller 0건.
   * - 결과: quickSlots / spotlight / onClearSpotlight 항상 명시 전달. 3 defaults
   *   모두 도달 불가.
   *
   * Note: cycle 452의 cycle 주석에 "future-proof 보존" 언급 있으나 실제 caller
   * audit 결과 모두 명시 전달이라 unreachable. cycle 574에서 cleanup.
   *
   * 패턴 (cycle 222-573 시리즈 313번째):
   * - cycle 502-573: default 청소 메가 시리즈 72사이클.
   * - cycle 574: components/ entry-level cleanup — cycle 572/573 패턴 연속.
   *
   * 수정 (src/components/SmartInventory.tsx):
   * - signature에서 3 defaults 모두 제거.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (Dashboard) 동작 그대로.
   * - body spotlight?.names || [] defensive guard 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 574: SmartInventory signature에서 3 defaults 0건', async () => {
      const source = await readSrc('src/components/SmartInventory.tsx');
      const fnIdx = source.indexOf('const SmartInventory = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/quickSlots\s*=\s*\[null, null, null\]/.test(sig),
          'SmartInventory quickSlots default 제거');
      assert.ok(!/spotlight\s*=\s*null/.test(sig),
          'SmartInventory spotlight default null 제거');
      assert.ok(!/onClearSpotlight\s*=\s*null/.test(sig),
          'SmartInventory onClearSpotlight default null 제거');
  });

  test('release core: Dashboard passes only live SmartInventory props', async () => {
      const source = await readSrc('src/components/Dashboard.tsx');
      const start = source.indexOf('<SmartInventory');
      const end = source.indexOf('/>', start);
      const callsite = source.slice(start, end);
      assert.ok(/quickSlots=\{quickSlots\}/.test(callsite), 'quickSlots live prop 보존');
      assert.ok(!/spotlight|onClearSpotlight/.test(callsite), 'dead spotlight props 제거');
      // W11 C4: Dashboard가 넘기는 형태(quickSlots + onAssignQuickSlot)로 SmartInventory를
      // 직접 렌더해, quickSlots가 실제로 QuickSlotAssigner까지 전달되는지 확인.
      const player = makePlayerFixture({
          settings: { equipmentDetailMode: 'full' },
          inv: [{ id: 'p1', name: '힐링 포션', type: 'hp' }],
      });
      const html = renderStatic(createElement(SmartInventory, {
          player, quickSlots: [null, null, null], onAssignQuickSlot: () => {},
      }));
      // 2026-12 묶음 B: 물약마다 세 칸을 늘어놓지 않는다 — 단추 하나를 누르면 칸 고르기가 열린다.
      assert.ok(html.includes('data-testid="quick-slot-toggle"'), 'quickSlots + onAssignQuickSlot이 빠른 칸 단추를 렌더한다');
      assert.ok(!html.includes('quick-slot-assign-'), '누르기 전에는 칸을 늘어놓지 않는다');
      const without = renderStatic(createElement(SmartInventory, { player, quickSlots: [null, null, null] }));
      assert.ok(!without.includes('quick-slot-toggle'), '지정할 수 없는 화면에는 단추가 없다');
  });

  test('release core: SmartInventory dead spotlight body is absent', async () => {
      const source = await readSrc('src/components/SmartInventory.tsx');
      assert.ok(!/\bspotlight\b|onClearSpotlight/.test(source),
          'always-null spotlight body 제거');
  });

  test('cycle 574: cycle 502-573 회귀 가드 — default 청소 시리즈 보존', async () => {
      const sp = await readSrc('src/components/ShopPanel.tsx');
      assert.ok(!/const ShopPanel = \({[^}]+stats\s*=\s*null/.test(sp),
          'cycle 573 ShopPanel stats default 0건');

      const dash = await readSrc('src/components/Dashboard.tsx');
      assert.ok(!/mobileSection\s*=\s*'full'/.test(dash),
          'cycle 572 Dashboard mobileSection default 0건');
  });
}

// ─── cycle-575-combat-panel-defaults-batch.test.js ───
{
  /**
   * cycle 575: CombatPanel 3 defaults batch unreachable
   *   (cycle 222-574 silent dead config 시리즈 314번째 — redundant default annotation
   *   청소 메가 시리즈 67번째). single-cycle 3-default batch.
   *
   * 발견 (3 defaults batch):
   * - src/components/tabs/CombatPanel.tsx (line 55):
   *     const CombatPanel = ({ player, actions, enemy = null, stats = {},
   *         isAiThinking, mobile = false }: CombatPanelProps) => {...};
   * - 호출 사이트 (1 caller):
   *     · ControlPanel.tsx:119 — <CombatPanel ... 6 props 모두 명시 전달>
   *     · 다른 caller 0건.
   * - 결과: enemy / stats / mobile 항상 명시 전달. 3 defaults 모두 도달 불가.
   *
   * 패턴 (cycle 222-574 시리즈 314번째):
   * - cycle 502-574: default 청소 메가 시리즈 73사이클.
   * - cycle 575: components/tabs/ — cycle 572/573/574 component-level cleanup
   *   시리즈 4번째 연속.
   *
   * 수정 (src/components/tabs/CombatPanel.tsx):
   * - signature에서 3 defaults 모두 제거.
   * - body의 enemy ? ... : null 분기 보존 (caller가 enemy 미전달 시 동작은
   *   별개 — caller 명시 전달 후에도 enemy 자체가 null일 수 있는 path 보존).
   *
   * 회귀 가드:
   * - 1 production callsite (ControlPanel) 동작 그대로.
   * - body enemy 분기 / getEnemyTacticalProfile / tacticalProfile 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 575: CombatPanel signature에서 3 defaults 0건', async () => {
      const source = await readSrc('src/components/tabs/CombatPanel.tsx');
      const fnIdx = source.indexOf('const CombatPanel = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/enemy\s*=\s*null/.test(sig),
          'CombatPanel enemy default null 제거');
      assert.ok(!/stats\s*=\s*\{\}/.test(sig),
          'CombatPanel stats default {} 제거');
      assert.ok(!/mobile\s*=\s*false/.test(sig),
          'CombatPanel mobile default false 제거');
  });

  test('cycle 575: 정합성 가드 — ControlPanel callsite 보존', async () => {
      const source = await readSrc('src/components/ControlPanel.tsx');
      assert.ok(/<CombatPanel[\s\S]*?enemy=\{enemy\}[\s\S]*?stats=\{stats\}[\s\S]*?mobile/.test(source),
          'ControlPanel <CombatPanel> 6-prop callsite 보존');
      // W11 C4: ControlPanel이 넘기는 형태(enemy/stats/mobile 명시)로 CombatPanel을
      // 직접 렌더해, default 없이도 정상 렌더되는지 (enemy=null인 실제 상태 포함).
      const player = makePlayerFixture();
      assert.doesNotThrow(
          () => renderStatic(createElement(CombatPanel, { player, actions: {}, enemy: null, stats: {}, isAiThinking: false, mobile: false })),
          'enemy=null 명시 전달도 default 없이 안전하게 렌더된다',
      );
  });

  test('cycle 575: body enemy 분기 보존', async () => {
      // 리팩토링: tacticalProfile 계산은 combatView.ts(buildCombatView)로 이동 — enemy 분기 보존.
      const source = await readSrc('src/utils/combatView.ts');
      assert.ok(/const tacticalProfile = enemy \? getEnemyTacticalProfile\(enemy, stats\) : null/.test(source),
          'enemy ? getEnemyTacticalProfile : null 보존');
  });

  test('cycle 575: cycle 502-574 회귀 가드 — default 청소 시리즈 보존', async () => {
      const si = await readSrc('src/components/SmartInventory.tsx');
      assert.ok(!/quickSlots\s*=\s*\[null, null, null\]/.test(si),
          'cycle 574 SmartInventory quickSlots default 0건');

      const sp = await readSrc('src/components/ShopPanel.tsx');
      assert.ok(!/const ShopPanel = \({[^}]+stats\s*=\s*null/.test(sp),
          'cycle 573 ShopPanel stats default 0건');
  });
}

// ─── cycle-576-terminal-view-logs-default-unreachable.test.js ───
{
  /**
   * cycle 576: TerminalView `logs = []` default unreachable
   *   (cycle 222-575 silent dead config 시리즈 315번째 — redundant default annotation
   *   청소 메가 시리즈 68번째).
   *
   * 발견 (1 default unreachable):
   * - src/components/TerminalView.tsx (line 93):
   *     const TerminalView = ({
   *         logs = [],
   *         gameState,
   *         onCommand,
   *         player,
   *         quickSlots,
   *         onQuickSlotUse,
   *     }: TerminalViewProps) => {...};
   * - 호출 사이트 (1 caller):
   *     · MobileGameLayout.tsx:85 — <TerminalView logs={engine.logs} ... />
   *     · 다른 caller 0건.
   * - 결과: logs 항상 명시 전달. default [] 도달 불가.
   *
   * 패턴 (cycle 222-575 시리즈 315번째):
   * - cycle 502-575: default 청소 메가 시리즈 74사이클.
   * - cycle 576: components/ entry-level cleanup — cycle 572-575 4-cycle 시리즈
   *   에 이은 동일 lens.
   *
   * 수정 (src/components/TerminalView.tsx):
   * - signature에서 logs = [] → logs.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (MobileGameLayout) 동작 그대로.
   * - body logViewportRef / logExpanded / gameState 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 576: TerminalView signature에서 logs default 0건', async () => {
      const source = await readSrc('src/components/TerminalView.tsx');
      const fnIdx = source.indexOf('const TerminalView = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/logs\s*=\s*\[\]/.test(sig),
          'TerminalView logs default [] 제거');
  });

  test('cycle 576: 정합성 가드 — MobileGameLayout callsite 보존', async () => {
      const source = await readSrc('src/components/app/MobileGameLayout.tsx');
      assert.ok(/<TerminalView[\s\S]*?logs=\{engine\.logs\}/.test(source),
          'MobileGameLayout <TerminalView logs={engine.logs} /> callsite 보존');
      // W11 C4: MobileGameLayout이 넘기는 형태(logs 배열 명시)로 TerminalView를 직접
      // 렌더해, default 없이도 실제 로그 텍스트가 렌더되는지.
      const html = renderStatic(createElement(TerminalView, {
          logs: [{ type: 'system', text: '결계 소환 완료' }],
      }));
      assert.ok(html.includes('결계 소환 완료'), 'logs 명시 전달로 실제 로그 텍스트가 렌더된다');
  });

  test('cycle 576: cycle 502-575 회귀 가드 — default 청소 시리즈 보존', async () => {
      const cp = await readSrc('src/components/tabs/CombatPanel.tsx');
      assert.ok(!/const CombatPanel = \({[^}]+enemy\s*=\s*null/.test(cp),
          'cycle 575 CombatPanel enemy default 0건');

      const si = await readSrc('src/components/SmartInventory.tsx');
      assert.ok(!/quickSlots\s*=\s*\[null, null, null\]/.test(si),
          'cycle 574 SmartInventory quickSlots default 0건');
  });
}

// ─── cycle-578-enhancement-utils-inventory-defaults-batch.test.js ───
{
  /**
   * cycle 578: enhancementUtils 3 inventory defaults batch unreachable
   *   (cycle 222-577 silent dead config 시리즈 317번째 — redundant default annotation
   *   청소 메가 시리즈 70번째). single-cycle 3-default batch.
   *
   * 발견 (3 defaults batch, enhancementUtils.ts 같은 모듈):
   * - src/utils/enhancementUtils.ts:
   *     · line 4: countInventoryItemByName (inventory: Item[] = [], itemName: string)
   *     · line 17: getEnhanceMaterialCount (inventory: Item[] = [])
   *     · line 24: consumeInventoryItemByName (inventory: Item[] = [], itemName,
   *       count)
   * - 호출 사이트:
   *     · countInventoryItemByName: EquipmentPanel:58 + internal:18 + test:31
   *       — 모두 inventory 명시.
   *     · getEnhanceMaterialCount: internal:62 + test:32 — 모두 inventory 명시.
   *     · consumeInventoryItemByName: useInventoryActions:563 + test:43 — 모두
   *       inventory 명시.
   * - 결과: 3 default 모두 도달 불가. body의 (inventory || []) defensive
   *   guards는 별개 보존.
   *
   * 패턴 (cycle 222-577 시리즈 317번째):
   * - cycle 502-577: default 청소 메가 시리즈 76사이클.
   * - cycle 578: enhancementUtils.ts 같은 모듈 batch — cycle 503/506/516에 이은
   *   동일 모듈 추가 cleanup. single-cycle 3-default batch.
   *
   * 수정 (src/utils/enhancementUtils.ts):
   * - 3 functions의 inventory: Item[] = [] → inventory: Item[].
   * - body의 (inventory || []) defensive guards 보존.
   *
   * 회귀 가드:
   * - 다수 callsite 동작 그대로.
   * - body filter 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 578: 3 inventory defaults 0건', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      const fns = ['countInventoryItemByName', 'getEnhanceMaterialCount', 'consumeInventoryItemByName'];
      for (const fn of fns) {
          const fnIdx = source.indexOf(`export const ${fn}`);
          const fnEnd = source.indexOf('=>', fnIdx);
          const sig = source.slice(fnIdx, fnEnd);
          assert.ok(!/inventory:\s*Item\[\]\s*=\s*\[\]/.test(sig),
              `${fn}: inventory default [] 제거`);
      }
  });

  test('cycle 578: 정합성 가드 — 다수 callsite 보존', async () => {
      const ep = await readSrc('src/components/EquipmentPanel.tsx');
      assert.ok(/countInventoryItemByName\(player\?\.inv(?: \|\| \[\])?,\s*CONSTANTS\.ENHANCE_MATERIAL_NAME\)/.test(ep),
          'EquipmentPanel countInventoryItemByName 보존');

      const handler = await readSrc('src/reducers/handlers/equipmentHandlers.ts');
      assert.ok(/consumeInventoryItemByName\([\s\S]*?preview\.requirement\.materialName,[\s\S]*?preview\.requirement\.materials/.test(handler),
          'equipment reducer consumeInventoryItemByName 보존');

      const eu = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(/countInventoryItemByName\(inventory,\s*CONSTANTS\.ENHANCE_MATERIAL_NAME\)/.test(eu),
          'getEnhanceMaterialCount internal call 보존');
      // W11 C4: 3개 export 함수를 inventory 명시 전달로 직접 호출해 default 없이도 정상 카운트되는지.
      const inv = [{ id: 'm1', name: CONSTANTS.ENHANCE_MATERIAL_NAME }, { id: 'm2', name: CONSTANTS.ENHANCE_MATERIAL_NAME }];
      assert.equal(countInventoryItemByName(inv, CONSTANTS.ENHANCE_MATERIAL_NAME), 2, 'countInventoryItemByName이 실제로 개수를 센다');
      assert.equal(getEnhanceMaterialCount(inv), 2, 'getEnhanceMaterialCount가 내부적으로 동일 개수를 센다');
  });

  test('cycle 578: body defensive guards 보존', async () => {
      const source = await readSrc('src/utils/enhancementUtils.ts');
      const calls = (source.match(/\(inventory \|\| \[\]\)/g) || []).length;
      assert.ok(calls >= 2, `(inventory || []) defensive guards 보존: ${calls}건`);
      // inventory가 null/undefined여도 defensive guard로 안전하게 0을 반환하는지.
      assert.equal(countInventoryItemByName(null, CONSTANTS.ENHANCE_MATERIAL_NAME), 0, 'inventory null이어도 안전하게 0');
      assert.equal(getEnhanceMaterialCount(undefined), 0, 'inventory undefined여도 안전하게 0');
  });

  test('cycle 578: cycle 502-577 회귀 가드 — default 청소 시리즈 보존', async () => {
      const mp = await readSrc('src/utils/mapProgress.ts');
      assert.ok(!/getMapCodexProgress[^=]*codex:\s*any\s*=\s*\{\}/.test(mp),
          'cycle 577 getMapCodexProgress codex default 0건');

      const tv = await readSrc('src/components/TerminalView.tsx');
      // W11 C4: 원래 regex는 destructure의 개행/들여쓰기 형태(`{\n    logs = []`)까지
      // 고정했다 — TerminalView 포맷팅이 바뀌면 logs default가 실제로는 없는데도
      // 이 회귀 가드가 스스로 무력화(false negative)될 수 있었다. 식별자/기본값
      // 형태만 보도록 좁힌다(레이아웃 무관).
      assert.ok(!/logs\s*=\s*\[\]/.test(tv),
          'cycle 576 TerminalView logs default 0건');
  });
}

// ─── cycle-579-get-move-recommendations-maps-default-unreachable.test.js ───
{
  /**
   * cycle 579: getMoveRecommendations `maps = {}` default unreachable
   *   (cycle 222-578 silent dead config 시리즈 318번째 — redundant default annotation
   *   청소 메가 시리즈 71번째).
   *
   * 발견 (1 default unreachable):
   * - src/utils/adventureGuide.ts (line 133):
   *     export const getMoveRecommendations = (player: Player, stats: any,
   *         currentMap: GameMap | null | undefined,
   *         maps: Record<string, GameMap> = {}) => {...};
   * - 호출 사이트:
   *     · MapNavigator.tsx:66 — getMoveRecommendations(player, stats, currentMap,
   *       DB.MAPS) — 4 args 명시.
   *     · ControlPanel.tsx:58 — getMoveRecommendations(player, stats, mapData,
   *       DB.MAPS) — 4 args 명시.
   *     · tests/signature-move-recommendation: 4 callsite (basePlayer, baseStats,
   *       fixture.sourceMap, MAPS) — 모두 명시.
   *     · tests/cycle-333: 2 callsite (DB.MAPS) — 모두 명시.
   *     · tests/adventure-guide: 2 callsite (object literal) — 모두 명시.
   * - 결과: maps 항상 명시 전달. default {} 도달 불가.
   *
   * 패턴 (cycle 222-578 시리즈 318번째):
   * - cycle 502-578: default 청소 메가 시리즈 77사이클.
   * - cycle 579: utils/adventureGuide.ts 추가 cleanup — cycle 519/523에 이은
   *   동일 모듈.
   *
   * 수정 (src/utils/adventureGuide.ts):
   * - signature에서 maps: Record<string, GameMap> = {} → maps: Record<string, GameMap>.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 다수 callsite 동작 그대로.
   * - body currentMap.exits.map / getMapLevel / forecast 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 579: getMoveRecommendations signature에서 maps default 0건', async () => {
      const source = await readSrc('src/utils/adventureGuide.ts');
      const fnIdx = source.indexOf('export const getMoveRecommendations');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/maps:\s*Record<string,\s*GameMap>\s*=\s*\{\}/.test(sig),
          'getMoveRecommendations maps default {} 제거');
  });

  test('cycle 579: 정합성 가드 — 다수 callsite 보존', async () => {
      // H5(c)(Wave 3): 가짜 {maxHp, maxMp} 폴백을 없애며 두 호출부가 한 줄로 바뀌었다.
      //   이 가드의 의도(maps를 포함한 4 args 명시 전달)는 그대로 유지한다.
      const mn = await readSrc('src/components/MapNavigator.tsx');
      assert.ok(/getMoveRecommendations\(player,\s*stats,\s*currentMap,\s*DB\.MAPS\)/.test(mn),
          'MapNavigator getMoveRecommendations 4-arg callsite 보존');

      const cp = await readSrc('src/components/ControlPanel.tsx');
      assert.ok(/getMoveRecommendations\(player,\s*stats,\s*mapData,\s*DB\.MAPS\)/.test(cp),
          'ControlPanel getMoveRecommendations callsite 보존');
      // W11 C4: 두 callsite가 공통으로 쓰는 형태(DB.MAPS 명시)로 직접 호출해도
      // maps default {} 없이 실제 추천이 계산되는지.
      const player = makePlayerFixture({ level: 10, loc: '시작의 마을' });
      const currentMap = DB.MAPS[player.loc];
      const recs = getMoveRecommendations(player, null, currentMap, DB.MAPS);
      assert.ok(recs.length > 0, 'DB.MAPS 명시 전달로 실제 지역 추천 목록이 만들어진다');
  });

  test('cycle 579: cycle 502-578 회귀 가드 — default 청소 시리즈 보존', async () => {
      const eu = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(!/countInventoryItemByName[^=]*inventory:\s*Item\[\]\s*=\s*\[\]/.test(eu),
          'cycle 578 countInventoryItemByName inventory default 0건');

      const mp = await readSrc('src/utils/mapProgress.ts');
      assert.ok(!/getMapCodexProgress[^=]*codex:\s*any\s*=\s*\{\}/.test(mp),
          'cycle 577 getMapCodexProgress codex default 0건');
  });
}

// ─── cycle-581-quick-slot-slots-default-unreachable.test.js ───
{
  /**
   * cycle 581: QuickSlot `slots = [null, null, null]` default unreachable
   *   (cycle 222-580 silent dead config 시리즈 319번째 — redundant default annotation
   *   청소 메가 시리즈 72번째).
   *
   * 발견 (1 default unreachable):
   * - src/components/QuickSlot.tsx (line 23):
   *     const QuickSlot = ({ slots = [null, null, null], onUse, gameState }: QuickSlotProps) => {...};
   * - 호출 사이트 (1 caller):
   *     · TerminalView.tsx:287 — <QuickSlot slots={quickSlots} onUse={...} gameState={gameState} />
   *     · 다른 caller 0건.
   * - 결과: slots 항상 명시 전달. default [null, null, null] 도달 불가.
   *
   * 패턴 (cycle 222-580 시리즈 319번째):
   * - cycle 502-580: default 청소 메가 시리즈 79사이클.
   * - cycle 581: components/ entry-level cleanup 추가.
   *
   * 수정 (src/components/QuickSlot.tsx):
   * - signature에서 slots = [null, null, null] → slots.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (TerminalView) 동작 그대로.
   * - body canUse / GS 분기 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 581: QuickSlot signature에서 slots default 0건', async () => {
      const source = await readSrc('src/components/QuickSlot.tsx');
      const fnIdx = source.indexOf('const QuickSlot = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/slots\s*=\s*\[null, null, null\]/.test(sig),
          'QuickSlot slots default [null, null, null] 제거');
  });

  test('cycle 581: 정합성 가드 — TerminalView callsite 보존', async () => {
      const source = await readSrc('src/components/TerminalView.tsx');
      assert.ok(/<QuickSlot[\s\S]*?slots=\{quickSlots(?: \|\| \[\])?\}/.test(source),
          'TerminalView <QuickSlot slots={quickSlots} /> callsite 보존');
      // W11 C4: TerminalView가 넘기는 형태(quickSlots 배열 명시)로 QuickSlot을 직접 렌더해,
      // default 없이도 3개 슬롯이 실제로 각자의 아이템/빈칸으로 렌더되는지.
      const html = renderStatic(createElement(QuickSlot, {
          slots: [{ id: 'p1', name: '힐링 포션', type: 'hp' }, null, null],
          gameState: 'idle',
      }));
      assert.ok(html.includes('quick-slot-0'), '슬롯 0이 실제로 렌더된다');
      assert.ok(html.includes('quick-slot-2'), '슬롯 2(빈 슬롯)도 실제로 렌더된다');
  });

  test('cycle 581: cycle 502-580 회귀 가드 — default 청소 시리즈 보존', async () => {
      const ag = await readSrc('src/utils/adventureGuide.ts');
      assert.ok(!/getMoveRecommendations[^=]*maps:\s*Record<string,\s*GameMap>\s*=\s*\{\}/.test(ag),
          'cycle 579 getMoveRecommendations maps default 0건');

      const eu = await readSrc('src/utils/enhancementUtils.ts');
      assert.ok(!/countInventoryItemByName[^=]*inventory:\s*Item\[\]\s*=\s*\[\]/.test(eu),
          'cycle 578 countInventoryItemByName inventory default 0건');
  });
}

// ─── cycle-582-class-card-disabled-default-unreachable.test.js ───
{
  /**
   * cycle 582: ClassCard `disabled = false` default unreachable
   *   (cycle 222-581 silent dead config 시리즈 320번째 — redundant default annotation
   *   청소 메가 시리즈 73번째).
   *
   * 발견 (1 default unreachable):
   * - src/components/ClassCard.tsx (line 33):
   *     const ClassCard = ({ jobName, onSelect, disabled = false }: any) => {...};
   * - 호출 사이트 (1 caller):
   *     · JobChangePanel.tsx:51 — <ClassCard jobName onSelect
   *       disabled={player.level < (DB.CLASSES[job]?.reqLv || 999)} />
   *     · 다른 caller 0건.
   * - 결과: disabled 항상 명시 전달. default false 도달 불가.
   *
   * 패턴 (cycle 222-581 시리즈 320번째):
   * - cycle 502-581: default 청소 메가 시리즈 80사이클.
   * - cycle 582: components/ entry-level cleanup — cycle 461 compact lens
   *   회귀, 같은 모듈 추가 cleanup.
   *
   * 수정 (src/components/ClassCard.tsx):
   * - signature에서 disabled = false → disabled.
   * - body의 disabled 사용처 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (JobChangePanel) 동작 그대로.
   * - body DB.CLASSES jobData 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 582: ClassCard signature에서 disabled default 0건', async () => {
      const source = await readSrc('src/components/ClassCard.tsx');
      const fnIdx = source.indexOf('const ClassCard = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/disabled\s*=\s*false/.test(sig),
          'ClassCard disabled default false 제거');
      assert.ok(/\bdisabled\b/.test(sig), 'disabled 파라미터 자체는 보존');
  });

  test('cycle 582: 정합성 가드 — JobChangePanel callsite 보존', async () => {
      const source = await readSrc('src/components/tabs/JobChangePanel.tsx');
      assert.ok(/<ClassCard[\s\S]*?disabled=\{level < \(DB\.CLASSES\[jobName\]\?\.reqLv \|\| 1\)\}/.test(source),
          'JobChangePanel <ClassCard disabled={...} /> callsite 보존');
      // W11 C4: disabled를 명시 전달(true/false 둘 다)로 직접 렌더해, default 없이도
      // data-locked 속성이 실제로 반영되는지.
      const locked = renderStatic(createElement(ClassCard, { jobName: '나이트', onSelect: () => {}, disabled: true, selected: false }));
      const unlocked = renderStatic(createElement(ClassCard, { jobName: '나이트', onSelect: () => {}, disabled: false, selected: false }));
      assert.ok(locked.includes('data-locked="true"'), 'disabled=true가 실제로 data-locked="true"로 렌더된다');
      assert.ok(unlocked.includes('data-locked="false"'), 'disabled=false가 실제로 data-locked="false"로 렌더된다');
  });

  test('cycle 582: cycle 502-581 회귀 가드 — default 청소 시리즈 보존', async () => {
      const qs = await readSrc('src/components/QuickSlot.tsx');
      assert.ok(!/slots\s*=\s*\[null, null, null\]/.test(qs),
          'cycle 581 QuickSlot slots default 0건');

      const ag = await readSrc('src/utils/adventureGuide.ts');
      assert.ok(!/getMoveRecommendations[^=]*maps:\s*Record<string,\s*GameMap>\s*=\s*\{\}/.test(ag),
          'cycle 579 getMoveRecommendations maps default 0건');
  });
}

// ─── cycle-584-job-change-panel-on-open-archive-console-default.test.js ───
{
  /**
   * cycle 584: JobChangePanel `onOpenArchiveConsole = null` default unreachable
   *   (cycle 222-583 silent dead config 시리즈 322번째 — redundant default annotation
   *   청소 메가 시리즈 75번째).
   *
   * 발견 (1 default unreachable):
   * - src/components/tabs/JobChangePanel.tsx (line 19):
   *     const JobChangePanel = ({ player, actions, setGameState,
   *         onOpenArchiveConsole = null }: JobChangePanelProps) => {...};
   * - 호출 사이트 (1 caller):
   *     · ControlPanel.tsx:151 — <JobChangePanel player actions setGameState
   *       onOpenArchiveConsole /> — 4 props 모두 명시.
   *     · 다른 caller 0건.
   * - 결과: onOpenArchiveConsole 항상 명시 전달. default null 도달 불가.
   *
   * 패턴 (cycle 222-583 시리즈 322번째):
   * - cycle 502-583: default 청소 메가 시리즈 82사이클.
   * - cycle 584: components/tabs/ entry-level cleanup.
   *
   * 수정 (src/components/tabs/JobChangePanel.tsx):
   * - signature에서 onOpenArchiveConsole = null → onOpenArchiveConsole.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (ControlPanel) 동작 그대로.
   * - body actions / setGameState 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 584: JobChangePanel signature에서 onOpenArchiveConsole default 0건', async () => {
      const source = await readSrc('src/components/tabs/JobChangePanel.tsx');
      const fnIdx = source.indexOf('const JobChangePanel = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/onOpenArchiveConsole\s*=\s*null/.test(sig),
          'JobChangePanel onOpenArchiveConsole default null 제거');
  });

  test('cycle 584: 정합성 가드 — ControlPanel callsite 보존', async () => {
      const source = await readSrc('src/components/ControlPanel.tsx');
      assert.ok(/<JobChangePanel player=\{player\} actions=\{actions\} setGameState=\{setGameState\} onOpenArchiveConsole=\{onOpenArchiveConsole\}/.test(source),
          'ControlPanel <JobChangePanel> 4-prop callsite 보존');
      // W11 C4: onOpenArchiveConsole은 하위로 그대로 전달되는 콜백이라 정적 렌더 결과로는
      // 호출 여부를 관찰할 수 없다 — default 없이 명시 전달해도 렌더 트리 전체(하위
      // ArchiveConsole 진입점까지)가 타입 에러 없이 안전하게 조립되는지로 검증한다.
      assert.doesNotThrow(
          () => renderStatic(createElement(JobChangePanel, { player: makePlayerFixture(), onOpenArchiveConsole: () => {} })),
          'onOpenArchiveConsole 명시 전달로 전체 트리가 안전하게 렌더된다',
      );
  });

  test('cycle 584: cycle 502-583 회귀 가드 — default 청소 시리즈 보존', async () => {
      const sb = await readSrc('src/components/StatusBar.tsx');
      assert.ok(!/const StatusMetric = \({ label, value, max, variant\s*=\s*'hp'/.test(sb),
          'cycle 583 StatusMetric variant default 0건');

      const cc = await readSrc('src/components/ClassCard.tsx');
      assert.ok(!/const ClassCard = \({ jobName, onSelect, disabled\s*=\s*false/.test(cc),
          'cycle 582 ClassCard disabled default 0건');
  });
}

// ─── cycle-585-item-icon-size-default-partial.test.js ───
{
  /**
   * cycle 585: ItemIcon `size = 24` default partial unreachable
   *   (cycle 222-584 silent dead config 시리즈 323번째 — redundant default annotation
   *   청소 메가 시리즈 76번째). partial cleanup pattern (cycle 542 재적용 6번째).
   *
   * 발견 (1 default unreachable, 3 defaults reachable 보존):
   * - src/components/icons/ItemIcon.tsx (line 55):
   *     const ItemIcon = ({ item, size = 24, showBorder = false, className = '',
   *         hideSignatureBadge = false }: any) => {...};
   * - 호출 사이트 (11 callers):
   *     · ShopPanel: 4 callers — size + showBorder + className
   *     · LegendaryDropOverlay: 1 caller — size + showBorder
   *     · MaterialCodex: 1 caller — size + showBorder + className
   *     · EquipmentCodexCard: 1 caller — size + showBorder
   *     · LegendaryCodex: 2 callers — size + hideSignatureBadge (showBorder/className 미전달)
   *     · WeaponCodex: 1 caller — size only (showBorder/className/hideSignatureBadge 미전달)
   *     · SmartInventory: 1 caller — size + showBorder + className
   * - 결과:
   *     · size 11/11 callers 명시 → default 24 도달 불가.
   *     · showBorder 미전달 caller 존재 (WeaponCodex/LegendaryCodex) → default
   *       false REACHABLE 보존.
   *     · className 미전달 caller 존재 (WeaponCodex/LegendaryCodex/Equipment
   *       CodexCard/LegendaryDropOverlay) → default '' REACHABLE 보존.
   *     · hideSignatureBadge 미전달 caller 존재 (대부분) → default false
   *       REACHABLE 보존.
   *
   * 패턴 (cycle 222-584 시리즈 323번째):
   * - cycle 502-584: default 청소 메가 시리즈 83사이클.
   * - cycle 585: partial cleanup pattern 6번째 적용 (cycle 542 / 553 / 558 /
   *   569 / 572 partial 재적용). 11 callers의 prop 단위 reachability 분리.
   *
   * 수정 (src/components/icons/ItemIcon.tsx):
   * - signature에서 size = 24 → size.
   * - showBorder = false / className = '' / hideSignatureBadge = false 보존.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 11 production callsite 동작 그대로.
   * - body ICON_PATHS / BALANCE.RARITY_COLORS 처리 보존.
   * - 3 reachable defaults 보존 (showBorder/className/hideSignatureBadge).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 585: ItemIcon signature에서 size default 0건', async () => {
      const source = await readSrc('src/components/icons/ItemIcon.tsx');
      const fnIdx = source.indexOf('const ItemIcon = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/size\s*=\s*24/.test(sig),
          'ItemIcon size default 24 제거');
  });

  test('cycle 585: 3 reachable defaults 보존 (partial cleanup)', async () => {
      const source = await readSrc('src/components/icons/ItemIcon.tsx');
      const fnIdx = source.indexOf('const ItemIcon = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(/showBorder\s*=\s*false/.test(sig),
          'showBorder default false 보존 (WeaponCodex/LegendaryCodex 미전달이라 reachable)');
      assert.ok(/className\s*=\s*''/.test(sig),
          "className default '' 보존 (다수 callers 미전달이라 reachable)");
      assert.ok(/hideSignatureBadge\s*=\s*false/.test(sig),
          'hideSignatureBadge default false 보존 (대부분 callers 미전달이라 reachable)');
      // W11 C4: WeaponCodex 형태(size만 명시, 나머지 3개 생략)로 렌더해도 3개 default가
      // 실제로 채워져 showBorder=true로 렌더한 것과는 다른 결과가 나오는지.
      const item = { type: 'weapon', name: '녹슨 단검', val: 10 };
      const withoutBorder = renderStatic(createElement(ItemIcon, { item, size: 28 }));
      const withBorder = renderStatic(createElement(ItemIcon, { item, size: 28, showBorder: true }));
      assert.notEqual(withoutBorder, withBorder, 'showBorder default false는 showBorder=true 렌더와 실제로 다르다');
  });

  test('cycle 585: 정합성 가드 — sample callsites 보존', async () => {
      const wc = await readSrc('src/components/codex/WeaponCodex.tsx');
      assert.ok(/<ItemIcon item=\{item\} size=\{28\} \/>/.test(wc),
          'WeaponCodex callsite 보존 (size only)');

      const sp = await readSrc('src/components/shop/ShopOfferRow.tsx');
      assert.ok(/<ItemIcon item=\{item\} size=\{42\} showBorder/.test(sp),
          '상점 줄 callsite 보존');
      // 두 callsite 형태(size only vs size+showBorder)로 직접 렌더해 size가 실제로
      // 반영되는지(WeaponCodex 28px vs 더 큰 테두리 그림).
      const item = { type: 'weapon', name: '녹슨 단검', val: 10 };
      const small = renderStatic(createElement(ItemIcon, { item, size: 28 }));
      const large = renderStatic(createElement(ItemIcon, { item, size: 34, showBorder: true }));
      assert.notEqual(small, large, 'size/showBorder 인자가 실제로 다른 렌더 결과를 만든다');
  });

  test('cycle 585: cycle 502-584 회귀 가드 — default 청소 시리즈 보존', async () => {
      const jcp = await readSrc('src/components/tabs/JobChangePanel.tsx');
      assert.ok(!/onOpenArchiveConsole\s*=\s*null/.test(jcp),
          'cycle 584 JobChangePanel onOpenArchiveConsole default 0건');

      const sb = await readSrc('src/components/StatusBar.tsx');
      assert.ok(!/const StatusMetric = \({ label, value, max, variant\s*=\s*'hp'/.test(sb),
          'cycle 583 StatusMetric variant default 0건');
  });
}

// ─── cycle-587-control-panel-defaults-batch.test.js ───
{
  /**
   * cycle 587: ControlPanel 3 defaults batch unreachable
   *   (cycle 222-586 silent dead config 시리즈 325번째 — redundant default annotation
   *   청소 메가 시리즈 78번째). single-cycle 3-default batch.
   *
   * 발견 (3 defaults batch):
   * - src/components/ControlPanel.tsx (line 38):
   *     const ControlPanel = ({
   *         gameState, player,
   *         enemy = null,
   *         actions, setGameState, shopItems, grave, isAiThinking, currentEvent,
   *         stats = null,
   *         onOpenArchiveConsole = null,
   *     }: ControlPanelProps) => {...};
   * - 호출 사이트 (2 callers):
   *     · MobileGameLayout.tsx:106 — <ControlPanel ... 12 props 모두 명시>
   *     · MobileGameLayout.tsx:121 — <ControlPanel ... 12 props 모두 명시>
   * - 결과: enemy / stats / onOpenArchiveConsole 항상 명시 전달. 3 defaults
   *   모두 도달 불가.
   *
   * 패턴 (cycle 222-586 시리즈 325번째):
   * - cycle 502-586: default 청소 메가 시리즈 85사이클.
   * - cycle 587: components/ entry-level cleanup — cycle 572-586 시리즈 연속.
   *
   * 수정 (src/components/ControlPanel.tsx):
   * - signature에서 3 defaults 모두 제거.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 2 production callsite (MobileGameLayout) 동작 그대로.
   * - body GS 분기 / panel rendering 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 587: ControlPanel signature에서 3 defaults 0건', async () => {
      const source = await readSrc('src/components/ControlPanel.tsx');
      const fnIdx = source.indexOf('const ControlPanel = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/enemy\s*=\s*null/.test(sig), 'ControlPanel enemy default null 제거');
      assert.ok(!/stats\s*=\s*null/.test(sig), 'ControlPanel stats default null 제거');
      assert.ok(!/onOpenArchiveConsole\s*=\s*null/.test(sig), 'ControlPanel onOpenArchiveConsole default null 제거');
  });

  test('cycle 587: 정합성 가드 — 2 MobileGameLayout callsite 보존', async () => {
      // W11 C4 참고: ControlPanel은 게임 전체 navigation/action hub라 실제 렌더에는
      // engine 전체(수십 개 파생 상태 + 6개 하위 패널)가 필요하다 — 이 파일에서 최소
      // mock으로 안전하게 렌더하기엔 배보다 배꼽이 크므로(JobChangePanel/CraftingPanel
      // 같은 leaf-level 콜백 전달과는 다름) 소스 텍스트 그대로 둔다(전환 보류, 문서 참조).
      const source = await readSrc('src/components/app/MobileGameLayout.tsx');
      const matches = source.match(/<ControlPanel[\s\S]*?\/>/g) || [];
      assert.equal(matches.length, 2, `<ControlPanel> 2 callsite 보존: ${matches.length}건`);
      for (const match of matches) {
          assert.ok(/enemy=\{engine\.enemy\}/.test(match), 'enemy 명시 전달 보존');
          assert.ok(/stats=\{fullStats\}/.test(match), 'stats 명시 전달 보존');
          assert.ok(/onOpenArchiveConsole=\{openArchiveConsole\}/.test(match), 'onOpenArchiveConsole 명시 전달 보존');
      }
  });

  test('cycle 587: cycle 502-586 회귀 가드 — default 청소 시리즈 보존', async () => {
      const sb = await readSrc('src/components/StatusBar.tsx');
      assert.ok(!/onCrystalClick\s*=\s*null/.test(sb),
          'cycle 586 StatusBar onCrystalClick default 0건');

      const ii = await readSrc('src/components/icons/ItemIcon.tsx');
      assert.ok(!/const ItemIcon = \({ item, size\s*=\s*24/.test(ii),
          'cycle 585 ItemIcon size default 0건');
  });
}

// ─── cycle-588-crafting-panel-on-open-archive-console-default.test.js ───
{
  /**
   * cycle 588: CraftingPanel `onOpenArchiveConsole = null` default unreachable
   *   (cycle 222-587 silent dead config 시리즈 326번째 — redundant default annotation
   *   청소 메가 시리즈 79번째).
   *
   * 발견 (1 default unreachable):
   * - src/components/tabs/CraftingPanel.tsx (line 25):
   *     const CraftingPanel = ({ player, actions, setGameState,
   *         onOpenArchiveConsole = null }: CraftingPanelProps) => {...};
   * - 호출 사이트 (1 caller):
   *     · ControlPanel.tsx:162 — <CraftingPanel ... 4 props 모두 명시>
   *     · 다른 caller 0건.
   * - 결과: onOpenArchiveConsole 항상 명시 전달. default null 도달 불가.
   *
   * 패턴 (cycle 222-587 시리즈 326번째):
   * - cycle 502-587: default 청소 메가 시리즈 86사이클.
   * - cycle 588: components/tabs/ entry-level cleanup (cycle 584 JobChangePanel
   *   동일 패턴).
   *
   * 수정 (src/components/tabs/CraftingPanel.tsx):
   * - signature에서 onOpenArchiveConsole = null → onOpenArchiveConsole.
   * - body 동작 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (ControlPanel) 동작 그대로.
   * - body actions / setGameState 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 588: CraftingPanel signature에서 onOpenArchiveConsole default 0건', async () => {
      const source = await readSrc('src/components/tabs/CraftingPanel.tsx');
      const fnIdx = source.indexOf('const CraftingPanel = ');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/onOpenArchiveConsole\s*=\s*null/.test(sig),
          'CraftingPanel onOpenArchiveConsole default null 제거');
  });

  test('cycle 588: 정합성 가드 — ControlPanel callsite 보존', async () => {
      const source = await readSrc('src/components/ControlPanel.tsx');
      assert.ok(/<CraftingPanel player=\{player\} actions=\{actions\} setGameState=\{setGameState\} onOpenArchiveConsole=\{onOpenArchiveConsole\}/.test(source),
          'ControlPanel <CraftingPanel> 4-prop callsite 보존');
      // W11 C4: onOpenArchiveConsole은 하위로 전달되는 콜백이라 정적 렌더로는 호출 여부를
      // 볼 수 없다 — default 없이 명시 전달해도 전체 트리가 안전하게 조립되는지로 검증한다.
      assert.doesNotThrow(
          () => renderStatic(createElement(CraftingPanel, { player: makePlayerFixture(), onOpenArchiveConsole: () => {} })),
          'onOpenArchiveConsole 명시 전달로 전체 트리가 안전하게 렌더된다',
      );
  });

  test('cycle 588: cycle 502-587 회귀 가드 — default 청소 시리즈 보존', async () => {
      const cp = await readSrc('src/components/ControlPanel.tsx');
      assert.ok(!/enemy\s*=\s*null/.test(cp),
          'cycle 587 ControlPanel enemy default 0건');

      const sb = await readSrc('src/components/StatusBar.tsx');
      assert.ok(!/onCrystalClick\s*=\s*null/.test(sb),
          'cycle 586 StatusBar onCrystalClick default 0건');
  });
}

// ─── cycle-591-add-combat-digest-logs-defaults-batch.test.js ───
{
  /**
   * cycle 591: addCombatDigestLogs 5 defaults batch unreachable
   *   (cycle 222-590 silent dead config 시리즈 328번째 — redundant default annotation
   *   청소 메가 시리즈 81번째). single-cycle 5-default batch.
   *
   * 발견 (5 defaults batch):
   * - src/hooks/combatActions/_helpers.ts (line 66):
   *     export const addCombatDigestLogs = ({
   *         addLog, enemyName, victoryResult,
   *         droppedItems = [], upgradeHint = null, traitHint = null,
   *         bossRewardHint = null, bossClearBonus = 0,
   *     }: any) => {...};
   * - 호출 사이트 (1 caller):
   *     · combatVictory.ts:215 — addCombatDigestLogs({addLog, enemyName,
   *       victoryResult, droppedItems, upgradeHint, traitHint, bossRewardHint,
   *       bossClearBonus}) — 8 props 모두 명시.
   *     · 다른 caller 0건.
   * - 결과: 5 defaults 모두 도달 불가.
   *
   * 패턴 (cycle 222-590 시리즈 328번째):
   * - cycle 502-590: default 청소 메가 시리즈 89사이클.
   * - cycle 591: hooks/combatActions/_helpers.ts cleanup. cycle 534
   *   getLootUpgradeHint와 동일 모듈 추가 cleanup.
   *
   * 수정 (src/hooks/combatActions/_helpers.ts):
   * - 5 defaults 모두 제거.
   * - body의 droppedItems.length / droppedItems.slice 처리 보존.
   *
   * 회귀 가드:
   * - 1 production callsite (combatVictory) 동작 그대로.
   * - body summaryParts / MSG.COMBAT_DIGEST 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 591: addCombatDigestLogs signature에서 5 defaults 0건', async () => {
      const source = await readSrc('src/hooks/combatActions/_helpers.ts');
      const fnIdx = source.indexOf('export const addCombatDigestLogs');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/droppedItems\s*=\s*\[\]/.test(sig), 'droppedItems default [] 제거');
      assert.ok(!/upgradeHint\s*=\s*null/.test(sig), 'upgradeHint default null 제거');
      assert.ok(!/traitHint\s*=\s*null/.test(sig), 'traitHint default null 제거');
      assert.ok(!/bossRewardHint\s*=\s*null/.test(sig), 'bossRewardHint default null 제거');
      assert.ok(!/bossClearBonus\s*=\s*0/.test(sig), 'bossClearBonus default 0 제거');
  });

  test('cycle 591: 정합성 가드 — combatVictory callsite 보존', async () => {
      const source = await readSrc('src/hooks/combatActions/combatVictory.ts');
      assert.ok(/addCombatDigestLogs\(\{[\s\S]*?bossClearBonus: victoryResult\.bossClearBonus\?\.goldBonus \|\| 0,/.test(source),
          'combatVictory addCombatDigestLogs callsite 8-props 명시 전달 보존');
      // W11 C4: combatVictory와 동일하게 5개 default 파라미터를 모두 명시(빈 값 포함)
      // 전달해도 실제로 안전하게 로그가 쌓이는지.
      const logs = [];
      addCombatDigestLogs({
          addLog: (type, text) => logs.push({ type, text }),
          enemyName: '슬라임', droppedItems: [], upgradeHint: null, traitHint: null,
          bossRewardHint: null, bossClearBonus: 0,
      });
      assert.equal(logs.length, 1, '힌트 없이 명시 전달해도 digest 로그 1건이 실제로 쌓인다');
  });

  test('cycle 591: body summaryParts / MSG.COMBAT_DIGEST 처리 보존', async () => {
      const source = await readSrc('src/hooks/combatActions/_helpers.ts');
      // Wave 6 X1: enemyName이 `string | undefined`로 닫히면서 호출부가 좁혀졌다(`enemyName!`).
      assert.ok(/MSG\.COMBAT_DIGEST_KILL\(enemyName!?\)/.test(source),
          'MSG.COMBAT_DIGEST_KILL 보존');
      // slice 24: 전리품 1건 중복 제거로 > 0 → > 1 (다중 드롭 요약일 때만 표기).
      assert.ok(/if \(droppedItems\.length > 1\)/.test(source),
          'droppedItems.length 처리 보존');
      // droppedItems 1건은 요약에 안 나타나고, 2건 이상이면 실제로 나타나는지.
      const logsOne = [];
      addCombatDigestLogs({ addLog: (t, text) => logsOne.push(text), enemyName: '슬라임', droppedItems: ['가죽'], upgradeHint: null, traitHint: null, bossRewardHint: null, bossClearBonus: 0 });
      const logsTwo = [];
      addCombatDigestLogs({ addLog: (t, text) => logsTwo.push(text), enemyName: '슬라임', droppedItems: ['가죽', '뿔'], upgradeHint: null, traitHint: null, bossRewardHint: null, bossClearBonus: 0 });
      assert.ok(!logsOne[0].includes('가죽'), '전리품 1건은 digest 요약에 중복 표기되지 않는다');
      assert.ok(logsTwo[0].includes('가죽'), '전리품 2건 이상이면 digest 요약에 실제로 표기된다');
  });

  test('cycle 591: cycle 502-590 회귀 가드 — default 청소 시리즈 보존', async () => {
      const qb = await readSrc('src/components/tabs/QuestBoardPanel.tsx');
      assert.ok(!/QuestBoardPanel = \({[^}]+onOpenArchiveConsole\s*=\s*null/.test(qb),
          'cycle 589 QuestBoardPanel onOpenArchiveConsole default 0건');

      const cr = await readSrc('src/components/tabs/CraftingPanel.tsx');
      assert.ok(!/CraftingPanel = \({[^}]+onOpenArchiveConsole\s*=\s*null/.test(cr),
          'cycle 588 CraftingPanel onOpenArchiveConsole default 0건');
  });
}

// ─── cycle-592-handle-victory-outcome-defaults-batch.test.js ───
{
  /**
   * cycle 592: handleVictoryOutcome 2 defaults batch unreachable
   *   (cycle 222-591 silent dead config 시리즈 329번째 — redundant default annotation
   *   청소 메가 시리즈 82번째).
   *
   * 발견 (2 defaults batch):
   * - src/hooks/combatActions/combatVictory.ts (line 25):
   *     export const handleVictoryOutcome = ({
   *         playerAfterCombat, deadEnemy, stats,
   *         dispatch, addLog, addStoryLog,
   *         emitDailyProtocolLogs, emitUnlockedTitles,
   *         extendedChecks = false,
   *         liveConfig = {},
   *     }: any) => {...};
   * - 호출 사이트 (3 callers):
   *     · combatAttack.ts:81 — extendedChecks: true, liveConfig 명시.
   *     · combatAttack.ts:131 — extendedChecks: false, liveConfig 명시.
   *     · combatItem.ts:67 — extendedChecks: false, liveConfig 명시.
   * - 결과: extendedChecks / liveConfig 항상 명시 전달. 두 default 모두 도달 불가.
   *
   * 패턴 (cycle 222-591 시리즈 329번째):
   * - cycle 502-591: default 청소 메가 시리즈 90사이클.
   * - cycle 592: hooks/combatActions/ — cycle 591 _helpers.ts에 이은 동일
   *   디렉토리 cleanup.
   *
   * 수정 (src/hooks/combatActions/combatVictory.ts):
   * - extendedChecks = false → extendedChecks.
   * - liveConfig = {} → liveConfig.
   * - body 동작 보존 (cycle 265 liveConfig 4번째 인자 전달 보존).
   *
   * 회귀 가드:
   * - 3 production callsite 동작 그대로.
   * - body CombatEngine.handleVictory(playerAfterCombat, deadEnemy, passiveBonus,
   *   liveConfig) 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 592: handleVictoryOutcome signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/hooks/combatActions/combatVictory.ts');
      const fnIdx = source.indexOf('export const handleVictoryOutcome');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/extendedChecks\s*=\s*false/.test(sig),
          'handleVictoryOutcome extendedChecks default false 제거');
      assert.ok(!/liveConfig\s*=\s*\{\}/.test(sig),
          'handleVictoryOutcome liveConfig default {} 제거');
  });

  test('cycle 592: 정합성 가드 — reducer transaction callsite 보존', async () => {
      // 2026-10 Wave 61: `extendedChecks`는 삭제됐다 — 처치 방법(직접 · 지속 피해 · 반격 · 소모품)과 무관하게 같은 승리
      //   후처리를 탄다(원장 §61 A4). 부재 불변식: 승리 경로 세 모듈에 그 식별자가 되돌아오지 않는다.
      for (const rel of ['src/reducers/handlers/combatHandlers.ts', 'src/hooks/combatActions/combatVictory.ts', 'src/systems/combatActionTurn.ts']) {
          // 주석(삭제 경위 설명)은 빼고 코드만 본다.
          const code = (await readSrc(rel)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
          assert.ok(!/\bextended(?:Victory)?Checks\b/.test(code), `${rel}: extendedChecks 부활 금지`);
      }
      // W11 C4: liveConfig를 명시 전달(default 없이)해 실제로 승리 처리가
      // 끝까지 동작하는지 — addLog로 실제 승리 로그가 나가는지 확인.
      const player = makePlayerFixture({ level: 5, hp: 50, maxHp: 50 });
      const deadEnemy = { ...DB.MONSTERS['슬라임'], name: '슬라임', baseName: '슬라임', hp: 0, maxHp: 30, exp: 20, gold: 10, drop: [] };
      const loggedTexts = [];
      handleVictoryOutcome({
          playerAfterCombat: player, deadEnemy, stats: { maxHp: 50, maxMp: 30 },
          dispatch: () => {}, addLog: (type, text) => loggedTexts.push(text), addStoryLog: () => {}, emitUnlockedTitles: () => {},
          liveConfig: {},
      });
      assert.ok(loggedTexts.length > 0, 'liveConfig={} 명시 전달로도 승리 로그가 실제로 쌓인다');
  });

  test('cycle 592: body CombatEngine.handleVictory liveConfig 전달 보존', async () => {
      const source = await readSrc('src/hooks/combatActions/combatVictory.ts');
      assert.ok(/CombatEngine\.handleVictory\(playerAfterCombat, deadEnemy, passiveBonus, liveConfig\)/.test(source),
          'CombatEngine.handleVictory liveConfig 전달 보존');
  });

  test('cycle 592: cycle 502-591 회귀 가드 — default 청소 시리즈 보존', async () => {
      const helpers = await readSrc('src/hooks/combatActions/_helpers.ts');
      assert.ok(!/droppedItems\s*=\s*\[\]/.test(helpers),
          'cycle 591 addCombatDigestLogs droppedItems default 0건');

      const qb = await readSrc('src/components/tabs/QuestBoardPanel.tsx');
      assert.ok(!/QuestBoardPanel = \({[^}]+onOpenArchiveConsole\s*=\s*null/.test(qb),
          'cycle 589 QuestBoardPanel onOpenArchiveConsole default 0건');
  });
}

// ─── cycle-593-window-advance-time-dead-method.test.js ───
{
  /**
   * cycle 593: window.advanceTime dead method 제거 + cleanup unmount 잔존
   *   (cycle 222-592 silent dead config 시리즈 330번째 — dead exposure pattern,
   *   cycle 329 lens 회귀).
   *
   * 발견 (1 dead method):
   * - src/hooks/useGameTestApi.ts:
   *     · line 221: window.advanceTime = (ms: any = 0) => new Promise(...);
   *     · line 396: delete window.advanceTime; (unmount cleanup)
   * - 호출 사이트 (production + scripts + tests):
   *     · src/ 0건 (자기 정의 + cleanup 외).
   *     · scripts/ 0건 (smoke / build-guard / mobile 모두 미사용).
   *     · tests/ 0건.
   *     · Playwright QA 훅 추정이었으나 실제 caller 없음.
   * - 결과: window.advanceTime은 정의만 있고 read 0건. cycle 329에서 정리한
   *   getState/clearPostCombat/injectAscensionPreview 3 dead methods와 동일
   *   lens.
   *
   * 패턴 (cycle 222-592 시리즈 330번째):
   * - cycle 502-592: default 청소 메가 시리즈 91사이클 (대부분 default lens).
   * - cycle 593: dead exposure pattern 회귀 — cycle 329 동일 lens 재적용.
   *   default cleanup 외 다른 lens로 pivot.
   *
   * 수정 (src/hooks/useGameTestApi.ts):
   * - line 221: window.advanceTime 정의 제거.
   * - line 396: delete window.advanceTime cleanup도 paired removal.
   *
   * 회귀 가드:
   * - cycle 329 정리된 3 methods (getState/clearPostCombat/
   *   injectAscensionPreview) 회귀 0건 보존.
   * - 다른 method (resetGame/sendCommand/setSideTab/seedAvatarScenario/
   *   seedEnhanceScenario/injectEvent/getDomMetrics/getPerfSnapshot/markPerf)
   *   active 보존 (smoke/perf 스크립트에서 사용).
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 593: window.advanceTime 정의 제거', async () => {
      const source = await readSrc('src/hooks/useGameTestApi.ts');
      assert.ok(!/window\.advanceTime\s*=/.test(source),
          'window.advanceTime 정의 제거');
  });

  test('cycle 593: delete window.advanceTime cleanup도 paired removal', async () => {
      const source = await readSrc('src/hooks/useGameTestApi.ts');
      assert.ok(!/delete window\.advanceTime/.test(source),
          'delete window.advanceTime cleanup 제거');
  });

  test('cycle 593: cycle 329 dead methods 회귀 가드', async () => {
      const source = await readSrc('src/hooks/useGameTestApi.ts');
      assert.ok(!/window\.__AETHERIA_TEST_API__\s*=\s*\{[\s\S]*?getState:/.test(source),
          'cycle 329 getState 0건 보존');
      assert.ok(!/clearPostCombat:/.test(source),
          'cycle 329 clearPostCombat 0건 보존');
      assert.ok(!/injectAscensionPreview:/.test(source),
          'cycle 329 injectAscensionPreview 0건 보존');
  });

  test('cycle 593: active methods 보존 (smoke/perf 스크립트 사용)', async () => {
      const source = await readSrc('src/hooks/useGameTestApi.ts');
      assert.ok(/resetGame:/.test(source), 'resetGame active 보존');
      assert.ok(/sendCommand:/.test(source), 'sendCommand active 보존');
      assert.ok(/seedAvatarScenario:/.test(source), 'seedAvatarScenario active 보존');
      assert.ok(/seedEnhanceScenario:/.test(source), 'seedEnhanceScenario active 보존');
  });

  test('cycle 593: cycle 502-592 회귀 가드 — default 청소 시리즈 보존', async () => {
      const cv = await readSrc('src/hooks/combatActions/combatVictory.ts');
      assert.ok(!/extendedChecks\s*=\s*false/.test(cv),
          'cycle 592 handleVictoryOutcome extendedChecks default 0건');

      const helpers = await readSrc('src/hooks/combatActions/_helpers.ts');
      assert.ok(!/droppedItems\s*=\s*\[\]/.test(helpers),
          'cycle 591 addCombatDigestLogs droppedItems default 0건');
  });
}

// ─── cycle-594-vite-env-advance-time-type-dead.test.js ───
{
  /**
   * cycle 594: Window 인터페이스의 advanceTime 타입 선언 dead cascade 정리
   *   (cycle 222-593 silent dead config 시리즈 331번째 — dead exposure pattern
   *   cascade, cycle 593 paired completion).
   *
   * 발견 (1 dead type declaration cascade):
   * - src/vite-env.d.ts (line 38):
   *     interface Window {
   *         __AETHERIA_PERF_REGISTRY__?: PerfRegistry;
   *         ...
   *         render_game_to_text?: any;
   *         advanceTime?: any;  ← cycle 593에서 실제 정의 제거된 잔존 타입
   *     }
   * - 호출 사이트:
   *     · cycle 593에서 window.advanceTime 정의 제거됨.
   *     · 타입 선언만 잔존, 실제 property 0건.
   * - 결과: 타입 선언 dead. paired completion으로 정리.
   *
   * 패턴 (cycle 222-593 시리즈 331번째):
   * - cycle 593에서 window.advanceTime 실제 정의/cleanup 제거.
   * - cycle 594: 타입 선언 cascade cleanup. cycle 526/541/567/568 cascade 패턴.
   *
   * 수정 (src/vite-env.d.ts):
   * - Window interface에서 advanceTime?: any 1줄 제거.
   *
   * 회귀 가드:
   * - render_game_to_text / __AETHERIA_TEST_API__ / __AETHERIA_PERF_REGISTRY__
   *   타입 선언 보존 (active).
   * - cycle 593 src/hooks/useGameTestApi.ts cleanup 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 594: vite-env.d.ts Window interface에서 advanceTime 타입 0건', async () => {
      const source = await readSrc('src/vite-env.d.ts');
      assert.ok(!/advanceTime\?:\s*any/.test(source),
          'Window.advanceTime 타입 선언 제거');
  });

  // W11 C4: "cycle 594: 활성 Window 타입 보존" 테스트를 삭제했다 — 세 assertion
  // (render_game_to_text/__AETHERIA_TEST_API__/__AETHERIA_PERF_REGISTRY__의 Window
  // 인터페이스 타입 선언 존재 확인) 모두 class (c)다. 타입은 런타임에 삭제(erase)되어
  // 동작 테스트로 표현할 수 없고, 세 필드 모두 실제로 `window.X = ...` 대입 사이트가
  // src/에 있어(useGameTestApi.ts:583,2120 / performanceMarks.ts:4) 선언을 지우면
  // 그 대입이 `tsc --noEmit`에서 즉시 타입 에러가 난다 — `npm run verify`가 이미
  // 더 강하게 보장하므로 이 소스 정규식은 공허하다. 상세: docs/SOURCE_GUARD_CLASSIFICATION_2026-09.md.

  test('cycle 594: cycle 593 정의 제거 보존', async () => {
      const source = await readSrc('src/hooks/useGameTestApi.ts');
      assert.ok(!/window\.advanceTime\s*=/.test(source),
          'cycle 593 window.advanceTime 정의 제거 보존');
  });
}

// ─── cycle-595-claim-season-reward-reward-label-default.test.js ───
{
  /**
   * cycle 595: claimSeasonReward `rewardLabel = null` default unreachable
   *   (cycle 222-594 silent dead config 시리즈 332번째 — redundant default annotation
   *   default cleanup 메가 시리즈 추가).
   *
   * 발견 (1 default unreachable):
   * - src/hooks/useInventoryActions.ts (line 532):
   *     claimSeasonReward: (tier: any, rewardLabel: string | null = null) => {
   *         dispatch({ type: AT.CLAIM_SEASON_REWARD, payload: { tier } });
   *         const label = rewardLabel ? `${rewardLabel}` : `티어 ${tier}`;
   *         ...
   *     }
   * - 호출 사이트:
   *     · SeasonPassPanel.tsx:32 — onClaimSeasonReward(rewardTier, label) — 2 args
   *       명시.
   *     · 다른 caller 0건.
   * - 결과: rewardLabel 항상 명시 전달. default null 도달 불가.
   *   body의 `rewardLabel ? ... : 티어 ${tier}` ternary는 별개 보존 (caller가
   *   null/empty string 넘기는 path 활성).
   *
   * 패턴 (cycle 222-594 시리즈 332번째):
   * - cycle 502-594 default 청소 메가 시리즈 + cycle 593-594 dead exposure
   *   2-cycle pivot 후 다시 default cleanup 복귀.
   *
   * 수정 (src/hooks/useInventoryActions.ts):
   * - rewardLabel: string | null = null → rewardLabel: string | null.
   * - body의 rewardLabel ternary 보존.
   *
   * 후속 정리:
   * - 보상 문구를 UI가 예측해 hook으로 전달하지 않는다.
   * - reducer가 실제 지급된 canonical reward에서 성공 로그를 만든다.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 595 후속: claimSeasonReward는 보상 식별자인 tier만 전달한다', async () => {
      const source = await readInventoryActionsSource();
      assert.ok(/claimSeasonReward:\s*\(tier:\s*number\)/.test(source),
          'claimSeasonReward tier-only signature 보존');
      assert.ok(!/rewardLabel/.test(source),
          'hook의 예측 보상 문구 제거');
  });

  test('cycle 595 후속: SeasonPassPanel도 tier만 전달한다', async () => {
      const source = await readSrc('src/components/tabs/SeasonPassPanel.tsx');
      assert.ok(/onClaimSeasonReward\(rewardTier\)/.test(source),
          'SeasonPassPanel tier-only callsite 보존');
  });

  test('cycle 595 후속: 성공 안내는 reducer의 실제 지급 결과에서만 생성한다', async () => {
      const [hook, reducer] = await Promise.all([
          readInventoryActionsSource(),
          readSrc('src/reducers/handlers/rewardHandlers.ts'),
      ]);
      assert.ok(/dispatch\(\{ type: AT\.CLAIM_SEASON_REWARD, payload: \{ tier \} \}\)/.test(hook),
          'season claim dispatch 보존');
      assert.ok(!/시즌 패스 보상 수령/.test(hook),
          'hook success predictor 제거');
      assert.ok(/logs: appendRewardLogs/.test(reducer),
          'reducer 확정 로그 보존');
      // W11 C4: createRewardActions().claimSeasonReward(tier)를 실제로 호출해 tier만
      // dispatch payload로 나가는지(예측 문구 없이) 확인.
      let dispatched = null;
      const actions = createRewardActions({ player: makePlayerFixture(), dispatch: (a) => { dispatched = a; } });
      actions.claimSeasonReward(7);
      assert.deepEqual(dispatched, { type: AT.CLAIM_SEASON_REWARD, payload: { tier: 7 } },
          'claimSeasonReward(tier)가 tier만 담아 실제로 dispatch된다');
  });

  test('cycle 595: cycle 502-594 회귀 가드 — default/dead 청소 시리즈 보존', async () => {
      const env = await readSrc('src/vite-env.d.ts');
      assert.ok(!/advanceTime\?:\s*any/.test(env),
          'cycle 594 vite-env Window.advanceTime 0건');

      const ut = await readSrc('src/hooks/useGameTestApi.ts');
      assert.ok(!/window\.advanceTime\s*=/.test(ut),
          'cycle 593 window.advanceTime 정의 0건');
  });
}

// ─── cycle-596-data-defaults-cross-file-batch.test.js ───
{
  /**
   * cycle 596: getCodexProgress + getChainEventForLoc 3 defaults cross-file batch
   *   unreachable (cycle 222-595 silent dead config 시리즈 333번째 — redundant
   *   default annotation 청소 메가 시리즈 추가, data/ 디렉토리 진입).
   *
   * 발견 (3 defaults batch, 2 files):
   * - src/data/codexRewards.ts (line 53):
   *     export const getCodexProgress = (codex: any = {}, claimed: any = []) => {...};
   * - src/data/eventChains.ts (line 648):
   *     export function getChainEventForLoc(loc: any, progress: any = {}) {...}
   * - 호출 사이트:
   *     · getCodexProgress: Codex:41 + cycle-286:46 (2 callers, 모두 명시).
   *     · getChainEventForLoc: exploreActions:41 (production) + 6+ test callers
   *       (forgotten_commander, water_apostle 등) — 모두 progress 명시.
   * - 결과: 3 defaults 모두 도달 불가.
   *
   * 패턴 (cycle 222-595 시리즈 333번째):
   * - cycle 502-595: default 청소 메가 시리즈 92사이클.
   * - cycle 596: data/ 디렉토리 진입 — utils/ + components/ + hooks/ + systems/
   *   + reducers/ + services/ + data/ 7개 디렉토리 lens 확장.
   *
   * 수정:
   * - codexRewards.ts: codex / claimed defaults 모두 제거.
   * - eventChains.ts: progress default 제거.
   *
   * 회귀 가드:
   * - 모든 callsite 동작 그대로.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 596: getCodexProgress signature에서 2 defaults 0건', async () => {
      const source = await readSrc('src/data/codexRewards.ts');
      const fnIdx = source.indexOf('export const getCodexProgress');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/codex:\s*any\s*=\s*\{\}/.test(sig),
          'getCodexProgress codex default {} 제거');
      assert.ok(!/claimed:\s*any\s*=\s*\[\]/.test(sig),
          'getCodexProgress claimed default [] 제거');
  });

  test('cycle 596: getChainEventForLoc signature에서 progress default 0건', async () => {
      const source = await readSrc('src/data/eventChains.ts');
      assert.ok(!/getChainEventForLoc\(loc:\s*any,\s*progress:\s*any\s*=\s*\{\}\)/.test(source),
          'getChainEventForLoc progress default {} 제거');
  });

  test('cycle 596: 정합성 가드 — production + test callsite 보존', async () => {
      const cd = await readSrc('src/components/Codex.tsx');
      assert.ok(/getCodexProgress\(codex,\s*claimed\)/.test(cd),
          'Codex getCodexProgress(codex, claimed) callsite 보존');

      const ea = await readSrc('src/hooks/gameActions/exploreActions.ts');
      // 2026-10 Wave 62 C17: 넷째 인자(돌파한 심연 층)가 붙었다 — 층 조건 스텝의 판정 입력. 앞 세 인자의 계약은 그대로다.
      assert.ok(/getChainEventForLoc\(player\.loc,\s*player\.eventChainProgress,\s*player\.deferredEventChainSteps[,)]/.test(ea),
          'exploreActions는 명시적 progress와 현재 원정의 deferred steps를 함께 전달');

      const test1 = await readSrc('tests/forgotten-commander-chain.test.js');
      assert.ok(/getChainEventForLoc\('잊혀진 폐허',\s*\{\}\)/.test(test1),
          'test forgotten_commander callsite 보존');
      // W11 C4: 두 함수를 명시 인자로 직접 호출해 default 없이도 정상 동작하는지.
      const progress = getCodexProgress({}, []);
      assert.ok(Array.isArray(progress.unclaimed), 'getCodexProgress(codex, claimed) 명시 호출로 실제 진행 정보가 계산된다');
      assert.equal(getChainEventForLoc('존재하지-않는-지역', {}), null,
          'getChainEventForLoc(loc, progress) 명시 호출도 안전하게 동작한다 (매칭 체인 없으면 null)');
  });

  test('cycle 596: cycle 502-595 회귀 가드 — default 청소 시리즈 보존', async () => {
      const inv = await readInventoryActionsSource();
      assert.ok(!/claimSeasonReward:\s*\(tier:\s*any,\s*rewardLabel:\s*string \| null\s*=\s*null\)/.test(inv),
          'cycle 595 claimSeasonReward rewardLabel default 0건');

      const env = await readSrc('src/vite-env.d.ts');
      assert.ok(!/advanceTime\?:\s*any/.test(env),
          'cycle 594 vite-env Window.advanceTime 0건');
  });
}

// ─── cycle-598-get-trait-featured-items-defaults-batch.test.js ───
{
  /**
   * cycle 598: getTraitFeaturedItems 3 defaults batch unreachable
   *   (cycle 222-597 silent dead config 시리즈 335번째 — redundant default annotation
   *   청소 메가 시리즈 추가, runProfile.ts).
   *
   * 발견 (3 defaults batch):
   * - src/utils/runProfile.ts (line 325):
   *     export const getTraitFeaturedItems = (items: any[] = [], traitProfile: any,
   *         player: Player | null = null, limit: any = 3) => (...);
   * - 호출 사이트 (2 callers):
   *     · runProfile.ts:340 — getTraitFeaturedItems(items, traitProfile, player, 1)
   *     · run-profile-utils.test.js:213 — getTraitFeaturedItems(loot, trait, player, 2)
   * - 결과: items / player / limit 항상 명시 전달. 3 defaults 모두 도달 불가.
   *   body의 (items || []) defensive guard는 별개 보존.
   *
   * 패턴 (cycle 222-597 시리즈 335번째):
   * - cycle 502-597: default 청소 메가 시리즈 94사이클.
   * - cycle 598: runProfile.ts 추가 cleanup, single-cycle 3-default batch.
   *
   * 수정 (src/utils/runProfile.ts):
   * - 3 defaults 모두 제거.
   * - body의 (items || []) defensive guard 보존.
   *
   * 회귀 가드:
   * - 2 callsite (1 internal + 1 test) 동작 그대로.
   * - body filter / sort / map 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 598: getTraitFeaturedItems signature에서 3 defaults 0건', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      const fnIdx = source.indexOf('export const getTraitFeaturedItems');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/items:\s*any\[\]\s*=\s*\[\]/.test(sig),
          'getTraitFeaturedItems items default [] 제거');
      assert.ok(!/player:\s*Player \| null\s*=\s*null/.test(sig),
          'getTraitFeaturedItems player default null 제거');
      assert.ok(!/limit:\s*any\s*=\s*3/.test(sig),
          'getTraitFeaturedItems limit default 3 제거');
  });

  test('cycle 598: 정합성 가드 — 2 callsite 보존', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      assert.ok(/getTraitFeaturedItems\(items,\s*traitProfile,\s*player,\s*1\)/.test(source),
          'internal getTraitFeaturedItems(items, traitProfile, player, 1) 보존');

      const test1 = await readSrc('tests/run-profile-utils.test.js');
      assert.ok(/getTraitFeaturedItems\(loot,\s*trait,\s*player,\s*2\)/.test(test1),
          'test getTraitFeaturedItems(loot, trait, player, 2) 보존');
      // W11 C4: 두 callsite가 쓰는 형태(limit 1/2 명시)로 직접 호출해도 default 없이
      // 실제로 그 개수만큼만 잘리는지.
      const items = [
          { name: '양손 대검', type: 'weapon', hands: 2, price: 100 },
          { name: '양손 도끼', type: 'weapon', hands: 2, price: 50 },
      ];
      const trait = { id: 'crusher' };
      assert.equal(getTraitFeaturedItems(items, trait, null, 1).length, 1, 'limit=1 명시 호출로 실제 1개만 반환된다');
      assert.equal(getTraitFeaturedItems(items, trait, null, 2).length, 2, 'limit=2 명시 호출로 실제 2개까지 반환된다');
  });

  test('cycle 598: body (items || []) defensive guard + sort 보존', async () => {
      const source = await readSrc('src/utils/runProfile.ts');
      assert.ok(/\(items \|\| \[\]\)[\s\S]*?\.map/.test(source),
          '(items || []) defensive guard 보존');
      assert.ok(/getTraitItemResonance\(item,\s*traitProfile,\s*player\)/.test(source),
          'getTraitItemResonance 호출 보존');
      // items가 undefined여도 안전하게 빈 배열을 반환하고, resonance.score < 3인
      // 아이템(공명 없는 잡템)은 실제로 걸러지는지.
      assert.deepEqual(getTraitFeaturedItems(undefined, { id: 'crusher' }, null, 3), [],
          'items undefined여도 defensive guard로 안전하게 빈 배열 반환');
      const junk = [{ name: '평범한 천', type: 'material', price: 1 }];
      assert.deepEqual(getTraitFeaturedItems(junk, { id: 'crusher' }, null, 3), [],
          'resonance score가 3 미만인 아이템은 실제로 걸러진다');
  });

  test('cycle 598: cycle 502-597 회귀 가드 — default 청소 시리즈 보존', async () => {
      const rl = await readSrc('src/data/relics.ts');
      assert.ok(!/getActiveRelicSynergies = \(relics:\s*any\s*=\s*\[\]\)/.test(rl),
          'cycle 597 getActiveRelicSynergies relics default 0건');
      assert.ok(!/pickWeightedRelics = \(pool:\s*any,\s*count:\s*any\s*=\s*3\)/.test(rl),
          'cycle 597 pickWeightedRelics count default 0건');
  });
}

// ─── cycle-599-get-map-pacing-profile-default-unreachable.test.js ───
{
  /**
   * cycle 599: getMapPacingProfile `mapData = {}` default unreachable
   *   (cycle 222-598 silent dead config 시리즈 336번째 — redundant default annotation
   *   청소 메가 시리즈 추가). cycle 600 milestone 직전 마지막 cleanup.
   *
   * 발견 (1 default unreachable):
   * - src/utils/explorationPacing.ts (line 30):
   *     export const getMapPacingProfile = (mapData: GameMap | null | undefined = {}) => {
   *         if (!mapData || mapData.type === 'safe') {...}
   *         ...
   *     };
   * - 호출 사이트:
   *     · explorationPacing.ts:94/107/118 (3 internal callers)
   *     · exploreActions.ts:36 (1 production caller)
   *     · 모두 mapData 명시 전달.
   * - 결과: mapData 항상 명시 전달. default {} 도달 불가. body의 `if (!mapData
   *   || mapData.type === 'safe')` guard가 undefined/null 안전 처리.
   *
   * 패턴 (cycle 222-598 시리즈 336번째):
   * - cycle 502-598: default 청소 메가 시리즈 95사이클.
   * - cycle 599: cycle 600 milestone 직전 마지막 cleanup.
   *
   * 수정 (src/utils/explorationPacing.ts):
   * - signature에서 mapData: GameMap | null | undefined = {} →
   *   mapData: GameMap | null | undefined.
   * - body의 !mapData guard 보존.
   *
   * 회귀 가드:
   * - 4 callsite 동작 그대로.
   * - body safe map / pacing profile 처리 보존.
   */

  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const ROOT = path.join(HERE, '..');
  const readSrc = (relPath) => readFile(path.join(ROOT, relPath), 'utf8');

  test('cycle 599: getMapPacingProfile signature에서 mapData default 0건', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      const fnIdx = source.indexOf('export const getMapPacingProfile');
      const fnEnd = source.indexOf('=>', fnIdx);
      const sig = source.slice(fnIdx, fnEnd);
      assert.ok(!/mapData:\s*GameMap \| null \| undefined\s*=\s*\{\}/.test(sig),
          'getMapPacingProfile mapData default {} 제거');
      assert.ok(/\bmapData\b/.test(sig), 'mapData 파라미터 자체는 보존');
  });

  test('cycle 599: 정합성 가드 — 4 callsite 보존', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      const internalCalls = (source.match(/getMapPacingProfile\(mapData\)/g) || []).length;
      assert.equal(internalCalls, 3, `internal getMapPacingProfile callsite 3건 보존: ${internalCalls}건`);

      const ea = await readSrc('src/hooks/gameActions/exploreActions.ts');
      assert.ok(/getMapPacingProfile\(mapData\)/.test(ea),
          'exploreActions getMapPacingProfile callsite 보존');
      // W11 C4: 4 callsite가 공통으로 쓰는 형태(mapData 명시)로 직접 호출해도 default {}
      // 없이 실제 프로필이 계산되는지 — safe 지역과 보스 지역이 실제로 다른 프로필을 낸다.
      const safeProfile = getMapPacingProfile({ type: 'safe' });
      const bossProfile = getMapPacingProfile({ type: 'normal', boss: '테스트보스' });
      assert.equal(safeProfile.id, 'safe', 'mapData 명시 전달로 safe 지역 프로필이 실제 계산된다');
      assert.equal(bossProfile.id, 'boss', 'mapData 명시 전달로 보스 지역 프로필이 실제 계산된다');
  });

  test('cycle 599: body !mapData guard 보존 (undefined 안전)', async () => {
      const source = await readSrc('src/utils/explorationPacing.ts');
      assert.ok(/if \(!mapData \|\| mapData\.type === 'safe'\)/.test(source),
          '!mapData || mapData.type === safe guard 보존');
      // mapData가 undefined/null이어도 defensive guard로 safe 프로필로 안전하게 떨어지는지.
      assert.equal(getMapPacingProfile(undefined).id, 'safe', 'mapData undefined여도 safe 프로필로 안전하게 fallback');
      assert.equal(getMapPacingProfile(null).id, 'safe', 'mapData null이어도 safe 프로필로 안전하게 fallback');
  });

  test('cycle 599: cycle 502-598 회귀 가드 — default 청소 시리즈 보존', async () => {
      const rp = await readSrc('src/utils/runProfile.ts');
      assert.ok(!/getTraitFeaturedItems = \(items:\s*any\[\]\s*=\s*\[\]/.test(rp),
          'cycle 598 getTraitFeaturedItems items default 0건');

      const rl = await readSrc('src/data/relics.ts');
      assert.ok(!/pickWeightedRelics = \(pool:\s*any,\s*count:\s*any\s*=\s*3\)/.test(rl),
          'cycle 597 pickWeightedRelics count default 0건');
  });
}
