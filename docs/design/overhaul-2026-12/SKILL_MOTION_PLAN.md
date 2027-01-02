# 전투 기술 연출 — 성격마다 다른 움직임과 효과

> 2026-12-30 소유자 요청 "다양한 스킬들에 맞는 움직임과 이펙트도 온전한가" → "지금 진행"(11:26).
> 진행 기록이다. 세션이 바뀌면 여기부터 읽는다.

## 1. 범위

- 기술 이름을 가려도 베기 · 찌르기 · 쏘기 · 마법이 구분된다. 쏘기와 마법은 제자리에서 쓰고 투사체 · 시전 효과가 대상에 닿는다.
  회복 · 강화 · 약화 · 방어도 서로 구분된다.
- 모든 기술의 분류는 데이터가 정하고, 분류가 빠진 기술이 있으면 시험이 실패한다.
- **연출만 바꾼다** — 피해 · 명중 · 턴 순서 · 재사용 대기 · 보상 · 난수 소비는 그대로다. 턴 길이가 달라지면 얼마나 달라지는지 적는다.
- 기존 디자인 체계 · 움직임 줄이기 · 기존 자세 그림을 쓴다. 유료 그림 생성과 소리는 없다.
- 커밋 · push · PR · iPhone 설치는 승인되지 않았다. GitHub는 2027년 1월 전에는 쓰지 않는다.
- 브라우저 확인 · 전체 시험 · 빌드는 조정 세션의 "차례"를 받고 한다(그날 18:30까지, 19:00부터는 쉰다). 그 전에는 프로세스 1개짜리 단위 시험만.
- 끝나면 "Aetheria 설치 계획" 세션(`local_e0c559d8-f1bc-4ad9-b435-b48f2c60bf22`)에 바꾼 것 · 확인한 것 · 못 한 것 · 찍은 화면 경로를 알린다.

## 2. 지금 코드(2026-12-30 확인)

- 차례의 사실은 `CombatFeedback`(`src/types/combatFeedback.ts`) — 만드는 곳은 `buildCombatFeedback`(`reducers/handlers/combatFeedback.ts`) 하나이고,
  차례 해석기 `systems/combatActionTurn.ts`가 `signals`(`CombatTurnSignals`)를 함께 돌려준다. **무슨 기술을 썼는지는 어디에도 없다.**
  '뒤섞인 기술' 회차는 해석기 안에서 기술을 다시 뽑으므로 화면에서 고른 기술로 짐작하면 틀린다.
- 몸짓은 `utils/combatStageMotion.ts`(순수) → `hooks/useStageTurnMotion.ts`(Web Animations + 자세 타이머) → `components/combat/CombatStage.tsx`.
  `strikeDamage > 0`이면 모두 windup → dash → strike(닿기 150ms `STAGE_STRIKE_OUT_MS`)이고, 피해가 없으면 `cast` 자세 320ms 하나다.
  베는 궤적 · 투사체 · 시전 효과는 없다(표식 아이콘과 피해 숫자뿐). 적 반격 박자는 300ms(`ENEMY_TURN_DELAY_MS`)다.
- 주인공 자세는 직업마다 여섯(`HERO_POSE` ready · dash · windup · strike · hurt · cast, `public/assets/sprites/battle/<직업>.png`, 칸 136×92 · 발 60,86).
- 화소 조각은 `utils/combatStageEffects.ts`의 `paint*` + `PixelCanvas`로 무대와 같은 격자에 찍는다(그림 파일을 사지 않는다).
- 화면이 읽는 CSS 변수: `--ae-stage-cell` · `--ae-stage-contact`(피해 숫자 · 피격 번쩍임이 이 뒤에 뜬다) · `--ae-stage-floor` · `--ae-combat-time`.
- 기술은 `DB.CLASSES[직업].skills` 152개(패시브 포함) + 무기 마법 기술 + 특성 기술(`getJobSkills`, `utils/gameUtils.ts:56`). 이름이 겹치는 것이 있다
  ('성스러운 빛' — 나이트 · 성직자). 분기(`skillBranches`)는 기본 기술의 이름을 그대로 쓴다.

## 3. 결정

- **분류표는 `src/data/skillMotion.ts`에 따로 둔다**(직업 → 기술 이름). `classes.ts` 행에 필드를 넣지 않는다 — 직업 데이터는 값 해시와
  아트 카탈로그 identity가 고정한다. 무기 마법 · 특성 기술은 같은 파일의 별도 표다. 패시브가 아닌 모든 기술에 줄이 있어야 한다(계약 시험).
