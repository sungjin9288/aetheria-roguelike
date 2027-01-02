import { BALANCE } from '../data/constants';
import { DB } from '../data/db';
import { isSignatureItem } from '../data/signatureItems';
import type { DimensionGraveRef } from '../types/session';
import type { GameMap } from '../types/map';
import type { Item } from '../types/item';
import type { Player } from '../types/player';
import { canEquip } from '../utils/equipmentValidation';
import { findItemByName } from '../utils/gameUtils';
import { createDomainRandom, type RandomSource } from '../utils/seededRandom';
import { getJobGearPool, getUsableGearTier } from '../utils/wanderingMerchant';
import { getFieldRegionConsumables, getFieldRegionMaterials } from './fieldChest';

/**
 * 다른 차원의 묘비 앞의 기도(2026-12-30 소유자 결정 "싸워서 얻지 말고 기도로" · "골드가 제일 높고 재료 소모품까지 한 묶음, 일반 장비 · 고급 장비
 * 순으로 확률을 더 낮춘다") — 네 묶음 가운데 하나를 받는다. 확률은 `BALANCE.DIMENSION_GRAVE_PRAYER_CHANCES`다.
 *
 * 추첨은 탐험 수 · 묘비 · 지역의 도메인 난수다: 게임 난수를 쓰지 않고, 다시 불러와도 같은 것이 나온다. 그 묘비의 유품이 뽑힌 묶음에 맞고
 * 지금 쓸 수 있으면 유품을 준다. 아니면 같은 묶음에서 쓸 수 있는 것을 고른다 — 묘비 문서는 남이 쓴 데이터라 이름만 쓰고, 확률은 움직이지 못한다.
 */
export type GravePrayerTier = keyof typeof BALANCE.DIMENSION_GRAVE_PRAYER_CHANCES;

export interface GravePrayerReward {
    tier: GravePrayerTier;
    /** 수입 규칙을 걸기 전의 골드 */
    gold: number;
    /** 카탈로그 이름 */
    items: string[];
    /** `items` 가운데 그 묘비의 유품 — 없으면 null */
    relic: string | null;
}

const TIER_ORDER: readonly GravePrayerTier[] = ['gold', 'supplies', 'gear', 'fineGear'];

const pick = <T>(pool: readonly T[], rng: RandomSource): T | null => (
    pool.length > 0 ? pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))] : null
);

const rollTier = (roll: number): GravePrayerTier => {
    let edge = 0;
    for (const tier of TIER_ORDER) {
        edge += BALANCE.DIMENSION_GRAVE_PRAYER_CHANCES[tier];
        if (roll < edge) return tier;
    }
    return 'gold';
};

const GEAR_TYPES: ReadonlySet<string> = new Set(['weapon', 'armor', 'shield']);
const isGear = (item: Item): boolean => GEAR_TYPES.has(String(item.type));

/** 이 유품이 들어가는 장비 묶음 — 착용할 수 없으면 null. 전설 각인과 착용 가능한 최고 등급은 고급이다. */
const getRelicGearTier = (relic: Item, player: Player): GravePrayerTier | null => {
    if (!isGear(relic) || !canEquip(relic, player, {}).ok) return null;
    const usable = getUsableGearTier(player.level);
    return isSignatureItem(relic) || (usable > 1 && (Number(relic.tier) || 1) >= usable) ? 'fineGear' : 'gear';
};

/** 일반 장비는 착용할 수 있는 최고 등급의 한 단계 아래, 고급 장비는 최고 등급에서 위력 상위 1/4이다. */
const pickGear = (tier: 'gear' | 'fineGear', player: Player, rng: RandomSource): string | null => {
    const usable = getUsableGearTier(player.level);
    const pool = getJobGearPool(player.job, tier === 'fineGear' ? usable : Math.max(1, usable - 1))
        .sort((a, b) => (Number(b.val) || 0) - (Number(a.val) || 0) || String(a.name).localeCompare(String(b.name)));
    const item = pick(tier === 'fineGear' ? pool.slice(0, Math.max(1, Math.ceil(pool.length / 4))) : pool, rng);
    return item ? String(item.name) : null;
};

const pickSupplies = (mapData: GameMap, relic: Item | null, rng: RandomSource): { items: string[]; relic: string | null } => {
    const consumables = getFieldRegionConsumables(mapData);
    const relicName = relic ? String(relic.name) : null;
    const relicIsMaterial = DB.ITEMS.materials.some((item) => item.name === relicName);
    // 소모품 유품은 이 지역 가격대의 것만 — 낮은 지역에서 후반 물약이 나오지 않는다
    const relicIsConsumable = relicName !== null && consumables.includes(relicName);
    const material = pick(getFieldRegionMaterials(mapData), rng);
    const consumable = pick(consumables, rng);
    return {
        items: [relicIsMaterial ? relicName : material, relicIsConsumable ? relicName : consumable].filter((name): name is string => Boolean(name)),
        relic: relicIsMaterial || relicIsConsumable ? relicName : null,
    };
};

const getPrayerGold = (player: Player): number => (
    (BALANCE.MONSTER_GOLD_BASE + Math.max(1, Number(player.level) || 1) * 2) * BALANCE.DIMENSION_GRAVE_PRAYER_GOLD_MULT
);

export const getGravePrayerReward = (player: Player, grave: DimensionGraveRef): GravePrayerReward => {
    const loc = String(player.loc || '');
    const rng = createDomainRandom(Number(player.stats?.explores) || 0, 'grave-prayer', grave.uid, loc);
    const tier = rollTier(rng());
    const goldReward: GravePrayerReward = { tier: 'gold', gold: getPrayerGold(player), items: [], relic: null };
    if (tier === 'gold') return goldReward;
    const relic = findItemByName(grave.itemName) ?? null;
    if (tier === 'supplies') {
        const mapData: GameMap | undefined = DB.MAPS[loc];
        const supplies = mapData ? pickSupplies(mapData, relic, rng) : null;
        return supplies && supplies.items.length > 0 ? { tier, gold: 0, ...supplies } : goldReward;
    }
    if (relic && getRelicGearTier(relic, player) === tier) {
        return { tier, gold: 0, items: [String(relic.name)], relic: String(relic.name) };
    }
    const gear = pickGear(tier, player, rng);
    return gear ? { tier, gold: 0, items: [gear], relic: null } : goldReward;
};
