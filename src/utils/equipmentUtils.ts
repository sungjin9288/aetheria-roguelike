// cycle 321: unused Player type import 제거 — equipmentUtils 어디에서도 Player 참조 0건.
import type { EquipSlots, Item } from '../types/index.js';
import { BALANCE } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import { canEquip, isWeapon, isTwoHandWeapon } from './equipmentValidation.js';
import { getItemEquipmentPassive } from './equipmentPassives.js';
import { ALL_RESIST_ELEMENTS } from '../data/equipmentPassives.js';
import { isFullRestoreElixir } from '../systems/consumableRules.js';
import { getGoldIncome, type ChallengeHolder } from './challengeRules.js';
export { isWeapon, getWeaponHands, isTwoHandWeapon } from './equipmentValidation.js';

const MAGIC_WEAPON_KEYWORDS = ['지팡이', '스태프', '로드', '완드', '마법', '오브'];
const RANGED_WEAPON_KEYWORDS = ['활', '석궁'];

const WEAPON_SKILL_BY_ELEM: Record<string, { name: string; effect: string | null; mp: number; mult: number; cooldown: number }> = {
    화염: { name: '이그니스 버스트', effect: 'burn', mp: 28, mult: 2.9, cooldown: 2 },
    냉기: { name: '프로스트 노바', effect: 'freeze', mp: 30, mult: 2.8, cooldown: 2 },
    어둠: { name: '섀도우 피어스', effect: 'curse', mp: 30, mult: 3.0, cooldown: 2 },
    빛: { name: '루멘 스피어', effect: 'stun', mp: 32, mult: 3.1, cooldown: 3 },
    자연: { name: '바인드 스파이크', effect: 'poison', mp: 26, mult: 2.7, cooldown: 2 },
    대지: { name: '테라 크래시', effect: 'stun', mp: 32, mult: 3.0, cooldown: 3 },
    // cycle 256: '바람' / '에테르' element preset 추가 — items.ts에 정의된 폭풍의 창 (바람),
    //   에테르 검 / 차원절단자 (에테르) 무기들이 '물리' fallback (아케인 볼트)에 떨어져
    //   element 정체성 dispatch 0건이던 silent 회귀 fix.
    바람: { name: '게일 컷', effect: 'bleed', mp: 26, mult: 2.7, cooldown: 2 },
    에테르: { name: '디멘션 리프트', effect: 'stun', mp: 32, mult: 3.2, cooldown: 3 },
    물리: { name: '아케인 볼트', effect: null, mp: 22, mult: 2.3, cooldown: 1 },
};

export const isShield = (item: Item | null | undefined) => item?.type === 'shield';

export const isFocusOffhand = (item: Item | null | undefined) => isShield(item) && item?.subtype === 'focus';

export const isOneHandWeapon = (weapon: Item | null | undefined) => isWeapon(weapon) && !isTwoHandWeapon(weapon);

/** 무기 계열 함수 공용 슬롯 — 'weapon'/'armor'/'offhand'(`EquipmentEnhanceSlot`)와 달리
 *  양손 배율 분기가 없는 main/offhand 2종만 다룬다. */
type WeaponEquipSlot = 'main' | 'offhand';

export const getWeaponStyleLabel = (item: Item | null | undefined) => {
    if (!item) return '미장착';
    if (isWeapon(item)) return isTwoHandWeapon(item) ? '양손 무기' : '한손 무기';
    if (isFocusOffhand(item)) return '마력 보조 장비';
    if (isShield(item)) return '방어 보조 장비';
    if (item.type === 'armor') return '방어구';
    return '장비';
};

export const getEquipmentIdentity = (item: Item | null | undefined) => {
    if (!item) return null;
    return item.id || `${item.type}:${item.name}`;
};

export type EquipmentEnhanceSlot = 'weapon' | 'armor' | 'offhand' | null;

