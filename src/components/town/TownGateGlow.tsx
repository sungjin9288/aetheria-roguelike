import type { CSSProperties, ReactNode } from 'react';
import { getTownGateLight, TOWN_PANORAMA_SIZE } from '../../data/townPanoramas';

/**
 * 시작의 마을 언덕 위 돌문의 빛(장식) — 숨 쉬듯 천천히 밝아졌다 가라앉는다. 자리는 그림 데이터(`data/townPanoramas`)가 갖고,
 * 바깥 칸이 전경 그림과 똑같이 잘려서 무대 폭 · 높이가 바뀌어도 문 위에 있다. 빛이 없는 마을이면 그리지 않는다.
 */

const ART_STYLE = { '--town-art-ratio': TOWN_PANORAMA_SIZE.width / TOWN_PANORAMA_SIZE.height } as CSSProperties;

/** 전경 그림과 똑같이 잘리는 칸 — 안에 놓는 것의 자리는 그림에 대한 %다. 자르는 자리는 바깥의 `--town-art-x` · `--town-art-y`를 읽는다. */
export const TownArtOverlay = ({ children, testId }: { children: ReactNode; testId?: string }) => (
    <div data-testid={testId} aria-hidden="true" className="ae-town-gate">
        <div className="ae-town-gate-art" style={ART_STYLE}>{children}</div>
    </div>
);

const TownGateGlow = ({ loc }: { loc: string | null | undefined }) => {
    const light = getTownGateLight(loc);
    if (!light) return null;
    return (
        <TownArtOverlay testId="town-gate-glow">
            <span
                className="ae-town-gate-glow"
                style={{ left: `${light.x}%`, top: `${light.y}%`, width: `${light.width}%`, height: `${light.height}%` }}
            />
        </TownArtOverlay>
    );
};

export default TownGateGlow;
