import type { GameMap, MonsterBase, Relic } from '../types/index.js';
import type { Player } from '../types/index.js';

/**
 * spawnEnemy()가 실제로 만드는 몬스터 인스턴스 — Monster(전 필드 optional)보다
 * 좁혀 스폰 시 항상 채우는 7개 필드를 필수로 선언한다. DifficultyManager.ts의
 * applyDynamicDifficulty가 이 타입을 그대로 받아 산술한다(hp/maxHp/atk/exp/gold
 * optional 처리 없이 바로 곱셈).
 */
export type SpawnedMonster = MonsterBase & {
    name: string;
    baseName: string;
    hp: number;
    maxHp: number;
    atk: number;
    def: number;
    exp: number;
    gold: number;
};
/**
 * exploreUtils.ts — 탐험 파이프의 순수 구간 (Phase 1-B → Wave 4 N1).
 *
 * dispatch/addLog를 주입받던 부수효과 함수 6개는 hooks/gameActions/exploreFlow.ts로
 * 옮겼다. 이 모듈은 reducer 계층(actionTypes/gameStates)을 import하지 않는다 —
 * 입력 → 값만 돌려주는 순수 함수(selectEncounterMonster / spawnEnemy /
 * getFirstVisitReward)만 남는다. tests/explore-flow-equivalence.test.js가 계층 가드.
 */
import { DB } from '../data/db.js';
import { BALANCE, CONSTANTS } from '../data/constants.js';
import { MSG } from '../data/messages.js';
import { getPrestigeUnlocks } from '../systems/prestigeUnlocks';
import { getActiveFieldTraitEffects } from '../systems/fieldTrait';
import { getActiveFieldNodeOmenEffects } from '../systems/fieldNodeOmen';
import { getPrestigeEnemyLevelBonus } from '../systems/metaBonusRamp.js';
import { getPrefixLevelBonus, rollEnemyLevel } from './enemyLevel.js';
// Track J1: FIRST_VISIT_REWARDS 테이블은 data/firstVisitRewards.ts로 분리됨.
// Wave 62 (원장 §61.4 C11): 여정마다 한 번인 판정은 utils/firstVisitRewards.ts가 그 테이블을 읽는다.
import { getJourneyFirstVisitReward } from './firstVisitRewards.js';
import { getFocusedExpeditionQuestEntries } from './expeditionMissionFocus';
import { EARLY_ELITE_PREFIX_NAME, getSpeciesPrefixPool } from './enemyIdentity.js';
import { isAreaBossChallengeable } from './bossGauge.js';
import { getUnlockedHiddenBosses, isEncounterBoss } from './bossPresence.js';

const getActiveHuntTargets = (mapData: GameMap, player: Player) => {
    const mapMonsters = Array.isArray(mapData.monsters) ? mapData.monsters : [];
    if (mapMonsters.length === 0) return [];

    const targets = getFocusedExpeditionQuestEntries(player).flatMap((entry) => {
        const quest = entry.quest;
        if (entry.isComplete) return [];
        if (quest.location && quest.location !== player.loc) return [];
        return quest.target && mapMonsters.includes(quest.target) ? [quest.target] : [];
    });

    return [...new Set(targets)];
};

/**
 * 조우할 몬스터 이름 — **풀이 비면 `null`이다**(2026-09 Wave 16 H1).
 * 이전에는 `pool[Math.floor(rng() * 0)]` = `pool[0]` = `undefined`를 그대로 돌려줬고,
 * `spawnEnemy`가 그 `undefined`를 이름으로 삼아 실제 HP/ATK를 가진 적을 만들었다
 * (`'undefined 등장!'`). 빈 테이블에서는 조우가 **없어야** 하므로 fail-closed한다.
 */
