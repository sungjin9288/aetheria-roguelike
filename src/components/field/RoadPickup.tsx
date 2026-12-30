import type { CSSProperties } from 'react';
import ItemIcon from '../icons/ItemIcon';
import PixelIcon from '../ui/PixelIcon';
import { MSG } from '../../data/messages';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';

// 땅에 흩어지는 자리(px) — 몬스터 · 상자가 있던 앞쪽에서 좌우로 튄다
const SCATTER_PX = [-22, 20, -6, 30] as const;
// 기도하는 동안 땅에서 떠오르는 빛 알갱이의 자리(px) — 몸을 가리지 않게 양옆이다
const MOTES_PX = [-26, 24, -19, 17, -30, 30] as const;

/**
 * 지도에서 줍기 — 골드 · 전리품이 주인공 앞에 떨어졌다가 빨려 들고, 얻은 것이 머리 위로 한 줄씩 오른다(2026-12, ONE_WORLD_PLAN §4.4).
 * 주인공의 칸 안에 그려 걷는 동안에도 따라온다. 낭독은 넓은 지도 화면의 알림 줄(`WorldShell`)이 맡는다.
 */
const RoadPickup = ({ moment }: { moment: WorldPickupMoment }) => {
    const { exp, gold, expSize, goldSize, loot, restCount, serial } = moment;
    const lines = [
        ...(exp > 0 ? [{ key: 'exp', tone: 'is-exp', size: expSize, icon: <PixelIcon name="starSmall" />, text: MSG.POST_COMBAT_EXP(exp) }] : []),
        ...(gold > 0 ? [{ key: 'gold', tone: 'is-gold', size: goldSize, icon: <PixelIcon name="coinSmall" />, text: MSG.POST_COMBAT_GOLD(gold) }] : []),
        ...loot.map(({ label, item }) => ({ key: label, tone: '', size: undefined, icon: item ? <ItemIcon item={item} size={18} /> : null, text: label })),
        ...(restCount > 0 ? [{ key: 'rest', tone: '', size: undefined, icon: null, text: MSG.WORLD_PICKUP_REST(restCount) }] : []),
    ];
    const drops = [...(gold > 0 ? [<PixelIcon key="gold" name="coin" />] : []), ...loot.flatMap(({ label, item }) => (item ? [<ItemIcon key={label} item={item} size={18} />] : []))];
    return (
        <span key={serial} aria-hidden="true" data-testid="world-pickup" data-pickup-kind={moment.kind} className="ae-road-pickup">
            {moment.kind === 'prayer' && MOTES_PX.map((x, order) => <i key={x} className="ae-road-prayer-mote" style={{ '--ae-mote-x': `${x}px`, '--ae-mote': order } as CSSProperties} />)}
            {drops.map((drop, index) => (
                <span key={drop.key} className="ae-road-pickup-drop" style={{ '--ae-drop-x': `${SCATTER_PX[index % SCATTER_PX.length]}px`, '--ae-pickup-order': index } as CSSProperties}>{drop}</span>
            ))}
            <span data-testid="world-pickup-lines" className="ae-road-pickup-lines font-readable tabular-nums">
                {lines.map(({ key, tone, size, icon, text }, index) => (
                    <span key={key} data-gain-size={size} className={`ae-road-pickup-line ${tone}`.trim()} style={{ '--ae-pickup-order': index } as CSSProperties}>{icon}{text}</span>
                ))}
            </span>
        </span>
    );
};

export default RoadPickup;
