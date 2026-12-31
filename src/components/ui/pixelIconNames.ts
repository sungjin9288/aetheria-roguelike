import type { ClimbBlessingId } from '../../data/climbBlessings';
import type { TownMealId } from '../../data/townLife';
import type { WorldFieldActionId } from '../../utils/worldContextAction';
import type { WorldTownErrandId } from '../../utils/worldTownActions';
import type { PixelIconName } from './pixelIconMaps';

/** 무엇에 어느 픽셀 아이콘을 쓰는가(2026-12-28 고도화 설계서 L2) — 같은 것은 어느 화면에서나 같은 그림이다. */

/** 축복 — 제단 · 계승 · 진 엔딩 · 영웅 화면 */
export const BLESSING_PIXEL: Readonly<Record<ClimbBlessingId, PixelIconName>> = {
    sweep: 'wind', refill: 'bolt', double_edge: 'sword', riposte: 'pillar', first_move: 'hourglass', topple: 'shieldBroken',
    rout: 'escape', flow: 'leaf', parry: 'counterStance', brace: 'flask', three_ways: 'star', onslaught: 'slashes', momentum: 'flame', opening: 'diamondBroken',
};

/** 원정 행동 — 금빛 단추와 지도 묶음 */
export const FIELD_ACTION_PIXEL: Readonly<Record<WorldFieldActionId, PixelIconName>> = {
    altar: 'pillar', door: 'door', guardian: 'sword', grave: 'grave', scout: 'scout', ascension: 'crown', reclimb: 'again',
};

/** 마을 행동 — 금빛 단추와 지도 묶음 */
export const TOWN_ERRAND_PIXEL: Readonly<Record<WorldTownErrandId, PixelIconName>> = {
    claim: 'gift', depart: 'steps', leave: 'signpost', explore: 'book', grave: 'grave', ascension: 'crown', debrief: 'flag', meal: 'bowl', companion: 'paw', duel: 'sword',
};

/** 여관의 한 끼 */
export const MEAL_PIXEL: Readonly<Record<TownMealId, PixelIconName>> = { tea: 'cup', skewer: 'skewer', lantern: 'bowl', riceball: 'riceball', dates: 'dates', jerky: 'jerky', cloudcake: 'cloudcake', feast: 'feast' };

/** 마을 시설 — 열쇠는 조작판의 시설 단추(`control/controlButtons.ts`)와 같다 */
const TOWN_FACILITY_PIXEL: Readonly<Record<string, PixelIconName>> = {
    rest: 'moon', quests: 'scroll', market: 'flask', class: 'star', craft: 'hammer', mirror: 'crystal', crystal: 'coin', trial: 'hourglass', grave: 'grave',
};
export const getTownFacilityPixel = (key: string): PixelIconName => TOWN_FACILITY_PIXEL[key] ?? 'pillar';
