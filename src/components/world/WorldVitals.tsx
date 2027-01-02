import { useEffect, useState } from 'react';
import Gauge from '../ui/Gauge';
import type { GaugeKind } from '../ui/Gauge';
import { MSG } from '../../data/messages';

/** 수치가 떠 있는 시간 — 막대를 눌렀거나 값이 바뀐 순간부터. */
const WORLD_VITALS_HOLD_MS = 2200;

export interface WorldVital {
    readonly kind: Extract<GaugeKind, 'life' | 'will' | 'exp'>;
    readonly label: string;
    readonly value: number;
    readonly max: number;
}

interface WorldVitalsProps {
    vitals: readonly WorldVital[];
    /** 복원(`presentationEpoch`)으로 바뀐 값에는 수치를 띄우지 않는다 */
    epoch: number | string;
}

const TEXT_TONE: Readonly<Record<WorldVital['kind'], string>> = { life: 'text-ae-life', will: 'text-ae-will', exp: 'text-ae-exp' };

/** 수치를 띄울 때 — 값이 바뀌었거나 막대를 눌렀을 때부터 잠깐이다. */
const useVitalsReveal = (key: string, epoch: number | string): { shown: boolean; toggle: () => void } => {
    const [seen, setSeen] = useState({ key, epoch });
    // 수치를 띄운 차례 — 0이면 접혀 있다. 떠 있는 동안 값이 또 바뀌면 새 차례라 시간이 다시 간다
    const [turn, setTurn] = useState(0);
    const [count, setCount] = useState(0);
    const reveal = () => {
        setCount(count + 1);
        setTurn(count + 1);
    };
    if (seen.key !== key || seen.epoch !== epoch) {
        setSeen({ key, epoch });
        if (seen.epoch === epoch) reveal();
    }
    useEffect(() => {
        if (turn === 0) return undefined;
        const timer = window.setTimeout(() => setTurn((current) => (current === turn ? 0 : current)), WORLD_VITALS_HOLD_MS);
        return () => window.clearTimeout(timer);
    }, [turn]);
    return { shown: turn > 0, toggle: () => (turn > 0 ? setTurn(0) : reveal()) };
};

/**
 * 생명 · 기력 · 경험 막대 — 넓은 지도 화면에서는 막대만 서고, 수치는 막대를 누르거나 값이 바뀔 때 잠깐 뜬다.
 * 화면 낭독기에는 막대마다 이름과 수치가 늘 읽힌다(`Gauge`의 meter).
 */
const WorldVitals = ({ vitals, epoch }: WorldVitalsProps) => {
    const { shown, toggle } = useVitalsReveal(vitals.map(({ value, max }) => `${value}/${max}`).join('|'), epoch);

    return (
        <div data-testid="world-vitals" data-open={shown ? 'true' : 'false'} className="ae-world-vitals">
            <div className="ae-world-bars">
                {vitals.map(({ kind, label, value, max }) => (
                    <Gauge
                        key={kind}
                        kind={kind}
                        value={value}
                        max={max}
                        label={label}
                        valueText={MSG.WORLD_VITAL_VALUE(value, max)}
                        lagTrail={kind === 'life'}
                        data-testid={`world-vital-${kind}`}
                    />
                ))}
            </div>
            <button
                type="button"
                data-testid="world-vitals-toggle"
                aria-expanded={shown}
                aria-label={MSG.WORLD_VITALS_ARIA}
                title={MSG.WORLD_VITALS_ARIA}
                onClick={toggle}
                className="ae-world-vitals-toggle"
            />
            {shown && (
                <dl data-testid="world-vitals-numbers" aria-hidden="true" className="ae-world-numbers font-readable text-[12px] leading-snug tabular-nums">
                    {vitals.map(({ kind, label, value, max }) => (
                        <div key={kind} className="flex items-baseline justify-between gap-3">
                            <dt className={`font-semibold ${TEXT_TONE[kind]}`}>{label}</dt>
                            <dd className="whitespace-nowrap text-ae-ink">{MSG.WORLD_VITAL_VALUE(value, max)}</dd>
                        </div>
                    ))}
                </dl>
            )}
        </div>
    );
};

export default WorldVitals;
