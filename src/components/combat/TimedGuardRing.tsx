import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTimedGuardControl } from './timedGuardContext';
import { TIMED_GUARD_TEXT } from '../../data/timedGuardText';

/**
 * 맞춰 막기의 고리(TIMED_GUARD_SPEC §5) — 주인공 둘레의 고정된 고리로 바깥 고리가 닫힌다. 도는 동안 화면 어디를 눌러도 누른 것이다:
 * 누름을 받는 판이 화면 전체를 덮어 다른 단추로 새지 않는다. 판정은 `useTimedGuard`가 하고 여기는 그리기만 한다.
 */
const TimedGuardRing = ({ style }: { style: CSSProperties }) => {
  const control = useTimedGuardControl();
  if (!control?.run) return null;
  const { run, press } = control;
  return (
    <>
      <div className="ae-stage-over" style={style} aria-hidden="true">
        <div key={run.serial} data-testid="timed-guard-ring" data-lead-ms={run.leadMs} className="ae-timed-ring" style={{ '--ae-ring-ms': `${run.leadMs}ms` } as CSSProperties}>
          <span className="ae-timed-ring-goal" />
          <span className="ae-timed-ring-close" />
          <span className="ae-timed-ring-hint font-readable">{TIMED_GUARD_TEXT.HINT}</span>
        </div>
      </div>
      {createPortal(
        <div data-testid="timed-guard-surface" className="fixed inset-0 z-[180] touch-none" onPointerDown={(event) => { event.preventDefault(); press(); }} />,
        document.body,
      )}
    </>
  );
};

export default TimedGuardRing;
