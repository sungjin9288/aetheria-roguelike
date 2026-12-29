import type { CSSProperties } from 'react';
import { getIceLayer } from '../../utils/fieldRoadLandSprites';
import { MarkLayer } from './RoadNode';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FieldRoadLand } from '../../types/fieldRoad';

interface RoadLandProps {
    land: FieldRoadLand;
    biome: FieldBiome;
    toned: boolean;
    /** 지도의 가로 칸 수 */
    width: number;
    positionOf: (tile: number) => CSSProperties;
}

/** 땅의 규칙이 길가에 놓은 것(LAND_RULES_SPEC) — 빙판과 바위, 물레, 짝 돌기둥. 장식이라 화면 낭독기는 읽지 않고, 일어난 일은 알림 줄이 말한다 */
const RoadLand = ({ land, biome, toned, width, positionOf }: RoadLandProps) => {
    // 바위 밑도 얼음이다 — 판이 한 덩어리로 보인다
    const icy = new Set([...land.slick, ...land.rocks]);
    return (
        <span aria-hidden="true" data-testid="road-land" data-land-rule={land.rule} data-land-turned={land.turned ? 'true' : 'false'}>
            {[...icy].map((tile) => <span key={tile} className="ae-road-spur" style={positionOf(tile)}><MarkLayer layer={getIceLayer(tile, width, icy)} biome={biome} toned={toned} /></span>)}
            {land.rocks.map((tile) => <span key={tile} className="ae-road-spur" style={positionOf(tile)}><MarkLayer layer="boulder" biome={biome} toned={toned} /></span>)}
            {land.device && (
                <span className={`ae-road-spur is-device${land.turned ? ' is-turned' : ''}`} style={positionOf(land.device.tile)}>
                    <MarkLayer layer={land.rule === 'flood' ? 'wheel' : 'twinStone'} biome={biome} toned={toned} />
                </span>
            )}
        </span>
    );
};

export default RoadLand;
