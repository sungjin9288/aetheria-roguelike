import type { CSSProperties } from 'react';
import { MSG } from '../../data/messages';
import { getCombatMarkIconSrc, type CombatMark, type CombatMarkTarget } from '../../data/combatMarks';

/**
 * 2026-12 글 흔적 걷어내기 V5 — 전투 표식. 한 차례에 걸린 상태 · 유물 발동 · 회피 · 저항 · 충전 끊기 · 강화를
 * 그 쪽(적 · 주인공) 위에 픽셀 아이콘 + 짧은 이름으로 띄운다. 화면 낭독기는 차례 요약(`getCombatAnnouncement`)이 같은 표식을 읽는다.
 */
interface CombatMarkStackProps {
    marks: readonly CombatMark[];
    target: CombatMarkTarget;
}

const CombatMarkStack = ({ marks, target }: CombatMarkStackProps) => {
    const list = marks.filter((mark) => mark.target === target);
    if (list.length === 0) return null;
    return (
        <ul data-testid={`combat-marks-${target}`} aria-hidden="true" className={`ae-combat-marks is-${target}`}>
            {list.map((mark, index) => (
                <li
                    key={mark.id}
                    data-combat-mark={mark.id}
                    className="ae-stone-tag ae-combat-mark"
                    style={{ '--ae-mark-i': index } as CSSProperties}
                >
                    <img src={getCombatMarkIconSrc(mark.id)} alt="" width={24} height={24} className="ae-combat-mark-icon" />
                    <span className="ae-combat-mark-label">{MSG.COMBAT_MARK_LABELS[mark.id]}</span>
                </li>
            ))}
        </ul>
    );
};

export default CombatMarkStack;
