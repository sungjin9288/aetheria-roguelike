import type { ClimbBlessingId } from '../data/climbBlessings.js';
import { BALANCE } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import { createDomainRandom } from '../utils/seededRandom.js';
import type { Monster, MonsterPattern, Player, SliceIntent, SliceState } from '../types/index.js';
import { isBreathAction, isChargeTurn } from './bossMechanics.js';
import { hasClimbBlessing } from './climbBlessing.js';
import { isEnemyTauntActive } from './CombatEngine.status.js';

/**
 * 숲 조각 싸움의 판정(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §1 · §3 · §5) — 확정 예고 · 끊기 · 무리.
 *
 * 싸움이 이 규칙을 따르는지는 적 인스턴스의 `enemy.slice` 하나가 정한다(나타날 때 `prepareSliceEnemy`가 찍는다). 이 파일의 함수는
 * 그 표시가 없는 적에게 아무 일도 하지 않고 받은 참조를 그대로 돌려준다 — 끈 게임이 바이트 동일하다는 첫 번째 계약이 여기 달려 있다.
 * 난수는 스스로 뽑지 않는다: 추첨 값(`roll`)이나 씨앗을 받는다. 막기의 상태는 `sliceGuard.ts`, 차례의 정리는 `sliceTurn.ts`다.
 */

const RULES = BALANCE.FOREST_SLICE;
/** 패턴이 없는 적의 기본 행동 확률 — 엔진(`CombatEngine.enemyAI`)이 쓰는 값과 같다. */
const DEFAULT_PATTERN: MonsterPattern = { guardChance: 0.2, heavyChance: 0.2 };

// ── 켜지는 자리(§1) — 판정은 `sliceRegion.ts` ───────────────────────────────

export { isForestSliceActive } from './sliceRegion.js';

/** 무리를 이끌 수 있는 적인가 — 정예 · 보스 · 페이즈가 있는 적은 아니다(2페이즈 전환이 하수인을 다시 부른다). */
export const canLeadPack = (enemy: Monster): boolean => !enemy.isBoss && !enemy.isElite && !enemy.phase2 && !enemy.phase3;

const withCompanions = (enemy: Monster): Monster => ({
    ...enemy,
    summons: RULES.PACK_SIZE,
    mechanics: {
        ...(enemy.mechanics ?? {}),
        summon: {
            name: MSG.SLICE_COMPANION_NAME(enemy.baseName ?? enemy.name ?? MSG.ENEMY_NAME_FALLBACK),
            count: RULES.PACK_SIZE,
            hitMult: RULES.PACK_HIT_MULT,
        },
    },
});

/**
 * 나타난 적에게 숲 조각 규칙을 찍는다 — 첫 예고를 정하고, `pack`이면 동료를 붙인다(무리를 이끌 수 없는 적이면 붙이지 않는다).
 * `seed`는 호출자가 지도 씨앗 · 노드로 만든 값이다(`deriveSeed`) — 탐험 난수를 넘기지 말 것.
 */
export const prepareSliceEnemy = (
    enemy: Monster, { seed, pack = false, counters = false }: { seed: number; pack?: boolean; counters?: boolean },
): Monster => {
    const leads = pack && canLeadPack(enemy);
    const base = leads ? withCompanions(enemy) : enemy;
    const history: Omit<SliceState, 'next'> = { sinceHeavy: 0, ...(leads ? { pack: true } : {}), ...(counters ? { counters: true } : {}) };
    const roll = createDomainRandom(seed, 'forest-slice', 'first-intent')();
    return { ...base, slice: { ...history, next: planNextIntent({ ...base, slice: { ...history, next: 'attack' } }, roll) } };
};

// ── 확정 예고(§3) ───────────────────────────────────────────────────────────

const drawIntent = (enemy: Monster, roll: number): SliceIntent => {
    const pattern = isEnemyTauntActive(enemy) ? { guardChance: 0, heavyChance: 1 } : enemy.pattern ?? DEFAULT_PATTERN;
    if (roll < pattern.guardChance) return 'guard';
    if (roll < pattern.guardChance + pattern.heavyChance) return 'heavy';
    return enemy.slice?.counters && roll >= 1 - RULES.COUNTER_CHANCE ? 'counter' : 'attack';
};

/**
 * 다음 예고 — 그 적의 `pattern` 확률에 규칙 셋을 더한다: 강타는 연속하지 않고, 방어 자세 · 반격 자세도 연속하지 않으며(모두 일반 공격이 된다),
 * 세 행동 안에 강타가 한 번은 나온다. 반격 자세는 일반 공격의 몫에서 가져오므로 추첨은 언제나 한 번이다. 앞의 예고(`slice.last` · `slice.sinceHeavy`)만 읽는 순수 함수다.
 */
