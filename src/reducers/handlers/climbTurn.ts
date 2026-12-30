import { GS } from '../gameStates';
import { AT, type ActionOf, type ResolveCombatActionPayload } from '../actionTypes';
import type { GameState } from '../gameReducer';
import { getSliceCarry } from '../../systems/blessingTurn';
import { addClimbTurn, readClimbRecord } from '../../systems/climbRecord';
import { getTurnBlock } from '../../systems/sliceGuard';
import { isSafeSlash, planSlash } from '../../systems/sliceSlash';
import { getEffectiveMaxHp } from '../../systems/vitals';
import { deriveSeed } from '../../utils/seededRandom';
import type { SlashSignal } from '../../types/combatFeedback';

/**
 * 숲 조각의 전투 전이가 등반에 남기는 것(2026-12-28, FOREST_SLICE_SPEC §2 · §6) — 등반 기록과 걸으며 베기. 전투 한 차례는 언제나 기존
 * 전이(`RESOLVE_COMBAT_ACTION` · `USE_COMBAT_ITEM`)가 해석하고, 여기서는 그 결과를 읽어 적거나 되풀이해 부를 뿐이다. 숲 조각 싸움이
 * 아니면 받은 상태를 그대로 돌려준다.
 */

/** 차례 끝의 생명(실효 최대의 %, 1 이상) — 그 차례에 생명이 줄지 않았으면 null. */
const getTurnHpPct = (before: GameState, hpDelta: number): number | null => {
    const hp = (before.player.hp ?? 0) + hpDelta;
    if (hpDelta >= 0 || hp <= 0) return null;
    return Math.min(100, Math.max(1, Math.floor((hp / Math.max(1, getEffectiveMaxHp(before.player))) * 100)));
};

/** 전투 한 차례를 등반 기록에 더한다 — 쓰는 곳은 여기 하나다. 쓰러졌거나(새 여정) 지도가 바뀌었으면 적지 않는다. */
export const recordClimbTurn = (before: GameState, after: GameState, kind: ResolveCombatActionPayload['kind'] | 'item', { slashed = false }: { slashed?: boolean } = {}): GameState => {
    const enemy = before.enemy;
    const feedback = after.combatFeedback;
    const field = after.player.fieldMap;
    if (after === before || !enemy?.slice || !feedback || feedback.kind === 'defeat') return after;
    if (!field || field.loc !== after.player.loc || field.seq !== before.player.fieldMap?.seq) return after;
    //   손을 받아들여 끝난 싸움도 쓰러뜨리지 않고 끝난 싸움이다.
    const endsUnbeaten = feedback.kind === 'escape' || feedback.kind === 'joined';
    const record = readClimbRecord(field);
    const climb = addClimbTurn(record, {
        ended: feedback.kind === 'victory' ? 'won' : endsUnbeaten ? 'fled' : null,
        slashed,
        pack: Boolean(enemy.slice.pack),
        guardian: Boolean(enemy.climbGuardian),
        heavyBroken: Boolean(feedback.slice?.heavyBroken),
        heavyGuarded: Boolean(feedback.slice?.heavyGuarded),
        hpPct: getTurnHpPct(before, feedback.playerHpDelta),
        foe: enemy.baseName ?? enemy.name ?? '',
    });
    // 계승이 여는 축복이 다음 싸움에 남기는 것 — 쓰는 곳은 다음 적이 나타나는 전이(`SET_ENEMY`)다.
    const ended = feedback.kind === 'victory' || endsUnbeaten;
    const carry = ended ? getSliceCarry(after.player, enemy, {
        won: feedback.kind === 'victory',
        kind: kind === 'escape' || kind === 'reach' || getTurnBlock(before.player) ? null : kind,
        struckHard: Boolean(feedback.enemyHeavy && !feedback.slice?.heavyGuarded),
    }) : null;
    if (climb === record && !carry) return after;
    return { ...after, player: { ...after.player, fieldMap: { ...field, climb, ...(carry ? { carry } : {}) } } };
};

type ResolveTurn = (state: GameState, action: ActionOf<typeof AT.RESOLVE_COMBAT_ACTION>) => GameState;

/** 끝난 베기 — 화면이 베는 모습을 그릴 신호를 남긴다. 판단할 거리가 없는 승리라 결과 카드는 접힌 카드다(무리도). */
const withSlashSignal = (state: GameState, enemy: NonNullable<GameState['enemy']>, { damage, lost, actions }: Pick<SlashSignal, 'damage' | 'lost' | 'actions'>): GameState => ({
    ...state,
    combatFeedback: state.combatFeedback && {
        ...state.combatFeedback,
        slash: { name: enemy.name ?? '', baseName: enemy.baseName ?? enemy.name ?? '', damage, lost, actions, pack: Boolean(enemy.slice?.pack), ...(enemy.tinted ? { tinted: true } : {}) },
    },
    postCombatResult: state.postCombatResult && { ...state.postCombatResult, swift: true },
});

/**
 * 걸으며 베기 — 벨 수 있는 적이면(`planSlash`) 수동으로 누른 것과 같은 전투 전이를 이길 때까지 부른다. 첫 행동은 받은 씨앗 그대로라 한 번에
 * 쓰러지는 적은 같은 씨앗의 공격 한 번과 결과가 같다. 정한 수 안에 이기지 못하면 아무 일도 없던 것으로 하고(같은 참조) 싸움이 그대로 열린다.
 */
export const resolveSlash = (state: GameState, action: ActionOf<typeof AT.FIELD_SLASH>, resolveTurn: ResolveTurn): GameState => {
    const seed = Number(action.payload?.seed);
    const now = Number(action.payload?.now);
    if (state.gameState !== GS.COMBAT || !state.enemy || !Number.isFinite(seed) || !Number.isFinite(now)) return state;
    const plan = planSlash(state, { auto: Boolean(action.payload?.auto) });
    if (!plan) return state;
    let draft = state;
    let damage = 0;
    for (let index = 0; index < plan.maxActions; index += 1) {
        const expectedTurn = draft.combatTurn || 0;
        const turnSeed = index === 0 ? seed : deriveSeed(seed, 'slash', index);
        const resolved = resolveTurn(draft, { type: AT.RESOLVE_COMBAT_ACTION, payload: { kind: plan.kind, expectedTurn, seed: turnSeed, now } });
        const kind = resolved.combatFeedback?.kind;
        damage += resolved.combatFeedback?.slice?.dealt ?? resolved.combatFeedback?.strikeDamage ?? 0;
        draft = recordClimbTurn(draft, resolved, plan.kind, { slashed: true });
        // 이겨도 많이 다친 싸움은 자동이 끝낼 싸움이 아니다 — 처음부터 플레이어가 싸운다
        if (kind === 'victory' && !isSafeSlash(plan, state.player, draft.player)) return state;
        if (kind === 'victory') return withSlashSignal(draft, state.enemy, { damage, lost: Math.max(0, (state.player.hp ?? 0) - (draft.player.hp ?? 0)), actions: index + 1 });
        if (kind !== 'continue') return state;
    }
    return state;
};