export const getItemEnhanceBonus = (
    item: Item | null | undefined,
    level: number,
    slot: EquipmentEnhanceSlot,
) => {
    if (!item || !['weapon', 'armor', 'shield'].includes(item.type as string)) return 0;

    const offhandRatio = isWeapon(item) && slot === 'offhand' ? BALANCE.OFFHAND_WEAPON_RATIO : 1;
    const scaledBonus = Math.floor((item.val || 0) * BALANCE.ENHANCE_STAT_BONUS * level * offhandRatio);
    return level > 0 ? Math.max(level, scaledBonus) : 0;
};

// cycle 511: slot default 제거 — 모든 callsite 명시 전달이라 default 도달 불가.
//   util default 청소 메가 시리즈 9번째 (cycle 502-510).
export const getWeaponAttackValue = (weapon: Item | null | undefined, slot: WeaponEquipSlot) => {
    if (!weapon || !isWeapon(weapon)) return 0;
    const baseVal = weapon.val || 0;

    if (isTwoHandWeapon(weapon)) {
        return Math.floor(baseVal * BALANCE.TWO_HAND_ATK_BONUS);
    }

    if (slot === 'offhand') {
        return Math.floor(baseVal * BALANCE.OFFHAND_WEAPON_RATIO);
    }

    return Math.floor(baseVal * BALANCE.ONE_HAND_ATK_RATIO);
};

const getEnhancedEquipmentStatValue = (
    item: Item | null | undefined,
    slot: EquipmentEnhanceSlot,
) => {
    if (!item) return 0;
    const baseStat = isWeapon(item)
        ? getWeaponAttackValue(item, slot === 'offhand' ? 'offhand' : 'main')
        : (item.val || 0);
    return baseStat + getItemEnhanceBonus(item, item.enhance || 0, slot);
};

// cycle 511: slot default 제거 — 모든 callsite 명시 전달이라 default 도달 불가.
export const getWeaponCritBonus = (weapon: Item | null | undefined, slot: WeaponEquipSlot) => {
    if (!isOneHandWeapon(weapon)) return 0;
    if (typeof weapon?.crit === 'number') return weapon.crit;
    return slot === 'offhand' ? BALANCE.OFFHAND_ONE_HAND_CRIT_BONUS : BALANCE.ONE_HAND_CRIT_BONUS;
};

// cycle 291: export 제거 — getEquipmentProfile 내부 사용만 (외부 consumer 0건).
// cycle 518: slot default 'main' 제거 — 2 internal callsite 모두 명시 전달
//   (mainWeapon, 'main' / offhandWeapon, 'offhand')이라 default 도달 불가.
//   util default 청소 메가 시리즈 16번째 (cycle 502-517).
const getWeaponEquipScore = (weapon: Item | null | undefined, slot: WeaponEquipSlot) => (
    getWeaponAttackValue(weapon, slot)
    + getItemEnhanceBonus(weapon, weapon?.enhance || 0, slot === 'offhand' ? 'offhand' : 'weapon')
    + Math.round(getWeaponCritBonus(weapon, slot) * 100)
);

export const getOffhandCritBonus = (item: Item | null | undefined) => {
    if (!item) return 0;
    if (isWeapon(item)) return getWeaponCritBonus(item, 'offhand');
    if (isShield(item)) return item.crit || 0;
    return 0;
};

export const getOffhandMpBonus = (item: Item | null | undefined) => (isShield(item) ? (item?.mp || 0) : 0);

// cycle 224: weapon/armor의 mpBonus 또는 mp 필드 합산. 4 items(빙결 지팡이 / 빙하의 지팡이 /
//   상급 폭풍 로브 / 차원의 로브)이 desc_stat에 'MP+N'을 표시하지만 코드가 'mp'만 read해서
//   mpBonus가 silent dead config였음. 본 헬퍼로 양 필드 모두 처리 (shield의 mp 컨벤션 + 별도 mpBonus).
const getItemMpContribution = (item: Item | null | undefined) => {
    if (!item) return 0;
    return (item.mpBonus || 0) + (item.mp || 0);
};

// cycle 225: armor의 hpBonus 필드 합산. 2 armors(용암 판금갑 / 용비늘 갑주)가 desc_stat에
//   'HP+N'을 표시하지만 코드가 hpBonus를 read 안 해 합계 +230 HP가 silent dead config였음.
const getItemHpContribution = (item: Item | null | undefined) => (item?.hpBonus || 0);