- **분류(닫힌 유니온 `SkillMotionId`)**
  - 다가가서: `slash` 베기 · `thrust` 찌르기 · `smash` 내려치기(방패 · 망치 · 땅)
  - 제자리에서: `shoot` 쏘기(화살이 날아간다) · `bolt` 마법탄(원소 덩이가 날아간다) · `fall` 하늘에서 떨어진다(운석 · 번개 · 화살비) ·
    `burst` 적의 자리에서 터진다(저주 · 폭풍 · 균열) · `drain` 적에게서 나에게 흘러온다
  - 때리지 않고: `heal` 회복 · `power` 강화 · `guard` 방어 · `hex` 약화 · `veil` 은신 · `flee` 도주
- 색은 기술의 원소(`type`)에서 정하고 원소가 없으면 분류의 기본색이다. 청록은 되돌림의 색이라 쓰지 않는다.
- 무슨 기술을 썼는지는 해석기가 `signals`에 이름만 싣는다(실제로 나간 기술 — 기절로 잃은 차례 · 불발은 없다). 난수 · 판정은 건드리지 않는다.
- 다가가는 셋은 닿는 시각 150ms 그대로다. 날아가는 셋은 닿는 시각만 늦춘다(230ms, 반격 300ms보다 앞) — 입력 · 반격 박자는 그대로다.
- 움직임 줄이기: 움직임 · 날아가는 조각 없이 끝 모습(맞은 자리의 조각)을 제자리에 잠깐 보인다 — 분류는 그때도 구분된다.
- 일반 공격은 이번 분류 밖이지만, 활 직업이 쏘지 않고 달려가면 기술과 어긋난다 — 자세 그림을 보고 직업별 일반 공격 분류를 같은 표에 둘지 정한다.

## 4. 진행

- [x] 지금 연출 · 기술 목록 파악
- [x] 다른 게임 4개 벤치마크(공개 자료만) → §5
- [x] 분류표 `src/data/skillMotion.ts` + `tests/skill-motion-contract.test.js`(화살비는 `rain`으로 갈랐다)
- [x] 해석기 신호 → `CombatFeedback` → 몸짓(`combatStageMotion`) · 조각(`utils/combatSkillEffects.ts` · `StageSkillEffect.tsx` · index.css `.ae-stage-fx`)
- [x] 관련 단위 시험 1,486건 · 타입 검사 · 전투 결과 동일(표시용 키 `act`를 뺀 1,104차례 해시 = 기존 값, 자연 플레이 아크메이지 시드 3 한 회차 4,155행동 바이트 동일)
- [x] 화면 확인(2026-12-30 12:14, 390 × 844) — 15장면 순간별 + 움직임 줄이기. 모두 이름 없이 구분된다. `output/skill-motion-20261230/`(`전체-*.png`가 한눈 보기)
- [x] 화면에서 찾아 고친 것: 맞은 효과가 적의 칸 가운데에 떠서 앞으로 몰린 몸(늑대 −0.26폭, 대부분 −0.03폭)을 비켜 갔다 → 때리는 분류만 폭의 15%만큼
  주인공 쪽(`HIT_NEAR_SIDE`). 시험의 레인저는 Lv20 기력이 저격(100)에 모자라 못 썼다 → 시험 API로 기력을 채운다
- [x] 전투 브라우저 시험 116건(12:24) · 전체 단위 시험 7,476건(12:49) · build:guard · 타입 · 린트. 첫 실행에서 둘이 붉었다:
  분류표가 `game-data` 묶음을 600KB 위로 올려 `vite.config.js`의 제외 목록에 넣었고(599.55KB), 소스 해시를 고정한 성장 진단 증빙을
  `progression:diagnostic:write`로 다시 썼다(결과 본문은 그대로, 소스 해시만). 고친 뒤 영향받는 시험 21파일 735건을 다시 돌려 통과
- [ ] 요청 세션에 보고 · 소유자에게 커밋 여부를 묻기

## 5. 벤치마크(2026-12-30, 공개 자료만)

