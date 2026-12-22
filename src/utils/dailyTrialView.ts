import { BALANCE } from '../data/constants';
import { MSG } from '../data/messages';
import {
    buildDailyTrialPlayer,
    getDailyTrialPlan,
    readDailyTrialLedger,
    type DailyTrialPlan,
} from '../systems/dailyTrial';
import type { DailyTrialDay, DailyTrialRecord, Item, Player, Relic } from '../types';
import { getRelicDisplayName } from './relicPresentation';

/**
 * 오늘의 시련 입구 화면의 뷰모델 — 조건 줄은 실제 시작 플레이어(`buildDailyTrialPlayer`)에서 만든다(화면과 시작이 갈라지지 않는다).
 * 조건 · 기록을 말할 뿐 권하지 않는다.
 */

export interface DailyTrialConditionRow {
    key: 'region' | 'job' | 'gear' | 'relics' | 'supplies';
    label: string;
    values: string[];
    /** `values`와 같은 순서의 그림 — 장비 · 소모품 · 유물 줄에만 있다. */
    art?: DailyTrialArt[];
}

export type DailyTrialArt = { kind: 'item'; item: Item } | { kind: 'relic'; relic: Relic };

export interface DailyTrialView {
    plan: DailyTrialPlan;
    rows: DailyTrialConditionRow[];
    tries: number;
    best: DailyTrialRecord | null;
    /** 오늘을 뺀 지난 기록 — 최근 날부터 */
    history: DailyTrialDay[];
}

const getGearName = (item: Item | null | undefined): string[] => (
    item?.name ? [MSG.DAILY_TRIAL_GEAR_NAME(item.name, Number(item.enhance) || 0)] : []
);

const countByName = (items: readonly Item[]): Array<{ item: Item; label: string }> => {
    const counts = new Map<string, { item: Item; count: number }>();
    for (const item of items) {
        if (item.name) counts.set(item.name, { item, count: (counts.get(item.name)?.count ?? 0) + 1 });
    }
    return [...counts].map(([name, { item, count }]) => ({ item, label: MSG.DAILY_TRIAL_SUPPLY(name, count) }));
};

const toItemArt = (item: Item): DailyTrialArt => ({ kind: 'item', item });

export const getDailyTrialView = (initialPlayer: Player, player: Player, dayKey: string): DailyTrialView => {
    const plan = getDailyTrialPlan(dayKey);
    const start = buildDailyTrialPlayer(initialPlayer, player, dayKey);
    const days = readDailyTrialLedger(player.stats).days;
    const today = days.find((entry) => entry.day === dayKey);
    const past = days.filter((entry) => entry.day !== dayKey).slice(-BALANCE.DAILY_TRIAL_HISTORY_DAYS);
    const gear = [start.equip?.weapon, start.equip?.armor, start.equip?.offhand].filter((item): item is Item => Boolean(item?.name));
    const relics = start.relics || [];
    const supplies = countByName(start.inv || []);
    return {
        plan,
        rows: [
            { key: 'region', label: MSG.DAILY_TRIAL_COND_REGION, values: [plan.region] },
            { key: 'job', label: MSG.DAILY_TRIAL_COND_JOB, values: [plan.job, MSG.DAILY_TRIAL_COND_LEVEL(plan.level)] },
            {
                key: 'gear',
                label: MSG.DAILY_TRIAL_COND_GEAR,
                values: gear.flatMap(getGearName),
                art: gear.map(toItemArt),
            },
            {
                key: 'relics',
                label: MSG.DAILY_TRIAL_COND_RELICS,
                values: relics.map((relic) => getRelicDisplayName(relic.name)),
                art: relics.map((relic) => ({ kind: 'relic', relic })),
            },
            {
                key: 'supplies',
                label: MSG.DAILY_TRIAL_COND_SUPPLIES,
                values: supplies.map((supply) => supply.label),
                art: supplies.map((supply) => toItemArt(supply.item)),
            },
        ],
        tries: today?.tries ?? 0,
        best: today?.best ?? null,
        history: past.reverse(),
    };
};
