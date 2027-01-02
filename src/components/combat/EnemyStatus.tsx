import CombatStage, { type CombatStageHero, type CombatStageScene } from './CombatStage';
import type { CombatMark } from '../../data/combatMarks';
import type { PixelIconName } from '../ui/pixelIconMaps';
import SignalBadge from '../SignalBadge';
import Chip, { type ChipTone } from '../ui/Chip';
import PixelIcon from '../ui/PixelIcon';
import EnemyPortrait from './EnemyPortrait';
import SliceCallouts from './SliceCallouts';
import SliceIntent from './SliceIntent';
import SliceLane from './SliceLane';
import { useHitFlash } from '../../hooks/useHitFlash';
import { getEnemyRank, type EnemyRank } from '../../utils/enemyRank';
import { DUEL_TEXT } from '../../data/duelText';
import { MSG } from '../../data/messages.js';
import { getPackCompanions } from '../../systems/forestSlice';
import type { EnemyIntent, EnemyIntentKind } from '../../utils/enemyIntent';
import { getSliceBreakNotch, getSliceLane, getSliceIntentView } from '../../utils/sliceCombatView';
import type { Monster, SliceTurnEvents } from '../../types/index.js';

// 감사 A11Y-06: 전투 화면의 적 정보는 제목이 있는 영역이다(화면 낭독기 영역 · 제목 이동).
const ENEMY_STATUS_HEADING_ID = 'combat-enemy-status-heading';

/**
 * 적 카드의 배치 — `card`는 상태 카드 안의 한 줄(데스크톱 왼쪽 열), `stage`는 전투 화면 가운데의 무대(휴대폰, 2026-11 디자인 고도화 A1).
 * 무대는 남는 높이를 채우고, 땅 · 두 사람의 크기와 자리는 무대 크기가 정한다(`CombatStage` · `utils/combatStageLayout`).
 */
export type EnemyStatusLayout = 'card' | 'stage';

interface EnemyStatusProps {
  enemy?: Monster | null;
  enemyHitCrit?: boolean;
  /** 처치 순간(게임 필 GF-02) — 쓰러진 적을 막대 0 · 마지막 피해 숫자 · '처치' 도장으로 그린다. */
  defeated?: boolean;
  layout?: EnemyStatusLayout;
  /** 무대의 땅 · 하늘과 연출의 박자(`CombatStage`) — 없으면 장소를 말하지 않는 땅이다. */
  scene?: CombatStageScene | null;
  /** 다음 행동 의도(A4 — `getEnemyIntent`). 처치 순간에는 그리지 않는다. */
  intent?: EnemyIntent | null;
  /**
   * 무대 왼쪽에 서는 주인공(2026-12 전투 무대 옆 시점, 컨셉 D) — 정식 초상화 경로를 주면 무대가 그 전투용 그림을 뒤집어 적을 보게 세운다.
   * `hit`은 내가 맞은 순간(`useDamageFlash`)이다. 표시만이다 — 무대가 가장 낮으면(가로 줄 배치) 그리지 않는다.
   */
  hero?: CombatStageHero | null;
  /** 2026-12 V5: 이 차례의 전투 표식 — 무대에서만 그린다. */
  marks?: readonly CombatMark[];
  /** 숲 조각 싸움의 이 차례(`CombatStageView.slice`) — 강타 끊음 · 받아냄 · 쓰러진 동료를 짧게 알린다. */
  events?: SliceTurnEvents | null;
}

const INTENT_PRESENTATION: Record<EnemyIntentKind, { icon: PixelIconName; tone: ChipTone }> = {
  attack: { icon: 'sword', tone: 'neutral' },
  heavy: { icon: 'hammer', tone: 'threat' },
  guard: { icon: 'shield', tone: 'neutral' },
  stunned: { icon: 'star', tone: 'good' },
  breath: { icon: 'flame', tone: 'threat' },
  phase: { icon: 'warning', tone: 'threat' },
  charge: { icon: 'bolt', tone: 'threat' },
  charging: { icon: 'hourglass', tone: 'neutral' },
  broken: { icon: 'shieldBroken', tone: 'good' },
  counter: { icon: 'counterStance', tone: 'threat' },
};

