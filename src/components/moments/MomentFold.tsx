import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

interface MomentFoldProps {
    testId: string;
    label: ReactNode;
    /** 이야기 칸이면 그 이야기 id. */
    storyId?: string;
    className?: string;
    children: ReactNode;
}

/** 순간 · 결과 화면이 접어 두는 자세한 기록 — 제목 줄 전체가 누르는 곳(44px)이다. */
const MomentFold = ({ testId, label, storyId, className = '', children }: MomentFoldProps) => (
    <details data-testid={testId} data-story-id={storyId} className={`ae-moment-fold border-t border-ae-ink/10 pt-1 ${className}`.trim()}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-readable text-[12px] font-semibold text-ae-ether-hi">
            <span className="min-w-0">{label}</span>
            <ChevronDown size={15} className="ae-moment-fold-arrow shrink-0" aria-hidden="true" />
        </summary>
        <div className="pb-1 font-readable text-[12px] leading-relaxed text-ae-ink-2">{children}</div>
    </details>
);

export default MomentFold;
