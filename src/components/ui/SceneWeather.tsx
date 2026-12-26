import type { FieldRoadWeather } from '../../data/fieldRoadAtmosphere';

/**
 * 2026-12-25 큰 그림 위의 날씨(장식) — 마을 · 사건 · 사망 · 계승 화면의 그림에 길 지도와 같은 층(`.ae-road-weather`)을 얹는다.
 * 어떤 날씨인지는 `utils/visibleSky`가 정한다 — 여기서 고르지 않는다. 맑으면 그리지 않는다. 그림이 있는 칸(position: relative) 안에 둔다.
 */
const SceneWeather = ({ weather }: { weather: FieldRoadWeather | null | undefined }) => (
    !weather || weather === 'clear' ? null : (
        <div aria-hidden="true" data-testid="scene-weather" className="ae-road-map ae-scene-weather" data-road-weather={weather}>
            <div className="ae-road-weather" />
        </div>
    )
);

export default SceneWeather;
