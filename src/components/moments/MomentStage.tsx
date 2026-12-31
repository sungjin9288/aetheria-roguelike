import type { ReactNode } from 'react';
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
 * 그림은 장식이라 보조 기술에는 숨긴다. 상대의 이름 · 남은 생명처럼 읽혀야 하는 것은 `plate`로 그림 위에 얹는다 —
 * 그림이 없는 곳에서는 그 막대만 남는다(사실이 그림과 함께 사라지지 않는다).
 */
export type MomentStageFallen = 'hero' | 'foe' | null;

interface MomentStageProps {
    location: string | null | undefined;
    /** 주인공 직업 — 그 직업이 상대(오른쪽)를 겨눈 그림을 고른다. 없으면 주인공을 그리지 않는다. */
    heroJob?: string | null;
    /** 상대(쓰러뜨린 적 · 마왕)의 종 이름 — 그림이 없으면 그리지 않는다. */
    foeName?: string | null;
    /** 상대가 사람일 때(비무)의 직업 — 겨눈 그림을 뒤집어 마주 세운다. */
    foeJob?: string | null;
    fallen?: MomentStageFallen;
    /** 그 순간의 날씨 — 싸우던 하늘을 아는 화면(사망 · 계승)만 넘긴다. 모르면 넘기지 않는다. */
    weather?: FieldRoadWeather | null;
    /** 무대 위쪽(상대가 선 쪽)에 얹는 막대 — 상대 이름 · 남은 생명. */
    plate?: ReactNode;
    testId?: string;
    className?: string;
}

const MomentStage = ({ location, heroJob, foeName, foeJob, fallen = null, weather = null, plate = null, testId = 'moment-stage', className }: MomentStageProps) => {
    const scene = getRegionSceneArt(location);
    if (!scene) return plate ? <div className={['ae-moment-stage-plate is-flat', className].filter(Boolean).join(' ')}>{plate}</div> : null;
    const heroSrc = heroJob ? getStillSrc('stance', getAvatarSpriteCandidates({ job: heroJob })[0]) : null;
    const foe = foeName ? getMonsterVisual(foeName) : null;
    const rivalSrc = foeJob ? getStillSrc('stance', getAvatarSpriteCandidates({ job: foeJob })[0]) : null;
    const stage = (
        <figure
            data-testid={testId}
            data-scene-key={scene.key}
            data-fallen={fallen ?? undefined}
            aria-hidden="true"
            className={['ae-moment-stage', plate ? null : className].filter(Boolean).join(' ')}
        >
            <img className="ae-moment-stage-scene" src={scene.src} alt="" decoding="async" />
            {heroSrc && (
                <span className="ae-moment-stage-figure is-hero" data-figure="hero" data-figure-fallen={fallen === 'hero' || undefined}>
                    <img src={heroSrc} alt="" />
                </span>
            )}
            {rivalSrc && (
                <span className="ae-moment-stage-figure is-foe" data-figure="foe" data-figure-fallen={fallen === 'foe' || undefined}>
                    <img src={rivalSrc} alt="" style={{ transform: 'scaleX(-1)' }} />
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
    if (!plate) return stage;
    return (
        <div className={['ae-moment-stage-frame', className].filter(Boolean).join(' ')}>
            {stage}
            <div className="ae-moment-stage-plate">{plate}</div>
        </div>
    );
};

export default MomentStage;
