import { useMemo, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import CombatMarkStack from './CombatMarkStack';
import PixelCanvas from './PixelCanvas';
import { MonsterSprite, StageActor } from './StageActor';
import StageFriend from './StageFriend';
import type { CompanionLook } from '../../systems/companionGrowth';
import StagePack from './StagePack';
import { StageFoeEffect, StageSkillEffect } from './StageSkillEffect';
import TimedGuardRing from './TimedGuardRing';
import { boxStyle, spriteStyle } from './stageActorStyle';
import {
  STAGE_APPROACH_SCALE, STAGE_FALL_LIE_MAX_ASPECT, STAGE_MEETING_HEAVY_MS, STAGE_MEETING_MS,
} from '../../data/combatStage';
import type { CombatMark } from '../../data/combatMarks';
import { getFoeAct } from '../../data/foeMotion';
import { getDuelAct, getDuelStageArt } from '../../utils/duelStage';
import { HERO_POSE, type HeroPose, type MonsterPose } from '../../data/spriteSheets';
import { useStageBox } from '../../hooks/useStageBox';
import { useStageMeeting } from '../../hooks/useStageMeeting';
import { useStageTurnMotion } from '../../hooks/useStageTurnMotion';
import {
  getCombatStageLayout, getStageHeroArt, getStageMonsterArt, type CombatStageLayout, type StageActorBox, type StageArtSpec,
} from '../../utils/combatStageLayout';
import type { CombatStageSetting } from '../../utils/combatStageSetting';
import { paintAlert, paintDust, paintLeaves } from '../../utils/combatStageEffects';
import { getStageContactMs } from '../../utils/combatStageMotion';
import { paintCombatStageScene } from '../../utils/combatStageScene';
import type { EnemyRank } from '../../utils/enemyRank';
import { getSlicePackView, isSetPieceEnemy } from '../../utils/sliceCombatView';
import type { CombatFeedback, Monster } from '../../types/index.js';

/**
 * 휴대폰 전투의 무대(2026-12 다시 그림 — docs/design/overhaul-2026-12/STEP_WALK_ENCOUNTER_PLAN.md §3). 걷던 지도의 땅에 다가가 옆에서 본 장면이다:
 * 땅 · 주인공 · 적이 한 화소 격자에 찍히고, 두 사람의 발이 한 바닥선에 닿으며, 서로를 본다. 자리는 `utils/combatStageLayout`, 땅은
 * `utils/combatStageScene`, 몸짓은 `utils/combatStageMotion`이 정한다. 표시만이다 — 판정 · 난수 · 기록 · 입력을 건드리지 않는다.
 */
export interface CombatStageScene {
  setting: CombatStageSetting;
  /** 만나는 순간(`useStageMeeting`) — 빈 무대에 적이 나타났다. 무대에서 적이 다른 종으로 바뀐 것은 무대가 스스로 본다. */
  meeting: boolean;
  feedback: CombatFeedback | null;
  epoch: number;
  timeScale: number;
  playerMaxHp: number;
}

export interface CombatStageHero {
  src: string;
  hit: boolean;
  attack?: boolean;
  /** 함께 걷는 길동무의 종과 자란 만큼 — 없으면 그리지 않는다 */
  companion?: { name: string; look: CompanionLook } | null;
}

interface CombatStageProps {
  shellProps: Record<string, string | undefined>;
  enemy: Monster;
  /** 처치 순간 — `enemy`가 쓰러진 적이다 */
  defeated: boolean;
  rank: EnemyRank;
  hero: CombatStageHero | null;
  marks: readonly CombatMark[];
  scene: CombatStageScene | null;
  title: ReactNode;
  health: ReactNode;
  damageNumber: ReactNode;
  stamp: ReactNode;
  /** 숲 조각 싸움의 확정 예고 — 적 머리 위에 뜬다(가장 낮은 무대에서는 이름 아래). 다른 싸움이면 없다. */
  headline?: ReactNode;
}

/** 장소를 모르는 렌더(시험 · 미리보기) — 어디인지 말하지 않는 폐허 */
const NEUTRAL_SCENE: CombatStageScene = {
  setting: { biome: 'ruin', seed: 0, time: 'day', weather: 'clear' },
  meeting: false, feedback: null, epoch: 0, timeScale: 1, playerMaxHp: 1,
};

interface MeetingEffectsProps {
  setting: CombatStageSetting;
  cell: number;
  foe: StageActorBox;
  floorY: number;
}

/** 만나는 순간에만 있는 조각 — 튀어나온 자리의 잎과 착지 먼지 */
const MeetingEffects = ({ setting, cell, foe, floorY }: MeetingEffectsProps) => {
  const { biome, seed } = setting;
  const leaves = useMemo(() => paintLeaves(biome, seed), [biome, seed]);
  const dust = useMemo(() => paintDust(biome), [biome]);
  const dustTop = floorY - (dust.height - 3) * cell;
  const spread = foe.shadowWidth * 0.32;
  return (
    <>
      <PixelCanvas pixels={leaves} cell={cell} className="ae-stage-leaves" style={{ left: foe.centerX + 6 * cell - (leaves.width * cell) / 2, top: floorY - 74 * cell }} />
      <PixelCanvas pixels={dust} cell={cell} className="ae-stage-dust is-left" style={{ left: foe.centerX - spread - dust.width * cell, top: dustTop }} />
      <PixelCanvas pixels={dust} cell={cell} className="ae-stage-dust is-right" style={{ left: foe.centerX + spread, top: dustTop }} />
    </>
  );
};

interface OnStageProps {
  actor: StageActorBox;
  cell: number;
  floorY: number;
  stepRef: RefObject<HTMLSpanElement | null>;
}

interface HeroSpriteProps {
  actor: StageActorBox;
  spec: StageArtSpec;
  cell: number;
  pose: HeroPose;
  onSheetError: () => void;
}

/** 주인공의 그림 — 동작 시트는 칸 번호만 바꾸고, 시트가 없거나 불러오지 못한 직업은 한 장짜리 그림을 뒤집어 세운다. */
const HeroSprite = ({ actor, spec, cell, pose, onSheetError }: HeroSpriteProps) => {
  const width = spec.art.width * cell;
  const height = spec.art.height * cell;
  if (!spec.frames) {
    return (
      <img
        src={spec.src} alt="" draggable={false} className="ae-stage-hero-sprite"
        style={{ width, height, ...spriteStyle(actor, cell, false), transform: undefined }}
      />
    );
  }
  return (
    <>
      {/* 배경 그림은 불러오기 실패를 알리지 않는다 — 같은 시트를 숨은 그림으로도 불러 실패를 안다. */}
      <img src={spec.src} alt="" hidden onError={onSheetError} />
      <span
        data-testid="combat-stage-hero-sheet"
        data-hero-pose={pose}
        className="ae-stage-hero-sheet"
        style={{
          width, height, ...spriteStyle(actor, cell, false),
          backgroundImage: `url(${spec.src})`, backgroundSize: `${width * spec.frames}px ${height}px`, backgroundPositionX: -HERO_POSE[pose] * width,
        }}
      />
    </>
  );
};

interface HeroOnStageProps extends OnStageProps {
  hero: CombatStageHero;
  spec: StageArtSpec;
  meeting: boolean;
  pose: HeroPose;
  /** 적의 공격이 닿는 시각(ms, 배율 전) — 내 기술의 종류와 무관하다 */
  struckMs: number;
  onSheetError: () => void;
}

const HeroOnStage = ({ hero, actor, spec, cell, floorY, meeting, stepRef, pose, struckMs, onSheetError }: HeroOnStageProps) => {
  const alert = useMemo(() => paintAlert(), []);
  return (
    <div
      data-testid="combat-stage-hero"
      data-hero-hit={hero.hit ? 'true' : undefined}
      data-hero-attack={hero.attack ? 'true' : undefined}
      aria-hidden="true"
      className="ae-stage-hero"
      style={{ ...boxStyle(actor, floorY), '--ae-stage-contact': `${struckMs}ms` } as CSSProperties}
    >
      <StageActor actor={actor} cell={cell} rank="hero" stepRef={stepRef}>
        <HeroSprite actor={actor} spec={spec} cell={cell} pose={pose} onSheetError={onSheetError} />
      </StageActor>
      {meeting && <PixelCanvas pixels={alert} cell={cell} className="ae-stage-alert" style={{ top: -(alert.height + 3) * cell, marginLeft: (-alert.width / 2) * cell }} />}
    </div>
  );
};

const FoeOnStage = ({ enemy, rank, actor, spec, cell, floorY, stepRef, pose }: OnStageProps & { enemy: Monster; rank: EnemyRank; spec: StageArtSpec | null; pose: MonsterPose }) => (
  <div className="ae-stage-foe" style={boxStyle(actor, floorY)}>
    <div data-testid="enemy-portrait" data-enemy-rank={rank} data-portrait-size="stage" data-floating={actor.lift > 0 ? 'true' : undefined} data-enemy-pose={pose} aria-hidden="true" className="ae-stage-portrait">
      <StageActor actor={actor} cell={cell} rank={rank} stepRef={stepRef}>
        <MonsterSprite enemy={enemy} actor={actor} spec={spec} cell={cell} pose={pose} />
      </StageActor>
    </div>
  </div>
);

/** 무대가 CSS에 넘기는 수치 — 만남 · 쓰러짐 · 다가가기의 축과 길이 */
const getStageVars = ({ cell, floorY, focusX, shift, enemy: foe }: CombatStageLayout, heavy: boolean, contactMs: number): CSSProperties => ({
  '--ae-stage-cell': `${cell}px`,
  '--ae-stage-contact': `${contactMs}ms`,
  '--ae-stage-meet': `${heavy ? STAGE_MEETING_HEAVY_MS : STAGE_MEETING_MS}ms`,
  '--ae-stage-zoom': heavy ? STAGE_APPROACH_SCALE.heavy : STAGE_APPROACH_SCALE.normal,
  '--ae-stage-shift': `${shift}px`,
  '--ae-stage-focus-x': `${focusX}px`,
  '--ae-stage-floor': `${floorY}px`,
  // 옆으로 누운 몸이 땅속으로 들어가거나 화면 밖으로 나가지 않게 — 누운 만큼 들어 올리고 되돌린다.
  '--ae-stage-lift': `${foe.lift}px`,
  '--ae-stage-fall-x': `${Math.round(foe.height * -0.42)}px`,
  '--ae-stage-fall-y': `${Math.round(foe.width * -0.4 + foe.lift)}px`,
} as CSSProperties);

/** 확정 예고가 키 큰 적의 머리 위에서도 이름 줄을 덮지 않게 — 적의 머리 끝이다(`.ae-stage-headline`). 예고가 없는 싸움에는 넘기지 않는다. */
const getHeadlineVars = ({ floorY, enemy: foe }: CombatStageLayout): CSSProperties => ({ '--ae-stage-foe-top': `${floorY - foe.lift - foe.height}px` } as CSSProperties);

const CombatStage = ({ shellProps, enemy, defeated, rank, hero, marks, scene, title, health, damageNumber, stamp, headline = null }: CombatStageProps) => {
  const { setting, meeting: arrived, feedback, epoch, timeScale, playerMaxHp } = scene ?? NEUTRAL_SCENE;
  const { ref, box } = useStageBox();
  const species = enemy.baseName || enemy.name || '';
  const { duelJob } = enemy;
  const foeArt = useMemo(() => getDuelStageArt({ duelJob }) ?? getStageMonsterArt(species), [duelJob, species]);
  const heroSrc = hero?.src ?? null;
  const [brokenSheet, setBrokenSheet] = useState<string | null>(null);
  const heroArt = useMemo(() => (heroSrc ? getStageHeroArt(heroSrc, brokenSheet !== heroSrc) : null), [heroSrc, brokenSheet]);
  const layout = useMemo(
    () => getCombatStageLayout({ ...box, rank, hero: heroArt, enemy: foeArt }),
    [box, rank, heroArt, foeArt],
  );
  const { cell, floorY, enemy: foe, hero: lead, scene: ground } = layout;
  const { biome, seed, toned = false } = setting;
  const painted = useMemo(
    () => (box.measured ? paintCombatStageScene({ biome, seed, width: ground.width, center: ground.center, above: ground.above, below: ground.below, toned }) : null),
    [box.measured, biome, seed, ground.width, ground.center, ground.above, ground.below, toned],
  );
  const pack = getSlicePackView(enemy, feedback, defeated);
  // 무리 · 꼭대기 지킴이와의 만남은 정예처럼 더 멀리서 다가간다(등반에서 멈추는 순간이다).
  const heavy = rank !== 'normal' || isSetPieceEnemy(enemy);
  // 쓰러뜨린 적의 자리에 곧바로 선 다른 적(마왕 뒤의 진 보스) — 무대가 비지 않아 바깥의 만남이 열리지 않는다.
  const replaced = useStageMeeting({ live: !defeated, species: enemy.baseName, heavy, epoch, turnKey: feedback?.key ?? null, timeScale });
  const meeting = arrived || replaced;
  const foeAct = getDuelAct(enemy, Boolean(feedback?.enemyHeavy)) ?? getFoeAct(enemy, Boolean(feedback?.enemyHeavy));
  const actors = useStageTurnMotion({
    feedback, epoch, timeScale, enemyMaxHp: Math.max(1, enemy.maxHp ?? 1), playerMaxHp, reach: layout.reach, cell,
    defeated, enemyHeld: Boolean(enemy.guarding || enemy.chargeArmed),
    meetingMs: meeting ? (heavy ? STAGE_MEETING_HEAVY_MS : STAGE_MEETING_MS) * timeScale : 0,
    foeMotion: foeAct?.motion,
  });
  const contactMs = getStageContactMs(feedback?.act?.motion);
  const act = feedback?.act && actors.playedKey === feedback.key ? feedback.act : null;
  const foeStrike = foeAct && feedback && actors.playedKey === feedback.key ? actors.playedFoe : null;
  const groundStyle: CSSProperties = { left: ground.left, top: ground.top };

  return (
    <div
      {...shellProps}
      ref={ref}
      data-stage-mode={layout.mode}
      data-stage-biome={biome}
      data-hero-act={act?.motion}
      data-foe-act={foeStrike ? foeAct?.motion : undefined}
      data-stage-meeting={meeting ? (heavy ? 'heavy' : 'normal') : undefined}
      data-stage-covered={pack && pack.left > 0 ? 'true' : undefined}
      data-stage-fall={foe.width > foe.height * STAGE_FALL_LIE_MAX_ASPECT ? 'sink' : 'lie'}
      style={headline ? { ...getStageVars(layout, heavy, contactMs), ...getHeadlineVars(layout) } : getStageVars(layout, heavy, contactMs)}
      className="aether-encounter-stage ae-encounter-stage ae-combat-stage relative h-full min-h-0 w-full overflow-hidden rounded-ae-lg px-3 pb-2.5 pt-2"
    >
      <div className="ae-stage-world" data-testid="combat-stage-world" data-stage-time={setting.time} aria-hidden="true">
        {/* 다가가는 연출은 땅 · 두 사람 · 앞의 풀(`ae-stage-layer`)만 함께 확대한다 — 하늘빛과 날씨는 화면에 고정된 층이라 가장자리가 드러나지 않는다. */}
        <div className="ae-stage-layer is-back">
          <PixelCanvas pixels={painted?.back ?? null} cell={cell} testId="combat-stage-ground" style={groundStyle} />
        </div>
        {/* 하늘은 길 지도와 같은 층(`.ae-road-light` · `.ae-road-weather`)을 그대로 쓴다 — 같은 지도에서 만나면 같은 빛 · 같은 비다. */}
        <div className="ae-road-map ae-stage-sky" data-road-time={setting.time} data-road-weather={setting.weather}>
          {setting.time !== 'day' && <div className="ae-road-light" />}
        </div>
        <div data-testid="combat-stage-arena" className={`ae-combat-stage-arena ae-stage-layer${hero ? ' has-hero' : ''}`}>
          {hero && lead && heroArt && (
            <HeroOnStage hero={hero} actor={lead} spec={heroArt} cell={cell} floorY={floorY} meeting={meeting} stepRef={actors.hero} pose={actors.poses.hero} struckMs={getStageContactMs(foeAct?.motion)} onSheetError={() => setBrokenSheet(heroSrc)} />
          )}
          <FoeOnStage enemy={enemy} rank={rank} actor={foe} spec={foeArt} cell={cell} floorY={floorY} stepRef={actors.enemy} pose={actors.poses.enemy} />
          {hero?.companion && <StageFriend {...hero.companion} aided={Boolean(enemy.slice?.aided)} layout={layout} />}
          {pack && <StagePack enemy={enemy} pack={pack} layout={layout} spec={foeArt} stageWidth={box.width} />}
          {act && <StageSkillEffect key={feedback?.key} act={act} layout={layout} />}
          {foeAct && foeStrike && <StageFoeEffect key={`foe-${feedback?.key}`} act={foeAct} strike={foeStrike} layout={layout} />}
        </div>
        <div className="ae-stage-layer is-front">
          {meeting && <MeetingEffects setting={setting} cell={cell} foe={foe} floorY={floorY} />}
          <PixelCanvas pixels={painted?.front ?? null} cell={cell} className="ae-stage-front" style={groundStyle} />
        </div>
        {setting.weather !== 'clear' && (
          <div className="ae-road-map ae-stage-sky is-weather" data-road-weather={setting.weather}><div className="ae-road-weather" /></div>
        )}
      </div>
      <div className="ae-stage-title relative z-[2] min-w-0">{title}{layout.mode === 'row' && headline}</div>
      <div className="ae-stage-health relative z-[2] min-w-0">{health}</div>
      {/* 숫자 · 표식은 땅과 함께 확대되거나 밀리지 않는다 — 두 사람의 자리 위에 따로 뜬다. */}
      {lead && <div className="ae-stage-over" style={boxStyle(lead, floorY)}><CombatMarkStack marks={marks} target="hero" /></div>}
      <div className="ae-stage-over" style={boxStyle(foe, floorY)}>
        {damageNumber}
        <CombatMarkStack marks={marks} target="enemy" />
        {layout.mode !== 'row' && headline && <div className="ae-stage-headline">{headline}</div>}
      </div>
      {!defeated && <TimedGuardRing style={boxStyle(lead ?? foe, floorY)} />}
      {stamp}
    </div>
  );
};

export default CombatStage;