export const getEquipmentProfile = (equip: EquipSlots) => {
    const mainWeapon = isWeapon(equip.weapon) ? equip.weapon : null;
    const offhandItem = equip.offhand || null;
    const offhandWeapon = isWeapon(offhandItem) ? offhandItem : null;
    const offhandShield = isShield(offhandItem) ? offhandItem : null;

    return {
        mainWeapon,
        offhandItem,
        offhandWeapon,
        offhandShield,
        mainAttack: getWeaponAttackValue(mainWeapon, 'main'),
        offhandAttack: getWeaponAttackValue(offhandWeapon, 'offhand'),
        shieldDef: offhandShield?.val || 0,
        critBonus: getWeaponCritBonus(mainWeapon, 'main') + getOffhandCritBonus(offhandItem),
        // cycle 224: main weapon + armor + offhand 3개 슬롯 모두에서 mpBonus 합산.
        //   기존엔 offhand shield의 mp만 처리해서 weapon/armor mpBonus 4종이 silent dead.
        mpBonus: getOffhandMpBonus(offhandItem)
            + getItemMpContribution(mainWeapon)
            + getItemMpContribution(equip.armor),
        // cycle 225: armor의 hpBonus 필드 합산 (cycle 224 mpBonus 패턴 동일).
        //   2 armors(용암 판금갑 / 용비늘 갑주) +230 HP가 dead config이던 회귀 fix.
        //   weapon/offhand도 미래 대비 합산 — 현재 hpBonus 정의된 weapon/offhand는 0건.
        hpBonus: getItemHpContribution(mainWeapon)
            + getItemHpContribution(equip.armor)
            + getItemHpContribution(offhandItem),
    };
};

const getEnhancedEquipmentTotals = (equip: EquipSlots) => {
    const profile = getEquipmentProfile(equip);
    return {
        atk: getEnhancedEquipmentStatValue(profile.mainWeapon, 'weapon')
            + getEnhancedEquipmentStatValue(profile.offhandWeapon, 'offhand'),
        def: getEnhancedEquipmentStatValue(equip.armor, 'armor')
            + getEnhancedEquipmentStatValue(profile.offhandShield, 'offhand'),
    };
};

/** 장비 비교(diff) 스탯 — atk/def/crit(%)/mp 변화량. ShopPanel/SmartInventory 공용 표현. */
export interface EquipmentStatDiff {
    atk: number;
    def: number;
    /** 크리티컬 변화량 — 퍼센트 정수 (예: +3 = crit +3%p). */
    crit: number;
    mp: number;
}

export type EquipmentDetailMode = 'auto' | 'summary' | 'full';

interface EquipmentDisclosurePlayer {
    level?: number;
    job?: string;
    settings?: { equipmentDetailMode?: string };
}

export const getEquipmentDisclosure = (player: EquipmentDisclosurePlayer | null | undefined) => {
    const requestedMode = player?.settings?.equipmentDetailMode;
    const mode: EquipmentDetailMode = requestedMode === 'summary' || requestedMode === 'full'
        ? requestedMode
        : 'auto';
    const isEarlyJourney = (player?.level || 1) < 5 && (!player?.job || player.job === '모험가');

    return {
        mode,
        isEarlyJourney,
        showDetails: mode === 'full' || (mode === 'auto' && !isEarlyJourney),
    };
};

// cycle 2026-07 감사: ShopPanel.tsx(getComparisonMeta) / SmartInventory.tsx(isEquipUpgrade)에
//   동일하게 인라인 중복되던 장비 가치평가 공식을 단일화. 가중치는 BALANCE로 상수화
//   (EQUIP_SCORE_CRIT_WEIGHT / EQUIP_SCORE_MP_DIVISOR) — 계산 결과는 기존과 1:1 동일.
export const getEquipmentScore = ({ atk, def, crit, mp }: EquipmentStatDiff): number => (
    atk + def + (crit * BALANCE.EQUIP_SCORE_CRIT_WEIGHT) + Math.floor(mp / BALANCE.EQUIP_SCORE_MP_DIVISOR)
);

