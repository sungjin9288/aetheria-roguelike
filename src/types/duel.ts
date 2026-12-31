/**
 * 2026-12-31 비무 — 광장에 선 다른 플레이어의 직업과 겨룬다(docs/design/overhaul-2026-12/DUEL_SPEC.md).
 * 본편은 비무 동안 `GameState.duel.main`에 통째로 보관되고, 본편에 남는 것은 기록 장부뿐이다.
 */

/** 비무 상대 — 순위표에서 우리 표에 있는 값만 골라 담는다(`utils/plazaRankers.ts`). */
export interface DuelFoe {
    uid: string;
    name: string;
    job: string;
    /** 남긴 모습 — 장비 카탈로그 이름과 고른 기술. 아직 아무도 올리지 않는다(명세 §4) */
    figure?: DuelFigure | null;
}

export interface DuelFigure {
    weapon: string | null;
    armor: string | null;
    offhand: string | null;
    skill: string | null;
}

export type DuelOutcome = 'won' | 'lost' | 'left';

export interface DuelResult {
    outcome: DuelOutcome;
    /** 이번 판의 내 차례 수 */
    turns: number;
}

/** 계정 단위 기록 — 이긴 수 · 진 수 · 이어진 승리와 오늘 이미 겨룬 사람 */
export interface DuelLedger {
    wins: number;
    losses: number;
    streak: number;
    best: number;
    day: string;
    met: string[]; // 식별자가 아니라 해시
}
