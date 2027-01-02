import type { CSSProperties } from 'react';
import { MarkLayer } from './RoadNode';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FieldRoadTorch } from '../../types/fieldRoad';

interface CaveTorchesProps {
    torches: readonly FieldRoadTorch[];
    /** 밟은 노드 — 그 곁의 횃불은 켜져 있다 */
    visited: readonly number[];
    biome: FieldBiome;
    toned: boolean;
    positionOf: (tile: number) => CSSProperties;
    /** `stand` = 어둠 아래의 횃불대와 불빛, `fire` = 어둠 위의 불(꺼진 횃불대는 불씨만 보인다) */
    layer: 'stand' | 'fire';
}

/** 굴의 횃불대(LIVING_LOOP_SPEC §2) — 켜는 단추가 없다. 그 노드를 밟으면 켜진다. 장식이라 화면 낭독기는 읽지 않는다. */
const CaveTorches = ({ torches, visited, biome, toned, positionOf, layer }: CaveTorchesProps) => torches.map(({ nodeId, tile }) => {
    const lit = visited.includes(nodeId);
    return (
        <span
            key={nodeId}
            aria-hidden="true"
            data-testid={layer === 'stand' ? 'cave-torch' : undefined}
            data-torch-node={nodeId}
            data-torch-lit={lit ? 'true' : 'false'}
            className={`ae-cave-torch is-${layer}`}
            style={positionOf(tile)}
        >
            {layer === 'stand' && lit && <span className="ae-cave-glow" />}
            {layer === 'stand' && <MarkLayer layer="torch" biome={biome} toned={toned} />}
            {layer === 'fire' && (lit ? <MarkLayer layer="torchFlame" biome={biome} /> : <span className="ae-cave-ember" />)}
        </span>
    );
});

export default CaveTorches;