export const selectEncounterMonster = (
    encounterPool: string[],
    mapData: GameMap,
    player: Player,
    random: () => number,
    hiddenBosses: readonly string[] = [],
    hiddenShare = 0,
    regionBosses: readonly string[] = [],
    regionShare = 0,
): string | null => {
    const huntTargets = getActiveHuntTargets(mapData, player);
    if (huntTargets.length > 0 && random() < BALANCE.HUNT_TARGET_FOCUS_CHANCE) {
        return huntTargets[Math.floor(random() * huntTargets.length)] ?? null;
    }
    // 2026-10 Wave 76: 해금된 숨은 보스는 같은 한 번의 추첨에서 위쪽 `hiddenShare` 구간을 나눠 갖는다 — 추첨 수는 그대로이고,
    //   숨은 보스가 없으면(`hiddenShare` 0) 이전과 같은 칸을 뽑는다.
    // 2026-10 Wave 118: `bossEncounterShare` 지역의 보스는 숨은 보스 바로 아래 구간 `regionShare`를 나눠 갖는다 — 같은 한 번의 추첨이고,
    //   `regionShare`가 0이면 구간 배치가 이전과 같다.
    const share = hiddenBosses.length > 0 ? Math.min(1, Math.max(0, hiddenShare)) : 0;
    const region = regionBosses.length > 0 ? Math.min(1 - share, Math.max(0, regionShare)) : 0;
    const bands = share + region;
    if (encounterPool.length === 0 && bands === 0) return null;
    const roll = random();
    if (share > 0 && (encounterPool.length === 0 && region === 0 || roll >= 1 - share)) {
        const within = Math.max(0, roll - (1 - share)) / share;
        return hiddenBosses[Math.min(hiddenBosses.length - 1, Math.floor(within * hiddenBosses.length))] ?? null;
    }
    if (region > 0 && (encounterPool.length === 0 || roll >= 1 - bands)) {
        const within = Math.min(region, Math.max(0, roll - (1 - bands))) / region;
        return regionBosses[Math.min(regionBosses.length - 1, Math.floor(within * regionBosses.length))] ?? null;
    }
    return encounterPool[Math.min(encounterPool.length - 1, Math.floor((roll / (1 - bands)) * encounterPool.length))] ?? null;
};

