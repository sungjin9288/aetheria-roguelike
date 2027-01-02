import { josa, withJosa } from './koreanParticles.js';
import type { DuelLedger, DuelOutcome } from '../types/duel.js';

/** 상대의 종 — 이름이 '마왕'인 플레이어가 마왕의 정산 · 임무를 부르지 않게 고정한다 */
export const DUEL_SPECIES = '비무 상대';

/** 비무의 문구(docs/design/overhaul-2026-12/DUEL_SPEC.md) — 규칙과 기록만 말하고, 상대의 말을 지어내지 않는다. */
export const DUEL_TEXT = {
    ASK: '비무 청하기',
    SHEET_TITLE: (name: string) => `${withJosa(name, '과/와')} 비무`,
    CLOSE_ARIA: '비무 청하기 닫기',
    RULES: '같은 레벨로, 장비와 기술만으로 겨룹니다. 유물과 영구 능력치, 소모품은 쓰지 않습니다. 져도 잃는 것이 없고, 기권하면 진 것으로 적습니다.',
    MET_TODAY: '오늘은 이미 겨뤘습니다. 내일 다시 청할 수 있습니다.',
    LOCKED: '첫 전직을 하면 비무를 청할 수 있습니다.',
    START: '겨루기',
    /** 이긴 순간의 도장과 낭독 — 쓰러뜨린 것이 아니라 이긴 것이다 */
    STAMP: '승부',
    WON_ARIA: (name: string) => `${name}에게 이겼습니다`,
    LEAVE: '기권',
    LEDGER: ({ wins, losses, best }: DuelLedger) => `지금까지 ${wins}승 ${losses}패 · 최고 ${best}연승`,
    RESULT_TITLE: { won: '비무에서 이겼습니다', lost: '비무에서 졌습니다', left: '비무를 기권했습니다' } satisfies Record<DuelOutcome, string>,
    RESULT_TURNS: '주고받은 차례',
    RESULT_TURNS_VALUE: (turns: number) => `${turns}번`,
    RESULT_RECORD: '비무 기록',
    RESULT_RECORD_VALUE: ({ wins, losses }: DuelLedger) => `${wins}승 ${losses}패`,
    RESULT_STREAK: (streak: number) => `${streak}연승`,
    RESULT_NOTE: '생명과 가방, 여정은 비무 전 그대로입니다.',
    RESULT_LEFT_NOTE: '기권한 비무는 진 것으로 적습니다.',
    RETURN: '광장으로 돌아가기',
    /** 기록 줄 — 비무의 시작과, 돌아온 본편에 남는 한 줄 */
    LOG_STARTED: (name: string, job: string) => `${name}(${job})${josa(name, '과/와')} 비무를 시작합니다.`,
    LOG_RETURNED: (name: string, outcome: DuelOutcome) => `${withJosa(name, '과/와')}${{ won: '의 비무에서 이겼습니다.', lost: '의 비무에서 졌습니다.', left: '의 비무를 기권했습니다.' }[outcome]}`,
} as const;
