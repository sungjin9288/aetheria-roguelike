# 한 바퀴의 규칙 — 첫 조각 (2026-12-29)

[LIVING_LOOP_PLAN.md](LIVING_LOOP_PLAN.md) §5의 1단계다. 범위는 셋이다: 새 전투 기본 켬 · 버려진 광산 · 시작의 마을.
여기 적은 세부 규칙은 구현하며 정한 것이고 소유자가 하나씩 고른 것은 아니다. 소유자가 정한 것은 범위다.

## 0. 진행

| 조각 | 상태 |
| --- | --- |
| §1 새 전투 기본 켬 | 구현함 |
| §2 버려진 광산 | 구현함 |
| §3 시작의 마을 | 구현함 |
| §4 측정 · 화면 확인 | §4.1의 결과 |

## 1. 새 전투 기본 켬

- `isForestSliceEnabled`(`src/utils/playerSettings.ts`)를 길 지도와 같은 규칙으로 바꾼다: 값이 없으면 켬, `false`만 끔. `DATA_VERSION`은 그대로다.
- 끈 플레이어의 게임은 지금까지와 바이트 동일해야 한다. 설정 문구에서 '시험'을 뺀다.
- 드라이버(`scripts/naturalPlay/driver.mjs`)는 `--slice`가 없으면 `forestSlice: false`를 **적어** 이전 결과와 비교할 수 있게 둔다.
- 끔을 `{}` · 없음으로 표현하던 시험은 `false`로 고친다.

## 2. 버려진 광산 — 굴 · 어둠 · 횃불

**땅.** 바이옴 `cave`를 더한다(지금은 버려진 광산만, 표는 `systems/fieldBiome.ts`). 흙 · 돌 바닥, 나무 대신 돌기둥과 종유석, 풀숲 대신 버섯밭, 하늘 · 날씨 없음. 팔레트와 코드로 칠한 소품이라 새 그림 파일은 없다.

**횃불대.** 층 둘마다 하나, 상자가 아닌 노드 곁에 선다. 자리는 지도 씨앗의 도메인 난수(`'node-map', 'torch'`)다. **켜졌는가는 `fieldMap.visited`에 그 노드가 있는가다** — 새 세이브 칸이 없고, 자동 걷기 · 드라이버는 고칠 것이 없으며, 막히는 지도가 생길 수 없다. 입구는 언제나 밝다.

**어둠.** 주인공 둘레와 켠 횃불 둘레만 보인다(반지름은 `BALANCE`). 어둠 속의 상자 · 제단 · 갈 곳은 그리지 않고 종류도 말하지 않는다. 꺼진 횃불대는 희미한 불씨로 보인다. 걸을 수 있는 칸과 노드 판정은 그대로다. 키보드 · 화면 읽기의 노드 단추는 남기되 어두우면 이름이 '어둠 속'이다.

**바꾸지 않는 것.** 적의 수치 · 조우 수 · 상자 수 · 게임 난수 소비. 노드 지도로 그리는 플레이어(길 지도를 끈 경우)에게는 어둠이 없다.

## 3. 시작의 마을

**기억.** 마을 사람이 이번 여정의 일을 한 줄로 말한다. 사람마다 기억하는 것이 다르다: 돌문은 잃어버린 것이 남은 곳(묘비의 지역), 훈련장은 지금 직업, 잡화점은 마지막으로 처음 간 땅(`firstVisitRewardMaps`의 끝), 대장간은 쓰러뜨린 구역 보스. 이미 있는 기록만 읽는다. 보스 기록에는 순서가 없어 '마지막'이라 말하지 않고 가장 깊은 지역의 보스를 말한다. 할 일이 있는 말(받을 보상 · 지친 몸 · 열 수 없는 까닭)이 언제나 먼저다. 얻는 법 · 갈 곳을 말하지 않는다. 길 잃은 여행에서는 지역 이름을 말하지 않는다.

