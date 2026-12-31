import { useState } from 'react';
import { motion as Motion } from 'framer-motion';
import { buildCombatView, type CombatSignalTone } from '../../utils/combatView';
import CombatSkillTray from '../combat/CombatSkillTray';
import CombatVitalsStrip, { type VitalsFloatAmount } from '../combat/CombatVitalsStrip';
import ActionButton, { type ActionButtonVariant } from '../ui/ActionButton';
import Chip, { type ChipTone } from '../ui/Chip';
import PixelIcon from '../ui/PixelIcon';
import { useTimedGuardControl } from '../combat/timedGuardContext';
import { DUEL_TEXT } from '../../data/duelText';
import { MSG } from '../../data/messages.js';
import { COMPANION_TEXT } from '../../data/companions.js';
import type { PixelIconName } from '../ui/pixelIconMaps';
import type { EnemyDotId, FullStats, Item, Player, Monster, StatusId } from '../../types/index.js';
import type { GameActions } from '../../hooks/actionDeps';

// 감사 A11Y-06: 전투 행동 영역의 화면 낭독기 제목(눈에 보이는 배치는 그대로).
const COMBAT_ACTIONS_HEADING_ID = 'combat-actions-heading';

/**
 * CombatPanel이 실제로 호출하는 액션만 좁혀 받는다 (공격 / 기술 / 아이템 / 기술 칸).
 * 2026-10 감사 CL-03: 이름 없는 순환 단추(`cycleSkill`) 대신 기술 칸이 `selectSkill`로 고르고 곧바로 쓴다 —
 * `cycleSkill`은 명령 처리기(QA 테스트 API)에만 남는다.
 */
type CombatPanelActions = Pick<GameActions, 'combat' | 'combatUseItem' | 'useItem' | 'selectSkill' | 'getSelectedSkill'>;

// cycle 485: 컴팩트/조밀 모드 props 인터페이스 제거 — cycle 457이 callsite 명시
//   false 제거 후 caller 0건. cascade로 14 ternary + 1 const + 1 conditional UI
//   블록 일괄 정리. cycle 471-482 cascade 패턴 + cycle 457 paired completion.
interface CombatPanelProps {
    player: Player;
    actions?: CombatPanelActions;
    enemy?: Monster | null;
    stats?: FullStats | null;
    isAiThinking?: boolean;
    mobile?: boolean;
    /** App의 `useDamageFlash` 상태 — 내 생명 · 기력 막대가 맞은 순간 번쩍인다(2026-10 감사 VD-02 · GF-05). */
    damageFlash?: boolean;
    healFlash?: boolean;
    damageAmount?: VitalsFloatAmount;
}

type CombatActionKey = 'attack' | 'skill' | 'guard' | 'item' | 'escape' | 'reach';

interface CombatActionButton {
  key: CombatActionKey;
  label: string;
  mobileLabel: string;
  icon: PixelIconName;
  /** 공격만 금빛 주 행동(화면당 하나), 기술 · 아이템은 보조, 도주는 낮은 위험(ghost). 돌의 색은 `data-combat-action`으로 CSS가 정한다. */
  variant: ActionButtonVariant;
  className: string;
}

// cycle 416: tag / detail 출력 dead 정리 — render는 icon/key/variant/className/
//   mobileLabel/label만 read.
const ACTION_BUTTONS: CombatActionButton[] = [
  {
    key: 'attack',
    label: MSG.COMBAT_ACTION_ATTACK,
    mobileLabel: MSG.COMBAT_ACTION_ATTACK,
    icon: 'sword',
    variant: 'primary',
    className: 'ae-combat-action-attack',
  },
  {
    key: 'skill',
    label: MSG.COMBAT_ACTION_SKILL,
    mobileLabel: MSG.COMBAT_ACTION_SKILL,
    icon: 'bolt',
    variant: 'glass',
    className: 'ae-combat-action-skill',
  },
  {
    key: 'item',
    label: MSG.COMBAT_ACTION_ITEM,
    mobileLabel: MSG.COMBAT_ACTION_ITEM,
    icon: 'flask',
    variant: 'glass',
    className: 'ae-combat-action-item',
  },
  {
    key: 'escape',
    label: MSG.COMBAT_ACTION_ESCAPE,
    mobileLabel: MSG.COMBAT_ACTION_ESCAPE,
    icon: 'escape',
    variant: 'ghost',
    className: 'ae-combat-action-escape',
  },
];

