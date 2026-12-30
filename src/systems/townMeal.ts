import { DB } from '../data/db.js';
import { TOWN_GUEST_IDS, TOWN_MEALS, TOWN_MEAL_IDS, type TownGuestId, type TownMealId } from '../data/townLife.js';
import type { Monster, Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { isFieldRoadEnabled, isForestSliceEnabled } from '../utils/playerSettings.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { getFieldBiome } from './fieldBiome.js';
import { isFieldMimicRegion } from './fieldMimicRegion.js';
import { isForestSliceActive } from './sliceRegion.js';

/**
 * 여관의 한 끼(2026-12-29, LIVING_LOOP_SPEC §3) — 고른 한 끼는 `player.meal`(런 범위) 하나다. 듣는 지도를 처음 걷는 순간 그 지도의 순번이 적히고
 * (`bindMeal`), 다음 지도에서는 끝난 것이다. 걷지 않고 지나온 지역과 듣지 않는 지역에서는 줄지 않는다 — 마을에서 굴까지 여러 지역을 지난다.
 * 난수를 쓰지 않는다. 축복이 아니다: 제단에 나오지 않고 영웅 화면의 축복 수에 세지 않는다.
 */

type MealPlayer = Partial<Pick<Player, 'meal' | 'fieldMap' | 'loc' | 'settings' | 'trialRun' | 'challengeModifiers' | 'townGuests'>> | null | undefined;

export const isTownMealId = (value: unknown): value is TownMealId => typeof value === 'string' && (TOWN_MEAL_IDS as readonly string[]).includes(value);

/** 데려온 사람 — 모르는 값 · 겹친 값은 뺀다 */
export const getTownGuests = (player: MealPlayer): TownGuestId[] => TOWN_GUEST_IDS.filter((id) => Array.isArray(player?.townGuests) && player.townGuests.includes(id));

/** 샛길은 길 지도에만 있다 — 길 지도를 끈 플레이어에게 주먹밥은 들을 곳이 없다 */
const isWithinSettings = (player: NonNullable<MealPlayer>, id: TownMealId): boolean => id !== 'riceball' || isFieldRoadEnabled(player);

const isServedAt = (player: NonNullable<MealPlayer>, id: TownMealId): boolean => {
    const { place } = TOWN_MEALS[id];
    if (!isWithinSettings(player, id)) return false;
    // 초반 구간의 상자는 미믹이 아니다 — 구름떡은 미믹이 있는 땅까지 남는다
    if (id === 'cloudcake') return isFieldMimicRegion(String(player.loc));
    if (place === 'field') return true;
    if (place === 'slice') return isForestSliceActive(player);
    return Boolean(player.loc) && getFieldBiome(String(player.loc), DB.MAPS[String(player.loc)], isBlindMap(player)) === 'cave';
};

/** 지금 걷는 지도에서 듣는 한 끼 — 없으면 null */
export const getActiveMeal = (player: MealPlayer): TownMealId | null => {
    const { meal, fieldMap: field } = player ?? {};
    if (!player || !meal || !isTownMealId(meal.id) || !field || field.loc !== player.loc || isTrialPlayer(player)) return null;
    return (meal.seq === undefined || meal.seq === field.seq) && isServedAt(player, meal.id) ? meal.id : null;
};

/** 황금 만찬은 두 가지를 함께 낸다 */
const FEAST_MEALS: readonly TownMealId[] = ['tea', 'skewer'];

/** 이 지도에서 그 한 끼의 규칙이 듣는가 */
export const isMealActive = (player: MealPlayer, id: TownMealId): boolean => {
    const active = getActiveMeal(player);
    return active === id || (active === 'feast' && FEAST_MEALS.includes(id));
};

/** 대추야자 절임을 먹고 걷는 지도에서 아직 행상인이 오지 않았다 */
export const isMerchantInvited = (player: MealPlayer): boolean => isMealActive(player, 'dates') && !player?.meal?.met;

/** 이 싸움에서 그 한 끼가 듣는가 — 새 전투의 적에게만 */
export const hasMealInFight = (player: MealPlayer, enemy: Pick<Monster, 'slice'> | null | undefined, id: TownMealId): boolean => Boolean(enemy?.slice) && isMealActive(player, id);

/** 들고 떠날 한 끼 — 이미 쓴 것은 없는 것이다 */
export const getPackedMeal = (player: MealPlayer): TownMealId | null => (player?.meal && player.meal.seq === undefined && isTownMealId(player.meal.id) ? player.meal.id : null);

/** 여관이 지금 내는 것 — 듣지 않을 것은 내지 않는다(새 전투를 끈 플레이어의 차 · 꼬치). 마을의 특기는 그 마을에서만, 데려온 사람이 퍼뜨린 뒤에는 어디서나 낸다 */
export const getMealMenu = (player: MealPlayer): TownMealId[] => {
    if (!player || isTrialPlayer(player)) return [];
    const guests = getTownGuests(player);
    return TOWN_MEAL_IDS.filter((id) => {
        const { place, town, guest } = TOWN_MEALS[id];
        const everywhere = guest === undefined || guests.includes(guest);
        // 위치를 가린 회차에는 그 마을만의 것을 내지 않는다 — 차림표가 어디인지를 말한다
        const here = town !== undefined && town === player.loc && !isBlindMap(player);
        return (place !== 'slice' || isForestSliceEnabled(player)) && isWithinSettings(player, id) && (everywhere || here);
    });
};

/** 첫 걸음 — 듣고 있는 한 끼를 이 지도의 것으로 적는다. 적을 것이 없으면 같은 참조다 */
export const bindMeal = <T extends Player>(player: T): T => {
    const { meal, fieldMap } = player;
    if (!meal || meal.seq !== undefined || !fieldMap || getActiveMeal(player) === null) return player;
    return { ...player, meal: { ...meal, seq: fieldMap.seq } };
};
