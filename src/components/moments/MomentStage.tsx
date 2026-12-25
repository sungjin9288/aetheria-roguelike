import { getRegionSceneArt } from '../../utils/sceneArt';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getMonsterVisual } from '../../utils/monsterVisuals';
import { getStillSrc } from '../../utils/spriteArt';
import type { FieldRoadWeather } from '../../data/fieldRoadAtmosphere';
import SceneWeather from '../ui/SceneWeather';

/**
 * 2026-12 글 흔적 걷어내기 V6 — 순간 화면(사망 · 계승 · 원정 정리)의 무대.
 * 그 지역의 큰 그림(V4) 위에 주인공과 상대를 세운다. 쓰러진 쪽은 기울고 빛을 잃는다(`data-fallen`).
 * 지역 이름으로만 찾는다 — '길 잃은 여행'처럼 이름을 가린 곳은 그림이 없고, 그러면 무대도 그리지 않는다.
 * 장식이라 보조 기술에는 숨긴다(사실은 머리말 · 기록 줄이 말한다).
 */
export type MomentStageFallen = 'hero' | 'foe' | null;

interface MomentStageProps {
    location: string | null | undefined;
    /** 주인공 직업 — 그 직업이 상대(오른쪽)를 겨눈 그림을 고른다. 없으면 주인공을 그리지 않는다. */
    heroJob?: string | null;
    /** 상대(쓰러뜨린 적 · 마왕)의 종 이름 — 그림이 없으면 그리지 않는다. */
    foeName?: string | null;
    fallen?: MomentStageFallen;
    /** 그 순간의 날씨 — 싸우던 하늘을 아는 화면(사망 · 계승)만 넘긴다. 모르면 넘기지 않는다. */
    weather?: FieldRoadWeather | null;
    testId?: string;
    className?: string;
}

const MomentStage = ({ location, heroJob, foeName, fallen = null, weather = null, testId = 'moment-stage', className }: MomentStageProps) => {
    const scene = getRegionSceneArt(location);
    if (!scene) return null;
    const heroSrc = heroJob ? getStillSrc('stance', getAvatarSpriteCandidates({ job: heroJob })[0]) : null;
    const foe = foeName ? getMonsterVisual(foeName) : null;
    return (
        <figure
            data-testid={testId}
            data-scene-key={scene.key}
            data-fallen={fallen ?? undefined}
            aria-hidden="true"
            className={['ae-moment-stage', className].filter(Boolean).join(' ')}
        >
            <img className="ae-moment-stage-scene" src={scene.src} alt="" decoding="async" />
            {heroSrc && (
                <span className="ae-moment-stage-figure is-hero" data-figure="hero" data-figure-fallen={fallen === 'hero' || undefined}>
                    <img src={heroSrc} alt="" />
                </span>
            )}
            {foe && (
                <span className="ae-moment-stage-figure is-foe" data-figure="foe" data-figure-key={foe.key} data-figure-fallen={fallen === 'foe' || undefined}>
                    <img src={getStillSrc('monster', foe.src)} alt="" />
                </span>
            )}
            <SceneWeather weather={weather} />
        </figure>
    );
};

export default MomentStage;
