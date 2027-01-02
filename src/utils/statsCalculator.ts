import { CONSTANTS, BALANCE } from '../data/constants.js';
import type { EquipSlots, Player, Relic, RelicSynergy, RelicValByEffect } from "../types/index.js";
import { DB } from '../data/db.js';
import { getActiveRelicSynergies, relicNumber } from '../data/relics.js';
import { getEquipmentProfile, getItemEnhanceBonus, getWeaponHands, isMagicWeapon, isShield } from './equipmentUtils.js';
import { getRunBuildProfile, getTraitBonus, getTraitProfile } from './runProfileUtils.js';
import { getTitlePassive, getPassiveSkillBonuses } from './gameUtils.js';
import type { TitlePassive } from '../data/titles.js';
import { computeSignatureSetBonus } from './signatureSetBonus.js';
import { getRampedMetaAtk } from '../systems/metaBonusRamp.js';
import { getJobOutfitAffinity } from './jobOutfitAffinity.js';
import { resolveHpDrainAtkRelic } from './hpDrainAtkRelic.js';
import { getEquipmentPassives } from './equipmentPassives.js';
import { getEquipEnhanceBranchRatios } from './enhanceBranch.js';
import { isForestSliceActive } from '../systems/sliceRegion.js';
import { getRampedEliteTitleBonus } from './eliteTitles.js';
import { getRampedStoryFlat } from './permanentStatSources.js';

// cycle 449: 물리 elem 필터 제거 — items.ts elem 값에 '물리' / 'physical' 0건.
//   weaponElem 있는 무기는 항상 magic elem이라 필터 redundant.
//   isMagic 체크는 `weaponElem`(truthy)로 단순화.
const MAGIC_JOBS = ['마법사', '아크메이지', '흑마법사', '성직자', '대마법사', '무당', '시간술사'];

/**
 * @param {object} equip
 * @returns {{ atkMult: number, defMult: number, hpMult: number, activeSet: object | null }}
 */
const computeSetBonus = (equip: EquipSlots) => {
    const prefixes = [
        equip.weapon?.prefixName,
        equip.armor?.prefixName,
        equip.offhand?.prefixName,
    ].filter(Boolean) as string[];

    if (prefixes.length < 2) {
        return { atkMult: 1, defMult: 1, hpMult: 1, activeSet: null };
    }

    const counts = prefixes.reduce((acc: Record<string, number>, p: string) => ({ ...acc, [p]: (acc[p] || 0) + 1 }), {});
    const setName = Object.keys(counts).find((k) => counts[k] >= 2);
    if (!setName) return { atkMult: 1, defMult: 1, hpMult: 1, activeSet: null };

    const setData = DB.ITEMS.sets?.find((s) => s.prefix === setName);
    if (!setData?.setBonus) return { atkMult: 1, defMult: 1, hpMult: 1, activeSet: null };

    return {
        atkMult: setData.setBonus.atkMult || 1,
        defMult: setData.setBonus.defMult || 1,
        hpMult: setData.setBonus.hpMult || 1,
        activeSet: setData,
    };
};

/**
 * @param {object} stats player.stats
 * @returns {{ atk: number, def: number, hp: number }}
 */
const computeCodexBonus = (stats: Player['stats']) => {
    let atk = 0;
    let def = 0;
    let hp = 0;
    const registry = stats?.killRegistry || {};
    Object.values(registry).forEach((kills: number) => {
        if (kills >= 10) hp += 5;
        if (kills >= 50) def += 1;
        if (kills >= 100) atk += 1;
    });
    atk += (stats?.codexBonusAtk || 0);
    def += (stats?.codexBonusDef || 0);
    hp += (stats?.codexBonusHp || 0);
    return { atk, def, hp };
};

/**
 * @param {Array<object>} relics
 * @param {object} player
 * @param {boolean} hasOffhandWeapon
 * @returns {object} relic-derived multipliers and flat bonuses
 */
