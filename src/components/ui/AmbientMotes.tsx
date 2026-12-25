import { FIELD_MOTE_COUNT } from '../../utils/fieldStage';

/**
 * 떠다니는 미세 입자(장식) — 시작 화면과 마을 무대가 함께 쓴다. 색 · 방향 · 높이는 CSS(`.ae-field-motes`)가 정하고,
 * 움직임 줄이기면 그 규칙이 그리지 않는다. 자리 · 지연 · 길이는 고정 표라 렌더마다 같다(난수를 쓰지 않는다).
 */

// 다음 입자가 떠오르기까지의 간격 — 한 바퀴 길이에 대한 비율.
const MOTE_STAGGER = 0.15;

interface AmbientMotesProps {
    /** 가장 빠른 입자가 한 번 떠오르는 시간(초) — 클수록 천천히 움직인다. */
    baseDuration: number;
    className?: string;
}

const AmbientMotes = ({ baseDuration, className = '' }: AmbientMotesProps) => (
    <div aria-hidden="true" data-testid="ambient-motes" className={`ae-field-motes ${className}`.trim()}>
        {Array.from({ length: FIELD_MOTE_COUNT }, (_, index) => (
            <span
                key={index}
                className="ae-field-mote"
                style={{
                    left: `${6 + ((index * 37) % 88)}%`,
                    animationDelay: `${(((index * MOTE_STAGGER) % 1) * baseDuration).toFixed(2)}s`,
                    animationDuration: `${baseDuration + ((index * 7) % 4)}s`,
                }}
            />
        ))}
    </div>
);

export default AmbientMotes;