// cycle 528: weapons / requiredWeapon defaults 제거 — 1 internal callsite
//   (line 197) pickBestOneHandPair(filter(Boolean) array, item) 2 args 명시
//   전달이라 두 default 모두 도달 불가. body의 requiredWeapon truthy 가드는
//   별개 보존. util default 청소 메가 시리즈 25번째 (cycle 502-527).
interface WeaponPair {
    mainWeapon: Item | null | undefined;
    offhandWeapon: Item | null | undefined;
}

const pickBestOneHandPair = (weapons: Array<Item | null | undefined>, requiredWeapon: Item | null | undefined): WeaponPair => {
    const candidates = weapons.filter((weapon) => isOneHandWeapon(weapon));
    if (!candidates.length) return { mainWeapon: null, offhandWeapon: null };
    if (candidates.length === 1) return { mainWeapon: candidates[0], offhandWeapon: null };

    let bestPair: WeaponPair = { mainWeapon: candidates[0], offhandWeapon: candidates[1] };
    let bestScore = Number.NEGATIVE_INFINITY;

    candidates.forEach((mainWeapon) => {
        candidates.forEach((offhandWeapon) => {
            if (mainWeapon === offhandWeapon) return;
            if (requiredWeapon && mainWeapon !== requiredWeapon && offhandWeapon !== requiredWeapon) return;

            const score = getWeaponEquipScore(mainWeapon, 'main') + getWeaponEquipScore(offhandWeapon, 'offhand');
            if (score > bestScore) {
                bestPair = { mainWeapon, offhandWeapon };
                bestScore = score;
            }
        });
    });

    return bestPair;
};

export const getNextEquipmentState = (equip: EquipSlots, item: Item | null | undefined) => {
    if (!item || !['weapon', 'armor', 'shield'].includes(item.type as string)) return { ...equip };

    const nextEquip = { ...equip };

    if (item.type === 'armor') {
        nextEquip.armor = item;
        return nextEquip;
    }

    if (item.type === 'shield') {
        if (isTwoHandWeapon(nextEquip.weapon)) return nextEquip;
        nextEquip.offhand = item;
        return nextEquip;
    }

    const currentMain = nextEquip.weapon;
    const currentOffhand = nextEquip.offhand;

    if (isTwoHandWeapon(item)) {
        nextEquip.weapon = item;
        nextEquip.offhand = null;
        return nextEquip;
    }

    if (!isWeapon(currentMain)) {
        nextEquip.weapon = item;
        return nextEquip;
    }

    if (isTwoHandWeapon(currentMain)) {
        nextEquip.weapon = item;
        return nextEquip;
    }

    if (isShield(currentOffhand)) {
        nextEquip.weapon = item;
        return nextEquip;
    }

    const { mainWeapon, offhandWeapon } = pickBestOneHandPair(
        [currentMain, isWeapon(currentOffhand) ? currentOffhand : null, item].filter(Boolean),
        item
    );
    nextEquip.weapon = mainWeapon || item;
    nextEquip.offhand = offhandWeapon || null;
    return nextEquip;
};

/**
 * 장비 비교 델타 키 — EquipmentStatDiff의 키와 1:1.
 * A2 (2026-09 감사 G4): 라벨은 MSG.EQUIP_DELTA_LABEL이 단일 원천, 접미사는 여기.
 */
export type EquipmentDeltaKey = keyof EquipmentStatDiff;

const EQUIP_DELTA_SUFFIX: Record<EquipmentDeltaKey, string> = { atk: '', def: '', crit: '%', mp: '' };

/** 표시 순서 — ShopPanel 비교 칩 / 전투 루팅 힌트 공용. */
const EQUIP_DELTA_ORDER: EquipmentDeltaKey[] = ['atk', 'def', 'crit', 'mp'];

/** '공격력 +12' / '치명타 -3%' 형태의 단일 델타 문자열. */
export const formatEquipmentDelta = (key: EquipmentDeltaKey, value: number) => (
    `${MSG.EQUIP_DELTA_LABEL[key]} ${value > 0 ? '+' : ''}${value}${EQUIP_DELTA_SUFFIX[key]}`
);