const computeRelicBonuses = (relics: Relic[], player: Player, hasOffhandWeapon: boolean) => {
    const hpRatio = (player.hp ?? 0) / Math.max(1, player.maxHp ?? 1);
    const hpDrainAtkRelic = resolveHpDrainAtkRelic(relics);

    // 'kill_stack_atk' (허공의 왕좌) — 원정 단위 누적치(adventureRelicBonuses)를 atkFlat에 합산.
    const killStackAtk = player.adventureRelicBonuses?.killStackAtk || 0;

    const atkFlat = relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'kill_stack_atk') return acc + killStackAtk;
        if (r.effect === 'glass_cannon') return acc + r.val.atk;
        if (r.effect === 'ancient_power') return acc + r.val.atk;
        if (r.effect === 'omega') return acc + r.val;
        if (r.effect === 'cursed_power') return acc + r.val.atk;
        if (r.effect === 'battle_start_atk') return acc + (r.val || 0);
        if (r.effect === 'triple_up') return acc + (r.atkVal || 0);
        // cycle 149: 'genesis' (창세의 핵) — 전 스탯 statBonus 다중 적용. 매 턴 회복은 별도 사이클.
        if (r.effect === 'genesis') return acc + (r.val?.statBonus || 0);
        if (r.effect === 'low_hp_atk') {
            // 구형 스냅샷 호환: low_hp_atk의 val이 dict가 아니라 배율 number이던 시절의
            //   세이브/픽스처가 남아 있다(tests/synergies-cycle.test.js:'berserker_rage').
            //   타입상 dict 단일이라 else 분기가 never가 되므로 legacy 유니온으로 되돌려 읽는다.
            const legacyVal = r.val as number | RelicValByEffect['low_hp_atk'];
            const threshold = typeof legacyVal === 'object' ? legacyVal.threshold : 0.3;
            const bonus = typeof legacyVal === 'object' ? legacyVal.bonus : (legacyVal - 1);
            if (hpRatio < threshold) return acc + bonus;
        }
        return acc;
    }, 0);

    const defFlat = relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'glass_cannon') return acc + r.val.def;
        // L-TODO(types) 잠재 버그: 'def_mult' effect를 가진 유물은 RELICS 67종에 없다(죽은 분기).
        //   RelicEffect 유니온화 이후 TS2367이 되므로 런타임 동등성 유지를 위해 string으로 비교한다.
        //   Wave 4 M: `||` 두 번째 항이 판별을 못 하므로 r이 좁혀지지 않는다 → relicNumber로 읽는다.
        //   stone_skin의 val은 데이터상 항상 number라 relicNumber(r) === r.val (accessors 테스트).
        if (r.effect === 'stone_skin' || (r.effect as string) === 'def_mult') return acc + relicNumber(r);
        if (r.effect === 'fortress') return acc + r.val.def;
        if (r.effect === 'omega') return acc + r.val;
        if (r.effect === 'triple_up') return acc + (r.defVal || 0);
        // cycle 149: 'genesis' (창세의 핵) — 전 스탯 statBonus DEF 적용.
        if (r.effect === 'genesis') return acc + (r.val?.statBonus || 0);
        // cycle 150: 'first_turn_evade' (그림자 망토) — DEF 부분 반영. 첫 턴 회피는 별도 사이클.
        if (r.effect === 'first_turn_evade') return acc + (typeof r.val === 'number' ? r.val : 0);
        return acc;
    }, 0);

    const hpMult = 1 + relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'fortress') return acc + r.val.hp;
        if (r.effect === 'omega') return acc + r.val;
        // cycle 149: 'titan' (타이탄의 허리띠) — HP +30% 보너스. 받는 치명타 피해 -50%는 별도 사이클.
        if (r.effect === 'titan') return acc + (r.val?.hp || 0);
        // cycle 149: 'genesis' (창세의 핵) — 전 스탯 statBonus HP 적용.
        if (r.effect === 'genesis') return acc + (r.val?.statBonus || 0);
        return acc;
    }, 0);

    const mpMult = 1 + relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'mp_mult') return acc + r.val;
        if (r.effect === 'omega') return acc + r.val;
        // 2026-10 Wave 56: 룬 왕관 "최대 기력 40% 증가" — 배율이다(이전에는 고정 +40).
        if (r.effect === 'triple_up') return acc + (r.mpVal || 0);
        return acc;
    }, 0);

    const critBonus = relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'ancient_power') return acc + r.val.crit;
        if (r.effect === 'omega') return acc + r.val;
        if (r.effect === 'dual_crit' && hasOffhandWeapon) return acc + (r.val || 0);
        // cycle 152: 'reflect_crit' (운명의 거울) — critBonus. 받은 피해 반사는 enemyAttack(Wave 56).
        if (r.effect === 'reflect_crit') return acc + (r.val?.critBonus || 0);
        return acc;
    }, 0);

    // 유물의 고정 기력 보정 — 룬 왕관이 배율로 옮겨 간 뒤로 지금은 없다(필드는 계약상 유지).
    const mpFlat = 0;

    return {
        atkFlat: atkFlat + (hpDrainAtkRelic?.atkBonus || 0),
        defFlat,
        hpMult,
        mpMult,
        critBonus,
        mpFlat,
    };
};

