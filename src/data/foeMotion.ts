import type { SkillTint } from './skillMotion';
import type { MonsterArtName } from './monsterFacing';

/**
 * 몬스터 공격의 몸짓 분류(2026-12-30, docs/design/overhaul-2026-12/SKILL_MOTION_PLAN.md §7) — 종마다 동작 시트의 공격 자세를 보고 적었다.
 * 표시 전용이다: 엔진 · 난수 · 세이브는 이 표를 읽지 않는다. `monsters.ts` 행에 넣지 않는 까닭은 몬스터 데이터가 증빙 · 아트 identity에 고정돼 있어서다.
 * 모든 종이 정확히 한 줄에 있어야 한다 — `tests/foe-motion-contract.test.js`가 빠진 종과 겹친 종을 잡는다.
 */
export const FOE_MOTION_IDS = [
    // 다가와서 닿는다 — 물기 · 할퀴기 · 베기 · 찌르기 · 내려치기 · 들이받기
    'bite', 'claw', 'slash', 'thrust', 'smash', 'ram',
    // 제자리에서 쓴다 — 쏘기 · 마법탄 · 발밑에서 터지기 · 하늘에서 내리꽂히기 · 숨결
    'shoot', 'bolt', 'burst', 'fall', 'breath',
] as const;
export type FoeMotionId = typeof FOE_MOTION_IDS[number];

/** 다가와서 닿는 분류 — 나머지는 제자리에서 쓴다. */
export const FOE_MELEE_MOTIONS: ReadonlySet<string> = new Set<FoeMotionId>(['bite', 'claw', 'slash', 'thrust', 'smash', 'ram']);

export const FOE_MOTION_SPECIES = {
    bite: [
        '늑대', '거미떼', '레드 드래곤', '아이스 드래곤', '공허의 짐승', '미믹', '에테르 드래곤', '어비스 리바이어던', '들개', '거대 거북', '광산 박쥐', '거대 지렁이',
        '박쥐 떼', '거대 지네', '파이어뱃', '화염 와이번', '스노우 울프', '광물 지네', '서리 늑대', '바람 드레이크', '살아있는 마법서', '함정 수호자', '독 지네',
        '뿌리 포식자', '화염 비룡', '용암 거북', '뇌운 와이번', '동굴 박쥐', '에테르 흡수체', '혼돈의 수호자', '하수도 악어', '차원 포식자', '화산 도마뱀', '차원의 포식자',
    ],
    claw: [
        '숲의 정령', '머맨', '화염 정령', '화염의 군주', '스핑크스', '천공 수호조', '폭풍 세이렌', '혼돈의 화신', '폐허 구울', '화염 도마뱀', '미라', '서리 정령', '뱀파이어',
        '타락한 천사', '불꽃 도마뱀', '용암 정령', '얼음 정령', '설인', '마법 인형', '어둠 수호자', '차원 분열체', '차원 마왕', '한 맺힌 망자', '강의 요괴', '흡혼 해골',
        '자연의 정령', '야생 그리핀', '묘지 구울', '유령 군단', '폭풍 그리핀', '봄의 정령', '생체 병기', '오염된 연구원', '혼돈의 추종자', '타락한 세계수 영혼',
        '허무의 전령', '광풍의 하피', '고원 그리핀', '하수도의 여왕', '혈월의 뱀파이어 로드', '변이 실험체', '화염 군주 이프리트', '폭풍 매', '천둥새 제피로스', '공허의 대행자',
    ],
    slash: [
        '고블린', '유령 기사', '데스나이트', '마왕', '심연의 수호자', '성운 감시자', '공허 집행관', '평원 도적', '석상 가디언', '드래곤 나이트', '사막도적', '다크 엘프',
        '탑 수호자', '타락 기사', '공간 파괴자', '저주받은 어부', '마법 감시자', '그림자 사냥꾼', '용병 전사', '왕국 기사', '공허의 군주', '신전 경비병', '저주받은 기사',
        '공허 감시병', '타락한 용사', '파멸의 기사', '바람 추적자', '에테르 잔류체', '차원 사령관', '균열의 사령관', '차원 분열자', '공허의 신', '전초기지 사령관',
        '기계 장군', '망령 기사', '뼈 수집가', '허무의 기사', '종말의 기사',
    ],
    thrust: [
        '코볼트', '해골 병사', '전류 추적자', '해류 파수꾼', '망각의 나가', '차원 파쇄자', '마왕의 사도', '고문관', '원시의 신', '익사한 기사', '황금 왕국 수호자',
        '시간의 파수꾼', '망령 기사단장', '얼음 기사', '차원 방랑자', '차원 보병', '균열 감시자', '전초기지 파수꾼', '에테르 방랑자', '에테르 심판자', '고대 호수의 수호신',
    ],
    smash: [
        '광석골렘', '동굴 트롤', '아누비스 수호자', '황금 골렘', '강철 자동인형', '증기 골렘', '심연 크라켄', '영겁의 수문장', '코볼트 광부', '용암 골렘', '아이스 골렘',
        '지옥의 문지기', '보물사냥꾼', '얼음 거인', '수정 골렘', '수정 지킴이', '화염 골렘', '설원 거인', '사슬 마왕', '감옥 골렘', '에테르 거인', '폭풍 수호자', '번개 골렘',
        '미궁의 마왕', '돌 거인', '탐욕의 상인', '원한의 용사', '세계수 수호자', '고목 골렘', '영겁의 수호신상', '화산 정령', '화산재 골렘', '서리 골렘', '꽃 골렘',
        '붕괴한 수호자', '폭주 자동인형', '허무 집행관', '수호신의 사도', '심연의 파수꾼', '엔트로피 군주', '멸절의 사도', '부식된 기계병', '심연의 크라켄', '오작동 로봇',
        '부식된 골렘', '프로토타입 제로', '마그마 정령', '용암 거인', '붕괴된 수호자',
    ],
    ram: [
        '슬라임', '멧돼지', '빛결 수정체', '거대 사슴벌레', '초록슬라임', '호수 수호자', '성스러운 물고기', '구름 정령', '잉크 슬라임', '마그마 슬라임', '꽃잎 슬라임',
        '실험실 수호자', '최후의 수호자', '에테르 돌격대',
    ],
    shoot: ['뇌운의 사냥꾼'],
    bolt: [
        '물의 정령', '암흑 마법사', '빙결의 마녀', '리치', '폐회로 마도병', '과부하 포격기', '에테르 파편체', '숲 요정', '수련 님프', '프로스트 위치', '암흑 사제', '결정 정령',
        '화염 사제', '눈보라 정령', '마법 구체', '마력 결정체', '하늘 정령', '책의 정령', '사기꾼 마법사', '신성한 제관', '서리 마법사', '해골 마법사', '번개 정령',
        '정원 요정', '공허의 파편', '광풍의 원소', '봄의 여왕', '서리 군주', '공허 포격수', '공허의 심판자', '허무의 황제', '묘지기 네크론', '바람 정령', '에테르 군주',
        '공허의 감시자',
    ],
    burst: [
        '심해 기도사', '화염 감시자', '고대 마법사', '허무의 집행관', '분노한 마구스', '시간 파편체', '망자의 사제', '공허 마법사', '심연의 눈', '종말의 마법사',
        '무한의 화신', '타락한 세계수 수호자', '언데드 마법사', '차원 균열체',
    ],
    fall: [],
    breath: ['독버섯', '종말의 전령', '독안개 요정'],
} as const satisfies Readonly<Record<FoeMotionId, readonly MonsterArtName[]>>;

