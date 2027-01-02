import type { CombatFeedback, CombatTurnSignals, Monster, Player } from '../../types/index.js';
import { COMBAT_MARK_MAX_PER_TARGET, type CombatMark, type CombatMarkId } from '../../data/combatMarks';
import { getCombatAct } from '../../data/skillMotion';
import type { LootLog } from '../../systems/CombatEngine.loot';


/**
 * 전투 차례의 연출 기록을 만든다(GF-01 · 02 · 06 · 11) — 정산(`settleVictory` · `settleNonVictory`) 한 곳이 부른다.
 *
 * 입력은 차례 **앞**의 플레이어 · 적(화면이 마지막으로 그린 모습)과 차례 해석기의 결과다. 쓰러진 적의 모습은 앞의 적에서
 * 가져온다 — 처치 순간을 그리는 동안 상태 표시줄이 같은 이름으로 이어 그려야 마지막 일격의 피해 숫자가 뜬다.
 * 순수 함수이고 게임 판정은 이 기록을 읽지 않는다.
 */
export interface CombatFeedbackInput {
    key: string;
    kind: CombatFeedback['kind'];
    playerBefore: Player;
    enemyBefore: Monster;
    /** 차례 뒤 플레이어 생명 — 쓰러진 차례는 0이다(정산 결과의 플레이어는 이미 다시 세워진 모습이다). */
    playerHpAfter: number;
    /** 차례 뒤 적 — 처치 · 도주 · 사망이면 null. */
    enemyAfter: Monster | null;
    signals?: CombatTurnSignals;
    /** 2026-12 V5: 이 차례의 엔진 기록 줄 — 상태 차이로 알 수 없는 사건(회피 · 저항 · 유물 발동 · 충전 끊기)의 `mark`를 읽는다. */
    turnLogs?: readonly LootLog[];
    /** 차례 뒤 플레이어 — 플레이어에게 새로 걸린 상태 · 강화를 읽는다. 쓰러진 차례는 넘기지 않는다(새 여정 모습이다). */
    playerAfter?: Player | null;
}

/** 적에게 시간으로 걸리는 약화 → 표식. 빙결도 엔진은 기절 턴으로 건다. */
const ENEMY_TIMED_MARKS: ReadonlyArray<[keyof Monster, CombatMarkId]> = [
    ['stunnedTurns', 'stun'],
    ['cursedTurns', 'curse'],
    ['blindTurns', 'blind'],
    ['fearTurns', 'fear'],
    ['tauntTurns', 'taunt'],
];
const DOT_MARKS: Readonly<Record<string, CombatMarkId>> = { poison: 'poison', burn: 'burn', bleed: 'bleed' };
const PLAYER_STATUS_MARKS: Readonly<Record<string, CombatMarkId>> = {
    poison: 'poison', burn: 'burn', bleed: 'bleed', stun: 'stun', freeze: 'freeze', curse: 'curse', blind: 'blind', fear: 'fear',
};

const numberOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/**
 * 이 차례의 전투 표식 — 기록 줄의 `mark`(일어난 순서) 다음에 상태 차이(적 약화 · 지속 피해 · 방어 자세, 플레이어 상태 · 강화).
 * 같은 쪽의 같은 표식은 한 번, 쪽마다 최대 `COMBAT_MARK_MAX_PER_TARGET`이다. 순수 함수이고 게임 판정은 읽지 않는다.
 */