/**
 * @param {Array<object>} relics
 * @param {number} abyssFloor
 * @returns {{ atk: number, def: number, crit: number }}
 */
const computeAbyssRelicBonuses = (relics: Relic[], abyssFloor: number) => {
    const atk = relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'abyss_atk_scale') {
            const bonus = Math.min(r.val.maxBonus, Math.floor(abyssFloor / r.val.perFloors) * r.val.atkPer);
            return acc + bonus;
        }
        if (r.effect === 'abyss_floor_power' && abyssFloor >= r.val.minFloor) {
            return acc + r.val.atkBonus;
        }
        return acc;
    }, 0);

    const def = relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'abyss_floor_power' && abyssFloor >= r.val.minFloor) {
            return acc + r.val.defBonus;
        }
        return acc;
    }, 0);

    const crit = relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'abyss_crit_scale') {
            return acc + Math.min(r.val.maxBonus, Math.floor(abyssFloor / r.val.perFloors) * r.val.critPer);
        }
        return acc;
    }, 0);

    return { atk, def, crit };
};

/**
 * @param {Array<object>} relics
 * @param {number} totalKills
 * @returns {number}
 */
// 2026-10 Wave 56: 영혼 수집가 "얻은 뒤 50마리마다" — 유물 인스턴스가 센 처치 수(`kills`)를 쓴다. 계정 평생 처치 수
//   (`stats.kills`)를 쓰던 동안 오래된 계정은 줍자마자 공격력 수백을 얻었다(1,000킬 → 공격력 160 → 910).
const computeKillStackAtkBonus = (relics: Relic[]) =>
    relics.reduce((acc: number, r: Relic) => {
        if (r.effect === 'kill_stack') {
            const stacks = Math.floor((r.kills || 0) / (r.stackPer || 50));
            return acc + stacks * (r.stackVal || 25);
        }
        return acc;
    }, 0);

/**
 * @param {object} equip
 * @returns {{ atk: number, def: number }}
 */
const computeEnhanceBonus = (equip: EquipSlots) => {
    const weaponEnhance = equip.weapon?.enhance || 0;
    const armorEnhance = equip.armor?.enhance || 0;
    const offhandEnhance = equip.offhand?.enhance || 0;
    // cycle 264: offhand 슬롯 분기 — shield면 def 기여, weapon면 atk 기여 (dual-wield × 0.5).
    //   기존엔 모든 offhand가 atk × 0.5에 가산되어 방패 enhance가 atk를 늘리고 def는 0이던 회귀.
    //   ENHANCE_ITEM은 offhand shield도 enhance += 1 처리하므로 paired dispatch fix.
    const offhandIsShield = isShield(equip.offhand);
    const offhandAtkBonus = offhandIsShield
        ? 0
        : getItemEnhanceBonus(equip.offhand, offhandEnhance, 'offhand');
    const offhandDefBonus = offhandIsShield
        ? getItemEnhanceBonus(equip.offhand, offhandEnhance, 'offhand')
        : 0;

    const atk = getItemEnhanceBonus(equip.weapon, weaponEnhance, 'weapon') + offhandAtkBonus;
    const def = getItemEnhanceBonus(equip.armor, armorEnhance, 'armor') + offhandDefBonus;

    return { atk, def };
};

/**
 * @param {Array<object>} synergies
 * @param {object} preBuildStats
 * @param {number} hpRatio
 * @returns {{ atkMult: number, mpFlat: number, lowHpAtk: number, defMult: number }}
 */