/**
 * 숲 조각 싸움(`enemy.slice`)의 큰 단추 넷 — 도주 자리에 막기가 서고, 도주는 구석의 작은 단추다(FOREST_SLICE_SPEC §7). 나머지 셋은 위와 같다.
 */
const SLICE_ACTION_BUTTONS: CombatActionButton[] = [
  ...ACTION_BUTTONS.filter((action) => action.key === 'attack' || action.key === 'skill'),
  {
    key: 'guard',
    label: MSG.SLICE_ACTION_GUARD,
    mobileLabel: MSG.SLICE_ACTION_GUARD,
    icon: 'shield',
    variant: 'glass',
    className: 'ae-combat-action-guard',
  },
  ...ACTION_BUTTONS.filter((action) => action.key === 'item').map((action) => ({ ...action, label: MSG.SLICE_ACTION_ITEM, mobileLabel: MSG.SLICE_ACTION_ITEM })),
];

/** 신호 칩(행동 조합 · 연속 공격)의 의미 → 칩 색. */
const SIGNAL_TONE: Record<CombatSignalTone, ChipTone> = { ready: 'gold', building: 'neutral' };

/** 소모품 종류 → 이름 글자색(토큰). 바탕은 모두 같은 돌 조각이다. */
const CONSUMABLE_TONE: Record<string, string> = {
  hp: 'text-ae-life',
  mp: 'text-ae-will',
  cure: 'text-ae-good',
  buff: 'text-ae-exp',
};

/** 적에게 걸린 약화(기절 · 저주 · 실명 · 공포 · 지속 피해) — 남은 턴과 함께. 라벨은 MSG 상태 이상 표다. */
const getEnemyDebuffs = (enemy: Monster): string[] => {
  const debuffs: string[] = [];
  const timed: Array<[StatusId, number | undefined]> = [
    ['stun', enemy.stunnedTurns], // 기절
    ['curse', enemy.cursedTurns], // 저주
    ['blind', enemy.blindTurns], // 실명
    ['fear', enemy.fearTurns], // 공포
  ];
  for (const [status, turns] of timed) {
    if ((turns || 0) > 0) debuffs.push(MSG.ENEMY_DOT_CHIP_TURNS(MSG.STATUS_LABELS[status], turns as number));
  }
  // 2026-09 Wave 6 X2: MSG.DOT_LABELS(공유 테이블) — dots는 poison/burn/bleed만 담는다(독/화상/출혈).
  const dots: string[] = Array.isArray(enemy?.dots) ? enemy.dots : [];
  for (const dot of dots) {
    const label = MSG.DOT_LABELS[dot as StatusId];
    // 2026-10 Wave 55: 지속 턴이 있는 지속 피해(출혈베기 · 영혼 소환 "3턴간")는 남은 턴을 함께 보인다.
    const dotTurns = enemy?.dotTurns?.[dot as EnemyDotId];
    if (label) debuffs.push(dotTurns ? MSG.ENEMY_DOT_CHIP_TURNS(label, dotTurns) : label);
  }
  return debuffs;
};

// cycle 575: enemy / stats / mobile 3 defaults batch 제거 — 1 production caller
//   (ControlPanel) 6 props 모두 명시 전달이라 도달 불가.
/**
 * 전투 조작판 — 한 장의 돌판(2026-12-28 고도화 L2, index.css `w5:stone`) 안에 내 생명(적의 가장 센 한 방 구간) · 기력 → 신호 칩(조합 · 규칙 · 약화 · 전설 각인) →
 * 행동 2 × 2(공격 = 금빛 주 행동) → 기술 칸 → 보스 카드 순서다(판단 요약 세 칸은 2026-11 A4가 지웠다 — 적의 다음 행동은 적 무대가 보인다). 넓은 칸(데스크톱 가운데 열)에서는
 * 행동이 한 줄 독(dock)으로 늘어선다(index.css `w3:combat`의 컨테이너 쿼리).
 */
