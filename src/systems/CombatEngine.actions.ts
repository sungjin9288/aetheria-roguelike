import { BALANCE } from '../data/constants.js';
import { MARK } from '../data/combatMarks';
import { MSG } from '../data/messages.js';
import { CLASSES } from '../data/classes.js';
import { getMonsterFamily } from '../data/monsters.js';
import type { EnemyDotId, FullStats, Monster, NumericRelicEffect, Player, Relic, RelicDotScope, RelicSynergy } from '../types/index.js';
import type { LootLog } from './CombatEngine.loot.js';
import { mergeFearAtkMult } from './CombatEngine.status.js';
import { getSkillElement, isDamagingSkill } from './skillPower.js';
import {
    getBehaviorComboLabel, getCrossRhythmStrike, getFinisherStrike, getThirdBeat, isPotionSkillReady, isPursuitCrit, nextBeatCount,
} from './relicBehaviorCombos.js';
import { healWithinMax } from './vitals.js';
import { getChapterRuleBlockedLog, getRuleBuffTurns, getRuleSkillCooldown, getRuleSkillMpCost, isRuleCritSealed, isRuleDotSealed, isRuleEscapeSealed, isRuleLifestealSealed } from './chapterBossRule.js';
import { getClimbBlessingName } from './climbBlessing.js';
import { exposeToEnemy, getExtraSkillHits, getPackCompanions, getPackStrike, getSweepMult, holdPackLeader, takePackStrike, type PackStrike } from './forestSlice.js';
import { rewardFelled } from './branchRules.js';
import { getStaggerMult } from './sliceGuard.js';
import { getExtraFells } from './packCleave.js';
import type { CalculateDamageOptions } from './CombatEngine.js';

export function getStrongestNumericRelicValue(
    relics: readonly Relic[],
    effect: NumericRelicEffect,
): number {
    let strongest = 0;

    for (const relic of relics) {
        if (relic.effect !== effect) continue;
        if (typeof relic.val !== 'number' || !Number.isFinite(relic.val) || relic.val < 0) {
            throw new Error(`INVALID_RELIC_EFFECT_VALUE:${relic.id || effect}`);
        }
        strongest = Math.max(strongest, relic.val);
    }

    return strongest;
}

/**
 * 2026-10 Wave 56: 그 상태 이상 피해를 키우는 `dot_mult` 유물 중 가장 강한 배율(없으면 1) — 유물의 `dotScope`가
 *   대상을 정한다(죽음의 낙인 "독과 화상", 저주의 결정 "상태 이상 피해" = 전부). 같은 효과 중복은 가장 강한 하나만
 *   쓰는 정책(`getStrongestNumericRelicValue`)을 대상별로 적용한다 — 값 검증도 같다.
 */
export function getRelicDotMult(relics: readonly Relic[], target: RelicDotScope): number {
    const inScope = relics.filter((relic) => relic.effect === 'dot_mult' && (!relic.dotScope || relic.dotScope.includes(target)));
    getStrongestNumericRelicValue(relics, 'dot_mult');
    return inScope.length > 0 ? getStrongestNumericRelicValue(inScope, 'dot_mult') : 1;
}

/** 2026-10 Wave 56: 켜진 조합 중 가장 큰 치명타 피해 배율(원초의 분노 2.5 — 공허의 용은 2026-11 H4에 추격 조합이 됐다). 없으면 1. */
export const getStrongestSynergyCritDmg = (synergies: readonly RelicSynergy[] | undefined): number =>
    (synergies || [])
        .filter((s) => s.bonus.effect === 'primordial_wrath' || s.bonus.critDmg)
        .reduce((best: number, s) => Math.max(best, s.bonus.critDmg || 1), 1);

/**
 * 2026-10 Wave 56: 켜진 조합 중 가장 큰 흡혈 비율(흡혈 군주 0.5 · 혈맹 불사 1.0) — "모든 공격으로 준 피해"라
 *   일반 공격과 위력 있는 기술이 같이 읽는다. `find`가 먼저 나오는 흡혈 군주를 골라 혈맹 불사의 100%가 가려졌다.
 */
export const getStrongestSynergyLifeSteal = (synergies: readonly RelicSynergy[] | undefined): number =>
    (synergies || [])
        .filter((s) => s.bonus.effect === 'vampire_lord' || s.bonus.effect === 'blood_immortal' || s.bonus.lifeSteal)
        .reduce((best: number, s) => Math.max(best, s.bonus.lifeSteal || 0), 0);

/** 숲 조각(2026-12-28) — 내 행동이 무리에 한 일의 기록 줄. `prevented`는 이 피해라면 우두머리가 쓰러졌을 것이라는 뜻이다. */
const getPackStrikeLogs = (enemy: Monster, strike: PackStrike | null, prevented: boolean): LootLog[] => {
    if (!strike) return [];
    const logs: LootLog[] = [];
    if (strike.swept) logs.push({ type: 'event', text: (strike.swept === 'sweep' ? MSG.SLICE_BLESSING_SWEEP : MSG.SLICE_BLESSING_OPENING)(getClimbBlessingName(strike.swept)) });
    if (strike.felled > 0) logs.push({ type: 'success', text: MSG.SLICE_COMPANIONS_FELLED(enemy.mechanics?.summon?.name ?? '', strike.felled, strike.left) });
    if (strike.held && prevented) logs.push({ type: 'info', text: MSG.SLICE_LEADER_HELD(enemy.name) });
    return logs;
};

/**
 * 이 mixin의 메서드가 `this`로 교차호출하는 CombatEngine 멤버.
 * CombatEngine 전체 타입을 쓰면 CombatEngine.ts → actionMethods → CombatEngine.ts
 * 순환 참조가 생긴다 — 실제로 호출하는 멤버만 최소 인터페이스로 선언한다(호출 시점 바인딩).
 */
interface ActionsMixinContext {
    calculateDamage(stats: FullStats, options: CalculateDamageOptions): { damage: number; isCrit: boolean };
    getCombatFlags(player: Player): NonNullable<Player['combatFlags']>;
    getElementMultiplier(elem: string, enemy: Monster, relics: Relic[]): number;
    mitigateByEnemyDef(rawDamage: number, enemyDef: number, relics: Relic[]): number;
    getEffectiveMaxMp(player: Player, relics: Relic[]): number;
    applyCritMpRestore(player: Player, relics: Relic[], logs: LootLog[]): Player;
    applyStatusEffectToEnemy(enemy: Monster, effect: string): Monster;
    applyEntropyTick(
        player: Player,
        enemy: Monster,
        activeSynergies: RelicSynergy[],
    ): { player: Player; enemy: Monster; logs: LootLog[] };
    DEFAULT_SKILL_LOADOUT: { selected: number; cooldowns: Record<string, number> };
}

/**
 * `performSkill()`이 받는 스킬 정의 — 생산자 3종(classes.ts의 ClassSkill,
 * equipmentUtils.getWeaponMagicSkills의 WeaponMagicSkill, runProfile.getTraitSkill의
 * TraitSkillDef 파생)이 조금씩 다른 필드 집합을 채운다. 여기서는 이 함수가 실제로
 * 읽는 필드만 전부 optional로 선언해 세 생산자 모두를 그대로 받는다.
 */
interface Skill {
    name?: string;
    mp?: number;
    type?: string;
    mult?: number;
    effect?: string;
    val?: number;
    turn?: number;
    crit?: number;
    drainRatio?: number;
    cooldown?: number;
    effectChance?: number;
    secondEffect?: string;
    stunTurn?: number;
    curseTurn?: number;
    defBonus?: number;
    mpRestore?: number;
    /** 회복의 신성 피해 비율(Wave 51) — 언데드 · 마족에게만. */
    smite?: number;
    /** Wave 53 — 은신이 막는 적 공격 수 · 두 번째부터의 회피 확률 · 다음 공격 배율 · 공격력 강화 · 생명 소모. */
    evadeHits?: number;
    evadeChance?: number;
    nextAttackMult?: number;
    atkBonus?: number;
    hpCost?: number;
    /** Wave 54 — 연속 타격 · 방어 자세 무시 · 은신 중 치명 · 반격. */
    hits?: number;
    ignoreGuard?: boolean;
    stealthCrit?: number;
    counterChance?: number;
    /** Wave 55 — 이 기술이 거는 지속 피해의 배율. */
    dotDamageMult?: number;
}

/**
 * CombatEngine 플레이어 행동 메서드 (attack / performSkill) — mixin으로 CombatEngine에 spread.
 * CombatEngine.ts 분리(행동 보존). this 교차호출은 위 ActionsMixinContext로 명시하고,
 * 실제 바인딩은 CombatEngine.ts가 이 mixin을 spread하는 시점에 이뤄진다(ThisType 마커).
 *
 * W8-Z4: `ThisType<...>` 단독 어노테이션은 변수 자체의 선언 타입을 그 마커(멤버 0개)로
 *   좁혀 `attack`/`performSkill`이 외부에는 존재하지 않는 것처럼 보인다 — 지금까지는
 *   CombatEngine.outcome/.enemyAI가 any 타입으로 spread되어 합성 객체 전체를 any로 오염시켜
 *   이 간극을 가려 왔다(그 둘을 닫으면서 드러남). `satisfies`는 원본 리터럴의 추론 타입을
 *   그대로 유지한 채 `this` 바인딩 계약만 검증한다 — 시그니처/동작 변경 없음.
 */
