import type { CSSProperties } from 'react';
import { SheetFigure } from './RoadHero';
import { MarkLayer } from './RoadNode';
import { EVENT_PEOPLE, EVENT_PROPS, type EventActorId } from '../../data/eventActors';
import type { FieldBiome } from '../../systems/fieldBiome';
import type { FieldRoadMarkLayer } from '../../utils/fieldRoadMarks';
import { getSpriteSheet } from '../../utils/spriteArt';
import type { WorldEventActor } from '../../utils/worldEvent';

const MARK_LAYERS: Readonly<Record<'campfire' | 'stone', readonly FieldRoadMarkLayer[]>> = { campfire: ['campfire', 'flame'], stone: ['event'] };

/** 사람은 숨을 쉬고 물건은 가만히 있다 */
const EventFigure = ({ actor }: { actor: EventActorId }) => {
    const person = EVENT_PEOPLE.findIndex((id) => id === actor);
    const isPerson = person >= 0;
    return (
        <span className={`ae-road-hero is-facing-down ae-road-actor-figure ${isPerson ? '' : 'is-prop'}`.trim()}>
            <span className="ae-road-hero-shadow" />
            <SheetFigure sheet={isPerson ? getSpriteSheet('actor', 'people') : getSpriteSheet('prop', 'objects')} cell={isPerson ? person : EVENT_PROPS.findIndex((id) => id === actor)} />
        </span>
    );
};

interface RoadEventActorProps {
    actor: WorldEventActor;
    biome: FieldBiome;
    /** 바로 앞길을 막아섰는가 — 주인공의 머리에 가리지 않게 조금 물러선다 */
    ahead?: boolean;
    /** 그 앞에서 기도하는 동안 — 은은히 밝아졌다가 사라진다 */
    prayed?: boolean;
    style: CSSProperties;
}

/** 사건의 배우 — 주인공 옆 칸에 나타난다. 무엇인지는 말풍선이 말하므로 그림은 장식이다. */
const RoadEventActor = ({ actor, biome, ahead = false, prayed = false, style }: RoadEventActorProps) => (
    <span aria-hidden="true" data-testid="world-event-actor" data-actor={actor} className={`ae-road-actor ${ahead ? 'is-ahead' : ''}${prayed ? ' is-prayed' : ''}`.trim()} style={style}>
        {actor === 'campfire' || actor === 'stone'
            ? MARK_LAYERS[actor].map((layer) => <MarkLayer key={layer} layer={layer} biome={biome} />)
            : <EventFigure actor={actor} />}
    </span>
);

export default RoadEventActor;