const applySynergyBonuses = (synergies: RelicSynergy[], preBuildStats: { maxMp: number }, hpRatio: number) => {
    let atkMult = 1;
    let mpFlat = 0;
    let lowHpAtk = 0;
    // cycle 154: defMult — 'eternal_fortress' 시너지 (DEF +80%) 반영.
    let defMult = 1;
    // cycle 237: critBonus — 'primordial_wrath' 시너지 (critChance 0.25) 반영.
    let critBonus = 0;

    synergies.forEach((syn) => {
        // cycle 153: 시너지 effect-name 명시 매핑 — baseline 가드 통과 + 향후 분기 확장 지점.
        // 'vampire_lord' (atkMult 0.2), 'arcane_surge' (mpMult 0.3),
        // 'primordial_wrath' (lowHpAtk 0.8) 모두 bonus-key 기반으로 이미 functional.
        if (syn.bonus.atkMult) atkMult += syn.bonus.atkMult;
        if (syn.bonus.mpMult) mpFlat += Math.floor(preBuildStats.maxMp * syn.bonus.mpMult);
        if (syn.bonus.lowHpAtk && hpRatio < 0.4) lowHpAtk += syn.bonus.lowHpAtk;
        // cycle 154: 'eternal_fortress' (defMult 0.8) — 영원의 요새 — DEF 직접 배율.
        if (syn.bonus.effect === 'eternal_fortress' || syn.bonus.defMult) {
            defMult += (syn.bonus.defMult || 0);
        }
        // cycle 154: 'entropy_god' (chaosAtk 0.5) — 엔트로피의 신 — ATK 직접 배율 (atkMult로 합류).
        if (syn.bonus.effect === 'entropy_god' || syn.bonus.chaosAtk) {
            atkMult += (syn.bonus.chaosAtk || 0);
        }
        // cycle 237: 'primordial_wrath' (critChance 0.25) — 시너지 critChance를 baseCritChance에 합산.
        //   기존엔 dispatch path 0건이던 silent dead config.
        if (syn.bonus.critChance) {
            critBonus += syn.bonus.critChance;
        }
    });

    return { atkMult, mpFlat, lowHpAtk, defMult, critBonus };
};

/**
 * 2026-09 Wave 50(소유자 결정 "조합에 단점을 붙인다"): 활성 조합의 대가를 곱으로 모은다 — 강하지만 위험한 조합.
 * 공격력 · 방어력은 이 파일의 최종 값에, 받는 피해는 적 공격(`enemyAttack`) · 도주 실패(`attemptEscape`)가 곱한다.
 */
const applySynergyDrawbacks = (synergies: RelicSynergy[]) => synergies.reduce((acc, syn) => {
    const { stat, pct } = syn.drawback;
    if (stat === 'atk') return { ...acc, atkMult: acc.atkMult * (1 - pct) };
    if (stat === 'def') return { ...acc, defMult: acc.defMult * (1 - pct) };
    return { ...acc, damageTakenMult: acc.damageTakenMult * (1 + pct) };
}, { atkMult: 1, defMult: 1, damageTakenMult: 1 });

/**
 * @param {number} killStreak
 * @returns {{ atkBonus: number, critBonus: number }}
 */
const computeKillStreakBonus = (killStreak: number) => {
    const tierIdx = BALANCE.KILL_STREAK_TIERS.reduce(
        (best: number, threshold: number, i: number) => (killStreak >= threshold ? i : best),
        -1
    );
    const atkBonus = tierIdx >= 0 ? BALANCE.KILL_STREAK_ATK_BONUS[tierIdx] : 0;
    const critBonus = tierIdx >= 0 ? BALANCE.KILL_STREAK_CRIT_BONUS[tierIdx] : 0;
    // cycle 389: tierIdx 출력 dead — calculateFullStats는 streak.atkBonus/critBonus만 read.
    //   tierIdx는 위 lookup index로만 internal 사용.
    return { atkBonus, critBonus };
};

/**
 * 혼돈의 보석(Wave 57) — 전투 시작 때 고른 능력치(`combatFlags.chaosGemStat`)가 그 전투 내내 보석의 값만큼 오른다.
 * 이전에는 강화 칸(`tempBuff`)에 3턴으로 걸려 설명("전투가 시작되면")보다 짧았고 기술 강화가 덮어썼다.
 * 보석이 없으면(전투가 끝나 빌린 보석을 돌려준 뒤 포함) 표시가 남아 있어도 0이다.
 */
