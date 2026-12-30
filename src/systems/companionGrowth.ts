import { COMPANION_GROWTH, COMPANION_NAMES, GROWTH_TEXT } from '../data/companionLife.js';
import type { Player } from '../types/index.js';
import { deriveSeed } from '../utils/seededRandom.js';
import { getActiveCompanion, getMetCompanions } from './companion.js';

/**
 * 길동무의 자람(2026-12-31, COMPANION_LOOP_SPEC §7.2) — 함께 꼭대기에 닿은 지도의 수(`player.companions.climbs`)가 단계와 이름을 정한다. 이름은 저장하지
 * 않는다. 여정 · 종의 해시라 같은 여정에서는 언제나 같다. 게임 난수 · 능력치를 건드리지 않고, 길동무와 함께 사망 · 계승에서 사라진다.
 */

type GrowthHolder = Partial<Pick<Player, 'companions' | 'trialRun' | 'stats' | 'meta'>> | null | undefined;

/** 이 종과 함께 꼭대기에 닿은 지도의 수 — 모르는 값은 0이다 */
export const getCompanionClimbs = (player: GrowthHolder, species: string): number => {
    const climbs: unknown = player?.companions?.climbs;
    if (!climbs || typeof climbs !== 'object' || !Object.hasOwn(climbs, species)) return 0;
    const count = (climbs as Record<string, unknown>)[species];
    return typeof count === 'number' && Number.isInteger(count) && count > 0 ? count : 0;
};

/** 자란 단계 — 0(처음) · 1(이름을 얻음) · 2 */
export const getCompanionStage = (player: GrowthHolder, species: string): number => {
    const climbs = getCompanionClimbs(player, species);
    return COMPANION_GROWTH.filter((step) => climbs >= step.climbs).length;
};

/** 그림의 크기(처음이 1) */
const getCompanionScale = (player: GrowthHolder, species: string): number => {
    const stage = getCompanionStage(player, species);
    return stage === 0 ? 1 : COMPANION_GROWTH[stage - 1].scale;
};

/** 길동무의 모습 — 자란 만큼의 크기와 데려올 때의 색(§7.3) */
export interface CompanionLook {
    readonly scale: number;
    readonly tinted: boolean;
}

/** 이 종의 모습 — 길 · 마을 · 전투 무대가 함께 읽는다 */
export const getCompanionLook = (player: GrowthHolder, species: string): CompanionLook => {
    const tinted: unknown = player?.companions?.tinted;
    return { scale: getCompanionScale(player, species), tinted: Array.isArray(tinted) && tinted.includes(species) };
};

/** 지금 함께 걷는 길동무 */
export const getWalkingCompanion = (player: GrowthHolder): { name: string; look: CompanionLook } | null => {
    const name = getActiveCompanion(player);
    return name === null ? null : { name, look: getCompanionLook(player, name) };
};

/** 데려온 순서대로 이름을 하나씩 정한다 — 순서는 뒤에만 늘어나므로 먼저 정한 이름이 바뀌지 않고, 겹치면 다음 이름이다 */
const planNames = (player: GrowthHolder): ReadonlyMap<string, string> => {
    const startedAt = player?.stats?.currentRun?.startedAt;
    const journey = typeof startedAt === 'number' && Number.isFinite(startedAt) ? startedAt : 0;
    const plan = new Map<string, string>();
    const taken = new Set<string>();
    for (const species of getMetCompanions(player)) {
        if (taken.size === COMPANION_NAMES.length) taken.clear();
        let index = deriveSeed(0, 'companion-name', journey, species) % COMPANION_NAMES.length;
        while (taken.has(COMPANION_NAMES[index])) index = (index + 1) % COMPANION_NAMES.length;
        taken.add(COMPANION_NAMES[index]);
        plan.set(species, COMPANION_NAMES[index]);
    }
    return plan;
};

/** 얻은 이름 — 아직 자라지 않았으면 null */
export const getCompanionName = (player: GrowthHolder, species: string): string | null => (
    getCompanionStage(player, species) === 0 ? null : planNames(player).get(species) ?? null
);

/** 부르는 말 — 이름이 있으면 종과 함께, 없으면 종만이다 */
export const getCompanionCall = (player: GrowthHolder, species: string): string => GROWTH_TEXT.CALL(species, getCompanionName(player, species));

/** 함께 꼭대기에 닿았다 — 길동무가 없으면 같은 참조다. 지도 한 장에 한 번 부르는 것은 부르는 쪽(처음 밟은 꼭대기)이 지킨다 */
export const countCompanionClimb = <T extends Player>(player: T): T => {
    const active = getActiveCompanion(player);
    if (!active || !player.companions) return player;
    const climbs = { ...player.companions.climbs, [active]: getCompanionClimbs(player, active) + 1 };
    return { ...player, companions: { ...player.companions, climbs } };
};

export interface CompanionGrowthStep {
    readonly species: string;
    readonly kind: 'named' | 'grown';
}

/** 직전 → 지금 사이에 단계가 오른 길동무 — 무대 알림과 기록 줄이 함께 읽는다 */
export const getCompanionGrowth = (prev: GrowthHolder, next: GrowthHolder): CompanionGrowthStep[] => {
    if (prev?.companions === next?.companions) return [];
    return getMetCompanions(next).flatMap((species): CompanionGrowthStep[] => {
        const [before, after] = [getCompanionStage(prev, species), getCompanionStage(next, species)];
        return after > before ? [{ species, kind: before === 0 ? 'named' : 'grown' }] : [];
    });
};
