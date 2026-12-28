import { CLIMB_BLESSINGS, type ClimbBlessingId } from '../data/climbBlessings';
import { getActiveRelicSynergies } from '../data/relics';
import { getClimbBlessings } from '../systems/climbBlessing';
import { getPrestigeUnlocks } from '../systems/prestigeUnlocks';
import type { PixelIconName } from '../components/ui/pixelIconMaps';
import type { Player, Relic } from '../types/index.js';
import { formatRelicText, getRelicDisplayName } from './relicPresentation';

/**
 * 영웅 화면에서 주인공의 몸 둘레에 놓이는 것(2026-12-28, GAME_OVERHAUL_PLAN §5 L5) — 가진 유물과 이번 등반의 축복. 무엇을 들고 있고 그것이 무엇을 하는지만
 * 말한다(권하지 않는다). 판정은 모두 정본을 읽는다: 축복 `systems/climbBlessing`, 조합 `getActiveRelicSynergies`, 칸 수 `getPrestigeUnlocks`.
 */
export interface HeroBlessing { id: ClimbBlessingId; name: string; desc: string; icon: PixelIconName }
export interface HeroRelic { key: string; relic: Relic; name: string; desc: string; combos: readonly string[] }
export interface HeroOrbit {
    blessings: readonly HeroBlessing[];
    relics: readonly HeroRelic[];
    /** 아직 빈 유물 칸 */
    emptySlots: number;
    capacity: number;
}

const BLESSING_ICONS: Readonly<Record<ClimbBlessingId, PixelIconName>> = {
    sweep: 'wind', refill: 'bolt', double_edge: 'sword', riposte: 'pillar', first_move: 'hourglass', topple: 'shieldBroken',
};

export const getHeroOrbit = (player: Player): HeroOrbit => {
    const relics = player.relics ?? [];
    const active = getActiveRelicSynergies(relics);
    const { maxRelics: capacity } = getPrestigeUnlocks(player.meta?.prestigeRank);
    return {
        blessings: getClimbBlessings(player).map((id) => ({ id, ...CLIMB_BLESSINGS[id], icon: BLESSING_ICONS[id] })),
        relics: relics.map((relic, index) => ({
            key: relic.id || `${relic.name}-${index}`,
            relic,
            name: getRelicDisplayName(relic.name),
            desc: formatRelicText(relic.desc),
            combos: active.filter((synergy) => synergy.requires.includes(relic.name ?? '')).map(({ label }) => label),
        })),
        emptySlots: Math.max(0, capacity - relics.length),
        capacity,
    };
};
