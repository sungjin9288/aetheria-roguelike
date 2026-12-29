import { useMemo, useState } from 'react';
import { buildEquipmentPreviewAppearance, getEquipmentPreviewStage } from '../../utils/avatarEquipmentPreview.js';
import { getAvatarEquipmentPreviewCandidates } from '../../utils/avatarSpriteCandidates.js';
import AvatarEquipmentOverlay from './AvatarEquipmentOverlay.jsx';
import type { Item } from '../../types/index.js';

interface EquipmentAvatarPreviewProps {
    item?: Item | null;
    size: number;
    className?: string;
    variant?: string;
}

// cycle 434: 3 default 값 제거 — 1 호출자 (ItemIcon)가 size / variant / className
//   모두 명시 전달이라 default 도달 불가. variant ternary ('card' / else) 분기는
//   그대로 활성 (cycle 431-433에 이은 redundant default annotation 4-cycle 시리즈).
const EquipmentAvatarPreview = ({ item, size, className, variant }: EquipmentAvatarPreviewProps) => {
    const appearance = useMemo(() => buildEquipmentPreviewAppearance(item), [item]);
    const previewStage = useMemo(() => getEquipmentPreviewStage(item, appearance, variant), [item, appearance, variant]);
    const spriteCandidates = useMemo(
        () => getAvatarEquipmentPreviewCandidates(appearance),
        [appearance]
    );
    const spriteSignature = spriteCandidates.join('|');
    const [spriteState, setSpriteState] = useState({ signature: '', index: 0 });
    const activeSpriteState = spriteState.signature === spriteSignature ? spriteState : { signature: spriteSignature, index: 0 };
    const activeSpriteSrc = spriteCandidates[Math.min(activeSpriteState.index, spriteCandidates.length - 1)] || '/assets/avatars/canonical/adventurer.png';

    const stageTransform = `translate(${previewStage.translateX}px, ${previewStage.translateY}px) scale(${previewStage.scale})`;

    return (
        <div
            data-item-icon-style="avatar-preview"
            data-item-icon-key={item?.name || item?.type || 'unknown'}
            data-preview-sprite={activeSpriteSrc}
            data-preview-focus={previewStage.focus}
            data-preview-variant={variant}
            className={`relative overflow-hidden ${className}`.trim()}
            style={{ width: size, height: size }}
        >
            <div
                className="absolute inset-0"
                style={{
                    transform: stageTransform,
                    transformOrigin: previewStage.origin || '50% 55%',
                }}
            >
                <AvatarEquipmentOverlay appearance={appearance} layer="back" />
                <img
                    src={activeSpriteSrc}
                    alt=""
                    aria-hidden="true"
                    className="h-full w-full object-contain pixelated opacity-[0.99]"
                    style={{
                        filter: variant === 'card'
                            ? 'brightness(0.98) saturate(1.02) contrast(1.08)'
                            : 'brightness(0.95) saturate(0.94) contrast(1.05)',
                    }}
                    onError={() => {
                        setSpriteState((current) => {
                            const currentState = current.signature === spriteSignature ? current : { signature: spriteSignature, index: 0 };
                            return {
                                signature: spriteSignature,
                                index: currentState.index < spriteCandidates.length - 1 ? currentState.index + 1 : currentState.index,
                            };
                        });
                    }}
                />
                <AvatarEquipmentOverlay appearance={appearance} layer="front" />
            </div>
        </div>
    );
};

export default EquipmentAvatarPreview;
