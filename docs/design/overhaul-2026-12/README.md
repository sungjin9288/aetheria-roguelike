# 디자인 고도화 2026-12 — 방향 컨셉

GPT 이미지 API로 만든 방향 컨셉이다. 결정 전 자료이고 게임 화면이 아니다. 화풍 기준은 `public/assets/intro/aetheria-starting-village.webp`(다크 하이판타지 치비 픽셀 아트).

| 파일 | 방향 |
|---|---|
| `concept-a.webp` | 그림 지도 · 갈림길 — 지역 하나를 세로 그림 지도로, 노드 8~10개 · 갈림 2개 · 꼭대기 보스 문 |
| `concept-b.webp` | 옆으로 걷는 무대 — 시차 배경 위를 걷고, 위에 지역 진행 띠, 아래에 조우 선택 카드 |
| `concept-c.webp` | 디오라마 섬 · 핀 — 아이소메트릭 지역 그림에 지점 5~6개, 양옆 출구 |
| `concept-d.webp` | 전투 무대 — 옆 시점 대결, 적 의도 칩, 2×2 행동 단추 + 기술 칩 |
| `concept-e.webp` | 살아 있는 마을 — 시설을 건물 배지로, 출발 단추 하나 |
| `concepts-sheet.webp` | 다섯 장 비교 |
| `biome-backgrounds-sheet.webp` | A 확정 뒤 바이옴 배경 8종(forest · water · ember · frost · sky · arcane · abyss · ruin, `src/systems/fieldBiome.ts` 목록) — 길 · 노드는 그리지 않고 게임 화면이 겹쳐 그린다 |
| `one-world-before-after.webp` | 하나의 세계 — 지금 화면과 목업 비교(`ONE_WORLD_PLAN.md`, 게임 전체로 진행) |
| `one-world-actual-phone.webp` · `one-world-actual-desktop.webp` | 하나의 세계 — 12월 27일 오전 개발 서버에서 찍은 실제 화면(390 × 844 열 장 · 1440 × 900 두 장) |

게임 전체 고도화(요즘 인기 게임 대조, 2026-12-28): `GAME_OVERHAUL_PLAN.md` — 첫 조각은 고요한 숲으로 결정했다. 규칙 · 측정 · 진행은 `FOREST_SLICE_SPEC.md`(설정 '숲 조각 시험', 처음에는 꺼져 있다)

포켓몬류 대조와 길동무 설계(2026-12-29): `COMPANION_LOOP_PLAN.md` — 사냥 지역 45곳의 종 198개와 걷는 마을 여섯 곳까지 넓혔다. 규칙 · 측정은 `COMPANION_LOOP_SPEC.md`, 시안은 `companion-mock.webp`

땅의 규칙과 실내(2026-12-30): `LAND_RULES_SPEC.md` — 물길 · 잠긴 방 · 굳은 용암 · 빙판 · 짝 돌기둥, 실내 여섯 곳의 바이옴 `hall`.

결정: **A 그림 지도**. B · C는 기각.

미로 대체 근거: `docs/recon/MAP_STRUCTURE_BENCHMARK_2026-12.md`.
