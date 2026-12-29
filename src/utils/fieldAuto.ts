import { BALANCE } from '../data/constants';
import { MSG } from '../data/messages';
import { isFieldNodeAutoResumable } from '../systems/fieldNodeState';
import type { FieldMapState } from '../types/fieldMap';
import type { FieldNodeLayout } from '../types/fieldNodeMap';
import type { Player } from '../types/player';
import { getAutoExploreHpStopRatio, isAutoExploreUnlocked, type AutoExploreStopReason } from './autoExplore';
import { getProtocolDayKey } from './protocolCycle';

/**
 * 지역 지도 자동 탐험의 쓸 수 있음 판정(설계 docs/OVERWORLD_WALK_DESIGN_2026-11.md §7) — 리듀서(`FIELD_AUTO_START`)와 지도 화면
 * 단추가 같이 읽는다. 횟수 기록은 계정 범위 `stats.fieldAutoRuns`, 클리어 기록은 여정 범위 `fieldClearedRegions`다.
 * 하루 횟수는 무료 `FIELD_AUTO_RUNS_PER_DAY`번, 그 뒤 골드 `FIELD_AUTO_EXTRA_GOLD_RUNS`번, 그 뒤 크리스탈
 * `FIELD_AUTO_EXTRA_CRYSTAL_COSTS`(한 번마다 값)다 — 그날 몇 번째로 새 지도를 시작하는지가 값을 정한다(`used`만 센다).
 */

export type FieldAutoLockReason = 'uncleared' | 'no_runs' | 'no_gold' | 'no_crystal';

/** 다음 새 자동 탐험의 값 — 무료면 null */
export interface FieldAutoCost {
    currency: 'gold' | 'crystal';
    amount: number;
}

export interface FieldAutoAvailability {
    /** 지금 지도에서 이어 가기(횟수를 쓰지 않는다) */
    resumable: boolean;
    /** 오늘 남은 무료 횟수 */
    left: number;
    /** 하루 무료 횟수 */
    total: number;
    /** 다음 새 자동 탐험의 값(무료면 null, 오늘 더 살 수 없으면 null이고 `lock`이 'no_runs') */
    cost: FieldAutoCost | null;
    lock: FieldAutoLockReason | null;
}

/** 그날 `used`번 쓴 뒤 다음 한 번의 값 — 무료면 null, 오늘 더는 없으면 undefined */
export const getFieldAutoRunCost = (used: number, level: number): FieldAutoCost | null | undefined => {
    const free = BALANCE.FIELD_AUTO_RUNS_PER_DAY;
    if (used < free) return null;
    const goldRuns = BALANCE.FIELD_AUTO_EXTRA_GOLD_RUNS;
    if (used < free + goldRuns) {
        return { currency: 'gold', amount: Math.max(1, Math.trunc(level) || 1) * BALANCE.FIELD_AUTO_EXTRA_GOLD_PER_LEVEL };
    }
    const crystal = BALANCE.FIELD_AUTO_EXTRA_CRYSTAL_COSTS[used - free - goldRuns];
    return crystal === undefined ? undefined : { currency: 'crystal', amount: crystal };
};

/** 그 값을 낼 수 있는가 — 골드는 `gold`, 크리스탈은 `premiumCurrency` */
export const canPayFieldAutoCost = (player: Pick<Player, 'gold' | 'premiumCurrency'>, cost: FieldAutoCost): boolean => (
    cost.currency === 'gold' ? (player.gold || 0) >= cost.amount : (player.premiumCurrency || 0) >= cost.amount
);

/** 오늘 쓴 자동 탐험 횟수 — 날짜가 바뀌었으면 0 */
export const getFieldAutoRunsUsed = (player: Pick<Player, 'stats'>, now: number): number => {
    const record = player.stats?.fieldAutoRuns;
    if (!record || record.day !== getProtocolDayKey(new Date(now))) return 0;
    return Math.max(0, Math.trunc(Number(record.used) || 0));
};

/**
 * 이 지도에서 자동 탐험을 이어 갈 수 있다 — 자동으로 시작한 지도이고 아직 꼭대기 마당에 닿지 않았다(설계 NODE_MAP_RULES §6).
 * 끝난 탐험을 다시 켜면 새 지도를 만들고 횟수를 쓴다 — 멈춘 탐험을 다시 켜면 횟수를 쓰지 않는다.
 */
export const isFieldAutoResumable = (field: FieldMapState | null | undefined, layout: FieldNodeLayout | null): boolean => (
    isFieldNodeAutoResumable(field, layout)
);

export const getFieldAutoAvailability = (
    player: Pick<Player, 'stats' | 'fieldClearedRegions' | 'level' | 'gold' | 'premiumCurrency'>,
    loc: string,
    field: FieldMapState | null | undefined,
    layout: FieldNodeLayout | null,
    now: number,
): FieldAutoAvailability => {
    const total = BALANCE.FIELD_AUTO_RUNS_PER_DAY;
    const used = getFieldAutoRunsUsed(player, now);
    const left = Math.max(0, total - used);
    const nextCost = getFieldAutoRunCost(used, player.level || 1);
    const cost = nextCost ?? null;
    const resumable = isFieldAutoResumable(field, layout);
    const cleared = (player.fieldClearedRegions || []).includes(loc);
    const lock: FieldAutoLockReason | null = resumable ? null
        : !cleared ? 'uncleared'
            : nextCost === undefined ? 'no_runs'
                : cost && !canPayFieldAutoCost(player, cost) ? (cost.currency === 'gold' ? 'no_gold' : 'no_crystal')
                    : null;
    return { resumable, left, total, cost: resumable ? null : cost, lock };
};

