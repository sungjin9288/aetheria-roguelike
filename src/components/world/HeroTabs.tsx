import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import PixelIcon from '../ui/PixelIcon';
import type { PixelIconName } from '../ui/pixelIconMaps';
import { MSG } from '../../data/messages';
import { HERO_GROUPS, getHeroGroup, type HeroGroupId } from '../../utils/heroScreen';

export interface HeroTabItem {
    readonly id: string;
    readonly icon: LucideIcon;
    readonly label: string;
}

interface HeroTabsProps {
    /** 지금 쓸 수 있는 탭 — 순서 · 이름은 모험 기록의 것이다 */
    items: readonly HeroTabItem[];
    current: string;
    onSelect: (tab: string) => void;
    /** 받을 보상이 있는 묶음 */
    claimable: boolean;
}

const GROUP_ICONS: Readonly<Record<HeroGroupId, PixelIconName>> = { gear: 'chest', growth: 'book', quest: 'scroll', codex: 'eye', record: 'notes' };

/** 영웅 화면의 탭 — 다섯 묶음이 늘 한 줄에 다 보이고, 묶음 안의 갈래는 그 아래 한 줄이다. 다른 묶음에 다녀오면 그 묶음에서 마지막에 본 갈래로 돌아간다. */
const HeroTabs = ({ items, current, onSelect, claimable }: HeroTabsProps) => {
    const group = getHeroGroup(current);
    const [last, setLast] = useState<Partial<Record<HeroGroupId, string>>>({});
    const groups = HERO_GROUPS
        .map(({ id, tabs }) => ({ id, tabs: tabs.map((tab) => items.find((item) => item.id === tab)).filter((item): item is HeroTabItem => item !== undefined) }))
        .filter(({ tabs }) => tabs.length > 0);
    const inner = groups.find(({ id }) => id === group)?.tabs ?? [];
    // 떠날 때 보던 갈래를 적는다 — 무대의 장비 칸 · 지도의 묘비처럼 이 탭 밖에서 연 갈래도 기억한다
    const openGroup = (id: HeroGroupId, first: string) => {
        if (id === group) return;
        if (group) setLast((prev) => ({ ...prev, [group]: current }));
        onSelect(last[id] ?? first);
    };

    return (
        <nav data-testid="hero-tabs" aria-label={MSG.ARCHIVE_TAB_LIST_ARIA} className="shrink-0">
            <div className="ae-hero-groups">
                {groups.map(({ id, tabs }) => {
                    const active = id === group;
                    return (
                        <button
                            key={id}
                            type="button"
                            data-testid={`hero-group-${id}`}
                            data-active={active ? 'true' : 'false'}
                            aria-current={active ? 'true' : undefined}
                            onClick={() => openGroup(id, tabs[0]!.id)}
                            className="ae-hero-group font-readable text-[11px] font-semibold"
                        >
                            <PixelIcon name={GROUP_ICONS[id]} />
                            <span className="whitespace-nowrap">{MSG.HERO_GROUP_LABELS[id]}</span>
                            {id === 'quest' && claimable && <span data-testid="hero-group-claimable" className="ae-hero-group-dot"><span className="sr-only">{MSG.HERO_CLAIMABLE}</span></span>}
                        </button>
                    );
                })}
            </div>
            {inner.length > 1 && (
                <div className="ae-hero-inner">
                    {inner.map(({ id, label }) => (
                        <button
                            key={id}
                            type="button"
                            data-testid={`archive-tab-${id}`}
                            data-active={id === current ? 'true' : 'false'}
                            aria-current={id === current ? 'page' : undefined}
                            onClick={() => onSelect(id)}
                            className={`ae-hero-inner-tab ae-stone-tablet font-readable text-[13px] font-semibold ${id === current ? 'is-lit' : ''}`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            )}
        </nav>
    );
};

export default HeroTabs;
