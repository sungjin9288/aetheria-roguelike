import type { CSSProperties } from 'react';
import AmbientMotes from './ui/AmbientMotes';
import TownGateGlow, { TownArtOverlay } from './town/TownGateGlow';
import { CONSTANTS } from '../data/constants';
import { getTownPanorama } from '../data/townPanoramas';
import { DISTANT_PILLARS, getTrueEndingSceneState } from '../utils/trueEndingPresentation';

/** 풀려난 이들의 빛이 한 번 떠오르는 시간(초) — 마을의 입자보다 느리다. */
const RELEASED_MOTE_SECONDS = 9;

/** 새벽의 세 겹 — 하늘의 색 · 산 너머의 밝기 · 언덕에 닿는 볕(색은 CSS). */
const DAWN_LAYERS = ['hue', 'glow', 'land'] as const;

/**
 * 2026-12-25 진 엔딩의 배경(장식) — 여정이 시작된 마을의 전경이다(새 그림이 아니다). 글이 한 줄씩 나올 때 그림도 함께 간다:
 * 먼 땅의 돌기둥 빛이 하나씩 꺼지고, 밤뿐이던 하늘에 날이 밝고, 언덕의 돌문 하나만 남아 숨 쉰다. 무엇이 언제 바뀌는지는
 * `getTrueEndingSceneState`가 정한다. 화면 맨 위 한 장이라 아래로 굴리면 글과 함께 올라간다.
 */
const TrueEndingScene = ({ shownLines }: { shownLines: number }) => {
    const { pillars, sky, gate } = getTrueEndingSceneState(shownLines);
    return (
        <div
            data-testid="true-ending-scene"
            data-ending-pillars={pillars}
            data-ending-sky={sky}
            data-ending-gate={gate}
            aria-hidden="true"
            className="ae-ending-scene"
        >
            <div className="ae-ending-land">
                <TownArtOverlay>
                    <img src={getTownPanorama(CONSTANTS.START_LOCATION) ?? undefined} alt="" decoding="async" className="ae-ending-scene-art" />
                    {DAWN_LAYERS.map((layer) => <span key={layer} data-dawn={layer} className="ae-ending-dawn" />)}
                </TownArtOverlay>
            </div>
            <TownArtOverlay>
                {DISTANT_PILLARS.map(({ x, y }, index) => (
                    <span
                        key={`${x}-${y}`}
                        data-testid="true-ending-pillar"
                        className="ae-ending-pillar"
                        style={{ left: `${x}%`, top: `${y}%`, '--ending-order': index } as CSSProperties}
                    />
                ))}
            </TownArtOverlay>
            <TownGateGlow loc={CONSTANTS.START_LOCATION} />
            {pillars === 'out' && <AmbientMotes baseDuration={RELEASED_MOTE_SECONDS} />}
        </div>
    );
};

export default TrueEndingScene;
