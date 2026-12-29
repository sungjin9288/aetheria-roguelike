import type { CSSProperties } from 'react';
import { MarkLayer } from './RoadNode';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FieldRoadSpur, FieldRoadSpurKind } from '../../types/fieldRoad';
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

/** 열려도 사라지지 않는 어귀 — 문틀과 굳은 용암 */
const STAYS_OPEN: readonly FieldRoadSpurKind[] = ['door', 'crust'];

/**
 * 막힌 샛길(COMPANION_LOOP_SPEC §3 · LAND_RULES_SPEC) — 막은 것과 그 너머의 보따리다. 함께 걷는 길동무가 여는 것이면 곁 노드에 서는 순간 비켜나고,
 * 웅덩이는 언다. 땅의 규칙으로 열린 것은 곧바로 열려 보인다. 말로 알리지 않는다: 장식이라 화면 낭독기는 읽지 않고, 찾은 것은 알림 줄이 말한다.
 */
const RoadSpurs = ({ spurs, visited, caches, biome, toned, positionOf }: RoadSpursProps) => spurs.map((spur, index) => {
    const { kind, nodeId, gateTile, cacheTile, open, walkOnly } = spur;
    const cleared = open && (walkOnly || visited.includes(nodeId));
    const gate = getSpurMarkLayer({ kind, open: cleared }, biome);
    const fades = cleared && !STAYS_OPEN.includes(kind);
    // 굳은 용암은 앞 샛길이 골드다(`getCrustSide`) — 건너기 전에 보인다
    const found = kind === 'crust' && index === 0 ? 'goldSack' : 'cache';
    const collapsed = kind === 'crust' && !open;
    return (
        <span key={nodeId} aria-hidden="true" data-testid="road-spur" data-spur-kind={kind} data-spur-node={nodeId} data-spur-open={cleared ? 'true' : 'false'}>
            {kind === 'rift' && <span className="ae-road-spur" style={positionOf(cacheTile)}><MarkLayer layer="twinStone" biome={biome} toned={toned} /></span>}
            {!caches.includes(nodeId) && !collapsed && <span className="ae-road-spur" style={positionOf(cacheTile)}><MarkLayer layer={found} biome={biome} toned={toned} /></span>}
            {kind === 'pool' && <span className={`ae-road-spur is-ice${cleared ? ' is-open' : ''}`} style={positionOf(gateTile)}><MarkLayer layer="poolIce" biome={biome} toned={toned} /></span>}
            {gate && <span className={`ae-road-spur is-gate is-${kind}${fades ? ' is-open' : ''}`} style={positionOf(gateTile)}><MarkLayer layer={gate} biome={biome} toned={toned} /></span>}
        </span>
    );
});

export default RoadSpurs;