/**
 * 적의 다음 행동(2026-11 디자인 고도화 A4) — 아이콘 · 예고 문구 · 그 행동 한 번의 예상 피해 · 맞으면 걸릴 상태.
 * 정보만이다 — 권장 대응은 없앴다(소유자 결정 Q2, Wave 88 "반응은 플레이어 몫").
 */
const EnemyIntentChip = ({ intent, centered }: { intent: EnemyIntent; centered: boolean }) => {
  const presentation = INTENT_PRESENTATION[intent.kind];
  return (
    <div className={`ae-enemy-intent mt-1 flex min-w-0 ${centered ? 'justify-center' : ''}`}>
      <Chip
        data-testid="enemy-intent"
        data-intent-kind={intent.kind}
        tone={presentation.tone}
        icon={<PixelIcon name={presentation.icon} />}
        className="ae-stone-tag ae-enemy-intent-chip max-w-full flex-wrap gap-y-0.5 whitespace-normal"
      >
        <span className="sr-only">{MSG.ENEMY_INTENT_SR_PREFIX}</span>
        <span data-testid="enemy-intent-label">{intent.label}</span>
        {intent.hit !== null && (
          <span data-testid="enemy-intent-hit" className="whitespace-nowrap font-bold tabular-nums text-ae-ink">{MSG.ENEMY_INTENT_HIT(intent.hit)}</span>
        )}
        {intent.status && <span data-testid="enemy-intent-status" className="whitespace-nowrap text-ae-ink-2">{intent.status}</span>}
      </Chip>
    </div>
  );
};

interface EnemyHealthProps {
  safeValue: number;
  safeMax: number;
  percentage: number;
  /** 숲 조각 — 우두머리를 감싸는 남은 동료 수(0이면 그리지 않는다) */
  cover?: number;
  /** 숲 조각 — 기술 한 번이 생명을 여기(%)까지 깎으면 예고된 강타가 끊긴다 */
  breakNotch?: number | null;
}

/** 감싸기 — 동료가 남은 동안 생명 막대 앞에 방패와 남은 수가 선다. */
const CoverBadge = ({ companions }: { companions: number }) => (
  <span role="img" data-testid="enemy-cover" data-cover={companions} aria-label={MSG.SLICE_COVER_ARIA(companions)} className="ae-stone-tag ae-slice-cover font-readable tabular-nums">
    <PixelIcon name="shield" />
    <span aria-hidden="true">{MSG.SLICE_COVER(companions)}</span>
  </span>
);

/** 막대 옆에 숫자 — 좁은 칸(데스크톱 왼쪽 열)에서 큰 숫자가 막대를 0으로 밀고 잘리지 않게, 막대가 6rem 아래로 줄면 숫자가 다음 줄로 내려간다. */
const EnemyHealth = ({ safeValue, safeMax, percentage, cover = 0, breakNotch = null }: EnemyHealthProps) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
    {cover > 0 && <CoverBadge companions={cover} />}
    <div className="aether-enemy-health-track ae-gauge ae-gauge-life ae-gauge-lg ae-sunk ae-stone-gauge min-w-24 flex-1">
      {/* 잔상은 지금 값과 같은 폭이고 늦게 줄어든다(.ae-gauge-trail의 지연 전환) — 방금 깎인 양이 잠깐 보인다. */}
      <div className="ae-gauge-trail" aria-hidden="true" style={{ width: `${percentage}%` }} />
      <div
        data-testid="enemy-health-fill"
        className="aether-enemy-health-fill ae-gauge-fill"
        style={{ width: `${percentage}%` }}
      />
      <div className="ae-gauge-ticks" aria-hidden="true" />
      {breakNotch !== null && <span data-testid="enemy-break-notch" className="ae-slice-notch" aria-hidden="true" style={{ left: `${breakNotch}%` }} />}
    </div>
    <div className="ml-auto shrink-0 whitespace-nowrap text-right leading-tight">
      <span data-testid="enemy-health-label" className="font-readable text-[11px] text-ae-ink-3">{MSG.SHELL_LIFE}</span>{' '}
      <span data-testid="enemy-health-value" className="text-[12px] font-semibold tabular-nums text-ae-ink">{safeValue}/{safeMax}</span>
    </div>
  </div>
);