// ─────────────────────────────────────────────────────────────────────────
// 3. 몬스터 스탯 생성 + 접두어 부여 (Phase 1-B)
// 2026-07 — 원정 보스 접근 게이지: 구역 보스의 15% 순수 랜덤 강제 조우를 제거하고
//   (bossGauge.ts) 게이지 만충 후 "도전" 선택 시에만 forceAreaBoss:true로 결정론적
//   스폰한다. options 미전달 시 기존 동작(구역 보스는 encounterPool에서 제외, 일반
//   풀에서만 스폰)과 동일 — 하위 호환.
// ─────────────────────────────────────────────────────────────────────────
// Wave 62 C19: `storyMonster`는 이야기 전투(체인 선택지 `combat`)의 정해진 종이다 — 이 지역 레벨 · 계승 rank로 같은 경로를
//   거쳐 스탯을 만들되 조우 추첨 · 무작위 접두어(정예 · 초반 정예 · 프레스티지 정예)는 굴리지 않는다(정체성이 고정된 적).
//   옵션이 없으면 난수 소비와 결과가 이전과 같다.
export const spawnEnemy = (mapData: GameMap, player: Player, playerRelics: Relic[], { addLog }: { addLog: (type: string, text: string) => void }, options: { forceAreaBoss?: boolean; storyMonster?: string; rng?: () => number } = {}) => {
    const rng = options.rng || Math.random;
    const storyMonster = typeof options.storyMonster === 'string' && options.storyMonster ? options.storyMonster : null;
    const mapBossMonsters = Array.isArray(mapData.bossMonsters) ? mapData.bossMonsters : [];
    let encounterPool = [...(mapData.monsters || [])];

    // Sprint 18: 숨겨진 보스 해금 조건 체크 — 해금 규칙은 `HIDDEN_BOSS_UNLOCKS`(bossPresence.ts) 하나다.
    //   지도 · 모험 가이드의 보스 표시(`canBossAppearInMap`)가 같은 표를 읽는다(Wave 61).
    // cycle 71: mapData.name은 MAPS dict에 저장될 때 설정되지 않으므로 항상 undefined.
    // hidden boss spawn이 영원히 트리거되지 않던 버그 수정 — player.loc로 비교.
    // 2026-10 Wave 76 (소유자 결정 "출현 확률을 낮추자"): 해금된 숨은 보스는 풀의 한 칸이 아니라 조우의
    //   `BALANCE.HIDDEN_BOSS_ENCOUNTER_CHANCE`(보스마다)다 — 풀에 넣던 동안 지역 5종 풀의 1/6이었다.
    const hiddenBosses = getUnlockedHiddenBosses(player.loc, player).filter((boss) => !encounterPool.includes(boss));
    let hiddenBossShare = hiddenBosses.length * BALANCE.HIDDEN_BOSS_ENCOUNTER_CHANCE;
    // 2026-10 Wave 118 (소유자 결정 "보스를 조우의 일부로"): `bossEncounterShare` 지역은 조우 풀의 보스를 풀에서 빼고 보스마다
    //   `BALANCE.REGION_BOSS_ENCOUNTER_CHANCE`로 뽑는다(같은 한 번의 추첨 — 원장 §125). 임무 목표 집중(`getActiveHuntTargets`)은
    //   지역 `monsters`를 그대로 읽으므로 그 보스를 노리는 임무는 집중 확률을 그대로 받는다.
    const regionBosses = mapData.bossEncounterShare ? encounterPool.filter((name) => mapBossMonsters.includes(name)) : [];
    if (regionBosses.length > 0) encounterPool = encounterPool.filter((name) => !regionBosses.includes(name));
    let regionBossShare = regionBosses.length * BALANCE.REGION_BOSS_ENCOUNTER_CHANCE;

    // 2026-10 Wave 56: 허공의 눈 "보스 발견 확률 3배" = 조우 풀에 이미 있는 보스의 가중치 × 3. 이전에는 지역 보스 목록
    //   전체를 풀에 넣어, 해금 조건이 있는 숨은 보스(시간의 파수꾼 · 원한의 용사 · 공허의 군주 · 에테르 군주)가 조건 없이
    //   약 29% 나왔고 게이지로만 만나는 보스도 무작위 조우가 됐다. 이제 풀에 없는 보스는 넣지 않는다(해금된 숨은 보스는
    //   위에서 풀에 들어온 뒤 가중치를 받는다).
    const bossHunterRelic = playerRelics.find((r) => r.effect === 'boss_hunter');
    if (bossHunterRelic && mapBossMonsters.length > 0) {
        const bossEntries = encounterPool.filter((name) => mapBossMonsters.includes(name));
        const spawnMult = Math.max(1, Math.floor(bossHunterRelic.val.spawn || 1));
        for (let i = 1; i < spawnMult; i += 1) {
            encounterPool = [...encounterPool, ...bossEntries];
        }
        // 숨은 보스도 보스다 — 그 지역 보스 목록에 있으면 출현 비율이 같은 배수로 오른다.
        if (hiddenBosses.some((boss) => mapBossMonsters.includes(boss))) hiddenBossShare *= spawnMult;
        regionBossShare *= spawnMult;
    }

    // 구역 보스 — 2026-07: 15% 순수 랜덤 강제 조우 제거, 원정 보스 접근 게이지
    //   (bossGauge.ts) 만충 후 "도전" 선택 시에만 options.forceAreaBoss:true로
    //   결정론적 스폰 (exploreActions.ts/eventActions.ts가 이 함수를 재호출).
    const areaBossName: string | null = typeof mapData.boss === 'string' ? mapData.boss : null;
    // 2026-10 Wave 74: 미격파 또는 수락한 임무가 다시 부르는 구역 보스 — 게이지 · 도전 카드와 같은 판정이다.
    const spawnAreaBoss = areaBossName !== null
        && isAreaBossChallengeable(mapData, player)
        && Boolean(options.forceAreaBoss);
    const baseName: string | null = storyMonster
        ?? ((spawnAreaBoss && areaBossName !== null)
            ? areaBossName
            : selectEncounterMonster(encounterPool, mapData, player, rng, hiddenBosses, hiddenBossShare, regionBosses, regionBossShare));
    // 2026-09 Wave 16 H1: 몬스터 테이블이 빈 지역(safe 5곳이 전부 `monsters: []`)에서
    //   이름 없는 적이 실제 스탯으로 스폰되던 결함을 여기서 닫는다. 호출처는 `mStats`가
    //   `null`일 수 있음을 타입으로 강제받는다 — 모델(progressionSimulator/Diagnostic)은
    //   맵 목록을 `type !== 'safe' && monsters.length > 0`으로 이미 거르므로 이 분기를
    //   구조적으로 타지 않고, 그 불변식을 각자 명시적 throw로 적는다.
    if (baseName === null) return { mStats: null, baseName: null };
    // 2026-07 타입화: GameMap.level은 number | number[] | 'infinite'. 이 함수의 스폰
    // 스탯 계산은 항상 단일 숫자 레벨을 가정했던 기존 동작 그대로 유지 — 시즌 전용
    // 범위형([min, max]) 맵은 도달 시 최솟값으로 취급 (array 케이스가 원래도 산술에
    // 쓰이지 않던 latent 케이스라 동작 변경 없음).
    const rawLevel = mapData.level;
    let level: number | 'infinite' = typeof rawLevel === 'number'
        ? rawLevel
        : Array.isArray(rawLevel) ? (rawLevel[0] ?? 1) : (rawLevel ?? 1);
    let isInfinite = false;
    let depth = 0;

    if (level === 'infinite') {
        isInfinite = true;
        // 2026-09 Wave 35: 지금 싸우는 층 = 돌파한 층 + 1 — `exploreFlow`의 스케일 · 보스 층 · 적 레벨과 같은 번호다.
        //   `abyssFloor || 1`이던 동안 이름의 층 태그가 한 층 낮았다("[10층 보스]" 다음 적이 "[10층]").
        depth = (player.stats?.abyssFloor || 0) + 1;
        level = 50 + Math.floor(depth / 2);
    }
    // 2026-11 (소유자 결정 "지역 레벨 ±4 · 강한 종은 폭 위쪽"): 일반 조우는 지역 레벨 폭 안의 레벨이다(utils/enemyLevel.ts —
    //   탐험 해시라 난수를 쓰지 않는다). 보스 · 이야기 전투 · 구역 보스 · 심연은 지역 레벨 그대로다(생명이 그 레벨에서 맞춘 값).
    //   심연은 지역이 아니다 — 층이 레벨을 정하고(`exploreFlow`가 50 + 층으로 다시 쓴다) 전리품 등급도 그 레벨을 읽으므로
    //   지역 레벨(`regionLevel`)을 남기지 않는다. 남기면 층 레벨의 절반 쪽(50 + 층 ÷ 2)으로 전리품 등급이 내려간다.
    const regionLevel = typeof level === 'number' && !isInfinite ? level : null;
    if (regionLevel !== null && !storyMonster && !spawnAreaBoss && !isEncounterBoss(baseName, mapData)) {
        level = rollEnemyLevel(regionLevel, baseName, mapData, player);
    }
    // 심연의 층 태그 — 접두어가 붙어도 이 태그는 이름 앞에 남는다(Wave 35).
    const depthTag = isInfinite ? `[${depth}층] ` : '';
    // 2026-09 Wave 40: 계승 rank만큼 오른 전투 레벨 — 생명 · 공격력 · 방어력에만 쓴다. 표시 레벨 · 경험치 · 골드 · 행동 확률은 원래 레벨이다.
    const combatLevel = level + getPrestigeEnemyLevelBonus(player.meta?.prestigeRank, level);

    // slice 19: HP 곡선 120+30L → BALANCE.MONSTER_HP_BASE(70)+L×32 — 초반 전투
    //   템포 가속 (Lv1 -32%, Lv50 +3%). 골드 base 10 → 16 (초반 휴식 경제).
    //   ATK/EXP 곡선은 불변 (quest pacing 가드 보존).
    const mStats: SpawnedMonster = {
        name: `${depthTag}${baseName}`,
        baseName,
        level,
        ...(regionLevel !== null ? { regionLevel } : {}),
        hp: BALANCE.MONSTER_HP_BASE + combatLevel * BALANCE.MONSTER_HP_PER_LEVEL + (depth * 25),
        maxHp: BALANCE.MONSTER_HP_BASE + combatLevel * BALANCE.MONSTER_HP_PER_LEVEL + (depth * 25),
        atk: 15 + combatLevel * 4 + (depth * 3),
        // PR #3: 적 DEF 곡선 — 이전엔 def 필드 자체가 없어 enemy.def는 항상 undefined였고
        //   calculateDamage도 무시 → 적 방어력 완전 dead. 이제 레벨 비례 def + 비율 경감(K=100)
        //   으로 중후반 firmer. profile.defMult로 탱키 아키타입 가중(아래 적용).
        def: Math.floor(BALANCE.MONSTER_DEF_BASE + combatLevel * BALANCE.MONSTER_DEF_PER_LEVEL + depth * BALANCE.MONSTER_DEF_PER_DEPTH),
        exp: 10 + level * 10 + (depth * 4),
        gold: BALANCE.MONSTER_GOLD_BASE + level * 2 + (depth * 3),
        pattern: {
            guardChance: Math.min(0.4, 0.12 + level * 0.01 + (depth * 0.005)),
            heavyChance: Math.min(0.45, 0.15 + level * 0.01 + (depth * 0.005))
        }
    };

    const profile = DB.MONSTERS?.[baseName];
    if (profile) {
        if (profile.hpMult)   { mStats.hp = Math.floor(mStats.hp * profile.hpMult); mStats.maxHp = Math.floor(mStats.maxHp * profile.hpMult); }
        if (profile.atkMult)  { mStats.atk = Math.floor(mStats.atk * profile.atkMult); }
        if (profile.defMult)  { mStats.def = Math.floor(mStats.def * profile.defMult); }
        if (profile.expMult)  { mStats.exp = Math.floor(mStats.exp * profile.expMult); }
        if (profile.goldMult) { mStats.gold = Math.floor(mStats.gold * profile.goldMult); }
        if (profile.dropMod)  mStats.dropMod = profile.dropMod;
        if (profile.weakness) mStats.weakness = profile.weakness;
        if (profile.resistance) mStats.resistance = profile.resistance;
        if (profile.pattern)  mStats.pattern = { ...mStats.pattern, ...profile.pattern };
        if (profile.phase2)   mStats.phase2 = profile.phase2;
        // A1 (2026-09 감사 G1): statusOnHit / phase3 전파 누락 복구.
        //   리더는 이미 존재했으나(enemyAI.ts:66 phase3, :239 statusOnHit) spawnEnemy가
        //   프로파일에서 복사하지 않아 27몬스터의 상태이상 정체성과 보스 3페이즈가
        //   영구 미발동 상태였다.
        if (profile.statusOnHit) mStats.statusOnHit = profile.statusOnHit;
        if (profile.phase3)   mStats.phase3 = profile.phase3;
        // 2026-10 Wave 59: 보스 기믹(누적 · 반격 · 소환 · 회복 · 브레스 · 장기전 · 보상) — 엔진이 인스턴스에서 읽는다.
        if (profile.mechanics) mStats.mechanics = profile.mechanics;
    }

    // 2026-09 Wave 29: 보스 여부는 몬스터가 정한다(자기 프로필 · 지역 bossMonsters 목록). 지역의 `boss` 문자열은
    //   구역 보스의 이름일 뿐이다 — `(mapData.boss && bossMonsters 없음)` 분기가 있던 동안 그 목록이 없는 14곳의
    //   일반 스폰이 전부 보스로 정산됐다(보스 보너스 장비·첫 토벌 골드·보스 처치 수·시즌 XP·서명 pity). 구역 보스
    //   14종은 전부 자기 프로필로 보스라 게이지 도전은 그대로다(tests/boss-field-normal-spawn.test.js).
    //   판정은 `isEncounterBoss`(bossPresence.ts) 하나다 — 지도의 보스 표시도 같은 판정을 읽는다(Wave 61).
    mStats.isBoss = isEncounterBoss(baseName, mapData);

    // eliteOnly 챌린지: 모든 적에게 엘리트 접두어 강제 부여
    const forceElite = !storyMonster && player.challengeModifiers?.includes('eliteOnly') && !mStats.isBoss;
    // A-4 (B+ 2026-06): 초반 정예 — Lv ≤ cap에서 낮은 확률로 "정예" 개체 스폰.
    //   완전 엘리트(1.8~2.5x)는 Lv1에 불공정하므로 전용 완화 배율(EARLY_ELITE_MULT)로
    //   첫 위협은 남기되 시작 물약 2개를 모두 잃는 운 나쁜 전투는 제한한다.
    // 초반 구간은 지역 규칙이다 — 굴린 레벨이 아니라 지역 레벨로 정한다(Lv7 지역의 Lv5 개체도 초반 구간 밖이다).
    const earlyBand = regionLevel !== null && regionLevel <= BALANCE.EARLY_ELITE_LEVEL_CAP;
    const earlyElite = !storyMonster && !mStats.isBoss && !forceElite
        && earlyBand
        && rng() < BALANCE.EARLY_ELITE_CHANCE;
    // PR #8: 프레스티지 rank≥3 해금 — 엘리트 출현 확률 +25%. forceElite처럼 엘리트
    //   접두어를 강제한다(고승천 플레이어에게 더 잦은 정예 위협 = 광고된 "심연의 메아리").
    const prestigeElite = !storyMonster && !mStats.isBoss && !forceElite && !earlyElite
        && rng() < getPrestigeUnlocks(player.meta?.prestigeRank).eliteChanceBonus
            // 2026-11 지도 갈래: 정예 성격의 지도는 같은 추첨의 문턱을 올린다(초반 구간 제외 — 패에도 나오지 않는다).
            + (earlyBand ? 0 : getActiveFieldTraitEffects(player).eliteChance)
            // 2026-12 랜드마크(원장 §204): 정예 기척 노드의 탐험도 같은 추첨의 문턱만 올린다(초반 구간 제외 — 그 구간에는 붙지 않는다).
            + (earlyBand ? 0 : getActiveFieldNodeOmenEffects(player).eliteChance);
    // 접두어 부여
    if (!storyMonster && (forceElite || earlyElite || prestigeElite || (rng() < BALANCE.PREFIX_CHANCE && CONSTANTS.MONSTER_PREFIXES))) {
        // 2026-10 Wave 115 (소유자 결정 "A 적용"): 고른 난이도(eliteOnly 도전)와 프레스티지 정예도 초반 구간에서는 초반 정예(×1.4)다.
        //   Wave 108(사망하면 도감 · 칭호까지 처음부터) 뒤로 사망 재시작은 Lv1 · 영구 능력치 1/30이라, 시작 지역의 완전 정예(×2.5)가
        //   다시 죽이는 순환이 됐다 — 생명 절반 회차 시드당 118회 · 강적의 길 회차 60회(원장 §120). 정예라는 사실(`isElite`)은 그대로이고
        //   추첨 수도 그대로다(이 경로가 원래 쓰던 접두어 추첨 한 번을 그대로 소비한다 — 뒤의 난수열이 밀리지 않는다).
        const chosenEarly = (forceElite || prestigeElite) && earlyBand;
        if (chosenEarly) rng();
        const prefix = (earlyElite || chosenEarly)
            ? { name: EARLY_ELITE_PREFIX_NAME, mod: BALANCE.EARLY_ELITE_MULT, expMod: BALANCE.EARLY_ELITE_MULT, dropMod: 2.0, isElite: true }
            : (() => {
                // 2026-09 Wave 28 (D7): 위 A-4가 선언한 "완전 엘리트는 초반에 불공정"을 일반 접두어
                //   경로도 지킨다. 초반 구간에서 이 풀은 재앙의(2.5×)·고대(1.8×)를 뽑고 있었다(각 ~2.4%,
                //   자연 플레이 사망 41건 중 37건이 정예). 풀만 좁히고 롤 수는 그대로다. 고른 난이도(eliteOnly 도전 ·
                //   프레스티지 정예)는 Wave 115부터 초반 구간에서 위의 초반 정예다 — 이 풀은 초반 구간 밖에서만 그 둘을 받는다.
                // 2026-10 Wave 71 (소유자 결정 "접두어 겹치는 경우 빼기"): 종 이름에 이미 있는 낱말의 접두어는 뽑지
                //   않는다 — "거대 거대 사슴벌레" · "고대 고대 마법사". 풀만 좁히고 롤 수는 그대로다.
                const fitting = getSpeciesPrefixPool(baseName);
                const candidates = (forceElite || prestigeElite)
                    ? fitting.filter((p) => p.isElite)
                    : earlyBand
                        ? fitting.filter((p) => !p.isElite)
                        : fitting;
                const pool = candidates.length > 0 ? candidates : fitting;
                return pool[Math.floor(rng() * pool.length)];
            })();
        // 2026-09 Wave 35: 심연에서는 층 태그를 지킨다 — 접두어가 이름을 다시 쓰면서 태그가 사라졌다.
        mStats.name = `${depthTag}${prefix.name} ${baseName}`;
        mStats.hp = Math.floor(mStats.hp * prefix.mod);
        mStats.maxHp = Math.floor(mStats.maxHp * prefix.mod);
        mStats.atk = Math.floor(mStats.atk * prefix.mod);
        mStats.exp = Math.floor(mStats.exp * prefix.expMod);
        mStats.gold = Math.floor(mStats.gold * prefix.expMod);
        mStats.dropMod = (mStats.dropMod || 1.0) * (prefix.dropMod || 1.0);
        // 2026-11: 강함은 배율 그대로이고, 화면은 그 배율과 같은 강함의 레벨 보너스를 보인다(소유자 결정 "지금 강함 유지").
        if (typeof level === 'number') mStats.levelBonus = getPrefixLevelBonus(level, prefix.mod);
        mStats.isElite = forceElite || prestigeElite || !!prefix.isElite;

        // 엘리트 몬스터 페이즈: HP 50% 이하 시 패턴 강화 (보스 제외)
        if (mStats.isElite && !mStats.isBoss && !mStats.phase2) {
            // Wave 115: 초반 구간의 고른 난이도 · 프레스티지 정예도 초반 정예의 격노다(배율과 같은 묶음).
            const phaseAtkBonus = (earlyElite || chosenEarly)
                ? BALANCE.EARLY_ELITE_PHASE_ATK_BONUS
                : BALANCE.ELITE_PHASE_ATK_BONUS;
            const phaseHeavyBonus = (earlyElite || chosenEarly)
                ? BALANCE.EARLY_ELITE_PHASE_HEAVY_BONUS
                : BALANCE.ELITE_PHASE_HEAVY_BONUS;
            mStats.phase2 = {
                name: `${depthTag}격노한 ${baseName}`,
                atkBonus: phaseAtkBonus,
                pattern: {
                    guardChance: Math.max(0, (mStats.pattern?.guardChance || 0.12) - 0.05),
                    heavyChance: Math.min(0.6, (mStats.pattern?.heavyChance || 0.15) + phaseHeavyBonus),
                },
                log: MSG.ELITE_ENRAGE_LOG(baseName),
            };
        }

        // 2026-10 Wave 131: 화면 용어는 '정예'다("엘리트 몬스터 [정예] 개체"였다). 초반 정예는 접두어가 곧 '정예'라 되풀이하지 않는다.
        if (mStats.isElite) addLog('warning', prefix.name === EARLY_ELITE_PREFIX_NAME ? MSG.ELITE_APPEAR : MSG.ELITE_PREFIX_APPEAR(prefix.name));
        else if (prefix.name !== '일반적인') addLog('warning', MSG.PREFIX_APPEAR(prefix.name));
    }

    // PR #5: 프레스티지(환생) 적 난이도 스케일링 — 최종 1회(profile/prefix 적용 후).
    //   기존 프레스티지는 플레이어 스탯만 올려 매 승천이 쉬워졌다(anti-로그라이크).
    //   rank당 적 스탯/보상을 곱연산 상향해 "깊을수록 어려움"을 회복. rank0은 무변경.
    const prestigeRank = player.meta?.prestigeRank || 0;
    if (prestigeRank > 0) {
        const statMult = 1 + prestigeRank * BALANCE.PRESTIGE_ENEMY_STAT_PER_RANK;
        const rewardMult = 1 + prestigeRank * BALANCE.PRESTIGE_ENEMY_REWARD_PER_RANK;
        mStats.hp = Math.floor(mStats.hp * statMult);
        mStats.maxHp = Math.floor(mStats.maxHp * statMult);
        mStats.atk = Math.floor(mStats.atk * statMult);
        mStats.def = Math.floor(mStats.def * statMult);
        mStats.exp = Math.floor(mStats.exp * rewardMult);
        mStats.gold = Math.floor(mStats.gold * rewardMult);
    }

    return { mStats, baseName };
};

// ─────────────────────────────────────────────────────────────────────────
// 5. 지역 최초 방문 보상 (Phase 2-C)
// 처음 방문하는 지역에 고정 보상을 지급합니다.
// Track J1 (2026-09): 테이블 본체는 data/firstVisitRewards.ts로 분리됨.
// ─────────────────────────────────────────────────────────────────────────

/**
 * 지역 첫 방문 여부를 확인하고, 해당되면 보상 객체를 반환합니다.
 * @returns {{ gold: number, exp: number, msg: string } | null}
 */
export const getFirstVisitReward = (loc: string, player: Player) => {
    // 2026-10 Wave 62 (원장 §61.4 C11): 보상은 여정마다 지역당 한 번 — 판정은 utils/firstVisitRewards.ts가 소유한다
    //   (방문 기록 대신 이번 여정에 받은 지역 목록을 읽는다).
    return getJourneyFirstVisitReward(loc, player);
};
