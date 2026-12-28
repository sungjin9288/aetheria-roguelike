import { useMemo, useState } from 'react';
import { Coins, Gem, MapPin } from 'lucide-react';
import ItemIcon from '../icons/ItemIcon';
import RelicIcon from '../icons/RelicIcon';
import Gauge from '../ui/Gauge';
import PixelIcon from '../ui/PixelIcon';
import { RARITY_CLASSES } from '../../data/constants';
import { MSG } from '../../data/messages';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName } from '../../utils/challengeRules';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
import { getHeroOrbit, type HeroOrbit } from '../../utils/heroOrbit';
import { getRegionSceneArt } from '../../utils/sceneArt';
import { getStillSrc } from '../../utils/spriteArt';
import type { EquipSlots, FullStats, Player } from '../../types/index.js';

interface HeroStageProps {
    player: Player;
    stats?: FullStats | null;
    /** 장비 칸을 누르면 장비로 간다 */
    onOpenEquipment: () => void;
}

const SLOTS: ReadonlyArray<{ key: keyof EquipSlots; label: string }> = [
    { key: 'weapon', label: MSG.HERO_SLOT_WEAPON },
    { key: 'armor', label: MSG.HERO_SLOT_ARMOR },
    { key: 'offhand', label: MSG.HERO_SLOT_OFFHAND },
];

const EquipColumn = ({ equip, onOpen }: { equip: Player['equip']; onOpen: () => void }) => (
    <div role="group" aria-label={MSG.HERO_ORBIT_EQUIP_ARIA} className="ae-hero-orbit">
        {SLOTS.map(({ key, label }) => {
            const item = equip?.[key] ?? null;
            return (
                <button
                    key={key}
                    type="button"
                    data-testid={`hero-slot-${key}`}
                    aria-label={MSG.HERO_SLOT_ARIA(label, item?.name ?? null)}
                    title={item?.name ?? label}
                    onClick={onOpen}
                    className="ae-hero-slot ae-stone-socket"
                >
                    {item ? <ItemIcon item={item} size={32} showBorder={false} /> : <span aria-hidden="true" className="ae-hero-slot-empty" />}
                </button>
            );
        })}
    </div>
);

interface OrbitProps { orbit: HeroOrbit; viewing: string | null; onView: (key: string) => void }

const BlessingColumn = ({ orbit, viewing, onView }: OrbitProps) => (orbit.blessings.length === 0 ? null : (
    <div role="group" aria-label={MSG.HERO_ORBIT_BLESSING_ARIA} data-testid="hero-orbit-blessings" className="ae-hero-orbit">
        {orbit.blessings.map(({ id, name, icon }) => (
            <button
                key={id}
                type="button"
                data-testid={`hero-blessing-${id}`}
                aria-label={name}
                aria-pressed={viewing === id}
                onClick={() => onView(id)}
                className="ae-hero-slot ae-stone-tablet is-lit text-ae-ether-hi"
            >
                <PixelIcon name={icon} scale={2} />
            </button>
        ))}
    </div>
));

const RelicColumns = ({ orbit, viewing, onView }: OrbitProps) => (
    <div role="group" aria-label={MSG.HERO_ORBIT_RELIC_ARIA(orbit.relics.length, orbit.capacity)} data-testid="hero-orbit-relics" className="ae-hero-orbit is-relics">
        {orbit.relics.map(({ key, relic, name }) => (
            <button
                key={key}
                type="button"
                data-testid="hero-relic"
                aria-label={name}
                aria-pressed={viewing === key}
                onClick={() => onView(key)}
                className="ae-hero-slot ae-stone-socket"
            >
                <RelicIcon relic={relic} size={36} />
            </button>
        ))}
        {Array.from({ length: orbit.emptySlots }, (_, index) => (
            <span key={index} aria-hidden="true" className="ae-hero-slot ae-stone-socket"><span className="ae-hero-slot-empty" /></span>
        ))}
    </div>
);

/** 고른 칸이 하는 일 — 무대 아래의 돌판 한 장. 다시 누르면 닫힌다. */
const OrbitPlate = ({ orbit, viewing }: Pick<OrbitProps, 'orbit' | 'viewing'>) => {
    const blessing = orbit.blessings.find(({ id }) => id === viewing);
    const held = orbit.relics.find(({ key }) => key === viewing);
    const shown = blessing ?? held;
    if (!shown) return null;
    return (
        <div role="status" data-testid="hero-orbit-plate" className="ae-hero-plate ae-stone-slab font-readable">
            <p className="flex flex-wrap items-baseline gap-x-2 text-[14px] font-bold leading-tight">
                <strong className={blessing ? 'text-ae-ether-hi' : RARITY_CLASSES[held?.relic.rarity ?? ''] || 'text-ae-ink'}>{shown.name}</strong>
                {blessing && <span className="text-[12px] font-semibold text-ae-ink-2">{MSG.HERO_ORBIT_BLESSING_TAG}</span>}
                {held?.relic.borrowed && <span className="text-[12px] font-semibold text-ae-ink-2">{MSG.CHAOS_HEART_BORROWED_TAG}</span>}
            </p>
            <p className="mt-1 text-[13px] leading-snug text-ae-ink">{shown.desc}</p>
            {held && held.combos.length > 0 && <p className="mt-1 text-[12px] font-semibold leading-snug text-ae-gold-text">{MSG.HERO_ORBIT_COMBO(held.combos)}</p>}
        </div>
    );
};