const getPrimaryEquipmentDelta = (item: Item, diff: EquipmentStatDiff) => {
    const orderedKeys: EquipmentDeltaKey[] = item.type === 'weapon'
        ? ['atk', 'crit', 'mp', 'def']
        : ['def', 'atk', 'mp', 'crit'];
    const primaryKey = orderedKeys.find((key) => diff[key] !== 0) || orderedKeys[0];
    const value = diff[primaryKey];

    return {
        key: primaryKey,
        label: MSG.EQUIP_DELTA_LABEL[primaryKey],
        suffix: EQUIP_DELTA_SUFFIX[primaryKey],
        value,
        text: formatEquipmentDelta(primaryKey, value),
    };
};

interface EquipmentDecisionPlayer {
    job?: string;
    level?: number;
    equip?: EquipSlots;
}

export const getEquipmentDecision = (
    player: EquipmentDecisionPlayer | null | undefined,
    item: Item | null | undefined
) => {
    const isEquipment = Boolean(item && ['weapon', 'armor', 'shield'].includes(item.type as string));
    if (!item || !isEquipment) return null;

    const equip = player?.equip || {};
    const currentProfile = getEquipmentProfile(equip);
    const nextEquip = getNextEquipmentState(equip, item);
    const nextProfile = getEquipmentProfile(nextEquip);
    const currentEnhanced = getEnhancedEquipmentTotals(equip);
    const nextEnhanced = getEnhancedEquipmentTotals(nextEquip);
    const diff: EquipmentStatDiff = {
        atk: nextEnhanced.atk - currentEnhanced.atk,
        def: nextEnhanced.def - currentEnhanced.def,
        crit: Math.round((nextProfile.critBonus - currentProfile.critBonus) * 100),
        mp: nextProfile.mpBonus - currentProfile.mpBonus,
    };
    const validation = canEquip(item, { job: player?.job || '', level: player?.level ?? 1 }, equip);
    const equipable = validation.ok;
    const restriction = validation.ok ? null
        : validation.reason === 'level' ? `레벨 ${validation.reqLevel} 필요`
        : validation.reason === 'job' ? '직업 제한'
        : '양손 무기 사용 중';
    const score = getEquipmentScore(diff);
    const matchesJob = equipable && Array.isArray(item.jobs) && item.jobs.includes(player?.job as string);
    const setContribution = matchesJob ? (isTwoHandWeapon(item) ? 2 : 1) : 0;

    return {
        diff,
        equipable,
        score,
        /** 못 쓰는 이유 하나(레벨 · 직업 · 양손 무기), 없으면 '추천 교체', 나아지지 않으면 null — 나빠지는 만큼은 화살표 비교가 말한다. */
        recommendation: restriction ?? (score > 0 ? '추천 교체' : null),
        tone: !equipable ? 'blocked' : score > 0 ? 'positive' : score < 0 ? 'negative' : 'neutral',
        primaryDelta: getPrimaryEquipmentDelta(item, diff),
        setContribution,
        setContributionText: setContribution > 0 ? `${player?.job} 세트 +${setContribution}` : null,
    };
};

/**
 * A2 (2026-09 감사 G4): 장비 비교 단일 원천.
 *
 * 기존엔 3곳이 서로 다른 계산을 했다.
 *   - `getEquipmentDecision` (여기)           → 강화(+N) 반영 ✓
 *   - `ShopPanel.getComparisonMeta`           → 강화 무시 ✗ + 점수식 inline
 *   - `combatActions/_helpers.getLootUpgradeHint` → 강화 무시 ✗ + 점수식 inline
 * 결과적으로 강화 장비를 착용 중이면 상점/루팅 힌트가 업그레이드 폭을 과대 표시했다.
 *
 * 이 함수는 `getEquipmentDecision`의 결과에 "표시용 델타 조각"을 덧붙이기만 한다.
 * 수치는 전적으로 decision(=강화 반영)에서 오고, 라벨은 MSG.EQUIP_DELTA_LABEL에서 온다.
 */
export interface EquipmentComparisonSegment {
    key: EquipmentDeltaKey;
    value: number;
    text: string;
}

