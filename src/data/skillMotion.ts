/**
 * 전투 기술의 몸짓 분류(2026-12-30, docs/design/overhaul-2026-12/SKILL_MOTION_PLAN.md) — 이름을 가려도 무엇을 했는지 보이게 한다.
 * 표시 전용이다: 엔진 · 난수 · 세이브는 이 표를 읽지 않는다. `classes.ts` 행에 넣지 않는 까닭은 직업 데이터가 값 해시로 고정돼 있어서다.
 * 패시브가 아닌 모든 기술에 줄이 있어야 한다 — `tests/skill-motion-contract.test.js`가 빠진 기술과 남은 줄을 잡는다.
 */
export const SKILL_MOTION_IDS = [
    // 다가가서 닿는다
    'slash', 'thrust', 'smash',
    // 제자리에서 쓰고 효과가 적에게 닿는다 — 쏘기 · 화살비 · 마법탄 · 하늘에서 떨어지기 · 그 자리에서 터지기 · 흡수
    'shoot', 'rain', 'bolt', 'fall', 'burst', 'drain',
    // 때리지 않는다 — 회복 · 강화 · 방어 · 약화 · 은신 · 도주(도주는 싸움이 끝나 무대에 그리지 않는다)
    'heal', 'power', 'guard', 'hex', 'veil', 'flee',
] as const;
export type SkillMotionId = typeof SKILL_MOTION_IDS[number];

/** 다가가서 닿는 분류 · 제자리에서 적에게 닿는 분류 — 나머지는 때리지 않는다. */
export const MELEE_MOTIONS: ReadonlySet<SkillMotionId> = new Set<SkillMotionId>(['slash', 'thrust', 'smash']);
export const RANGED_MOTIONS: ReadonlySet<SkillMotionId> = new Set<SkillMotionId>(['shoot', 'rain', 'bolt', 'fall', 'burst', 'drain']);

type MotionTable = Readonly<Record<string, SkillMotionId>>;

/** 직업 → 기술 이름 → 분류. 이름이 같은 기술이 다른 직업에 있어 직업으로 먼저 가른다. */
export const CLASS_SKILL_MOTION: Readonly<Record<string, MotionTable>> = {
    모험가: { 강타: 'smash', '방어 태세': 'guard' },
    전사: {
        파워배시: 'smash', 광폭화: 'power', 출혈베기: 'slash', '방패 전술': 'guard', '전투 함성': 'hex', '철벽 방어': 'guard',
    },
    마법사: {
        화염구: 'bolt', 썬더볼트: 'fall', 아이스볼트: 'bolt', '마법 방벽': 'guard', '마나 가속': 'power', '차원 분열': 'burst',
    },
    도적: {
        급소찌르기: 'thrust', 독바르기: 'slash', 연막탄: 'hex', '그림자 발걸음': 'veil', '등 찌르기': 'thrust', '독 보강': 'slash',
    },
    나이트: {
        실드배시: 'smash', 절대방어: 'guard', '신성한 심판': 'fall', 도발: 'hex', '반격 자세': 'guard', '성스러운 빛': 'burst', '군주의 위엄': 'hex',
    },
    버서커: {
        휠윈드: 'slash', 피의갈망: 'power', '대지 분쇄': 'smash', '출혈 광란': 'slash', '분노의 포효': 'power', '피의 강물': 'slash', '역경의 힘': 'heal',
    },
    아크메이지: {
        메테오: 'fall', 블리자드: 'burst', 천벌: 'fall', '마나 폭발': 'burst', '원소 폭풍': 'burst', '고위 마력 증폭': 'power', '시간 왜곡': 'hex',
    },
    흑마법사: {
        다크메터: 'bolt', 생명흡수: 'drain', '영혼 파괴': 'burst', 공포: 'hex', '어둠의 서약': 'power', '죽음의 손길': 'burst', '혼돈의 파동': 'bolt',
    },
    어쌔신: {
        암살: 'thrust', 은신: 'veil', '그림자 일섬': 'slash', '치명 독': 'slash', '이중 자상': 'thrust', '그림자 이동': 'veil', '처형 판결': 'slash',
    },
    레인저: {
        연속사격: 'shoot', 폭발화살: 'shoot', 저격: 'shoot', '빙결 화살': 'shoot', 독화살: 'shoot', '독수리의 눈': 'power', '폭풍 화살비': 'rain',
    },
    성직자: {
        '신성 광선': 'bolt', 정화: 'burst', '공포 유발': 'hex', '신성한 보호막': 'guard', '성스러운 빛': 'burst', '기적의 손길': 'heal',
    },
    팔라딘: {
        '신성 강타': 'smash', '성스러운 방패': 'guard', '신의 심판': 'fall', '정화의 빛': 'burst', '성스러운 폭풍': 'burst', '빛의 장벽': 'guard',
        '기적의 부활': 'heal', '천상의 포화': 'fall',
    },
    '드래곤 나이트': {
        '용의 포효': 'burst', '혈룡 광란': 'power', '용왕의 노여움': 'smash', '파멸의 쐐기': 'thrust', '용린의 방패': 'guard', '불꽃 숨결': 'bolt', '용사의 계승': 'power',
    },
    대마법사: {
        '오메가 메테오': 'fall', '시간 정지': 'hex', 대소멸: 'burst', '마나 폭풍': 'burst', '원소의 심판': 'fall', '차원의 균열': 'burst', '대마법사의 위엄': 'power',
    },
    '그림자 주군': {
        '신의 일격': 'thrust', '그림자 군주': 'veil', '허무의 각': 'slash', '독의 예술': 'slash', '심연의 계단': 'slash', '그림자 복제': 'power', '무한 연격': 'slash',
    },
    무당: {
        '저주의 낙인': 'burst', '영혼 소환': 'bolt', '역병의 안개': 'burst', '혼의 흡수': 'drain', '죽음의 낫': 'slash', '공허의 문': 'flee',
    },
    시간술사: {
        '시간 가속': 'power', '시간 역행': 'power', '시간 파열': 'burst', '시간 결빙': 'burst', '순간 이동': 'flee', '인과율 조작': 'bolt', '시간 붕괴': 'burst',
    },
    '사냥의 군주': {
        '신성 화살비': 'rain', '자연의 가호': 'power', '천지의 화살': 'shoot', 독폭탄: 'bolt', '바람의 화살': 'shoot', '수호 동물': 'guard', '대지의 화살': 'shoot',
    },
};

