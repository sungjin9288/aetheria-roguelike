import { MSG } from '../../data/messages.js';
import type { EnemyThreat } from '../../utils/enemyThreat';
import Gauge, { type GaugeKind } from '../ui/Gauge';
import { getGaugePercent } from '../ui/gaugeMath';

type VitalTone = 'hp' | 'mp';

/** App의 `useDamageFlash` 숫자(내 생명의 변화량) — type 모양만 받아 훅 모듈을 불러오지 않는다. */
export type VitalsFloatAmount = { value: number; isHeal: boolean } | null;

/** 생명 = life, 기력 = will — 막대 색 · 이름 글자색은 디자인 토큰 하나에서 온다. */
const VITAL_TONE: Record<VitalTone, { kind: GaugeKind; label: string }> = {
  hp: { kind: 'life', label: 'text-ae-life' },
  mp: { kind: 'will', label: 'text-ae-will' },
};

interface ThreatSpanProps {
  value: number;
  max: number;
  hit: number;
}

/** 적의 가장 센 한 방이 깎을 구간 — 지금 생명의 끝에서 그만큼 왼쪽까지 빗금을 덮고, 남을 자리에 눈금을 세운다(모자라면 막대 전부다). */
const ThreatSpan = ({ value, max, hit }: ThreatSpanProps) => {
  const landing = getGaugePercent(Math.max(0, value - hit), max);
  return (
    <span
      aria-hidden="true"
      data-testid="combat-player-hp-threat-span"
      className="ae-vital-threat"
      style={{ left: `${landing}%`, width: `${getGaugePercent(value, max) - landing}%` }}
    />
  );
};

interface VitalMeterProps {
  tone: VitalTone;
  label: string;
  value: number;
  max: number;
  threat?: EnemyThreat | null;
}

/** 이름 · 값(· 한 방의 숫자) 한 줄 아래에 막대 한 줄 — 막대가 칸의 폭을 다 써야 깎일 구간이 보인다. */
const VitalMeter = ({ tone, label, value, max, threat = null }: VitalMeterProps) => {
  const theme = VITAL_TONE[tone];
  const safeMax = Math.max(1, max);
  const safeValue = Math.max(0, value);
  const valueText = `${safeValue}/${safeMax}`;
  return (
    <div data-testid={`combat-player-${tone}`} className="min-w-0 font-readable">
      {/* 소유자 결정 D9(2026-10-26): 화면 낭독기는 막대(meter — 이름 · 값 · 한 방) 한 번만 읽는다. 보이는 글자는 같은 사실이라 숨긴다. */}
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span aria-hidden="true" className={`aether-type-label shrink-0 font-bold ${theme.label}`}>{label}</span>
        <span aria-hidden="true" data-testid={`combat-player-${tone}-value`} className="aether-type-label shrink-0 whitespace-nowrap font-semibold tabular-nums text-ae-ink">
          {valueText}
        </span>
        {threat && (
          <span aria-hidden="true" data-testid="combat-player-hp-threat" className="aether-type-label ml-auto shrink-0 whitespace-nowrap font-semibold tabular-nums text-ae-threat">
            {MSG.COMBAT_THREAT_HIT(threat.hit)}
          </span>
        )}
      </div>
      <div className="relative mt-1">
        <Gauge
          kind={theme.kind}
          value={safeValue}
          max={safeMax}
          label={label}
          valueText={threat ? MSG.COMBAT_THREAT_VALUE_TEXT(valueText, threat.hit, threat.pct, threat.hits) : valueText}
          // 2026-11 A1: 생명 막대는 두 층 — 앞 층은 곧바로 줄고 잔상이 늦게 따라 준다(맞은 만큼이 잠깐 보인다).
          lagTrail={tone === 'hp'}
          className="ae-combat-vital-gauge"
          data-testid={`combat-player-${tone}-fill`}
        />
        {threat && safeValue > 0 && <ThreatSpan value={safeValue} max={safeMax} hit={threat.hit} />}
      </div>
    </div>
  );
};

interface CombatVitalsStripProps {
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  /** App의 `useDamageFlash` 상태 그대로 — 생명이 줄어든 순간. */
  damageFlash?: boolean;
  /** 같은 상태의 회복 쪽 — 생명이 늘어난 순간. */
  healFlash?: boolean;
  /** 내 생명의 변화량(2026-11 A1) — 맞은 자리(내 생명 막대 위)에서 떠오른다. 화면 가운데에는 적 무대가 있다. */
  damageAmount?: VitalsFloatAmount;
  /** 정예 · 보스 · 우두머리의 가장 센 한 방(`getCombatThreat` — 판정은 뷰모델이 끝냈다). 없으면 일반 적이다. */
  threat?: EnemyThreat | null;
}

/**
 * 전투 조작판의 내 생명 · 기력 막대(2026-10 감사 VD-02 · GF-05, 에테르 유리 게이지).
 *
 * 행동 단추 바로 위 — 적의 반격이 내 쪽에 떨어지는 자리다. 맞으면 우물 칸이 생명색으로 번쩍이고 1 ~ 2px 흔들린다
 * (모션 감소 설정이면 번쩍임만 — index.css `w3:combat`). 수치 · 판정은 바뀌지 않는다.
 *
 * 2026-12 화면 다듬기 묶음 D: 적의 가장 센 한 방은 "정예 · 한 방 최대 생명의 N% · M번에 쓰러짐" 칩 대신 생명 막대가 깎일 구간과 숫자로 말한다.
 * 정보만이다 — 물약 · 도주를 권하지 않는다(Wave 88 · 111).
 */
const CombatVitalsStrip = ({ hp, maxHp, mp, maxMp, damageFlash = false, healFlash = false, damageAmount = null, threat = null }: CombatVitalsStripProps) => {
  const flashState = damageFlash ? 'damage' : healFlash ? 'heal' : undefined;
  return (
    <div
      data-testid="combat-player-vitals"
      data-vitals-flash={flashState}
      role="group"
      aria-label={MSG.COMBAT_VITALS_ARIA}
      className="ae-well ae-combat-vitals relative grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 rounded-ae-sm px-3 pb-2 pt-1.5"
    >
      {/* 숫자는 막대 위 장식이다 — 화면 낭독기는 막대(meter)의 값만 읽는다. key가 바뀌면 같은 수치의 연속 피해도 다시 떠오른다. */}
      {damageAmount && (
        <span
          key={`${damageAmount.isHeal ? 'heal' : 'hit'}-${damageAmount.value}-${hp}`}
          aria-hidden="true"
          data-testid="damage-number"
          data-heal={damageAmount.isHeal ? 'true' : undefined}
          className={`ae-vitals-float pointer-events-none absolute left-[25%] top-0 z-10 text-[18px] font-bold tabular-nums ${
            damageAmount.isHeal ? 'text-ae-good' : 'text-ae-life'
          }`}
        >
          {damageAmount.isHeal ? '+' : '-'}{damageAmount.value}
        </span>
      )}
      <VitalMeter tone="hp" label={MSG.COMBAT_VITALS_HP} value={hp} max={maxHp} threat={threat} />
      <VitalMeter tone="mp" label={MSG.COMBAT_VITALS_MP} value={mp} max={maxMp} />
    </div>
  );
};

export default CombatVitalsStrip;