| 게임 | 자료가 말하는 것 | 우리에게 적용 |
|---|---|---|
| 포켓몬 | 닿는 기술인지는 피해 종류와 별개의 성질이고 상태 기술은 닿지 않는다([Contact](https://bulbapedia.bulbagarden.net/wiki/Contact)). 닿는 기술인데 다가가지 않으면 비판받고 다가가면 칭찬받는다([Legends 분석](https://daily.pokecommunity.com/2022/07/10/battle-visuals-analysis-in-pokemon-legends-arceus)) | 분류를 피해 수치에서 짐작하지 않고 기술마다 적는다. 닿는 기술만 다가간다 |
| 옥토패스 트래블러 II | 기술마다 다른 공격 동작을 주었고, 도트를 너무 잘게 그리면 맛이 사라졌다([개발자 인터뷰](https://www.unrealengine.com/developer-interviews/octopath-traveler-ii-builds-a-bigger-bolder-world-in-its-stunning-hd-2d-style)) | 효과도 무대와 같은 굵은 화소 격자로 찍는다 |
| 슬레이 더 스파이어 | 화려함보다 바로 읽히는 쪽이라는 평이 많다([PC Gamer](https://www.pcgamer.com/uk/slay-the-spire-review/)) | 효과는 한 번에 하나, 피해 숫자를 가리지 않는다 |
| 다키스트 던전 | 2D인데 카메라로 무게를 준다는 평(같은 글) | 카메라는 쓰지 않는다 — 흔들림은 이미 강타 · 치명타의 몫이다 |

한계: 리뷰와 위키가 대부분이고, 상태 기술의 동작이나 투사체 시간을 수치로 말한 자료는 찾지 못했다. 시간은 우리 박자(반격 300ms) 안에서 정한다.

자세 그림에서 확인한 것: `strike`에는 모든 직업에 초승달 궤적이 그려져 있다 — 베기 · 내려치기만 쓴다. 찌르기는 `dash`, 쏘기는 활을 당긴
`windup`, 마법 · 보조는 `cast`다. 활 직업(레인저 · 사냥의 군주)의 일반 공격도 쏘기다.

## 6. 다시 찍을 때

- 저장소 시험: `tests/e2e/skill-motion.spec.ts`(직업 다섯 + 움직임 줄이기). 시험 API 빌드는 `VITE_ENABLE_TEST_API=1 npm run build`.
- 장면은 `seedStageMatchupScenario`로 세우고 `seedCombatSkillReadinessScenario`로 기력을 채운 뒤, CDP `Page.startScreencast`로 순간을 찍는다.

## 7. 몬스터의 공격(2026-12-30 오후, 소유자 "진행해 줘")

기술 연출(`b66dfe80`) 뒤에도 몬스터 254종은 모두 몸으로 덤비는 한 동작이었고 날아오는 것이 없었다. 같은 틀로 나눈다.

- **분류표는 `src/data/foeMotion.ts`** — 동작 시트의 공격 자세를 254종 모두 보고 적었다(속성 · 이름으로 짐작하지 않는다). 모든 종이 정확히 한 줄이다.
  - 다가와서: `bite` 물기 34 · `claw` 할퀴기 45 · `slash` 베기 38 · `thrust` 찌르기 21 · `smash` 내려치기 49 · `ram` 들이받기 14
  - 제자리에서: `shoot` 쏘기 1 · `bolt` 마법탄 35 · `burst` 발밑에서 터지기 14 · `breath` 숨결 3 · `fall` 하늘에서 내리꽂히기(강타만)
- **강타가 다른 종**은 `FOE_HEAVY_MOTION` — 용 8종은 숨결, 보스는 모은 공격의 이름대로다(업화 분출 → 터지기, 낙뢰 강하 → 내리꽂히기).
- 색은 적의 원소(`resistance` — 적 공격의 원소와 같은 값)다. 다가오는 자연 · 대지 · 바람 공격만 분류의 기본색이다(늑대의 이빨이 초록이 되지 않게).
- **엔진 · 리듀서는 바꾸지 않았다.** 무대가 이미 적의 종과 `feedback.enemyHeavy`를 안다. 몸짓은 `combatStageMotion`(`foeMotion`), 조각은
  `utils/combatFoeEffects.ts`, 그리기는 `StageFoeEffect`다. 반격 박자(300ms)와 입력은 그대로이고, 제자리 공격이 닿는 때만 150 → 230ms다.
- 피한 공격은 맞은 자국 없이 날아온 것 · 닫히는 이빨만 보인다. 적이 때리지 않은 차례(방어 · 충전 · 지속 피해뿐)에는 아무것도 없다.
- 주인공이 없는 낮은 무대에는 그리지 않는다. 무리의 동료는 예전 그대로다.
- 시험: `tests/foe-motion-contract.test.js` · `tests/e2e/foe-motion.spec.ts`(시험 API `seedStageMatchupScenario`에 원소 · 강타 확률 인자를 더했다).
- 고친 결함: 제자리에서 공격하는 적은 맞고 돌아오는 자세가 공격 자세를 덮어 대기 자세로 쏘았다. 돌아오는 자세가 공격보다 늦으면 건너뛴다(계약 포함).
- 검사(2026-12-30): 단위 7,488건 — 첫 실행에서 성장 진단 증빙 1건만 실패(이번에 고친 화면 파일의 해시), 증빙을 다시 쓴 뒤 그 파일 4건 통과 ·
  리포트 본문 해시 동일. 전투 화면 e2e 18파일 146건 · 타입 · lint · `build:guard` 통과. `evidence:verify`는 나머지 14건 통과.
  화면은 16종을 움직임 / 움직임 줄이기로 찍어 보았다. **iPhone 실기기는 아직 보지 않았다.**