/** 특성 기술(`data/traits.ts`) */
export const TRAIT_SKILL_MOTION: MotionTable = {
    '전환 태세': 'power', '파쇄 강타': 'smash', '연쇄 베기': 'slash', '수호 방벽': 'guard',
    '비전 파동': 'burst', '개척자의 호흡': 'power', '혈로 돌파': 'power', '집행 각인': 'burst',
};

/** 무기 마법 기술 — 이름이 '프리셋 · 무기'라 무기의 원소로 고른다(`WEAPON_SKILL_BY_ELEM`과 같은 키). */
export const WEAPON_SKILL_MOTION: MotionTable = {
    화염: 'burst', 냉기: 'burst', 어둠: 'bolt', 빛: 'bolt', 자연: 'burst', 대지: 'burst', 바람: 'bolt', 에테르: 'burst', 물리: 'bolt',
};

/** 일반 공격 — 활을 든 직업만 쏜다. */
const BOW_JOBS: ReadonlySet<string> = new Set(['레인저', '사냥의 군주']);

/** 이번 차례에 실제로 나간 행동 — 차례 해석기(`combatActionTurn`)가 싣는다. */
export interface CombatActSource {
    kind: 'attack' | 'skill' | 'guard';
    skill?: { name?: string; type?: string; fromWeapon?: boolean } | null;
}

/** 효과의 색 — 원소가 있으면 원소, 없으면 분류의 기본색 */
export type SkillTint = 'steel' | 'fire' | 'ice' | 'dark' | 'holy' | 'nature' | 'earth' | 'wind' | 'arcane' | 'blood';

export interface CombatAct {
    motion: SkillMotionId;
    tint: SkillTint;
}

const ELEMENT_TINT: Readonly<Record<string, SkillTint>> = {
    화염: 'fire', 냉기: 'ice', 어둠: 'dark', 빛: 'holy', 자연: 'nature', 대지: 'earth', 바람: 'wind', 에테르: 'arcane', 물리: 'steel',
};
const MOTION_TINT: Readonly<Record<SkillMotionId, SkillTint>> = {
    slash: 'steel', thrust: 'steel', smash: 'earth', shoot: 'steel', rain: 'steel', bolt: 'arcane', fall: 'steel', burst: 'arcane', drain: 'blood',
    heal: 'nature', power: 'fire', guard: 'steel', hex: 'dark', veil: 'dark', flee: 'steel',
};

export const getSkillMotion = (job: string | undefined, skill: CombatActSource['skill']): SkillMotionId | null => {
    if (!skill?.name) return null;
    if (skill.fromWeapon) return WEAPON_SKILL_MOTION[skill.type ?? '물리'] ?? WEAPON_SKILL_MOTION.물리;
    return CLASS_SKILL_MOTION[job ?? '']?.[skill.name] ?? TRAIT_SKILL_MOTION[skill.name] ?? null;
};

/** 이번 차례의 몸짓 — 표에 없는 기술이면 null이고 무대는 예전 동작(때렸으면 베기, 아니면 손 뻗기)으로 그린다. */
export const getCombatAct = (job: string | undefined, source: CombatActSource | null | undefined): CombatAct | null => {
    if (!source) return null;
    if (source.kind === 'attack') return { motion: BOW_JOBS.has(job ?? '') ? 'shoot' : 'slash', tint: 'steel' };
    if (source.kind === 'guard') return { motion: 'guard', tint: 'steel' };
    const motion = getSkillMotion(job, source.skill);
    return motion ? { motion, tint: ELEMENT_TINT[source.skill?.type ?? ''] ?? MOTION_TINT[motion] } : null;
};