/** 이름 옆 배지 하나의 글 — 무게(보스 · 우두머리 · 정예)와 레벨. 이름이 이미 말한 무게("정예 숲의 정령" · "[10층 보스] …")는 되풀이하지 않는다. */
const getEnemyBadgeText = (enemy: Monster, rank: EnemyRank): string => {
  const rankLabel = rank === 'normal' ? '' : MSG.SHELL_ENEMY_RANK[rank];
  const level = typeof enemy.level === 'number' ? MSG.SHELL_ENEMY_LEVEL(enemy.level, enemy.levelBonus ?? 0) : '';
  return [enemy.name?.includes(rankLabel) ? '' : rankLabel, level].filter(Boolean).join(' ');
};

interface EnemyTitleProps {
  enemy: Monster;
  rank: EnemyRank;
  centered: boolean;
}

/**
 * 이름 한 줄 — '교전 대상' 제목은 화면 낭독기만 읽는다(그림이 이미 말한다). 2026-12 화면 다듬기 묶음 D: 레벨 · 보스 배지와
 * 위협 칩의 '보스'가 한 화면에 세 번 나오던 것을 배지 하나로 모았다.
 */
const EnemyTitle = ({ enemy, rank, centered }: EnemyTitleProps) => {
  const badgeText = getEnemyBadgeText(enemy, rank);
  return (
    <>
      <h2 id={ENEMY_STATUS_HEADING_ID} data-testid="enemy-status-label" className="sr-only">{MSG.SHELL_ENEMY_HEADING}</h2>
      <div className={`flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 ${centered ? 'justify-center' : ''}`}>
        <span className={`min-w-0 font-display font-bold leading-snug text-ae-ink ${centered ? 'text-[16px]' : 'text-[15px]'}`}>{enemy.name}</span>
        {badgeText && (
          <SignalBadge tone={rank === 'normal' ? 'neutral' : 'danger'} size="sm" data-testid="enemy-level-badge">{badgeText}</SignalBadge>
        )}
      </div>
    </>
  );
};

/**
 * 교전 대상 — 적이 피해를 받으면 초상이 번쩍이고(치명타는 잠깐 멈췄다 흔들린다) 피해 숫자가 맞은 자리에서 떠오른다.
 * 연출은 적 생명의 변화(`useHitFlash`)와 그 차례의 치명타 사실만 읽는다 — 판정 · 난수 · 기록 줄은 바꾸지 않는다.
 */
