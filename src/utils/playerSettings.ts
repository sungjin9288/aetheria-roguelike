import { BALANCE } from '../data/constants';
import type { Player } from '../types/index.js';

/**
 * 플레이 설정의 켬/끔 판정 — 2026-10-26 소유자 결정 D3(진동) · D23(한 글자 단축키).
 *
 * 둘 다 **기본 켬**인 선택 필드다: 값이 없는 이전 세이브 · 새 캐릭터는 켬이고, 플레이어가 끈 경우(`false`)만 끔이다.
 * 그래서 `DATA_VERSION`을 올리지 않는다(마이그레이션은 settings의 다른 키를 그대로 넘긴다).
 * 화면(기록 탭 설정) · 단축키 처리기 · 진동 훅이 이 두 함수만 읽는다 — 소비처에서 `!== false`를 다시 쓰지 말 것.
 */
type SettingsSource = Pick<Player, 'settings'> | null | undefined;

export const isHapticsEnabled = (player: SettingsSource): boolean => player?.settings?.hapticsEnabled !== false;

export const isKeyboardShortcutsEnabled = (player: SettingsSource): boolean => (
    player?.settings?.keyboardShortcutsEnabled !== false
);

/**
 * 전투 속도(2026-11 디자인 고도화 A5) — 기본은 보통(×1)이고 플레이어가 고른 경우(`'fast'`)만 ×2다.
 * ×2는 **연출 시간만** 절반이다(판정 · 난수 · 기록 줄 · 입력 보호 시간은 같다). 연출 박자 · 결과 카드 · CSS 변수가 이 두 함수만 읽는다.
 */
export const isCombatSpeedFast = (player: SettingsSource): boolean => player?.settings?.combatSpeed === 'fast';

/**
 * 길 지도 — 2026-12 소유자 결정 "지금 켠다"로 **기본 켬**이다(진동 · 단축키와 같은 규칙: 값이 없으면 켬, 끈 경우 `false`만 끔).
 * 저장 키는 시제품 때 이름(`fieldRoadPrototype`) 그대로다 — 키를 바꾸면 이미 끈 플레이어의 선택이 사라진다. 표시만 바꾼다.
 */
export const isFieldRoadEnabled = (player: SettingsSource): boolean => player?.settings?.fieldRoadPrototype !== false;

/**
 * 넓은 지도 화면(2026-12, docs/design/overhaul-2026-12/ONE_WORLD_PLAN.md §6) — 8단계부터 **기본 켬**이다(길 지도와 같은 규칙: 값이 없으면 켬, `false`만 끔).
 * 언제 서는지(길 지도 · 마을 · 심연 · 대기/이동)는 `utils/worldShell.ts`가 정한다. 표시만 바꾼다.
 */
export const isWorldShellEnabled = (player: SettingsSource): boolean => player?.settings?.worldShell !== false;

/**
 * 새 전투(2026-12-28, docs/design/overhaul-2026-12/FOREST_SLICE_SPEC.md §1) — 2026-12-29 소유자 결정(LIVING_LOOP_SPEC §1)부터 **기본 켬**이다
 * (위 둘과 같은 규칙: 값이 없으면 켬, `false`만 끔). 끈 게임은 새 전투가 없던 게임과 같다.
 * 언제 서는지(지역 · 오늘의 시련)는 `isForestSliceActive`(`systems/forestSlice.ts`)가 정한다.
 */
export const isForestSliceEnabled = (player: SettingsSource): boolean => player?.settings?.forestSlice !== false;

/** 전투 연출 시간에 곱하는 배율 — 보통 1, 빠르게 `BALANCE.COMBAT_FAST_TIME_SCALE`. */
export const getCombatTimeScale = (player: SettingsSource): number => (
    isCombatSpeedFast(player) ? BALANCE.COMBAT_FAST_TIME_SCALE : 1
);

/** 맞춰 막기(2026-12-31, TIMED_GUARD_SPEC) — 위와 같은 규칙으로 **기본 켬**이다. 서는 지역은 `stampSliceEnemy`가 정한다. */
export const isTimedGuardEnabled = (player: SettingsSource): boolean => player?.settings?.timedGuard !== false;