/** 강타 · 모은 공격이 평소와 다른 종 — 용은 숨결을 내뿜고, 보스는 모은 공격의 이름(`mechanics.charge.name`)대로다. */
export const FOE_HEAVY_MOTION: Readonly<Partial<Record<MonsterArtName, FoeMotionId>>> = {
    '레드 드래곤': 'breath', '아이스 드래곤': 'breath', '에테르 드래곤': 'breath', '어비스 리바이어던': 'breath',
    '화염 와이번': 'breath', '바람 드레이크': 'breath', '뇌운 와이번': 'breath', '화염 비룡': 'breath',
    '화염의 군주': 'burst', '빙결의 마녀': 'burst', '차원 파쇄자': 'burst', '시간의 파수꾼': 'burst', '공허의 군주': 'burst',
    '화염 군주 이프리트': 'burst', '공허의 대행자': 'burst', '고대 호수의 수호신': 'burst',
    스핑크스: 'fall', '아누비스 수호자': 'fall', '원시의 신': 'fall', '천둥새 제피로스': 'fall', '에테르 심판자': 'fall',
    마왕: 'smash', '원한의 용사': 'slash', '프로토타입 제로': 'bolt', '묘지기 네크론': 'slash',
};

const SPECIES_MOTION: ReadonlyMap<string, FoeMotionId> = new Map(
    FOE_MOTION_IDS.flatMap((motion) => FOE_MOTION_SPECIES[motion].map((species): [string, FoeMotionId] => [species, motion])),
);

/** 다가오는 공격에도 색이 드러나는 원소 — 적 공격의 원소는 적 자신의 원소다(`resistance`). 나머지는 분류의 기본색이다. */
const ELEMENT_TINT: Readonly<Record<string, SkillTint>> = { 화염: 'fire', 냉기: 'ice', 어둠: 'dark', 빛: 'holy', 에테르: 'arcane' };
/** 제자리에서 쓰는 공격은 모든 원소의 색을 쓴다. */
const CAST_TINT: Readonly<Record<string, SkillTint>> = { ...ELEMENT_TINT, 자연: 'nature', 대지: 'earth', 바람: 'wind' };

export interface FoeAct {
    motion: FoeMotionId;
    tint: SkillTint;
}

/** 이 적의 이번 공격 — 표에 없는 종이면 null이고 무대는 예전처럼 몸으로 덤비기만 한다. */
export const getFoeAct = (enemy: { baseName?: string; name?: string; resistance?: string | null }, heavy: boolean): FoeAct | null => {
    const species = enemy.baseName || enemy.name || '';
    const motion = (heavy ? FOE_HEAVY_MOTION[species as MonsterArtName] : undefined) ?? SPECIES_MOTION.get(species);
    if (!motion) return null;
    const element = enemy.resistance ?? '';
    const tint = FOE_MELEE_MOTIONS.has(motion)
        ? ELEMENT_TINT[element] ?? (motion === 'smash' || motion === 'ram' ? 'earth' : 'steel')
        : CAST_TINT[element] ?? 'steel';
    return { motion, tint };
};