export const collectCombatMarks = ({
    turnLogs = [],
    playerBefore,
    playerAfter = null,
    enemyBefore,
    enemyAfter,
}: Pick<CombatFeedbackInput, 'turnLogs' | 'playerBefore' | 'playerAfter' | 'enemyBefore' | 'enemyAfter'>): CombatMark[] => {
    const found: CombatMark[] = [];
    for (const log of turnLogs) if (log.mark) found.push(log.mark);
    if (enemyAfter) {
        for (const [field, id] of ENEMY_TIMED_MARKS) {
            if (numberOf(enemyAfter[field]) > numberOf(enemyBefore[field])) found.push({ id, target: 'enemy' });
        }
        const dotsBefore = new Set(enemyBefore.dots ?? []);
        for (const dot of enemyAfter.dots ?? []) {
            const id = DOT_MARKS[dot];
            if (id && !dotsBefore.has(dot)) found.push({ id, target: 'enemy' });
        }
        if (enemyAfter.guarding && !enemyBefore.guarding) found.push({ id: 'guard', target: 'enemy' });
    }
    if (playerAfter) {
        const statusBefore = new Set<string>(playerBefore.status ?? []);
        for (const status of playerAfter.status ?? []) {
            const id = PLAYER_STATUS_MARKS[status];
            if (id && !statusBefore.has(status)) found.push({ id, target: 'hero' });
        }
        const buff = playerAfter.tempBuff;
        const before = playerBefore.tempBuff;
        if (buff && buff !== before && numberOf(buff.turn) > numberOf(before?.turn) && (numberOf(buff.atk) > 0 || numberOf(buff.def) > 0)) {
            found.push({ id: 'power-up', target: 'hero' });
        }
    }
    const seen = new Set<string>();
    const perTarget: Record<string, number> = {};
    return found.filter((mark) => {
        const key = `${mark.target}:${mark.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        perTarget[mark.target] = (perTarget[mark.target] ?? 0) + 1;
        return perTarget[mark.target] <= COMBAT_MARK_MAX_PER_TARGET;
    }).map((mark) => ({ id: mark.id, target: mark.target }));
};

export const buildCombatFeedback = ({
    key,
    kind,
    playerBefore,
    enemyBefore,
    playerHpAfter,
    enemyAfter,
    signals,
    turnLogs,
    playerAfter,
}: CombatFeedbackInput): CombatFeedback => {
    const enemyHpBefore = enemyBefore.hp ?? 0;
    const killed = kind === 'victory';
    const enemyHpAfter = signals?.enemyHpAfter ?? (killed ? 0 : enemyAfter?.hp ?? enemyHpBefore);
    const act = getCombatAct(playerBefore.job, signals?.act);
    return {
        key,
        kind,
        enemyDamage: Math.max(0, enemyHpBefore - enemyHpAfter),
        strikeDamage: Math.max(0, enemyHpBefore - (signals?.enemyHpAfterAction ?? enemyHpAfter)),
        playerHpDelta: playerHpAfter - (playerBefore.hp ?? 0),
        playerCrit: Boolean(signals?.playerCrit),
        enemyHeavy: Boolean(signals?.enemyHeavy),
        enemyActed: Boolean(signals?.enemyActed),
        defeatedEnemy: killed
            ? {
                name: enemyBefore.name ?? '',
                baseName: enemyBefore.baseName ?? enemyBefore.name ?? '',
                maxHp: enemyBefore.maxHp ?? enemyHpBefore,
                // 마지막 일격 뒤 값 — 막대는 0에서 멈추고(표시는 0 아래로 내려가지 않는다) 피해 숫자는 넘친 피해까지 말한다.
                hp: Math.min(0, enemyHpAfter),
                isBoss: Boolean(enemyBefore.isBoss),
                isElite: Boolean(enemyBefore.isElite),
                ...(enemyBefore.huntChampion ? { huntChampion: enemyBefore.huntChampion } : {}),
                ...(enemyBefore.tinted ? { tinted: true } : {}),
                ...(enemyBefore.duelJob ? { duelJob: enemyBefore.duelJob } : {}),
            }
            : null,
        marks: collectCombatMarks({ turnLogs, playerBefore, playerAfter, enemyBefore, enemyAfter }),
        ...(act ? { act } : {}),
        ...(signals?.slice ? { slice: signals.slice } : {}),
    };
};
