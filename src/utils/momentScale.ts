import { DB } from '../data/db';
import { countOwnedRelics } from '../systems/chaosHeart';
import { getClimbBlessings } from '../systems/climbBlessing';
import type { Player } from '../types/index.js';

/**
 * 순간의 크기(2026-12-28 고도화 설계서 L4) — 레벨 10과 60, +53과 +89823이 같은 크기로 지나가던 것을 셋으로 나눈다.
 *   작은 것  골드 · 경험 · 재료 — 숫자만 튄다. 크기는 그 양이 얼마나 큰가를 따른다(`getGainSize`).
 *   중간     레벨 · 축복 · 유물 — 걸음이 잠깐 멎고 화면이 주인공에게 다가간다(`advanceMediumMoment`).
 *   큰 것    보스 · 전직 · 전설 — 화면 전체를 쓴다. 보스 · 우두머리는 등반 하나에 한 번이다(`getClimbKey`).
 * 다가가는 화면과 큰 연출은 움직임 줄이기에서 꺼지고, 시간은 전투 속도 설정을 따른다. 표시만이다 — 판정 · 난수 · 세이브 · 기록은 그대로다.
 * 시간은 표시 연출 값이라 밸런스가 아니다 — iPhone에서 보고 다시 정한다.
 */
export const MOMENT_HOLD_MS = 380;
export const MOMENT_APPROACH_MS = 760;
export const MOMENT_APPROACH_SCALE = 1.16;
/** 레벨이 오른 자리의 빛(CSS `ae-road-burst`)이 다 터지는 시간 — 다가가기보다 길고, 전투 속도 설정과 무관하다 */
export const MEDIUM_MOMENT_MS = 900;
/** 보스 등장 띠와 같은 시간이다(`ENCOUNTER_BANNER_MS`) — 조작을 오래 가리지 않는다 */
export const LARGE_MOMENT_MS = 1200;

export type GainSize = 1 | 2 | 3;

// 이만큼이면 눈에 띄는 양 · 큰 양이다 — 기준은 가진 것(골드) 또는 다음 레벨까지의 전체(경험)
const NOTABLE_GAIN_RATIO = 0.1;
const GREAT_GAIN_RATIO = 0.5;

/** 얻은 양의 크기 — 기준이 0이면(빈손에서 처음 번 골드) 가장 작은 크기다: 견줄 것이 없다. */
export const getGainSize = (amount: number, whole: number): GainSize => {
    if (!(amount > 0) || !(whole > 0)) return 1;
    const ratio = amount / whole;
    return ratio >= GREAT_GAIN_RATIO ? 3 : ratio >= NOTABLE_GAIN_RATIO ? 2 : 1;
};

/** 열 단위 레벨은 숫자가 한 단계 크다 */
export const isMilestoneLevel = (level: number): boolean => level > 0 && level % 10 === 0;

type MomentSource = Pick<Player, 'loc' | 'level' | 'relics' | 'fieldMap' | 'stats'> | null | undefined;

/** 등반 하나 — 지도 한 장이다. 지도가 없는 곳은 지역이고, 심연은 층마다 다르다. */
export const getClimbKey = (player: MomentSource): string => {
    const field = player?.fieldMap;
    if (field && field.loc === player?.loc) return `${field.loc}:${field.seq}:${field.seed}`;
    return `${player?.loc ?? ''}:${player?.stats?.abyssFloor ?? 0}`;
};

/** 중간 크기의 순간이 일어났는지 견주는 값 — 커진 때만 순간이다(레벨 · 이번 등반의 축복 · 가진 유물). 싸우는 동안 빌린 유물은 얻은 것이 아니다. */
export interface MediumMomentMark { level: number; blessings: number; relics: number }
export const getMediumMomentMark = (player: MomentSource): MediumMomentMark => ({
    level: player?.level ?? 0,
    blessings: getClimbBlessings(player).length,
    relics: countOwnedRelics(player?.relics),
});
export const isMediumMoment = (prev: MediumMomentMark, next: MediumMomentMark): boolean => (
    prev.level > 0 && (next.level > prev.level || next.blessings > prev.blessings || next.relics > prev.relics)
);

/** 지도 위에서 보이는 중간 크기의 순간 하나 — `level`은 레벨이 올랐을 때만이다(주인공 자리에서 빛이 터진다) */
export interface MediumMoment { readonly serial: number; readonly level: number | null }
export interface MediumMomentTracking {
    readonly mark: MediumMomentMark;
    readonly epoch: number;
    /** 일어났지만 아직 보이지 않은 순간 — 그 등반의 지도가 드러나면 보인다 */
    readonly waiting: { readonly climbKey: string; readonly level: number | null } | null;
    readonly moment: MediumMoment | null;
    readonly serial: number;
}
export interface MediumMomentInput {
    readonly mark: MediumMomentMark;
    readonly epoch: number;
    /** 지금 등반(`getClimbKey`) — 걷는 지도가 없으면 null */
    readonly climbKey: string | null;
    /** 지도가 다 드러나 걸을 수 있다 — 전투 무대 · 결과 카드 · 시트가 덮고 있지 않다 */
    readonly clear: boolean;
}

export const startMediumMoments = (mark: MediumMomentMark, epoch: number): MediumMomentTracking => ({ mark, epoch, waiting: null, moment: null, serial: 0 });

/**
 * 순간의 기억을 한 렌더 앞으로 — 바뀐 것이 없으면 같은 객체다. 레벨은 거의 언제나 전투에서 오르고 그때 지도는 내려가 있으므로(처치 순간 → 결과 카드),
 * 지도가 다시 드러날 때까지 기다렸다가 한 번 보인다. 그 사이에 겹친 것은 하나로 합친다. 등반이 바뀌었거나 복원이면 버린다.
 */
export const advanceMediumMoment = (current: MediumMomentTracking, { mark, epoch, climbKey, clear }: MediumMomentInput): MediumMomentTracking => {
    if (epoch !== current.epoch) return { mark, epoch, waiting: null, moment: null, serial: current.serial };
    const last = current.mark;
    const kept = current.waiting?.climbKey === climbKey ? current.waiting : null;
    const waiting = climbKey !== null && isMediumMoment(last, mark)
        ? { climbKey, level: mark.level > last.level ? mark.level : kept?.level ?? null }
        : kept;
    if (waiting && clear) {
        const serial = current.serial + 1;
        return { mark, epoch, waiting: null, moment: { serial, level: waiting.level }, serial };
    }
    const sameMark = mark.level === last.level && mark.blessings === last.blessings && mark.relics === last.relics;
    return sameMark && waiting === current.waiting ? current : { ...current, mark, waiting };
};

/** 전직한 순간인가 — 새 여정(사망 · 계승)이 직업을 처음으로 돌린 것은 전직이 아니다. */
export const isPromotion = (prevJob: string | null | undefined, job: string | null | undefined): boolean => (
    Boolean(prevJob && job && prevJob !== job && DB.CLASSES[prevJob]?.next?.includes(job))
);