const StageTitle = ({ player, place }: { player: Player; place: string | undefined }) => (
    <div className="ae-hero-stage-title">
        <p className="flex flex-wrap items-baseline gap-x-2 pr-14 leading-tight">
            <strong className="font-display text-[17px] font-bold text-ae-ink">{player.name}</strong>
            <span className="font-readable text-[12px] font-semibold text-ae-ink-2">{player.job}</span>
            <span className="font-readable text-[12px] font-semibold tabular-nums text-ae-exp">{MSG.SHELL_LEVEL(player.level ?? 1)}</span>
        </p>
        <p className="ae-hero-stage-where mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pr-14 font-readable text-[12px] font-semibold leading-tight">
            <span className="inline-flex items-center gap-1 text-ae-ink"><MapPin size={12} aria-hidden="true" className="ae-world-pin" />{place}</span>
            <span className="inline-flex items-center gap-1 tabular-nums text-ae-gold-text"><Coins size={12} aria-hidden="true" />{player.gold || 0}<span className="sr-only">{MSG.SHELL_GOLD_UNIT}</span></span>
            {(player.premiumCurrency || 0) > 0 && (
                <span className="inline-flex items-center gap-1 tabular-nums text-ae-ether-hi"><Gem size={12} aria-hidden="true" />{player.premiumCurrency}<span className="sr-only">{MSG.HERO_CRYSTAL_UNIT}</span></span>
            )}
        </p>
    </div>
);

const StageVitals = ({ player, stats }: Pick<HeroStageProps, 'player' | 'stats'>) => {
    const vitals = [
        { kind: 'life', label: MSG.SHELL_LIFE, value: Math.max(0, player.hp || 0), max: Math.max(1, stats?.maxHp || player.maxHp || 1) },
        { kind: 'will', label: MSG.SHELL_WILL, value: Math.max(0, player.mp || 0), max: Math.max(1, stats?.maxMp || player.maxMp || 1) },
        { kind: 'exp', label: MSG.WORLD_EXP, value: Math.max(0, player.exp || 0), max: Math.max(1, player.nextExp || 1) },
    ] as const;
    return (
        <div className="ae-hero-stage-vitals">
            {vitals.map(({ kind, label, value, max }) => (
                <div key={kind} className="min-w-0">
                    <p aria-hidden="true" className="flex justify-between gap-1 font-readable text-[11px] font-semibold leading-4">
                        <span className="text-ae-ink-2">{label}</span>
                        <span className="tabular-nums text-ae-ink">{value}/{max}</span>
                    </p>
                    <Gauge kind={kind} value={value} max={max} label={label} className="ae-stone-gauge" />
                </div>
            ))}
        </div>
    );
};

/**
 * 영웅 화면의 무대(ONE_WORLD_PLAN §4.7 · GAME_OVERHAUL_PLAN §5 L5) — 지금 있는 곳에 주인공이 가운데 서 있고, 왼쪽에 끼운 장비와 이번 등반의 축복, 오른쪽에 유물이
 * 돌 칸에 놓인다. 칸을 누르면 하는 일이 무대 아래 돌판에 뜬다. 장비를 바꾸면 그 자리에서 몸이 반응한다(그림을 바꿔 끼워 CSS 움직임이 다시 돈다).
 * 길 잃은 여행이면 지역 이름과 함께 배경 그림도 가린다.
 */
const HeroStage = ({ player, stats, onOpenEquipment }: HeroStageProps) => {
    const [viewing, setViewing] = useState<string | null>(null);
    const heroSrc = useMemo(() => {
        const src = getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0];
        return src ? getStillSrc('hero', src) : null;
    }, [player]);
    const orbit = useMemo(() => getHeroOrbit(player), [player]);
    const place = getVisibleLocationName(player, player.loc);
    const scene = getRegionSceneArt(place);
    const equipped = SLOTS.map(({ key }) => player.equip?.[key]?.name ?? '').join('|');
    const view = (key: string) => setViewing((now) => (now === key ? null : key));

    return (
        <>
            <section data-testid="hero-stage" aria-label={MSG.A11Y_PLAYER_STATUS_HEADING} className="ae-hero-stage">
                {scene && <img src={scene.src} alt="" aria-hidden="true" decoding="async" className="ae-hero-stage-scene" />}
                <StageTitle player={player} place={place} />
                <div className="ae-hero-stage-row">
                    <EquipColumn equip={player.equip} onOpen={onOpenEquipment} />
                    <BlessingColumn orbit={orbit} viewing={viewing} onView={view} />
                    <span aria-hidden="true" className="ae-hero-stage-ground">
                        {heroSrc && <img key={equipped} src={heroSrc} alt="" draggable={false} data-testid="hero-stage-figure" className="ae-hero-stage-figure" />}
                    </span>
                    <RelicColumns orbit={orbit} viewing={viewing} onView={view} />
                </div>
                <StageVitals player={player} stats={stats} />
            </section>
            <OrbitPlate orbit={orbit} viewing={viewing} />
        </>
    );
};

export default HeroStage;
