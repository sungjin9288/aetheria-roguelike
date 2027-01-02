import MomentStage from '../moments/MomentStage';
import ActionButton from '../ui/ActionButton';
import { DUEL_TEXT } from '../../data/duelText';
import { useOverlayDialog } from '../../hooks/useOverlayDialog';
import type { DuelSlot } from '../../reducers/duel';
import { readDuelLedger } from '../../systems/duel';

const OUTCOME_FALLEN = { won: 'foe', lost: 'hero', left: null } as const;
const OUTCOME_TONE = { won: 'text-ae-gold-text', lost: 'text-ae-ink', left: 'text-ae-ink-2' } as const;

/** 비무의 끝 — 기록과 광장으로 돌아가는 단추 하나. 기록은 승부가 난 순간 본편에 이미 적혔다(`reducers/duel.ts`). */
const DuelResult = ({ slot, onReturn }: { slot: DuelSlot; onReturn: () => void }) => {
    const dialog = useOverlayDialog({ label: DUEL_TEXT.SHEET_TITLE(slot.foe.name) });
    const { result, foe, main } = slot;
    if (!result) return null;
    const ledger = readDuelLedger(main.player.stats);
    return (
        <div
            {...dialog}
            data-testid="duel-result"
            data-outcome={result.outcome}
            className="ae-trial-result fixed inset-0 z-[190] flex items-center justify-center overflow-y-auto px-4 py-[max(var(--aether-safe-area-top),1rem)] pb-[max(var(--aether-safe-area-bottom),1rem)]"
        >
            <section className="ae-sheet w-full max-w-[24rem] px-5 pb-5 pt-6">
                <MomentStage
                    testId="duel-result-stage" className="ae-moment-stage-compact mb-4" location={main.player.loc}
                    heroJob={main.player.job} foeJob={foe.job} fallen={OUTCOME_FALLEN[result.outcome]}
                />
                <p className="ae-eyebrow font-readable">{DUEL_TEXT.SHEET_TITLE(foe.name)}</p>
                <h2 data-testid="duel-result-title" className={`mt-2 min-w-0 font-display text-[20px] font-extrabold ${OUTCOME_TONE[result.outcome]}`}>
                    {DUEL_TEXT.RESULT_TITLE[result.outcome]}
                </h2>
                <dl className="mt-4 grid grid-cols-2 gap-2">
                    <div className="ae-sunk p-3">
                        <dt className="font-readable text-[12px] text-ae-ink-2">{DUEL_TEXT.RESULT_TURNS}</dt>
                        <dd className="mt-1 text-[18px] font-bold tabular-nums text-ae-ink">{DUEL_TEXT.RESULT_TURNS_VALUE(result.turns)}</dd>
                    </div>
                    <div className="ae-sunk p-3">
                        <dt className="font-readable text-[12px] text-ae-ink-2">{DUEL_TEXT.RESULT_RECORD}</dt>
                        <dd data-testid="duel-result-record" className="mt-1 text-[18px] font-bold tabular-nums text-ae-ink">{DUEL_TEXT.RESULT_RECORD_VALUE(ledger)}</dd>
                    </div>
                </dl>
                {ledger.streak > 1 && <p className="mt-3 font-readable text-[13px] font-semibold tabular-nums text-ae-gold-text">{DUEL_TEXT.RESULT_STREAK(ledger.streak)}</p>}
                <p className="mt-3 font-readable text-[13px] text-ae-ink-2">{result.outcome === 'left' ? DUEL_TEXT.RESULT_LEFT_NOTE : DUEL_TEXT.RESULT_NOTE}</p>
                <ActionButton variant="primary" size="lg" data-testid="duel-return" label={DUEL_TEXT.RETURN} onClick={onReturn} className="mt-5 w-full font-display" />
            </section>
        </div>
    );
};

export default DuelResult;
