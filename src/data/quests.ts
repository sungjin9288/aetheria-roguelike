// 초반 임무 보상 경험의 상한(받을 수 있는 레벨별) — 큰 임무 하나가 여러 레벨을 한 번에 올리지 않게 한다(slice 17 · 52).
// 2026-11 E4(소유자 결정 2026-11-24 "첫 전직까지 절반으로 줄임"): 1 · 2단(40 · 60)을 150 · 300으로 올렸고 그 단의 임무는
//   모두 상한값을 준다(80 · 1 · 110 = 150, 2 · 8 · 14 = 300). 첫 전직의 레버는 이 두 단 하나다 — 적 경험 · 경험 곡선 ·
//   초반 전투 경험 60% · 수령 완화(`getPacedQuestClaimExp`)는 그대로(Wave 53 · 60). 사망하면 임무를 다시 받아 다시 오르기도
//   같이 빨라진다(소유자 수용). 3단부터는 그대로다. 측정은 원장 §185, 계약은 `tests/first-class-change-quest-exp-contract.test.js`.
const EARLY_QUEST_EXP_CAP_BY_MIN_LEVEL: Record<number, number> = Object.freeze({
    1: 150,
    2: 300,
    3: 80,
    4: 105,
    5: 140,
    6: 180,
    7: 225,
    8: 280,
    9: 350,
    10: 440,
});

import type { Quest, Achievement } from '../types/quest.js';

const paceEarlyQuestReward = (quest: Quest): Quest => {
    const exp = quest?.reward?.exp;
    const minLv = Number(quest?.minLv || 0);
    const cap = EARLY_QUEST_EXP_CAP_BY_MIN_LEVEL[minLv];

    if (typeof exp !== 'number' || !Number.isFinite(exp) || exp <= 0 || !cap || exp <= cap) {
        return quest;
    }

    return {
        ...quest,
        reward: {
            ...quest.reward,
            exp: cap,
        },
    };
};

export const EARLY_QUEST_EXP_CAPS = EARLY_QUEST_EXP_CAP_BY_MIN_LEVEL;
export const FIRST_STORY_QUEST_ID = 80;

