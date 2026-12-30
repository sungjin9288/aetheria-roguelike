import type { FieldBiome } from '../systems/fieldBiome';
import { withJosa } from './koreanParticles';
import { MSG } from './messages';
import type { TownGround } from './townPalette';

/**
 * 2026-12 걷는 마을(docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §4.2) — 손으로 짠 마을 지도와 시설 자리 · 마을 사람의 말.
 * 필드의 길 지도와 같은 타일 · 같은 걷기다. 여기에는 배치와 문구만 있다: 걷는 칸 · 문 앞은 `systems/townWalk.ts`가, 그림은 `utils/townScene.ts`가,
 * 누가 서서 무슨 말을 하는지는 `utils/townPeople.ts`가 이 표에서 읽는다. 시설의 규칙 · 액션은 조작판의 것 그대로이고, 마을 안의 위치는 저장하지 않는다.
 *
 * 격자의 글자(위가 0행) — `#` 흙길과 `=` 돌바닥만 걷는다. `.` 잔디 · `o` 참나무 · `p` 침엽수 · `b` 덤불 · `f` 꽃 · `r` 바위 · `n` 푯말 · `~` 물 ·
 * `W` 분수. 대문자 나머지는 시설의 자리(`TownSpot.mark`)이고, 그 바로 아래 가운데 칸이 **문 앞**이다(걸어 닿는 칸이어야 한다).
 * 건물은 언제나 문 앞의 북쪽에 있다 — 주인공이 지붕 뒤로 들어가 가려지지 않는다.
 */

/** 마을 시설 — 조작판의 시설 단추(`utils/townActionPresentation.ts`)와 같은 이름이다 */
export type TownFacilityId = 'rest' | 'quests' | 'market' | 'class' | 'craft' | 'mirror' | 'crystal' | 'trial';
/** 시설이 아닌 자리 — 북쪽 돌문(이야기) · 남쪽 길(지역으로 떠나기) */
export type TownSpotId = TownFacilityId | 'story' | 'leave';

/** 시설의 생김새 — 집은 `utils/townHouses.ts`, 그 밖은 `utils/townFixtures.ts`가 그린다 */
export type TownLook = 'inn' | 'smithy' | 'hall' | 'shop' | 'board' | 'pillar' | 'cart' | 'hourglass' | 'gate' | 'fountain' | 'signpost' | 'stairs';

/** 마을 사람의 시트(`public/assets/sprites/town/<이름>.png`) — 마을마다 옷과 얼굴이 다르다 */
export type TownPeopleSheet = 'start' | 'rest' | 'oasis' | 'fortress' | 'isle' | 'kingdom';

export interface TownPerson {
    readonly sheet: TownPeopleSheet;
    /** 시트의 칸 — 맡은 일의 순서(`SPOT_KINDS`)와 같다 */
    readonly cell: number;
    /** 문 앞의 어느 쪽에 서는가 — 마을 가운데 쪽이다(바깥쪽에 세우면 휴대폰 화면 끝에서 반쯤 잘린다) */
    readonly side: 'left' | 'right';
}

export interface TownSpot {
    readonly id: Exclude<TownSpotId, 'leave'>;
    /** 격자의 글자 — 같은 글자의 칸들이 막힌 자리(건물 발자국)다 */
    readonly mark: string;
    readonly look: TownLook;
    /** 이름표 */
    readonly name: string;
    /** 그림이 발자국 위로 솟는 만큼에 이름표를 얹은 높이(칸) — 눌리는 자리가 여기서 시작한다 */
    readonly rise: number;
    readonly person: TownPerson;
}

export interface TownMap {
    readonly loc: string;
    /** 바닥 · 나무의 색 */
    readonly biome: FieldBiome;
    /** 필드에 없는 땅의 색(사막의 모래) — 없으면 바이옴 그대로 */
    readonly ground?: TownGround;
    /** 위에서 아래로, 줄마다 같은 길이 */
    readonly rows: readonly string[];
    /** 마을에 들어와 서는 칸 [칸, 줄] */
    readonly entrance: readonly [col: number, row: number];
    /** 걸어 나가는 칸 */
    readonly exit: readonly [col: number, row: number];
    readonly exitName: string;
    /** 나가는 칸 위로 솟은 것(심연의 계단)의 높이(칸) — 이름표 · 눌리는 자리가 거기서 시작한다. 없으면 그 칸이다 */
    readonly exitRise?: number;
    readonly spots: readonly TownSpot[];
    /** 길동무들이 기다리는 자리(COMPANION_LOOP_SPEC §4) — 가운데 둘레의 걷는 칸이고 문 앞 · 손님의 자리 · 들고 나는 칸을 비켜 간다 */
    readonly plaza: readonly (readonly [col: number, row: number])[];
    /** 다른 모험가가 서는 자리(SHARED_WORLD_PLAN §4) — 명예의 전당의 플레이어가 앞에서부터, 떠돌이가 뒤에서부터 선다. 길가의 빈 땅이나 넓은 길이고, 그 사람을 누르면 닿는 칸이 문 앞이 아니며 그 칸에서는 그 사람이 가장 가깝다 */
    readonly visitors: readonly (readonly [col: number, row: number])[];
}

