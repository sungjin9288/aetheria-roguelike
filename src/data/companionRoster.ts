import type { ElementKey, SliceIntent } from '../types/index.js';
import type { FieldRoadTime, FieldRoadWeather } from './fieldRoadAtmosphere.js';

/**
 * 길동무의 표(2026-12-29, docs/design/overhaul-2026-12/COMPANION_LOOP_SPEC.md §2) — 사냥 지역 45곳에 사는 종 전부다(보스 · 미믹은 없다). 소유자
 * 결정: "픽업 조건은 각 몬스터마다 조금씩 다른 걸로, 확률도 존재해야 한다". 그래서 종마다 `when`(손을 볼 수 있는 때)과 `chance`(그때의 성공 확률)가
 * 따로 있고 같은 조건은 둘이 없다. 그 종이 사는 곳에서 실제로 만들 수 있는 조건만 적는다 — 방어 예고는 방어하는 종에만, 반격 자세는 Lv8 이상
 * 지역의 종에만, 날씨 · 시간대는 사는 지역마다 나올 수 있는 것만이다(모두 계약). 판정은 `systems/companionReach.ts` 하나다.
 */

/** 손을 내밀 수 있는 때 — 적힌 것이 모두 맞아야 한다. 화면이 이미 보이는 것만 읽는다. */
export interface CompanionWhen {
    /** 적의 생명이 이 비율 이하 */
    readonly foeHpAtMost?: number;
    /** 적이 한 번도 다치지 않았다 */
    readonly foeUnhurt?: true;
    /** 적이 다음 행동으로 이것을 예고했다 */
    readonly intent?: SliceIntent;
    /** 적이 이만큼 행동했다 */
    readonly foeActed?: number;
    /** 적의 무리에 동료가 남아 있다 */
    readonly pack?: 'led';
    /** 바로 앞까지 이만큼 이어서 막았다 */
    readonly guarded?: number;
    /** 받아냄을 들고 있다(강타를 막았거나 반격 자세를 헛돌렸다) */
    readonly staggerHeld?: true;
    /** 내 생명 · 기력이 실효 최대치의 이 비율 이하 · 이상 */
    readonly heroHpAtMost?: number;
    readonly heroHpAtLeast?: number;
    readonly heroMpAtMost?: number;
    readonly heroMpAtLeast?: number;
    // ── 여기부터는 자리의 조건이다 — 싸우는 동안 바뀌지 않는다(`isPlaceRight`) ──
    /** 이 지도에서 켠 횃불이 있다 · 없다 */
    readonly torches?: 'lit' | 'none';
    /** 이 지도의 날씨 · 시간대 */
    readonly weather?: FieldRoadWeather;
    readonly time?: FieldRoadTime;
    /** 지도의 아래쪽 절반 · 위쪽 절반 */
    readonly climb?: 'low' | 'high';
    /** 이 지도에서 연 상자가 있다 · 없다 */
    readonly chest?: 'opened' | 'unopened';
    /** 이 지도에서 받은 축복이 있다 · 없다 */
    readonly blessed?: 'some' | 'none';
    /** 함께 걷는 길동무의 원소 — 'none'은 혼자 걷는다 */
    readonly friend?: ElementKey | 'none';
}

export interface CompanionDef {
    readonly when: CompanionWhen;
    /** 조건이 맞을 때 손을 한 번 내밀어 데려올 확률 */
    readonly chance: number;
    /** 아직 때가 아닐 때 보이는 한 줄 — 그 몬스터의 버릇이고, 무엇을 하라고 말하지 않는다 */
    readonly habit: string;
}