export const actionMethods = {
    attack(player: Player, enemy: Monster, stats: FullStats, rng?: () => number) {
        const random = typeof rng === 'function' ? rng : Math.random;
        // cycle 107: freeze/stun 상태이상 턴 스킵 — 보스 phase 2/3가 부여하는
        // freeze/stun이 player 쪽에서 처리되지 않아 정상 공격되던 회귀 fix.
        // 적의 stunnedTurns 처리와 짝을 이룸 (one-turn effect — status 제거 후 진행).
        const incomingStatus = Array.isArray(player.status) ? player.status : [];
        const blockingStatus = incomingStatus.find((s) => s === 'freeze' || s === 'stun');
        if (blockingStatus) {
            const newStatus = incomingStatus.filter((s) => s !== blockingStatus);
            return {
                updatedPlayer: { ...player, status: newStatus },
                updatedEnemy: enemy,
                logs: [{ type: 'warning', text: MSG.PLAYER_STATUS_SKIP(blockingStatus) }],
                isCrit: false,
                isVictory: false,
            };
        }

        // cycle 109: blind 상태이상 — 매 공격마다 BLIND_PLAYER_MISS_CHANCE roll.
        // freeze/stun(1턴 effect)과 달리 status 유지 — 저주해제/purify/휴식까지 지속.
        if (incomingStatus.includes('blind') && random() < (BALANCE.BLIND_PLAYER_MISS_CHANCE || 0.30)) {
            return {
                updatedPlayer: { ...player },
                updatedEnemy: enemy,
                logs: [{ type: 'warning', mark: MARK.enemyEvade, text: MSG.COMBAT_BLIND_MISS }],
                isCrit: false,
                isVictory: false,
            };
        }

        // cycle 110: fear 상태이상 — flinch 확률(FEAR_PLAYER_FLINCH_CHANCE).
        // blind와 같은 모델이지만 의미는 "두려움에 움츠림"으로 차별화. status 유지.
        if (incomingStatus.includes('fear') && random() < (BALANCE.FEAR_PLAYER_FLINCH_CHANCE || 0.25)) {
            return {
                updatedPlayer: { ...player },
                updatedEnemy: enemy,
                logs: [{ type: 'warning', text: MSG.COMBAT_FEAR_FLINCH }],
                isCrit: false,
                isVictory: false,
            };
        }

        const relics = stats.relics || [];
        const elementMultiplier = this.getElementMultiplier(stats.elem, enemy, relics);
        const logs: LootLog[] = [];
        let updatedPlayer: Player = { ...player, combatFlags: this.getCombatFlags(player) };
        const flags = this.getCombatFlags(player);

        // 유물: 방어 무시 (armor_pen) — PR #3: 적 DEF 경감 단계(mitigateByEnemyDef)에서
        //   effDef를 줄이는 방식으로 작동. 여기선 태그 표기용으로만 보유 여부 확인.
        const apRelic = relics.find((r) => r.effect === 'armor_pen');
        // 2026-11 H4 행동 조합 — 판정은 행동 전 상태(적 기절 · 생명, 직전 행동)로 한다. 추격의 확정 치명타는 치명 확률을 1로
        //   두어 치명 판정 난수 한 번은 그대로 쓴다.
        const activeSynergies = stats.activeSynergies || [];
        const pursuitCrit = isPursuitCrit(activeSynergies, enemy);
        // 2026-11 B5: 장 보스 규칙 '붉은 용린' — 치명 확률 0(치명 판정 난수 한 번은 그대로 쓴다). 추격의 확정 치명타도 막는다.
        const critSealed = isRuleCritSealed(enemy);
        const crossRhythm = getCrossRhythmStrike(activeSynergies, flags);
        const finisher = getFinisherStrike(activeSynergies, enemy);

        const { damage: rawBaseDmg, isCrit } = this.calculateDamage(stats, {
            mult: 1,
            guarding: !!enemy.guarding,
            elementMultiplier,
            rng: random,
            // cycle 242: stats.critChance dispatch — finalCritChance(equipment / relic / 칭호 /
            //   심연 / 시너지 / killStreak / 트레이트 합산)가 SystemTab에 표시만 되고 실제
            //   attack/skill에는 dispatch 0건이던 dead config fix. 미정의 시 default(0.1) fallback.
            ...(critSealed ? { critChance: 0 } : pursuitCrit ? { critChance: 1 } : typeof stats.critChance === 'number' ? { critChance: stats.critChance } : {})
        });

        // 유물: 드래곤 발톱 (crit_dmg) — 크리티컬 피해 배율 상승
        const critDmgRelic = relics.find((r) => r.effect === 'crit_dmg');
        // cycle 154: 시너지 'primordial_wrath' — bonus.critDmg 곱셈 추가(가장 큰 배율, Wave 56).
        const synCritDmg = getStrongestSynergyCritDmg(stats.activeSynergies);
        const critDmgMult = (critDmgRelic?.val || 1) * (isCrit && synCritDmg > 1 ? synCritDmg : 1);
        const baseDmg = (isCrit && (critDmgRelic || synCritDmg > 1)) ? Math.floor(rawBaseDmg * critDmgMult) : rawBaseDmg;

        // 유물: 연격 (double_strike) — 두 번째 타격 추가
        const dsRelic = relics.find((r) => r.effect === 'double_strike');
        const secondHit = dsRelic ? Math.floor(baseDmg * dsRelic.val) : 0;
        const damage = baseDmg + secondHit;

        // 유물: 처형자의 날 (execute_bonus) — 적 HP 25% 미만 시 추가 피해.
        const exRelic = relics.find((r) => r.effect === 'execute_bonus');
        //   2026-11 H4: 절멸자 조합의 처형 문턱 상향(executeThreshold)은 마무리 조합(일반 공격)이 대신한다.
        const exThreshold = exRelic?.val?.threshold || 0;
        const executeTriggered = Boolean(exRelic && (enemy.hp ?? 0) / (enemy.maxHp || 1) < exThreshold);
        const exMult = exRelic?.val?.mult || 0;
        let finalDamage = executeTriggered
            ? Math.floor(damage * (1 + exMult))
            : damage;

        const comboRelic = relics.find((relic) => relic.effect === 'combo_stack');
        let comboTriggered = false;
        if (comboRelic) {
            if ((flags.comboCount || 0) >= comboRelic.val.stack) {
                finalDamage = Math.floor(finalDamage * (1 + comboRelic.val.bonus));
                flags.comboCount = 0;
                comboTriggered = true;
            } else {
                flags.comboCount = (flags.comboCount || 0) + 1;
            }
        }

        const voidHeartRelic = relics.find((relic) => relic.effect === 'void_heart');
        let voidHeartTriggered = false;
        if (voidHeartRelic && flags.voidHeartArmed) {
            finalDamage = Math.floor(finalDamage * voidHeartRelic.val.dmg_mult);
            flags.voidHeartArmed = false;
            voidHeartTriggered = true;
        }

        // 유물: 예언의 돌판 (execute_atk) — 보스 HP 25% 이하 시 ATK 2배
        const executeAtkRelic = relics.find((r) => r.effect === 'execute_atk');
        let executeAtkTriggered = false;
        if (executeAtkRelic && enemy.isBoss && (enemy.hp ?? 0) / Math.max(1, enemy.maxHp || 1) < (executeAtkRelic.threshold || 0.25)) {
            finalDamage = Math.floor(finalDamage * (executeAtkRelic.val || 2.0));
            executeAtkTriggered = true;
        }

        // 유물: 공허의 메아리 (echo_atk) — 스킬 사용 후 다음 일반 공격 피해 강화
        const echoAtkRelic = relics.find((r) => r.effect === 'echo_atk');
        let echoTriggered = false;
        if (echoAtkRelic && flags.echoArmed) {
            finalDamage = Math.floor(finalDamage * (echoAtkRelic.val || 1.8));
            flags.echoArmed = false;
            echoTriggered = true;
        }

        // 2026-10 Wave 53: 그림자 이동이 걸어 둔 다음 공격 배율 — 한 번 쓰면 사라진다.
        const strikeMult = (flags.nextAttackMult ?? 0) > 1 ? (flags.nextAttackMult ?? 1) : 1;
        if (strikeMult > 1) {
            finalDamage = Math.floor(finalDamage * strikeMult);
            flags.nextAttackMult = 0;
        }

        // 유물: 피의 달 (low_hp_dmg) — HP 40% 이하 시 모든 피해 +40%
        const lowHpDmgRelic = relics.find((r) => r.effect === 'low_hp_dmg');
        if (lowHpDmgRelic) {
            const hpRatio = (player.hp ?? 0) / Math.max(1, player.maxHp || BALANCE.DEFAULT_MAX_HP);
            if (hpRatio < (lowHpDmgRelic.threshold || 0.4)) {
                finalDamage = Math.floor(finalDamage * (lowHpDmgRelic.val || 1.4));
            }
        }

        // 숲 조각 받아냄 — 막은 강타 뒤의 피해 행동 한 번(쓰면 사라진다). 없으면 1.
        const staggerMult = getStaggerMult(flags);
        if (staggerMult > 1) {
            finalDamage = Math.floor(finalDamage * staggerMult);
            flags.guardStagger = false;
        }
        finalDamage = Math.floor(finalDamage * getSweepMult(player, enemy));

        // H4 교차 리듬 — 기술 바로 다음 일반 공격.
        if (crossRhythm) finalDamage = Math.floor(finalDamage * crossRhythm.attackMult);
        // H4 마무리(보스) — 문턱 이하 보스에게 피해 배율.
        if (finisher && !finisher.kill) finalDamage = Math.floor(finalDamage * finisher.mult);

        // PR #3: 적 DEF 비율 경감 — 모든 공격 배율 적용 후 최종 1회. armor_pen은 effDef 감소.
        finalDamage = this.mitigateByEnemyDef(finalDamage, enemy.def ?? 0, relics);
        // 숲 조각 무리 — 이 공격이 쓰러뜨리는 동료와 우두머리 감싸기(무리가 아니면 null이고 아래 식은 지금까지와 같다).
        //   절멸자의 마무리는 남은 동료가 감싸도 막지 못한다 — 우두머리와 함께 모두 쓰러진다(BUILD_RULES_SPEC §4).
        const finisherKills = Boolean(finisher?.kill);
        const packStrike = getPackStrike(player, enemy, finisherKills ? getPackCompanions(enemy) : finalDamage > 0 ? 1 : 0, getExtraFells(player, enemy, { synergies: activeSynergies, stagger: staggerMult > 1, byAttack: true }));
        // H4 마무리(일반 적) — 문턱 이하 적은 이 공격으로 쓰러진다.
        if (finisherKills) finalDamage = Math.max(finalDamage, enemy.hp ?? 0);

        const struckEnemy = takePackStrike(enemy, finalDamage, packStrike);
        const newEnemyHp = struckEnemy.hp ?? 0;
        // slice 19: 치명타/약점/저항/연격을 본문 태그로 통합 — 기존엔 같은 정보가
        //   별도 로그 4건으로 중복 출력되어 한 턴 로그 burst의 주범이었음.
        const tags = [];
        if (isCrit) tags.push(MSG.COMBAT_TAG_CRIT);
        if (enemy.guarding) tags.push(MSG.COMBAT_TAG_GUARD_BREAK);
        if (elementMultiplier > 1) tags.push(MSG.COMBAT_TAG_ELEMENT_WEAK);
        if (elementMultiplier < 1) tags.push(MSG.COMBAT_TAG_ELEMENT_RESIST);
        if (dsRelic && secondHit > 0) tags.push(MSG.COMBAT_TAG_DOUBLE_STRIKE(secondHit));
        if (apRelic) tags.push(MSG.COMBAT_TAG_ARMOR_IGNORE);
        if (comboTriggered) tags.push(MSG.COMBAT_TAG_COMBO);
        if (voidHeartTriggered) tags.push(MSG.COMBAT_TAG_VOID_HEART);

        // cycle 229: 일반 공격 사용 시 spellStackCount 리셋 (연속 스킬 사용 깨짐).
        //   spell_stack 유물 보유 여부와 무관하게 reset (다음 사용 대비 깨끗한 상태).
        //   H4: 일반 공격은 교차 리듬의 '직전 기술'을 지우고, 교차 리듬을 받았으면 이번 적 행동의 받는 피해 감소를 세운다.
        const { afterSkill: _afterSkill, ...restFlags } = flags;
        updatedPlayer = {
            ...updatedPlayer,
            combatFlags: { ...restFlags, spellStackCount: 0, ...(crossRhythm && crossRhythm.guard > 0 ? { crossGuard: crossRhythm.guard } : {}) },
        };
        if (isCrit) {
            updatedPlayer = this.applyCritMpRestore(updatedPlayer, relics, logs);
        }

        // cycle 153: 시너지 'vampire_lord' / 'blood_immortal' — 흡혈(가장 큰 비율, Wave 56).
        // cycle 156: 시너지 'hell_reaper' — lifeStealBonus 0.5 추가 흡혈 (일반 공격만 — 설명 "일반 공격으로 준 피해").
        const hellReaperSyn = (stats.activeSynergies || []).find((s) =>
            s.bonus.effect === 'hell_reaper' || s.bonus.lifeStealBonus);
        const totalLifeSteal = getStrongestSynergyLifeSteal(stats.activeSynergies) + (hellReaperSyn?.bonus.lifeStealBonus || 0);
        // 2026-11 B5: 장 보스 규칙 '혈월' — 흡혈이 생명을 회복하지 않는다.
        if (totalLifeSteal > 0 && !isRuleLifestealSealed(enemy)) {
            const steal = Math.floor(finalDamage * totalLifeSteal);
            if (steal > 0) {
                updatedPlayer = { ...updatedPlayer, hp: healWithinMax(updatedPlayer.hp ?? player.hp, steal, stats.maxHp || updatedPlayer.maxHp || player.maxHp) };
                logs.push({ type: 'heal', mark: MARK.heroRelic, text: MSG.RELIC_LIFESTEAL_PROC(Boolean(hellReaperSyn), steal) });
            }
        }

        logs.unshift({
            type: isCrit ? 'critical' : 'combat',
            text: MSG.COMBAT_ATTACK_DETAIL(enemy.name, finalDamage, Math.max(0, newEnemyHp), enemy.maxHp, tags)
        });
        // slice 19: 치명타/약점/저항/연격 별도 로그 제거 — 본문 태그로 통합 완료.
        //   희귀 유물 proc 로그(처형/연속 베기/허공/예언/메아리)는 흥분 모먼트라 보존.
        if (executeTriggered) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_EXECUTE_PROC });
        if (comboTriggered) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_COMBO_PROC });
        if (voidHeartTriggered) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_VOID_HEART_PROC });
        if (executeAtkTriggered) logs.push({ type: 'critical', mark: MARK.heroRelic, text: MSG.RELIC_EXECUTE_ATK_PROC });
        if (echoTriggered) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_ECHO_ATK_PROC });
        if (strikeMult > 1) logs.push({ type: 'event', text: MSG.NEXT_ATTACK_MULT_PROC(strikeMult) });
        if (pursuitCrit) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.BEHAVIOR_COMBO_PURSUIT_PROC(getBehaviorComboLabel(activeSynergies, 'void_pursuit'), enemy.name) });
        if (crossRhythm) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.BEHAVIOR_COMBO_CROSS_RHYTHM_PROC(getBehaviorComboLabel(activeSynergies, 'cross_rhythm'), Math.round(crossRhythm.guard * 100)) });
        if (staggerMult > 1) logs.push({ type: 'event', text: MSG.SLICE_STAGGER_PROC(staggerMult) });
        logs.push(...getPackStrikeLogs(enemy, packStrike, finalDamage >= (enemy.hp ?? 0)));
        updatedPlayer = rewardFelled(updatedPlayer, enemy, packStrike?.felled ?? 0, stats.maxHp, logs);
        if (finisher && (finisherKills || !finisher.kill)) logs.push({ type: 'critical', text: finisher.kill
            ? MSG.BEHAVIOR_COMBO_FINISHER_KILL(getBehaviorComboLabel(activeSynergies, 'finisher'), enemy.name)
            : MSG.BEHAVIOR_COMBO_FINISHER_BOSS(getBehaviorComboLabel(activeSynergies, 'finisher'), finisher.mult) });

        // cycle 152: 'on_hit_freeze' (frost_anchor) — val 확률로 적 1턴 빙결.
        let postHitEnemy: Monster = { ...struckEnemy, guarding: false };
        const freezeRelic = relics.find((r) => r.effect === 'on_hit_freeze');
        if (freezeRelic && newEnemyHp > 0 && random() < (freezeRelic.val || 0)) {
            postHitEnemy = this.applyStatusEffectToEnemy(postHitEnemy, 'freeze');
            logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_FREEZE_ON_HIT(enemy.name) });
        }

        // cycle 159: entropy_tick / entropy_brand — 매 N턴 적 maxHp 비율 고정 피해.
        const entropyResult = this.applyEntropyTick(updatedPlayer, postHitEnemy, stats.activeSynergies || []);
        const entropyDamage = (postHitEnemy.hp ?? 0) - (entropyResult.enemy.hp ?? 0);
        updatedPlayer = entropyResult.player;
        postHitEnemy = holdPackLeader(entropyResult.enemy);
        entropyResult.logs.forEach((l) => logs.push(l));

        return {
            updatedPlayer,
            updatedEnemy: postHitEnemy,
            logs,
            isCrit,
            isVictory: (postHitEnemy.hp ?? 0) <= 0,
            // 숲 조각 싸움만 — 이 행동이 준 피해(감싸기로 막힌 몫 포함). 턴 해석기의 끊기 판정이 읽는다.
            ...(enemy.slice ? { damageDealt: finalDamage + entropyDamage } : {}),
        };
    },

    performSkill(player: Player, enemy: Monster, stats: FullStats, skillArg: Skill | null | undefined, rng?: () => number) {
        const random = typeof rng === 'function' ? rng : Math.random;
        if (!skillArg) {
            return { success: false, logs: [{ type: 'error', text: MSG.SKILL_NONE }] };
        }
        // 아래에서 skill = {...skill, ...branch.override} 로 재대입한다 — 파라미터의
        // 선언 타입이 `Skill | null | undefined`이면 중첩 블록 안의 재대입 이후
        // TypeScript가 좁혀진 타입을 널 포함 선언 타입으로 되돌려 그 아래 90여 곳이
        // 전부 "possibly null" 에러가 된다. non-null만 담는 지역 변수로 옮겨 회피한다
        // (런타임 값/제어 흐름은 완전히 동일).
        let skill: Skill = skillArg;
        const relics = stats.relics || [];
        // 지속 피해 배율 유물 값 검증 — 잘못된 값은 난수를 쓰기 전에 거부한다(relic-dot-multiplier 증빙의 순서).
        getStrongestNumericRelicValue(relics, 'dot_mult');

        // cycle 107: freeze/stun 상태이상 턴 스킵 — attack()와 동일 처리.
        // 스킬 발동 자체가 막히고 MP는 소비되지 않음.
        const incomingStatusSkill = Array.isArray(player.status) ? player.status : [];
        const blockingStatusSkill = incomingStatusSkill.find((s) => s === 'freeze' || s === 'stun');
        if (blockingStatusSkill) {
            const newStatus = incomingStatusSkill.filter((s) => s !== blockingStatusSkill);
            return {
                success: true,
                updatedPlayer: { ...player, status: newStatus },
                updatedEnemy: enemy,
                logs: [{ type: 'warning', text: MSG.PLAYER_STATUS_SKIP(blockingStatusSkill) }],
                isCrit: false,
                isVictory: false,
            };
        }

        // cycle 109: blind miss — attack()와 동일. miss 시 MP 소비 안 됨, status 유지.
        if (incomingStatusSkill.includes('blind') && random() < (BALANCE.BLIND_PLAYER_MISS_CHANCE || 0.30)) {
            return {
                success: true,
                updatedPlayer: { ...player },
                updatedEnemy: enemy,
                logs: [{ type: 'warning', mark: MARK.enemyEvade, text: MSG.SKILL_BLIND_MISS }],
                isCrit: false,
                isVictory: false,
            };
        }

        // cycle 110: fear flinch — attack()와 동일. flinch 시 MP 소비 안 됨, status 유지.
        if (incomingStatusSkill.includes('fear') && random() < (BALANCE.FEAR_PLAYER_FLINCH_CHANCE || 0.25)) {
            return {
                success: true,
                updatedPlayer: { ...player },
                updatedEnemy: enemy,
                logs: [{ type: 'warning', text: MSG.COMBAT_FEAR_FLINCH }],
                isCrit: false,
                isVictory: false,
            };
        }

        // 스킬 분기 선택 적용
        // String(skill.name) — skill.name은 optional(string | undefined)이라 인덱스
        //   타입에는 string이 필요하다. 기존에도 player.skillChoices?.[undefined]는
        //   ToPropertyKey 강제변환으로 "undefined" 문자열 키 조회와 동일했다(값 변화 없음).
        const skillChoiceKey = player.skillChoices?.[String(skill.name)];
        if (skillChoiceKey) {
            const classData = CLASSES[player.job as string];
            const branches = classData?.skillBranches?.[String(skill.name)];
            if (branches) {
                const branch = branches.find((b) => b.choice === skillChoiceKey);
                if (branch?.override) {
                    skill = { ...skill, ...branch.override };
                }
            }
        }

        // 2026-11 B5: 장 보스 규칙 '얼어붙은 마력' — 기력 소모 두 배. 재사용 대기 도출은 원래 소모(`baseMpCost`)로 한다.
        const baseMpCost = skill.mp || BALANCE.SKILL_MP_COST;
        const mpCost = getRuleSkillMpCost(baseMpCost, enemy);
        const loadout = player.skillLoadout || this.DEFAULT_SKILL_LOADOUT;
        const cooldowns: Record<string, number> = { ...(loadout.cooldowns || {}) };
        const cooldown = cooldowns[String(skill.name)] || 0;

        // escape_100: 즉시 100% 전투 이탈 (무당 공허의 문 / 시간술사 순간 이동)
        if (skill.effect === 'escape_100') {
            // 2026-11 B5: 장 보스 규칙 '마왕의 영역' — 도주할 수 없다(기력 · 차례를 쓰지 않는다).
            if (isRuleEscapeSealed(enemy)) {
                return { success: false, logs: [{ type: 'warning', text: getChapterRuleBlockedLog(enemy) ?? MSG.ESCAPE_FAIL }] };
            }
            if ((player.mp ?? 0) < mpCost) {
                return { success: false, logs: [{ type: 'error', text: MSG.SKILL_NO_MP }] };
            }
            const updatedPlayer = { ...player, mp: (player.mp ?? 0) - mpCost };
            return {
                success: true,
                forceEscape: true,
                updatedPlayer,
                updatedEnemy: enemy,
                logs: [{ type: 'success', text: `[${skill.name}] ${MSG.ESCAPE_SUCCESS}` }],
                isCrit: false,
                isVictory: false
            };
        }

        // 2026-11 H4 전투 물약술 — 전투 중 소모품을 썼으면 이 기술은 재사용 대기 · 기력과 무관하게 나간다(한 번).
        const behaviorSyns = stats.activeSynergies || [];
        const potionSkill = isPotionSkillReady(behaviorSyns, player.combatFlags);
        if (cooldown > 0 && !potionSkill) {
            return { success: false, logs: [{ type: 'error', text: MSG.SKILL_ON_COOLDOWN(String(skill.name), cooldown) }] };
        }
        if ((player.mp ?? 0) < mpCost && !potionSkill) {
            return { success: false, logs: [{ type: 'error', text: MSG.SKILL_NO_MP }] };
        }

        // 유물: 주문 메아리 (free_skill) — 확률 MP 무료. 중복 보유 시 최강값 1개만 적용(Codex 권한 정책).
        const baseFreeSkillChance = getStrongestNumericRelicValue(relics, 'free_skill');
        const hasFreeSkillRelic = baseFreeSkillChance > 0;
        // 2026-10 Wave 56: 비전 파동 "기력을 소모하지 않을 확률 두 배"(이전에는 읽는 곳이 없었다) ·
        //   비전 특이점 "확률 35%"(이전에는 유물 확률에 35%를 더해 43 · 50%였다 — 이제 최소 35%).
        const activeSyns = stats.activeSynergies || [];
        const arcaneSurge = activeSyns.some((s) => s.bonus.effect === 'arcane_surge');
        const singularityChance = activeSyns.reduce((best: number, s) => Math.max(best, s.bonus.freeSkillChance || 0), 0);
        const freeChance = Math.min(1, Math.max(baseFreeSkillChance * (arcaneSurge ? 2 : 1), singularityChance));
        // cycle 163: 'cooldown_reduce' (시간 군주의 왕관) — val.firstFree=true면 전투 첫 스킬 MP 무소비.
        //   cycle 151에서 cdReduction만 적용 → firstFree 보조 메커니즘 추가.
        const playerFlags = player.combatFlags || {};
        const cdRelicForFree = relics.find((r) => r.effect === 'cooldown_reduce');
        const firstFreeAvailable = cdRelicForFree?.val?.firstFree && !playerFlags.firstSkillUsed;
        //   H4: 전투 물약술은 무료 판정 난수를 그대로 쓴 뒤 비용을 0으로 둔다(뒤의 난수열이 밀리지 않는다).
        const rolledMpCost = firstFreeAvailable
            ? 0
            : (freeChance > 0 && random() < freeChance) ? 0 : mpCost;
        const actualMpCost = potionSkill ? 0 : rolledMpCost;

        const skillElem = getSkillElement(skill, stats);
        const elementMultiplier = this.getElementMultiplier(skillElem, enemy, relics);
        // cycle 155: 시너지 'arcane_singularity' — bonus.skillMult 0.3 "기술 피해 30% 증가".
        // 2026-10 Wave 56: 위력에 0.3을 더하던 것(위력 2 → +15%, 4 → +7%)을 피해 × 1.3으로 바꿨다.
        const skillMultSyn = (stats.activeSynergies || []).find((s) =>
            s.bonus.effect === 'arcane_singularity' || s.bonus.skillMult);
        const skillDamageSynMult = 1 + (skillMultSyn?.bonus.skillMult || 0);
        // cycle 242: skill.crit branch override 우선, fallback stats.critChance.
        //   도적 '치명 특화' (crit 0.7) / 어쌔신 '치명 암살' (crit 0.95) branch가 dispatch 0건이던 dead config.
        //   skill.crit 미정의 시 stats.critChance(equipment / relic / 시너지 / 칭호 합산) 사용.
        // 2026-10 Wave 54: `stealthCrit` — 은신 중일 때만 그 치명 확률(등 찌르기 "은신 중 60% 치명타").
        const stealthed = (player.combatFlags?.stealthHits ?? 0) > 0;
        const skillCritChance = (typeof skill.stealthCrit === 'number' && stealthed)
            ? Math.max(0, Math.min(1, skill.stealthCrit))
            : (typeof skill.crit === 'number')
                ? Math.max(0, Math.min(1, skill.crit))
                : (typeof stats.critChance === 'number' ? stats.critChance : undefined);
        // 2026-10 Wave 52(소유자 결정 "피해를 없앤다"): 보조 기술(위력 `mult` 없음 — 버프 · 약화 · 회복 · 템포)은
        //   기본 피해를 주지 않는다. 이전에는 `mult || 1.5`로 설명에 없는 공격력 1.5배 피해를 줬다. 피해 판정
        //   (분산 · 치명타 · 속성)도 굴리지 않으므로 보조 기술은 치명타 기력 회복 · 흡수 · 속성 태그를 만들지 않는다.
        //   언데드 · 마족에 대한 신성 피해(`smite`)는 회복량에서 따로 계산한다.
        const dealsDamage = isDamagingSkill(skill);
        // H4 추격 · 셋째 박자 — 위력 있는 기술만. 추격은 행동 전 적 기절 상태로 판정하고 치명 판정 난수는 그대로 쓴다.
        const pursuitCritSkill = dealsDamage && isPursuitCrit(behaviorSyns, enemy);
        const thirdBeat = dealsDamage ? getThirdBeat(behaviorSyns, player.combatFlags, Boolean(enemy.slice)) : null;
        const beatMult = thirdBeat?.ready ? thirdBeat.mult : 1;
        // 유물: 드래곤 발톱 (crit_dmg) — 크리티컬 피해 배율 상승
        const critDmgRelicSkill = relics.find((r) => r.effect === 'crit_dmg');
        // cycle 154: 시너지 'primordial_wrath' — 스킬 크리에도 bonus.critDmg 곱셈 적용.
        const synCritDmgSkill = getStrongestSynergyCritDmg(stats.activeSynergies);
        // 2026-10 Wave 54: 연속 타격(`hits`) — 타격마다 피해 · 치명을 따로 굴린다(이중 자상 "두 번 연속 공격, 각 70% 치명타").
        //   한 번 타격은 이전과 같은 난수 순서다. 적의 방어 자세는 `ignoreGuard`(파워배시)가 무시한다.
        //   숲 조각 축복 '벼랑 끝'은 한 번 더 친다(없으면 0). 그 타격도 따로 굴린다.
        const extraHits = dealsDamage ? getExtraSkillHits(player, enemy, stats.maxHp) : 0;
        const hits = dealsDamage ? Math.max(1, Math.floor(skill.hits ?? 1)) + extraHits : 0;
        let damage = 0;
        let isCrit = false;
        for (let hit = 0; hit < hits; hit += 1) {
            const roll = this.calculateDamage(stats, {
                mult: skill.mult ?? 0,
                guarding: !!enemy.guarding && !skill.ignoreGuard,
                elementMultiplier,
                rng: random,
                ...(isRuleCritSealed(enemy) ? { critChance: 0 } : pursuitCritSkill ? { critChance: 1 } : typeof skillCritChance === 'number' ? { critChance: skillCritChance } : {})
            });
            const hitCritMult = (critDmgRelicSkill?.val || 1) * (roll.isCrit && synCritDmgSkill > 1 ? synCritDmgSkill : 1);
            damage += (roll.isCrit && (critDmgRelicSkill || synCritDmgSkill > 1)) ? Math.floor(roll.damage * hitCritMult) : roll.damage;
            if (roll.isCrit) isCrit = true;
        }

        // cycle 229: 'spell_stack' (주문 직조자 spell_weaver) — 스킬 연속 사용 시 데미지 +perStack% 누적,
        //   max로 cap. 일반 공격(attack)이 spellStackCount를 0으로 리셋. 이전엔 정의만 있고 dispatch
        //   path 0건이던 silent dead config 8번째 (cycle 222-228 시리즈 마지막 합류).
        const spellStackRelic = relics.find((r) => r.effect === 'spell_stack');
        if (spellStackRelic) {
            const perStack = spellStackRelic.val?.perStack || 0;
            const maxStack = spellStackRelic.val?.max || 0.6;
            const prevStack = player.combatFlags?.spellStackCount || 0;
            const stackBonus = Math.min(maxStack, prevStack * perStack);
            if (stackBonus > 0) {
                damage = Math.floor(damage * (1 + stackBonus));
            }
        }

        // 2026-10 Wave 56: 기술 지속 피해 추가 타격(20%)도 유물의 대상(`dotScope`)을 따른다 — 죽음의 낙인은 출혈을 키우지 않는다.
        const skillDotTarget = (['burn', 'poison', 'bleed'] as const).find((dot) => dot === String(skill.effect));
        const dotMult = skillDotTarget ? getRelicDotMult(relics, skillDotTarget) : 1;
        const hasDotMultRelic = Boolean(skillDotTarget) && relics.some((relic) => relic.effect === 'dot_mult'
            && (!relic.dotScope || relic.dotScope.includes(skillDotTarget!)));
        //   2026-11 B5: 장 보스 규칙 '망자의 봉인' — 지속 피해 추가 타격도 없다.
        const extraDamage = skillDotTarget && !isRuleDotSealed(enemy)
            ? Math.floor(damage * 0.2 * dotMult)
            : 0;

        // 유물: 정신 연소 (skill_mult) — 스킬 피해 70% 증가
        const smRelic = relics.find((r) => r.effect === 'skill_mult');
        const smMult = smRelic ? (1 + smRelic.val) : 1;
        // 유물: 피의 달 (low_hp_dmg) — HP 40% 이하 시 모든 피해 +40%
        const lowHpDmgRelicSkill = relics.find((r) => r.effect === 'low_hp_dmg');
        const lowHpMultSkill = (lowHpDmgRelicSkill && (player.hp ?? 0) / Math.max(1, player.maxHp || BALANCE.DEFAULT_MAX_HP) < (lowHpDmgRelicSkill.threshold || 0.4))
            ? (lowHpDmgRelicSkill.val || 1.4) : 1;
        // PR #3: 적 DEF 비율 경감 — 스킬 배율 전부 적용 후 최종 1회 (attack()과 동일 패턴).
        // 2026-10 Wave 53: 그림자 이동이 걸어 둔 다음 공격 배율 — 위력 있는 기술도 "다음 공격"이다.
        const pendingStrikeMult = dealsDamage ? (player.combatFlags?.nextAttackMult ?? 0) : 0;
        const strikeMult = pendingStrikeMult > 1 ? pendingStrikeMult : 1;
        // 2026-10 Wave 56: "공격" · "피해"라 말하는 유물은 위력 있는 기술에도 적용한다(소유자 결정 "설명대로 구현") —
        //   처형자의 날 · 절멸자(적 생명이 임계 미만), 허공의 심장(다음 첫 공격 300%), 예언의 돌판(보스 생명 25% 미만 2배).
        //   이전에는 일반 공격에서만 읽었다. 순서와 판정은 attack()과 같다.
        let relicSkillMult = 1;
        let skillExecuteTriggered = false;
        let skillVoidHeartTriggered = false;
        let skillProphecyTriggered = false;
        if (dealsDamage) {
            const exRelicSkill = relics.find((r) => r.effect === 'execute_bonus');
            const exThresholdSkill = exRelicSkill?.val?.threshold || 0;
            const enemyHpRatio = (enemy.hp ?? 0) / Math.max(1, enemy.maxHp || 1);
            if (exRelicSkill && enemyHpRatio < exThresholdSkill) {
                relicSkillMult *= 1 + (exRelicSkill?.val?.mult || 0);
                skillExecuteTriggered = true;
            }
            const voidHeartSkill = relics.find((r) => r.effect === 'void_heart');
            if (voidHeartSkill && player.combatFlags?.voidHeartArmed) {
                relicSkillMult *= voidHeartSkill.val.dmg_mult;
                skillVoidHeartTriggered = true;
            }
            const prophecySkill = relics.find((r) => r.effect === 'execute_atk');
            if (prophecySkill && enemy.isBoss && enemyHpRatio < (prophecySkill.threshold || 0.25)) {
                relicSkillMult *= prophecySkill.val || 2.0;
                skillProphecyTriggered = true;
            }
        }
        // 숲 조각 받아냄 — 막은 강타 뒤의 피해 행동 한 번. 없으면 1이라 곱은 그대로다.
        const staggerMult = dealsDamage ? getStaggerMult(player.combatFlags) : 1;
        const sweepMult = getSweepMult(player, enemy);
        const rawTotalDamage = Math.floor((damage + extraDamage) * smMult * lowHpMultSkill * strikeMult * relicSkillMult * skillDamageSynMult * beatMult * staggerMult * sweepMult);
        const totalDamage = dealsDamage ? this.mitigateByEnemyDef(rawTotalDamage, enemy.def ?? 0, relics) : 0;
        // 숲 조각 무리 — 친 수만큼 동료가 쓰러진다(무리가 아니면 null).
        const packStrike = getPackStrike(player, enemy, totalDamage > 0 ? hits : 0, getExtraFells(player, enemy, { synergies: behaviorSyns, stagger: staggerMult > 1, bySkill: true }));
        const struckEnemy = exposeToEnemy(takePackStrike(enemy, totalDamage, packStrike), extraHits);
        const newEnemyHp = struckEnemy.hp ?? 0;

        // logs 선언을 status effect 검사 이전으로 이동 (use-before-declaration 버그 수정).
        // slice 19: 치명타/약점/저항을 본문 태그로 통합 (attack 경로와 동일 패턴) —
        //   별도 로그 burst 제거.
        const skillTags: string[] = [];
        if (hits > 1) skillTags.push(MSG.COMBAT_TAG_HITS(hits));
        if (isCrit) skillTags.push(MSG.COMBAT_TAG_CRIT);
        if (skill.ignoreGuard && enemy.guarding) skillTags.push(MSG.COMBAT_TAG_GUARD_BREAK);
        if (elementMultiplier > 1) skillTags.push(MSG.COMBAT_TAG_ELEMENT_WEAK);
        if (elementMultiplier < 1) skillTags.push(MSG.COMBAT_TAG_ELEMENT_RESIST);
        const logs: LootLog[] = [dealsDamage ? {
            type: isCrit ? 'critical' : 'combat',
            text: MSG.SKILL_USE(skill.name, totalDamage, enemy.name, Math.max(0, newEnemyHp), enemy.maxHp, skillTags)
        } : { type: 'combat', text: MSG.SKILL_USE_SUPPORT(skill.name) }];
        if (extraHits > 0) logs.push({ type: 'event', text: MSG.SLICE_BLESSING_DOUBLE_EDGE(getClimbBlessingName('double_edge')) });
        if (staggerMult > 1) logs.push({ type: 'event', text: MSG.SLICE_STAGGER_PROC(staggerMult) });
        if (totalDamage > 0) logs.push(...getPackStrikeLogs(enemy, packStrike, totalDamage >= (enemy.hp ?? 0)));

        // 적에게 상태이상 부여 (#5)
        // stun/freeze/poison/burn/bleed/blind/fear/curse/taunt 통합 처리
        const STATUS_EFFECTS_TO_ENEMY = ['stun', 'freeze', 'poison', 'burn', 'bleed', 'blind', 'fear', 'curse', 'taunt'];
        let postEffectEnemy: Monster = { ...struckEnemy, guarding: false };
        // 2026-09 Wave 6 X2: DOT_LABELS(8종 StatusId)에 taunt('도발', StatusId 밖 전용 효과)만 더한다.
        const effectLabels: Record<string, string> = { ...MSG.DOT_LABELS, taunt: '도발' };
        // cycle 239: skill.effectChance 게이트 — branch override의 확률적 status proc 처리.
        //   기존엔 100% 부여로 '20% 확률 기절 1턴' / '40% 확률 출혈' 같은 branch가 항상 trigger.
        //   effectChance 미정의 시 default 1.0 (100%) — 회귀 가드.
        const effectChance = skill.effectChance !== undefined ? Math.max(0, Math.min(1, skill.effectChance)) : 1;
        // cycle 241: skill.stunTurn override — branch B '마비 번개' (stunTurn 2) 등이 광고하던 다중 턴 stun을
        //   읽어주지 못해 영원히 1턴만 적용되던 silent dead config fix. stun/freeze는 stunnedTurns 카운터 공용.
        // 2026-10 Wave 54: 기절 · 빙결 기술의 `turn`도 지속 턴이다(시간 왜곡 2턴 · 시간 정지 3턴 · 시간 결빙 2턴) —
        //   `stunTurn`만 읽던 동안 셋 다 1턴이었다. 분기의 `stunTurn`이 우선한다.
        const stunTurn = Math.max(1, Math.floor(skill.stunTurn
            || ((skill.effect === 'stun' || skill.effect === 'freeze') ? (skill.turn || 0) : 0)
            || 1));
        // cycle 244: skill.curseTurn override — '지속 저주' branch B (curseTurn 3) 등 cursedTurns 카운터 override.
        //   미정의 시 default 3 (applyStatusEffectToEnemy curse case와 동일). max(prev, curseTurn) 단축 방지.
        const curseTurn = Math.max(1, Math.floor(skill.curseTurn || 3));
        const appliedEffects: string[] = [];
        if (STATUS_EFFECTS_TO_ENEMY.includes(String(skill.effect)) && random() < effectChance) {
            appliedEffects.push(String(skill.effect));
            const preEffectEnemy = postEffectEnemy;
            postEffectEnemy = this.applyStatusEffectToEnemy(postEffectEnemy, String(skill.effect));
            // 2026-09 Wave 42: 약화 기술이 광고하는 지속 턴 · 약화 폭을 기술 데이터에서 읽는다. 이전에는
            //   공포가 기술과 무관하게 2턴 · 공격력 −30%였다('군주의 위엄' 4턴 −35%, '전투 함성' 3턴 −25%).
            const debuffTurns = Math.floor(skill.turn || 0);
            if (skill.effect === 'fear') {
                const fearMult = typeof skill.val === 'number' && skill.val > 0 && skill.val < 1 ? skill.val : BALANCE.FEAR_ATK_MULT;
                postEffectEnemy = {
                    ...postEffectEnemy,
                    fearTurns: debuffTurns > 0 ? debuffTurns : postEffectEnemy.fearTurns,
                    fearAtkMult: mergeFearAtkMult(preEffectEnemy, fearMult),
                };
            }
            if (skill.effect === 'blind' && debuffTurns > 0) postEffectEnemy = { ...postEffectEnemy, blindTurns: debuffTurns };
            if (skill.effect === 'taunt' && debuffTurns > 0) postEffectEnemy = { ...postEffectEnemy, tauntTurns: debuffTurns };
            if (skill.effect === 'stun' || skill.effect === 'freeze') {
                postEffectEnemy = { ...postEffectEnemy, stunnedTurns: Math.max(postEffectEnemy.stunnedTurns ?? 0, stunTurn) };
            }
            if (skill.effect === 'curse') {
                postEffectEnemy = { ...postEffectEnemy, cursedTurns: Math.max(postEffectEnemy.cursedTurns ?? 0, curseTurn) };
            }
            if (effectLabels[String(skill.effect)]) {
                logs.push({ type: 'event', text: MSG.SKILL_ENEMY_STATUS_APPLIED(skill.name, enemy.name, effectLabels[String(skill.effect)]) });
            }
        }
        // 분기 선택으로 추가된 2차 상태이상 (effectChance 동일 적용)
        if (skill.secondEffect && STATUS_EFFECTS_TO_ENEMY.includes(skill.secondEffect) && random() < effectChance) {
            appliedEffects.push(skill.secondEffect);
            postEffectEnemy = this.applyStatusEffectToEnemy(postEffectEnemy, skill.secondEffect);
            if (skill.secondEffect === 'stun' || skill.secondEffect === 'freeze') {
                postEffectEnemy = { ...postEffectEnemy, stunnedTurns: Math.max(postEffectEnemy.stunnedTurns ?? 0, stunTurn) };
            }
            if (skill.secondEffect === 'curse') {
                postEffectEnemy = { ...postEffectEnemy, cursedTurns: Math.max(postEffectEnemy.cursedTurns ?? 0, curseTurn) };
            }
            if (effectLabels[skill.secondEffect]) {
                logs.push({ type: 'event', text: MSG.SKILL_BRANCH_STATUS_APPLIED(enemy.name, effectLabels[skill.secondEffect]) });
            }
        }
        // 2026-10 Wave 55(소유자 결정 "전부 설명대로"): 이 기술이 건 지속 피해의 지속 턴 · 배율.
        //   `turn`이 있는 지속 피해 기술(출혈베기 · 영혼 소환 "3턴간")은 그 턴만큼 적 행동마다 피해를 준다. 이미 전투 내내
        //   걸려 있던 같은 지속 피해(턴 없음)는 짧게 덮지 않는다. `turn`이 없는 기술이 건 지속 피해는 전투 내내다(이전과 같다).
        //   `dotDamageMult`(출혈베기 A · 독바르기 A · 독 보강 · 역병의 안개 "+50%")는 그 지속 피해의 틱 피해 배율이다.
        const appliedDots = appliedEffects.filter((effect): effect is EnemyDotId => effect === 'burn' || effect === 'poison' || effect === 'bleed');
        if (appliedDots.length > 0) {
            const dotDuration = Math.max(0, Math.floor(skill.turn || 0));
            const turns: Partial<Record<EnemyDotId, number>> = { ...(postEffectEnemy.dotTurns || {}) };
            const mults: Partial<Record<EnemyDotId, number>> = { ...(postEffectEnemy.dotMults || {}) };
            for (const dot of appliedDots) {
                const permanentBefore = (enemy.dots || []).includes(dot) && enemy.dotTurns?.[dot] === undefined;
                if (dotDuration > 0 && !permanentBefore) turns[dot] = Math.max(turns[dot] ?? 0, dotDuration);
                if (dotDuration === 0) delete turns[dot];
                if ((skill.dotDamageMult ?? 0) > 1) mults[dot] = Math.max(mults[dot] ?? 1, skill.dotDamageMult ?? 1);
            }
            const { dotTurns: _previousTurns, ...rest } = postEffectEnemy;
            postEffectEnemy = {
                ...rest,
                ...(Object.keys(turns).length ? { dotTurns: turns } : {}),
                ...(Object.keys(mults).length ? { dotMults: mults } : {}),
            };
        }
        // 2026-10 Wave 56: 동결의 닻 "공격 시" — 위력 있는 기술이 적중해도 빙결 판정을 굴린다(이전에는 일반 공격만).
        const freezeRelicSkill = relics.find((r) => r.effect === 'on_hit_freeze');
        if (freezeRelicSkill && totalDamage > 0 && (postEffectEnemy.hp ?? 0) > 0 && random() < (freezeRelicSkill.val || 0)) {
            postEffectEnemy = this.applyStatusEffectToEnemy(postEffectEnemy, 'freeze');
            logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_FREEZE_ON_HIT(enemy.name) });
        }
        const updatedEnemy = postEffectEnemy;

        const updatedPlayer: Player = {
            ...player,
            mp: (player.mp ?? 0) - actualMpCost,
            skillLoadout: { selected: loadout.selected || 0, cooldowns: { ...cooldowns } },
            combatFlags: {
                ...this.getCombatFlags(player),
                comboCount: 0,
                // cycle 163: cooldown_reduce.firstFree — 첫 스킬 사용 후 플래그 set.
                firstSkillUsed: true,
                // cycle 229: spell_stack — 스킬 사용 시 stackCount 증분. 일반 공격 시 0으로 리셋
                //   (attack 메서드에서 처리). spell_stack 유물 미보유여도 카운터 증분은 안전 (값 사용
                //   여부는 데미지 계산 시 유물 체크).
                spellStackCount: spellStackRelic
                    ? Math.min((player.combatFlags?.spellStackCount || 0) + 1, 999)
                    : (player.combatFlags?.spellStackCount || 0),
                ...(strikeMult > 1 ? { nextAttackMult: 0 } : {}),
                ...(staggerMult > 1 ? { guardStagger: false } : {}),
                ...(skillVoidHeartTriggered ? { voidHeartArmed: false } : {}),
                // H4: 교차 리듬은 기술 뒤를 기억하고, 셋째 박자는 위력 기술을 센다. 전투 물약술의 준비는 이 기술이 쓴다.
                ...(behaviorSyns.some((s) => s.bonus.effect === 'cross_rhythm') ? { afterSkill: true } : {}),
                ...(thirdBeat ? { beatCount: nextBeatCount(thirdBeat) } : {}),
                ...(potionSkill ? { potionReady: false } : {}),
            }
        };
        if (potionSkill) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.BEHAVIOR_COMBO_POTION_SKILL_PROC(getBehaviorComboLabel(behaviorSyns, 'battle_alchemy'), String(skill.name)) });
        if (pursuitCritSkill) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.BEHAVIOR_COMBO_PURSUIT_PROC(getBehaviorComboLabel(behaviorSyns, 'void_pursuit'), enemy.name) });
        if (thirdBeat?.ready) logs.push({ type: 'critical', mark: MARK.heroRelic, text: MSG.BEHAVIOR_COMBO_THIRD_BEAT_PROC(getBehaviorComboLabel(behaviorSyns, 'third_beat'), thirdBeat.mult) });
        if (strikeMult > 1) logs.push({ type: 'event', text: MSG.NEXT_ATTACK_MULT_PROC(strikeMult) });
        if (skillExecuteTriggered) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_EXECUTE_PROC });
        if (skillVoidHeartTriggered) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_VOID_HEART_PROC });
        if (skillProphecyTriggered) logs.push({ type: 'critical', mark: MARK.heroRelic, text: MSG.RELIC_EXECUTE_ATK_PROC });
        // 2026-10 Wave 53: 생명을 바치는 기술(어둠의 서약) — 현재 생명의 `hpCost`. 1 아래로 내려가지 않는다.
        if ((skill.hpCost ?? 0) > 0) {
            const hpCost = Math.floor((player.hp ?? 0) * (skill.hpCost ?? 0));
            if (hpCost > 0) {
                updatedPlayer.hp = Math.max(1, (player.hp ?? 0) - hpCost);
                logs.push({ type: 'warning', text: MSG.SKILL_HP_COST(String(skill.name), (player.hp ?? 0) - updatedPlayer.hp) });
            }
        }
        // cycle 151: 'cooldown_reduce' (시간 군주의 왕관) — 스킬 사용 시 초기 쿨다운 -val.cdReduction. firstFree는 별도 사이클.
        const cdRelic = relics.find((r) => r.effect === 'cooldown_reduce');
        // cycle 155: 시너지 'time_dominator' — bonus.cdReduction 2 추가. 유물과 합산.
        const timeDomSyn = (stats.activeSynergies || []).find((s) =>
            s.bonus.effect === 'time_dominator' || s.bonus.cdReduction);
        const cdReduction = (cdRelic?.val?.cdReduction || 0) + (timeDomSyn?.bonus.cdReduction || 0);
        const baseCd = skill.cooldown || Math.max(1, Math.ceil(baseMpCost / 15));
        // updatedPlayer.skillLoadout은 위 literal에서 항상 채워 넣었다(non-null 단언, 런타임 값 변화 없음).
        //   2026-11 B5: 장 보스 규칙 '과부하 회로' — 줄인 뒤의 대기를 두 배로.
        updatedPlayer.skillLoadout!.cooldowns[String(skill.name)] = getRuleSkillCooldown(Math.max(0, baseCd - cdReduction), enemy);

        // 유물: 영혼 흡수 (skill_lifesteal) — 스킬 피해의 10% HP 흡수
        const effectiveMaxHp = stats.maxHp || updatedPlayer.maxHp || player.maxHp;
        // 2026-11 B5: 장 보스 규칙 '혈월' — 흡혈 · 흡수(영혼 흡수 · 조합 흡혈 · 흡수 기술)가 생명을 회복하지 않는다.
        const lifestealSealed = isRuleLifestealSealed(enemy);
        const slRelic = lifestealSealed ? undefined : relics.find((r) => r.effect === 'skill_lifesteal');
        if (slRelic) {
            const heal = Math.floor(totalDamage * slRelic.val);
            updatedPlayer.hp = healWithinMax(updatedPlayer.hp ?? player.hp, heal, effectiveMaxHp);
        }
        // 2026-10 Wave 56: 흡혈 군주 · 혈맹 불사 "모든 공격으로 준 피해" — 위력 있는 기술의 피해도 흡혈한다.
        const synLifeStealSkill = dealsDamage && !lifestealSealed ? getStrongestSynergyLifeSteal(stats.activeSynergies) : 0;
        if (synLifeStealSkill > 0 && totalDamage > 0) {
            const steal = Math.floor(totalDamage * synLifeStealSkill);
            if (steal > 0) {
                updatedPlayer.hp = healWithinMax(updatedPlayer.hp ?? player.hp, steal, effectiveMaxHp);
                logs.push({ type: 'heal', mark: MARK.heroRelic, text: MSG.RELIC_LIFESTEAL_PROC(false, steal) });
            }
        }
        if (isCrit) {
            const critLogs: LootLog[] = [];
            const restoredPlayer = this.applyCritMpRestore(updatedPlayer, relics, critLogs);
            updatedPlayer.mp = restoredPlayer.mp;
            critLogs.forEach((entry) => logs.push(entry));
        }

        // 2026-09 Wave 42: 회복 기술('hp_regen')은 type이 'buff'여도 강화 칸(tempBuff)을 쓰지 않는다 — 쓰면
        //   빈 강화(공격 0 · 방어 0)가 켜져 있던 방어 강화를 지웠다(기적의 손길이 신성한 보호막을 끔).
        //   defBonus가 있는 분기('수호의 손길')는 아래 else-if가 방어 강화를 그대로 준다.
        const isRegenSkill = skill.effect === 'hp_regen';
        if ((skill.type === 'buff' && !isRegenSkill) || ['atk_up', 'def_up', 'all_up', 'berserk', 'counter'].includes(String(skill.effect)) || skill.atkBonus !== undefined) {
            // 2026-11 B5: 장 보스 규칙 '열기의 장막' — 기술로 건 강화의 지속 턴 절반(올림).
            const buff: { atk: number; def: number; turn: number; name: string | undefined; counterChance?: number } = { atk: 0, def: 0, turn: getRuleBuffTurns(skill.turn || 3, enemy), name: skill.name };
            if (skill.effect === 'atk_up') buff.atk = Math.max(0.15, (skill.val || 1.3) - 1);
            if (skill.effect === 'def_up') buff.def = Math.max(0.15, (skill.val || 1.3) - 1);
            if (skill.effect === 'all_up') {
                buff.atk = Math.max(0.15, (skill.val || 1.3) - 1);
                buff.def = Math.max(0.15, (skill.val || 1.3) - 1);
            }
            if (skill.effect === 'berserk') {
                buff.atk = Math.max(0.2, (skill.val || 2.0) - 1);
                buff.def = -0.2;
            }
            // cycle 172: 'counter' (반격 자세) — 피격 시 반격 확률. val(=1.4)을 chance 보정으로 해석:
            //   counterChance = val - 1 (예: 1.4 → 40%). counter damage = stats.atk (1배 반격 추가타).
            if (skill.effect === 'counter') {
                buff.counterChance = Math.max(0.2, (skill.val || 1.4) - 1);
            }
            // cycle 238: skill branch override의 defBonus 처리 — '분노의 방패' / '철벽 배시' 등이
            //   defBonus 1.2 (DEF +20%)를 override하지만 read 코드 0건이던 silent dead config fix.
            //   기본 페널티 (-0.2 berserk 등) 또는 0 def를 override.
            if (skill.defBonus !== undefined) {
                buff.def = (skill.defBonus || 1) - 1;
            }
            // 2026-10 Wave 53: 공격력 강화 배율(그림자 군주) — defBonus와 짝.
            if (skill.atkBonus !== undefined) {
                buff.atk = Math.max(0, (skill.atkBonus || 1) - 1);
            }
            // 2026-10 Wave 54: 강화와 함께 거는 반격(철벽 방어 "반격 자세 돌입").
            if (skill.counterChance !== undefined) {
                buff.counterChance = Math.max(0, Math.min(1, skill.counterChance));
            }
            // 2026-10 Wave 53: 아무것도 올리지 않는 빈 강화는 강화 칸을 쓰지 않는다 — 쓰던 동안 은신 · 마나 가속 ·
            //   시간 역행이 걸려 있던 다른 강화(광폭화 · 물약)를 지웠다(Wave 42가 회복 기술에서 고친 것과 같은 모양).
            if (buff.atk !== 0 || buff.def !== 0 || buff.counterChance !== undefined) {
                updatedPlayer.tempBuff = buff;
            }
        } else if (skill.defBonus !== undefined) {
            // cycle 238: non-buff effect 스킬 ('철벽 배시' = stun 효과 + defBonus)도 buff 생성.
            //   stun 등 attack-type 스킬에 defBonus가 정의되어 있으면 별도로 buff 부여.
            updatedPlayer.tempBuff = {
                atk: 0,
                def: (skill.defBonus || 1) - 1,
                turn: getRuleBuffTurns(skill.turn || 1, enemy),
                name: skill.name,
            };
        }

        // drain: 스킬 피해의 N% HP 흡수 (#5)
        // cycle 257: skill.drainRatio override — '혼의 흡수' (desc 30%) / '흡혈의 낫' (desc 35%)이
        //   광고와 달리 hardcoded 25%로 흡수되던 desc-data 모순 fix. 미정의 시 default 0.25.
        if (skill.effect === 'drain' && !lifestealSealed) {
            const ratio = (typeof skill.drainRatio === 'number' && skill.drainRatio > 0) ? skill.drainRatio : 0.25;
            const drainHeal = Math.floor(totalDamage * ratio);
            updatedPlayer.hp = healWithinMax(updatedPlayer.hp ?? player.hp, drainHeal, effectiveMaxHp);
            logs.push({ type: 'heal', text: MSG.SKILL_DRAIN_HEAL(drainHeal) });
        }

        // hp_regen: 즉시 HP 회복 (성직자 기적의 손길, 버서커 역경의 힘 등)
        let holySmiteDamage = 0;
        if (skill.effect === 'hp_regen' && skill.val) {
            const healAmt = Math.max(1, Math.floor(Number(updatedPlayer.maxHp || player.maxHp) * skill.val));
            updatedPlayer.hp = healWithinMax(updatedPlayer.hp ?? player.hp, healAmt, effectiveMaxHp);
            logs.push({ type: 'heal', text: MSG.SKILL_HP_REGEN_PROC(skill.name, healAmt) });
            // 2026-09 Wave 51(소유자 결정 "성직자의 컨셉 — 언데드 · 마족에게 힐로 공격"): 회복의 빛이 언데드 · 마족을
            //   태운다 — 회복량(생명이 가득해도 광고한 양) × smite를 방어 무시로 더한다. 난수를 쓰지 않는다.
            if ((skill.smite ?? 0) > 0 && getMonsterFamily(updatedEnemy) && (updatedEnemy.hp ?? 0) > 0) {
                holySmiteDamage = Math.max(1, Math.floor(healAmt * (skill.smite ?? 0)));
                logs.push({ type: 'event', text: MSG.SKILL_HOLY_SMITE(skill.name, updatedEnemy.name, holySmiteDamage) });
            }
            // 2026-09 Wave 42: 광고한 "N턴 지속 회복" — 이후 `turn`턴 동안 턴마다 `val / turn`을 더 회복한다
            //   (합계 2 × val). 이전에는 즉시 회복만 있었다. 틱은 tickCombatState가 소유한다.
            const regenTurns = Math.max(0, Math.floor(skill.turn || 0));
            if (regenTurns > 0) {
                updatedPlayer.skillRegen = { ratio: skill.val / regenTurns, turns: regenTurns, name: String(skill.name) };
            }
        }

        // mp_regen: 즉시 MP 회복 (마법사 마나 가속 등)
        if (skill.effect === 'mp_regen' && skill.val) {
            const mpAmt = skill.val;
            const maxMp = this.getEffectiveMaxMp(updatedPlayer, relics);
            updatedPlayer.mp = Math.min(maxMp, Number(updatedPlayer.mp || player.mp) + mpAmt);
            logs.push({ type: 'event', text: MSG.SKILL_MP_REGEN_PROC(skill.name, mpAmt) });
            // 2026-10 Wave 54: 광고한 "N턴간 추가 회복" — 턴마다 round(val / turn)(회복 기술과 같은 규칙).
            const mpRegenTurns = Math.max(0, Math.floor(skill.turn || 0));
            if (mpRegenTurns > 0) {
                updatedPlayer.skillMpRegen = { amount: Math.round(skill.val / mpRegenTurns), turns: mpRegenTurns, name: String(skill.name) };
            }
        }

        // purify: 플레이어 상태이상 전부 제거 + 로그 (#5)
        if (skill.effect === 'purify') {
            const currentStatus = Array.isArray(updatedPlayer.status) ? updatedPlayer.status : [];
            if (currentStatus.length > 0) {
                updatedPlayer.status = [];
                logs.push({ type: 'success', text: MSG.SKILL_PURIFY_PROC(skill.name) });
            }
        }

        // stealth: 다음 적 공격 1회 회피 플래그 설정 (#5)
        // 2026-10 Wave 53(소유자 결정 "설명대로 동작하게"): 은신은 실제 적 공격 `evadeHits`번을 막는다 — 첫 공격은
        //   확정, 그 뒤는 `evadeChance`. 전투 플래그라 전투가 바뀌면 사라진다. 이전에는 기술과 무관하게 1회였다.
        if (skill.effect === 'stealth') {
            const hits = Math.max(1, Math.floor(skill.evadeHits ?? 1));
            const chance = Math.max(0, Math.min(1, skill.evadeChance ?? 1));
            updatedPlayer.combatFlags = {
                ...this.getCombatFlags(updatedPlayer),
                stealthHits: hits,
                stealthChance: chance,
                stealthFirstPending: true,
            };
            logs.push({ type: 'event', text: hits > 1
                ? MSG.SKILL_STEALTH_HITS(skill.name, hits, chance < 1 ? Math.round(chance * 100) : null)
                : MSG.SKILL_STEALTH_PROC(skill.name) });
        }
        // 2026-10 Wave 53: 다음 피해 행동 1회 배율(그림자 이동).
        if ((skill.nextAttackMult ?? 0) > 1) {
            updatedPlayer.combatFlags = { ...this.getCombatFlags(updatedPlayer), nextAttackMult: skill.nextAttackMult };
            logs.push({ type: 'event', text: MSG.SKILL_NEXT_ATTACK_ARMED(String(skill.name), skill.nextAttackMult ?? 1) });
        }

        // extraTurn: 이번 스킬 사용 후 적 턴 스킵 → 플레이어 추가 행동 (Sprint 16 — 시간술사)
        if (skill.effect === 'extraTurn') {
            updatedPlayer.extraTurnGranted = true;
            if (skill.val && skill.val > 1) {
                const atkBonus = skill.val - 1;
                updatedPlayer.tempBuff = { atk: atkBonus, def: 0, turn: 1, name: skill.name };
            }
            // cycle 243: skill.mpRestore branch override — '시간 충전' branch B (mpRestore 30) dead config fix.
            //   '추가 행동 + MP 30 즉시 회복' 광고가 dispatch 0건이던 silent 회귀.
            if (typeof skill.mpRestore === 'number' && skill.mpRestore > 0) {
                const effectiveMaxMp = this.getEffectiveMaxMp(player, relics);
                updatedPlayer.mp = Math.min(effectiveMaxMp, (updatedPlayer.mp || 0) + skill.mpRestore);
            }
            logs.push({ type: 'event', text: MSG.SKILL_EXTRA_TURN(String(skill.name)) });
        }

        // cycle 153: 시너지 'time_master' (extraTurnChance 0.1) / cycle 155: 'time_dominator' (extraAction 0.3) —
        //   스킬 사용 후 확률로 추가 행동. 두 시너지 동시 보유 시 더 높은 확률 채택.
        // 2026-10 Wave 56: 주석대로 최댓값이다 — `find`가 먼저 나오는 시간 지배자(10%)를 골라 강화(30%)가 가려졌다.
        const extraChance = (stats.activeSynergies || [])
            .filter((s) => s.bonus.effect === 'time_master' || s.bonus.effect === 'time_dominator'
                || s.bonus.extraTurnChance || s.bonus.extraAction)
            .reduce((best: number, s) => Math.max(best, s.bonus.extraTurnChance || 0, s.bonus.extraAction || 0), 0);
        if (extraChance > 0 && !updatedPlayer.extraTurnGranted && random() < extraChance) {
            updatedPlayer.extraTurnGranted = true;
            logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_TIME_MASTER_EXTRA_TURN });
        }

        // resetCooldowns: 모든 스킬 쿨타임을 0으로 초기화 (Sprint 16 — 시간술사)
        if (skill.effect === 'resetCooldowns') {
            const resetLoadout = updatedPlayer.skillLoadout || { selected: 0, cooldowns: {} };
            updatedPlayer.skillLoadout = { ...resetLoadout, cooldowns: {} };
            logs.push({ type: 'event', text: MSG.SKILL_RESET_COOLDOWNS(String(skill.name)) });
        }

        // 유물: 공허의 메아리 (echo_atk) — 스킬 사용 후 다음 일반 공격 강화 플래그
        const echoRelicInSkill = relics.find((r) => r.effect === 'echo_atk');
        if (echoRelicInSkill) {
            updatedPlayer.combatFlags = { ...this.getCombatFlags(updatedPlayer), echoArmed: true };
            logs.push({ type: 'event', text: MSG.RELIC_ECHO_ATK_ARMED });
        }

        // crit_cooldown: 크리티컬 시 모든 쿨타임 -1 (Sprint 16 — 인과율 조작)
        if (skill.effect === 'crit_cooldown' && isCrit) {
            const cdLoadout = updatedPlayer.skillLoadout || { selected: 0, cooldowns: {} };
            const reducedCds: Record<string, number> = {};
            Object.entries(cdLoadout.cooldowns || {}).forEach(([k, v]) => {
                const cd = Number(v);
                if (cd > 0) reducedCds[k] = cd - 1;
            });
            updatedPlayer.skillLoadout = { ...cdLoadout, cooldowns: reducedCds };
            logs.push({ type: 'event', text: MSG.SKILL_CRIT_COOLDOWN_RESET });
        }


        // slice 19: 약점/저항 별도 로그 제거 — SKILL_USE 본문 태그로 통합 완료.
        if (extraDamage > 0 && skillDotTarget) logs.push({ type: 'event', text: MSG.SKILL_STATUS_BONUS(MSG.DOT_LABELS[skillDotTarget], extraDamage) });
        const activeTempBuff = updatedPlayer.tempBuff;
        if (activeTempBuff && activeTempBuff.name === skill.name) {
            logs.push({ type: 'system', text: MSG.SKILL_BUFF_ACTIVE(String(skill.name), Number(activeTempBuff.turn)) });
        }
        if (actualMpCost === 0 && firstFreeAvailable) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_FIRST_SKILL_FREE });
        else if (actualMpCost === 0 && hasFreeSkillRelic) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_FREE_SKILL_PROC });
        if (slRelic) {
            const healAmt = Math.floor(totalDamage * slRelic.val);
            if (healAmt > 0) logs.push({ type: 'heal', mark: MARK.heroRelic, text: MSG.RELIC_SKILL_LIFESTEAL_PROC(healAmt) });
        }
        if (dealsDamage && smRelic && smRelic.val > 0) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_SKILL_MULT_PROC });
        if (hasDotMultRelic && extraDamage > 0) logs.push({ type: 'event', mark: MARK.heroRelic, text: MSG.RELIC_DOT_MULT_PROC });

        // cycle 159: entropy_tick / entropy_brand — 매 N턴 적 maxHp 비율 고정 피해 (스킬 사용 턴에도 적용).
        //   숲 조각 무리: 신성 피해도 피해를 준 행동이다 — 위력 없는 회복 기술이면 동료 하나가 쓰러진다.
        const smiteStrike = holySmiteDamage > 0 ? getPackStrike(player, updatedEnemy, totalDamage > 0 ? 0 : 1) : null;
        const smitedEnemy: Monster = holySmiteDamage > 0
            ? takePackStrike(updatedEnemy, holySmiteDamage, smiteStrike)
            : updatedEnemy;
        logs.push(...getPackStrikeLogs(updatedEnemy, smiteStrike, holySmiteDamage >= (updatedEnemy.hp ?? 0)));
        const entropyResult = this.applyEntropyTick(updatedPlayer, smitedEnemy, stats.activeSynergies || []);
        const entropyDamage = (smitedEnemy.hp ?? 0) - (entropyResult.enemy.hp ?? 0);
        const finalPlayer = rewardFelled(entropyResult.player, enemy, (packStrike?.felled ?? 0) + (smiteStrike?.felled ?? 0), stats.maxHp, logs);
        const finalEnemy = holdPackLeader(entropyResult.enemy);
        entropyResult.logs.forEach((l) => logs.push(l));

        return {
            success: true,
            updatedPlayer: finalPlayer,
            updatedEnemy: finalEnemy,
            logs,
            isCrit,
            isVictory: (finalEnemy.hp ?? 0) <= 0,
            ...(enemy.slice ? { damageDealt: totalDamage + holySmiteDamage + entropyDamage } : {}),
        };
    },
} satisfies ThisType<ActionsMixinContext>;
