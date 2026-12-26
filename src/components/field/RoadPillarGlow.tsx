import type { FieldRoadTilemap } from '../../utils/fieldRoadScene';

interface RoadPillarGlowProps {
    tilemap: FieldRoadTilemap;
    /** 지도의 칸 수(가로 · 세로) */
    width: number;
    height: number;
}

/** 돌기둥 그림의 룬 가운데 — 받침이 칸 아래 끝에 서고 키가 칸의 1.75배다 */
const RUNE_CENTER_ROWS = 0.05;

/**
 * 2026-12-25 주제 고도화: 입구의 제국 돌기둥에서 숨 쉬는 청록 빛. 지도 그림은 캔버스에 한 번 칠하므로 빛은 그 위의 층이다 —
 * 시간대 빛 위 · 노드 아래에 있고, 밤일수록 밝다(세기는 CSS가 `data-road-time`으로 정한다). 장식이라 화면 낭독기는 읽지 않는다.
 */
const RoadPillarGlow = ({ tilemap, width, height }: RoadPillarGlowProps) => {
    const pillar = tilemap.props.find((prop) => prop.kind === 'pillar');
    if (!pillar) return null;
    return (
        <span
            aria-hidden="true"
            data-testid="field-road-pillar-glow"
            className="ae-road-pillar-glow"
            style={{
                left: `${((pillar.col + 0.5) / width) * 100}%`,
                top: `${((pillar.row + RUNE_CENTER_ROWS) / height) * 100}%`,
            }}
        />
    );
};

export default RoadPillarGlow;
