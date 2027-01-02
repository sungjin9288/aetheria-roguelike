/**
 * 2026-12 길 필드 시제품(docs/recon/FIELD_ADVENTURE_BENCHMARK_2026-12.md) — 노드 지도의 그래프를 숲길 격자로 옮긴 모양.
 * 노드 지도처럼 씨앗에서 다시 만들고 저장하지 않는다. 칸 좌표는 아래(입구)가 y = 0이다. 표시만 한다 — 걷는 규칙은 노드 지도 그대로다.
 */

/** 길 · 나무 · 덤불 · 바위 · 꽃밭(길이 아닌 칸은 모두 장식) */
export type FieldRoadTileKind = 'path' | 'tree' | 'bush' | 'rock' | 'flowers';

export interface FieldRoadTile {
    kind: FieldRoadTileKind;
    /** 풀숲으로 그린다(표시만) — 조우가 어디 있는지 말하지 않는다 */
    grass?: boolean;
}

export interface FieldRoadPoint {
    x: number;
    y: number;
}

/** 꼭대기 마당에서 걸어 나가는 길의 끝 */
export interface FieldRoadExit {
    readonly to: string;
    /** 밟으면 떠나는 칸 */
    readonly tile: number;
    /** 푯말이 서는 칸 */
    readonly signTile: number;
}

/** 굴의 횃불대 하나 */
export interface FieldRoadTorch {
    /** 밟으면 켜지는 노드 */
    readonly nodeId: number;
    /** 횃불대가 선 칸 */
    readonly tile: number;
}

/** 샛길을 막은 것 — 덤불 · 바위 · 거미줄(설원에서는 눈벽) · 웅덩이 */
export type FieldRoadSpurKind = 'thicket' | 'boulder' | 'web' | 'pool' | FieldLandRule;

/** 땅마다 하나인 걷는 규칙(LAND_RULES_SPEC) — 물레 · 열쇠와 문 · 굳은 용암 · 빙판 · 짝 돌기둥 */
export type FieldLandRule = 'flood' | 'door' | 'crust' | 'ice' | 'rift';

/** 길에 그려 넣은 땅의 규칙(`systems/fieldLand.ts`) — 샛길은 `spurs`에 함께 있다 */
export interface FieldRoadLand {
    readonly rule: FieldLandRule;
    /** 물레 · 짝 돌기둥이 선 칸(노드 옆 한 칸) — 언제나 걷는 칸이다 */
    readonly device?: { readonly nodeId: number; readonly tile: number };
    /** 미끄러운 칸 — 화염 길동무가 녹였으면 비어 있다(그 칸들은 그냥 걷는다) */
    readonly slick: readonly number[];
    /** 빙판 전체(그림) */
    readonly ice: readonly number[];
    readonly rocks: readonly number[];
    /** 물레를 돌린 뒤인가 */
    readonly turned: boolean;
}

/** 막힌 샛길 하나(COMPANION_LOOP_SPEC §3) — 노드 옆으로 두 칸이다 */
export interface FieldRoadSpur {
    readonly kind: FieldRoadSpurKind;
    /** 샛길이 갈라지는 노드 */
    readonly nodeId: number;
    /** 막은 것이 놓인 칸 */
    readonly gateTile: number;
    /** 샛길 끝 */
    readonly cacheTile: number;
    /** 지금 길동무가 여는 샛길인가 — 아니면 두 칸 모두 걷지 못한다 */
    readonly open: boolean;
    /** 땅의 규칙으로 열렸다 — 길동무가 다녀오지 않으므로 끝 칸까지 걸어야 한다 */
    readonly walkOnly?: boolean;
}

export interface FieldRoadLayout {
    width: number;
    height: number;
    /** 행 우선(y * width + x) */
    tiles: FieldRoadTile[];
    /** 노드 id → 칸 번호 */
    nodeTiles: number[];
    /** `${from}-${to}` → 노드 칸에서 다음 노드 칸까지 걷는 칸 번호(양 끝 포함, 순서대로) */
    edgeRoutes: Readonly<Record<string, readonly number[]>>;
    /** 칸 → 그 칸을 밟으면 오르는 노드 — 풀숲에서 조우가 터지는 자리다(`pickMeetTiles`). 화면에 그리지 않는다 */
    meetTiles?: Readonly<Record<number, number>>;
    /** 굴의 횃불대 — 그 노드의 옆 칸에 선다. 굴이 아닌 지도에는 없다(`systems/caveTorch.ts`) */
    torches?: readonly FieldRoadTorch[];
    /** 막힌 샛길(`systems/fieldSpur.ts`) — 새 전투가 서는 길 지도에만 있다 */
    spurs?: readonly FieldRoadSpur[];
    /** 땅의 규칙 — 규칙이 있는 땅의 길 지도에만 있다 */
    land?: FieldRoadLand;
    /**
     * 손으로 짠 땅(걷는 마을, `systems/townWalk.ts`)의 걸을 수 있는 칸 — 있으면 이 칸들을 걷고, 없으면 길 지도의 그림이 길로 칠한 칸을 읽는다
     * (`systems/fieldTileWalk.ts`의 `readGround`). 씨앗에서 만드는 길 지도에는 없다.
     */
    walkTiles?: readonly number[];
    /** 마당 위로 이은 출구의 길(`systems/fieldRoadExits.ts`) — 넓은 지도 화면의 길 지도에만 있다 */
    exits?: readonly FieldRoadExit[];
}