/** 어느 안전지대에나 있는 자리 — 글자 · 생김새 · 이름이 같아 새 마을에서도 무엇이 어디인지 바로 읽힌다. 순서는 마을 사람 시트의 칸 순서다 */
const SPOT_KINDS = [
    { id: 'rest', mark: 'I', look: 'inn', name: '여관', rise: 0.75 },
    { id: 'quests', mark: 'Q', look: 'board', name: '게시판', rise: 0.6 },
    { id: 'market', mark: 'M', look: 'shop', name: '잡화점', rise: 0.75 },
    { id: 'class', mark: 'T', look: 'hall', name: '훈련장', rise: 0.75 },
    { id: 'craft', mark: 'S', look: 'smithy', name: '대장간', rise: 0.75 },
    { id: 'mirror', mark: 'K', look: 'pillar', name: '에테르 거울', rise: 1.3 },
    { id: 'crystal', mark: 'C', look: 'cart', name: '세공사 수레', rise: 1 },
    { id: 'trial', mark: 'Z', look: 'hourglass', name: '모래시계 제단', rise: 1.2 },
    { id: 'story', mark: 'G', look: 'gate', name: '돌문', rise: 0.8 },
] as const satisfies readonly Omit<TownSpot, 'person'>[];

/** 격자에서 자리를 읽는다 — 사람은 마을 가운데 쪽에 선다 */
const placeSpots = (rows: readonly string[], sheet: TownPeopleSheet): readonly TownSpot[] => SPOT_KINDS.map((kind, index) => {
    const line = rows.find((row) => row.includes(kind.mark)) ?? '';
    const center = (line.indexOf(kind.mark) + line.lastIndexOf(kind.mark)) / 2;
    return { ...kind, person: { sheet, cell: index, side: center * 2 > rows[0].length - 1 ? 'left' : 'right' } };
});

const makeTown = (loc: string, biome: FieldBiome, people: TownPeopleSheet, rows: readonly string[], plaza: TownMap['plaza'], visitors: TownMap['visitors'], ground?: TownGround): TownMap => ({
    loc, biome, ...(ground ? { ground } : {}), rows, entrance: [6, 16], exit: [6, 19], exitName: '남쪽 길', spots: placeSpots(rows, people), plaza, visitors,
});

