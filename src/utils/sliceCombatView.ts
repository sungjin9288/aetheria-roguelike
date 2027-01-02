import { getCompanionReach, type CompanionReach } from '../systems/companionReach.js';
import { BALANCE } from '../data/constants.js';
import type { CombatMark } from '../data/combatMarks.js';
import { MSG } from '../data/messages.js';
import { getActiveRelicSynergies } from '../data/relics.js';
import { markSliceAction } from '../systems/blessingTurn.js';
import { getClimbBlessingName, getClimbBlessings, hasClimbBlessing } from '../systems/climbBlessing.js';
import { getPackCompanions, getSliceBreakDamage } from '../systems/forestSlice.js';
import { getChargeBreakMult } from '../systems/relicBehaviorCombos.js';
import { getGuardMpGain, getGuardStreak, getStaggerMult, getTurnBlock, raiseGuard } from '../systems/sliceGuard.js';
import { getEffectiveMaxMpFull } from '../systems/vitals.js';
import type { CombatFeedback, Monster, Player, SliceTurnEvents } from '../types/index.js';
import { probeMinimumStrike, type StrikeSkill } from './autoExplore.js';
import { hasChallengeModifier } from './challengeRules.js';
import { TIMED_GUARD_TEXT } from '../data/timedGuardText.js';
import type { CombatSkillTrayEntry } from './combatSkillTray.js';
import { getEnemyIntent, type EnemyIntent } from './enemyIntent.js';
import { getJobSkills } from './gameUtils.js';

/**
 * 숲 조각 싸움의 화면 값(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §7) — 확정 예고 · 막기 미리보기 · 기술이 끊기에 닿는가 ·
 * 무리의 감싸기 · 받아냄 · 축복. 규칙은 새로 정하지 않는다: 숫자는 모두 엔진을 고정 굴림으로 부른 값이고, 게임 난수를 쓰지 않는다.
 * 사실만 싣는다 — 무엇을 하라고 권하지 않는다(Wave 88). 숲 조각 싸움(`enemy.slice`)이 아니면 모든 함수가 null · 빈 값이라 다른 싸움의
 * 화면은 그대로다.
 */

/** 그림이 따로 있는 예고 — 기절 · 끊긴 강타는 동료가 칠 때만이고, 나머지(혼자 기절 · 보스 기믹)는 지금까지의 의도 표시를 쓴다. */
export type SliceIntentKind = 'attack' | 'heavy' | 'guard' | 'counter' | 'stunned' | 'broken';

export interface SliceIntentView {
    readonly kind: SliceIntentKind;
    readonly name: string;
    /** 받을 피해(동료의 몫 포함) — 때리지 않으면 null */
    readonly hit: number | null;
    /** 숫자가 우두머리가 아니라 동료만의 것이다(방어 자세 · 기절 · 끊긴 강타) — 화면이 '동료'를 앞에 적는다 */
    readonly fromPack: boolean;
    /** 내가 피해를 줄 때만 받는 숫자다(반격 자세) */
    readonly ifStruck: boolean;
    /** 강타를 끊는 데 필요한 기술 한 번의 피해 — 끊을 강타가 없으면 null */
    readonly breakDamage: number | null;
    readonly status: string | null;
    readonly aria: string;
}

const SLICE_INTENT_KINDS: readonly EnemyIntent['kind'][] = ['attack', 'heavy', 'guard', 'counter', 'stunned', 'broken'] satisfies SliceIntentKind[];
/** 우두머리가 치지 않는 차례 — 남은 동료는 그래도 친다(명세 §5). */
const LEADER_IDLE_KINDS: readonly EnemyIntent['kind'][] = ['guard', 'stunned', 'broken'];

const isSliceIntentKind = (kind: EnemyIntent['kind']): kind is SliceIntentKind => SLICE_INTENT_KINDS.includes(kind);

