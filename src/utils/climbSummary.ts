import { MSG } from '../data/messages.js';
import { getClimbBlessingName, getClimbBlessings } from '../systems/climbBlessing.js';
import { readClimbRecord } from '../systems/climbRecord.js';
import { isForestSliceActive } from '../systems/forestSlice.js';
import type { Player } from '../types/index.js';

/**
 * 등반 결산의 뷰모델(2026-12-28 숲 조각, FOREST_SLICE_SPEC §6-4) — 꼭대기 고르기 화면의 위쪽이 그린다. 0인 줄은 만들지 않는다.
 * 순수 함수이고 게임 판정은 이것을 읽지 않는다.
 */

export type ClimbSummaryLineId = 'blessings' | 'worst' | 'broken' | 'guarded' | 'fights' | 'slashes' | 'guardian';

export interface ClimbSummaryLine {
    readonly id: ClimbSummaryLineId;
    readonly text: string;
}

type ClimbSummaryPlayer = Pick<Player, 'settings' | 'loc' | 'trialRun' | 'fieldMap'> | null | undefined;

/** 이번 등반의 축복 이름(고른 순서) — 지도와 전투의 작은 표시가 읽는다. 숲 조각이 서지 않으면 비어 있다. */
export const getMapBlessingNames = (player: ClimbSummaryPlayer): string[] => (
    isForestSliceActive(player) ? getClimbBlessings(player).map(getClimbBlessingName) : []
);

export const getClimbSummary = (player: ClimbSummaryPlayer): ClimbSummaryLine[] => {
    const field = player?.fieldMap;
    if (!field || field.loc !== player?.loc || !isForestSliceActive(player)) return [];
    const record = readClimbRecord(field);
    const blessings = getClimbBlessings(player);
    const lines: Array<ClimbSummaryLine | null> = [
        blessings.length > 0 ? { id: 'blessings', text: MSG.CLIMB_SUMMARY_BLESSINGS(blessings.map(getClimbBlessingName)) } : null,
        record.worst ? { id: 'worst', text: MSG.CLIMB_SUMMARY_WORST(record.worst.hpPct, record.worst.foe) } : null,
        record.broken > 0 ? { id: 'broken', text: MSG.CLIMB_SUMMARY_BROKEN(record.broken) } : null,
        record.guarded > 0 ? { id: 'guarded', text: MSG.CLIMB_SUMMARY_GUARDED(record.guarded) } : null,
        record.fights > 0 ? { id: 'fights', text: MSG.CLIMB_SUMMARY_FIGHTS(record.fights) } : null,
        record.slashes > 0 ? { id: 'slashes', text: MSG.CLIMB_SUMMARY_SLASHES(record.slashes) } : null,
        record.guardian === 'won' || record.guardian === 'fled' ? { id: 'guardian', text: MSG.CLIMB_SUMMARY_GUARDIAN[record.guardian] } : null,
    ];
    return lines.filter((line): line is ClimbSummaryLine => line !== null);
};