export const COMPANIONS: Readonly<Record<string, CompanionDef>> = Object.freeze({
    // 고요한 숲
    '슬라임': { when: { foeHpAtMost: 0.5 }, chance: 0.45, habit: '힘이 빠지면 말랑하게 늘어져 손길을 피하지 않는다.' },
    '늑대': { when: { staggerHeld: true }, chance: 0.3, habit: '가장 센 일격을 받아 낸 이만 제 무리로 여긴다.' },
    '숲의 정령': { when: { intent: 'guard' }, chance: 0.5, habit: '몸을 웅크리려 할 때에만 바깥의 소리를 듣는다.' },
    '거미떼': { when: { foeHpAtMost: 0.3 }, chance: 0.4, habit: '거의 흩어질 지경이 되어야 남의 등에 올라탄다.' },
    '독버섯': { when: { guarded: 2 }, chance: 0.45, habit: '두 번 잇달아 건드리지 않으면 포자를 거둔다.' },
    '거대 사슴벌레': { when: { intent: 'heavy' }, chance: 0.3, habit: '온 힘으로 들이받으려는 그 순간에만 눈이 마주친다.' },
    '숲 요정': { when: { foeUnhurt: true }, chance: 0.2, habit: '조금이라도 다치면 다시는 다가오지 않는다.' },
    // 버려진 광산
    '광석골렘': { when: { foeHpAtMost: 0.7, intent: 'guard' }, chance: 0.6, habit: '금이 간 채 웅크리려 할 때 속의 불씨가 드러난다.' },
    '코볼트 광부': { when: { foeHpAtMost: 0.5, torches: 'lit' }, chance: 0.5, habit: '지치면 켜진 횃불 쪽을 돌아본다.' },
    '광산 박쥐': { when: { torches: 'none' }, chance: 0.5, habit: '아직 아무 불도 켜지 않은 어둠에서만 내려앉는다.' },
    '거대 지렁이': { when: { foeActed: 3 }, chance: 0.3, habit: '오래 버티고 선 이를 땅의 일부로 여긴다.' },
    '암흑 마법사': { when: { intent: 'counter' }, chance: 0.5, habit: '되받아칠 틈을 노리는 동안에는 귀도 열려 있다.' },
    '거대 지네': { when: { foeHpAtMost: 0.6, intent: 'heavy' }, chance: 0.4, habit: '다친 채 마지막 힘을 모을 때 빈틈이 생긴다.' },
    // 서쪽 평원
    '멧돼지': { when: { intent: 'heavy', heroHpAtMost: 0.7 }, chance: 0.45, habit: '제 돌진에 한 번 밀려난 상대 앞에서는 다시 콧김을 뿜다 만다.' },
    '들개': { when: { chest: 'opened' }, chance: 0.3, habit: '열린 상자에서 새어 나온 냄새를 맡으면 꼬리를 흔든다.' },
    '코볼트': { when: { foeHpAtMost: 0.5, climb: 'low' }, chance: 0.45, habit: '제 굴이 가까운 낮은 땅에서는 지치면 싸울 마음을 잃는다.' },
    '초록슬라임': { when: { weather: 'rain' }, chance: 0.5, habit: '비가 오면 몸이 불어 둥글둥글 너그러워진다.' },
    '평원 도적': { when: { foeHpAtMost: 0.4, heroMpAtLeast: 0.7 }, chance: 0.45, habit: '밀리고 나서도 상대의 기운이 넉넉하면 먼저 칼을 내린다.' },
    // 호수의 신전 · 신성한 호수
    '물의 정령': { when: { weather: 'mist' }, chance: 0.45, habit: '물안개가 낀 날에는 제 몸과 안개를 가르지 못한다.' },
    '머맨': { when: { guarded: 1 }, chance: 0.25, habit: '제 창을 막아 낸 이에게 고개를 끄덕인다.' },
    '거대 거북': { when: { foeActed: 4 }, chance: 0.4, habit: '느린 걸음을 네 번이나 기다려 준 이를 잊지 않는다.' },
    '수련 님프': { when: { foeUnhurt: true, weather: 'clear' }, chance: 0.35, habit: '맑은 날 꽃잎 하나 다치지 않았을 때에만 웃는다.' },
    '호수 수호자': { when: { blessed: 'some' }, chance: 0.35, habit: '돌기둥의 축복을 두른 이에게는 길을 비킨다.' },
    '성스러운 물고기': { when: { heroHpAtMost: 0.6 }, chance: 0.4, habit: '다친 이의 둘레를 맴돌며 빛을 흘린다.' },
    // 잊혀진 폐허
    '해골 병사': { when: { foeHpAtMost: 0.4 }, chance: 0.35, habit: '뼈마디가 느슨해지면 누구의 명령이었는지 잊는다.' },
    '고블린': { when: { foeHpAtMost: 0.5, chest: 'unopened' }, chance: 0.5, habit: '상자가 모두 그대로면, 지친 김에 셈을 해 본다.' },
    '석상 가디언': { when: { intent: 'guard', guarded: 1 }, chance: 0.5, habit: '마주 웅크린 이를 같은 돌로 여긴다.' },
    '유령 기사': { when: { staggerHeld: true, heroHpAtLeast: 0.7 }, chance: 0.45, habit: '센 일격을 받고도 흐트러지지 않은 이에게 검을 세워 인사한다.' },
    '폐허 구울': { when: { time: 'dawn' }, chance: 0.35, habit: '동이 틀 무렵이면 배고픔을 잊고 멍하니 선다.' },
    // 수정 동굴
    '수정 골렘': { when: { foeActed: 3, intent: 'guard' }, chance: 0.55, habit: '세 번쯤 부딪친 뒤 웅크리면 속에서 맑은 소리가 난다.' },
    '결정 정령': { when: { weather: 'motes' }, chance: 0.4, habit: '빛 알갱이가 떠도는 날에는 온통 제 동족인 줄 안다.' },
    '동굴 박쥐': { when: { climb: 'high' }, chance: 0.3, habit: '천장이 가까운 높은 곳에서만 날개를 접는다.' },
    '광물 지네': { when: { guarded: 3 }, chance: 0.5, habit: '세 번 잇달아 튕겨 나가면 물기를 그만둔다.' },
    '수정 지킴이': { when: { foeUnhurt: true, blessed: 'some' }, chance: 0.45, habit: '제 몸에 흠이 없는 동안에는 축복을 지닌 이를 막지 않는다.' },
    // 고대 하수도
    '하수도 악어': { when: { intent: 'heavy', guarded: 1 }, chance: 0.45, habit: '크게 벌린 입 앞에서 버티고 선 이를 신기해한다.' },
    '독안개 요정': { when: { heroMpAtMost: 0.4 }, chance: 0.4, habit: '기운이 거의 다한 이 곁에서는 안개를 거둔다.' },
    '부식된 기계병': { when: { foeHpAtMost: 0.3, intent: 'guard' }, chance: 0.6, habit: '부서지기 직전 웅크리면 옛 명령이 지워진다.' },
    // 바람의 고원
    '광풍의 하피': { when: { weather: 'clear', climb: 'high' }, chance: 0.45, habit: '맑은 날 높은 바위 위에서는 노래하느라 싸움을 잊는다.' },
    '고원 그리핀': { when: { staggerHeld: true, climb: 'high' }, chance: 0.5, habit: '높은 둥지 앞까지 올라와 제 발톱을 받아 낸 이에게 등을 낮춘다.' },
    // 몰락한 전초기지
    '전초기지 파수꾼': { when: { foeUnhurt: true, foeActed: 2 }, chance: 0.4, habit: '두 번을 겨루고도 저를 다치게 하지 않으면 교대하러 온 이로 안다.' },
    // 어둠의 동굴
    '동굴 트롤': { when: { foeHpAtMost: 0.5, heroHpAtMost: 0.7 }, chance: 0.5, habit: '저도 상대도 지치면 나란히 주저앉는다.' },
    '박쥐 떼': { when: { pack: 'led' }, chance: 0.35, habit: '무리가 함께 있을 때에만 겁이 없다.' },
    '다크 엘프': { when: { intent: 'counter', foeUnhurt: true }, chance: 0.45, habit: '상처 없이 칼끝을 겨누는 동안에는 말을 섞는다.' },
    // 화염의 협곡
    '화염 정령': { when: { weather: 'embers' }, chance: 0.35, habit: '불티가 날리는 날에는 춤추느라 곁을 내준다.' },
    '용암 골렘': { when: { foeActed: 5 }, chance: 0.45, habit: '다섯 번은 움직여야 굳은 몸속의 온기가 돌아온다.' },
    '파이어뱃': { when: { foeHpAtMost: 0.4, climb: 'high' }, chance: 0.5, habit: '높은 곳에서 힘이 빠지면 아무 어깨에나 내려앉는다.' },
    '화염 도마뱀': { when: { foeUnhurt: true, climb: 'low' }, chance: 0.35, habit: '골짜기 아래 따뜻한 바닥에서는 다치지 않는 한 눈만 껌뻑인다.' },
    // 화염의 사원
    '화염 사제': { when: { intent: 'guard', blessed: 'some' }, chance: 0.5, habit: '두 손을 모아 웅크리면 축복받은 이의 말이 들린다.' },
    '불꽃 도마뱀': { when: { foeHpAtMost: 0.6, chest: 'opened' }, chance: 0.5, habit: '지치면 열린 상자 속에 들어가 쉬던 버릇이 있다.' },
    '용암 정령': { when: { weather: 'ash' }, chance: 0.5, habit: '재가 내리는 날에는 제 불이 꺼질까 곁을 찾는다.' },
    '화염 골렘': { when: { intent: 'heavy', climb: 'high' }, chance: 0.4, habit: '높은 제단 가까이에서 주먹을 들면 잠깐 멈칫한다.' },
    '화염 감시자': { when: { heroHpAtLeast: 0.9 }, chance: 0.25, habit: '흠 없는 몸으로 온 이를 손님으로 맞는다.' },
    // 용의 둥지
    '화염 와이번': { when: { staggerHeld: true, weather: 'clear' }, chance: 0.5, habit: '맑은 하늘에서 내리꽂은 발톱을 받아 낸 이에게 목을 내민다.' },
    '드래곤 나이트': { when: { friend: '화염' }, chance: 0.4, habit: '불을 두른 길동무를 보면 투구를 벗는다.' },
    // 피라미드
    '미라': { when: { foeHpAtMost: 0.5, foeActed: 3 }, chance: 0.55, habit: '붕대가 반쯤 풀린 채 세 번을 휘청이면 긴 잠에서 깬다.' },
    '사막도적': { when: { weather: 'dust' }, chance: 0.4, habit: '모래바람 속에서는 누가 제 편인지 따지지 않는다.' },
    // 얼음 성채
    '프로스트 위치': { when: { heroMpAtLeast: 0.9 }, chance: 0.3, habit: '기운이 가득한 이에게서는 눈을 떼지 못한다.' },
    '얼음 거인': { when: { foeHpAtMost: 0.7, guarded: 2 }, chance: 0.5, habit: '금이 간 주먹이 두 번 잇달아 막히면 제 손을 내려다본다.' },
    '스노우 울프': { when: { staggerHeld: true, weather: 'snow' }, chance: 0.55, habit: '눈 내리는 날 제 이빨을 받아 낸 이의 발자국을 따라간다.' },
    '아이스 골렘': { when: { foeHpAtMost: 0.6, weather: 'clear' }, chance: 0.45, habit: '맑은 날 몸이 깎여 나가면 녹기 전에 그늘을 찾는다.' },
    // 북부 설원
    '서리 늑대': { when: { pack: 'led', time: 'dusk' }, chance: 0.5, habit: '해 질 녘 무리와 함께일 때에는 낯선 이도 무리로 센다.' },
    '설원 거인': { when: { foeActed: 3, climb: 'high' }, chance: 0.5, habit: '높은 눈밭에서 세 번을 휘두르면 숨이 차 주저앉는다.' },
    '얼음 정령': { when: { weather: 'snow' }, chance: 0.35, habit: '눈이 오는 날에는 제 몸이 어디까지인지 잊는다.' },
    '설인': { when: { chest: 'unopened' }, chance: 0.3, habit: '상자 하나 열리지 않은 고요한 산에서만 사람을 구경한다.' },
    '눈보라 정령': { when: { foeHpAtMost: 0.5, weather: 'snow' }, chance: 0.55, habit: '눈발이 날릴 때 힘이 풀리면 바람에 몸을 맡긴다.' },
    // 빙하 심연
    '서리 정령': { when: { friend: '냉기' }, chance: 0.4, habit: '차가운 길동무가 곁에 있으면 제집처럼 다가온다.' },
    // 고대 마법 탑
    '마법 구체': { when: { foeUnhurt: true, foeActed: 1 }, chance: 0.35, habit: '한 번 번쩍인 뒤에도 금이 가지 않으면 둥둥 따라온다.' },
    '탑 수호자': { when: { intent: 'guard', climb: 'high' }, chance: 0.5, habit: '높은 층에서 방패를 세우면 허리춤의 열쇠가 짤랑인다.' },
    '고대 마법사': { when: { heroMpAtMost: 0.5 }, chance: 0.4, habit: '기운이 반도 남지 않은 이를 옛 제자 대하듯 한다.' },
    '마력 결정체': { when: { foeUnhurt: true, weather: 'motes' }, chance: 0.5, habit: '빛 알갱이가 떠도는 날, 금 가지 않은 몸으로만 노래한다.' },
    '마법 인형': { when: { foeActed: 6 }, chance: 0.5, habit: '여섯 번 태엽이 돌면 다음 명령을 기다린다.' },
    // 기계 폐도
    '강철 자동인형': { when: { intent: 'guard', guarded: 2 }, chance: 0.5, habit: '두 번 막힌 뒤 저도 웅크리면 싸움이 끝난 줄로 안다.' },
    '전류 추적자': { when: { foeHpAtMost: 0.6, heroMpAtLeast: 0.7 }, chance: 0.5, habit: '힘이 떨어지면 기운이 넉넉한 이 곁에서 불을 밝힌다.' },
    '증기 골렘': { when: { foeActed: 4, intent: 'heavy' }, chance: 0.5, habit: '네 번쯤 움직여 김이 꽉 찬 채 주먹을 들면 저도 어쩔 줄 모른다.' },
    '폐회로 마도병': { when: { intent: 'counter', climb: 'high' }, chance: 0.5, habit: '폐도 높은 곳에서 되받을 자세를 잡으면 끊긴 회로가 이어진다.' },
    '과부하 포격기': { when: { foeHpAtMost: 0.5, intent: 'heavy' }, chance: 0.5, habit: '반쯤 부서진 채 포를 채우면 명령이 뒤엉킨다.' },
    '오작동 로봇': { when: { foeHpAtMost: 0.7, chest: 'opened' }, chance: 0.5, habit: '흠집이 나면 열린 상자를 제 보관함으로 착각한다.' },
    '부식된 골렘': { when: { foeHpAtMost: 0.4, guarded: 1 }, chance: 0.5, habit: '녹이 떨어져 나간 팔이 한 번 막히면 그대로 멈춘다.' },
    // 천공 정원
    '천공 수호조': { when: { foeUnhurt: true, climb: 'high' }, chance: 0.35, habit: '높은 뜰에서는 깃 하나 상하지 않은 동안에만 머리를 숙인다.' },
    '빛결 수정체': { when: { intent: 'guard', weather: 'clear' }, chance: 0.5, habit: '맑은 하늘 아래 웅크리면 속까지 훤히 비친다.' },
    '폭풍 세이렌': { when: { weather: 'rain', foeActed: 2 }, chance: 0.55, habit: '비 오는 날에는 두 소절을 부르고 나서야 남의 말을 듣는다.' },
    '성운 감시자': { when: { foeUnhurt: true, time: 'night' }, chance: 0.45, habit: '밤하늘을 보는 동안에는 다치지 않는 한 돌아보지 않는다.' },
    '폭풍 수호자': { when: { staggerHeld: true, foeActed: 3 }, chance: 0.5, habit: '세 번을 겨루고 가장 센 벼락까지 받아 낸 이를 인정한다.' },
    '하늘 정령': { when: { weather: 'clear', blessed: 'some' }, chance: 0.45, habit: '맑은 날에는 축복의 빛을 제 별로 안다.' },
    // 심해 회랑
    '심해 기도사': { when: { intent: 'guard', weather: 'mist' }, chance: 0.55, habit: '물안개 속에 엎드려 웅크리면 저 말고 다른 숨소리가 들린다.' },
    '심연 크라켄': { when: { guarded: 4 }, chance: 0.55, habit: '네 번을 잇달아 휘감아도 버티는 이를 놓아주기 싫어한다.' },
    '해류 파수꾼': { when: { weather: 'mist', foeActed: 2 }, chance: 0.5, habit: '안개 낀 물길에서는 두 번 부딪친 뒤에야 누구인지 묻는다.' },
    '망각의 나가': { when: { heroMpAtMost: 0.7, time: 'night' }, chance: 0.5, habit: '밤이면 기운이 빠져 가는 이를 저처럼 잊힌 이로 여긴다.' },
    '어비스 리바이어던': { when: { staggerHeld: true, weather: 'mist' }, chance: 0.55, habit: '안개 낀 심해에서 제 꼬리를 받아 낸 이를 등에 태운다.' },
    // 붕괴된 마법 요새
    '마법 감시자': { when: { climb: 'high', heroMpAtLeast: 0.7 }, chance: 0.45, habit: '높은 층에서는 기운이 넉넉한 이를 학자로 대한다.' },
    '분노한 마구스': { when: { intent: 'heavy', heroMpAtMost: 0.7 }, chance: 0.5, habit: '분노를 모으다가도 기운 빠진 상대를 보면 머쓱해한다.' },
    '차원 분열체': { when: { pack: 'led', foeUnhurt: true }, chance: 0.4, habit: '온전한 몸으로 제 조각들과 함께 있으면 하나쯤 떼어 준다.' },
    '공간 파괴자': { when: { friend: '대지' }, chance: 0.4, habit: '대지의 길동무 앞에서는 발밑을 함부로 부수지 않는다.' },
    '에테르 거인': { when: { weather: 'motes', guarded: 1 }, chance: 0.5, habit: '떠도는 빛 알갱이 속에서 제 손을 막아 낸 작은 것을 들여다본다.' },
    '책의 정령': { when: { foeUnhurt: true, chest: 'unopened' }, chance: 0.4, habit: '종이 한 장 찢기지 않고 상자 하나 열리지 않은 고요 속에서만 책장을 펼친다.' },
    // 에테르 관문 · 차원의 틈새
    '에테르 파편체': { when: { weather: 'motes', climb: 'high' }, chance: 0.5, habit: '빛 알갱이가 떠도는 높은 곳에서 제 조각을 찾아 헤맨다.' },
    '공허 집행관': { when: { guarded: 2, heroHpAtLeast: 0.7 }, chance: 0.45, habit: '두 번을 잇달아 막고도 멀쩡한 이의 이름은 명부에 없다.' },
    '허무의 집행관': { when: { intent: 'counter', heroMpAtMost: 0.7 }, chance: 0.5, habit: '기운 빠진 상대에게 되받을 자세를 잡고는 한참을 망설인다.' },
    '차원 균열체': { when: { intent: 'heavy', foeUnhurt: true }, chance: 0.4, habit: '크게 벌어지기 직전의 온전한 틈에서만 저편의 소리가 들린다.' },
    // 암흑 성
    '데스나이트': { when: { staggerHeld: true, intent: 'guard' }, chance: 0.55, habit: '제 일격을 받아 낸 이 앞에서 방패를 세우는 것은 결투를 청한다는 뜻이다.' },
    '리치': { when: { foeActed: 3, heroMpAtMost: 0.6 }, chance: 0.5, habit: '세 번의 주문 끝에 상대의 기운도 말라 가면 말벗으로 삼는다.' },
    '뱀파이어': { when: { heroHpAtMost: 0.7 }, chance: 0.35, habit: '피 냄새가 짙은 이 앞에서는 오히려 송곳니를 감춘다.' },
    '암흑 사제': { when: { blessed: 'none' }, chance: 0.3, habit: '아무 축복도 받지 않은 이에게만 속내를 털어놓는다.' },
    // 어둠의 지하 감옥
    '고문관': { when: { guarded: 1, climb: 'low' }, chance: 0.45, habit: '감옥 아래층에서 한 번 버텨 낸 이 앞에 열쇠를 떨군다.' },
    '사슬 마왕': { when: { foeActed: 4, guarded: 2 }, chance: 0.55, habit: '사슬을 네 번 휘두르고 두 번 잇달아 막히면 제 몸이 엉킨다.' },
    '타락 기사': { when: { friend: '빛' }, chance: 0.45, habit: '빛의 길동무를 보면 잊었던 맹세를 더듬는다.' },
    '어둠 수호자': { when: { intent: 'guard', weather: 'motes' }, chance: 0.5, habit: '빛 알갱이가 떠도는 감방에서 방패를 세우면 지킬 것이 무엇이었는지 떠올린다.' },
    '감옥 골렘': { when: { guarded: 1, chest: 'opened' }, chance: 0.5, habit: '열린 상자를 두고도 저를 막아서는 이를 간수로 안다.' },
    // 마왕성
    '마왕의 사도': { when: { foeUnhurt: true, blessed: 'none' }, chance: 0.4, habit: '축복의 냄새가 나지 않으면, 다치기 전까지는 칼을 반쯤만 뽑는다.' },
    '지옥의 문지기': { when: { staggerHeld: true, climb: 'low' }, chance: 0.5, habit: '문 앞 낮은 곳에서 제 도끼를 받아 낸 이만은 손님으로 친다.' },
    '타락한 천사': { when: { foeActed: 2, blessed: 'some' }, chance: 0.5, habit: '두 번을 겨룬 뒤에야 축복의 빛을 알아보고 날개를 접는다.' },
    // 지하 미궁
    '함정 수호자': { when: { intent: 'guard', chest: 'unopened' }, chance: 0.5, habit: '상자가 모두 제자리에 있으면 웅크린 채 꾸벅꾸벅 존다.' },
    '미궁의 마왕': { when: { guarded: 2, climb: 'high' }, chance: 0.5, habit: '위층까지 올라와 두 번을 잇달아 버틴 이는 처음 본다.' },
    '돌 거인': { when: { intent: 'guard', foeActed: 4 }, chance: 0.55, habit: '네 번 움직이고 나면 웅크린 채 그대로 바위가 되려 한다.' },
    '독 지네': { when: { foeHpAtMost: 0.5, guarded: 1 }, chance: 0.5, habit: '지친 채 한 번 튕겨 나가면 몸을 둥글게 만다.' },
    '그림자 사냥꾼': { when: { staggerHeld: true, weather: 'motes' }, chance: 0.5, habit: '빛 알갱이가 떠돌아 그림자가 드러난 날, 제 기습을 받아 낸 이를 따라붙는다.' },
    // 공중 신전
    '번개 골렘': { when: { intent: 'guard', weather: 'rain' }, chance: 0.6, habit: '빗속에서 웅크리면 제 번개에 저도 놀란다.' },
    '바람 드레이크': { when: { climb: 'high', friend: '자연' }, chance: 0.5, habit: '높은 하늘에서 풀 냄새 나는 길동무를 보면 내려앉는다.' },
    '구름 정령': { when: { weather: 'mist', climb: 'high' }, chance: 0.5, habit: '안개가 높은 곳을 덮으면 저와 구름을 가르지 못한다.' },
    // 영혼의 강
    '한 맺힌 망자': { when: { foeUnhurt: true, foeActed: 5 }, chance: 0.5, habit: '다섯 번을 울부짖어도 아무도 저를 해치지 않으면 울음을 그친다.' },
    '강의 요괴': { when: { intent: 'heavy', weather: 'mist' }, chance: 0.5, habit: '물안개 속에서 크게 솟구치다 발을 헛디디곤 한다.' },
    '익사한 기사': { when: { staggerHeld: true, friend: '냉기' }, chance: 0.55, habit: '차가운 길동무 곁에서 제 검을 받아 낸 이를 옛 전우로 안다.' },
    '흡혼 해골': { when: { heroMpAtMost: 0.6 }, chance: 0.4, habit: '기운이 모자란 이에게서는 빼앗을 것이 없어 머쓱해한다.' },
    '저주받은 어부': { when: { chest: 'opened', time: 'night' }, chance: 0.5, habit: '밤에 상자 열리는 소리를 들으면 그물을 내려놓는다.' },
    // 금지된 도서관
    '살아있는 마법서': { when: { intent: 'heavy', heroMpAtLeast: 0.7 }, chance: 0.45, habit: '큰 주문을 펼칠 때 기운이 넉넉한 이가 있으면 책장을 맡긴다.' },
    '잉크 슬라임': { when: { foeHpAtMost: 0.4, intent: 'guard' }, chance: 0.55, habit: '잉크가 반 넘게 쏟아진 채 웅크리면 글씨를 쓰기 시작한다.' },
    // 세계수 숲
    '세계수 수호자': { when: { friend: '자연' }, chance: 0.4, habit: '숲의 길동무와 함께 온 이에게는 가지를 내려 준다.' },
    '자연의 정령': { when: { weather: 'leaves' }, chance: 0.5, habit: '잎이 지는 날에는 바람을 따라다니느라 싸움을 잊는다.' },
    '야생 그리핀': { when: { foeUnhurt: true, staggerHeld: true }, chance: 0.5, habit: '제 날개를 상하게 하지 않고 발톱을 받아 낸 이에게만 등을 내준다.' },
    '고목 골렘': { when: { intent: 'guard', foeActed: 6 }, chance: 0.6, habit: '여섯 번은 움직여야 뿌리가 풀리고, 웅크리면 새가 앉는다.' },
    '뿌리 포식자': { when: { guarded: 1, weather: 'rain' }, chance: 0.6, habit: '비에 젖은 흙에서는 한 번 튕기면 더 파고들지 않는다.' },
    // 고대 신전 도시
    '신전 경비병': { when: { guarded: 1, blessed: 'some' }, chance: 0.5, habit: '축복을 지니고 방패를 드는 이를 같은 근무자로 안다.' },
    '영겁의 수호신상': { when: { foeActed: 7 }, chance: 0.55, habit: '일곱 번 움직이고 나면 다시 천 년을 서 있으려 한다.' },
    '신성한 제관': { when: { intent: 'heavy', blessed: 'some' }, chance: 0.5, habit: '크게 내리치려다가도 축복받은 이를 보면 의식을 멈춘다.' },
    '시간 파편체': { when: { time: 'dusk' }, chance: 0.5, habit: '해 질 녘이면 어느 시간에 있는지 헷갈려 한다.' },
    '망령 기사단장': { when: { staggerHeld: true, guarded: 3 }, chance: 0.6, habit: '세 번을 이어 막아 제 마지막 검까지 받아 낸 이에게 깃발을 맡긴다.' },
    // 차원의 균열 전초기지
    '차원 보병': { when: { pack: 'led', intent: 'heavy' }, chance: 0.45, habit: '대열을 맞춰 달려들려 할 때 저만 한 걸음 늦곤 한다.' },
    '공허 포격수': { when: { intent: 'heavy', heroHpAtLeast: 0.9 }, chance: 0.45, habit: '흠 없는 상대에게 포를 겨누면 손이 떨린다.' },
    '균열 감시자': { when: { intent: 'guard', foeUnhurt: true }, chance: 0.4, habit: '온전한 눈으로 웅크려 살필 때에만 말을 건다.' },
    '에테르 돌격대': { when: { intent: 'heavy', friend: '대지' }, chance: 0.5, habit: '돌진하려다가도 단단한 대지의 길동무를 보면 멈칫한다.' },
    '차원 사령관': { when: { staggerHeld: true, blessed: 'some' }, chance: 0.55, habit: '축복을 두르고 제 공격을 받아 낸 이에게 지휘봉을 보인다.' },
    // 폐기된 연구소
    '변이 실험체': { when: { foeHpAtMost: 0.5, weather: 'motes' }, chance: 0.55, habit: '빛 알갱이가 떠도는 방에서 지치면 본래 모습을 떠올린다.' },
    '폭주 자동인형': { when: { intent: 'heavy', foeActed: 5 }, chance: 0.5, habit: '다섯 번을 날뛴 뒤 다시 팔을 들면 태엽이 풀린다.' },
    '오염된 연구원': { when: { chest: 'opened', heroMpAtMost: 0.7 }, chance: 0.5, habit: '열린 상자와 지친 이를 함께 보면 연구 일지를 꺼내 든다.' },
    '생체 병기': { when: { foeHpAtMost: 0.4, heroHpAtMost: 0.7 }, chance: 0.6, habit: '서로 상처투성이가 되어서야 명령 없이 움직인다.' },
    '실험실 수호자': { when: { intent: 'guard', heroMpAtLeast: 0.8 }, chance: 0.5, habit: '웅크려 살피다 기운이 가득한 이를 연구원으로 착각한다.' },
    // 저주받은 묘지
    '묘지 구울': { when: { foeHpAtMost: 0.6, weather: 'mist' }, chance: 0.5, habit: '안개 낀 묘지에서 힘이 빠지면 제 무덤을 찾지 못한다.' },
    '해골 마법사': { when: { intent: 'heavy', heroMpAtMost: 0.6 }, chance: 0.5, habit: '큰 주문을 외다가도 기운 빠진 이를 보면 글자를 틀린다.' },
    '저주받은 기사': { when: { staggerHeld: true, heroMpAtMost: 0.6 }, chance: 0.5, habit: '기운이 빠져 가면서도 제 검을 받아 낸 이에게는 저주를 나누지 않는다.' },
    '망자의 사제': { when: { friend: '어둠' }, chance: 0.4, habit: '어둠의 길동무를 데려온 이를 조문객으로 맞는다.' },
    '유령 군단': { when: { pack: 'led', guarded: 1 }, chance: 0.45, habit: '떼를 지어 몰려왔다가 한 번 막히면 줄이 흐트러진다.' },
    '망령 기사': { when: { climb: 'high', heroHpAtLeast: 0.7 }, chance: 0.4, habit: '언덕 위까지 멀쩡히 올라온 이에게 옛 영지의 안부를 묻는다.' },
    '언데드 마법사': { when: { foeActed: 3, weather: 'motes' }, chance: 0.55, habit: '빛 알갱이 속에서 세 번 주문을 외우고 나면 살아 있던 날을 센다.' },
    '뼈 수집가': { when: { intent: 'guard', chest: 'opened' }, chance: 0.5, habit: '열린 상자를 곁눈질하며 웅크리는 것은 흥정할 마음이 있다는 뜻이다.' },
    // 용암 지대
    '용암 거북': { when: { intent: 'guard', heroHpAtLeast: 0.9 }, chance: 0.45, habit: '등딱지로 들어가며 흠 없는 이를 흘끗 본다.' },
    '화산 정령': { when: { weather: 'ash', climb: 'high' }, chance: 0.6, habit: '재가 내리는 분화구 가까이에서는 불을 아낀다.' },
    '마그마 슬라임': { when: { foeHpAtMost: 0.7, weather: 'embers' }, chance: 0.5, habit: '불티 속에서 몸이 식어 작아지면 따뜻한 곁을 찾는다.' },
    '화염 비룡': { when: { climb: 'high', friend: '화염' }, chance: 0.5, habit: '높은 바위에서 불을 두른 길동무를 보면 날개를 낮춘다.' },
    '화산재 골렘': { when: { intent: 'guard', weather: 'ash' }, chance: 0.6, habit: '재가 내릴 때 웅크리면 저와 땅을 가르지 못한다.' },
    '마그마 정령': { when: { foeActed: 2, heroHpAtMost: 0.8 }, chance: 0.45, habit: '두 번 덮친 뒤 덴 상처를 보면 불길을 낮춘다.' },
    '화산 도마뱀': { when: { foeUnhurt: true, weather: 'embers' }, chance: 0.4, habit: '불티를 받아먹는 동안에는 다치지만 않으면 누가 와도 모른다.' },
    '용암 거인': { when: { staggerHeld: true, foeHpAtMost: 0.7 }, chance: 0.55, habit: '금이 간 몸으로 내리친 주먹이 막히면 크게 웃는다.' },
    // 폭풍의 고원
    '폭풍 그리핀': { when: { staggerHeld: true, weather: 'rain' }, chance: 0.6, habit: '빗속에서 제 발톱을 받아 낸 이를 둥지로 부른다.' },
    '번개 정령': { when: { foeActed: 4, weather: 'rain' }, chance: 0.6, habit: '비가 오면 네 번 번쩍인 뒤에 잠깐 쉰다.' },
    '광풍의 원소': { when: { foeActed: 1, climb: 'high' }, chance: 0.35, habit: '높은 곳에서는 한바탕 불고 나서야 잦아든다.' },
    '뇌운 와이번': { when: { time: 'night', climb: 'high' }, chance: 0.45, habit: '밤에 높은 바위에 앉으면 천둥을 그친다.' },
    '바람 추적자': { when: { heroHpAtLeast: 0.8, heroMpAtLeast: 0.8 }, chance: 0.4, habit: '조금도 지치지 않은 이와는 끝까지 달려 보고 싶어 한다.' },
    '폭풍 매': { when: { friend: 'none' }, chance: 0.3, habit: '곁에 아무도 없이 혼자 걷는 이의 어깨에만 앉는다.' },
    '바람 정령': { when: { weather: 'clear', heroHpAtLeast: 0.8 }, chance: 0.4, habit: '맑은 날 상처 없이 걷는 이의 옷자락을 잡아당긴다.' },
    '뇌운의 사냥꾼': { when: { intent: 'heavy', time: 'dusk' }, chance: 0.45, habit: '해 질 녘이면 활을 끝까지 당기고도 숨을 고른다.' },
    // 에테르 폐허
    '에테르 잔류체': { when: { weather: 'motes', heroMpAtLeast: 0.8 }, chance: 0.5, habit: '빛 알갱이가 떠도는 날, 기운이 가득한 이에게 스며들고 싶어 한다.' },
    '차원 방랑자': { when: { foeUnhurt: true, friend: 'none' }, chance: 0.4, habit: '저를 해치지 않고 혼자 걷는 이를 만나면 길을 묻는다.' },
    '공허 감시병': { when: { guarded: 2, weather: 'clear' }, chance: 0.5, habit: '맑은 밤에는 두 번을 잇달아 막아 낸 이의 얼굴을 또렷이 본다.' },
    '붕괴한 수호자': { when: { foeHpAtMost: 0.7, blessed: 'some' }, chance: 0.5, habit: '무너져 가면서도 축복의 빛을 보면 지키던 것을 맡긴다.' },
    '에테르 흡수체': { when: { intent: 'guard', heroMpAtMost: 0.8 }, chance: 0.55, habit: '기운이 덜 찬 이 앞에서는 빨아들이기를 그만두고 몸을 만다.' },
    '에테르 방랑자': { when: { blessed: 'some', climb: 'high' }, chance: 0.45, habit: '높은 곳까지 축복을 지고 온 이를 따라나선다.' },
    '붕괴된 수호자': { when: { intent: 'guard', climb: 'low' }, chance: 0.5, habit: '무너진 문턱 낮은 곳에서 웅크리면 아직 제자리를 지킨다고 믿는다.' },
    // 공허의 회랑
    '공허의 파편': { when: { foeUnhurt: true, weather: 'mist' }, chance: 0.5, habit: '안개 속에서 아직 깨지지 않은 조각은 손을 피하지 않는다.' },
    '허무 집행관': { when: { staggerHeld: true, friend: '어둠' }, chance: 0.55, habit: '어둠의 길동무와 함께 제 판결을 받아 낸 이의 죄를 지운다.' },
    '차원 포식자': { when: { foeActed: 3, chest: 'opened' }, chance: 0.5, habit: '세 번 물어뜯은 뒤에는 열린 상자에 더 마음이 간다.' },
    '공허 마법사': { when: { intent: 'heavy', guarded: 2 }, chance: 0.5, habit: '두 번 잇달아 막힌 뒤 더 큰 주문을 모으면 목소리가 갈라진다.' },
    '심연의 눈': { when: { foeUnhurt: true, heroMpAtMost: 0.7 }, chance: 0.45, habit: '온전한 눈으로 기운 빠진 이를 오래 들여다본다.' },
    '차원의 포식자': { when: { foeActed: 4, climb: 'high' }, chance: 0.5, habit: '높은 곳에서 네 번을 물고도 삼키지 못한 먹이는 지키려 든다.' },
    '공허의 감시자': { when: { guarded: 1, blessed: 'none' }, chance: 0.45, habit: '축복도 없이 저를 막아 낸 이를 기록해 둔다.' },
    '허무의 기사': { when: { staggerHeld: true, heroHpAtLeast: 0.9 }, chance: 0.5, habit: '제 검을 받고도 흠 하나 없는 이에게 무릎을 꿇는다.' },
    // 종말의 전장
    '종말의 전령': { when: { foeActed: 3, blessed: 'some' }, chance: 0.5, habit: '세 번 나팔을 분 뒤에야 축복의 빛을 알아본다.' },
    '파멸의 기사': { when: { staggerHeld: true, guarded: 2 }, chance: 0.55, habit: '두 번을 이어 막아 제 검을 멎게 한 이를 벗으로 부른다.' },
    '최후의 수호자': { when: { intent: 'guard', blessed: 'none' }, chance: 0.5, habit: '축복 없이 온 이 앞에서는 방패를 세운 채 망설인다.' },
    '종말의 마법사': { when: { intent: 'heavy', weather: 'motes' }, chance: 0.5, habit: '빛 알갱이를 모아 마지막 주문을 짤 때 남의 목소리를 듣는다.' },
    // 고대 보물고
    '황금 골렘': { when: { chest: 'unopened', climb: 'high' }, chance: 0.55, habit: '상자에 손대지 않고 높은 곳까지 온 이에게는 문을 열어 준다.' },
    '보물사냥꾼': { when: { chest: 'opened', climb: 'high' }, chance: 0.5, habit: '상자를 연 이가 높은 방까지 오면 한패가 되자고 한다.' },
    // 봄의 정원
    '정원 요정': { when: { foeUnhurt: true, heroHpAtLeast: 0.9 }, chance: 0.35, habit: '서로 긁힌 자국 하나 없을 때에만 꽃을 건넨다.' },
    '꽃 골렘': { when: { intent: 'guard', heroHpAtMost: 0.7 }, chance: 0.5, habit: '꽃잎을 오므리다가도 다친 이의 냄새를 맡으면 다시 편다.' },
    '봄의 정령': { when: { foeUnhurt: true, weather: 'rain' }, chance: 0.5, habit: '봄비가 오는 날 잎 하나 다치지 않으면 노래한다.' },
    '꽃잎 슬라임': { when: { foeHpAtMost: 0.4, chest: 'opened' }, chance: 0.5, habit: '흐물흐물해지면 열린 상자 속을 화분으로 여긴다.' },
    // 서리 폭풍 유적
    '서리 골렘': { when: { intent: 'guard', weather: 'snow' }, chance: 0.5, habit: '눈 속에서 웅크리면 제가 눈사람인 줄 안다.' },
    '얼음 기사': { when: { staggerHeld: true, guarded: 1 }, chance: 0.45, habit: '제 창을 받아 내고도 방패를 내리지 않는 이에게 예를 갖춘다.' },
    '서리 마법사': { when: { weather: 'snow', heroMpAtLeast: 0.7 }, chance: 0.5, habit: '눈 내리는 날 기운이 넉넉한 이를 보면 언 손을 녹이러 온다.' },
});