export const planNextIntent = (enemy: Monster, roll: number): SliceIntent => {
    if ((enemy.slice?.sinceHeavy ?? 0) >= RULES.HEAVY_WITHIN - 1) return 'heavy';
    const drawn = drawIntent(enemy, roll);
    return drawn !== 'attack' && drawn === enemy.slice?.last ? 'attack' : drawn;
};

/** 예고를 쓰고 다음 예고를 정한 적 — 기절 · 끊김으로 잃은 행동도 예고로는 지나간 것이다. */
export const advanceSliceIntent = (enemy: Monster, roll: number): Monster => {
    const slice = enemy.slice;
    if (!slice) return enemy;
    const { broken: _broken, provoked: _provoked, exposed: _exposed, flowing: _flowing, parried: _parried, idled: _idled, ...rest } = slice;
    const spent: SliceState = { ...rest, opened: true, last: slice.next, sinceHeavy: slice.next === 'heavy' ? 0 : slice.sinceHeavy + 1 };
    return { ...enemy, slice: { ...spent, next: planNextIntent({ ...enemy, slice: spent }, roll) } };
};

/** 이번 행동(이미 센 `actionCount`)이 보스 기믹 차례인가 — 충전 · 충전 강타 · 브레스는 예고보다 먼저이고 예고는 그대로 남는다. */
export const isSliceMechanicTurn = (enemy: Monster): boolean => (
    Boolean(enemy.mechanics?.charge && enemy.chargeArmed) || isChargeTurn(enemy) || isBreathAction(enemy)
);

const isMechanicTurnNext = (enemy: Monster): boolean => isSliceMechanicTurn({ ...enemy, actionCount: (enemy.actionCount ?? 0) + 1 });

/**
 * 이번 적 차례에 할 일 — 예고 그대로이거나, 끊겨서 비거나(`broken`), 반격 자세가 헛돈다(`whiffed` — 내가 피해를 주지 않았다).
 * 숲 조각 싸움이 아니거나 보스 기믹 차례면 null(지금까지의 판정을 쓴다).
 */
export const getSliceAct = (actingEnemy: Monster): SliceIntent | 'broken' | 'whiffed' | null => {
    if (!actingEnemy.slice || isSliceMechanicTurn(actingEnemy)) return null;
    if (actingEnemy.slice.broken) return 'broken';
    return actingEnemy.slice.next === 'counter' && !actingEnemy.slice.provoked ? 'whiffed' : actingEnemy.slice.next;
};

/** 예고한 행동만 나오는 패턴 — 엔진의 방어 · 강타 판정 식을 그대로 지나게 한다(어떤 굴림이든 그 행동이다). */
export const getSliceActPattern = (act: SliceIntent): MonsterPattern => ({
    guardChance: act === 'guard' ? 1 : 0,
    heavyChance: act === 'heavy' ? 1 : 0,
});

/** 강타를 예고한 것으로 바꾼 적 — "가장 센 한 방" 시험(`utils/enemyThreat.ts`)용이다. 숲 조각 싸움이 아니면 같은 참조. */
export const withHeavyDeclared = (enemy: Monster): Monster => {
    if (!enemy.slice) return enemy;
    const { broken: _broken, provoked: _provoked, ...slice } = enemy.slice;
    return { ...enemy, slice: { ...slice, next: 'heavy' } };
};

// ── 반격 자세(§11) ──────────────────────────────────────────────────────────

/** 지금 반격 자세가 예고돼 있는가 — 기절했거나 다음이 보스 기믹 차례면 아니다. */
export const isSliceCounterDeclared = (enemy: Monster): boolean => (
    enemy.slice?.next === 'counter' && !((enemy.stunnedTurns ?? 0) > 0) && !isMechanicTurnNext(enemy)
);

/** 지금 일반 공격이 예고돼 있는가 — 기절했거나 다음이 보스 기믹 차례면 아니다(축복 '맞받아치기'가 읽는다). */
export const isSliceAttackDeclared = (enemy: Monster): boolean => (
    enemy.slice?.next === 'attack' && !((enemy.stunnedTurns ?? 0) > 0) && !isMechanicTurnNext(enemy)
);

/** 반격 자세를 건드린 적 — 다음 적 차례에 되받아친다. 숲 조각 싸움이 아니면 같은 참조. */
export const withCounterProvoked = (enemy: Monster): Monster => (
    enemy.slice ? { ...enemy, slice: { ...enemy.slice, next: 'counter', provoked: true } } : enemy
);