const computeChaosGemBonus = (player: Player, relics: Relic[]) => {
    const stat = player.combatFlags?.chaosGemStat;
    if (!stat) return { atk: 0, def: 0 };
    const value = relicNumber(relics.find((relic) => relic.effect === 'chaos_buff'));
    return stat === 'atk' ? { atk: value, def: 0 } : { atk: 0, def: value };
};

/**
 * Pure function that computes a player's full derived combat stats.
 * No side effects; identical input produces identical output.
 *
 * @param {object} player
 * @returns {object} derived stats
 */
export const calculateFullStats = (player: Player) => {
    if (!player) return null;

    const cls = DB.CLASSES[player.job as string] || DB.CLASSES[CONSTANTS.DEFAULT_JOB];
    const equipProfile = getEquipmentProfile(player.equip || {});
    const {
        mainWeapon,
        offhandWeapon,
        offhandShield,
        mainAttack,
        offhandAttack,
        shieldDef,
        critBonus: equipmentCritBonus,
        mpBonus: equipmentMpBonus,
        hpBonus: equipmentHpBonus,
    } = equipProfile;

    const dualWieldAtkMult = offhandWeapon ? BALANCE.DUAL_WIELD_ATK_BONUS : 1;
    const dualWieldDefMult = offhandWeapon ? BALANCE.DUAL_WIELD_DEF_MULT : 1;

    const armorVal = player.equip?.armor?.val || 0;
    const buff = player.tempBuff || {};
    const meta = player.meta || {};
    const titlePassive: Partial<TitlePassive> = getTitlePassive(player.activeTitle) || {};

    const setBonus = computeSetBonus(player.equip || {});
    const signatureSetBonus = computeSignatureSetBonus(player.equip);
    const codexBonus = computeCodexBonus(player.stats);
    // cycle 45: outfit set bonus — 장비의 jobs[]가 player.job과 매칭되는 슬롯 카운트별 누적 보너스
    const affinity = getJobOutfitAffinity(player);
    const affinityAtkMult = affinity.bonus.atkMult || 1;
    const affinityDefMult = affinity.bonus.defMult || 1;
    const affinityMpBonus = affinity.bonus.mpBonus || 0;
    const affinityHpBonus = affinity.bonus.hpBonus || 0;

    const weaponElem = player.equip?.weapon?.elem;
    const isMagic =
        MAGIC_JOBS.includes(player.job as string) ||
        Boolean(weaponElem);

    const relics = player.relics || [];
    const relicBonus = computeRelicBonuses(relics, player, Boolean(offhandWeapon));
    const abyssBonus = computeAbyssRelicBonuses(relics, player.stats?.abyssFloor || 0);
    const killStackAtkBonus = computeKillStackAtkBonus(relics);
    const chaosGemBonus = computeChaosGemBonus(player, relics);
    // 2026-12-28: 새 전투가 서는 자리에서는 규칙이 있는 강화 갈래의 수치를 세지 않는다(BUILD_RULES_SPEC §2).
    const branchesAsRules = isForestSliceActive(player);
    const equipmentPassives = getEquipmentPassives(player.equip, branchesAsRules);

    const passiveBonus = getPassiveSkillBonuses(player);
    const enhanceBonus = computeEnhanceBonus(player.equip || {});
    // 2026-11 H6: 강화 갈래 — 장비 몫이라 배율 안이다(강화 보너스와 같은 자리). 생명 · 기력은 장비 생명 · 기력 보너스 자리.
    const branchRatios = getEquipEnhanceBranchRatios(player.equip, branchesAsRules);
    const branchAtk = Math.floor(mainAttack * branchRatios.weaponAtkPct) + Math.floor(offhandAttack * branchRatios.offhandAtkPct);
    const branchDef = Math.floor(armorVal * branchRatios.armorDefPct);
    const branchHp = Math.floor((player.maxHp ?? 0) * branchRatios.hpPct);
    const branchMp = Math.floor((player.maxMp || 50) * branchRatios.mpPct);

    // 2026-10 Wave 58: "공격력 +N" · "방어력 +N" · "최대 생명 +N" · "최대 기력 +N"으로 광고하는 고정 보너스(직업 패시브 · 도감 ·
    //   몬스터 도감 처치 이정표 · 칭호)는 모든 배율 뒤에 더한다 — 직업 배율 · 세트 · 조합 배율 앞에 더하던 동안 전사의
    //   "근력 훈련 ATK +5"가 전투 공격력 +6.5 ~ +8로 들어갔다. 배율 안의 값은 장비 · 강화 · 기본 능력치 · 영구 공격력이다.
    // 2026-10 Wave 61: 이야기 능력치 보상도 "+N" 고정값이라 배율 뒤에 더한다(Wave 58 규칙).
    // 2026-10 Wave 72 (소유자 결정): 이야기 보상은 영구가 됐고 정예 목격 칭호는 모은 만큼 합산된다 — 둘 다 영구 능력치라
    //   `META_BONUS_FULL_LEVEL`까지 레벨에 비례한다(이야기 생명 · 기력은 저장 최대치에 구워져 여기 없다).
    const storyFlat = getRampedStoryFlat(player);
    const eliteTitleBonus = getRampedEliteTitleBonus(player);
    const flatAtk = codexBonus.atk + passiveBonus.atk + (titlePassive.atk || 0) + storyFlat.atk + eliteTitleBonus.atk;
    const flatDef = codexBonus.def + passiveBonus.def + (titlePassive.def || 0) + storyFlat.def + eliteTitleBonus.def;
    const flatHp = codexBonus.hp + passiveBonus.hp + (titlePassive.hp || 0) + eliteTitleBonus.hp;
    const flatMp = passiveBonus.mp + (titlePassive.mp || 0) + eliteTitleBonus.mp;

    const baseAtk =
        ((player.atk ?? 0) + mainAttack + offhandAttack + enhanceBonus.atk + branchAtk + killStackAtkBonus + getRampedMetaAtk(meta, player.level)) *
        cls.atkMod! *
        (1 + (buff.atk || 0) + abyssBonus.atk + chaosGemBonus.atk) *
        setBonus.atkMult *
        signatureSetBonus.atkMult *
        dualWieldAtkMult *
        affinityAtkMult *
        (passiveBonus.lowHpAtkMult || 1);

    const baseDef =
        ((player.def ?? 0) + armorVal + shieldDef + enhanceBonus.def + branchDef) *
        (1 + (buff.def || 0) + abyssBonus.def + chaosGemBonus.def) *
        setBonus.defMult *
        signatureSetBonus.defMult *
        dualWieldDefMult *
        affinityDefMult;

    // cycle 225: equipmentHpBonus 합산 — armor의 hpBonus 필드 (용암 판금갑 / 용비늘 갑주) 적용.
    //   기존엔 dead config이라 +230 HP가 영원히 미적용이었음. cycle 224 mpBonus 패턴 동일.
    const baseMaxHp = ((player.maxHp ?? 0) + (equipmentHpBonus || 0) + branchHp) * setBonus.hpMult * signatureSetBonus.hpMult * (1 + affinityHpBonus);
    const baseMaxMp = ((player.maxMp || 50) + equipmentMpBonus + branchMp + relicBonus.mpFlat) * relicBonus.mpMult * (1 + affinityMpBonus);
    const baseCritChance = Math.min(
        0.75,
        BALANCE.CRIT_CHANCE + equipmentCritBonus + branchRatios.crit + relicBonus.critBonus + abyssBonus.crit + (titlePassive.crit || 0) + passiveBonus.crit
    );

    // 배율이 걸리는 부분 — 마지막 배율 단계가 이 값에 곱하고, 고정 보너스는 그 뒤에 더한다.
    const scaledAtk = Math.floor(baseAtk * (1 + relicBonus.atkFlat));
    const scaledDef = Math.floor(baseDef * (1 + relicBonus.defFlat));
    const scaledMaxHp = Math.floor(baseMaxHp * relicBonus.hpMult);
    const scaledMaxMp = Math.floor(baseMaxMp);

    // 빌드 성향 · 특성 · 조합 판정의 입력은 고정 보너스까지 더한 화면 값이다.
    const preBuildStats = {
        atk: scaledAtk + flatAtk,
        def: scaledDef + flatDef,
        maxHp: scaledMaxHp + flatHp,
        maxMp: scaledMaxMp + flatMp,
        elem: mainWeapon?.elem || offhandWeapon?.elem || '물리',
        isMagic: isMagic || isMagicWeapon(mainWeapon) || isMagicWeapon(offhandWeapon) || Boolean(offhandShield?.elem && offhandShield?.elem !== '물리'),
        weaponHands: getWeaponHands(mainWeapon),
        activeSet: setBonus.activeSet,
        activeSignatureSet: signatureSetBonus.activeSet,
        relics,
        critChance: baseCritChance,
    };

    const buildProfile = getRunBuildProfile(player, preBuildStats);
    const traitProfile = getTraitProfile(player, preBuildStats);
    const traitBonus = getTraitBonus(player, preBuildStats);

    const activeSynergies = getActiveRelicSynergies(relics);
    const hpRatio = (player.hp || 0) / Math.max(1, player.maxHp || 150);
    const synergyBonus = applySynergyBonuses(activeSynergies, preBuildStats, hpRatio);
    const synergyDrawback = applySynergyDrawbacks(activeSynergies);

    const streak = computeKillStreakBonus(player.killStreak || 0);

    const finalAtk = Math.floor(
        scaledAtk *
        (traitBonus.atkMult || 1) *
        synergyBonus.atkMult *
        (1 + synergyBonus.lowHpAtk) *
        (1 + streak.atkBonus) *
        synergyDrawback.atkMult
    ) + flatAtk;
    // cycle 154: synergyBonus.defMult — 'eternal_fortress' 시너지 (defMult 0.8) 반영.
    const finalDef = Math.floor(scaledDef * (traitBonus.defMult || 1) * synergyBonus.defMult * synergyDrawback.defMult) + flatDef;
    const finalMaxHp = Math.floor(scaledMaxHp) + flatHp;
    const finalMaxMp = scaledMaxMp + flatMp + (traitBonus.mpFlat || 0) + synergyBonus.mpFlat;
    // cycle 237: synergyBonus.critBonus 합산 — primordial_wrath 등 시너지 critChance dead config fix.
    //   baseCritChance에서 제외 (preBuildStats 의존성 회피), finalCritChance에서 합산.
    const finalCritChance = Math.min(0.75, preBuildStats.critChance + (traitBonus.critBonus || 0) + streak.critBonus + (synergyBonus.critBonus || 0));

    return {
        atk: finalAtk,
        def: finalDef,
        maxHp: finalMaxHp,
        maxMp: finalMaxMp,
        elem: preBuildStats.elem,
        isMagic: preBuildStats.isMagic,
        // cycle 279: weaponHands / traitBonus / titlePassive — stats expose된 3 dead 필드 제거.
        //   외부 consumer 0건 (내부 계산용으로만 쓰던 변수가 stats 객체에 노출).
        activeSet: setBonus.activeSet,
        activeSignatureSet: signatureSetBonus.activeSet,
        relics,
        critChance: finalCritChance,
        buildProfile,
        traitProfile,
        activeSynergies,
        /** 조합의 대가 중 받는 피해 배율(Wave 50) — 1이면 없음. */
        damageTakenMult: synergyDrawback.damageTakenMult,
        /** 장비가 막는 원소(Wave 57) — 그 원소의 적 공격 피해 × `BALANCE.EQUIP_ELEMENT_RESIST_MULT`. */
        elementResists: equipmentPassives.resist,
        /** 장비의 행동마다 생명 재생 비율(Wave 57). */
        equipRegenPerTurn: equipmentPassives.regenPerTurn,
        // cycle 278: killStreakTier 필드 제거 — production consumer 0건. raw killStreak count는 dispatch 유지.
        killStreak: player.killStreak || 0,
        passiveGoldMult: passiveBonus.goldMult,
        passiveExpMult: passiveBonus.expMult,
        jobAffinity: affinity,  // cycle 45: { matchCount, bonus, label, tier, slots, twoHandCounted }
    };
};

/**
 * `calculateFullStats()`가 돌려주는 파생 전투 스탯 전체.
 *
 * 계산식이 단일 진실 원천이므로 손으로 다시 적지 않고 반환 타입에서 추론한다.
 * `calculateFullStats`는 `player`가 없으면 `null`을 돌려주므로 `NonNullable`로
 * 벗겨내고, null 가능성은 각 소비처가 `FullStats | null`로 직접 표현한다.
 */
export type FullStats = NonNullable<ReturnType<typeof calculateFullStats>>;