/** 적 머리 위의 예고 — `intent`는 화면이 이미 계산한 `getEnemyIntent`의 값이다. */
export const getSliceIntentView = (enemy: Pick<Monster, 'slice'> | null | undefined, intent: EnemyIntent | null | undefined): SliceIntentView | null => {
    if (!enemy?.slice || !intent || !isSliceIntentKind(intent.kind)) return null;
    // 우두머리가 치지 않는 차례의 피해는 모두 동료의 몫이다(`estimateEnemyNextHit`)
    const fromPack = intent.hit !== null && LEADER_IDLE_KINDS.includes(intent.kind);
    // 혼자 기절한 적 · 끊긴 보스의 충전은 지금까지의 칩이 말한다
    if ((intent.kind === 'stunned' || intent.kind === 'broken') && !(fromPack && enemy.slice.pack)) return null;
    const name = MSG.SLICE_INTENT_NAME[intent.kind];
    const breakDamage = intent.breakDamage ?? null;
    const ifStruck = intent.kind === 'counter' && intent.hit !== null;
    return {
        kind: intent.kind, name, hit: intent.hit, fromPack, ifStruck, breakDamage, status: intent.status,
        aria: MSG.SLICE_INTENT_ARIA(name, intent.hit, breakDamage, intent.status, { fromPack, ifStruck }),
    };
};

/** 적 생명 막대의 끊기 눈금(%) — `need`는 예고가 이미 말한 끊는 피해(`getEnemyIntent`의 `breakDamage`)다. 기술 한 번이 생명을 여기까지 깎으면 강타가 끊긴다. 끊을 강타가 없거나 그 피해로 쓰러지면 null. */
export const getSliceBreakNotch = (enemy: Monster | null | undefined, need: number | null | undefined): number | null => {
    if (!enemy || need === null || need === undefined) return null;
    const left = (enemy.hp ?? 0) - need;
    return left > 0 ? Math.min(100, (left / Math.max(1, enemy.maxHp || enemy.hp || 1)) * 100) : null;
};

/** 우두머리를 감싸는 동료의 자리 — `left`는 남은 수, `felled`는 방금 쓰러진 수다. 무리가 아니면 null. */
export interface SlicePackView {
    readonly left: number;
    readonly felled: number;
}

/**
 * 무대에 세울 동료 — 우두머리가 쓰러진 순간의 적(`DefeatedEnemySnapshot`)에는 무리 표시가 없으므로, 그 차례에 함께 쓰러진 동료는 차례의
 * 기록(`combatFeedback.slice`)에서 읽는다.
 */
export const getSlicePackView = (enemy: Monster, feedback: Pick<CombatFeedback, 'slice'> | null | undefined, defeated: boolean): SlicePackView | null => {
    const turnFelled = feedback?.slice?.felled ?? 0;
    if (defeated) return turnFelled > 0 ? { left: 0, felled: turnFelled } : null;
    if (!enemy.slice?.pack) return null;
    const left = getPackCompanions(enemy);
    // 새로 만난 무리는 모두 서 있다 — 지난 싸움의 기록이 남아 있어도 그 동료를 다시 쓰러뜨리지 않는다.
    const felled = left + turnFelled <= BALANCE.FOREST_SLICE.PACK_SIZE ? turnFelled : 0;
    return left + felled > 0 ? { left, felled } : null;
};

/** 등반에서 멈추는 싸움인가 — 무리 · 꼭대기 지킴이. 만나는 순간이 정예처럼 조금 더 길고 멀리서 다가간다(표시만). */
export const isSetPieceEnemy = (enemy: Pick<Monster, 'slice' | 'climbGuardian'> | null | undefined): boolean => (
    Boolean(enemy?.climbGuardian || enemy?.slice?.pack)
);

/** 차례의 짧은 알림 — 적 쪽(강타 끊음 · 동료 쓰러짐)과 내 쪽(받아냄). */
export interface SliceCallout {
    readonly id: 'broken' | 'timed' | 'guarded' | 'felled' | 'whiffed' | 'countered';
    readonly target: 'enemy' | 'hero';
    readonly text: string;
}