const CombatPanel = ({ player, actions, enemy, stats, isAiThinking, mobile, damageFlash, healFlash, damageAmount = null }: CombatPanelProps) => {
  const [itemsOpen, setItemsOpen] = useState(false);
  const timedGuard = useTimedGuardControl();
  // 통합 수용 9차(원장 §184): 짧은 화면의 보스 카드 펼침은 그 적과의 전투 동안만이다 — 다음 적은 다시 접힌 채 시작한다.
  const [bossCardsOpenFor, setBossCardsOpenFor] = useState<string | null>(null);
  const bossCardsKey = enemy?.isBoss ? `${enemy.baseName ?? enemy.name}:${enemy.maxHp}` : null;
  const bossCardsOpen = bossCardsKey !== null && bossCardsOpenFor === bossCardsKey;
  const selectedSkill = actions?.getSelectedSkill ? actions.getSelectedSkill() : null;
  const skillCooldown = selectedSkill ? player.skillLoadout?.cooldowns?.[selectedSkill.name ?? ''] || 0 : 0;
  // 전투 파생 데이터(전술 프로파일·텔레그래프·콤보·전투 예보) — 계산은 buildCombatView로 분리, 여기서는 렌더링만 한다.
  const combatView = buildCombatView({ player, enemy, stats, selectedSkill, skillCooldown, mobile });
  const {
    tacticalProfile,
    signatureDropCandidates,
    primarySignatureDrop,
    mobileCombatSignals,
    threat,
    skillReadiness,
    skillTray,
    combatConsumables,
    chapterRuleChip,
    slice,
  } = combatView;
  const enemyDebuffs = enemy ? getEnemyDebuffs(enemy) : [];
  const hasSignals = mobileCombatSignals.length > 0 || enemyDebuffs.length > 0 || Boolean(primarySignatureDrop) || Boolean(chapterRuleChip)
    || Boolean(slice && (slice.staggerMult !== null || slice.blessings.length > 0));

  const handleAction = (key: CombatActionKey) => {
    if (key === 'item') {
      setItemsOpen((open) => !open);
      return;
    }
    // 맞춰 막기 — 고리가 뜨는 차례면 닫힐 때까지 기다렸다가 막는다(`useTimedGuard`)
    if (key === 'guard' && timedGuard) {
      timedGuard.begin();
      return;
    }
    actions?.combat(key);
  };

  const handleConsumableUse = (item: Item) => {
    if (actions?.combatUseItem) {
      actions.combatUseItem(item);
      return;
    }
    actions?.useItem?.(item);
  };

  const vitals = (
    <CombatVitalsStrip
      hp={Math.max(0, player.hp || 0)}
      maxHp={Math.max(1, stats?.maxHp || player.maxHp || 1)}
      mp={Math.max(0, player.mp || 0)}
      maxMp={Math.max(1, stats?.maxMp || player.maxMp || 1)}
      damageFlash={damageFlash}
      healFlash={healFlash}
      damageAmount={damageAmount}
      threat={threat}
    />
  );

  return (
    <>
    <h2 id={COMBAT_ACTIONS_HEADING_ID} className="sr-only">{MSG.A11Y_COMBAT_ACTIONS_HEADING}</h2>
    <Motion.div
      role="region"
      aria-labelledby={COMBAT_ACTIONS_HEADING_ID}
      initial={false}
      animate={{ opacity: 1, y: 0 }}
      data-testid="combat-focus-panel"
      className={`ae-combat-deck ae-stone-slab relative z-10 w-full space-y-2.5 ${mobile ? '' : 'mt-2.5'}`}
    >
      {slice ? (
        <div className={`ae-slice-top${slice.reach ? ' has-reach' : ''}`}>
          {vitals}
          {/* 손 내밀기 — 때가 되면 이름 자리에 받아들일 확률이 선다. 때가 아닐 때 누르면 그 몬스터의 버릇 한 줄이 뜨고 차례는 지나가지 않는다 */}
          {slice.reach && (
            <ActionButton
              variant="glass"
              data-testid="combat-action-reach"
              data-combat-action="reach"
              data-reach-open={slice.reach.open ? 'true' : 'false'}
              aria-label={COMPANION_TEXT.ACTION_ARIA(slice.reach.name, slice.reach.open ? slice.reach.chance : null)}
              disabled={isAiThinking}
              onClick={() => handleAction('reach')}
              className="ae-combat-action ae-stone-key ae-slice-escape ae-slice-reach"
              icon={<PixelIcon name="hand" />}
              label={<span className="font-readable tabular-nums">{slice.reach.open ? COMPANION_TEXT.CHANCE(slice.reach.chance) : COMPANION_TEXT.ACTION}</span>}
            />
          )}
          <ActionButton
            variant="ghost"
            data-testid="combat-action-escape"
            data-combat-action="escape"
            disabled={isAiThinking}
            onClick={() => handleAction('escape')}
            className="ae-combat-action ae-stone-key ae-slice-escape"
            icon={<PixelIcon name="escape" />}
            label={<span className="font-readable">{enemy?.duelJob ? DUEL_TEXT.LEAVE : MSG.COMBAT_ACTION_ESCAPE}</span>}
          />
        </div>
      ) : vitals}

      {/* 행동 조합 · 연속 공격 · 장 보스 규칙 · 적 약화(cycle 113) · 전설 각인(도감에 오른 것만 — Wave 103)이 한 줄에 칩으로 이어진다.
          적의 위협(가장 센 한 방)은 문장 칩이 아니라 위의 내 생명 막대가 보인다(2026-12 화면 다듬기 묶음 D). */}
      {hasSignals && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label={MSG.COMBAT_SIGNALS_ARIA} role="group">
          {mobileCombatSignals.map((signal) => {
            if (!signal) return null;
            return (
              <Chip
                key={signal.key}
                data-testid={`combat-signal-${signal.key}`}
                tone={SIGNAL_TONE[signal.tone]}
                icon={<PixelIcon name="flame" />}
                className="ae-stone-tag ae-combat-signal"
              >
                {signal.text}
              </Chip>
            );
          })}
          {slice && slice.staggerMult !== null && (
            <Chip data-testid="combat-stagger-chip" tone="gold" icon={<PixelIcon name="shield" />} className="ae-stone-tag ae-combat-signal">
              {MSG.SLICE_STAGGER_READY(slice.staggerMult)}
            </Chip>
          )}
          {slice && slice.blessings.length > 0 && (
            <Chip
              data-testid="combat-blessings-chip"
              tone="ether"
              icon={<PixelIcon name="pillar" />}
              className="ae-stone-tag ae-combat-signal"
              aria-label={MSG.SLICE_BLESSINGS_ARIA(slice.blessings)}
            >
              {slice.blessings.join(' · ')}
            </Chip>
          )}
          {chapterRuleChip && (
            <Chip
              data-testid="combat-chapter-rule-chip"
              tone="threat"
              icon={<PixelIcon name="scroll" />}
              className="ae-stone-tag ae-combat-signal"
            >
              {chapterRuleChip}
            </Chip>
          )}
          {enemyDebuffs.length > 0 && (
            <Chip
              data-testid="combat-enemy-debuff-chip"
              data-enemy-debuff-count={enemyDebuffs.length}
              tone="good"
              icon={<PixelIcon name="hinder" />}
              className="ae-stone-tag ae-combat-signal"
              aria-label={MSG.ENEMY_DEBUFF_ARIA(enemyDebuffs.join(', '))}
            >
              <span className="text-ae-ink-2">{MSG.ENEMY_DEBUFF_LABEL}</span>
              <span>{enemyDebuffs[0]}{enemyDebuffs.length > 1 ? ` +${enemyDebuffs.length - 1}` : ''}</span>
            </Chip>
          )}
          {primarySignatureDrop && (
            <span
              data-testid="combat-signature-drop-hint"
              className="ae-chip ae-stone-tag ae-combat-signal ae-combat-signature-hint"
            >
              <PixelIcon name="star" className="shrink-0" />
              <span>{MSG.COMBAT_SIGNATURE_HINT_LABEL}</span>
              <span className="font-semibold text-ae-ink">
                {primarySignatureDrop.name}
                {signatureDropCandidates.length > 1 ? ` ${MSG.COMBAT_SIGNATURE_HINT_MORE(signatureDropCandidates.length - 1)}` : ''}
              </span>
            </span>
          )}
        </div>
      )}

      <div className="ae-combat-actions grid grid-cols-2 gap-2">
        {(slice ? SLICE_ACTION_BUTTONS : ACTION_BUTTONS).map((action) => {
          const isDisabled = isAiThinking
            || (action.key === 'skill' && !skillReadiness.canUse)
            || (action.key === 'item' && combatConsumables.length === 0);
          const actionLabel = action.key === 'skill'
            ? skillReadiness.buttonLabel
            : action.key === 'escape' && enemy?.duelJob ? DUEL_TEXT.LEAVE : action.mobileLabel || action.label;
          // 2026-12 컨셉 D: '기술' 단추는 누르면 쓰는 기술(고른 기술)의 이름을 아래 줄에 보인다 — 칸과 단추가 같은 기술을 가리킨다.
          const actionSublabel = action.key === 'skill' && selectedSkill?.name ? selectedSkill.name : undefined;
          // 숲 조각: '막기'는 이번에 받을 피해가 얼마가 되는지를 아래 줄에 보인다(엔진의 고정 굴림 값).
          const guardPreview = action.key === 'guard' ? slice?.guard ?? null : null;

          return (
            <ActionButton
              key={action.key}
              variant={action.variant}
              data-testid={`combat-action-${action.key}`}
              data-combat-action={action.key}
              aria-expanded={action.key === 'item' ? itemsOpen : undefined}
              aria-describedby={action.key === 'skill' && selectedSkill ? 'combat-skill-readiness' : undefined}
              aria-label={guardPreview?.aria ? `${actionLabel} · ${guardPreview.aria}` : undefined}
              title={action.key === 'skill' && !skillReadiness.canUse ? skillReadiness.buttonLabel : undefined}
              disabled={isDisabled}
              onClick={() => handleAction(action.key)}
              className={`ae-combat-action ae-stone-key min-w-0 justify-start ${action.className}`}
              icon={(
                <span className="aether-combat-action-icon ae-combat-action-icon">
                  <PixelIcon name={action.icon} scale={2} />
                </span>
              )}
              label={<span className="ae-combat-action-label min-w-0 text-left font-readable">{actionLabel}</span>}
              sublabel={actionSublabel ? (
                <span data-testid="combat-action-skill-name" className="ae-combat-action-sublabel block min-w-0 text-left font-readable">{actionSublabel}</span>
              ) : guardPreview?.text ? (
                <span data-testid="combat-guard-preview" className="ae-combat-action-sublabel block min-w-0 text-left font-readable tabular-nums">{guardPreview.text}</span>
              ) : undefined}
            />
          );
        })}
      </div>

      {combatConsumables.length > 0 && (!mobile || itemsOpen) && (
        <div className="space-y-1.5">
          <div className="ae-eyebrow px-1 font-readable">{MSG.COMBAT_CONSUMABLES_HEADING}</div>
          <div className={`grid gap-1.5 ${mobile ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {combatConsumables.map((item) => (
              <Motion.button
                key={`${item.type}:${item.name}`}
                type="button"
                data-testid={`combat-consumable-${item.id}`}
                whileTap={{ scale: 0.97 }}
                disabled={isAiThinking}
                onClick={() => handleConsumableUse(item)}
                className="ae-stone-tablet ae-combat-consumable min-h-11 px-2.5 py-1.5 text-left disabled:opacity-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className={`aether-type-body font-readable font-bold ${CONSUMABLE_TONE[item.type ?? ''] || 'text-ae-ink'}`}>{item.name}</span>
                  {item.count > 1 && (
                    <span className="aether-type-label shrink-0 font-bold tabular-nums text-ae-ink">
                      x{item.count}
                    </span>
                  )}
                </div>
                <div className="aether-type-meta mt-0.5 tabular-nums text-ae-ink-2">
                  {item.label}
                </div>
              </Motion.button>
            ))}
          </div>
        </div>
      )}

      <CombatSkillTray entries={skillTray} actions={actions} isAiThinking={isAiThinking} />

      {/* 2026-10 감사 검토: 보스 기믹 · 공략 요령 카드는 행동 단추 · 기술 칸 아래다 — 위에 두면 375 × 667 보스전에서 '도주'와
          기술 칸이 첫 화면 밖으로 밀렸다(행동은 매 차례, 카드는 처음 한 번 읽는다). 보스의 가장 센 한 방은 맨 위 내 생명 막대가 보인다.
          cycle 269: tacticalProfile.signature(보스 mechanic) / counterHint(대응). */}
      {/* 휴대폰에서는 두 카드를 한 줄 단추로 접는다 — 접힌 줄이 기믹 문장을 보이고, 누르면 그 전투 동안 펼친다(원장 §184의 접기를
          모든 휴대폰 높이로 넓혔다). 데스크톱은 단추 없이 언제나 펼친다(index.css `.ae-combat-boss-toggle`). */}
      {enemy?.isBoss && (tacticalProfile?.signature || tacticalProfile?.counterHint) && (
        <div className="ae-combat-boss-block" data-open={bossCardsOpen ? 'true' : 'false'}>
        <button
          type="button"
          data-testid="combat-boss-cards-toggle"
          aria-expanded={bossCardsOpen}
          aria-controls="combat-boss-cards"
          onClick={() => setBossCardsOpenFor(bossCardsOpen ? null : bossCardsKey)}
          className="ae-combat-boss-toggle ae-stone-socket min-h-11 w-full items-center justify-between gap-2 px-2.5 py-1 text-left font-readable"
        >
          {/* 접힌 줄도 기믹 문장을 보인다 — 제목만 있던 줄은 눌러 보기 전까지 아무것도 말하지 않았다. */}
          <span className="aether-type-label min-w-0 text-ae-ink-2">
            <span className="font-bold text-ae-threat">{tacticalProfile?.signature ? MSG.COMBAT_BOSS_SIGNATURE_LABEL : MSG.COMBAT_BOSS_CLUE_LABEL}</span>
            {!bossCardsOpen && tacticalProfile?.signature && <span className="ml-1.5">{tacticalProfile.signature}</span>}
          </span>
          <span className="aether-type-label inline-flex shrink-0 items-center gap-1 text-ae-ink-3">
            {bossCardsOpen ? MSG.COMBAT_BOSS_CARDS_COLLAPSE : MSG.COMBAT_BOSS_CARDS_EXPAND}
            <PixelIcon name="chevronSmall" className={bossCardsOpen ? 'rotate-180' : ''} />
          </span>
        </button>
        <div id="combat-boss-cards" className="ae-combat-boss-cards grid grid-cols-2 gap-1.5">
          {tacticalProfile?.signature && (
            <div
              data-testid="combat-boss-signature"
              className="ae-stone-socket min-w-0 px-2.5 py-1.5 font-readable"
            >
              <div className="aether-type-label font-bold text-ae-threat">{MSG.COMBAT_BOSS_SIGNATURE_LABEL}</div>
              <div className="aether-type-body mt-0.5 text-ae-ink-2" title={tacticalProfile.signature}>
                {tacticalProfile.signature}
              </div>
            </div>
          )}
          {tacticalProfile?.counterHint && (
            <div
              data-testid="combat-boss-counter"
              className="ae-stone-socket min-w-0 px-2.5 py-1.5 font-readable"
            >
              {/* 2026-10 감사 CL-09: 이름은 '공략 요령'이다 — 권하는 말('권장 대응')은 화면에 없다(2026-11 A4, 소유자 결정 Q2). */}
              <div className="aether-type-label font-bold text-ae-good">{MSG.COMBAT_BOSS_CLUE_LABEL}</div>
              <div className="aether-type-body mt-0.5 text-ae-ink-2" title={tacticalProfile.counterHint}>
                {tacticalProfile.counterHint}
              </div>
            </div>
          )}
        </div>
        </div>
      )}
    </Motion.div>
    </>
  );
};

export default CombatPanel;