// H5(d) (Wave 3 감사): 레벨 목표 target 표기 통일.
//   퀘스트는 'Level', 업적은 'level'을 쓰고 있었고 두 계통이 각자의 분기에서 따로
//   동작했다(퀘스트: questProgress.syncQuestProgress, 업적: gameUtils
//   .getAchievementCurrentValue). 동작은 정상이었지만 같은 의미의 키가 두 표기로
//   갈려 있어 소문자 'level'로 통일했다 — 데이터와 모든 소비처를 같은 커밋에서 맞춘다.
const RAW_QUESTS: Quest[] = [
    // ── 초반 퀘스트 (Lv 1-10) ────────────────────────────────────────────────
    { id: 1,  title: '슬라임 소탕',      desc: '슬라임 3마리 처치',       target: '슬라임',      goal: 3,  reward: { exp: 150,  gold: 100 },           minLv: 1 },
    { id: 2,  title: '멧돼지 사냥',      desc: '멧돼지 5마리 처치',       target: '멧돼지',      goal: 5,  reward: { exp: 300,  gold: 150 },           minLv: 2 },
    { id: 3,  title: '평원의 코볼트',    desc: '코볼트 5마리 처치',       target: '코볼트',      goal: 5,  reward: { exp: 300,  gold: 500,  item: '강철 롱소드' }, minLv: 3 },
    { id: 4,  title: '숲의 해충',        desc: '거미떼 8마리 처치',       target: '거미떼',      goal: 8,  reward: { exp: 200,  gold: 250,  item: '해독제' },      minLv: 3 },
    { id: 5,  title: '호수의 수호자',    desc: '물의 정령 5마리 처치',    target: '물의 정령',   goal: 5,  reward: { exp: 350,  gold: 400,  item: '마나 결정' },   minLv: 5 },
    { id: 6,  title: '폐허 탐험',        desc: '해골 병사 10마리 처치',   target: '해골 병사',   goal: 10, reward: { exp: 500,  gold: 600 },           minLv: 5 },
    { id: 7,  title: '광산 정화',        desc: '광석골렘 5마리 처치',     target: '광석골렘',    goal: 5,  reward: { exp: 600,  gold: 700,  item: '미스릴 원석' }, minLv: 8 },
    { id: 8,  title: '늑대 무리 토벌',   desc: '늑대 8마리 처치',         target: '늑대',        goal: 8,  reward: { exp: 300,  gold: 200 },           minLv: 2 },
    { id: 9,  title: '들개 퇴치',        desc: '들개 6마리 처치',         target: '들개',        goal: 6,  reward: { exp: 120,  gold: 180 },           minLv: 3 },
    { id: 10, title: '전직의 자격 (1차)',desc: '레벨 5 달성',             target: 'level',       goal: 5,  reward: { exp: 0,    gold: 1000 },          minLv: 4 },
    { id: 14, title: '독버섯 제거',      desc: '독버섯 10마리 처치',      target: '독버섯',      goal: 10, reward: { exp: 300,  gold: 220,  item: '해독제' },      minLv: 2 },
    { id: 15, title: '거대 벌레 퇴치',   desc: '거대 사슴벌레 5마리 처치',     target: '거대 사슴벌레', goal: 5, reward: { exp: 200, gold: 280 },            minLv: 3 },
    { id: 16, title: '숲 요정의 위협',   desc: '숲 요정 8마리 처치',      target: '숲 요정',     goal: 8,  reward: { exp: 280,  gold: 350,  item: '요정의 날개' }, minLv: 4 },
    { id: 17, title: '평원 정화',        desc: '평원 도적 5마리 처치',    target: '평원 도적',   goal: 5,  reward: { exp: 250,  gold: 320 },           minLv: 4 },
    { id: 18, title: '호수 님프 조사',   desc: '수련 님프 6마리 처치',    target: '수련 님프',   goal: 6,  reward: { exp: 300,  gold: 400 },           minLv: 5 },

    // ── 중반 퀘스트 (Lv 10-25) ───────────────────────────────────────────────
    { id: 11, title: '동굴 트롤 토벌',   desc: '동굴 트롤 5마리 처치',    target: '동굴 트롤',   goal: 5,  reward: { exp: 800,  gold: 1000, item: '전투도끼' },    minLv: 10 },
    { id: 12, title: '사막의 무법자',    desc: '사막도적 10마리 처치',    target: '사막도적', location: '피라미드', goal: 10, reward: { exp: 1000, gold: 1500, item: '암살자의 단검' }, minLv: 20 },
    { id: 13, title: '화염의 시련',      desc: '화염 정령 10마리 처치',   target: '화염 정령',   goal: 10, reward: { exp: 1200, gold: 1800, item: '화염의 결정' }, minLv: 15 },
    { id: 19, title: '고블린 소탕',      desc: '고블린 12마리 처치',      target: '고블린',      goal: 12, reward: { exp: 700,  gold: 900 },            minLv: 6 },
    { id: 20, title: '석상의 비밀',      desc: '석상 가디언 4마리 처치',  target: '석상 가디언', goal: 4,  reward: { exp: 900,  gold: 1100 },           minLv: 8 },
    { id: 21, title: '폐허 구울 처치',   desc: '폐허 구울 8마리 처치',    target: '폐허 구울',   goal: 8,  reward: { exp: 850,  gold: 1000 },           minLv: 7 },
    { id: 22, title: '다크 엘프 추적',   desc: '다크 엘프 6마리 처치',    target: '다크 엘프',   goal: 6,  reward: { exp: 1100, gold: 1300, item: '엘프의활' }, minLv: 12 },
    { id: 23, title: '박쥐 퇴치',        desc: '광산 박쥐 15마리 처치',   target: '광산 박쥐',   goal: 15, reward: { exp: 600,  gold: 700 },            minLv: 8 },
    { id: 24, title: '수정 정령 채집',   desc: '결정 정령 8마리 처치',    target: '결정 정령',   goal: 8,  reward: { exp: 900,  gold: 1200, item: '마나 결정' },   minLv: 12 },
    { id: 25, title: '화염 사원 조사',   desc: '화염 사제 6마리 처치',    target: '화염 사제',   goal: 6,  reward: { exp: 1300, gold: 1600, item: '화염의 결정' },   minLv: 18 },
    { id: 26, title: '피라미드의 비밀',  desc: '미라 15마리 처치',        target: '미라',        goal: 15, reward: { exp: 1500, gold: 2000, item: '저주해제 주문서' }, minLv: 20 },
    { id: 27, title: '얼음 성채 정복',   desc: '얼음 거인 5마리 처치',    target: '얼음 거인',   goal: 5,  reward: { exp: 2000, gold: 2500, item: '냉기의 결정' }, minLv: 20 },
    { id: 28, title: '설원 수호자',      desc: '서리 늑대 10마리 처치',   target: '서리 늑대',   goal: 10, reward: { exp: 1800, gold: 2200 },            minLv: 22 },
    { id: 135, title: '사막도적 소탕',     desc: '피라미드의 사막도적 8명을 처치하세요',      target: '사막도적', location: '피라미드', goal: 8, reward: { exp: 2000, gold: 2600, item: '그림자 망토' }, minLv: 23 },
    { id: 136, title: '황금 골렘 격파',   desc: '고대 보물고의 황금 골렘 6기를 파괴하세요', target: '황금 골렘', location: '고대 보물고', goal: 6, reward: { exp: 2400, gold: 3000, item: '마나 결정' }, minLv: 25 },
    { id: 137, title: '보물고 미믹 퇴치', desc: '고대 보물고의 미믹 5마리를 처치하세요',    target: '미믹', location: '고대 보물고', goal: 5, reward: { exp: 2600, gold: 3500, item: '잊혀진 열쇠' }, minLv: 26 },
    { id: 29, title: '탑 수호자 격파',   desc: '탑 수호자 5마리 처치',    target: '탑 수호자',   goal: 5,  reward: { exp: 2200, gold: 2800, item: '현자의 예복' }, minLv: 25 },
    // 2026-10 Wave 64 (원장 §65, 소유자 결정 "각각의 목표"): 100(전직의 자격 (2차))과 같은 '레벨 30 달성'이었다 — 100은 전직
    //   시리즈(10 · 100 · 101)라 레벨을 맡고, 30은 어느 임무도 목표로 삼지 않던 기계 폐도의 보스를 맡는다. 수락 레벨은 기계 폐도에
    //   걸어 들어갈 수 있는 레벨(경로 게이트 35 — 선언 레벨은 28)이다: 레벨 임무의 29를 남기면 받아 두고 여섯 레벨 동안 진행할 수 없다.
    { id: 30, title: '영웅의 길',        desc: '기계 폐도의 프로토타입 제로를 처치한다', target: '프로토타입 제로', location: '기계 폐도', goal: 1, reward: { exp: 0, gold: 5000 }, minLv: 35 },

    // ── 고급 퀘스트 (Lv 25-40) ───────────────────────────────────────────────
    { id: 31, title: '용의 둥지 습격',   desc: '레드 드래곤 처치',        target: '레드 드래곤', goal: 1,  reward: { exp: 5000,  gold: 8000,  item: '용의 심장' },  minLv: 25 },
    // 2026-10 Wave 64 (원장 §65): 이야기 83(얼음의 저주)과 같은 '마녀 1회'였다 — 83이 1회를 맡고 토벌은 3회다(마녀는 빙하 심연의 일반 조우라 반복된다).
    { id: 32, title: '빙결의 마녀 토벌', desc: '빙결의 마녀 3회 처치',    target: '빙결의 마녀', location: '빙하 심연', goal: 3, reward: { exp: 6000, gold: 10000, item: '현자의 예복' }, minLv: 35 },
    { id: 33, title: '암흑 성 침공',     desc: '데스나이트 10마리 처치',  target: '데스나이트', location: '암흑 성', goal: 10, reward: { exp: 4000, gold: 6000, item: '암흑의 대검' }, minLv: 35 },
    { id: 34, title: '리치 처단',        desc: '리치 처치',               target: '리치',        goal: 1,  reward: { exp: 7000,  gold: 12000, item: '혼돈의 지팡이' }, minLv: 35 },
    { id: 35, title: '뱀파이어 박멸',    desc: '뱀파이어 5마리 처치',     target: '뱀파이어', location: '암흑 성', goal: 5, reward: { exp: 5500, gold: 7500 }, minLv: 35 },
    { id: 36, title: '감옥 해방',        desc: '고문관 8마리 처치',       target: '고문관', location: '어둠의 지하 감옥', goal: 8, reward: { exp: 4500, gold: 6500, item: '분노의 물약' }, minLv: 42 },
    { id: 37, title: '타락 기사 토벌',   desc: '타락 기사 5마리 처치',    target: '타락 기사', location: '어둠의 지하 감옥', goal: 5, reward: { exp: 5000, gold: 7000 }, minLv: 42 },
    { id: 38, title: '기계 폐도 봉쇄',   desc: '강철 자동인형 12마리 처치', target: '강철 자동인형', goal: 12, reward: { exp: 12000, gold: 18000, item: '기계 코어' }, minLv: 30 },
    { id: 39, title: '전류 추적자 격파', desc: '전류 추적자 10마리 처치', target: '전류 추적자', goal: 10, reward: { exp: 10000, gold: 14000 },           minLv: 30 },

    // ── 최종 퀘스트 (Lv 40+) ─────────────────────────────────────────────────
    { id: 40, title: '마왕의 사도 척결', desc: '마왕의 사도 10마리 처치', target: '마왕의 사도', location: '마왕성', goal: 10, reward: { exp: 8000, gold: 15000 }, minLv: 48 },
    { id: 41, title: '타락한 천사',      desc: '타락한 천사 처치',        target: '타락한 천사', location: '마왕성', goal: 1, reward: { exp: 10000, gold: 20000, item: '천상의갑주' }, minLv: 48 },
    { id: 42, title: '천공의 균열',      desc: '성운 감시자 8마리 처치',  target: '성운 감시자', location: '천공 정원', goal: 8, reward: { exp: 15000, gold: 22000, item: '천공 결정' }, minLv: 40 },
    { id: 43, title: '심해 추락자',      desc: '심연 크라켄 처치',        target: '심연 크라켄', location: '심해 회랑', goal: 1, reward: { exp: 18000, gold: 26000, item: '청해 단검' }, minLv: 52 },
    { id: 44, title: '에테르 붕괴 저지', desc: '차원 파쇄자 처치',        target: '차원 파쇄자', location: '에테르 관문', goal: 1, reward: { exp: 22000, gold: 32000, item: '심연 파쇄창' }, minLv: 68 },
    { id: 45, title: '영겁의 문',        desc: '영겁의 수문장 처치',      target: '영겁의 수문장', location: '에테르 관문', goal: 1, reward: { exp: 24000, gold: 35000, item: '성광 방벽' }, minLv: 68 },
    { id: 46, title: '천공의 계승자',    desc: '에테르 드래곤 처치',      target: '에테르 드래곤', location: '에테르 관문', goal: 1, reward: { exp: 30000, gold: 42000, item: '에테르 세이버' }, minLv: 68 },
    { id: 47, title: '차원 마왕 격파',   desc: '차원 마왕 처치',          target: '차원 마왕', location: '차원의 틈새', goal: 1, reward: { exp: 35000, gold: 50000, item: '어둠의 정수' }, minLv: 75 },
    { id: 99, title: '마왕 토벌',         desc: '최종 보스 마왕 처치',     target: '마왕',        goal: 1,  reward: { exp: 50000, gold: 99999, item: '성검 에테르니아' }, minLv: 50 },

    // ── 추가 킬 퀘스트 (전용 몬스터) ───────────────────────────────────────
    // 초반 (Lv 1-10)
    { id: 110, title: '거미떼 퇴치',            desc: '숲을 위협하는 거미떼를 처치하세요',                target: '거미떼',        goal: 10, reward: { exp: 200,   gold: 500 },                          minLv: 1 },
    { id: 111, title: '멧돼지 사냥 (대규모)',    desc: '평원의 멧돼지를 대규모로 사냥하세요',             target: '멧돼지',        goal: 8,  reward: { exp: 250,   gold: 600 },                          minLv: 3 },
    { id: 112, title: '머맨 토벌',              desc: '호수에 출몰하는 머맨을 처치하세요',               target: '머맨',          goal: 8,  reward: { exp: 300,   gold: 700 },                          minLv: 5 },
    { id: 113, title: '유령 기사 퇴치',         desc: '폐허를 떠도는 유령 기사를 처치하세요',            target: '유령 기사',     goal: 6,  reward: { exp: 350,   gold: 800 },                          minLv: 5 },
    { id: 114, title: '광석골렘 파괴',          desc: '버려진 광산의 광석골렘 8기를 파괴하세요',          target: '광석골렘', location: '버려진 광산', goal: 8, reward: { exp: 400, gold: 900 }, minLv: 8 },

    // 중반 (Lv 10-25)
    { id: 115, title: '수정 골렘 정화',         desc: '동굴의 수정 골렘을 정화하세요',                   target: '수정 골렘',     goal: 10, reward: { exp: 600,   gold: 1200 },                         minLv: 12 },
    { id: 116, title: '동굴 트롤 소탕',         desc: '어둠의 동굴에서 동굴 트롤 8마리를 처치하세요',     target: '동굴 트롤', location: '어둠의 동굴', goal: 8, reward: { exp: 700, gold: 1500 }, minLv: 10 },
    { id: 117, title: '암흑 마법사 처단',       desc: '위험한 암흑 마법사를 처단하세요',                 target: '암흑 마법사',   goal: 6,  reward: { exp: 800,   gold: 1800 },                         minLv: 10 },
    { id: 118, title: '화염 정령 소멸',         desc: '화염의 협곡에서 화염 정령 10마리를 처치하세요',   target: '화염 정령', location: '화염의 협곡', goal: 10, reward: { exp: 900, gold: 2000 }, minLv: 15 },
    { id: 119, title: '광풍의 하피 격퇴',       desc: '바람의 고원에서 광풍의 하피 8마리를 처치하세요',  target: '광풍의 하피', location: '바람의 고원', goal: 8, reward: { exp: 750, gold: 1600 }, minLv: 14 },
    { id: 120, title: '고원 그리핀 사냥',       desc: '바람의 고원에서 고원 그리핀 5마리를 처치하세요',  target: '고원 그리핀', location: '바람의 고원', goal: 5, reward: { exp: 1000, gold: 2200 }, minLv: 14 },
    { id: 121, title: '하수도 악어 퇴치',       desc: '하수도의 거대 악어를 퇴치하세요',                 target: '하수도 악어',   goal: 10, reward: { exp: 650,   gold: 1400 },                         minLv: 10 },

    // 고급 (Lv 25-40)
    { id: 122, title: '얼음 정령 파괴',         desc: '북부 설원에서 얼음 정령 12마리를 처치하세요',      target: '얼음 정령', location: '북부 설원', goal: 12, reward: { exp: 1500, gold: 3000 }, minLv: 25 },
    { id: 123, title: '미라 토벌',              desc: '피라미드의 미라 10마리를 처치하세요',              target: '미라', location: '피라미드', goal: 10, reward: { exp: 1800, gold: 3500 }, minLv: 25 },
    { id: 124, title: '강철 자동인형 해체',     desc: '기계 폐도의 강철 자동인형 10기를 해체하세요',     target: '강철 자동인형', location: '기계 폐도', goal: 10, reward: { exp: 2000, gold: 4000 }, minLv: 30 },
    { id: 125, title: '마법 인형 격파',         desc: '고대 마법 탑의 마법 인형 8기를 파괴하세요',        target: '마법 인형', location: '고대 마법 탑', goal: 8, reward: { exp: 1900, gold: 3800 }, minLv: 28 },
    { id: 126, title: '그림자 사냥꾼 추적',     desc: '지하 미궁의 그림자 사냥꾼 6명을 처치하세요',       target: '그림자 사냥꾼', location: '지하 미궁', goal: 6, reward: { exp: 2500, gold: 5000, item: '암살자의 단검' }, minLv: 44 },

    // 최종 (Lv 40+)
    { id: 127, title: '망각의 나가 처치',       desc: '심해 회랑의 망각의 나가 8마리를 처치하세요',       target: '망각의 나가', location: '심해 회랑', goal: 8, reward: { exp: 7000, gold: 12000 }, minLv: 52 },
    { id: 128, title: '에테르 거인 분쇄',       desc: '붕괴된 마법 요새의 에테르 거인 6기를 처치하세요', target: '에테르 거인', location: '붕괴된 마법 요새', goal: 6, reward: { exp: 8000, gold: 14000 }, minLv: 62 },
    { id: 129, title: '차원 균열체 소멸',       desc: '차원의 틈새에서 차원 균열체 5개를 소멸시키세요',   target: '차원 균열체', location: '차원의 틈새', goal: 5, reward: { exp: 14000, gold: 24000 }, minLv: 75 },
    { id: 130, title: '리치 재토벌',            desc: '되살아난 리치를 다시 3번 처치하세요',             target: '리치',          goal: 3,  reward: { exp: 7000,  gold: 15000, item: '혼돈의 로드' },   minLv: 40 },
    { id: 131, title: '데스나이트 토벌',        desc: '암흑 성의 데스나이트 5명을 처치하세요',            target: '데스나이트', location: '암흑 성', goal: 5, reward: { exp: 4500, gold: 9000 }, minLv: 42 },

    // 신규 지역 — 세계수 숲 / 고대 신전 도시 / 차원의 균열 전초기지 (Lv 38-62)
    { id: 140, title: '세계수 수호자 사냥',     desc: '세계수 숲의 세계수 수호자 8명을 처치하세요',       target: '세계수 수호자', location: '세계수 숲', goal: 8, reward: { exp: 3000, gold: 5000 }, minLv: 38 },
    { id: 141, title: '자연의 정령 정화',       desc: '세계수 숲의 자연의 정령 12명을 정화하세요',        target: '자연의 정령', location: '세계수 숲', goal: 12, reward: { exp: 4500, gold: 7500 }, minLv: 38 },
    { id: 142, title: '타락한 세계수 영혼 토벌', mark: 'boss', desc: '세계수 숲을 오염시킨 타락한 세계수 영혼을 토벌하세요', target: '타락한 세계수 영혼', location: '세계수 숲', goal: 1, reward: { exp: 10000, gold: 15000, item: '세계수의 지팡이' }, minLv: 38 },
    { id: 143, title: '신전 경비병 소탕',       desc: '고대 신전 도시의 신전 경비병 10명을 처치하세요',  target: '신전 경비병', location: '고대 신전 도시', goal: 10, reward: { exp: 5000, gold: 9000 }, minLv: 50 },
    { id: 144, title: '시간 파편체 분쇄',       desc: '고대 신전 도시의 시간 파편체 8개를 분쇄하세요',     target: '시간 파편체', location: '고대 신전 도시', goal: 8, reward: { exp: 5500, gold: 10000 }, minLv: 50 },
    { id: 145, title: '수호신의 사도 처치', mark: 'boss', desc: '고대 신전 도시를 지배하는 수호신의 사도를 처치하세요', target: '수호신의 사도', location: '고대 신전 도시', goal: 1, reward: { exp: 15000, gold: 22000, item: '성스러운 창' }, minLv: 50 },
    { id: 146, title: '차원 보병 격멸',         desc: '차원의 균열 전초기지의 차원 보병 8명을 격멸하세요', target: '차원 보병', location: '차원의 균열 전초기지', goal: 8, reward: { exp: 9000, gold: 15000 }, minLv: 62 },
    { id: 147, title: '에테르 돌격대 소탕',     desc: '차원의 균열 전초기지의 에테르 돌격대 10명을 소탕하세요', target: '에테르 돌격대', location: '차원의 균열 전초기지', goal: 10, reward: { exp: 11000, gold: 18000 }, minLv: 62 },
    { id: 148, title: '균열의 사령관 격파', mark: 'boss', desc: '차원의 균열 전초기지에서 균열의 사령관을 격파하세요', target: '균열의 사령관', location: '차원의 균열 전초기지', goal: 1, reward: { exp: 20000, gold: 30000, item: '균열 차단 방패' }, minLv: 62 },

    // 보스 챌린지
    { id: 132, title: '하수도 여왕 처치', mark: 'boss',      desc: '하수도의 여왕을 처치하세요',       target: '하수도의 여왕',     goal: 1, reward: { exp: 2000,  gold: 3000 },                         minLv: 10 },
    { id: 133, title: '전초기지 사령관 격파', mark: 'boss',  desc: '전초기지 사령관을 격파하세요',     target: '전초기지 사령관',   goal: 1, reward: { exp: 3000,  gold: 5000 },                         minLv: 18 },
    { id: 134, title: '기계 장군 파괴', mark: 'boss', desc: '기계 폐도의 기계 장군을 파괴하세요', target: '기계 장군', location: '기계 폐도', goal: 1, reward: { exp: 6000, gold: 12000, item: '기계 코어' }, minLv: 35 },

    // ── 직업/빌드 특화 퀘스트 ────────────────────────────────────────────────
    { id: 60, title: '대장장이의 의뢰',      type: 'craft',           desc: '아이템 3개 제작',              target: 'crafts',             goal: 3,  reward: { exp: 3000,  gold: 5000,  item: '강화 재료' }, minLv: 10 },
    { id: 61, title: '탐험가의 기록',        type: 'explore_count',   desc: '20번 탐험',                    target: 'explores',           goal: 20, reward: { exp: 5000,  gold: 3000 }, minLv: 5 },
    // cycle 368: threshold: 0.2 redundant default 제거 — questProgress.ts:41
    //   `questData.threshold || 0.2` fallback과 동일.
    { id: 62, title: '생존의 의지',          type: 'survive_low_hp',  desc: '생명 20% 이하에서 승리 5회',     target: 'lowHpWins',          goal: 5, reward: { exp: 8000, gold: 6000, item: '엘릭서' }, minLv: 15 },
    { id: 63, title: '맨몸의 용사',          type: 'survive_low_hp',  desc: '생명 10% 이하에서 승리 3회',     target: 'lowHpWins',          threshold: 0.1, goal: 3, reward: { exp: 12000, gold: 10000, item: '엘릭서' }, minLv: 25 },
    // 2026-10 Wave 64 (원장 §65, 소유자 결정 "각각의 목표"): 200(대륙의 발자취)과 같은 '누적 탐험 50회'였다 — 제목대로 누적 골드다.
    //   목표 10만: 1회차 자연 플레이(5경로 × 12시드)에서 누적 골드가 10만에 닿는 레벨은 중앙값 26(p10 15 · p90 36)이고,
    //   수락 레벨 20에 이미 채워진 경우는 60회 중 9회다(이전 '누적 탐험 50회'는 Lv20 탐험 중앙값 260이라 사실상 전부 수락 즉시 완료).
    { id: 64, title: '황금 수집가',          type: 'gold_earned',     desc: '누적 골드 100000 달성',        target: 'total_gold',         goal: 100000, reward: { exp: 10000, gold: 15000 }, minLv: 20 },
    { id: 65, title: '장인의 길',            type: 'craft',           desc: '아이템 10개 제작',             target: 'crafts',             goal: 10, reward: { exp: 15000, gold: 20000, item: '강화 재료' }, minLv: 25 },
    { id: 66, title: '현상금 사냥꾼',        type: 'bounty_count',    desc: '현상수배 5건 완료',            target: 'bountiesCompleted',  goal: 5,  reward: { exp: 10000, gold: 15000 }, minLv: 10 },
    { id: 67, title: '전설의 사냥꾼',        type: 'bounty_count',    desc: '현상수배 15건 완료',           target: 'bountiesCompleted',  goal: 15, reward: { exp: 25000, gold: 40000, item: '그림자 망토' }, minLv: 25 },
    { id: 68, title: '파쇄 전술 훈련',       type: 'build_victory',   buildTag: 'crusher',  buildLabel: '양손 파쇄',  desc: '양손 파쇄 성향으로 전투 4회 승리', objective: '양손 파쇄 성향으로 전투 4회 승리', target: 'crusher', goal: 4, reward: { exp: 7000, gold: 8500 }, minLv: 8 },
    { id: 69, title: '연계 추격 실습',       type: 'build_victory',   buildTag: 'dual',     buildLabel: '쌍수 연격',  desc: '쌍수 연격 성향으로 전투 5회 승리', objective: '쌍수 연격 성향으로 전투 5회 승리', target: 'dual', goal: 5, reward: { exp: 8500, gold: 9000 }, minLv: 10 },
    { id: 70, title: '방벽 유지 규율',       type: 'build_victory',   buildTag: 'fortress', buildLabel: '방패 요새',  desc: '방패 요새 성향으로 전투 4회 승리', objective: '방패 요새 성향으로 전투 4회 승리', target: 'fortress', goal: 4, reward: { exp: 9000, gold: 9500 }, minLv: 12 },
    { id: 71, title: '비전 공명 관측',       type: 'build_victory',   buildTag: 'arcane',   buildLabel: '비전 공명',  desc: '비전 공명 성향으로 전투 4회 승리', objective: '비전 공명 성향으로 전투 4회 승리', target: 'arcane', goal: 4, reward: { exp: 9500, gold: 10000 }, minLv: 12 },
    { id: 72, title: '개척자의 현장 기록',   type: 'discovery_count', buildTag: 'explorer', buildLabel: '탐험 수집가', desc: '새 지역 6곳 발견', objective: '새 지역 6곳 발견', target: 'discoveries', goal: 6, reward: { exp: 10000, gold: 11000 }, minLv: 10 },
    { id: 73, title: '마스터 크래프터',      type: 'craft',           desc: '아이템 25개 제작',             target: 'crafts',             goal: 25, reward: { exp: 30000, gold: 40000, item: '강화 재료' }, minLv: 40 },
    { id: 74, title: '탐험의 극한',          type: 'explore_count',   desc: '100번 탐험',                   target: 'explores',           goal: 100, reward: { exp: 20000, gold: 30000 }, minLv: 30 },
    { id: 75, title: '전설의 경계인',        type: 'survive_low_hp',  desc: '생명 5% 이하에서 승리 1회',      target: 'lowHpWins',          threshold: 0.05, goal: 1, reward: { exp: 20000, gold: 25000, item: '엘릭서' }, minLv: 35 },
    { id: 76, title: '끝없는 현상금',        type: 'bounty_count',    desc: '현상수배 30건 완료',           target: 'bountiesCompleted',  goal: 30, reward: { exp: 50000, gold: 80000, item: '영웅의 물약' }, minLv: 40 },

    // ── 스토리 퀘스트 ─────────────────────────────────────────────────────────
    // 레벨은 도전 가능 시점, prerequisiteQuestId는 실제 서사 순서를 책임진다.
    // 2026-10 Wave 74 (소유자 결정 "8장 · 최대 공백 약 7.6시간"): 이야기가 Lv19 → 37(21h) · Lv37 → 48(38h) 동안
    //   비어 있었다(원장 §75.1). 그 사이에 8장(207 ~ 214, Lv26 · 31 · 35 · 41 · 43 · 45 · 46 · 47)을 넣었고 각 장은
    //   그 구간의 보스로 끝난다: 용의 둥지 → 저주받은 묘지 → 기계 폐도 → 빙하 심연 → 용암 지대 → 폭풍의 고원 →
    //   천공 정원 → 암흑 성 → 마왕성. 구역 보스(여정당 한 번)를 노리는 장은 임무를 받기 전에 그 보스를 잡았어도
    //   다시 도전할 수 있다(`isAreaBossChallengeable`) — 그렇지 않으면 본편 사슬이 그 여정 안에서 막힌다.
    { id: FIRST_STORY_QUEST_ID, title: '첫 번째 여정', desc: '고요한 숲을 처음 탐험한다', type: 'explore_count', target: 'explores', location: '고요한 숲', goal: 1, reward: { exp: 150, gold: 200 }, minLv: 1 },
    { id: 81, title: '폐허의 진실',  desc: '잊혀진 폐허에서 10번 탐험',      type: 'explore_count', target: 'explores', location: '잊혀진 폐허', goal: 10, reward: { exp: 2000, gold: 2000 },           minLv: 5,  prerequisiteQuestId: 80 },
    { id: 82, title: '불꽃의 시험',  desc: '화염의 협곡에서 화염 정령 5마리를 처치한다', target: '화염 정령', location: '화염의 협곡', goal: 5, reward: { exp: 3000, gold: 3000, item: '화염의 결정' }, minLv: 15, prerequisiteQuestId: 81 },
    { id: 207, title: '용족의 경고',  desc: '용의 둥지에서 화염의 군주를 쓰러뜨려 용족 문자가 경고한 것을 확인한다', target: '화염의 군주', location: '용의 둥지', goal: 1, reward: { exp: 4000, gold: 4000 }, minLv: 26, prerequisiteQuestId: 82 },
    { id: 208, title: '둥지의 주인',  desc: '용의 둥지에서 레드 드래곤 3마리를 쓰러뜨려 둥지가 지키던 것을 찾는다', target: '레드 드래곤', location: '용의 둥지', goal: 3, reward: { exp: 5000, gold: 5000 }, minLv: 31, prerequisiteQuestId: 207 },
    { id: 209, title: '망자의 봉인',  desc: '저주받은 묘지에서 묘지기 네크론을 쓰러뜨려 제국이 묻은 봉인을 확인한다', target: '묘지기 네크론', location: '저주받은 묘지', goal: 1, reward: { exp: 6000, gold: 7000 }, minLv: 35, prerequisiteQuestId: 208 },
    { id: 83, title: '얼음의 저주',  desc: '빙하 심연에서 빙결의 마녀를 처치해 저주의 정체를 밝힌다', target: '빙결의 마녀', location: '빙하 심연', goal: 1, reward: { exp: 8000, gold: 8000, item: '냉기의 결정' }, minLv: 35, prerequisiteQuestId: 84 },
    // Wave 74: minLv 28 → 35 — 선행이 209(저주받은 묘지 Lv35)가 되어 실제 수락은 35부터다(87이 Wave 28에 맞춘 것과 같은 정렬).
    { id: 84, title: '기계의 심장',  desc: '기계 폐도에서 증기 골렘 10기를 쓰러뜨리고 진실을 밝힌다', target: '증기 골렘', location: '기계 폐도', goal: 10, reward: { exp: 12000, gold: 15000, item: '기계 코어' }, minLv: 35, prerequisiteQuestId: 209 },
    { id: 210, title: '빙하의 심장',  desc: '빙하 심연 깊은 곳에서 아이스 드래곤을 쓰러뜨려 남은 기척의 정체를 밝힌다', target: '아이스 드래곤', location: '빙하 심연', goal: 1, reward: { exp: 9000, gold: 10000 }, minLv: 41, prerequisiteQuestId: 83 },
    { id: 211, title: '꺼지지 않는 불', desc: '용암 지대에서 화염 군주 이프리트를 쓰러뜨려 봉인을 녹이는 불씨를 끈다', target: '화염 군주 이프리트', location: '용암 지대', goal: 1, reward: { exp: 10000, gold: 11000 }, minLv: 43, prerequisiteQuestId: 210 },
    { id: 212, title: '폭풍의 날개',  desc: '폭풍의 고원에서 천둥새 제피로스를 쓰러뜨려 폭풍 속에 숨은 길을 찾는다', target: '천둥새 제피로스', location: '폭풍의 고원', goal: 1, reward: { exp: 11000, gold: 12000 }, minLv: 45, prerequisiteQuestId: 211 },
    { id: 213, title: '물든 정원',    desc: '천공 정원에서 타락한 세계수 수호자를 쓰러뜨려 정원을 정화한다', target: '타락한 세계수 수호자', location: '천공 정원', goal: 1, reward: { exp: 12000, gold: 13000 }, minLv: 46, prerequisiteQuestId: 212 },
    { id: 214, title: '혈월의 문',    desc: '암흑 성에서 혈월의 뱀파이어 로드를 쓰러뜨려 결전으로 가는 길을 연다', target: '혈월의 뱀파이어 로드', location: '암흑 성', goal: 1, reward: { exp: 13000, gold: 15000 }, minLv: 47, prerequisiteQuestId: 213 },
    { id: 85, title: '어둠의 근원',  desc: '마왕성에서 마왕의 사도 5명을 처치해 마왕의 계획을 알아낸다', target: '마왕의 사도', location: '마왕성', goal: 5, reward: { exp: 15000, gold: 18000 }, minLv: 48, prerequisiteQuestId: 214 },
    // 2026-09 Wave 28 (D6): 86은 에테르 관문(경로 게이트 68 = 170.23h)이었다 — 본편이 승천 지점(마왕성 48)을
    //   걸쳐 87을 끝내기 전에 마왕 처치마다 계승 제안이 떴다. 체인에 적용한 Wave 15 G1과 같은 기준으로
    //   마왕성(48)의 `지옥의 문지기`(다른 임무 목표와 겹치지 않는 비보스)로 옮겼다. 에테르 관문은 후일담으로 남는다.
    { id: 86, title: '에테르의 균열', desc: '마왕성 깊은 곳에서 균열을 지키는 지옥의 문지기 10기를 쓰러뜨려 균열을 조사한다', target: '지옥의 문지기', location: '마왕성', goal: 10, reward: { exp: 20000, gold: 25000, item: '마나 결정' }, minLv: 48, prerequisiteQuestId: 85 },
    // Wave 28 (D6): minLv 50 → 48 — 마왕성 경로 게이트(= 첫 마왕 처치·계승 제안 지점)와 같은 레벨. 50이던 동안에는
    //   Lv48~49에 마왕을 잡아도 종장 크레딧 없이 계승 제안만 떴다.
    { id: 87, title: '세계의 끝',    desc: '마왕성에서 마왕을 쓰러뜨리고 세계를 구한다', target: '마왕', location: '마왕성', goal: 1, reward: { exp: 100000, gold: 100000, item: '성검 에테르니아' }, minLv: 48, prerequisiteQuestId: 86 },

    // ── 심연 퀘스트 라인 ─────────────────────────────────────────────────────
    { id: 88, title: '심연으로의 첫 발걸음', mark: 'abyss', desc: '혼돈의 심연에서 혼돈의 화신을 처치한다', target: '혼돈의 화신', location: '혼돈의 심연', goal: 1, reward: { exp: 30000, gold: 30000, item: '마나 결정' }, minLv: 55 },
    { id: 89, title: '혼돈의 문지기', mark: 'abyss',        desc: '혼돈의 수호자(10층)를 처치하세요', target: '혼돈의 수호자', goal: 1, reward: { exp: 60000, gold: 60000, item: '영웅의 물약' }, minLv: 60 },
    { id: 95, title: '심연의 절반', mark: 'abyss',          desc: '심연의 파수꾼(20층)을 쓰러뜨리세요', target: '심연의 파수꾼', goal: 1, reward: { exp: 100000, gold: 100000, item: '수호의 물약' }, minLv: 65 },
    { id: 96, title: '공허의 문턱', mark: 'abyss',          desc: '무한의 화신(50층)을 정복하세요', target: '무한의 화신', goal: 1, reward: { exp: 200000, gold: 200000, item: '마나 결정' }, minLv: 70 },
    { id: 97, title: '공허의 신 토벌', mark: 'abyss',       desc: '심연 100층의 최종 보스 공허의 신을 처치하세요', target: '공허의 신', goal: 1, reward: { exp: 500000, gold: 500000, item: '어둠의 정수' }, minLv: 75 },
    { id: 98, title: '심연의 사냥꾼', mark: 'abyss',        desc: '심연에서 공허의 짐승 20마리 처치', target: '공허의 짐승', goal: 20, reward: { exp: 80000, gold: 80000 }, minLv: 55 },
    { id: 205, title: '혼돈 속의 생존자', mark: 'abyss',     desc: '심연에서 심연의 수호자 10마리 처치', target: '심연의 수호자', goal: 10, reward: { exp: 50000, gold: 50000, item: '기계 코어' }, minLv: 55 },

    // ── 반복/수집 퀘스트 ─────────────────────────────────────────────────────
    { id: 90, title: '몬스터 100격파',   desc: '누적 몬스터 100마리 처치', type: 'combat_count', target: 'kills',  goal: 100,  reward: { exp: 5000,  gold: 10000 },           minLv: 10 },
    { id: 91, title: '몬스터 500격파',   desc: '누적 몬스터 500마리 처치', type: 'combat_count', target: 'kills',  goal: 500,  reward: { exp: 20000, gold: 30000, item: '분노의 물약' }, minLv: 25 },
    { id: 92, title: '몬스터 1000격파',  desc: '누적 몬스터 1000마리 처치', type: 'combat_count', target: 'kills', goal: 1000, reward: { exp: 50000, gold: 80000, item: '분노의 물약' }, minLv: 40 },
    { id: 93, title: '보스 사냥꾼',      desc: '보스 몬스터 10회 처치',    type: 'combat_count', target: 'bossKills', goal: 10, reward: { exp: 30000, gold: 50000, item: '영웅의 물약' }, minLv: 25 },
    { id: 94, title: '제작 마스터',      type: 'craft', desc: '총 50회 제작',  target: 'crafts', goal: 50, reward: { exp: 60000, gold: 80000, item: '강화 재료' }, minLv: 50 },
    { id: 206, title: '세계 탐험가',      type: 'explore_count', desc: '총 200번 탐험', target: 'explores', goal: 200, reward: { exp: 40000, gold: 60000, item: '사냥꾼의 외투' }, minLv: 35 },

    // ── 레벨 전직 퀘스트 ─────────────────────────────────────────────────────
    { id: 100, title: '전직의 자격 (2차)',  desc: '레벨 30 달성하여 2차 전직',   target: 'level', goal: 30, reward: { exp: 0, gold: 5000 }, minLv: 29 },
    // Wave 14 F4 (2026-09-19): 퀘스트 101이 가리키던 것을 되찾는다. Wave 13 E1이 3차 전직을
    //   Lv60 → Lv45로 내렸을 때 이 퀘스트는 `goal: 60 / minLv: 59`에 남았고, 게이트를 옮기면
    //   E1의 불변 증명(`cost.gates.quests`)이 흔들리므로 **문구만** '극의 증명'으로 바꿨다.
    //   그 제약은 끝났다 — 100번과 같은 `minLv = goal − 1` 규칙으로 45/44에 맞춘다.
    { id: 101, title: '전직의 자격 (3차)',  desc: '레벨 45 달성하여 3차 전직',   target: 'level', goal: 45, reward: { exp: 0, gold: 20000, item: '영웅의 물약' }, minLv: 44 },
    { id: 102, title: '레벨 50 달성',       desc: '레벨 50 달성',                target: 'level', goal: 50, reward: { exp: 0, gold: 15000, item: '엘릭서' }, minLv: 49 },
    { id: 103, title: '레벨 70 달성',       desc: '레벨 70 달성 — 전설의 영역',  target: 'level', goal: 70, reward: { exp: 0, gold: 50000, item: '영웅의 물약' }, minLv: 69 },
    { id: 104, title: '레벨 80 달성',       desc: '레벨 80 달성 — 초월의 경지',  target: 'level', goal: 80, reward: { exp: 0, gold: 100000, item: '영웅의 물약' }, minLv: 79 },

    // ── Lv65+ 확장 퀘스트 ────────────────────────────────────────────────────
    // Lv65-70 킬 퀘스트 (4개)
    { id: 105, title: '에테르 폐허 정화',       desc: '에테르 폐허의 에테르 방랑자 10명을 처치한다', target: '에테르 방랑자', location: '에테르 폐허', goal: 10, reward: { exp: 14000, gold: 20000 }, minLv: 65 },
    { id: 106, title: '차원의 포식자 사냥',     desc: '공허의 회랑에서 차원의 포식자 8마리를 처치한다', target: '차원의 포식자', location: '공허의 회랑', goal: 8, reward: { exp: 14000, gold: 22000 }, minLv: 70 },
    { id: 107, title: '공허의 감시자 제거',     desc: '공허의 회랑에서 공허의 감시자 10명을 처치한다', target: '공허의 감시자', location: '공허의 회랑', goal: 10, reward: { exp: 16000, gold: 25000 }, minLv: 70 },
    { id: 108, title: '허무의 기사단 섬멸',     desc: '공허의 회랑에서 허무의 기사 12명을 처치한다', target: '허무의 기사', location: '공허의 회랑', goal: 12, reward: { exp: 18000, gold: 28000 }, minLv: 70 },
    // Lv65-70 보스 퀘스트 (3개)
    { id: 109, title: '에테르 심판자 토벌',     desc: '에테르 폐허의 에테르 심판자를 처치한다', target: '에테르 심판자', location: '에테르 폐허', goal: 1, reward: { exp: 30000, gold: 40000 }, minLv: 65 },
    { id: 150, title: '공허의 대행자 격파',     desc: '공허의 회랑에서 공허의 대행자를 처치한다', target: '공허의 대행자', location: '공허의 회랑', goal: 1, reward: { exp: 40000, gold: 55000 }, minLv: 70 },
    { id: 151, title: '종말의 기사 정복',       desc: '종말의 전장에서 종말의 기사를 처치한다', target: '종말의 기사', location: '종말의 전장', goal: 1, reward: { exp: 50000, gold: 70000 }, minLv: 73 },
    // Lv70+ 도전 퀘스트 (3개)
    { id: 152, title: '에테르 폐허 완전 탐험',  desc: '에테르 폐허 20회 탐험',           type: 'explore_count', target: 'explores', location: '에테르 폐허', goal: 20, reward: { exp: 0, gold: 40000, title: '에테르 탐험가' }, minLv: 70 },
    { id: 153, title: '공허의 회랑 정복',       desc: '공허의 회랑 15회 탐험',           type: 'explore_count', target: 'explores', location: '공허의 회랑', goal: 15, reward: { exp: 0, gold: 50000, title: '공허의 방랑자' }, minLv: 70 },
    // 2026-10 Wave 62 (원장 §61.4 C9, 소유자 결정 "목표 1회"): 종말의 기사는 구역 보스라 한 여정에 한 번만 나오고
    //   임무는 여정이 끝나면 사라진다 — "3회 처치"(goal 3)는 1/3을 넘을 수 없었다. 그 결과 151과 목표가 같아졌다.
    // 2026-10 Wave 64 (원장 §65, 소유자 결정 "동일하면 안 됨 — 각각의 목표"): 기사 1회는 151이 맡고, 154는 종말의 전장의
    //   정예(파멸의 기사) 사냥이다. 파멸의 기사는 일반 조우라 여정당 횟수 제한이 없다. 수락 레벨 73은 Wave 63 그대로다.
    { id: 154, title: '종말을 넘어서',          desc: '종말의 전장에서 파멸의 기사 10명을 처치한다', target: '파멸의 기사', location: '종말의 전장', goal: 10, reward: { exp: 100000, gold: 120000, title: '종말의 정복자' }, minLv: 73 },

    // ── cycle 63: 신규 탐험 / 발견 챌린지 (3개) ──────────────────────────────
    // 2026-10 Wave 62 (원장 §61.4 C10, 소유자 결정 "칭호를 준다"): 설명이 약속한 새 칭호 '대륙의 여행자'(titles.ts, questReward 200).
    { id: 200, title: '대륙의 발자취',  type: 'explore_count', desc: '50번 탐험 후 새 칭호 획득', target: 'explores',    goal: 50,  reward: { exp: 8000,  gold: 12000, title: '대륙의 여행자' }, minLv: 5 },
    { id: 201, title: '지도 완성가',    type: 'discovery_count', desc: '15곳 발견', target: 'discoveries', goal: 15, reward: { exp: 25000, gold: 30000, title: '지도 제작자' }, minLv: 25 },
    { id: 202, title: '전설 기록자',    desc: '이번 여정에서 전설 각인 15종 손에 넣기', type: 'signature_collect', target: 'signaturesDiscovered', goal: 15, reward: { exp: 50000, gold: 60000, title: '전설의 기록자' }, minLv: 40 },

    // cycle 76: 도주 카운터 기반 챌린지 퀘스트 — cycle 74에서 stats.escapes 도입.
    // 도주는 "도망"이 아니라 "런 보존" — 위험 인지 + 자원 관리 운영 인정.
    { id: 203, title: '신중한 모험',    type: 'escape_count',     desc: '도주 5회 성공',           target: 'escapes',     goal: 5,  reward: { exp: 1500,  gold: 2500 }, minLv: 5 },
    { id: 204, title: '생존의 기술',    type: 'escape_count',     desc: '도주 20회 성공',          target: 'escapes',     goal: 20, reward: { exp: 6000,  gold: 8000, item: '엘릭서' }, minLv: 15 },
];

