import { BALANCE } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import { CombatEngine } from '../systems/CombatEngine.js';
import { getEffectiveMaxHp } from '../systems/vitals.js';
import { getChargeFirstStrike } from '../systems/bossMechanics.js';
import { tickAfterAction } from '../systems/combatTurnTick.js';
import { getPackCompanions, withCounterProvoked, withHeavyDeclared } from '../systems/forestSlice.js';
import { isGuardRaised } from '../systems/sliceGuard.js';
import type { Monster, Player } from '../types/index.js';
import { getEnemyRank } from './enemyRank.js';
import { calculateFullStats } from './statsCalculator.js';

/**
 * 적의 가장 센 한 행동 예상치 (2026-10 Wave 87 우두머리 → Wave 88 보스, 소유자 결정 "예상 타격을 보스에도").
 *
 * 피해 식을 손으로 다시 쓰지 않고 실제 엔진(`CombatEngine.enemyAttack`)을 고정 굴림(`BALANCE.ENEMY_THREAT_PROBE_ROLL` —
 * 회피 · 방어 자세 · 막기가 굴러가지 않는다)으로 부른다. 방어 경감 · 원소 저항 · 저주 증폭 · 조합의 대가가 엔진과 갈라지지 않는다.
 *
 * 1. 페이즈가 있는 적(보스 · 정예)은 먼저 생명 1로 한 번 굴려 엔진이 모든 페이즈를 적용하게 한다 — 공격력 보너스 · 패턴 ·
 *    전환 때 거는 상태(저주라면 받는 피해가 커진다) · 소환 하수인이 실제 전환과 같다.
 * 2. 그 상태에서 강타 확정으로 한 번 — 하수인이 있으면 함께 친 피해까지 한 행동이다.
 * 3. 브레스가 있으면 브레스 차례로 한 번. 둘 가운데 큰 값이다.
 *
 * 행동 수에 따라 자라는 장기전 강화와, 맞은 뒤에 걸리는 상태의 지속 피해는 넣지 않는다(한 행동의 값이다).
 * 플레이어는 실효 최대 생명 · 상태 이상 없음으로 둔다. 게임 난수를 쓰지 않는다.
 */

export interface EnemyThreat {
    hit: number;
    maxHp: number;
    /** 한 방이 최대 생명의 몇 %인지(올림). */
    pct: number;
    /** 가득 찬 생명이 몇 번에 쓰러지는지. */
    hits: number;
}

const probeRoll = () => BALANCE.ENEMY_THREAT_PROBE_ROLL;

/**
 * 충전 강타(H5)를 뺀 적 — 페이즈 · 강타 확정 시험이 충전 차례(첫 행동이 충전이다)에 걸려 피해 0이 되지 않게 한다.
 * 충전 강타 값은 따로 굴린다.
 */
const withoutCharge = (enemy: Monster): Monster => {
    if (!enemy.mechanics?.charge) return enemy;
    const { chargeArmed: _armed, chargeHpMark: _mark, ...rest } = enemy;
    return { ...rest, mechanics: { ...enemy.mechanics, charge: undefined } };
};

const strike = (player: Player, enemy: Monster, actionCount: number) => {
    const stats = calculateFullStats(player);
    if (!stats) return null;
    return CombatEngine.enemyAttack(player, { ...enemy, actionCount }, stats, probeRoll);
};

