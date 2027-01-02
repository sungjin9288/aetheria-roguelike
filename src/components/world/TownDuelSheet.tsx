import { useEffect, useState } from 'react';
import ActionButton from '../ui/ActionButton';
import PixelIcon from '../ui/PixelIcon';
import { DUEL_TEXT } from '../../data/duelText';
import { hasMetToday, isDuelUnlocked, readDuelLedger } from '../../systems/duel';
import type { Player } from '../../types';
import { getDuelStageArt, getDuelStillSrc } from '../../utils/duelStage';
import { getPlazaRankerLine, type PlazaRanker } from '../../utils/plazaRankers';
import { POST_COMBAT_INPUT_GUARD_MS } from '../../utils/postCombatReveal';

interface TownDuelSheetProps {
    player: Player;
    ranker: PlazaRanker;
    day: string;
    /** 이야기를 쓰는 중 — 끝나면 단추가 열린다 */
    busy: boolean;
    onStart: () => void;
    onClose: () => void;
}

/** 광장의 플레이어에게 비무를 청하는 시트 — 상대의 기록과 규칙, 단추 하나다. 오늘 이미 겨뤘거나 전직 전이면 이유를 말한다. */
const TownDuelSheet = ({ player, ranker, day, busy, onStart, onClose }: TownDuelSheetProps) => {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        const timer = window.setTimeout(() => setReady(true), POST_COMBAT_INPUT_GUARD_MS);
        return () => window.clearTimeout(timer);
    }, []);
    // 상대의 전투 시트를 미리 받는다 — 마주 서는 순간에 자리가 비지 않게(`useStageSheetPreload`는 지역의 종만 받는다)
    useEffect(() => { new Image().src = getDuelStageArt({ duelJob: ranker.job })?.src ?? ''; }, [ranker.job]);
    const ledger = readDuelLedger(player.stats);
    const refusal = !isDuelUnlocked(player) ? DUEL_TEXT.LOCKED : hasMetToday(ledger, day, ranker.uid) ? DUEL_TEXT.MET_TODAY : null;
    const portrait = getDuelStillSrc(ranker.job);
    return (
        <section data-testid="town-duel-sheet" aria-label={DUEL_TEXT.SHEET_TITLE(ranker.name)} className="ae-world-event ae-altar-sheet is-meal">
            <div className="ae-world-speech">
                <div className="flex min-w-0 items-center gap-2">
                    <h2 className="min-w-0 flex-1 font-display text-[15px] font-extrabold leading-tight text-ae-ink">{DUEL_TEXT.SHEET_TITLE(ranker.name)}</h2>
                    <button type="button" data-testid="town-duel-close" aria-label={DUEL_TEXT.CLOSE_ARIA} onClick={onClose} className="ae-world-speech-close">
                        <PixelIcon name="close" />
                    </button>
                </div>
                <div className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className="ae-duel-portrait"><img src={portrait} alt="" /></span>
                    <div className="min-w-0 flex-1 font-readable text-[13px] leading-snug text-ae-ink-2">
                        <p className="font-semibold text-ae-ink">{ranker.job}</p>
                        <p>{getPlazaRankerLine(ranker)}</p>
                    </div>
                </div>
                <p className="font-readable text-[13px] leading-snug text-ae-ink-2">{DUEL_TEXT.RULES}</p>
                {ledger.wins + ledger.losses > 0 && <p data-testid="town-duel-ledger" className="font-readable text-[13px] tabular-nums text-ae-ink-2">{DUEL_TEXT.LEDGER(ledger)}</p>}
                {refusal && <p data-testid="town-duel-refusal" className="font-readable text-[13px] font-semibold text-ae-ink">{refusal}</p>}
            </div>
            {!refusal && <ActionButton variant="primary" data-testid="town-duel-start" disabled={!ready || busy} label={DUEL_TEXT.START} onClick={onStart} className="w-full" />}
        </section>
    );
};

export default TownDuelSheet;
