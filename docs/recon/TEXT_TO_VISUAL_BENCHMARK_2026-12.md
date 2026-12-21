# 글 대신 그림 · 연출 벤치마크 — Slay the Spire · Darkest Dungeon · Loop Hero · Buriedbornes (공개 자료, 2026-12-21)

**계기:** 소유자 결정(2026-12-21) "글 흔적 걷어내고 전체적으로 고도화 진행한 후에 실기기 테스트." 글로 설명하는 화면을 그림 · 연출로 바꾸는 고도화의 근거 자료다.
**대상 분류 C:** 공개 자료(공식 위키 · 개발사 뉴스레터 · 리뷰 · 리뷰 집계 · 플레이어 토론)만 봤다. 원리와 측정 가능한 패턴만 참고하고, 다른 게임의 그림 · 아이콘 모양 · 문구 · 캐릭터는 쓰지 않는다.
**검색 범위:** 영어 검색 17회, 페이지 14개 시도(차단 5), 실제 사용 약 20개. GDC 강연 본문 2편(StS 2019 · DD2 2024)은 초록만 읽었다. 한국어 리뷰는 범위 밖이다.

근거 유형: [문서] 공식 · 개발자, [관찰] 리뷰 · 위키 · 토론, [집계] 리뷰 자동 집계, [추정].

---

## 1. 관찰한 사실

### 1.1 전투 결과