export const estimateEnemyMaxHit = (player: Player, enemy: Monster): number => {
    const maxHp = Math.max(1, getEffectiveMaxHp(player));
    const fullEnemyHp = Math.max(1, Number(enemy.maxHp) || Number(enemy.hp) || 1);
    let probe: Player = { ...player, hp: maxHp, status: [], statusStacks: {} };
    let foe: Monster = { ...enemy, hp: fullEnemyHp, stunnedTurns: 0, guarding: false };
    try {
        if ((foe.isBoss || foe.isElite) && (foe.phase2 || foe.phase3)) {
            const phased = strike(probe, withoutCharge({ ...foe, hp: 1 }), 0);
            if (!phased) return 0;
            foe = { ...phased.updatedEnemy, mechanics: enemy.mechanics, hp: fullEnemyHp, stunnedTurns: 0, guarding: false };
            probe = { ...phased.updatedPlayer, hp: maxHp };
        }
        //   숲 조각 싸움은 패턴 대신 예고대로 행동한다 — 강타를 예고한 것으로 두고 굴린다(그 밖의 적은 그대로다).
        const heavy = strike(probe, withHeavyDeclared(withoutCharge({ ...foe, pattern: { guardChance: 0, heavyChance: 1 } })), 0);
        const breathEvery = foe.mechanics?.breath?.every;
        const breath = breathEvery ? strike(probe, foe, breathEvery - 1) : null;
        // 2026-11 H5: 충전 강타 — 모은 상태(끊기지 않은 생명 표시)로 강타 차례를 굴린다. 브레스와 함께 선언한 보스는 이것이 브레스다.
        const charged = foe.mechanics?.charge
            ? strike(probe, { ...foe, chargeArmed: true, chargeHpMark: fullEnemyHp }, getChargeFirstStrike(foe) - 1)
            : null;
        //   숲 조각의 반격 자세 — 건드렸을 때의 한 방이 강타보다 세다.
        const countered = foe.slice?.counters ? strike(probe, withCounterProvoked(withoutCharge(foe)), 0) : null;
        const value = Math.max(Number(heavy?.damage) || 0, Number(countered?.damage) || 0, Number(breath?.damage) || 0, Number(charged?.damage) || 0);
        return Math.max(0, Math.floor(value));
    } catch {
        return 0;
    }
};

/** 다음 행동 예고의 종류(`CombatEngine.predictEnemyNextAction().type`). */
export type EnemyTelegraphType =
    | 'normal' | 'heavy' | 'guard' | 'stunned' | 'breath' | 'phase2_imminent' | 'phase3_imminent'
    | 'charge' | 'charge_start' | 'charge_broken' | 'counter';

/** 충전 강타 예고(H5) — 패턴을 바꾸지 않고 지금 상태 그대로 다음 행동을 굴린다(강타 배율이 패턴에서 나온다). */
const CHARGE_TELEGRAPHS: readonly EnemyTelegraphType[] = ['charge', 'charge_start', 'charge_broken'];

/**
 * 적의 다음 행동 한 번의 예상 피해(2026-11 디자인 고도화 A4 — 적 무대의 의도 표시).
 *
 * 가장 센 한 방(`estimateEnemyMaxHit`)과 같은 고정 굴림으로 엔진을 부르되, 페이즈를 미리 적용하지 않고 지금 상태(행동 수 ·
 * 장기전 강화 · 저주 중첩 · 하수인 포함)로 예고한 행동만 굴린다 — 맹공이면 강타 확정, 브레스 차례면 브레스, 일반 · 방어
 * 예고면 일반 공격(방어 예고는 공격할 때의 값이다). 페이즈 임박이면 다음 행동이 새 페이즈이므로 가장 센 한 방이다.
 * 기절이면 행동하지 않아 null이다. 게임 난수를 쓰지 않는다.
 *
 * 숲 조각 싸움(`enemy.slice`)은 다음 행동이 정해져 있다 — 엔진이 그 예고를 그대로 하므로 숫자도 그 행동의 피해다(동료 몫 포함). 우두머리가
 * 방어 자세이거나 기절했거나 강타가 끊긴 차례는 남은 동료의 몫만이고, 없으면 null이다. 적은 내 행동 끝의 틱 뒤에 치므로 그 틱을 지난
 * 플레이어로 잰다 — 이번 행동에 끝나는 방어 강화 · 저주는 그 타격에 듣지 않는다.
 */
