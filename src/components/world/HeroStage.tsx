import { useMemo } from 'react';
import { Coins, Gem, MapPin } from 'lucide-react';
import ItemIcon from '../icons/ItemIcon';
import Gauge from '../ui/Gauge';
import { MSG } from '../../data/messages';
import { getAvatarSpriteCandidates } from '../../utils/avatarSpriteCandidates';
import { getVisibleLocationName } from '../../utils/challengeRules';
import { deriveCharacterAppearance } from '../../utils/characterAppearance';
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

/**
 * 영웅 화면의 무대(ONE_WORLD_PLAN §4.7) — 지금 있는 곳에 주인공이 서 있고, 옆에 끼운 장비 · 아래에 생명 · 기력 · 경험이 있다. 장비를 바꾸면 그 자리에서
 * 몸이 반응한다(그림을 바꿔 끼워 CSS 움직임이 다시 돈다). 길 잃은 여행이면 지역 이름과 함께 배경 그림도 가린다.
 */
const HeroStage = ({ player, stats, onOpenEquipment }: HeroStageProps) => {
    const heroSrc = useMemo(() => {
        const src = getAvatarSpriteCandidates(deriveCharacterAppearance(player))[0];
        return src ? getStillSrc('hero', src) : null;
    }, [player]);
    const place = getVisibleLocationName(player, player.loc);
    const scene = getRegionSceneArt(place);
    const equipped = SLOTS.map(({ key }) => player.equip?.[key]?.name ?? '').join('|');
    const vitals = [
        { kind: 'life', label: MSG.SHELL_LIFE, value: Math.max(0, player.hp || 0), max: Math.max(1, stats?.maxHp || player.maxHp || 1) },
        { kind: 'will', label: MSG.SHELL_WILL, value: Math.max(0, player.mp || 0), max: Math.max(1, stats?.maxMp || player.maxMp || 1) },
        { kind: 'exp', label: MSG.WORLD_EXP, value: Math.max(0, player.exp || 0), max: Math.max(1, player.nextExp || 1) },
    ] as const;

    return (
        <section data-testid="hero-stage" aria-label={MSG.A11Y_PLAYER_STATUS_HEADING} className="ae-hero-stage">
            {scene && <img src={scene.src} alt="" aria-hidden="true" decoding="async" className="ae-hero-stage-scene" />}
            <div className="ae-hero-stage-row">
                <span aria-hidden="true" className="ae-hero-stage-ground">
                    {heroSrc && <img key={equipped} src={heroSrc} alt="" draggable={false} data-testid="hero-stage-figure" className="ae-hero-stage-figure" />}
                </span>
                <div className="min-w-0 flex-1 self-center">
                    <p className="flex flex-wrap items-baseline gap-x-2 pr-14 leading-tight">
                        <strong className="font-display text-[17px] font-bold text-ae-ink">{player.name}</strong>
                        <span className="font-readable text-[12px] font-semibold text-ae-ink-2">{player.job}</span>
                        <span className="font-readable text-[12px] font-semibold tabular-nums text-ae-exp">{MSG.SHELL_LEVEL(player.level ?? 1)}</span>
                    </p>
                    <p className="ae-hero-stage-where mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-readable text-[12px] font-semibold leading-tight">
                        <span className="inline-flex items-center gap-1 text-ae-ink"><MapPin size={12} aria-hidden="true" className="ae-world-pin" />{place}</span>
                        <span className="inline-flex items-center gap-1 tabular-nums text-ae-gold-text"><Coins size={12} aria-hidden="true" />{player.gold || 0}<span className="sr-only">{MSG.SHELL_GOLD_UNIT}</span></span>
                        {(player.premiumCurrency || 0) > 0 && (
                            <span className="inline-flex items-center gap-1 tabular-nums text-ae-ether-hi"><Gem size={12} aria-hidden="true" />{player.premiumCurrency}<span className="sr-only">{MSG.HERO_CRYSTAL_UNIT}</span></span>
                        )}
                    </p>
                    <div className="mt-2 flex gap-2">
                        {SLOTS.map(({ key, label }) => {
                            const item = player.equip?.[key] ?? null;
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    data-testid={`hero-slot-${key}`}
                                    aria-label={MSG.HERO_SLOT_ARIA(label, item?.name ?? null)}
                                    title={item?.name ?? label}
                                    onClick={onOpenEquipment}
                                    className="ae-hero-slot"
                                >
                                    {item ? <ItemIcon item={item} size={32} showBorder={false} /> : <span aria-hidden="true" className="ae-hero-slot-empty" />}
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
            <div className="ae-hero-stage-vitals">
                {vitals.map(({ kind, label, value, max }) => (
                    <div key={kind} className="min-w-0">
                        <p aria-hidden="true" className="flex justify-between gap-1 font-readable text-[11px] font-semibold leading-4">
                            <span className="text-ae-ink-2">{label}</span>
                            <span className="tabular-nums text-ae-ink">{value}/{max}</span>
                        </p>
                        <Gauge kind={kind} value={value} max={max} label={label} />
                    </div>
                ))}
            </div>
        </section>
    );
};

export default HeroStage;