export const getSliceCallouts = (events: SliceTurnEvents | null | undefined): SliceCallout[] => {
    if (!events) return [];
    const callouts: SliceCallout[] = [];
    if (events.heavyBroken) callouts.push({ id: 'broken', target: 'enemy', text: MSG.SLICE_CALLOUT.broken });
    if (events.counterWhiffed) callouts.push({ id: 'whiffed', target: 'enemy', text: MSG.SLICE_CALLOUT.whiffed });
    if (events.felled > 0) callouts.push({ id: 'felled', target: 'enemy', text: MSG.SLICE_CALLOUT_FELLED(events.felled) });
    if (events.timing) callouts.push({ id: 'timed', target: 'hero', text: TIMED_GUARD_TEXT.CALLOUT[events.timing] });
    if (events.heavyGuarded) callouts.push({ id: 'guarded', target: 'hero', text: MSG.SLICE_CALLOUT.guarded });
    if (events.countered) callouts.push({ id: 'countered', target: 'hero', text: MSG.SLICE_CALLOUT.countered });
    return callouts;
};

/** 무대의 알림 줄에 한쪽마다 서는 수 — 예고를 읽는 데 방해가 되지 않게 가장 중요한 둘까지다. */
export const SLICE_LANE_MAX = 2;

/** 예고가 이미 말하는 표식 — 그 예고가 떠 있는 동안 적 쪽 표식으로 되풀이하지 않는다. */
const MARK_SAID_BY_INTENT: Partial<Record<EnemyIntent['kind'], CombatMark['id']>> = { guard: 'guard', stunned: 'stun' };

export interface SliceLaneView {
    readonly callouts: readonly SliceCallout[];
    readonly marks: readonly CombatMark[];
}

/**
 * 무대 아래쪽 알림 줄(생명 막대 위) — 예고 · 피해 숫자와 자리가 갈린다. 짧은 알림이 먼저이고 남는 자리에 표식이 선다. 쪽마다 `SLICE_LANE_MAX`까지다.
 */
export const getSliceLane = (
    events: SliceTurnEvents | null | undefined, marks: readonly CombatMark[], intentKind: EnemyIntent['kind'] | null | undefined,
): SliceLaneView => {
    const callouts = getSliceCallouts(events);
    const said = intentKind ? MARK_SAID_BY_INTENT[intentKind] : undefined;
    const kept = (['hero', 'enemy'] as const).flatMap((target) => {
        const room = SLICE_LANE_MAX - callouts.filter((callout) => callout.target === target).length;
        return marks.filter((mark) => mark.target === target && !(target === 'enemy' && mark.id === said)).slice(0, Math.max(0, room));
    });
    return { callouts, marks: kept };
};

/** 막기 단추의 둘째 줄 — 이번에 받을 피해가 얼마가 되는가. 맞을 것이 없으면 되찾는 기력, 그것도 없거나 막지 못하는 차례면 null. */
export interface SliceGuardView {
    readonly text: string | null;
    readonly aria: string | null;
}

const getGuardView = (player: Player, enemy: Monster): SliceGuardView => {
    // 빙결 · 기절이면 막기도 차례를 잃는다 — 줄어드는 피해도 되찾는 기력도 없다.
    if (getTurnBlock(player)) return { text: null, aria: null };
    const intent = getEnemyIntent(player, enemy);
    const before = intent?.hit ?? null;
    // 막은 뒤의 피해도 엔진이 정한다 — 우두머리와 동료의 몫을 따로 줄이고 버림한다.
    //   축복 '물 흐르듯'이면 막기가 앞과 다른 행동일 때 동료의 몫도 없다 — 엔진이 적는 표시를 그대로 세운다.
    const after = before === null ? null : getEnemyIntent(raiseGuard(player), markSliceAction(player, enemy, enemy, 'guard', 0))?.hit ?? null;
    // 반격 자세는 막으면 건드리지 않은 것이다 — 동료가 없으면 받을 피해가 없다.
    if (before !== null && after === null && intent?.kind === 'counter') return { text: MSG.SLICE_GUARD_PREVIEW(before, 0), aria: MSG.SLICE_GUARD_PREVIEW_ARIA(before, 0) };
    if (before !== null && after !== null) return { text: MSG.SLICE_GUARD_PREVIEW(before, after), aria: MSG.SLICE_GUARD_PREVIEW_ARIA(before, after) };
    const maxMp = getEffectiveMaxMpFull(player, player.relics || [], Number(player.maxMp) || 1);
    const gain = Math.max(0, Math.min(maxMp - (player.mp ?? 0), getGuardMpGain(getGuardStreak(player), maxMp)));
    const text = gain > 0 ? MSG.SLICE_GUARD_MP(gain) : null;
    return { text, aria: text };
};

