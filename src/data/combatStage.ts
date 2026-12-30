import type { EnemyRank } from '../utils/enemyRank';

/**
 * 2026-12 전투 무대(휴대폰, 1024px 미만)의 치수와 박자 — 화면만 읽는다. 게임 판정 · 난수 · 세이브와 무관하다.
 * 칸 = 무대의 화소 하나. 바닥 · 나무 · 주인공 · 적이 모두 이 격자에 찍힌다(지도의 화소 그림에 두 배로 다가가 본 크기).
 */

/** 주인공의 키(머리 끝 ~ 발끝) — 전투용 주인공 그림(`scripts/build_combat_stage_art.mjs`)이 이 칸 수로 줄여 만든다. */
export const STAGE_HERO_ROWS = 60;

/** 한 칸의 화면 크기(CSS px) — 실제로는 기기 화소의 정수배로 맞춘다(`getStageCellPx`). */
export const STAGE_CELL_PX = { wide: 3, normal: 2, compact: 1.5, low: 1 } as const;

/** 무대 높이(CSS px) 경계 — 가로 줄 배치 경계는 index.css의 컨테이너 쿼리(180px)와 같다. */
export const STAGE_ROW_MAX_HEIGHT = 180;
export const STAGE_COMPACT_MAX_HEIGHT = 300;
/** 이 높이 아래에서는 1.5px 칸의 머리가 이름 · 의도 줄을 가린다 — 한 칸이 1px다. */
export const STAGE_LOW_MAX_HEIGHT = 222;
/** 이 폭 · 높이 이상(태블릿 세로)이면 한 칸이 3px다. */
export const STAGE_WIDE_MIN = { width: 600, height: 480 } as const;

/** 적의 크기 상한(칸) — 키는 주인공(60칸)의 배수이고, 옆으로 긴 종은 너비가 먼저 닿는다. */
export interface StageSizeLimit {
    height: number;
    width: number;
}

export const STAGE_ENEMY_SIZE: Readonly<Record<EnemyRank, StageSizeLimit>> = {
    normal: { height: 68, width: 78 },
    elite: { height: 78, width: 90 },
    champion: { height: 86, width: 98 },
    boss: { height: 96, width: 106 },
};
/** 낮은 무대 — 이름 줄 아래에 들어가야 하므로 차이를 줄인다. */
export const STAGE_ENEMY_SIZE_COMPACT: Readonly<Record<EnemyRank, StageSizeLimit>> = {
    normal: { height: 62, width: 78 },
    elite: { height: 68, width: 84 },
    champion: { height: 72, width: 90 },
    boss: { height: 78, width: 98 },
};
/** 가로 줄 배치 — 왼쪽 96px 칸 안에 적만 선다. */
export const STAGE_ENEMY_SIZE_ROW: StageSizeLimit = { height: 56, width: 56 };
export const STAGE_ROW_ART_PX = 96;

/** 바닥선 — 무대 높이에 대한 비율. 두 사람의 발이 여기에 닿는다. */
export const STAGE_FLOOR_RATIO = { tall: 0.72, compact: 0.78, row: 0.84 } as const;
/** 두 사람 사이(칸) — 때리러 나가면 닿는 거리 */
export const STAGE_GAP = { min: 4, max: 22 } as const;
/** 때리러 나갈 때 사이를 지나 더 들어가는 칸 */
export const STAGE_REACH_OVERLAP = 7;
/** 떠다니는 종이 바닥에서 뜬 높이(칸) */
export const STAGE_FLOAT_LIFT = 9;

/** 적의 무게가 발밑에 두르는 빛 — 정예 붉은빛 · 우두머리와 보스 금빛. 캔버스에 찍는 색이라 토큰이 아니라 여기 둔다. */
export const STAGE_RANK_GLOW: Readonly<Record<EnemyRank, readonly [number, number, number] | null>> = {
    normal: null,
    elite: [232, 92, 74],
    champion: [214, 158, 62],
    boss: [244, 196, 72],
};

/**
 * 만나는 순간(ms) — 지도에서 서 있던 자리로 다가가듯 확대되고, 적이 덤불에서 튀어나와 내려앉고, 주인공이 놀라 자세를 잡고, 이름 · 의도가 뜬다.
 * 전체가 1초를 넘지 않는다. 우두머리 · 보스 · 정예는 조금 더 무겁다(더 멀리서 다가가고 내려앉을 때 땅이 울린다).
 */
export const STAGE_MEETING_MS = 860;
export const STAGE_MEETING_HEAVY_MS = 980;
export const STAGE_APPROACH_SCALE = { normal: 0.82, heavy: 0.74 } as const;
/** 땅 그림의 크기를 이 칸 단위로 올림한다 — 무대 높이가 조금 바뀔 때마다 다시 칠하지 않는다. */
export const STAGE_SCENE_STEP = 16;

