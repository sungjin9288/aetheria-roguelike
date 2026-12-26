import { ArrowDown, ArrowUp, Lock } from 'lucide-react';
import { MSG } from '../data/messages';
import type { getEquipmentComparison } from '../utils/equipmentUtils';
import Chip from './ui/Chip';

type EquipmentComparison = NonNullable<ReturnType<typeof getEquipmentComparison>>;

interface EquipmentCompareLineProps {
    comparison: EquipmentComparison;
    /** 세트 칩의 설명에 쓰는 지금 직업. */
    job?: string;
    testId: string;
    setTestId?: string;
    /** 상세 보기 — 쌍수 배율 변화 · 보조 손 해제처럼 수치 뒤의 사정까지 적는다. */
    detailed?: boolean;
    /** 양손 무기라 지금 든 보조 장비를 내려놓게 된다. */
    releasesOffhand?: boolean;
    /** 못 쓰는 이유를 이미 다른 자리(살 수 없는 단추)가 말했다 — 되풀이하지 않는다. */
    hideReason?: boolean;
}

/** 능력치 하나의 증감 — 화살표와 색은 장식이고 부호가 붙은 수치가 뜻을 말한다. */
const StatDelta = ({ value, text }: { value: number; text: string }) => {
    const Arrow = value > 0 ? ArrowUp : ArrowDown;
    return (
        <span className={`inline-flex items-center gap-0.5 font-bold ${value > 0 ? 'text-ae-good' : 'text-ae-threat'}`}>
            <Arrow size={12} aria-hidden="true" />
            <span className="tabular-nums">{text}</span>
        </span>
    );
};

/**
 * 가방 · 상점 · 제작소가 함께 쓰는 장비 비교 한 줄(2026-12 묶음 B).
 * 못 쓰는 이유 하나 또는 '추천 교체' → 지금 장비와의 증감 → 세트 기여(있을 때만). 없는 값은 그리지 않는다.
 */
const EquipmentCompareLine = ({ comparison, job = '', testId, setTestId, detailed = false, releasesOffhand = false, hideReason = false }: EquipmentCompareLineProps) => (
    <div data-testid={testId} className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-readable text-[12px]">
        {comparison.recommendation && (comparison.equipable || !hideReason) && (
            <Chip tone={comparison.equipable ? 'good' : 'threat'} icon={comparison.equipable ? undefined : <Lock size={11} />}>
                {comparison.recommendation}
            </Chip>
        )}
        {comparison.segments.map((segment) => <StatDelta key={segment.key} value={segment.value} text={segment.text} />)}
        {comparison.segments.length === 0 && <span className="text-ae-ink-3">{MSG.EQUIP_DELTA_NONE_COMPACT}</span>}
        {comparison.setContributionText && (
            <Chip tone="gold" data-testid={setTestId} title={MSG.SHOP_SET_MATCH_TITLE(job)}>{comparison.setContributionText}</Chip>
        )}
        {detailed && comparison.dualWieldNote && <span className="tabular-nums text-ae-ink-2">{comparison.dualWieldNote}</span>}
        {detailed && releasesOffhand && <span className="text-ae-ink-2">{MSG.EQUIP_DELTA_OFFHAND_RELEASED}</span>}
    </div>
);

export default EquipmentCompareLine;
