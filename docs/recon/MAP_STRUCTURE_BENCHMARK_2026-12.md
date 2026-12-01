# 미로를 대신할 탐험 구조와 화면 표현 벤치마크 (공개 자료 데스크 리서치)

**결론:** 짧게 끊어 하는 로그라이트 가운데 근거를 확인한 사례는 모두 칸 단위 미로가 아니라 **"다음 갈 곳 2~4개 중 하나를 고르는" 구조**입니다(분기 노드 지도, 방과 문, 지역 선택, 갈림길 길). 이 구조에서는 상자·정예·보스가 아이콘으로 미리 보입니다. 미로 구조를 직접 비판한 근거로는 두 가지를 확인했습니다.
- 길고 미로 같은 공간에 랜덤 조우가 붙으면 지루하다는 논평이 여럿 있습니다.
- 칸 단위 방·복도 구조를 쓴 Darkest Dungeon은 후속작 2편에서 "갈림길이 있는 길"로 바꿨습니다(공식 사유는 "다른 구조를 원했다").

모바일에서 절차 생성 격자 미로를 직접 겨냥한 불만 자료는 찾지 못했습니다.

근거 유형 표기: [문서] 개발자·공식, [관찰] 위키·가이드의 게임 관찰, [논평] 리뷰·포럼·에세이, [추정] 제 추론.

---

## 1. 탐험 구조 비교

