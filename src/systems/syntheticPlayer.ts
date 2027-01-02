import type { Item, Player } from '../types/index.js';
import { makeItem } from '../utils/gameUtils.js';
import type { RandomSource } from '../utils/seededRandom.js';
import { getJobGearPool } from '../utils/wanderingMerchant.js';
import { CombatEngine } from './CombatEngine.js';

/**
 * 세이브에서 오지 않는 플레이어를 세울 때 쓰는 조각 — 오늘의 시련(`systems/dailyTrial.ts`)과 비무(`systems/duel.ts`)가 함께 쓴다.
 */

const byScore = (left: Item, right: Item) => (Number(right.val) || 0) - (Number(left.val) || 0)
    || (String(left.name) < String(right.name) ? -1 : 1);

/** 그 등급에 쓸 장비가 없는 직업은 한 등급씩 내려 찾는다(성직자 · 무당은 4등급 상점 장비가 없다). */
export const pickGear = (job: string, tier: number, accepts: (item: Item) => boolean, rng: RandomSource): Item | null => {
    for (let current = tier; current >= 1; current -= 1) {
        const pool = getJobGearPool(job, current).filter(accepts).sort(byScore);
        if (pool.length > 0) return makeItem(pool[Math.floor(rng() * pool.length)], rng, () => 0);
    }
    return null;
};

/** 레벨 1부터 실제 레벨업 규칙으로 올린다 — 공격력 · 방어력 · 경험 요구량이 본편 성장과 같다. */
export const raiseToLevel = (player: Player, level: number): Player => {
    let current = player;
    while ((current.level || 1) < level) {
        const needed = Math.max(1, (current.nextExp || 1) - (current.exp || 0));
        const next = CombatEngine.applyExpGain(current, needed).updatedPlayer;
        if ((next.level || 1) <= (current.level || 1)) break;
        current = next;
    }
    return current;
};
