import type { ButtonHTMLAttributes } from 'react';
import PixelIcon from '../ui/PixelIcon';

/**
 * 순간 · 결과 카드의 닫기 단추 하나(감사 VD-10) — 같은 모양(누르는 돌), 같은 픽셀 아이콘, 같은 터치 영역(44px).
 *   자리는 부르는 쪽이 카드 오른쪽 위에 둔다. 이름(aria-label)과 data-testid는 부르는 쪽이 넘긴다.
 */
interface MomentCloseButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
    'aria-label': string;
    'data-testid': string;
}

const MomentCloseButton = ({ className, type = 'button', ...buttonProps }: MomentCloseButtonProps) => (
    <button
        {...buttonProps}
        type={type}
        className={['ae-moment-close flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-ae-sm', className]
            .filter(Boolean)
            .join(' ')}
    >
        <PixelIcon name="close" />
    </button>
);

export default MomentCloseButton;
