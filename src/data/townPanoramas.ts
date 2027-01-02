/**
 * 마을 무대의 전경 그림 — 안전지대마다 하나다. 사건 삽화(V4)의 지역 원본에서 세로로 잘라 만든다
 * (`python3 scripts/visual_first_scenes.py build-towns` — 원본은 그대로, 새로 그리지 않는다).
 * 시작의 마을이 인트로 그림을 함께 쓰던 동안에는 그 그림 속 인물과 무대의 주인공이 나란히 서서 주인공이 둘로 보였다.
 */
const TOWN_ART_ROOT = '/assets/scenes/town';

export const TOWN_PANORAMAS: Readonly<Record<string, string>> = Object.freeze({
    '시작의 마을': `${TOWN_ART_ROOT}/start-village.webp`,
    '여행자의 쉼터': `${TOWN_ART_ROOT}/traveler-rest.webp`,
    '사막 오아시스': `${TOWN_ART_ROOT}/desert-oasis.webp`,
    '북부 요새': `${TOWN_ART_ROOT}/northern-fortress.webp`,
    '허공의 섬': `${TOWN_ART_ROOT}/void-island.webp`,
    '황금 왕국': `${TOWN_ART_ROOT}/golden-kingdom.webp`,
});

/** 전경 그림의 원래 크기(px) — 여섯 장이 같다(`build-towns`). 그림 위에 얹는 빛이 이 비율로 그림과 같은 잘림(object-fit: cover)을 따라간다. */
export const TOWN_PANORAMA_SIZE = Object.freeze({ width: 900, height: 1024 });

/** 전경 그림 속 빛의 자리 — 가운데와 크기 모두 그림에 대한 %다(무대 칸에 대한 %가 아니다). */
export interface TownGateLight {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** 시작의 마을 언덕 위 돌문(빛나는 문 안쪽은 그림의 x 595 ~ 652 · y 82 ~ 172px) — 쓰러진 자가 돌아오는 제국의 돌기둥이다. */
const TOWN_GATE_LIGHTS: Readonly<Record<string, Readonly<TownGateLight>>> = Object.freeze({
    '시작의 마을': Object.freeze({ x: 69.3, y: 12.4, width: 22, height: 23 }),
});

export const getTownGateLight = (loc: string | null | undefined): Readonly<TownGateLight> | null => (
    loc ? TOWN_GATE_LIGHTS[loc] ?? null : null
);

export const getTownPanorama = (loc: string | null | undefined): string | null => (
    loc ? TOWN_PANORAMAS[loc] ?? null : null
);