// ── 끊기(§3) ────────────────────────────────────────────────────────────────

/** 지금 끊을 수 있는 강타가 예고돼 있는가 — 이미 끊겼거나 기절했거나 다음이 보스 기믹 차례면 아니다. */
export const isSliceHeavyDeclared = (enemy: Monster): boolean => (
    enemy.slice?.next === 'heavy' && !enemy.slice.broken && !((enemy.stunnedTurns ?? 0) > 0) && !isMechanicTurnNext(enemy)
);

/**
 * 예고된 강타를 끊는 데 필요한 기술의 피해(한 번에 준 피해라 쌓이지 않는다). 끊을 강타가 없으면 null. `breakMult`는 조합 '끊는 일격'의
 * 배율이다(없으면 1) — 화면도 플레이어의 배율을 넘겨 엔진과 같은 값을 보인다.
 */
export const getSliceBreakDamage = (enemy: Monster, breakMult = 1): number | null => (
    isSliceHeavyDeclared(enemy) ? Math.max(1, Math.ceil((Math.max(1, enemy.maxHp || enemy.hp || 1) * RULES.BREAK_RATIO) / Math.max(1, breakMult))) : null
);

/**
 * 이 행동이 예고된 강타를 끊었는가 — 기술 한 번의 피해(감싸기로 막힌 몫 포함) 또는 기절. 기술이 아닌 행동은 `skillDealt`가 0이다: 일반
 * 공격으로도 끊기면 기력을 아껴 둘 까닭이 없어진다(명세 §10).
 */
export const isSliceHeavyBroken = (before: Monster, after: Monster, skillDealt: number, breakMult = 1): boolean => {
    const need = getSliceBreakDamage(before, breakMult);
    return need !== null && (skillDealt >= need || (after.stunnedTurns ?? 0) > 0);
};

/** 엔진 예고(`predictEnemyNextAction`)의 숲 조각 몫 — 확률 없이 다음 행동을 말한다. 숲 조각 싸움이 아니면 null. */
export const getSliceTelegraph = (enemy: Monster, breakMult = 1): { type: string; label: string; color: string } | null => {
    if (!enemy.slice) return null;
    if (enemy.slice.broken) return { type: 'charge_broken', label: MSG.SLICE_TELEGRAPH_BROKEN, color: 'blue' };
    if (enemy.slice.next === 'guard') return { type: 'guard', label: MSG.SLICE_TELEGRAPH_GUARD, color: 'blue' };
    if (enemy.slice.next === 'counter') return { type: 'counter', label: MSG.SLICE_TELEGRAPH_COUNTER, color: 'orange' };
    if (enemy.slice.next === 'heavy') return { type: 'heavy', label: MSG.SLICE_TELEGRAPH_HEAVY(getSliceBreakDamage(enemy, breakMult) ?? 0), color: 'red' };
    return { type: 'normal', label: MSG.ENEMY_TELEGRAPH_NORMAL, color: 'gray' };
};

// ── 무리(§5) ────────────────────────────────────────────────────────────────

/** 우두머리를 감싸는 남은 동료 수 — 무리가 아니면 0(보스가 부른 하수인은 감싸지 않는다). */
export const getPackCompanions = (enemy: Monster): number => (enemy.slice?.pack ? Math.max(0, enemy.summons ?? 0) : 0);

/** 동료 하나가 쓰러진 적 — 동료가 없으면 같은 참조. */
export const fellCompanion = (enemy: Monster): Monster => (
    getPackCompanions(enemy) > 0 ? { ...enemy, summons: getPackCompanions(enemy) - 1 } : enemy
);

/**
 * 동료 한 명의 타격 — 우두머리의 일반 공격이 **방어력을 뺀 뒤** 주는 피해(`leaderHit`)의 비율이다(최소 1). 이번 예고가 강타 · 방어 자세여도,
 * 끊기거나 기절했어도, 우두머리가 약해져 있어도(공포 등) 같다. 보스 하수인처럼 공격력의 비율에서 방어력을 빼던 동안 숲의 동료는 언제나 1이었다(명세 §10).
 */
export const getCompanionHit = (leaderHit: number, hitMult: number): number => Math.max(1, Math.round(leaderHit * hitMult));

/** 감싸기 — 동료가 남아 있으면 우두머리의 생명은 1 아래로 내려가지 않는다. 지킬 것이 없으면 같은 참조. */
export const holdPackLeader = (enemy: Monster): Monster => (
    getPackCompanions(enemy) > 0 && (enemy.hp ?? 0) < 1 ? { ...enemy, hp: 1 } : enemy
);

export type SweepSource = Extract<ClimbBlessingId, 'sweep' | 'opening'>;