export interface SliceCombatView {
    readonly guard: SliceGuardView;
    /** 받아냄이 준비됐다 — 다음 피해 행동의 배율. 아니면 null */
    readonly staggerMult: number | null;
    readonly blessings: readonly string[];
    /** 이 적에게 손을 내밀 수 있는가(COMPANION_LOOP_SPEC §2) — 데려올 수 없는 적이면 null */
    readonly reach: CompanionReach | null;
}

export const getSliceCombatView = (player: Player, enemy: Monster | null | undefined): SliceCombatView | null => {
    if (!enemy?.slice) return null;
    const stagger = getStaggerMult(player.combatFlags);
    return {
        guard: getGuardView(player, enemy),
        staggerMult: stagger > 1 ? stagger : null,
        blessings: getClimbBlessings(player).map(getClimbBlessingName),
        reach: getCompanionReach(player, enemy),
    };
};

/** 기술 한 칸이 예고된 강타를 끊는가 — `dealt`는 가장 약하게 맞은 피해, 기절로 끊으면 `byStun`이다. */
export interface SkillBreakFact {
    readonly dealt: number;
    readonly need: number;
    readonly breaks: boolean;
    readonly byStun: boolean;
}

/** 기절로 끊는 길 — 기술이 기절시키거나, 축복 '자세 무너뜨리기'가 방어 자세인 적을 무너뜨린다(엔진은 둘을 같은 칸에 적는다). */
const isStunBreak = (player: Player, enemy: Monster, strike: { damage: number; stuns: boolean }): boolean => (
    strike.stuns || Boolean(enemy.guarding && strike.damage > 0 && hasClimbBlessing(player, enemy, 'topple'))
);

const getBreakFact = (player: Player, enemy: Monster, need: number, skill: StrikeSkill): SkillBreakFact | null => {
    const strike = probeMinimumStrike(player, enemy, skill);
    if (!strike) return null;
    const byStun = strike.damage < need && isStunBreak(player, enemy, strike);
    if (strike.damage <= 0 && !byStun) return null;
    return { dealt: strike.damage, need, breaks: byStun || strike.damage >= need, byStun };
};

/**
 * 강타가 예고된 동안만 기술 칸에 끊기 사실을 싣는다 — 쓸 수 없는 기술 · 피해가 없는 기술은 그대로다. 다른 때는 받은 목록 그대로.
 * '뒤섞인 기술' 회차는 고른 기술이 아니라 다른 기술이 나가므로 어느 칸도 끊는다고 말할 수 없다.
 */
export const withSkillBreakFacts = (player: Player, enemy: Monster | null | undefined, entries: CombatSkillTrayEntry[]): CombatSkillTrayEntry[] => {
    const need = enemy ? getSliceBreakDamage(enemy, getChargeBreakMult(getActiveRelicSynergies(player.relics || []))) : null;
    if (!enemy || need === null || hasChallengeModifier(player, 'randomSkills')) return entries;
    const skills = new Map(getJobSkills(player).map((skill) => [skill.name, skill]));
    return entries.map((entry) => {
        const skill = entry.canUse ? skills.get(entry.name) : undefined;
        const breakFact = skill ? getBreakFact(player, enemy, need, skill as StrikeSkill) : null;
        return breakFact ? { ...entry, breakFact } : entry;
    });
};
