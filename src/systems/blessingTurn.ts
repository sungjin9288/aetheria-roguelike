import { MSG } from '../data/messages.js';
import type { Monster, Player, SliceActionKind, SliceCarry, SliceState } from '../types/index.js';
import type { LootLog } from './CombatEngine.loot.js';
import { getClimbBlessingName, hasClimbBlessing } from './climbBlessing.js';
import { fellCompanion, getPackCompanions, isSliceAttackDeclared } from './forestSlice.js';
import { armStagger } from './sliceGuard.js';
import { aidByCompanion } from './companionAid.js';
import { hasMealInFight } from './townMeal.js';
import { TOWN_MEALS } from '../data/townLife.js';

/**
 * 계승이 여는 축복이 한 차례에 하는 일(2026-12-28, FOREST_SLICE_SPEC §6 "계승이 여는 축복") — 행동의 종류를 기억하고(물 흐르듯 · 세 갈래 손 ·
 * 맞받아치기 · 거듭 베기), 남은 동료가 달아나는 순간과 빈 적 차례를 적고(흩어지는 무리 · 빈틈 찌르기), 다음 싸움으로 넘긴다(이어지는 기세 · 세 갈래 손).
 *
 * 표시는 모두 적 인스턴스의 `slice`에 있어 싸움과 함께 사라지고(넘기는 것만 `fieldMap.carry`), 그 축복을 가졌을 때만 생긴다 — 없으면 받은 참조를
 * 그대로 돌려준다. 난수를 쓰지 않는다. 받는 피해 · 무리에 듣는 식은 `forestSlice.ts` · `packCleave.ts`가 이 표시를 읽는다.
 */

/** 셋을 모두 쓰면 적이 멈추는 행동 — 소모품은 세지 않는다. */
const THREE_WAYS: readonly SliceActionKind[] = ['attack', 'skill', 'guard'];

/** 지금까지 쓴 행동에 이번 행동을 더한다 — 소모품 · 잃은 차례는 세지 않는다. */
const addWay = (used: readonly SliceActionKind[] = [], kind: SliceActionKind | null): readonly SliceActionKind[] => (
    kind === null || !THREE_WAYS.includes(kind) || used.includes(kind) ? used : [...used, kind]
);

const mark = (enemy: Monster, patch: Partial<SliceState>): Monster => (enemy.slice ? { ...enemy, slice: { ...enemy.slice, ...patch } } : enemy);

/** 다음 행동을 잃은 적 — 기절과 같은 칸을 쓴다(예고된 강타도 끊긴다). */
export const withLostTurn = (enemy: Monster): Monster => ({ ...enemy, stunnedTurns: Math.max(enemy.stunnedTurns ?? 0, 1) });

/** 한 끼 '매운 꼬치' — 이 싸움에서 처음 막으면 동료 하나가 쓰러진다. 그 한 끼가 없으면 같은 참조다. */
const biteOnGuard = (player: Player, before: Monster, after: Monster, kind: SliceActionKind, logs: LootLog[]): Monster => {
    if (kind !== 'guard' || before.slice?.bitten || !hasMealInFight(player, before, 'skewer')) return after;
    const felled = fellCompanion(after);
    if (felled !== after) logs.push({ type: 'event', text: MSG.SLICE_BLESSING_FELLS(TOWN_MEALS.skewer.name, after.mechanics?.summon?.name ?? '', getPackCompanions(felled)) });
    return mark(felled, { bitten: true });
};

/**
 * 내 행동 하나를 적는다 — `kind`가 null이면 행동을 잃은 차례(빙결 · 기절)라 아무것도 적지 않는다. `before`는 행동 앞의 적이다.
 * 막기 미리보기도 이것을 부른다(`dealt` 0).
 */
export const markSliceAction = (player: Player, before: Monster, struck: Monster, kind: SliceActionKind | null, dealt: number, logs: LootLog[] = []): Monster => {
    if (!struck.slice || !before.slice || kind === null) return struck;
    const bitten = biteOnGuard(player, before, struck, kind, logs);
    const after = kind === 'guard' ? aidByCompanion(player, bitten, logs) : bitten;
    let next = dealt > 0 && after.slice?.idled ? mark(after, { idled: false }) : after;
    const { lastKind } = before.slice;
    const flows = hasClimbBlessing(player, before, 'flow');
    if (flows || hasClimbBlessing(player, before, 'onslaught')) next = mark(next, { lastKind: kind });
    if (flows && lastKind !== undefined && lastKind !== kind) next = mark(next, { flowing: true });
    if (kind === 'attack' && dealt > 0 && isSliceAttackDeclared(before) && hasClimbBlessing(player, before, 'parry')) {
        logs.push({ type: 'event', text: MSG.SLICE_BLESSING_PARRY(getClimbBlessingName('parry')) });
        next = mark(next, { parried: true });
    }
    if (!THREE_WAYS.includes(kind) || !hasClimbBlessing(player, before, 'three_ways')) return next;
    const used = addWay(before.slice.usedKinds, kind);
    if (used.length < THREE_WAYS.length) return mark(next, { usedKinds: used });
    logs.push({ type: 'event', text: MSG.SLICE_BLESSING_LOSES_TURN(getClimbBlessingName('three_ways'), next.name) });
    const scattered = fellCompanion(next);
    if (scattered !== next) logs.push({ type: 'event', text: MSG.SLICE_BLESSING_FELLS(getClimbBlessingName('three_ways'), next.mechanics?.summon?.name ?? '', getPackCompanions(scattered)) });
    return withLostTurn(mark(scattered, { usedKinds: [] }));
};