const EnemyStatus = ({ enemy, enemyHitCrit, defeated = false, layout = 'card', scene = null, intent = null, hero = null, marks = [], events = null }: EnemyStatusProps) => {
  const { flash, amount } = useHitFlash(enemy?.hp, enemy?.name, { crit: !!enemyHitCrit });
  if (!enemy) return null;

  const safeMax = Math.max(1, enemy.maxHp || 1);
  const safeValue = Math.max(0, enemy.hp || 0);
  const percentage = Math.min(100, (safeValue / safeMax) * 100);
  const isCritHit = Boolean(amount?.meta?.crit);
  // 2026-10 감사 VD-02: 적의 무게(보스 · 우두머리 · 정예 · 일반)가 카드 · 초상 테두리 · 생명 막대 색을 정한다(index.css).
  const rank = getEnemyRank(enemy);
  const isStage = layout === 'stage';
  const hitState = flash && !defeated ? (isCritHit ? 'crit' : 'hit') : undefined;
  // 숲 조각 싸움(`enemy.slice`)의 확정 예고는 자기 그림이 있다 — 다른 싸움과 혼자 기절한 적 · 보스 기믹은 지금까지의 칩이다.
  const sliceView = defeated ? null : getSliceIntentView(enemy, intent);
  const sliceIntent = sliceView && <SliceIntent view={sliceView} />;
  // 지나간 차례의 일은 생명 막대 위의 알림 줄에만 뜬다 — 예고 위에 겹치지 않는다. 쓰러진 적에는 숲 조각 표시가 없어 그 차례의 기록으로 안다.
  const isSliceFight = Boolean(enemy.slice) || events !== null;
  const lane = getSliceLane(events, marks, defeated ? null : intent?.kind);
  const intentChip = intent && !defeated && !sliceView ? <EnemyIntentChip intent={intent} centered={isStage} /> : null;
  const health = (
    <EnemyHealth
      safeValue={safeValue}
      safeMax={safeMax}
      percentage={percentage}
      cover={defeated ? 0 : getPackCompanions(enemy)}
      breakNotch={defeated ? null : getSliceBreakNotch(enemy, intent?.breakDamage)}
    />
  );

  // 적 피해 숫자 — 치명타는 금빛에 별표(✦)를 단다(전투 연출 계약이 이 글자를 읽는다). 무대에서는 초상 위, 카드에서는 오른쪽 위다.
  const damageNumber = amount && (
    <span
      key={amount.key}
      data-crit={isCritHit ? 'true' : undefined}
      data-testid="enemy-damage-number"
      className={isStage
        ? `ae-enemy-damage ae-stage-damage pointer-events-none absolute left-1/2 top-[8%] z-10 font-bold tabular-nums ${isCritHit ? 'is-crit text-ae-gold-hi' : 'text-ae-ink'}`
        : `ae-enemy-damage pointer-events-none absolute right-3 top-1 z-10 font-bold tabular-nums ${isCritHit ? 'text-xl text-ae-gold-hi' : 'text-base text-ae-ink'}`}
      style={isStage ? undefined : { animation: 'floatUp 0.9s cubic-bezier(.2,.8,.2,1) forwards' }}
    >
      {isCritHit ? '✦ ' : ''}-{amount.value}
    </span>
  );

  // 처치 도장(게임 필 GF-02) — 카드는 전체를 어둡게 덮고 가운데에 찍는다. 무대는 쓰러지는 적이 보이도록 덮지 않고 조금 뒤에 찍는다. 마지막 일격 숫자(z-10)는 도장 위에 남는다.
  const defeatedStamp = defeated && (
    <div className={`pointer-events-none absolute inset-0 z-[5] flex items-center justify-center ${isStage ? 'ae-stage-stamp' : 'bg-ae-void/50'}`}>
      <span
        data-testid="enemy-defeated-stamp"
        className="aether-defeated-stamp px-3 py-1 font-display text-[16px] font-bold leading-none text-ae-gold-hi"
      >
        {enemy.duelJob ? DUEL_TEXT.STAMP : MSG.COMBAT_DEFEATED_STAMP}
      </span>
    </div>
  );

  const sharedProps = {
    'data-defeated': defeated ? 'true' : undefined,
    'data-testid': 'enemy-status',
    'data-enemy-layout': layout,
    role: 'region',
    'aria-labelledby': ENEMY_STATUS_HEADING_ID,
    'data-hit-flash': flash ? 'true' : undefined,
    'data-hit-state': hitState,
    'data-enemy-rank': rank,
    'data-slice-fight': isSliceFight ? 'true' : undefined,
  };

  if (isStage) {
    return (
      <CombatStage
        shellProps={sharedProps}
        enemy={enemy}
        defeated={defeated}
        rank={rank}
        hero={hero}
        marks={isSliceFight ? [] : marks}
        scene={scene}
        title={<><EnemyTitle enemy={enemy} rank={rank} centered />{intentChip}</>}
        health={isSliceFight ? <>{health}<SliceLane lane={lane} /></> : health}
        damageNumber={damageNumber}
        stamp={defeatedStamp}
        headline={sliceIntent}
      />
    );
  }

  return (
    <div
      {...sharedProps}
      className="aether-encounter-stage ae-encounter-stage relative mt-1.5 overflow-hidden rounded-ae-md px-3 py-2.5"
    >
      {damageNumber}
      {defeatedStamp}
      {/* 2026-10 감사 VD-02: 초상은 80px 그림(160px 원본의 정수 배율). 데스크톱 왼쪽 열은 초상 옆이 60px 남짓이라 예고 · 생명 막대는 초상 아래 전체 폭을 쓴다. */}
      <div className="flex items-center gap-3">
        <EnemyPortrait enemy={enemy} rank={rank} />
        <div className="min-w-0 flex-1">
          <EnemyTitle enemy={enemy} rank={rank} centered={false} />
        </div>
      </div>
      {intentChip}
      {sliceIntent && <div className="mt-1.5">{sliceIntent}</div>}
      <div className="mt-2">
        {health}
      </div>
      {events && (
        <div className="ae-slice-card-callouts">
          <SliceCallouts callouts={lane.callouts} target="enemy" />
          <SliceCallouts callouts={lane.callouts} target="hero" />
        </div>
      )}
    </div>
  );
};

export default EnemyStatus;