export interface PackStrike {
    /** 이 행동이 쓰러뜨리는 동료 수. */
    readonly felled: number;
    /** 뒤에 남는 동료 수. */
    readonly left: number;
    /** 남은 동료가 우두머리를 감싸는가 — 참이면 이 행동으로 우두머리가 쓰러지지 않는다. */
    readonly held: boolean;
    /** 남은 동료를 모두 쓰러뜨린 축복 — 막은 바로 뒤의 '되받아 쓸기' · 적이 행동을 잃은 바로 뒤의 '빈틈 찌르기'. 아니면 null. */
    readonly swept: SweepSource | null;
}

/** 이번 피해 행동이 무리를 쓸어 내는 까닭 — 바로 앞 행동이 막기였거나(되받아 쓸기) 적이 바로 앞 차례에 행동을 잃었다(빈틈 찌르기). 둘이 겹쳐도 한 번이다. */
const getSweepSource = (player: Player, enemy: Monster): SweepSource | null => {
    if ((player.combatFlags?.guardStreak ?? 0) > 0 && hasClimbBlessing(player, enemy, 'sweep')) return 'sweep';
    return enemy.slice?.idled && hasClimbBlessing(player, enemy, 'opening') ? 'opening' : null;
};

/** 쓸어 내는 피해 행동의 배율 — 아니면 1. */
export const getSweepMult = (player: Player, enemy: Monster): number => (getSweepSource(player, enemy) ? RULES.SWEEP_MULT : 1);

/**
 * 피해를 주는 행동 한 번이 무리에 하는 일 — 친 수(`hits`)만큼 동료가 쓰러진다. 축복 '되받아 쓸기'는 막은 바로 다음이면 모두다.
 * `extra`는 갈래 · 조합이 더 쓰러뜨리는 수다(`getExtraFells` — 피해를 주지 못했으면 세지 않는다). 남은 동료를 모두 쓰러뜨린 행동은
 * 우두머리도 쓰러뜨릴 수 있다. 무리가 아니거나 동료가 없으면 null.
 */
export const getPackStrike = (player: Player, enemy: Monster, hits: number, extra = 0): PackStrike | null => {
    const companions = getPackCompanions(enemy);
    if (companions === 0) return null;
    const swept = hits > 0 ? getSweepSource(player, enemy) : null;
    const felled = swept ? companions : Math.min(companions, Math.max(0, Math.floor(hits)) + (hits > 0 ? extra : 0));
    return { felled, left: companions - felled, held: companions - felled > 0, swept };
};

/** 피해 `damage`를 받은 적 — 무리면 동료 수를 줄이고 감싸기를 적용한다. */
export const takePackStrike = (enemy: Monster, damage: number, strike: PackStrike | null): Monster => {
    const hp = (enemy.hp ?? 0) - damage;
    if (!strike) return { ...enemy, hp };
    return { ...enemy, hp: strike.held ? Math.max(1, hp) : hp, summons: strike.left };
};

/** 축복 '벼랑 끝'으로 한 번 더 친 뒤의 적 — 바로 뒤 적 차례에 받는 피해가 커진다. 더 치지 않았으면 같은 참조. */
export const exposeToEnemy = (enemy: Monster, extraHits: number): Monster => (
    extraHits > 0 && enemy.slice ? { ...enemy, slice: { ...enemy.slice, exposed: true } } : enemy
);

/** 이번 적 차례에 받는 피해의 숲 조각 몫 — '벼랑 끝'으로 한 번 더 친 뒤 커지고 '맞받아치기' 뒤 준다. 둘 다 아니면 1. */
export const getSliceTakenMult = (enemy: Monster): number => (
    (enemy.slice?.exposed ? RULES.DOUBLE_EDGE_TAKEN_MULT : 1) * (enemy.slice?.parried ? RULES.PARRY_TAKEN_MULT : 1)
);

/** 축복 '벼랑 끝' — 무리의 동료가 모두 서 있거나 생명이 실효 최대의 `DOUBLE_EDGE_HP_RATIO` 아래면 피해 기술이 더 치는 수(없으면 0). */
export const getExtraSkillHits = (player: Player, enemy: Monster, effectiveMaxHp: number | undefined): number => {
    if (!hasClimbBlessing(player, enemy, 'double_edge')) return 0;
    if (getPackCompanions(enemy) >= RULES.PACK_SIZE) return 1;
    const maxHp = Math.max(1, effectiveMaxHp || player.maxHp || 1);
    return (player.hp ?? 0) / maxHp < RULES.DOUBLE_EDGE_HP_RATIO ? 1 : 0;
};
