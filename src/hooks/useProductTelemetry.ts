import { useEffect, useRef } from 'react';

import { GS } from '../reducers/gameStates';
import {
    getRuntimeProductEventCoordinator,
    type ProductEventEmission,
} from '../platform/productEventCoordinator';
import { normalizeProductEventJob } from '../platform/productEvents';
import type { GameState } from '../reducers/gameReducer';

interface ProductTelemetrySnapshot {
    /** 복원(`LOAD_DATA`)이 올리는 번호 — 달라졌으면 그 사이의 차이는 플레이어의 행동이 아니다. */
    presentationEpoch: number;
    bootStage: string;
    syncStatus: string;
    hasCharacter: boolean;
    job: string;
    level: number;
    gameState: string;
    location: string;
    activeExpeditionId: string | null;
    activeExpeditionStartedAt: number;
    expeditionExplores: number;
    kills: number;
    bossKills: number;
    enemyKey: string | null;
    enemyIsBoss: boolean;
    combatTurn: number;
    combatReceiptKey: string | null;
    combatReceiptKind: string | null;
    hasEvent: boolean;
    summaryId: string | null;
    summaryReturnReason: string | null;
}

const asCount = (value: unknown): number => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
};

export const createProductTelemetrySnapshot = (state: GameState): ProductTelemetrySnapshot => {
    const player = state?.player || {};
    const hasCharacter = Boolean(String(player.name || '').trim());
    const expedition = player.activeExpedition;
    const summary = player.lastExpeditionSummary;
    const enemy = state?.enemy;
    const combatReceipt = state?.combatReceipt;
    return {
        presentationEpoch: asCount(state?.presentationEpoch),
        bootStage: String(state?.bootStage || ''),
        syncStatus: String(state?.syncStatus || ''),
        hasCharacter,
        job: hasCharacter ? normalizeProductEventJob(player.job) : 'unknown',
        level: asCount(player.level) || 1,
        gameState: String(state?.gameState || ''),
        location: String(player.loc || ''),
        activeExpeditionId: expedition?.id ? String(expedition.id) : null,
        activeExpeditionStartedAt: asCount(expedition?.startedAt),
        expeditionExplores: asCount(expedition?.explores),
        kills: asCount(player.stats?.kills),
        bossKills: asCount(player.stats?.bossKills),
        // X1(Wave 6): `enemy.id`는 어떤 스폰 경로도 쓰지 않는 dead read였다 —
        //   Monster 타입을 state.enemy에 적용하자 컴파일 에러로 드러났다.
        enemyKey: enemy ? String(enemy.baseName || enemy.name || 'enemy') : null,
        enemyIsBoss: enemy?.isBoss === true,
        combatTurn: asCount(state?.combatTurn),
        combatReceiptKey: combatReceipt?.key ? String(combatReceipt.key) : null,
        combatReceiptKind: combatReceipt?.kind ? String(combatReceipt.kind) : null,
        hasEvent: Boolean(state?.currentEvent),
        summaryId: summary?.id ? String(summary.id) : null,
        summaryReturnReason: summary?.returnReason ? String(summary.returnReason) : null,
    };
};

const fieldsFor = (
    snapshot: ProductTelemetrySnapshot,
    outcome: string,
) => ({ job: snapshot.job, level: snapshot.level, outcome });

const receiptFor = (label: string, ...parts: unknown[]): string => {
    const source = parts.map((part) => String(part ?? '')).join('\u001f');
    let hash = 2_166_136_261;
    for (let index = 0; index < source.length; index += 1) {
        hash ^= source.charCodeAt(index);
        hash = Math.imul(hash, 16_777_619);
    }
    return `${label}:${(hash >>> 0).toString(16).padStart(8, '0')}`;
};