/** 걸어 다니는 마을 — 입구에서 어느 자리든 16칸(3초) 안이다. 여기에 없는 안전지대는 지금 화면(`town/TownStage.tsx`) 그대로다 */
export const TOWN_MAPS: Readonly<Record<string, TownMap>> = Object.freeze(Object.fromEntries([
    // 가운데 길 하나에 시설 여덟이 붙는다
    makeTown('시작의 마을', 'forest', 'start', [
        'oppopoppopopo',
        'popo.GGG.opop',
        'opo..GGG..pop',
        'po.f..#..f.op',
        'o.SSS.#.TTT.o',
        'p.SSS.#.TTT.p',
        'ob.#######.bo',
        'p...f.#.f...p',
        'o.III.#.MMM.o',
        'p.III.#.MMM.p',
        'ob.#######.bp',
        'o.f.=====.f.o',
        'p..K==W==Q..p',
        'o.b=======b.o',
        'po..=====..op',
        'op.C..#..Z.po',
        'po.#######.op',
        'opb.f.#.f~~po',
        'poop..#n.~~po',
        'opopo.#.opopo',
    ], [[7, 13], [8, 14], [5, 11], [7, 11], [5, 13], [7, 14]], [[4, 17], [8, 17], [7, 8], [5, 5]]),
    // 고갯길을 따라 띄엄띄엄 선 쉼터 — 길이 굽는다
    makeTown('여행자의 쉼터', 'sky', 'rest', [
        'poppppopppopp',
        'pp..GGG..popp',
        'po..GGG.f..po',
        'p.f..#..TTT.p',
        'pr...#..TTT.p',
        'pIII.#####..p',
        'pIII.#.b..f.p',
        'o.####...r.Kp',
        'p.f..#######p',
        'pb..f.#.SSS.o',
        'p..Q..#.SSS.p',
        'p.===.#..#.bp',
        'o.=W=#####..p',
        'p.===.#..b..p',
        'pMMM..#.C..Zp',
        'pMMM..#.#..#p',
        'p.##########p',
        'po..f.#.nf.po',
        'opp...#...ppo',
        'popop.#.popop',
    ], [[8, 12], [9, 12], [7, 12], [4, 13], [2, 13], [2, 11]], [[9, 17], [6, 7], [4, 4], [5, 18]]),
    // 샘을 에워싼 길
    makeTown('사막 오아시스', 'ember', 'oasis', [
        'rpobrrporbrpr',
        'pr..GGG..f.rp',
        'r...GGG.....r',
        'bMMM.#.TTT..b',
        'rMMM.#.TTT.fr',
        'p.########..p',
        'r.f.#~~~#...r',
        'bK..#~~~#..Qb',
        'p=###~~~###=p',
        'r..b#~~~#b..r',
        'b.f.#~~~#.f.b',
        'rIII#####SSSr',
        'pIII..#..SSSp',
        'r.#########.r',
        'b.fC..#.Z..fb',
        'r..######...r',
        'p..f..#..b..p',
        'rb....#.n..br',
        'prb.f.#..brpr',
        'rprbr.#.rbrpr',
    ], [[5, 13], [7, 13], [2, 8], [10, 8], [4, 5], [6, 5]], [[10, 5], [4, 9], [8, 9], [5, 18]], 'sand'),
    // 바위로 둘러친 성채의 안뜰
    makeTown('북부 요새', 'frost', 'fortress', [
        'pprpprprpprpp',
        'prrr.GGG.rrrp',
        'pr...GGG...rp',
        'p..r..#..r..p',
        'rTTT.===.SSSr',
        'rTTT.===.SSSr',
        'r.=========.r',
        'p...=====...p',
        'rK..==W==..Qr',
        'r===========r',
        'p...=====...p',
        'rIII.===.MMMr',
        'rIII.===.MMMr',
        'r.=========.r',
        'p....===....p',
        'r.C..===..Z.r',
        'r.#########.r',
        'prr...#n..rrp',
        'prrrr.#.rrrrp',
        'pprpr.#.rprpp',
    ], [[5, 14], [7, 14], [4, 13], [8, 13], [4, 10], [8, 10]], [[5, 6], [7, 6], [6, 11], [5, 3]]),
    // 하늘에 뜬 둥근 섬
    makeTown('허공의 섬', 'sky', 'isle', [
        '~~~~~~~~~~~~~',
        '~~~..GGG..~~~',
        '~~f..GGG..f~~',
        '~..o..#..b..~',
        '~.III.#.SSS.~',
        '~.III.#.SSS.~',
        '~..#######..~',
        '~~.f..#..f.~~',
        '~~K.=====.Q~~',
        '~.====W====.~',
        '~~..=====..~~',
        '~.TTT.#.MMM.~',
        '~.TTT.#.MMM.~',
        '~..#######..~',
        '~~.b..#..f.~~',
        '~~~C..#..Z~~~',
        '~~.#######.~~',
        '~~~.n.#.f.~~~',
        '~~~~~.#.~~~~~',
        '~~~~~~#~~~~~~',
    ], [[5, 13], [7, 13], [4, 10], [8, 10], [4, 8], [8, 8]], [[8, 17], [5, 5], [7, 5], [5, 9]]),
    // 돌을 깐 큰길과 좌우가 같은 광장
    makeTown('황금 왕국', 'ruin', 'kingdom', [
        'opopopopopopo',
        'o.f.=GGG=.f.o',
        'p.b.=GGG=.b.p',
        'o...=====...o',
        'pIII.===.TTTp',
        'oIII.===.TTTo',
        'p.=========.p',
        'o.f=.===.=f.o',
        'p.b=.=W=.=b.p',
        'o.f=.===.=f.o',
        'p.=========.p',
        'oMMM.===.SSSo',
        'pMMM.===.SSSp',
        'o.=========.o',
        'p....===....p',
        'oK.Q.===.C.Zo',
        'p===========p',
        'o.p..===..p.o',
        'po.f.n#..f.op',
        'opopo.#.opopo',
    ], [[5, 14], [7, 14], [4, 13], [8, 13], [3, 10], [9, 10]], [[4, 8], [8, 8], [6, 6], [5, 3]]),
].map((town) => [town.loc, town])));