**한 끼.** 여관에서 하나를 고른다. 값은 없고, 떠나기 전에는 바꿀 수 있으며, 다음 등반 지도 한 장에만 간다. 축복과 같은 틀(`systems/climbBlessing.ts`)로 읽되 제단에는 나오지 않는다.

| 한 끼 | 규칙 |
| --- | --- |
| 맑은 차 | 제단이 축복을 하나 더 보인다 |
| 매운 꼬치 | 싸움에서 처음 막으면 동료 하나가 쓰러진다 |
| 등불씨 볶음 | 굴에서 주인공 둘레가 더 넓게 보인다. **광부를 데려온 뒤에** 나온다 |

고른 것은 `player.meal`(런 범위)이다. **그 한 끼가 듣는 지도를 처음 걷는 순간** 그 지도의 순번(`fieldMap.seq`)이 적히고, 다음 지도에서는 끝난 것이다(`systems/townMeal.ts`). 걷지 않고 지나온 지역, 굴이 아닌 땅을 걷는 등불씨는 줄지 않는다 — 마을에서 광산까지 여러 지역을 지나기 때문이다. 처음에는 새 지도가 만들어질 때 옮기려 했으나 그러면 첫 지역에서 사라졌다. 영구 상태에 넣지 않는다.

새 전투를 끈 플레이어에게는 차와 꼬치가 나오지 않는다(들을 곳이 없다). 여관이 낼 것이 하나도 없으면 단추도 없다. 단추는 넓은 지도 화면의 여관 문 앞과 마을의 지도 묶음에 있고, 옛 화면(넓은 지도 화면을 끈 경우)에는 없다.

**데려온 사람.** 버려진 광산의 위쪽 절반 횃불대 하나에 길 잃은 광부가 있다. 자리는 도메인 난수 `'node-map', 'miner'`다. 어둠 아래에 서 있어 가까이 가야 보이고, 오늘의 시련과 길 잃은 여행에는 없다. 그 횃불을 켜면 함께 돌아오고 무대 알림이 뜬다(`player.townGuests`, 런 범위 — 사망 · 계승에서 비워진다). 시작의 마을에 자리를 잡고, 여관에 등불씨 볶음이 나온다. 능력치는 주지 않는다. 그림은 이미 있는 마을 사람 시트의 칸을 쓴다.

## 4. 확인

- 계약: 끈 게임 바이트 동일 · 횃불 자리 결정론 · 광산 지도 전수에서 자동 걷기 막힘 0 · 어둠이 상자의 종류를 말하지 않음 · 한 끼는 지도 한 장 · 한 끼마다 있을 때와 없을 때의 차이 · 데려온 사람과 한 끼가 사망 · 계승에서 비워짐.
- 측정: 새 전투를 켠 1회차와 끈 1회차의 사망 · 시간. 수치로 메우지 않는다.
- 화면: 375 · 390 · 430 폭의 광산과 마을. 광산 어둠의 대비와 11px · 44px.
- 증빙: `npm run evidence:verify`(소스가 바뀌면 `progression:diagnostic:write`).

### 4.1 결과 (2026-12-29)

- **시험**: 타입 · 린트 · 단위 전부 · 화면 시험 595건 · 빌드 검사 · 추적 증빙 15건 통과. 증빙은 소스 해시만 바뀌었고 보고서 본문은 그대로다.
- **앞 커밋과 같은 결과**: 드라이버 다섯 판(5,000행동)을 `4be92ccf`와 비교해 바이트까지 같다 — 새 전투 끔 세 판(나이트 · 성직자 · 어쌔신), 켬 두 판(나이트 · 아크메이지). 드라이버는 한 끼를 고르지 않는다.
- **새 전투 켬과 끔**: 다시 재지 않았다. 규칙이 그대로이므로 [FOREST_SLICE_SPEC.md](FOREST_SLICE_SPEC.md) §11의 값(1회차 사망 끔 1.19 · 읽는 사람 0.56 · 늘 가장 센 것만 1.33)을 쓴다.
- **한 끼**: 일곱 지역 × 36짝(252), 한 싸움에서 잃는 생명(최대 생명의 %)의 차이.