export const getFieldAutoLockText = (lock: FieldAutoLockReason, cost?: FieldAutoCost | null): string => {
    if (lock === 'uncleared') return MSG.FIELD_AUTO_LOCKED_UNCLEARED;
    if (lock === 'no_gold') return MSG.FIELD_AUTO_LOCKED_NO_GOLD(cost?.amount ?? 0);
    if (lock === 'no_crystal') return MSG.FIELD_AUTO_LOCKED_NO_CRYSTAL(cost?.amount ?? 0);
    return MSG.FIELD_AUTO_LOCKED_NO_RUNS;
};

/** 자동 탐험 단추 글 — 무료면 남은 횟수, 아니면 값 */
export const getFieldAutoButtonText = (auto: Pick<FieldAutoAvailability, 'left' | 'total' | 'cost' | 'resumable'>): string => {
    if (auto.resumable || !auto.cost) return MSG.FIELD_AUTO_BUTTON(auto.left, auto.total);
    return auto.cost.currency === 'gold'
        ? MSG.FIELD_AUTO_BUTTON_GOLD(auto.cost.amount)
        : MSG.FIELD_AUTO_BUTTON_CRYSTAL(auto.cost.amount);
};

/** 자동 탐험이 멈춘 이유 한 줄 — 행동을 권하지 않는다(Wave 88). */
export const getFieldAutoStopText = (
    reason: AutoExploreStopReason | 'manual' | 'hidden',
    player: Parameters<typeof getAutoExploreHpStopRatio>[0],
): string => {
    if (reason === 'manual') return MSG.FIELD_AUTO_STOPPED_MANUAL;
    if (reason === 'hp_low') return MSG.FIELD_AUTO_STOPPED(MSG.FIELD_AUTO_STOP_HP_LOW(Math.round(getAutoExploreHpStopRatio(player) * 100)));
    return MSG.FIELD_AUTO_STOPPED(MSG.FIELD_AUTO_STOP_REASON[reason]);
};

/*
 * 자동 걷기(오버월드 3단계 → 2026-12-29 지도 전체) — 하루 횟수가 없고 첫 전직 뒤에 쓴다(연속 탐험 H1과 같은 자격). 걸음은
 * `planFieldSweep`(순수), 조우는 H1 판정(`getAutoExploreStep`) 그대로다.
 */

/** 자동 걷기를 쓸 수 있는가 — 연속 탐험(H1)과 같은 첫 전직 조건 */
export const isFieldAutoWalkUnlocked = (player: Pick<Player, 'job'> | null | undefined): boolean => isAutoExploreUnlocked(player);

/** 자동 걷기가 끝난 지도 쪽 이유 — 지도를 다 돌고 꼭대기에 닿음 · 더 걸을 곳 없음 */
export type FieldWalkStopReason = 'stuck' | 'summit';

/**
 * 꺼지지 않고 기다리는 까닭(2026-12-29, WILD_WALK_PLAN §2) — 플레이어가 고르거나 싸울 차례다. 끝나면 이어 걷는다. 여기 없는 까닭(생명 · 기력 · 가방 ·
 * 쓰러짐 …)은 자동을 끈다.
 */
const HOLD_REASONS: ReadonlySet<AutoExploreStopReason> = new Set<AutoExploreStopReason>([
    'mode', 'event', 'relic_choice', 'decision_card', 'boss', 'elite', 'champion', 'not_one_shot', 'status',
]);

export const isFieldAutoHold = (reason: AutoExploreStopReason): boolean => HOLD_REASONS.has(reason);

/** 싸움을 플레이어에게 넘기는 한 줄 — 까닭과 이어 걷는다는 사실만 말한다(Wave 88: 권하지 않는다). */
export const getFieldAutoHeldText = (reason: AutoExploreStopReason): string => (
    MSG.FIELD_AUTO_HELD(MSG.FIELD_AUTO_HELD_REASON[reason] ?? MSG.FIELD_AUTO_HELD_REASON.not_one_shot ?? '')
);

/** 자동 걷기가 멈춘 이유 한 줄 — 행동을 권하지 않는다(Wave 88). 조우 판정의 이유는 자동 탐험과 같은 낱말을 쓴다. */
export const getFieldWalkStopText = (
    reason: FieldWalkStopReason | AutoExploreStopReason | 'manual' | 'hidden',
    player: Parameters<typeof getAutoExploreHpStopRatio>[0],
): string => {
    if (reason === 'manual') return MSG.FIELD_WALK_STOPPED_MANUAL;
    if (reason === 'hp_low') return MSG.FIELD_WALK_STOPPED(MSG.FIELD_AUTO_STOP_HP_LOW(Math.round(getAutoExploreHpStopRatio(player) * 100)));
    if (reason === 'stuck' || reason === 'summit') {
        return MSG.FIELD_WALK_STOPPED(MSG.FIELD_WALK_STOP_REASON[reason]);
    }
    return MSG.FIELD_WALK_STOPPED(MSG.FIELD_AUTO_STOP_REASON[reason]);
};
