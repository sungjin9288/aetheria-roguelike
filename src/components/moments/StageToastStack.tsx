import { motion as Motion, AnimatePresence } from 'framer-motion';
import type { ReactNode } from 'react';
import { FACES_TEXT, GROWTH_TEXT } from '../../data/companionLife';
import { LAND_TOAST } from '../../data/landText';
import { MSG } from '../../data/messages';
import ItemIcon from '../icons/ItemIcon';
import PixelIcon from '../ui/PixelIcon';
import { MOMENT_DUR_UI, MOMENT_EASE } from './momentMotion';
import type { StageToastKind } from '../../utils/stageToast';
import type { StageToastMoment } from '../../hooks/useStageToasts';

const TOAST_MOTION = {
    initial: { opacity: 0, y: -8, scale: 0.97 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: -6 },
    transition: { duration: MOMENT_DUR_UI, ease: MOMENT_EASE },
} as const;

/** 종류마다 알약의 색 — 얻은 물건은 바탕 유리, 이룬 것(임무 · 칭호 · 업적)은 금, 이야기는 물빛. */
const TOAST_TONE: Record<StageToastKind, string> = {
    item: '',
    quest: 'is-gold',
    title: 'is-gold',
    achievement: 'is-gold',
    story: 'is-ether',
    guest: 'is-gold',
    companion: 'is-gold',
    named: 'is-gold',
    grown: 'is-gold',
    faces: 'is-gold',
    key: 'is-gold',
    waterwheel: '',
};

const getToastLabel = (kind: StageToastKind): string => {
    if (kind === 'faces') return FACES_TEXT.ALL_MET;
    if (kind === 'named' || kind === 'grown') return kind === 'named' ? GROWTH_TEXT.NAMED_LABEL : GROWTH_TEXT.GROWN_LABEL;
    return kind === 'key' || kind === 'waterwheel' ? LAND_TOAST[kind].label : MSG.STAGE_TOAST_LABELS[kind];
};

const ToastGlyph = ({ toast }: { toast: StageToastMoment }): ReactNode => {
    switch (toast.kind) {
        case 'item': return <ItemIcon item={toast.item} size={24} />;
        case 'quest': return <PixelIcon name="scroll" />;
        case 'title': return <PixelIcon name="medal" />;
        case 'achievement': return <PixelIcon name="trophy" />;
        case 'story': return <PixelIcon name="book" />;
        case 'companion': return <PixelIcon name="paw" />;
        case 'guest': return <PixelIcon name="steps" />;
        case 'named':
        case 'grown':
        case 'faces': return <PixelIcon name="paw" />;
        case 'key': return <PixelIcon name="key" />;
        case 'waterwheel': return <PixelIcon name="waterwheel" />;
    }
};

const StageToastCard = ({ toast }: { toast: StageToastMoment }) => (
    <Motion.div
        data-testid="stage-toast"
        data-stage-toast={toast.kind}
        {...TOAST_MOTION}
        className={`ae-moment-pill ${TOAST_TONE[toast.kind]} flex max-w-full items-center gap-2.5 rounded-ae-lg py-1.5 pl-1.5 pr-4 text-left`}
    >
        <span className="ae-moment-pill-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-ae-sm" aria-hidden="true">
            <ToastGlyph toast={toast} />
        </span>
        <div className="min-w-0">
            <div className="ae-moment-pill-label font-readable text-[11px] font-bold">{getToastLabel(toast.kind)}</div>
            <div className="break-keep font-display text-[14px] font-extrabold leading-tight text-ae-ink">
                {toast.name}
                {toast.count && (
                    <span className="ml-1 tabular-nums text-ae-ink-2">{MSG.STAGE_TOAST_COUNT(toast.count)}</span>
                )}
            </div>
        </div>
    </Motion.div>
);

/**
 * 무대 알림층 — 2026-12 V1. 얻은 것 · 끝난 임무 · 칭호 · 업적 · 이야기 진행을 아이콘 + 이름 한 줄로 띄웠다 내린다.
 *   판정은 `useStageToasts`(`getStageToasts`)이고 이 컴포넌트는 그리기만 한다. 누르는 것을 받지 않는다(부모가 pointer-events none).
 */
const StageToastStack = ({ toasts }: { toasts: readonly StageToastMoment[] }) => (
    <AnimatePresence initial={false}>
        {toasts.map((toast) => <StageToastCard key={`stage_${toast.serial}`} toast={toast} />)}
    </AnimatePresence>
);

export default StageToastStack;
