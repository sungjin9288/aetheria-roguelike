import type { FieldRoadTilemap } from '../../utils/fieldRoadScene';

interface RoadPillarGlowProps {
    tilemap: FieldRoadTilemap;
    /** 지도의 칸 수(가로 · 세로) */
    width: number;
    height: number;
    /** 꼭대기 마당의 돌문이 열려 있는가 — 열린 문에서도 빛이 샌다(넓은 지도 화면) */
    doorOpen?: boolean;
}

/** 돌기둥 그림의 룬 가운데 — 받침이 칸 아래 끝에 서고 키가 칸의 1.75배다 */
const RUNE_CENTER_ROWS = 0.05;
/** 돌문의 빈 가운데 — 받침이 칸 아래 끝이고 그림이 위로 솟는다 */
const DOOR_CENTER_ROWS = 0.35;

/**
 * 2026-12-25 주제 고도화: 입구의 제국 돌기둥에서 숨 쉬는 청록 빛. 지도 그림은 캔버스에 한 번 칠하므로 빛은 그 위의 층이다 —
 * 시간대 빛 위 · 노드 아래에 있고, 밤일수록 밝다(세기는 CSS가 `data-road-time`으로 정한다). 장식이라 화면 낭독기는 읽지 않는다.
 */
const RoadPillarGlow = ({ tilemap, width, height, doorOpen = false }: RoadPillarGlowProps) => {
    const pillar = tilemap.props.find((prop) => prop.kind === 'pillar');
    const door = doorOpen ? tilemap.props.find((prop) => prop.kind === 'gate') : undefined;
    const at = (col: number, row: number) => ({ left: `${((col + 0.5) / width) * 100}%`, top: `${(row / height) * 100}%` });
    return (
        <>
            {pillar && <span aria-hidden="true" data-testid="field-road-pillar-glow" className="ae-road-pillar-glow" style={at(pillar.col, pillar.row + RUNE_CENTER_ROWS)} />}
            {door && <span aria-hidden="true" data-testid="field-road-door-glow" className="ae-road-pillar-glow is-door" style={at(door.col, door.row + DOOR_CENTER_ROWS)} />}
        </>
    );
};

export default RoadPillarGlow;