/**
 * 쌍수 배율 변화 — 비교 수치(diff)는 장비 자체의 합이라 쌍수의 공격력 ×1.05 · 방어력 ×0.92가 보이지 않았다
 * (두 번째 한손 무기 칩이 "공격력 +1 / 치명타 +5%"인데 실제 방어력은 8% 줄었다, 2026-10 Wave 58).
 */
const getDualWieldNote = (equip: EquipSlots, item: Item): string | null => {
    const before = Boolean(getEquipmentProfile(equip).offhandWeapon);
    const after = Boolean(getEquipmentProfile(getNextEquipmentState(equip, item)).offhandWeapon);
    if (before === after) return null;
    const atkPct = Math.round((BALANCE.DUAL_WIELD_ATK_BONUS - 1) * 100);
    const defPct = Math.round((1 - BALANCE.DUAL_WIELD_DEF_MULT) * 100);
    return after ? MSG.EQUIP_DUAL_WIELD_ON(atkPct, defPct) : MSG.EQUIP_DUAL_WIELD_OFF(atkPct, defPct);
};

export const getEquipmentComparison = (
    player: EquipmentDecisionPlayer | null | undefined,
    item: Item | null | undefined
) => {
    const decision = getEquipmentDecision(player, item);
    if (!decision) return null;

    const segments: EquipmentComparisonSegment[] = EQUIP_DELTA_ORDER
        .filter((key) => decision.diff[key] !== 0)
        .map((key) => ({ key, value: decision.diff[key], text: formatEquipmentDelta(key, decision.diff[key]) }));
    const upgrades = segments.filter((segment) => segment.value > 0);
    const dualWieldNote = item ? getDualWieldNote(player?.equip || {}, item) : null;
    const summaryParts = [...segments.map((segment) => segment.text), ...(dualWieldNote ? [dualWieldNote] : [])];

    return {
        ...decision,
        segments,
        upgrades,
        /** 쌍수가 시작되거나 풀릴 때의 배율 변화 문구(그 밖에는 null). */
        dualWieldNote,
        /** 모든 변화(증감)를 ' / '로 이은 문자열. 변화가 없으면 MSG.EQUIP_DELTA_NONE. */
        summaryText: summaryParts.length ? summaryParts.join(' / ') : MSG.EQUIP_DELTA_NONE,
        /** 상승분만 ' / '로 이은 문자열 (전투 루팅 힌트용). 상승이 없으면 빈 문자열. */
        upgradeText: upgrades.map((segment) => segment.text).join(' / '),
    };
};

/**
 * A2: 인벤토리에서 해당 슬롯 타입의 "가장 좋은 장착 후보" 1개.
 *
 * SmartInventory는 bestWeapon을 getEquipPreview(점수) 기준, bestArmor를 raw val 기준으로
 * 골라 두 정책이 서로 달랐다(방어구는 강화/세트/직업 제한을 무시). 두 슬롯 모두
 * getEquipmentDecision의 점수(=강화 반영)로 통일한다.
 */
export const pickBestEquippable = (
    player: (EquipmentDecisionPlayer & { inv?: Item[] }) | null | undefined,
    type: string,
    // upgradesOnly: 현재 장비보다 실제로 나은 후보만 반환한다(score > 0). 추천 UI 전용 —
    //   기본값은 "장착 가능한 것 중 최고"라 기존 호출부 동작은 그대로다.
    options?: { upgradesOnly?: boolean }
) => {
    const inv = Array.isArray(player?.inv) ? player.inv : [];
    const minScore = options?.upgradesOnly ? 0 : -Infinity;
    let best: Item | undefined;
    let bestScore = -Infinity;

    inv.forEach((item) => {
        if (item?.type !== type) return;
        const decision = getEquipmentDecision(player, item);
        if (!decision || !decision.equipable) return;
        if (decision.score <= minScore) return;
        if (decision.score <= bestScore) return;
        best = item;
        bestScore = decision.score;
    });

    return best;
};

/**
 * A2: 아이템 판매가. `Math.floor((item.price || 0) * 0.5)`이 ShopPanel(판매 목록) /
 * economyHandlers(개별 판매 · 재료 일괄 판매) 3곳에 inline 되어 있던 것을 단일화.
 */