export const QUESTS: Quest[] = RAW_QUESTS.map(paceEarlyQuestReward);


export const ACHIEVEMENTS: Achievement[] = [
    // ── 전투 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_first_blood',  title: '첫 번째 피',     desc: '첫 전투 승리',              target: 'kills',      goal: 1,    reward: { gold: 50 } },
    { id: 'ach_kill_10',      title: '초보 사냥꾼',    desc: '몬스터 10마리 처치',        target: 'kills',      goal: 10,   reward: { gold: 200 } },
    { id: 'ach_kill_50',      title: '학살자',         desc: '몬스터 50마리 처치',        target: 'kills',      goal: 50,   reward: { gold: 500 } },
    { id: 'ach_kill_100',     title: '전장의 신',      desc: '몬스터 100마리 처치',       target: 'kills',      goal: 100,  reward: { gold: 2000, item: '중급 체력 물약' } },
    { id: 'ach_kill_300',     title: '피의 군주',      desc: '몬스터 300마리 처치',       target: 'kills',      goal: 300,  reward: { gold: 8000, item: '분노의 물약' } },
    { id: 'ach_kill_500',     title: '대학살자',       desc: '몬스터 500마리 처치',       target: 'kills',      goal: 500,  reward: { gold: 20000, item: '광기의 도끼' } },
    { id: 'ach_kill_1000',    title: '세계의 파괴자',  desc: '몬스터 1000마리 처치',      target: 'kills',      goal: 1000, reward: { gold: 50000, item: '분노의 물약' } },

    // ── 보스 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_boss_first',   title: '용사의 증명',    desc: '보스 첫 처치',              target: 'bossKills',  goal: 1,   reward: { gold: 1000 } },
    { id: 'ach_boss_5',       title: '보스 사냥꾼',    desc: '보스 5회 처치',             target: 'bossKills',  goal: 5,   reward: { gold: 5000, item: '영웅의 물약' } },
    { id: 'ach_boss_10',      title: '전설의 토벌자',  desc: '보스 10회 처치',            target: 'bossKills',  goal: 10,  reward: { gold: 15000, item: '영웅의 물약' } },
    { id: 'ach_boss_25',      title: '신화의 사냥꾼',  desc: '보스 25회 처치',            target: 'bossKills',  goal: 25,  reward: { gold: 40000, item: '분노의 물약' } },

    // ── 골드 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_gold_1000',    title: '저축왕',         desc: '누적 골드 1,000 달성',      target: 'total_gold', goal: 1000,   reward: { item: '하급 체력 물약' } },
    { id: 'ach_gold_10000',   title: '갑부',           desc: '누적 골드 10,000 달성',     target: 'total_gold', goal: 10000,  reward: { item: '엘릭서' } },
    { id: 'ach_gold_50000',   title: '거상',           desc: '누적 골드 50,000 달성',     target: 'total_gold', goal: 50000,  reward: { item: '영웅의 물약' } },
    { id: 'ach_gold_200000',  title: '전설의 재벌',    desc: '누적 골드 200,000 달성',    target: 'total_gold', goal: 200000, reward: { item: '천상의갑주' } },

    // ── 레벨 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_lv_10',        title: '성장의 기쁨',    desc: '레벨 10 달성',              target: 'level',      goal: 10,   reward: { item: '강철 롱소드' } },
    { id: 'ach_lv_20',        title: '성숙한 전사',    desc: '레벨 20 달성',              target: 'level',      goal: 20,   reward: { item: '기사의 흉갑' } },
    { id: 'ach_lv_30',        title: '노련한 모험가',  desc: '레벨 30 달성',              target: 'level',      goal: 30,   reward: { item: '심판자의 검' } },
    { id: 'ach_lv_50',        title: '전설의 경지',    desc: '레벨 50 달성',              target: 'level',      goal: 50,   reward: { item: '천상의갑주' } },
    { id: 'ach_lv_70',        title: '신의 영역',      desc: '레벨 70 달성',              target: 'level',      goal: 70,   reward: { item: '영웅의 물약' } },

    // ── 사망 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_die_1',        title: '죽음의 첫맛',    desc: '처음으로 전사',             target: 'deaths',     goal: 1,   reward: { gold: 100 } },
    { id: 'ach_die_5',        title: '불사조',         desc: '5번 사망 후 재기',          target: 'deaths',     goal: 5,   reward: { gold: 500, item: '영웅의 물약' } },
    { id: 'ach_die_10',       title: '불사조의 환생',  desc: '10번 사망 후 재기',         target: 'deaths',     goal: 10,  reward: { gold: 2000 } },
    { id: 'ach_die_30',       title: '죽음을 놀이로',  desc: '30번 전사',                 target: 'deaths',     goal: 30,  reward: { gold: 5000 } },

    // ── 탐험 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_explore_10',   title: '첫 탐험',        desc: '10번 탐험',                 target: 'explores',   goal: 10,   reward: { gold: 300 } },
    { id: 'ach_explore_50',   title: '탐험가',         desc: '50번 탐험',                 target: 'explores',   goal: 50,   reward: { gold: 1500 } },
    { id: 'ach_explore_100',  title: '베테랑 탐험가',  desc: '100번 탐험',                target: 'explores',   goal: 100,  reward: { gold: 4000, item: '사냥꾼의 외투' } },
    { id: 'ach_explore_500',  title: '세계의 지도자',  desc: '500번 탐험',                target: 'explores',   goal: 500,  reward: { gold: 20000, item: '잊혀진 열쇠' } },
    { id: 'ach_explore_1000', title: '영원한 방랑자',  desc: '1000번 탐험',               target: 'explores',   goal: 1000, reward: { gold: 50000, item: '사냥꾼의 외투' } },

    // ── 제작 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_craft_5',      title: '견습 대장장이',  desc: '아이템 5개 제작',           target: 'crafts',     goal: 5,   reward: { gold: 1000 } },
    { id: 'ach_craft_20',     title: '숙련 대장장이',  desc: '아이템 20개 제작',          target: 'crafts',     goal: 20,  reward: { gold: 5000, item: '강화 재료' } },
    { id: 'ach_craft_50',     title: '장인',           desc: '아이템 50개 제작',          target: 'crafts',     goal: 50,  reward: { gold: 15000, item: '강화 재료' } },
    { id: 'ach_craft_100',    title: '전설의 장인',    desc: '아이템 100개 제작',         target: 'crafts',     goal: 100, reward: { gold: 40000, item: '분노의 물약' } },

    // ── 휴식 업적 ─────────────────────────────────────────────────────────────
    { id: 'ach_rest_10',      title: '여유로운 여행자', desc: '10번 휴식',                target: 'rests',      goal: 10,  reward: { gold: 200 } },
    { id: 'ach_rest_50',      title: '게으른 모험가',  desc: '50번 휴식',                 target: 'rests',      goal: 50,  reward: { gold: 1000 } },

    // ── 현상금 업적 ──────────────────────────────────────────────────────────
    { id: 'ach_bounty_3',     title: '현상금 입문',    desc: '현상수배 3건 완료',         target: 'bountiesCompleted', goal: 3,  reward: { gold: 2000 } },
    { id: 'ach_bounty_10',    title: '현상금 전문가',  desc: '현상수배 10건 완료',        target: 'bountiesCompleted', goal: 10, reward: { gold: 8000, item: '영웅의 물약' } },
    { id: 'ach_bounty_25',    title: '전설의 사냥꾼',  desc: '현상수배 25건 완료',        target: 'bountiesCompleted', goal: 25, reward: { gold: 25000, item: '영웅의 물약' } },

    // ── 심연 업적 ────────────────────────────────────────────────────────────
    { id: 'ach_abyss_10',      title: '심연 입문',          desc: '혼돈의 심연 10층 도달',   target: 'abyssRecord', goal: 10,  reward: { gold: 5000 } },
    { id: 'ach_abyss_30',      title: '심연 탐험자',        desc: '혼돈의 심연 30층 도달',   target: 'abyssRecord', goal: 30,  reward: { gold: 15000, item: '어둠의 정수' } },
    { id: 'ach_abyss_50',      title: '심연의 지배자',      desc: '혼돈의 심연 50층 도달',   target: 'abyssRecord', goal: 50,  reward: { gold: 40000, item: '어둠의 정수' } },
    { id: 'ach_abyss_100',     title: '허무의 정복자',      desc: '혼돈의 심연 100층 도달',  target: 'abyssRecord', goal: 100, reward: { gold: 100000, item: '어둠의 정수' } },
    { id: 'ach_abyss_200',     title: '심연의 전설',        desc: '혼돈의 심연 200층 도달',  target: 'abyssRecord', goal: 200, reward: { gold: 300000, premiumCurrency: 50 } },
    { id: 'ach_abyss_300',     title: '공허의 군림자',      desc: '혼돈의 심연 300층 도달',  target: 'abyssRecord', goal: 300, reward: { gold: 500000, premiumCurrency: 100 } },

    // ── 유물 업적 ────────────────────────────────────────────────────────────
    { id: 'ach_relic_5',   title: '유물 수집가',  desc: '유물 5개 획득',    target: 'relicCount', goal: 5,   reward: { gold: 3000 } },
    { id: 'ach_relic_15',  title: '유물 학자',    desc: '유물 15개 획득',   target: 'relicCount', goal: 15,  reward: { gold: 10000, item: '잊혀진 열쇠' } },
    { id: 'ach_relic_30',  title: '전설의 수집가',desc: '유물 30개 획득',   target: 'relicCount', goal: 30,  reward: { gold: 30000, item: '강화 재료' } },

    // ── 합성 업적 ────────────────────────────────────────────────────────────
    { id: 'ach_synth_5',   title: '연금술사 입문', desc: '합성 5회 성공',   target: 'synths',     goal: 5,   reward: { gold: 2000 } },
    { id: 'ach_synth_20',  title: '숙련 연금술사', desc: '합성 20회 성공',  target: 'synths',     goal: 20,  reward: { gold: 8000, item: '분노의 물약' } },
    { id: 'ach_synth_50',  title: '대연금술사',    desc: '합성 50회 성공',  target: 'synths',     goal: 50,  reward: { gold: 25000, item: '수호의 물약' } },

    // ── 탐험 지역 업적 ───────────────────────────────────────────────────────
    { id: 'ach_discover_5',  title: '호기심 많은 여행자', desc: '새 지역 5곳 발견',  target: 'discoveries', goal: 5,  reward: { gold: 1000 } },
    { id: 'ach_discover_10', title: '지도 제작자',        desc: '새 지역 10곳 발견', target: 'discoveries', goal: 10, reward: { gold: 5000, item: '잊혀진 열쇠' } },
    { id: 'ach_discover_15', title: '세계를 걷는 자',     desc: '새 지역 15곳 발견', target: 'discoveries', goal: 15, reward: { gold: 15000, item: '잊혀진 열쇠' } },

    // ── 프레스티지 업적 ──────────────────────────────────────────────────────
    { id: 'ach_prestige_1',  title: '최초의 각성',   desc: '첫 번째 계승',   target: 'prestige',   goal: 1, reward: { gold: 10000, item: '마나 결정' } },
    { id: 'ach_prestige_3',  title: '세 번째 윤회',  desc: '세 번째 계승',   target: 'prestige',   goal: 3, reward: { gold: 30000, item: '영웅의 물약' } },
    { id: 'ach_prestige_5',  title: '다섯 번째 환생', desc: '다섯 번째 계승', target: 'prestige',   goal: 5, reward: { gold: 60000, item: '마나 결정' } },

    // ── 특수 업적 ────────────────────────────────────────────────────────────
    { id: 'ach_demon_king',   title: '세계의 구원자',  desc: '마왕을 처치하여 세계를 구함', target: 'demonKingSlain', goal: 1, reward: { gold: 50000, item: '영웅의 물약' } },
    { id: 'ach_demon_king_5', title: '반복된 전설',    desc: '마왕 5회 처치',             target: 'demonKingSlain', goal: 5, reward: { gold: 100000, item: '영웅의 물약' } },

    // ── 전설 수집 업적 (signature 시스템) ────────────────────────────────────
    // 2026-10 Wave 58: "전부 발견"의 목표는 등록된 전설 각인 수(25)다 — 20이던 동안 다섯 종을 남기고 "전부"가
    //   풀렸다. id(`ach_sig_20`)는 세이브의 수령 기록 키라 그대로 둔다. tests/achievement-description-contract.test.js
    { id: 'ach_sig_first',    title: '첫 번째 전설',      desc: '전설 각인 장비 첫 발견',            target: 'signaturesDiscovered', goal: 1,  reward: { gold: 3000, item: '영웅의 물약' } },
    { id: 'ach_sig_5',        title: '전설 수집가',       desc: '전설 각인 장비 5종 발견',          target: 'signaturesDiscovered', goal: 5,  reward: { gold: 15000, item: '엘릭서' } },
    { id: 'ach_sig_10',       title: '전설의 서사',       desc: '전설 각인 장비 10종 발견',         target: 'signaturesDiscovered', goal: 10, reward: { gold: 40000, item: '영웅의 물약' } },
    { id: 'ach_sig_20',       title: '모든 전설의 증인',  desc: '전설 각인 장비 25종 전부 발견',    target: 'signaturesDiscovered', goal: 25, reward: { gold: 150000, item: '영웅의 물약', premiumCurrency: 30 } },
    { id: 'ach_sig_set_1',    title: '세트의 완성',       desc: '전설 각인 세트 1개 완성(구성 장비 전부 발견)', target: 'signatureSetsCompleted', goal: 1, reward: { gold: 25000, item: '영웅의 물약' } },
    { id: 'ach_sig_set_all',  title: '전설의 집대성',     desc: '모든 전설 각인 세트 완성',              target: 'signatureSetsCompleted', goal: 5, reward: { gold: 250000, item: '어둠의 정수', premiumCurrency: 100 } },

    // ── 도주 업적 (cycle 74: stats.escapes 신규 카운터) ───────────────────────
    // 도주는 "겁쟁이"가 아니라 "런 보존" — 위험 인지 + 자원 관리 지표로 인정.
    { id: 'ach_escape_5',  title: '신중한 모험가',  desc: '전투 도주 5회 성공',  target: 'escapes', goal: 5,  reward: { gold: 800 } },
    { id: 'ach_escape_20', title: '생존의 본능',    desc: '전투 도주 20회 성공', target: 'escapes', goal: 20, reward: { gold: 4000, item: '엘릭서' } },
    { id: 'ach_escape_50', title: '회피의 달인',    desc: '전투 도주 50회 성공', target: 'escapes', goal: 50, reward: { gold: 15000, item: '엘릭서' } },

    // ── 연속 처치 업적 (cycle 95: stats.maxKillStreak 신규 카운터) ─────────────
    // killStreak는 휘발성(비전투 30초/사망/도주 리셋)이라 max-ever 누적 필요.
    // BALANCE.KILL_STREAK_TIERS [3,5,10,20]에 맞춘 5/10/20 임계값.
    { id: 'ach_streak_5',  title: '연속 처치 입문',   desc: '5연속 처치 달성',  target: 'maxKillStreak', goal: 5,  reward: { gold: 500 } },
    { id: 'ach_streak_10', title: '광기의 진군',      desc: '10연속 처치 달성', target: 'maxKillStreak', goal: 10, reward: { gold: 3000, item: '분노의 물약' } },
    { id: 'ach_streak_20', title: '학살자',           desc: '20연속 처치 달성', target: 'maxKillStreak', goal: 20, reward: { gold: 12000, item: '영웅의 물약' } },

    // ── 발견 체인 업적 (cycle 102: BALANCE.DISCOVERY_CHAINS 5개 시스템 reflection) ─
    // exploreFlow.checkDiscoveryChains가 즉시 보상은 부여했지만 영구 reflection /
    // achievement reward가 비어있던 자리. 5 chains: fire/frozen/void/ancient/demon.
    { id: 'ach_chain_1',   title: '여정 입문자',      desc: '발견 여정 1개 완료',  target: 'discoveryChains', goal: 1, reward: { gold: 2000 } },
    { id: 'ach_chain_3',   title: '여정 추적자',      desc: '발견 여정 3개 완료',  target: 'discoveryChains', goal: 3, reward: { gold: 8000, item: '엘릭서' } },
    { id: 'ach_chain_all', title: '세계의 비밀 수호자', desc: '발견 여정 5개 모두 완료', target: 'discoveryChains', goal: 5, reward: { gold: 30000, item: '영웅의 물약', premiumCurrency: 20 } },
];
