import type { CSSProperties } from 'react';
import { MarkLayer } from './RoadNode';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FieldRoadSpur } from '../../types/fieldRoad';
import { getSpurMarkLayer } from '../../utils/fieldRoadMarks';

interface RoadSpursProps {
    spurs: readonly FieldRoadSpur[];
    visited: readonly number[];
    /** 이미 찾은 곳(곁 노드 번호) */
    caches: readonly number[];
    biome: FieldBiome;
    toned: boolean;
    positionOf: (tile: number) => CSSProperties;
}

/**
 * 막힌 샛길(COMPANION_LOOP_SPEC §3) — 덤불 · 바위 · 거미줄 · 웅덩이와 그 너머의 보따리다. 함께 걷는 길동무가 여는 것이면 곁 노드에 서는 순간
 * 비켜나고, 웅덩이는 언다. 말로
 * 알리지 않는다: 장식이라 화면 낭독기는 읽지 않고, 찾은 것은 알림 줄이 말한다.
 */
const RoadSpurs = ({ spurs, visited, caches, biome, toned, positionOf }: RoadSpursProps) => spurs.map(({ kind, nodeId, gateTile, cacheTile, open }) => {
    const cleared = open && visited.includes(nodeId);
    return (
        <span key={nodeId} aria-hidden="true" data-testid="road-spur" data-spur-kind={kind} data-spur-node={nodeId} data-spur-open={cleared ? 'true' : 'false'}>
            {!caches.includes(nodeId) && <span className="ae-road-spur" style={positionOf(cacheTile)}><MarkLayer layer="cache" biome={biome} toned={toned} /></span>}
            {kind === 'pool' && <span className={`ae-road-spur is-ice${cleared ? ' is-open' : ''}`} style={positionOf(gateTile)}><MarkLayer layer="poolIce" biome={biome} toned={toned} /></span>}
            <span className={`ae-road-spur is-gate is-${kind}${cleared ? ' is-open' : ''}`} style={positionOf(gateTile)}><MarkLayer layer={getSpurMarkLayer(kind, biome)} biome={biome} toned={toned} /></span>
        </span>
    );
});

export default RoadSpurs;