- **다음 판단에 필요한 정보는 고정 위치의 아이콘 + 숫자다.** Slay the Spire는 적의 다음 행동을 아이콘 + 피해 수치로 보이고, 공격 아이콘은 피해 구간별 7단계다 [문서, [위키 Intent](https://slaythespire.wiki.gg/wiki/Intent)]. 원래 표시를 Steam 플레이테스트 뒤 "방송 화면에서 한눈에 읽히는 것"으로 바꿨다 [관찰, Ars 인터뷰 2차 요약 [nintygamer](https://nintygamer.com/slay-the-spire-war-stories/)].
- **전투 기록 창이 있다는 근거는 네 게임 모두에서 찾지 못했다.** StS2용 전투 기록 모드가 여럿 있다는 것이 간접 근거다 [관찰, [Nexus 100](https://www.nexusmods.com/slaythespire2/mods/100)]. "기본 게임에는 기록 창이 없다"는 [추정].
- **연출의 강도는 사건의 크기에 맞춘다.** Darkest Dungeon은 공격마다 카메라를 확대한다. 확대를 지우는 모드의 작성자가 치명타 확대만 남겼고 댓글은 "전투가 빨라졌다"였다 [관찰, [Steam 토론](https://steamcommunity.com/app/262060/discussions/4/618453594749180956/) — 표본 소수 · 2015년]. 리뷰는 애니메이션을 "절제됐지만 타격감 있다"고 평했다 [관찰, [RPGamer](https://rpgamer.com/review/darkest-dungeon-review/)].
- **수치 비교는 색 하나로 한다.** DD는 유리한 값 금색 · 불리한 값 빨간색이다 [관찰, [LP](https://lparchive.org/Darkest-Dungeon/Update%2002/)].
- **드문 결정적 판정만 의식처럼 연출한다.** DD 붕괴 판정은 배너가 시험을 알리고 → 긴장된 멈춤 → 전체 화면 공개 순서이고, 변화량은 "+20 Stress!"처럼 숫자로 직접 보인다 [문서, [Sigman & Bourassa 2015](https://gamedeveloper.com/design/game-design-deep-dive-i-darkest-dungeon-s-i-affliction-system)].
- **보상은 위치 변화로 보인다.** Loop Hero는 떨어진 아이템이 장비 격자 칸에 들어가는 것으로 획득을 보인다 [문서, [포스트모템](https://www.gamedeveloper.com/design/postmortem-loop-hero)].
- **해설은 짧은 한 줄 · 소리다.** 내레이터 대사 표본 4건은 2 ~ 12단어이고 치명타 · 처치 종류 · 생명 50% · 상자에 묶여 발동한다 [관찰, [위키](https://darkestdungeon.wiki.gg/wiki/The_Ancestor)]. DD의 내레이터 음성 해설이 리뷰마다 반복 칭찬된다 [관찰, [PC Gamer](https://pcgamer.com/darkest-dungeon-review)].
- **확인하지 못한 것:** 떠오르는 숫자 · 흔들림 · CRIT 글자의 세부(위키 Combat 404). 영상 측정이 필요하다.

### 1.2 사건 장면

- **StS2는 사건 방을 전면 삽화로 바꿨다.** 일부 사건에 애니메이션 · 입자 · 빛을 넣었고, 선택지는 "동사: 결과 수치"이며 아무것도 하지 않는 선택지는 피한다 [문서, [Mega Crit 2025-06](https://megacrit.com/news/2025-6-12-neowsletter-issue-11/)]. 리뷰도 사건 화면이 "더 많은 공간을 자신 있게 차지한다"고 했다 [관찰, [Dawn](https://www.dawn.com/news/2004704)].
- **본문은 짧고, 대가는 버튼에 쓴다.** StS 사건 표본 2건의 본문은 영어 25 · 51단어(2 · 4문장)이고, 버튼은 `[행동] + 기계적 결과 한 줄`, 서사 문장은 고른 뒤 1 ~ 3문장이다 [관찰, 위키 원문 [Big Fish](https://slaythespire.wiki.gg/wiki/Big_Fish) · [Golden Idol](https://slaythespire.wiki.gg/wiki/Golden_Idol_(Event)) — 표본 2]. 한국어로 약 80 ~ 150자라는 환산은 [추정]이다. Aetheria의 이야기 본문 중앙값은 약 80자(체인 31개) · 41자(폴백 풀 212개)라 길이는 이미 그 범위 안이다.

### 1.3 진행 알림(레벨 업 · 획득 · 임무 · 경고)

- **네 게임 모두에서 형식 · 표시 시간의 공개 근거를 찾지 못했다.** 가장 큰 공백이다. 정하려면 영상 프레임 측정이나 자체 플레이테스트가 먼저다.

### 1.4 마을 · 허브

- **건물 그림이 메뉴 입구다.** DD의 마을은 건물 8곳이 곧 기능이다 [문서, [wiki.gg](https://darkestdungeon.wiki.gg/wiki/Locations_(Darkest_Dungeon))]. Loop Hero 캠프도 건물이 해금 입구다 [관찰, [가이드](https://progameguides.com/loop-hero/all-camp-buildings-in-loop-hero/)]. 효과를 평가한 자료는 없다.

### 1.5 반복 평

- **반면교사 — 작은 그림 + 잦은 반복은 지루하다.** Loop Hero에 대해 서로 독립된 리뷰 3곳이 "아주 작은 스프라이트 · 제한된 애니메이션"([Ars](https://tagteam.harvard.edu/hub_feeds/3382/feed_items/2900969)), "작고 놓치기 쉬운 적 아이콘"([GameSpot](https://gamespot.com/reviews/loop-hero-review/1900-6417656/)), "5초마다 전투인데 볼 것이 거의 없다"([AotF](https://attackofthefanboy.com/reviews/loop-hero-review/))고 썼다 [관찰].
- **글이 많은 게임의 상위 불만은 글의 양이 아니다.** Buriedbornes Steam 리뷰 1,310건(긍정 88%) 집계에서 부정 상위는 설명 부족 46건 · 번역 품질 36건 · 모바일 UI를 PC로 옮김 32건이다. 긍정 쪽에 "단순한 UI에도 불구하고 깊다" 59건이 있다 [집계, [Vaporlens](https://vaporlens.app/app/2153310/buriedbornes_dungeon_rpg) — 분류 방법 비공개]. "글이 많아 지루하다"는 반복 평은 찾지 못했다(공백이지 반증이 아니다).
- **세로 모바일 턴제의 칭찬 UX는 길게 눌러 보기 · 되돌리기다** [관찰, [Slice & Dice App Store](https://apps.apple.com/app/slice-dice/id6449848963)]. 노치가 정보를 가린다는 사용자 지적도 있다.

---

## 2. Aetheria에 옮길 원리

1. **다음 판단에 필요한 정보는 고정 위치의 아이콘 + 숫자.** 문장 기록은 확인용으로만 남긴다.
2. **연출 강도 = 사건 크기.** 일반 공격은 흔들림 · 숫자, 치명타 · 처치 · 보스 전환 · 레벨 업에만 큰 연출.
3. **사건은 삽화가 화면의 주인, 선택지는 '동사: 결과'.** 결과를 얼마나 미리 보일지는 기존 원칙(발견 우선 · 권고 금지, Wave 88 · 102 · 103)에 맞춘다.
4. **잦은 반복 화면(일반 전투 · 탐험)에는 작아도 분명한 움직임.**
5. **글을 지우기 전에 설명 구조를 지킨다.** 상세는 길게 눌러 펼친다.

## 3. 옮기지 말 것

- 다른 게임의 그림 · 아이콘 모양 · 문구 · 캐릭터 · 내레이터 대사.
- 모든 공격에 확대 연출(DD 기본값에 대한 반발).
- 마우스 오버 전제 정보 확인 — 모바일은 누르기 · 길게 누르기.
- 근거 없는 수치 목표("본문 N자", "알림 N초") — 측정 자료가 없다.
- 노치 · 홈 표시줄 영역의 정보 배치.
