import type { ControlButton } from '../control/types';
import PixelIcon from '../ui/PixelIcon';
import { getTownFacilityPixel } from '../ui/pixelIconNames';

interface TownFacilityBadgesProps {
  buttons: ControlButton[];
  recommendedKey?: string | null;
}

/**
 * 마을 무대 위의 시설 배지(2026-12 컨셉 E) — 마을 그림 아래쪽의 간판 줄이다(둥근 배지 아래 이름).
 *   단추의 testid · 동작 · 비활성은 조작판의 시설 단추 그대로다(같은 `ControlButton`).
 */
const TownFacilityBadges = ({ buttons, recommendedKey = null }: TownFacilityBadgesProps) => (
  <>
    {buttons.map(({ key, testId, label, mobileLabel = label, onClick, disabled = false }) => (
      <button
        key={key}
        type="button"
        data-testid={testId}
        data-town-facility={key}
        title={mobileLabel}
        disabled={disabled}
        onClick={onClick}
        className={`ae-town-badge${recommendedKey === key ? ' is-recommended' : ''}`}
      >
        <span aria-hidden="true" className="ae-town-badge-icon">
          <PixelIcon name={getTownFacilityPixel(key)} />
        </span>
        <span className="ae-town-badge-label">{mobileLabel}</span>
      </button>
    ))}
  </>
);

export default TownFacilityBadges;
