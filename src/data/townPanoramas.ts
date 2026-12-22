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

export const getTownPanorama = (loc: string | null | undefined): string | null => (
    loc ? TOWN_PANORAMAS[loc] ?? null : null
);