export const getSellPrice = (item: Item | null | undefined) => (
    Math.floor((item?.price || 0) * BALANCE.SELL_PRICE_RATIO)
);

/**
 * 2026-10 Wave 62 (원장 §61.4 C16): 이 플레이어가 아이템 하나를 팔고 실제로 받는 골드 — 판매가에 골드 수입 규칙('빈손의 시작'이면
 * 절반, `getGoldIncome`)을 한 번 건 값. 상점 판매 목록의 판매가와 판매 로그가 이것을 읽는다(지급은 `grantGold`가 같은 규칙으로 한다).
 */
export const getSellIncome = (holder: ChallengeHolder, item: Item | null | undefined) => (
    getGoldIncome(holder, getSellPrice(item))
);

export const isMagicWeapon = (weapon: Item | null | undefined) => {
    if (!weapon || !isWeapon(weapon)) return false;
    if (weapon.elem && weapon.elem !== '물리') return true;

    const name = String(weapon.name || '');
    return MAGIC_WEAPON_KEYWORDS.some((keyword) => name.includes(keyword));
};

export const isCasterWeapon = (weapon: Item | null | undefined) => {
    if (!weapon || !isWeapon(weapon)) return false;
    const name = String(weapon.name || '');
    return MAGIC_WEAPON_KEYWORDS.some((keyword) => name.includes(keyword));
};

export const isRangedWeapon = (weapon: Item | null | undefined) => {
    if (!weapon || !isWeapon(weapon)) return false;
    const name = String(weapon.name || '');
    return RANGED_WEAPON_KEYWORDS.some((keyword) => name.includes(keyword));
};

interface EquippedWeaponEntry {
    slot: WeaponEquipSlot;
    weapon: Item;
}

export const getEquippedWeapons = (equip: EquipSlots): EquippedWeaponEntry[] => {
    const list: EquippedWeaponEntry[] = [];
    const mainWeapon = equip.weapon;
    if (mainWeapon && isWeapon(mainWeapon)) list.push({ slot: 'main', weapon: mainWeapon });
    const offhandWeapon = equip.offhand;
    if (offhandWeapon && isWeapon(offhandWeapon)) list.push({ slot: 'offhand', weapon: offhandWeapon });
    return list;
};

interface WeaponMagicSkill {
    name: string;
    type: string;
    effect: string | undefined;
    mult: number;
    mp: number;
    cooldown: number;
    fromWeapon: true;
    weaponName: string | undefined;
    slot: WeaponEquipSlot;
    desc: string;
}

const buildWeaponSkill = ({ slot, weapon }: EquippedWeaponEntry): WeaponMagicSkill => {
    const elem = weapon.elem || '물리';
    const preset = WEAPON_SKILL_BY_ELEM[elem] || WEAPON_SKILL_BY_ELEM.물리;
    const slotLabel = slot === 'offhand' ? '좌수' : '우수';
    const weaponPowerBonus = Math.min(1.2, (weapon.val || 0) / 120);
    const mult = Number((preset.mult + weaponPowerBonus).toFixed(2));
    const mp = Math.max(16, Math.floor(preset.mp + (weapon.val || 0) * 0.05));

    return {
        name: `${preset.name} · ${weapon.name}`,
        type: elem,
        effect: preset.effect || undefined,
        mult,
        mp,
        cooldown: preset.cooldown,
        fromWeapon: true,
        weaponName: weapon.name,
        slot,
        desc: `${slotLabel} 무기 [${weapon.name}]의 공명으로 깃든 무기 마법`,
    };
};

export const getWeaponMagicSkills = (equip: EquipSlots): WeaponMagicSkill[] => {
    const skills: WeaponMagicSkill[] = [];
    const seen = new Set<string>();

    getEquippedWeapons(equip).forEach((entry) => {
        if (!isMagicWeapon(entry.weapon)) return;
        const skill = buildWeaponSkill(entry);
        if (seen.has(skill.name)) return;
        seen.add(skill.name);
        skills.push(skill);
    });

    return skills;
};