export const estimateEnemyNextHit = (player: Player, enemy: Monster, type: EnemyTelegraphType): number | null => {
    const packStrikes = type === 'stunned' && getPackCompanions(enemy) > 0;
    if (type === 'stunned' && !packStrikes) return null;
    if (type === 'phase2_imminent' || type === 'phase3_imminent') return estimateEnemyMaxHit(player, enemy);
    const maxHp = Math.max(1, getEffectiveMaxHp(player));
    const rested: Player = { ...player, hp: maxHp };
    const standing: Monster = packStrikes ? enemy : { ...enemy, stunnedTurns: 0, guarding: false };
    //   반격 자세의 숫자는 내가 피해를 줬을 때 받는 한 방이다 — 막기 자세를 세운 플레이어(막기 미리보기)는 건드리지 않은 것이다.
    const foe = type === 'counter' && !isGuardRaised(player) ? withCounterProvoked(standing) : standing;
    const asIs = type === 'breath' || CHARGE_TELEGRAPHS.includes(type);
    const pattern = type === 'heavy' ? { guardChance: 0, heavyChance: 1 } : asIs ? foe.pattern : { guardChance: 0, heavyChance: 0 };
    try {
        const probe: Player = enemy.slice ? { ...tickAfterAction(rested, rested).updatedPlayer, hp: maxHp } : rested;
        const stats = calculateFullStats(probe);
        if (!stats) return null;
        const result = CombatEngine.enemyAttack(probe, { ...foe, pattern }, stats, probeRoll);
        const damage = Math.max(0, Math.floor(Number(result?.damage) || 0));
        // 충전 차례 · 끊긴 강타는 공격하지 않는다 — 함께 치는 하수인이 없으면 숫자를 그리지 않는다.
        if (damage === 0 && (type === 'charge_start' || type === 'charge_broken' || type === 'counter' || (type === 'guard' && enemy.slice))) return null;
        return damage;
    } catch {
        return null;
    }
};

export const toEnemyThreat = (player: Player, hit: number): EnemyThreat => {
    const maxHp = Math.max(1, getEffectiveMaxHp(player));
    const safeHit = Math.max(1, hit);
    return { hit: safeHit, maxHp, pct: Math.ceil((safeHit / maxHp) * 100), hits: Math.max(1, Math.ceil(maxHp / safeHit)) };
};

export const getEnemyThreat = (player: Player, enemy: Monster): EnemyThreat => toEnemyThreat(player, estimateEnemyMaxHit(player, enemy));

/** 보스도 의뢰 우두머리(자기 줄 — Wave 87)도 아닌 정예인가. */
const isPlainElite = (enemy: Monster | null | undefined): enemy is Monster => Boolean(enemy?.isElite && !enemy.isBoss && !enemy.huntChampion);

/**
 * 적이 나타날 때 전투 기록에 붙는 위협 줄(Wave 88 보스 · Wave 111 정예). 의뢰 우두머리는 출현 안내가 자기 줄을 붙이므로 없다.
 * 모든 전투 시작 지점(탐험 조우 · 정찰 · 이벤트 정예 · 체인 전투 · 다른 차원의 묘비 · 구역 보스 도전)이 이것 하나를 읽는다.
 */
export const getAppearThreatLine = (player: Player, enemy: Monster | null | undefined): string | null => {
    if (!enemy || enemy.huntChampion) return null;
    if (enemy.isBoss) {
        const threat = getEnemyThreat(player, enemy);
        return MSG.BOSS_THREAT(threat.hit, threat.maxHp, threat.pct, threat.hits);
    }
    if (isPlainElite(enemy)) {
        const threat = getEnemyThreat(player, enemy);
        return MSG.ELITE_THREAT(threat.hit, threat.maxHp, threat.pct, threat.hits);
    }
    return null;
};

/**
 * 싸우는 동안 내 생명 막대에 겹쳐 보이는 위협(2026-12 화면 다듬기 묶음 D) — 정예 · 보스 · 의뢰 우두머리의 가장 센 한 방이다.
 * 나타날 때의 기록 줄(Wave 87 · 88 · 111)과 같은 추정기(`estimateEnemyMaxHit` — 격노 · 페이즈 · 하수인 · 브레스 포함) 그대로이고,
 * 막대는 그만큼 깎일 구간과 숫자만 그린다. 정보만이다 — 물약 · 도주 판단은 플레이어 몫(Wave 88). 일반 개체는 없다.
 */
export const getCombatThreat = (player: Player, enemy: Monster | null | undefined): EnemyThreat | null => (
    enemy && getEnemyRank(enemy) !== 'normal' ? getEnemyThreat(player, enemy) : null
);
