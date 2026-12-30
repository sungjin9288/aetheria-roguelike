import { COMPANIONS, COMPANION_TEXT, type CompanionWhen } from '../data/companions.js';
import { MARK } from '../data/combatMarks.js';
import { DB } from '../data/db.js';
import { MSG } from '../data/messages.js';
import type { Monster, Player } from '../types/index.js';
import { isBlindMap } from '../utils/challengeRules.js';
import { isTrialPlayer } from '../utils/trialPlayer.js';
import { getVisibleSky } from '../utils/visibleSky.js';
import type { LootLog } from './CombatEngine.loot.js';
import { planCaveTorches } from './caveTorch.js';
import { getClimbBlessings } from './climbBlessing.js';
import { getActiveCompanion, getCompanionElement, getMetCompanions, isCompanionSpecies, joinCompanion } from './companion.js';
import { getCompanionCall } from './companionGrowth.js';
import { getFieldBiome } from './fieldBiome.js';
import { getFieldNodeLayout } from './fieldNodeState.js';
import { isFieldRoadActive } from './fieldRoad.js';
import { getPackCompanions } from './forestSlice.js';
import { getGuardStreak, getTurnBlock } from './sliceGuard.js';
import { getEffectiveMaxHp, getEffectiveMaxMpFull } from './vitals.js';

/**
 * 손 내밀기의 판정(2026-12-29, COMPANION_LOOP_SPEC §2) — 이 적에게 지금 손을 내밀 수 있는가, 내밀면 어떻게 되는가. 새 전투가 서지 않는 싸움
 * (`enemy.slice` 없음)에서는 언제나 null이라 끈 게임은 그대로다. 굴림은 그 행동의 난수 한 번이고, 때가 아니면 굴리지 않는다(차례도 쓰지 않는다).
 */

/** 이 지도에서 켠 횃불 수 — 횃불이 서지 않는 곳(굴이 아니거나 길 지도를 끔 · 길 잃은 여행)이면 null이고, 그때는 횃불을 묻지 않는다 */
const countLitTorches = (player: Player): number | null => {
    const { fieldMap: field, loc } = player;
    const map = loc ? DB.MAPS[loc] : undefined;
    if (!field || !map || field.loc !== loc || !isFieldRoadActive(player, loc) || getFieldBiome(String(loc), map, isBlindMap(player)) !== 'cave') return null;
    return planCaveTorches(getFieldNodeLayout(field, map)).filter((id) => field.visited.includes(id)).length;
};

const isTorchRight = (player: Player, want: CompanionWhen['torches']): boolean => {
    const lit = want ? countLitTorches(player) : null;
    return lit === null || (want === 'lit' ? lit > 0 : lit === 0);
};

/** 이 지도의 날씨 · 시간대 — 위치를 가린 회차의 하늘은 가린 땅의 것이라 묻지 않는다 */
const isSkyRight = (player: Player, { weather, time }: CompanionWhen): boolean => {
    if ((!weather && !time) || isBlindMap(player)) return true;
    const sky = getVisibleSky(player);
    return (!weather || sky.weather === weather) && (!time || sky.time === time);
};

/** 오른 층 · 연 상자 · 받은 축복 — 걷는 지도가 없으면 묻지 않는다 */
const isMapRight = (player: Player, { climb, chest, blessed }: CompanionWhen): boolean => {
    const { fieldMap: field, loc } = player;
    const map = loc ? DB.MAPS[loc] : undefined;
    if ((!climb && !chest && !blessed) || !field || !map || field.loc !== loc) return true;
    const { nodes, rows } = getFieldNodeLayout(field, map);
    return (!climb || ((nodes[field.pos]?.row ?? 0) * 2 >= rows - 1) === (climb === 'high'))
        && (!chest || ((field.openedChests?.length ?? 0) > 0) === (chest === 'opened'))
        && (!blessed || (getClimbBlessings(player).length > 0) === (blessed === 'some'));
};

const isFriendRight = (player: Player, want: CompanionWhen['friend']): boolean => {
    if (!want) return true;
    const active = getActiveCompanion(player);
    return want === 'none' ? active === null : active !== null && getCompanionElement(active) === want;
};

/** 자리의 조건이 맞는가 — 싸우는 동안 바뀌지 않는 것들이다. 맞지 않으면 이 싸움에서는 때가 오지 않으므로 걸으며 벨 수 있다(`planSlash`) */
const isPlaceRight = (player: Player, when: CompanionWhen): boolean => (
    isTorchRight(player, when.torches) && isSkyRight(player, when) && isMapRight(player, when) && isFriendRight(player, when.friend)
);

const isWithin = (ratio: () => number, atMost: number | undefined, atLeast: number | undefined): boolean => {
    if (atMost === undefined && atLeast === undefined) return true;
    const now = ratio();
    return (atMost === undefined || now <= atMost) && (atLeast === undefined || now >= atLeast);
};