/** 한 번 때리기(ms) — 나가는 시간 · 돌아오는(밀렸다 돌아오는) 시간. 그 사이가 타격 멈춤이다. */
export const STAGE_STRIKE_OUT_MS = 150;
export const STAGE_STRIKE_BACK_MS = 190;
/** 제자리에서 쓴 기술이 적에게 닿는 시각 — 적 반격 박자(`ENEMY_TURN_DELAY_MS` 300)보다 앞이다. 앞의 `release`까지는 겨누고, 그 뒤에 날아간다. */
export const STAGE_RANGED_OUT_MS = 230;
export const STAGE_RANGED_RELEASE_MS = 80;
/**
 * 자세 바꾸기 — 나서는 시간 중 무기를 드는 몫, 돌아오는 시간 중 자세가 풀리는 때. 기술만 쓴 차례는 이만큼 손을 뻗는다.
 */
export const STAGE_POSE = { windup: 0.42, strikeHold: 0.25, hurtHold: 0.85, hurtBeforeCounter: 0.4, castMs: 320 } as const;
/** 만나는 순간 적은 덤비는 자세로 튀어나와 내려앉을 때 자세를 잡는다 — 만남 길이에 대한 몫(index.css `ae-stage-leap`의 끝 0.16 + 0.36과 같다). */
export const STAGE_LEAP_LAND = 0.52;
/**
 * 타격 멈춤(ms) — 맞는 순간 때린 쪽과 맞은 쪽이 함께 멈춘다. 바탕값에 치명타 · 강타 몫과 피해 비율(최대 생명 대비) 몫을 더하고 상한에서 자른다.
 * 상한은 나가기 · 돌아오기와 합쳐 적 반격 박자(`ENEMY_TURN_DELAY_MS`)를 크게 넘지 않는 값이다.
 */
export const STAGE_HIT_STOP = { base: 70, heavy: 30, perRatio: 100, max: 120 } as const;
/** 너비가 키의 이 배보다 넓은 몸(네발짐승 · 슬라임)은 눕히면 꼬리로 선 것처럼 보인다 — 그 자리에 무너진다. */
export const STAGE_FALL_LIE_MAX_ASPECT = 0.97;
/** 밀려나는 거리(칸) — 바탕에 피해 비율 몫을 더하고 상한에서 자른다. */
export const STAGE_KNOCKBACK = { base: 3, perRatio: 12, max: 9 } as const;

/**
 * 숲 조각의 무리(2026-12-28, FOREST_SLICE_SPEC §7) — 동료 한 명의 가장 큰 크기(칸)와 설 자리. 우두머리와 같은 화소로 찍고 키만 작다.
 * `dx`는 우두머리 가운데에서의 거리(우두머리 너비의 비율), `drop`은 바닥선에서 보는 사람 쪽으로 나온 칸 수다. **뒤의 자리부터 쓰러진다** —
 * 주인공과 가장 가까운 동료가 마지막 자리다.
 */
export const STAGE_COMPANION_SIZE: Readonly<Record<'tall' | 'compact' | 'row', StageSizeLimit>> = {
  tall: { height: 38, width: 38 },
  compact: { height: 32, width: 32 },
  row: { height: 24, width: 26 },
};
/** 길동무의 발이 바닥선에서 내려오는 칸 — 주인공보다 조금 앞이라 몸이 가려지지 않는다 */
export const STAGE_FRIEND_DROP = 7;
export const STAGE_COMPANION_SPOTS = [
  { dx: 0.52, drop: 5 },
  { dx: 0.02, drop: 14 },
  { dx: -0.54, drop: 9 },
] as const;
/** 낮은 무대에서는 바닥선 아래가 좁다 — 앞으로 나온 거리를 이만큼 줄인다. */
export const STAGE_COMPANION_DROP_SCALE = { tall: 1, compact: 0.5, row: 0.5 } as const;
/** 지도 위에서 베인 적의 가장 큰 크기(칸, 칸 하나 = 1 CSS px) — 지도의 주인공(60칸)보다 조금 작다. */
/** 지도 · 마을에 선 길동무 — 주인공(60)보다 작다 */
export const ROAD_COMPANION_SIZE: StageSizeLimit = { height: 38, width: 44 };
export const ROAD_SLASH_FOE_SIZE: StageSizeLimit = { height: 50, width: 56 };
/** 동료가 때릴 때 · 쓰러질 때의 간격(ms) — 한꺼번에 움직이면 한 덩어리로 보인다. */
export const STAGE_COMPANION_STAGGER_MS = 70;