| 두는 법 | 축복 | 없음 | 매운 꼬치 | 맑은 차 |
| --- | --- | --- | --- | --- |
| 예고를 읽음 | 없음 | 11.68 | −0.63 (z −8.9) | 0 |
| 예고를 읽음 | 무작위 | 9.28 | −0.27 (z −5.3) | −0.19 (z −1.6) |
| 늘 가장 센 것 | 없음 | 21.13 | 0 | 0 |
| 늘 가장 센 것 | 무작위 | 18.69 | 0 | +0.09 (z 0.4) |

  꼬치는 막는 사람만 얻고 그 크기는 잃는 생명의 3 ~ 5%다. 차는 고를 거리만 늘린다 — 카드를 무작위로 고르는 측정에서는 차이가 없고, 보고 고르는 사람의 이득은 재지 않았다. 등불씨는 표시만이다.
- **화면에서 고친 것**: 광부가 어둠 위에 그려져 멀리서도 보였다 → 어둠 아래로. 지도 끝 너머로 밝은 배경 그림이 비쳤다 → 굴에서는 숨기고 가장자리를 어둡게. 광부가 마을에서도 '길 잃은 광부'였다 → '돌아온 광부'. 바로 그 칸에 서야만 말했다 → 곁에만 서도 말한다.

## 5. 코드 지도

| 무엇 | 어디 |
| --- | --- |
| 새 전투가 서는 자리 | `systems/sliceRegion.ts` · 읽는 화면 `SystemTab` · `StatsPanel` · `AscensionBlessings` · `utils/enhanceBranchView.ts` · `reducers/handlers/progressionHandlers.ts` |
| 노드 역할(제단 · 무리) · 한 걸음 | `systems/fieldClimb.ts`(`planClimb` · `resolveClimbStep` · `drawAltarOffer`) · 리듀서 `handlers/fieldHandlers.ts` |
| 길 격자 · 걷는 칸 | `systems/fieldRoad.ts` · `systems/fieldTileWalk.ts` |
| 그림 | 배치 `utils/fieldRoadScene.ts` · 화가 `utils/fieldRoadPaint.ts` · 색 `data/fieldRoadPalette.ts` · 바이옴 소품 `utils/fieldRoadBiomeSprites.ts` · 조각 `utils/fieldRoadLandmarks.ts` · 하늘 `data/fieldRoadAtmosphere.ts` |
| 길 지도 화면 | `components/field/FieldRoadView.tsx`(층: `RoadCanvas` → 빛 → 노드 → 주인공 → 날씨) · 주인공의 자리 `useFieldRoadMotion` · 노드 보임 `utils/fieldNodeView.ts` |
| 굴 | 횃불 자리 · 빛 `systems/caveTorch.ts` · 어둠 그림 `utils/caveDarkPaint.ts` · 화면 `components/field/CaveDark.tsx` · `CaveTorches.tsx` · `CaveGuest.tsx` · 수치 `BALANCE.FIELD_CAVE` |
| 한 끼 · 데려온 사람 | 표 · 문구 `data/townLife.ts` · 판정 `systems/townMeal.ts` · `systems/townGuest.ts` · 전이 `handlers/townHandlers.ts`(`CHOOSE_TOWN_MEAL`) · 시트 `components/world/TownMealSheet.tsx` |
| 축복 | `data/climbBlessings.ts` · `systems/climbBlessing.ts` · `systems/blessingTurn.ts` |
| 마을 | 자리 · 말 `data/townMaps.ts` · 걷기 `systems/townWalk.ts` · 누가 무슨 말 `utils/townPeople.ts` · 화면 `components/world/WorldTownShell.tsx` · `components/town/TownWorldView.tsx` |