/**
 * 장비 상시 효과 문구(Wave 57) — 원소 저항 · 턴 재생. 표(`data/equipmentPassives.ts`)와 `BALANCE`에서 만든다.
 */
export const getEquipmentPassiveTexts = (item: Item | null | undefined): string[] => {
    const passive = getItemEquipmentPassive(item);
    if (!passive) return [];
    const texts: string[] = [];
    if (passive.resist?.length) {
        const elements = passive.resist.length === ALL_RESIST_ELEMENTS.length
            ? MSG.EQUIP_RESIST_ALL_ELEMENTS
            : passive.resist.join(' · ');
        texts.push(MSG.EQUIP_RESIST_STAT(elements, Math.round((1 - BALANCE.EQUIP_ELEMENT_RESIST_MULT) * 100)));
    }
    if (passive.regenPerTurn && passive.regenPerTurn > 0) {
        texts.push(MSG.EQUIP_REGEN_STAT(Math.round(passive.regenPerTurn * 100)));
    }
    return texts;
};

/**
 * 장비 · 소모품 수치 문구. `slot`이 `'offhand'`이면 보조 손에 낀 한손 무기의 실제 기여(보조 손 비율 · 보조 손 치명타)를
 * 그린다 — 주 손 수치를 그리던 동안 보조 손 칸이 엔진 기여(예: 60)의 두 배 가까운 값(112)을 보여 줬다(2026-10 Wave 58).
 *
 * 속성은 무기에만 붙인다. 방어구 · 방패의 `elem`은 공격 · 방어 원소가 아니고(원소 저항은 `getEquipmentPassiveTexts`가
 * 그린다), "X 속성"이라고 쓰면 효과가 있는 것처럼 읽혔다(Wave 58 — 문구만 고침).
 */
export const getItemStatText = (item: Item | null | undefined, slot?: 'offhand') => {
    if (!item) return '';

    if (isWeapon(item)) {
        const elemSuffix = item.elem ? ` · ${item.elem} 속성` : '';
        const weaponSlot = slot === 'offhand' && !isTwoHandWeapon(item) ? 'offhand' : 'main';
        const attack = getEnhancedEquipmentStatValue(item, weaponSlot === 'offhand' ? 'offhand' : 'weapon');
        if (isTwoHandWeapon(item)) {
            // 2026-10 Wave 58: 양손 무기의 이점은 이미 공격력 수치(×TWO_HAND_ATK_BONUS)에 들어 있다 — "강한 일격"은 별도 효과처럼
            //   읽혔다. 대가(보조 손을 함께 쓴다)를 적는다.
            return `양손 무기 · 공격력 +${attack}${elemSuffix} · 보조 손 함께 사용`;
        }

        return `한손 무기 · 공격력 +${attack}${elemSuffix} · 치명타 +${Math.round(getWeaponCritBonus(item, weaponSlot) * 100)}%`;
    }

    if (isShield(item)) {
        const parts = [`방어력 +${getEnhancedEquipmentStatValue(item, 'offhand')}`];
        if (typeof item.mp === 'number' && item.mp > 0) parts.push(`기력 +${item.mp}`);
        if (typeof item.crit === 'number' && item.crit > 0) parts.push(`치명타 +${Math.round(item.crit * 100)}%`);
        parts.push(...getEquipmentPassiveTexts(item));
        parts.push(isFocusOffhand(item) ? '마력 보조 장비' : '방어 보조 장비');
        return parts.join(' · ');
    }

    if (item.type === 'armor') {
        return [`방어력 +${getEnhancedEquipmentStatValue(item, 'armor')}`, ...getEquipmentPassiveTexts(item)].join(' · ');
    }
    // Wave 61 (원장 §61.3 소모품 · 상점): 엘릭서(접두어 사본 포함)는 엔진이 val과 무관하게 실효 최대 생명까지 회복한다 — "생명 +9999"로 그리지 않는다.
    if (item.type === 'hp') return isFullRestoreElixir(item) ? MSG.CONSUMABLE_HP_FULL_RESTORE : `생명 +${item.val || 0}`;
    if (item.type === 'mp') return `기력 +${item.val || 0}`;

    return item.desc_stat || item.desc || '';
};
