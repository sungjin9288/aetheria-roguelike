# 길은 모두 걷는다 · 조이스틱 걷기 · 마주 보는 전투 · 화면 정리 (2026-12-26)

소유자가 iPhone에서 `c105c0c6`(PR #292)을 써 본 뒤 한 말 그대로:

> 좋아 많이 고도화 되었는데 더 깔끔하고 명료해야해.
> CLI 게임 느낌을 더 벗어나는게 좋을거 같기도해.
> 그리고 싸움 들어가면 몬스터가 유저를 봐야하는데 다른데를 보고 있음.
> 맵에서 길 모양은 전부 다 갈 수 있어야하는데 멈춰지고.
> 플레이어가 이동을 선택하는 조이스틱 느낌을 내려면 유저가 어딜 눌러서 이동시키던 전부 이동할 수 있도록 해야지
> 한칸씩이 아니라 자연스럽게

`STEP_WALK_ENCOUNTER_PLAN.md` §2의 "입력 한 번 = 한 칸" · "먼 곳을 눌러도 한 칸" · "이어지지 않은 노드로 새지 않는다"는 이 문서가 대신한다.

## 1. 원인

| 증상 | 원인 |
| --- | --- |
| 길인데 멈춘다 | 걸을 수 있는 칸이 `getWalkableFieldTiles` = 지금 노드에서 이어진 다음 노드로 가는 길의 합집합뿐이다. 그림에는 모든 노드의 길이 있는데 지나온 길 · 옆 갈래는 벽이다. 누른 쪽이 막히고 갈래가 둘이면 선다(`getHeldFieldDirection`). 노드를 밟을 때마다 누르던 입력이 무효가 된다 |
| 어디를 눌러도 가지 않는다 | 누른 자리가 네 방향 하나로 바뀌고 한 칸만 간다 |
| 한 칸씩 끊긴다 | 짧은 누르기는 언제나 한 칸이고, 모퉁이가 직각이다 |
| 몬스터가 다른 데를 본다 | 254종 모두 새 동작 시트를 쓰는데, 무대(`utils/combatStageLayout.ts`)는 "시트는 모두 왼쪽을 본다"고 가정하고 그대로 그렸다. 실제 시트에는 오른쪽 · 정면을 보는 대기 자세가 섞여 있었고(슬라임도), 옛 방향 표(`data/monsterFacing.ts`)는 시트에 적용되지 않았다 |

## 2. 길은 모두 걷는다 (규칙 변경)

- 걸을 수 있는 칸은 **그 지도에 길로 그려진 칸 전부**다. 안개로 가려 그리지 않은 길은 아직 길이 아니다.
- `AT.FIELD_STEP {nodeId}`를 받는 노드: 이미 밟은 노드이거나, 층이 **밟은 가장 높은 층 + 1 이하**인 노드. 층 건너뛰기는 여전히 없다.
- 이미 밟은 노드는 `moved`다 — `pos`만 바뀌고 조우 · 상자 · 기척이 다시 일어나지 않는다. 꼭대기 마당은 다시 밟으면 다시 고를 수 있다.
- 자동 걷기 · 자동 탐험 · 자연 플레이 드라이버 · 노드 지도 단추는 지금처럼 이어진 위쪽 노드만 고른다(결과가 바뀌지 않아야 한다).
- 게임 난수 · 세이브 봉투 · `DATA_VERSION`은 그대로다. 노드 하나가 탐험 한 번인 것도 그대로다.

## 3. 조이스틱 걷기

- **누르기**: 화면 어디든 누르면 그 자리에서 가장 가까운 길 칸까지 길을 찾아 이어 걷는다. 짧게 눌렀다 떼도 끝까지 간다. 목적지에 작은 표시를 둔다. 걷는 중 다른 곳을 누르면 바로 그쪽으로 바꾼다.
- **누르고 있기**: 손가락을 따라 목적지가 바뀌며 이어 걷고, 떼면 선다.
- **밀기**: 누른 자리를 중심으로 조이스틱이 나타난다. 민 각도(네 방향이 아니라 각도)로 이어 걷고, 떼면 선다. 길이 꺾이거나 갈라져도 민 쪽으로 가장 잘 나아가는 길을 골라 멈추지 않는다.
- **방향키 · WASD**: 밀기와 같다(두 키를 함께 누르면 대각선).
- 노드를 밟아도 전투 · 창 · 사건이 열리지 않으면 계속 걷는다. 열리면 누르던 입력은 무효다.
- 열지 않은 상자는 목적지로 고른 것이 아니면 비켜 간다. 비켜 갈 길이 없으면 밟는다(멈춰 서지 않는다). 조이스틱은 직접 모는 것이라 비켜 가지 않는다.
- 모퉁이는 둥글게 돈다. 자리 · 발 · 화면이 한 시계에서 나오는 것(`systems/fieldRoadMotion.ts`)은 그대로다.
- 보조 기술용 노드 단추 · 움직임 줄이기는 그대로 지킨다.

## 4. 마주 보는 전투

- 무대의 적은 모두 왼쪽의 주인공을 본다. 방향은 시트 생성기의 `SHEET_FIXES`(`mirror` 칸 전체 · `turn` 머리만)에서만 굽고, 화면에서는 뒤집지 않는다.
- 254종 × 세 자세를 눈으로 분류했다(`tests/fixtures/monster-sheet-facing.json`, 화소 해시와 함께): 오른쪽 0. 대기 자세는 왼쪽 214 · 정면 9 · 얼굴 없음 31이고, 92종을 돈 쓰지 않고 고쳤다.
- 대기가 정면으로 남은 9종(고목 골렘 · 눈보라 정령 · 무한의 화신 · 박쥐 떼 · 살아있는 마법서 · 서리 골렘 · 수정 지킴이 · 함정 수호자 · 허무의 전령)은 새 그림이 있어야 한다 — 9장 약 $2.0(Batch 약 $1.0), 소유자 승인 필요.

## 5. 화면 정리

2026-12-26 점검(430 × 932 · 375 × 667, `c105c0c6`). 관통하는 원인은 셋이다: 판단 정보를 `목적지 · 숲`처럼 이름표 + 글로 적는다, 같은 사실을 칩 · 문장 · 단추가 두세 번 말한다, 쓸 수 없거나 빈 칸이 늘 떠 있다. 표시 계층만 바꾸고 판단에 필요한 정보(예상 피해 · 보상 · 대가 · 못 하는 이유)는 모양만 바꾼다.

| 묶음 | 화면 | 고칠 모습 |
| --- | --- | --- |
| A | 이동 | 지도 · 마을 무대를 그대로 두고 갈림길만 아래에. 잠긴 곳은 자물쇠 + 레벨만 |
| A | 빠른 칸 | `HP150` 대신 물약 그림 + 남은 개수(회복량은 읽기 이름에). 빈 칸은 옅은 윤곽 |
| A | 길 지도 조작판 | 잠긴 자동 탐험은 작은 자물쇠 단추(이유는 누르면), 완료 임무는 한 줄 |
| A | 마을 조작판 | 목표 한 줄 + 금빛 단추, 같은 곳으로 가는 단추 하나로 |
| B | 임무 게시판 | 목표 그림을 크게, 지역 · 위험 · 보상은 아이콘 칩, 단추는 '수락', 빈 구역 숨김 |
| B | 가방 | 장비는 이름 + 화살표 비교 한 줄 + 못 쓰는 이유 하나. 빠른 칸 지정은 단추 하나 |
| B | 상점 · 제작 | 못 사는 물건은 어둡게 + 이유 하나, 0인 칩 숨김, 재료는 그림 + 수량 |
| C | 사건 | 이름표 제거, 카드 = 결과 아이콘 + 제목 + 보상 · 대가 칩 |
| C | 사망 · 원정 정리 | 적 이름 · 남은 생명은 무대 위 막대, 세 칸은 한 줄로, 0 · 없음 숨김 |
| C | 전투 결과(긴 카드) | 단추와 같은 말을 하는 추천 칸 · 개수 칩 · 등급 문장 제거, 상태는 막대로 |
| D | 전투 머리 | '교전 대상' · '전투 중' 이름표 제거, 위협은 내 생명 막대 위 예상 타격 눈금 + 숫자(§4가 끝난 뒤) |

- 소유자 결정(2026-12-26 10:28 "추천대로"): (1) 옆길 상자까지 모두 열 수 있게 둔다 (2) 숫자의 고정폭 글꼴(Fira Code, Wave 69)을 본문 글꼴 + 같은 폭 숫자로 바꾸고, 임무 제목의 대괄호 `[이야기]`를 아이콘으로 바꾼다 (3) 정면을 보는 몬스터 9종은 그대로 둔다(새로 그리지 않는다) (4) 가방 · 상점 목록은 늘 한 줄이고 자세한 수치는 설정 '상세'다.
- 함께 고칠 문구 오류: 일반 몬스터에게 죽어도 레벨 12 이상 · 보스 처치 0이면 사망 화면이 '보스 앞에서 멈춤'이라고 말한다(`utils/outcomeAnalysis.ts`).

## 6. 진행 기록

- 2026-12-26 설계.
- 2026-12-26 09:30 작업자 다섯이 같은 작업 트리에서 진행 중: 걷기(§2 · §3) · 시선(§4) · 화면 정리 A · B · C(§5). 묶음 D(전투 머리)는 시선 작업 뒤.
- 2026-12-26 Mac CPU 차례(작업판 `/Users/sungjin/dev/docs/work-board-20261225.md`): 빌드 · Playwright · 화면 확인은 조정 세션의 "차례" 메시지를 받은 뒤에만(13:00 ~ 13:30쯤, 40분, 50분을 넘길 것 같으면 먼저 알림). 11:45부터는 type-check · lint도 하지 않는다. 전체 단위 시험 · 전체 e2e는 push 승인 뒤 CI로.
- 2026-12-26 09:35 §4 코드 · 그림 · 계약 끝(단위 40건 통과). 미룬 확인: `scripts/build_character_sprites.mjs --check`(2분 40초) · e2e `combat-side-view` · 실제 전투 화면(슬라임 · 늑대 · 마왕, `scratchpad/facing/shoot.mjs`). 모두 끝난 뒤 `npm run progression:diagnostic:write` 한 번. CLAUDE.md의 "휴대폰 전투 무대" 항목에서 `monsterFacing.ts`로 뒤집는다는 문장을 시트 · 픽스처 기준으로 바꿀 것.
- 2026-12-26 묶음 A 코드 끝(화면은 아직 못 봄). 이동 중에도 무대 유지(`STAGE_MODES`, 이동 중 `inert`) · 빠른 칸 그림 + 개수 · 잠긴 자동 탐험 44px 자물쇠(`FieldAutoLock`) · 마을은 목표 한 줄 + 금빛 하나, 게시판 입구는 `control-quests` 하나. 계약 `tests/control-deck-clarity-contract.test.js`.
  - 미룬 e2e: field-map · field-dock-fit · field-road · overworld-phase3 · product-acceptance-layout · town-decision-hierarchy · town-facilities-design · town-story-card · expedition-mission-loadout · expedition-debrief · quest-reward · intro · daily-trial · consumable-transaction · ticker-strip-fit · mobile-legibility · screen-text-clipping · screen-english-words · desktop-layout · journey-clarity · combat-focus, `npm run test:smoke`.
  - 눈으로 볼 화면: 출구 5개인 지역에서 이동(375 × 667에서 무대가 접힐 수 있음) · 빠른 칸(채움 · 빈 칸) · 길 지도(전직 전 자물쇠 · 이유 · 전직 뒤 · 완료 임무) · 마을(첫 출발 · 진행 · 보상 · 지난 원정) · 데스크톱 1024 × 768 이동.
  - CLAUDE.md에 옮길 말: 빠른 칸은 그림과 개수뿐(이름 · 효과는 aria-label, `HP50` 표기를 되살리지 말 것 — Wave 130 · 134 예외 삭제) / 무대는 대기와 이동에서 선다, 이동 중 `inert`, 갈림길은 `RouteBoard`, `RouteTopology`는 지도 탭 전용 / 자동 탐험이 잠긴 동안 44px 자물쇠 / 원정 준비 카드는 목표 한 줄 + 주 행동 하나, `control-claim-quest-reward`는 마을 주 단추에만.
- 2026-12-26 묶음 C 코드 끝(화면은 아직 못 봄). 정적 렌더의 글 줄: 사망 34 → 19 · 원정 정리 25 → 13 · 긴 결과 카드 16 → 11 · 사건은 이름표만 걷음. '보스 앞에서 멈춤'은 `RunSummaryKiller.isBoss`일 때만.
  - 미룬 것: e2e expedition-debrief · mobile-legibility · product-acceptance-layout · post-combat-continue-explore · moment-stage · event-choice-visual · event-fallback-transaction · content-pacing-encounters · natural-exploration-rhythm · dimension-grave-event · wandering-merchant · chapter-lore-p1 · release-complete-core · visible-sky · offline-return · screen-text-clipping · screen-english-words · node-map · field-road, 단위 `player-language-log-contract`, `test:smoke`(데스크톱 · 모바일).
  - 눈으로 볼 화면: 사건(짧은 칩 · 숨긴 도박 · 골드 부족 거부) · 사망(막대가 상대 머리를 가리는지 · 긴 이름 · 길 잃은 여행 · 자세한 기록 펼침) · 원정 정리(첫 귀환 · 장 결산 · 빈 원정) · 전투 결과(일반 · 레벨 상승 · 보스 · 생명 낮음 · 전설 각인).
  - CLAUDE.md에 옮길 말: 선택지 카드는 결과 아이콘 + 제목 + 칩, '선택 N' · '예상 결과'는 읽기 이름만(`MSG.EVENT_CHOICE_ARIA`), 거부 이유 · 숨긴 결과 · 조건부 도박은 한 줄(`getEventPreviewPieces`가 null) / Wave 132: 사망의 분석 머리말 · 메모는 '자세한 기록'(`run-summary-details`)에 접고 0인 수치는 칸을 만들지 않는다 / D1: "판단 칸 · 순서 공개 · 등급 줄 없이" → "생명 · 기력 막대 · 순서 공개 없이", 원래 카드에도 추천 칸 · 개수 칩 · 등급 문장은 없다(상태는 `post-combat-vitals`) / V6: 사망 화면의 상대 이름 · 남은 생명은 무대 위 막대(`MomentStage`의 `plate`).
- 2026-12-26 묶음 D 코드 끝(화면은 아직 못 봄). 휴대폰 전투의 상태 표시줄은 이름 · 레벨 한 줄(`data-status-surface="line"`), 적 배지는 무게 + 레벨 하나, 위협은 내 생명 막대의 깎일 구간 + `한 방 최대 N`(`getCombatThreat` → `CombatVitalsStrip`, 의뢰 우두머리 포함).
  - 미룬 e2e: combat-skill-tray · mobile-legibility · combat-side-view · ticker-strip-fit · combat-focus · combat-marks · boss-charge-strike · chapter-boss-rule · relic-behavior-combo-chip · desktop-layout · screen-text-clipping, 단위 `combat-feedback-presentation`(Chromium), 스모크.
  - 눈으로 볼 화면: 세 폭의 일반 · 정예 · 보스전 · 생명이 한 방보다 적을 때 · 네 자리 생명 · 보스 등장 띠가 이름 줄을 덮는지 · 열여섯 글자 이름의 처치 순간 · 375 × 667 보스전에서 아이템 펼침 · 데스크톱 왼쪽 열.
  - CLAUDE.md에 옮길 말: Wave 111의 "전투 화면 칩" → "내 생명 막대의 깎일 구간"(`getCombatThreat`, 문장 칩을 신호 줄에 되살리지 말 것), "위협 줄 · 칩에" → "위협 줄 · 막대에" / D9 뒤: 휴대폰 전투의 상태 표시줄은 바탕 없는 이름 · 레벨 한 줄, 데스크톱 열은 초상 카드 / 전투 무대: 적 이름 옆 배지는 하나(이름이 이미 말한 무게는 뺀다), '교전 대상'은 화면 낭독기 제목.
- 2026-12-26 묶음 B 코드 끝(화면은 아직 못 봄). 게시판은 그림 64px + 제목 + 할 일 + 칩, 잠긴 임무는 접힌 목록 · 가방 장비는 비교 한 줄(`EquipmentCompareLine`) · 못 쓰는 이유는 한 번 · 빠른 칸은 단추 하나로 고르기 · 제작 재료는 그림 + 가진 수/필요한 수. **가방 · 상점 목록은 설정 '자동'에서도 늘 간단히**(전에는 레벨 5나 전직 뒤 저절로 상세) — 소유자에게 알릴 것. 계약 `tests/trade-row-clarity-contract.test.js`.
  - 미룬 e2e(고친 것): quest-reward · mobile-legibility · product-acceptance-layout · inventory · item-investment-preview · consumable-transaction · ticker-strip-fit · town-facilities-design · screen-text-clipping · archive-art. (영향권): shop · equipment · equipment-economy · equipment-bulk-sell · wandering-merchant · bag-crafting · release-complete-core · screen-english-words · town-decision-hierarchy · expedition-mission-loadout · desktop-layout · relic-gold-multiplier.
  - 모두 끝난 뒤 증빙: `npm run progression:diagnostic:write` · `node scripts/verify-equipment-combat-power.mjs --write docs/evidence/qa/release-complete-core/equipment-combat-power.json` → `npm run evidence:verify`(본문은 그대로이고 해시만 바뀌어야 한다).
  - 눈으로 볼 화면: 게시판(첫 여정 · 레벨 5 · 후반 · 잠긴 목록 펼침) · 가방(간단히 · 상세 · 빠른 칸 고르기) · 상점(구매 · 상세 · 판매 · 행상인) · 제작 · 합성 · 가방. 375px 가방 글 칸은 계산상 161px로 계약 160px에 겨우 맞는다.
- 2026-12-26 09:52 CLAUDE.md에 시선 · A · B · C · D의 문장을 옮겼다. 남은 것: 걷기 작업의 문장. 차례용 검사 묶음은 `/private/tmp/claude-501/s/585422349099/scratchpad/heavy-run.sh`(빌드 → 미리보기 → e2e 두 묶음), **"차례" 메시지를 받은 뒤에만** 돌린다. 화면은 e2e 도우미 `screenSweepScreens.ts`로 두 폭을 찍어 직접 본다.
- 2026-12-26 걷기(§2 · §3) 코드 끝(화면은 아직 못 봄, 새 e2e는 한 번도 안 돌림). `systems/fieldSteer.ts` · `fieldWalkDrivers.ts` · `utils/fieldWalkGate.ts` · `components/field/useFieldRoadKeys.ts` · `useFieldRoadStick.ts`. 한 칸 220 → 180ms, 주인공 곁 화살표 없앰.
  - 미룬 e2e: field-road-walk(새) · field-road · field-map · node-map · field-dock-fit · overworld-phase3 · map-trait-first-chest · daily-trial · desktop-layout.
  - 눈으로 볼 화면(390 × 844): 미는 동안의 조이스틱 · 목적지 표시 · 온 길 되돌아가기 · 옆 갈래 · 모퉁이 곡선 · 마당에서 내려갈 때 창이 닫힘 · 길이 없는 쪽으로 밀 때 · 이동 고르기 뒤에 남은 지도.
  - 측정 안 함: 옆 갈래까지 갈 수 있어 한 지도에서 여는 상자가 목표보다 약 50 ~ 60% 많아질 수 있다(조우도). 자연 플레이 드라이버는 이어진 위쪽 노드만 골라 이 차이를 보지 못한다.
- 2026-12-26 10:07 독립 검토(막는 결함 없음)에서 나온 다섯 가지를 고쳤다. (1) 상점에서 골드가 모자라면 '레벨 N 필요'가 사라지던 것 → 까닭이 다르면 둘 다 말한다, 양손 무기는 '양손' 칩 (2) 노드 단추로 시작한 걷기도 주인공을 누르면 멈춘다 (3) 마당에서 내려와 켠 자동 걷기는 마당으로 돌아가 고르기를 다시 연다 (4) 이동을 고르는 동안에는 W가 빠른 칸 2다 (5) 안 쓰는 문구 두 개 · 겹칠 수 있는 칩 key. type-check 0 · 고친 파일 lint 0 · `trade-row-clarity-contract` 6건 · 걷기 · 노드 지도 계약 25건 통과. (2) ~ (4)의 확인은 새 e2e `field-road-walk`에 있고 아직 안 돌렸다.
- 2026-12-26 10:10 점검표 갱신(iPhone 런북 · 플레이테스트 자료 · 노드 지도 규칙)과 화면 찍기 스크립트를 준비했다(문법 · 타입만 확인, 미실행). `/private/tmp/claude-501/s/585422349099/scratchpad/shots-after/shoot.mjs`가 430 · 375 두 폭과 데스크톱을 155장 찍고, `heavy-run.sh`가 빌드 → 화면 찍기 → e2e 순으로 부른다.
- 2026-12-26 10:34 소유자 결정 (2)를 반영했다. 코드 글꼴 클래스 · `@font-face` · 변수를 걷고 숫자는 `tabular-nums`만 남겼다. 제목의 `[이야기]` 16개를 `QuestMark` 아이콘으로 바꿨고, 같은 대괄호 표기인 `[보스]` 6개 · `[심연]` 7개도 함께 바꿨다(소유자가 말한 것은 `[이야기]`뿐 — 알릴 것). 복귀 브리핑의 이야기 줄은 '이야기 · 제목'이다. type-check 0 · 전체 lint 0 · 화면 · 임무 관련 단위 시험 통과(처음에 옛 머리표를 찾던 두 건이 붉어 고쳤다). 전체 단위 시험은 아직이다.
  - 미룬 e2e: product-acceptance-layout(글꼴 계약을 새로 썼다, 미실행) · ascension-pending-rewards · true-ending-new-game-plus · expedition-debrief · quest-reward · archive-art · return-briefing · mobile-legibility · screen-text-clipping.
  - 눈으로 볼 화면: 게시판 · 임무 탭 · 임무 카드의 제목 앞 아이콘(두 줄로 넘어갈 때 포함) · 전투 숫자 · 상태 표시줄 숫자.
  - 쓰는 곳이 없어진 글꼴 파일 `src/assets/fonts/`(woff2 · OFL)는 지우지 않았다 — 삭제는 소유자에게 묻는다.
- 2026-12-26 10:55 차례용 검사 묶음을 `/private/tmp/claude-501/s/283900683437/scratchpad/heavy-run.sh`로 옮겼다(위 §6의 미룬 e2e 가운데 빠져 있던 19개와 스모크를 더해 55개 파일). 화면을 고칠 것이 없으면 같은 폴더의 `evidence-run.sh`로 시트 대조 · 증빙 2건 다시 쓰기 · `evidence:verify`를 마지막에 한 번 돌린다. 지금 소스와 해시가 어긋난 증빙은 `equipment-combat-power.json` · `progression-diagnostic-v2.json` 둘이다 — 다시 쓰지 않고 올리면 CI의 Tracked evidence verify가 붉다. 화면 찍기 스크립트는 불러오기까지 확인했다(브라우저는 미실행). 묶음은 376건(CI 전체 478건이 48분)이라 40분에 다 못 들 수 있어, 32분이 지나면 새 묶음을 시작하지 않는다(`LIMIT`) — 건너뛴 것은 push 뒤 CI가 돈다.
- 2026-12-26 10:57 올릴 준비: 커밋 묶음 `/private/tmp/claude-501/s/722646133381/scratchpad/push/commit.sh`(그림 · 시선 → 코드 · 시험 · 글꼴 파일 2개 삭제 → 문서 · 증빙, push는 없음)와 PR #292 설명 초안 `pr-body.md`(검증 칸은 실제 결과로 채운다). 소유자는 10:52에 "통과하면 올려줘"라고 답했다(질문: 13시 확인이 통과하면 전체 커밋 → PR #292 push, 글꼴 파일 2개 삭제 포함). 세션이 바뀌어 올리기 전에 한 번 더 확인받는다.
- 2026-12-26 12:55 멈춤(배터리 때문에 Mac을 끈다, 13시 차례는 취소). 코드는 끝났고 커밋 · push · 삭제는 하지 않았다(HEAD `c105c0c6`, staging 비어 있음). 이 저장소에서 도는 프로세스와 열린 파일은 없었다. 빌드 · 화면 확인 · e2e · 스모크 · 증빙 다시 쓰기 · 전체 단위 시험은 아직이다.
  - 재부팅하면 `/private/tmp`가 비워질 수 있어 스크립트를 `output/free-walk-handoff-20261226/`(git 제외)에 복사했다: `heavy-run.sh` · `evidence-run.sh` · `ev.py` · `shots-after/` · `commit.sh` · `pr-body.md`. 위에 적은 `/private/tmp` 경로 대신 이것을 쓴다. `heavy-run.sh`의 `N` · `S`는 옛 경로라 실행 전에 이 폴더로 바꾼다.
  - 다시 켜면: 조정 세션의 새 차례를 기다림 → `heavy-run.sh` → 화면을 직접 보고 고침 → `evidence-run.sh` → 소유자가 확인하면 `commit.sh` · push · PR #292 설명 갱신.
- 2026-12-26 22:00 ~ 22:30 검사를 돌리고 화면을 직접 봤다(430 · 375 두 폭과 데스크톱 1024). 화면에서 찾아 고친 것: (1) 꼭대기 마당에서 긴 문 칩이 주인공 머리를 가림 → 마당 단추가 같은 말을 하는 동안 칩을 그리지 않는다 (2) 걷기 안내가 맨 아래 칸의 주인공을 덮고 이동을 고르는 중에도 남음 → 입구에 서 있는 동안만 (3) '이 지역 다시 오르기'만 가운데 정렬 (4) 데스크톱 왼쪽 열의 적 카드에서 생명 숫자가 잘림 → 예고 · 생명 막대를 초상 아래 전체 폭으로 (5) 이동을 고르는 동안 375 × 667에서 주인공이 반쯤 잘리고 흐린 빠른 칸이 지도에 겹침 → 그동안 주인공을 비추고, 쓸 수 없는 빠른 칸 · 옆 화살표는 그리지 않는다 (6) 게시판 이야기 임무의 소문이 다섯 줄로 쌓여 375 × 667에서 셋째 추천이 첫 화면 밖 → 소문은 카드 전체 폭, 펼침 화살표는 제목 줄 끝.
  - 계약: `tests/node-map-view-contract.test.js`에 덮는 줄(문 칩 · 걷기 안내) 계약을 더했다.
  - 시험 쪽 결함: 조이스틱 손잡이를 다음 화면 갱신 전에 읽음 · 44px 단추가 등장 움직임 중 43.99994로 읽힘 · 가방 줄 선택자가 두 줄을 고름. 스모크는 `main`에서도 실패하던 옛 기대(상태 탭 머리말 '모험 기록' · 마을의 기록 창)를 지금 화면에 맞췄다.
  - 결과(최종 소스): 타입 검사 · lint 0 · 단위 7,119건 통과 · e2e 89개 파일 478건 모두 통과(여러 묶음으로 나눠 돌렸고, 실패했던 다섯 건은 고친 뒤 다시 통과) · 스모크 데스크톱 · 모바일 통과 · 시트 대조 581개 일치 · 추적 증빙 15/15(다시 쓴 두 건은 본문이 그대로이고 소스 목록과 해시만 바뀜).
  - 못 본 것: 430 폭의 '옆 갈래' 화면 두 장은 찍지 못했다(같은 동작은 `field-road-walk.spec.ts`가 확인한다). iPhone 실기기와 옆 갈래 상자 증가량은 아직이다.
