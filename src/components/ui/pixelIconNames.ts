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

/** 마을 시설 — 조작판의 시설 단추(`control/controlButtons.ts`)도 이 표를 읽는다 */
const TOWN_FACILITY_PIXEL: Readonly<Record<string, PixelIconName>> = {
    rest: 'moon', quests: 'scroll', market: 'flask', class: 'star', craft: 'hammer', mirror: 'crystal', crystal: 'gem', trial: 'hourglass', grave: 'grave',
};
export const getTownFacilityPixel = (key: string): PixelIconName => TOWN_FACILITY_PIXEL[key] ?? 'pillar';

/** 마을에서 다음에 할 일 — 원정 준비의 주 단추와 원정 정리의 주 단추가 같은 표를 읽는다 */
const TOWN_NEXT_PIXEL: Readonly<Record<string, PixelIconName>> = {
    claim_quest: 'gift', explore: 'steps', open_class: 'star', open_inventory: 'bag', open_equipment: 'shield', open_shop: 'flask', open_crafting: 'hammer', open_move: 'signpost', open_quest_board: 'scroll', rest: 'moon',
};
export const getTownNextPixel = (kind: string): PixelIconName => TOWN_NEXT_PIXEL[kind] ?? 'signpost';
