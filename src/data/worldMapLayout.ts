/**
 * 세계 지도의 자리(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.6) — 지역마다 [칸(왼쪽 0 ~ 4), 줄(아래 1 ~ 위 14)]. 아래에서 위로 갈수록 깊다.
 * 이어진 지역이 가깝고 길이 덜 엇갈리게 놓은 그림의 자리일 뿐이다 — 길 연결 · 진입 레벨은 `maps.ts`가 소유한다. 지역을 더하면 자리를 함께 적는다(계약이 잡는다).
 */
export const WORLD_MAP_COLS = 5;
export const WORLD_MAP_ROWS = 14;

export const WORLD_MAP_PLACES: Readonly<Record<string, readonly [col: number, row: number]>> = {
    '호수의 신전': [1, 1], '고요한 숲': [2, 1], '시작의 마을': [3, 1],
    '여행자의 쉼터': [0, 2], '신성한 호수': [1, 2], '바람의 고원': [2, 2], '서쪽 평원': [3, 2], '봄의 정원': [4, 2],
    '고대 하수도': [0, 3], '잊혀진 폐허': [1, 3], '몰락한 전초기지': [2, 3], '화염의 협곡': [3, 3], '고대 보물고': [4, 3],
    '수정 동굴': [0, 4], '버려진 광산': [1, 4], '고대 마법 탑': [2, 4], '용의 둥지': [3, 4], '화염의 사원': [4, 4],
    '서리 폭풍 유적': [0, 5], '어둠의 동굴': [1, 5], '피라미드': [2, 5], '사막 오아시스': [3, 5],
    '얼음 성채': [2, 6], '북부 설원': [3, 6], '용암 지대': [4, 6],
    '저주받은 묘지': [1, 7], '북부 요새': [2, 7], '빙하 심연': [3, 7], '폐기된 연구소': [4, 7],
    '암흑 성': [0, 8], '지하 미궁': [1, 8], '기계 폐도': [4, 8],
    '어둠의 지하 감옥': [0, 9], '영혼의 강': [1, 9], '허공의 섬': [2, 9], '천공 정원': [3, 9], '세계수 숲': [4, 9],
    '마왕성': [0, 10], '심해 회랑': [2, 10], '폭풍의 고원': [3, 10],
    '공중 신전': [1, 11], '황금 왕국': [2, 11], '고대 신전 도시': [3, 11],
    '금지된 도서관': [2, 12], '붕괴된 마법 요새': [3, 12], '차원의 균열 전초기지': [4, 12],
    '혼돈의 심연': [0, 13], '에테르 관문': [1, 13], '에테르 폐허': [2, 13], '공허의 회랑': [3, 13],
    '차원의 틈새': [2, 14], '종말의 전장': [3, 14],
};

/** 세계 지도에 서는 표지 — 지역마다 그 이름이 말하는 것 하나. 그림은 `utils/worldMapLandmarks.ts`가 그 지역 바이옴의 색으로 칠한다. */
export type WorldLandmark = 'village' | 'camp' | 'fort' | 'palace' | 'temple' | 'castle' | 'demonKeep' | 'tower' | 'cave' | 'cavern' | 'maze' | 'pyramid' | 'graves' | 'volcano'
    | 'canyon' | 'nest' | 'lake' | 'river' | 'vortex' | 'island' | 'peaks' | 'grove' | 'worldTree' | 'crystals' | 'rift' | 'portal' | 'ruins'
    | 'garden' | 'oasis' | 'mill' | 'machine' | 'lab' | 'battlefield' | 'vault';

export const WORLD_MAP_LANDMARKS: Readonly<Record<string, WorldLandmark>> = {
    '호수의 신전': 'temple', '고요한 숲': 'grove', '시작의 마을': 'village',
    '여행자의 쉼터': 'camp', '신성한 호수': 'lake', '바람의 고원': 'peaks', '서쪽 평원': 'mill', '봄의 정원': 'garden',
    '고대 하수도': 'cave', '잊혀진 폐허': 'ruins', '몰락한 전초기지': 'fort', '화염의 협곡': 'canyon', '고대 보물고': 'vault',
    '수정 동굴': 'crystals', '버려진 광산': 'cave', '고대 마법 탑': 'tower', '용의 둥지': 'nest', '화염의 사원': 'temple',
    '서리 폭풍 유적': 'ruins', '어둠의 동굴': 'cavern', '피라미드': 'pyramid', '사막 오아시스': 'oasis',
    '얼음 성채': 'castle', '북부 설원': 'peaks', '용암 지대': 'volcano',
    '저주받은 묘지': 'graves', '북부 요새': 'fort', '빙하 심연': 'crystals', '폐기된 연구소': 'lab',
    '암흑 성': 'castle', '지하 미궁': 'maze', '기계 폐도': 'machine',
    '어둠의 지하 감옥': 'cave', '영혼의 강': 'river', '허공의 섬': 'island', '천공 정원': 'garden', '세계수 숲': 'worldTree',
    '마왕성': 'demonKeep', '심해 회랑': 'vortex', '폭풍의 고원': 'peaks',
    '공중 신전': 'temple', '황금 왕국': 'palace', '고대 신전 도시': 'temple',
    '금지된 도서관': 'tower', '붕괴된 마법 요새': 'fort', '차원의 균열 전초기지': 'rift',
    '혼돈의 심연': 'vortex', '에테르 관문': 'portal', '에테르 폐허': 'ruins', '공허의 회랑': 'portal',
    '차원의 틈새': 'rift', '종말의 전장': 'battlefield',
};