/** 내 생명 · 기력 — 화면의 막대와 같은 실효 최대치의 몫이다 */
const isHeroRight = (player: Player, when: CompanionWhen): boolean => (
    isWithin(() => (player.hp ?? 0) / Math.max(1, getEffectiveMaxHp(player)), when.heroHpAtMost, when.heroHpAtLeast)
    && isWithin(() => (player.mp ?? 0) / Math.max(1, getEffectiveMaxMpFull(player, player.relics ?? [], player.maxMp ?? 1)), when.heroMpAtMost, when.heroMpAtLeast)
);

const isWhen = (player: Player, enemy: Monster, when: CompanionWhen): boolean => {
    const maxHp = Math.max(1, enemy.maxHp || enemy.hp || 1);
    const hp = enemy.hp ?? 0;
    return (when.foeHpAtMost === undefined || hp <= maxHp * when.foeHpAtMost)
        && (!when.foeUnhurt || hp >= maxHp)
        && (when.intent === undefined || (enemy.slice?.next === when.intent && !enemy.slice.broken && !((enemy.stunnedTurns ?? 0) > 0)))
        && (when.foeActed === undefined || (enemy.actionCount ?? 0) >= when.foeActed)
        && (when.guarded === undefined || getGuardStreak(player) >= when.guarded)
        && (!when.staggerHeld || Boolean(player.combatFlags?.guardStagger))
        && (!when.pack || getPackCompanions(enemy) > 0)
        && isHeroRight(player, when)
        && isPlaceRight(player, when);
};

export interface CompanionReach {
    readonly name: string;
    /** 지금이 그때인가 — 아니면 손을 내밀 수 없다. 동료가 남아 있어도 내밀 수 있다(그 차례에 동료가 친다) */
    readonly open: boolean;
    /** 이 싸움에서 때가 올 수 있는가 — 자리의 조건(날씨 · 층 · 상자 …)이 맞는다 */
    readonly possible: boolean;
    readonly chance: number;
    readonly habit: string;
}

/** 이 적에게 손을 내밀 수 있는가 — 데려올 수 없는 적(표 밖 · 보스 · 정예 · 의뢰 우두머리 · 지킴이 · 이미 데려온 종)이면 null이고 단추도 없다 */
export const getCompanionReach = (player: Player | null | undefined, enemy: Monster | null | undefined): CompanionReach | null => {
    const name = enemy?.baseName ?? enemy?.name;
    if (!player || !enemy?.slice || !isCompanionSpecies(name) || isTrialPlayer(player)) return null;
    if (enemy.isBoss || enemy.isElite || enemy.huntChampion || enemy.climbGuardian || (enemy.hp ?? 0) <= 0) return null;
    if (getMetCompanions(player).includes(name)) return null;
    const { when, chance, habit } = COMPANIONS[name];
    return { name, open: isWhen(player, enemy, when), possible: isPlaceRight(player, when), chance, habit };
};

export interface ReachOutcome {
    /** 'rejected' = 때가 아니다(차례를 쓰지 않는다) · 'refused' = 뿌리쳤다(적이 행동한다) · 'joined' = 받아들였다(싸움이 끝난다) */
    readonly kind: 'rejected' | 'refused' | 'joined';
    readonly player: Player;
    readonly logs: LootLog[];
}

/** 손을 한 번 내민다 — 빙결 · 기절이면 다른 행동처럼 차례를 잃는다 */
export const resolveReach = (player: Player, enemy: Monster, random: () => number): ReachOutcome => {
    const reach = getCompanionReach(player, enemy);
    if (!reach?.open) {
        return { kind: 'rejected', player, logs: [{ type: 'warn', text: reach ? COMPANION_TEXT.HABIT(reach.name, reach.habit) : COMPANION_TEXT.CLOSED }] };
    }
    const blocking = getTurnBlock(player);
    if (blocking) {
        const status = (player.status ?? []).filter((one) => one !== blocking);
        return { kind: 'refused', player: { ...player, status }, logs: [{ type: 'warning', text: MSG.PLAYER_STATUS_SKIP(blocking) }] };
    }
    const logs: LootLog[] = [{ type: 'combat', text: COMPANION_TEXT.REACH(reach.name) }];
    if (random() >= reach.chance) {
        //   뿌리친 것은 무대 위의 표식(회피)이 보인다 — 적의 행동 줄이 뒤를 잇기 때문에 알림 줄로는 묻힌다.
        //   한 번이라도 손을 내민 사람의 여정에는 빈 목록이 남는다 — 그때부터 아직 데려오지 않은 종은 걸으며 베지 않는다(`planSlash`).
        const tried = { ...player, companions: player.companions ?? { active: null, met: [] } };
        return { kind: 'refused', player: tried, logs: [...logs, { type: 'warning', text: COMPANION_TEXT.REFUSED(reach.name), mark: MARK.enemyEvade }] };
    }
    const home = player.companions?.active;
    if (isCompanionSpecies(home)) logs.push({ type: 'info', text: COMPANION_TEXT.WENT_HOME(getCompanionCall(player, home)) });
    logs.push({ type: 'success', text: COMPANION_TEXT.JOINED(reach.name) });
    return { kind: 'joined', player: joinCompanion(player, reach.name, Boolean(enemy.tinted)), logs };
};
