import type { EventActorId } from '../data/eventActors';

export type BoundedEncounterHpBand = 'critical' | 'strained' | 'healthy';

export interface BoundedEncounterCost {
    hp?: number;
    mp?: number;
    gold?: number;
}

export interface BoundedEncounterBuff {
    atk?: number;
    def?: number;
    turn: number;
    name: string;
}

export interface BoundedEncounterOutcome {
    result: string;
    hp?: number;
    mp?: number;
    gold?: number;
    item?: string;
    buff?: BoundedEncounterBuff;
}

export interface BoundedEncounterChoice {
    id: string;
    label: string;
    tradeoff: string;
    cost?: BoundedEncounterCost;
    outcome: BoundedEncounterOutcome;
}

export interface BoundedEncounter {
    id: string;
    version: 1;
    region: string;
    family: string;
    /** 지도 위에서 주인공 옆에 서는 것(`data/eventActors.ts`) — 글이 그것을 말할 때만 */
    actor?: EventActorId;
    situation: string;
    eligibility: {
        lineage?: string[];
        anyBuildTags?: string[];
        hpBand?: BoundedEncounterHpBand;
        requiresSignature?: boolean;
        previousBoss?: string;
    };
    choices: BoundedEncounterChoice[];
}

export interface BoundedEncounterContext {
    region: string;
    jobLineage: string[];
    hp: number;
    maxHp: number;
    signatureNames: string[];
    bossNames: string[];
    buildTags: string[];
    receiptKeys: string[];
}

export interface BoundedEncounterEvent {
    isBoundedEncounter: true;
    boundedEncounterId: string;
    boundedOccurrenceSequence: number;
    title: string;
    desc: string;
    choices: string[];
    outcomes: Array<{
        choiceIndex: number;
        choiceId: string;
        tradeoff: string;
        tone: 'reward' | 'danger' | 'story';
    }>;
}
