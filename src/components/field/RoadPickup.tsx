import type { CSSProperties } from 'react';
import { Coins, Sparkles } from 'lucide-react';
import ItemIcon from '../icons/ItemIcon';
import { MSG } from '../../data/messages';
import type { WorldPickupMoment } from '../../hooks/useWorldPickup';

// 땅에 흩어지는 자리(px) — 몬스터 · 상자가 있던 앞쪽에서 좌우로 튄다
const SCATTER_PX = [-22, 20, -6, 30] as const;

/**
 * 지도에서 줍기 — 골드 · 전리품이 주인공 앞에 떨어졌다가 빨려 들고, 얻은 것이 머리 위로 한 줄씩 오른다(2026-12, ONE_WORLD_PLAN §4.4).
 * 주인공의 칸 안에 그려 걷는 동안에도 따라온다. 낭독은 넓은 지도 화면의 알림 줄(`WorldShell`)이 맡는다.
 */
const RoadPickup = ({ moment }: { moment: WorldPickupMoment }) => {
    const { exp, gold, loot, restCount, serial } = moment;
    const lines = [
        ...(exp > 0 ? [{ key: 'exp', tone: 'is-exp', icon: <Sparkles size={12} />, text: MSG.POST_COMBAT_EXP(exp) }] : []),
        ...(gold > 0 ? [{ key: 'gold', tone: 'is-gold', icon: <Coins size={12} />, text: MSG.POST_COMBAT_GOLD(gold) }] : []),
        ...loot.map(({ label, item }) => ({ key: label, tone: '', icon: item ? <ItemIcon item={item} size={18} /> : null, text: label })),
        ...(restCount > 0 ? [{ key: 'rest', tone: '', icon: null, text: MSG.WORLD_PICKUP_REST(restCount) }] : []),
    ];
    const drops = [...(gold > 0 ? [<Coins key="gold" size={14} />] : []), ...loot.flatMap(({ label, item }) => (item ? [<ItemIcon key={label} item={item} size={18} />] : []))];
    return (
        <span key={serial} aria-hidden="true" data-testid="world-pickup" data-pickup-kind={moment.kind} className="ae-road-pickup">
            {drops.map((drop, index) => (
                <span key={drop.key} className="ae-road-pickup-drop" style={{ '--ae-drop-x': `${SCATTER_PX[index % SCATTER_PX.length]}px`, '--ae-pickup-order': index } as CSSProperties}>{drop}</span>
            ))}
            <span data-testid="world-pickup-lines" className="ae-road-pickup-lines font-readable tabular-nums">
                {lines.map(({ key, tone, icon, text }, index) => (
                    <span key={key} className={`ae-road-pickup-line ${tone}`.trim()} style={{ '--ae-pickup-order': index } as CSSProperties}>{icon}{text}</span>
                ))}
            </span>
        </span>
    );
};

export default RoadPickup;