| 구조 | 대표 사례 | 한 걸음의 결정 | 보스·상자·정예 표시 | 장점 | 알려진 불만 | 근거 |
|---|---|---|---|---|---|---|
| 분기 노드 지도(아래에서 위로 가는 DAG) | Slay the Spire | 연결된 다음 노드 중 하나를 고름. 막 1개 = 15층 + 보스, 시작 노드 6개, 노드 종류 7개(몬스터·정예·이벤트·상점·휴식·보물·보스) [관찰] | 막 전체가 1층부터 보이고, 정예는 해골 아이콘. "?"는 이벤트·몬스터·상점·보물 중 하나로 결정되며, 이벤트가 오래 없을수록 이벤트 확률이 오름 [관찰] | 개발자 표현으로 "지도가 위험·보상과 계획의 층을 더한다", 경로 아이디어는 FTL에서 옴 [문서] | 길들의 가치가 비슷하면 고르는 의미가 없고, 정예가 늘 이득이면 지도가 "정예 찾기"로 무너짐. 너무 읽기 쉬우면 얕아짐 [논평] | [IGF 인터뷰](https://www.gamedeveloper.com/disciplines/road-to-the-igf-mega-crit-games-i-slay-the-spire-i-) · [지도 정리](https://saschb2b.github.io/game-mechanics/games/slay-the-spire/map-and-nodes) · [DAG 개념](https://saschb2b.github.io/game-mechanics/concepts/branching-dag-map) |
| 같은 계열 변형 | Inscryption · Cult of the Lamb · Monster Train | Inscryption은 아래에서 위로 한 줄씩 고르고, 처음 세 지도는 끝이 중간 보스. Cult of the Lamb은 갈림 2~4개에 1~3층 앞까지 보임 [관찰] | 미리 본 가지는 점선, 지나온 길은 실선 [관찰] | 짧은 판 안에서 계획이 가능함 | Inscryption의 줄 패턴이 늘 3개씩 반복된다는 불만(모드 소개문) [논평] | [Inscryption 가이드](https://sites.google.com/view/kaycees-mod-general-info/tips/map-nodes) · [노드 생성 모드](https://thunderstore.io/c/inscryption/p/MrRandom/Configurable_Node_Generation) |
| 방과 문 선택 | Hades | 방을 정리하면 문 2~3개가 열리고 고름(문 개수는 [추정]) | 문 위에 보상 기호가 뜨고 테두리 월계관 색(파랑·금색)으로 등급을 구분. 해골 표식이 붙은 문은 강적 [관찰] | 구역별 방 수 14·10·11, 보스는 14·24·36번째 방 [관찰]. 방은 손으로 만들고, 다양성은 지형이 아니라 전투에서 냄 [문서] | 개발자 발언: 방을 조립식으로 만드는 것이 방을 더 만드는 것보다 손이 많이 가고, 장애물을 무작위로 바꿔도 변화가 "꽤 제한적" [문서] | [DigiPen 인터뷰](https://digipen.edu/showcase/news/eduardo-gorinstein-delivers-challenge-and-fun-hades) · [PCInvasion](https://pcinvasion.com/hades-campaign-encounters-guide/2) · [Shacknews](https://shacknews.com/article/122186/door-symbol-meanings-hades) |
| 한 줄로 이어지는 방(세로 화면) | Archero / Archero 2 | 길 선택 없이 다음 방으로 감. 판단은 각 방의 능력 고르기에서 함 | 고정 박자: 도입 1 → 전투 4 → 천사 1 → 전투 4 → 보스 1 = 11단계 묶음. 지도는 휴대폰 한 화면에 들어가 적이 다 보임. 전투 하나는 1분 미만 [논평]. Archero 2는 장당 약 50방, 10방마다 보스 [관찰, 팬 가이드라 신뢰 낮음] | 짧게 끊어 하기 좋고 박자를 예측할 수 있음 | 한 화면을 넘는 맵과 시간 제한 웨이브는 읽기 어렵다는 불만. Archero 2는 메뉴와 보상 수령 칸이 너무 많다는 평 [논평] | [Game Developer](https://gamedeveloper.com/design/finding-the-fun-archero-part-1---gameplay) · [Android Authority](https://www.androidauthority.com/archero-2-3517511/) · [Archero 위키](https://archero.fandom.com/wiki/Land_of_Doom) |
| 저절로 걷는 길 + 이벤트 | Capybara Go · Loop Hero | Capybara Go는 탭 한 번에 하루가 지나고, 천사가 보통 2택, 전투는 싸움/도망 2택. 장 하나 = 60일, 시작에 에너지 5 [관찰] | 정예는 "보스급"으로 표시. 오두막·캠프는 회복 [관찰] | 조작 부담이 거의 없고 고르기에만 집중. Loop Hero는 "묘하게 차분하다"는 평 [논평] | Loop Hero는 직접 조종이 없고, 겹친 효과의 설명이 부족하다는 평 [논평] | [GamingOnPhone](https://gamingonphone.com/guides/capybara-go-beginners-guide-and-tips) · [Pocket Gamer](https://www.pocketgamer.com/capybara-go/guide/) · [PC Gamer](https://pcgamer.com/loop-hero-review) |
| 방-복도 지도(칸 단위) | Darkest Dungeon 1 | 방에서 다음 복도를 고름. 복도는 1~8칸이고 칸마다 1라운드로 침 [관찰] | 처음엔 어둡고, 방에 들어설 때 영웅마다 25% 확률로 주변을 정찰해 내용이 드러남. 빛이 낮으면 재등장 확률 +2.5~5% [관찰] | 빛·정찰로 긴장감을 만듦 | 이미 지난 복도에 다시 들어가면 전투·함정이 다시 생길 수 있고, 거꾸로 걸으면 스트레스가 큼. 긴 원정은 막다른 길이 많고 30~45분 걸린다는 글. 후속작은 "갈림길이 있는 좁은 길"로 바꿈 [관찰·논평·문서] | [DD 위키 지도](https://darkestdungeon.wiki.gg/wiki/Dungeon_map) · [원정](https://darkestdungeon.wiki.gg/wiki/Expedition) · [PC Gamer DD2](https://www.pcgamer.com/darkest-dungeon-2-charts-a-new-path-through-terror-in-a-roguelike-road-trip-to-save-humanity/) · [NME](https://www.nme.com/features/darkest-dungeon-2-how-redhook-studios-are-reinventing-their-roguelike-classic-3085987) |
| 지역(보드) 선택 | Into the Breach | 섬 하나에 지역 8개(본부 1 + 임무 7). 확보한 지역과 맞닿은 곳만 고를 수 있고, 4개를 하면 본부전이 열리며 나머지 3개는 잠김 [관찰] | 지역마다 보너스 보상을 미리 보여 줌 [관찰] | 한 화면 안에서 지역끼리 맞닿는 관계가 곧 고르기 | (못 찾음) | [Into the Breach 위키](https://intothebreach.fandom.com/wiki/Islands) |
| 작은 층 지도 | Dicey Dungeons | 층 지도 위에서 몬스터·상자·상점·출구 사이를 이동 [관찰] | 칸 위에 아이콘으로 표시 | — | 층당 노드 수와 생성 규칙은 찾지 못함 | [Wikipedia](https://en.wikipedia.org/wiki/Dicey_Dungeons) |

**충돌 표시:** Slay the Spire 1막의 고정 층은 자료끼리 다릅니다. 한쪽은 "6층 보물·9층 휴식", 다른 쪽은 "9층 보물·15층 휴식"입니다. 막 길이도 15층+보스와 17층(층을 세는 방식 차이로 보임)으로 갈립니다. 어느 쪽이 맞는지는 확정하지 못했습니다. Monster Train의 "링당 2갈래"는 근거를 찾지 못했습니다.

## 2. 화면 표현 원칙

- **한 손 조작** [문서·관찰]: Hoober의 2013년 관찰 연구(1,333명)에서 한 손 사용 49%, 한 손으로 받치고 다른 손으로 터치 36%, 두 손 15%였습니다. 2013년 기기 기준이라는 한계가 있습니다. 주 행동은 엄지가 닿는 아래쪽에 두는 것이 이 연구의 결론입니다. [UXmatters](https://uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php)
- **터치 칸 크기** [문서]: Apple 44×44pt, Material 48dp(약 9mm), WCAG AAA 44px·AA 24px. 390px 폭이면 가로로 44pt 칸이 약 8.8개 들어갑니다. 13열 미로의 한 칸은 약 30pt라 이 기준 아래입니다 [추정, 계산]. [Apple](https://developer.apple.com/design/tips) · [Google](https://support.google.com/accessibility/android/answer/7101858)
- **무대 크기** [논평]: Archero의 전투 맵은 휴대폰 한 화면에 들어가 적이 모두 보이고, 한 화면을 넘는 맵은 읽기 어렵다는 지적이 나왔습니다. [Game Developer](https://gamedeveloper.com/design/finding-the-fun-archero-part-1---gameplay)
- **픽셀 아트 일관성** [논평·가이드]:
  - 픽셀 격자는 하나로 통일합니다. 크기가 다른 픽셀이 섞이는 것(mixels)이 가장 흔한 실패입니다.
  - 확대는 정수 배(200·300·400%)와 nearest-neighbor 방식으로 합니다.
  - 팔레트는 스프라이트 하나에 16색을 넘으면 많다는 것이 경험칙이고, 4~32색 범위가 제안됩니다.
  - 자산 전체에 같은 격자와 팔레트를 씁니다.

  공식 표준은 아니고 경험칙입니다. [Unity 용어집](https://unity.com/glossary/pixel-art) · [dev.to](https://dev.to/vicero/how-to-enforce-a-consistent-pixel-art-palette-4alo) · [androidarts](https://www.androidarts.com/pixtut/pixelart.htm)
- **UI 명료성 평가** [논평]: Archero 2는 "깨끗하고 아이콘이 알아보기 쉽다"(조작·UI 8/10)는 평과 "메뉴와 보상 수령 칸이 늘었다"는 평이 엇갈립니다. 플레이 스토어 리뷰 요약에는 전투 중 공격 효과를 꺼서 화면을 덜 어지럽게 하려는 요청이 있지만, 신뢰도가 낮은 분석 사이트 자료입니다. Hades는 실루엣과 대비가 가독성을 우선한다는 분석이 있으나 2차 논평이고 품질이 약합니다. [GamingOnPhone](https://gamingonphone.com/reviews/archero-2-game-review) · [MCV](https://mcvuk.com/business-news/behind-the-art-of-hades-we-value-artistic-integrity-and-excellence-in-artistic-craft-at-supergiant-however-were-first-and-foremost-a-game-design-lead-team/)
- **무대와 UI의 면적 비율 수치는 찾지 못했습니다.** 원하시면 스크린숏을 직접 재는 관찰을 따로 해야 합니다.

## 3. 미로·조우·걷기에 대한 불만 근거

- **길고 미로 같은 던전 + 높은 조우율은 지루하다** [논평, 여러 독립 출처]: 에세이 한 편, Kotaku(Bravely Default의 조우율 −100%~+100% 슬라이더 소개), Game Developer(지도마다 조우율을 다르게 하자는 제안). Wikipedia도 "랜덤 조우는 탐험을 막는다"고 적지만 출처 필요 표시가 붙어 있습니다. 한 개발 일지는 이동 거리가 길수록 조우가 늘어 지름길을 넣었다고 적었습니다. [Substack](https://matthewmarchitto.substack.com/p/random-encounters-less-is-more) · [Kotaku](https://kotaku.com/the-one-feature-all-modern-jrpgs-should-have-1508232852) · [Game Developer](https://www.gamedeveloper.com/game-platforms/revisiting-random-encounters) · [devlog](https://strayvoltage.itch.io/the-mines/devlog/820722/the-mines-devlog-002)
- **절차 생성 레벨은 비슷비슷하고 빈 공간이 많다** [논평·개발자 경험]:
  - Soul Reaper 팀은 생성 레벨이 지루해 손으로 만든 레벨로 바꿨습니다.
  - Rogue Machine은 "맵이 비고 평평하다"는 피드백을 받았습니다.
  - 반대 사례도 있습니다. The Swindle은 손으로 만든 레벨이 반복적이라 생성 방식으로 옮겼습니다.

  [Game Developer](https://gamedeveloper.com/design/3-failings-of-procedurally-generated-game-design) · [Soul Reaper](https://powerlevelstudios.itch.io/soul-reaper/devlog/5358/opinion-are-procedurally-generated-levels-all-that-great) · [Rogue Machine](https://www.moddb.com/games/rogue-machine/features/rogue-machine-map-design)
- **눌러서 걷기** [논평]: Pixel Dungeon 계열은 "누르면 최단 경로로 간다"를 오히려 장점으로 평가받았습니다. 걷기 조작 자체에 대한 불만은 찾지 못했습니다. [goodolddays](https://goodolddays.net/en/game/Shattered-Pixel-Dungeon)
- **안개(시야 제한)** [관찰]: Darkest Dungeon은 안개를 빛·정찰 자원과 묶어 긴장으로 씁니다. 반면 분기 지도 계열은 1~3층 앞 또는 전체를 보여 줍니다. 안개 자체에 대한 모바일 불만 자료는 찾지 못했습니다.

**시사점 [추정]:** 지금 지역 규칙(조우, 상자와 2% 미믹, 게이지가 차면 보스 문, 출구 여러 개, 성격 카드, 결정론 씨앗)은 "지역 1개 = 작은 노드 지도(예: 6~10걸음, 갈림 2~3개, 출구가 마지막 줄의 노드)"로 거의 그대로 옮길 수 있습니다. 보스 문은 게이지가 차면 열리는 끝 노드가 됩니다. 성격 카드는 노드 종류 비율을 바꾸는 역할을 하고, 자동 걷기는 다음 갈림까지 자동으로 진행하는 기능이 됩니다. 이미 있는 지역 메달리온 그림은 노드 아이콘으로 다시 쓸 수 있습니다. 이 방향은 플레이테스트로 검증해야 합니다.

---

## 최종 표

| 질문 | 상태 | 결론 | 근거 유형·링크 | 찾은 범위 |
|---|---|---|---|---|
| Q1 미로 대신 쓰는 구조 | 일부 | 분기 노드, 방과 문, 한 줄 방, 저절로 걷는 길, 지역 선택이 주류. 한 걸음 선택지는 2~4개이고, 보상·위험은 아이콘으로 미리 보임 | 관찰·문서·논평 (1절 링크) | StS·Hades·Archero·Capybara·Loop Hero·DD1/2·ITB·Inscryption·Dicey. Monster Train 링 구조와 Dicey 노드 수는 미해결 |
| Q1 세부 수치 | 일부 | StS 15층+보스·시작 6개·종류 7개, Hades 14/10/11, Archero 11단계 묶음, Capybara 60일, ITB 8지역 중 4개, DD 복도 1~8칸·정찰 25% | 관찰 (팬 위키·가이드). StS 고정 층은 자료끼리 충돌 | 공식 수치 문서는 없음 |
| Q2 화면 원칙 | 일부 | 한 손 49%, 터치 44pt/48dp, 픽셀 격자 하나·정수 배율·스프라이트당 ≤16색, 한 화면에 들어가는 무대 | 문서(Apple·Google·Hoober)·논평 | 무대/UI 면적 비율과 2023~2026 세로 화면 RPG 화면 분석은 미해결 |
| Q3 미로 불만 | 일부 | 긴 미로 + 랜덤 조우는 지루하고, 절차 생성은 비슷하고 비어 보임. DD는 후속작에서 길 구조로 전환 | 논평·문서 | 모바일 절차 생성 격자 미로를 직접 다룬 불만은 찾지 못함 |

**검색 범위:** 2026-12-01, 영어 웹 검색 약 25회와 페이지 열람.
- 열지 못한 곳: Slay the Spire·Hades fandom 위키(402), Capybara 위키(403). 그래서 같은 내용의 2차 정리 페이지를 썼고, 신뢰도는 한 단계 낮습니다.
- 다루지 않은 곳: GDC Vault, Reddit, 앱 스토어 리뷰 대량 분석, 한국어 자료. 주제가 해외 게임이라 한국 1차 자료는 해당이 없는 것으로 판단했습니다.
- 가장 약한 근거: Archero 2와 Capybara Go 수치(팬 가이드)와 Hades 가독성 분석(2차 논평)입니다. 이 셋은 중간 신뢰도 이하로 다뤄 주세요.

만든 파일은 없습니다.