export const collectProductTelemetryTransitions = (
    previous: ProductTelemetrySnapshot,
    current: ProductTelemetrySnapshot,
): ProductEventEmission[] => {
    const emissions: ProductEventEmission[] = [];
    const emit = (entry: ProductEventEmission) => emissions.push(entry);

    if (previous.bootStage !== 'ready' && current.bootStage === 'ready') {
        emit({
            receipt: 'boot',
            name: 'boot',
            fields: fieldsFor(current, current.syncStatus === 'offline' ? 'offline' : 'ready'),
        });
    }
    // 복원은 행동이 아니다 — 불러온 세이브의 이름 · 위치 · 탐험 수 · 결산 · 전투는 기준만 다시 잡는다(`useLevelUpCelebration`과
    //   같은 규칙). 세던 동안 앱을 켤 때마다 캐릭터 생성 · 이동 · 안전 귀환이 남고, 세션당 한 번인 첫 행동 자리를 가짜가 차지했다.
    if (previous.presentationEpoch !== current.presentationEpoch) return emissions;
    if (!previous.hasCharacter && current.hasCharacter) {
        emit({
            receipt: 'character-created',
            name: 'character_created',
            fields: fieldsFor(current, 'success'),
        });
    }
    if (previous.gameState !== GS.QUEST_BOARD && current.gameState === GS.QUEST_BOARD) {
        emit({ receipt: 'mission-open', name: 'mission_open', fields: fieldsFor(current, 'success') });
        emit({ receipt: 'first-action', name: 'first_action', fields: fieldsFor(current, 'mission_open') });
    }
    if (previous.location !== current.location && current.hasCharacter) {
        emit({
            receipt: receiptFor(
                'move',
                current.activeExpeditionId,
                current.activeExpeditionStartedAt,
                current.location,
                current.expeditionExplores,
                current.kills,
            ),
            name: 'move',
            fields: fieldsFor(current, 'success'),
        });
        emit({ receipt: 'first-action', name: 'first_action', fields: fieldsFor(current, 'move') });
    }
    if (current.expeditionExplores > previous.expeditionExplores) {
        const outcome = current.gameState === GS.COMBAT
            ? 'combat'
            : current.hasEvent || current.gameState === GS.EVENT
                ? 'event'
                : 'nothing';
        emit({
            receipt: receiptFor('explore', current.activeExpeditionId, current.expeditionExplores),
            name: 'explore',
            fields: fieldsFor(current, outcome),
        });
        emit({ receipt: 'first-action', name: 'first_action', fields: fieldsFor(current, 'explore') });
    }
    if (previous.gameState !== GS.COMBAT && current.gameState === GS.COMBAT && current.enemyKey) {
        emit({
            receipt: receiptFor(
                'combat-start',
                current.activeExpeditionId,
                current.kills,
                current.bossKills,
                current.combatTurn,
                current.enemyKey,
            ),
            name: 'combat_start',
            fields: fieldsFor(current, current.enemyIsBoss ? 'boss' : 'normal'),
        });
    }
    if (previous.gameState === GS.COMBAT && current.gameState !== GS.COMBAT && current.combatReceiptKey) {
        const outcome = current.combatReceiptKind === 'victory'
            ? 'victory'
            : current.combatReceiptKind === 'defeat'
                ? 'defeat'
                : current.combatReceiptKind === 'escape' || current.combatReceiptKind === 'joined'
                    ? 'escaped'
                    : 'interrupted';
        emit({
            receipt: receiptFor('combat-end', current.combatReceiptKey),
            name: 'combat_end',
            fields: fieldsFor(current, outcome),
        });
    }
    if (
        current.summaryId
        && current.summaryId !== previous.summaryId
        && current.summaryReturnReason === 'safe_return'
    ) {
        emit({
            receipt: receiptFor('safe-return', current.summaryId),
            name: 'safe_expedition_return',
            fields: fieldsFor(current, 'success'),
        });
    }

    return emissions;
};

export const useProductTelemetry = (state: GameState): void => {
    const current = createProductTelemetrySnapshot(state);
    const previousRef = useRef(current);
    useEffect(() => {
        getRuntimeProductEventCoordinator().trackAll(
            collectProductTelemetryTransitions(previousRef.current, current),
        );
        previousRef.current = current;
    });
};
