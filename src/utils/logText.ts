/**
 * 화면에 그릴 기록 · 사건 글에서 머리의 그림 문자(🩸 · 📜 · ⚔ …)를 뺀다 — 종류는 배지 · 아이콘(lucide)이 말하고,
 * 그림 문자는 기기마다 다른 그림으로 보인다. 저장된 기록 줄은 그대로다(표시만).
 */
const PICTOGRAPH = /[\p{Extended_Pictographic}✦]\uFE0F?\s*/gu;

export const stripPictographs = (text: string | null | undefined): string => String(text ?? '').replace(PICTOGRAPH, '');