/** 마을 사람의 말(고르기는 `utils/townPeople.ts`) — 지금 상태(받은 임무 · 이야기 일지 · 생명)를 옮길 뿐이다. 칭호 · 전설 각인 얻는 법, 새 단서를 쓰지 말 것 */
export const TOWN_TALK = {
    REST_TIRED: '많이 지쳐 보이네요. 방을 비워 두었어요.',
    REST_ROOM: '방은 언제나 비어 있어요. 쉬어 가세요.',
    REST_READY: '푹 쉰 얼굴이네요. 오늘도 조심해서 다녀오세요.',
    QUESTS_CLAIMABLE: (count: number) => `끝낸 임무가 ${count}건 있군. 보상을 받아 가게.`,
    QUESTS_ACTIVE: (title: string) => `'${title}' 임무는 잘 되어 가나?`,
    QUESTS_IDLE: '게시판을 보고 가게. 일은 늘 있다네.',
    MARKET: '필요한 물건이 있으면 골라 봐. 안 쓰는 물건도 사 줄게.',
    CLASS: '다음 길을 고를 때가 되었군. 천천히 생각하게.',
    CLASS_WAIT: '서두르지 말게. 길은 자네를 기다린다네.',
    CRAFT: '재료를 가져오면 바로 두드려 주지.',
    CRAFT_READY: '재료가 모였군. 바로 두드려 줄까?',
    MIRROR: '돌기둥은 쓰러진 자를 잊지 않아. 손을 대 봐.',
    CRYSTAL: '크리스탈이 있으면 보여 주세요. 바꿀 만한 물건이 있을 거예요.',
    TRIAL: '모래가 다 떨어지면 오늘은 끝이네. 준비되었나?',
    STORY_NEXT: (label: string, place: string) => `'${label}' 이야기는 ${place}에서 이어진다더군.`,
    STORY_NEXT_FLOOR: (place: string, floor: number) => `${place} ${floor}층`,
    // 기억(LIVING_LOOP_SPEC §3) — 할 일이 있는 말이 없을 때만 한다
    CLASS_JOB: (job: string) => `이제 ${job}의 자세가 나오는군. 서두르지 말게.`,
    MARKET_VISITED: (place: string) => `${place}까지 다녀왔다며? 필요한 게 있으면 골라 봐.`,
    CRAFT_BOSS: (boss: string) => `${withJosa(boss, '을/를')} 쓰러뜨렸다는 소식은 들었네. 대단하군.`,
    STORY_GRAVE: (place: string) => `자네가 잃은 것이 아직 ${place}에 있네.`,
    STORY_DEATHS: '자네를 돌려보낸 빛이 아직 문에 남아 있네.',
    STORY_IDLE: '오래된 돌문일세. 아직은 잠잠하군.',
} as const;

export const TOWN_WORLD_TEXT = {
    ARIA: (loc: string) => `${loc} — 걸어 다니는 마을`,
    /** 시설 단추의 읽기 이름 — 이름표와 하는 일이 같으면 한 번만 말한다 */
    SPOT_ARIA: (name: string, action: string, badge: number, reason: string | null) => [
        name === action ? name : `${name} · ${action}`,
        badge > 0 ? `${badge}건` : '',
        reason ?? '',
    ].filter(Boolean).join(' · '),
    STORY_ACTION: '이야기',
    LEAVE_ACTION: '지역으로 떠나기',
} as const;

/**
 * 길 잃은 여행에서 보이는 마을 — 어느 안전지대에 있든 이 하나다. 마을마다 다른 배치 · 색이 어디인지를 말하지 않게 한다(길 지도의 '가린 땅'과 같은 폐허 색).
 * 시설은 어디나 같으므로 자리만 빌린다. 사람도 이 마을의 사람 그대로다.
 */
export const HIDDEN_TOWN: TownMap = Object.freeze({ ...TOWN_MAPS['시작의 마을']!, loc: MSG.BLIND_MAP_LOCATION, biome: 'ruin', exitName: '나가는 길' });
