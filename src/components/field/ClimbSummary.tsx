import { MSG } from '../../data/messages';
import type { ClimbSummaryLine } from '../../utils/climbSummary';

/**
 * 이번 등반의 결산(숲 조각, FOREST_SLICE_SPEC §6-4) — 꼭대기 고르기의 위쪽에 선다. 축복 · 위험했던 순간은 한 줄씩, 센 것은 이어서 적는다.
 * 적을 것이 없으면 그리지 않는다.
 */
const ClimbSummary = ({ lines, className = '' }: { lines: readonly ClimbSummaryLine[]; className?: string }) => {
    if (lines.length === 0) return null;
    return (
        <section data-testid="climb-summary" aria-label={MSG.CLIMB_SUMMARY_TITLE} className={`ae-climb-summary font-readable ${className}`.trim()}>
            <p className="ae-climb-summary-title">{MSG.CLIMB_SUMMARY_TITLE}</p>
            <ul className="ae-climb-summary-lines">
                {lines.map(({ id, text }) => (
                    <li key={id} data-climb-line={id} className="tabular-nums">{text}</li>
                ))}
            </ul>
        </section>
    );
};

export default ClimbSummary;