/**
 * 축복 '흩어지는 무리' — 동료가 하나만 남으면(`companionsBefore`명이던 무리가 이제 하나 이하면) 남은 동료가 달아나고 우두머리가 다음 행동을 잃는다.
 * 쓰러진 적에게는 하지 않는다.
 */
export const settleRout = (player: Player, companionsBefore: number, enemy: Monster, logs: LootLog[]): Monster => {
    const left = getPackCompanions(enemy);
    if (companionsBefore <= 1 || left > 1 || (enemy.hp ?? 0) <= 0 || !hasClimbBlessing(player, enemy, 'rout')) return enemy;
    if (left > 0) logs.push({ type: 'event', text: MSG.SLICE_BLESSING_ROUT(getClimbBlessingName('rout'), enemy.mechanics?.summon?.name ?? '') });
    logs.push({ type: 'event', text: MSG.SLICE_BLESSING_LOSES_TURN(getClimbBlessingName('rout'), enemy.name) });
    return withLostTurn({ ...enemy, summons: 0 });
};

/** 적 차례가 끝난 뒤 — 빈 차례였는지(빈틈 찌르기), 막지 않은 강타를 맞았는지(이어지는 기세) 적는다. `enemy`는 다음 예고까지 정한 적이다. */
export const markEnemyTurn = (player: Player, enemy: Monster, { idled, struckHard }: { idled: boolean; struckHard: boolean }): Monster => {
    const opened = idled && hasClimbBlessing(player, enemy, 'opening') ? mark(enemy, { idled: true }) : enemy;
    return struckHard && !opened.slice?.scarred && hasClimbBlessing(player, opened, 'momentum') ? mark(opened, { scarred: true }) : opened;
};

/** 막은 것으로 치는 행동인가 — 축복 '몸을 낮춘 채'의 소모품 · 위력 없는 기술. */
export const isBracedAction = (player: Player, enemy: Monster): boolean => hasClimbBlessing(player, enemy, 'brace');

/**
 * 끝난 싸움이 다음 싸움에 남기는 것 — 이긴 싸움의 기세(이어지는 기세)와 지금까지 쓴 행동(세 갈래 손). 남길 것이 없으면 null.
 * `enemy`는 마지막 차례 앞의 적, `kind`는 그 차례에 한 행동, `struckHard`는 그 차례에 막지 않은 강타 · 되받아치기를 맞았는가다. 셋을 채운 채
 * 끝났으면 그대로 넘어가 다음 적의 첫 차례에 듣는다.
 */
export const getSliceCarry = (player: Player, enemy: Monster, { won, kind, struckHard }: { won: boolean; kind: SliceActionKind | null; struckHard: boolean }): SliceCarry | null => {
    const momentum = won && !struckHard && !enemy.slice?.scarred && hasClimbBlessing(player, enemy, 'momentum');
    const usedKinds = hasClimbBlessing(player, enemy, 'three_ways') ? addWay(enemy.slice?.usedKinds, kind) : [];
    if (!momentum && usedKinds.length === 0) return null;
    return { ...(momentum ? { momentum } : {}), ...(usedKinds.length > 0 ? { usedKinds } : {}) };
};

/** 새로 나타난 적 앞에서 — 앞 싸움이 남긴 것을 쓰고 지운다. 남긴 것이 없거나 새 전투가 아니면 같은 참조다. */
export const openWithCarry = (player: Player, enemy: Monster | null): { player: Player; enemy: Monster | null } => {
    const field = player.fieldMap;
    if (!enemy?.slice || !field?.carry || field.loc !== player.loc) return { player, enemy };
    const { carry, ...rest } = field;
    const ready = { ...player, fieldMap: rest };
    return {
        player: carry.momentum && hasClimbBlessing(ready, enemy, 'momentum') ? armStagger(ready) : ready,
        enemy: carry.usedKinds && hasClimbBlessing(ready, enemy, 'three_ways') ? mark(enemy, { usedKinds: carry.usedKinds }) : enemy,
    };
};
