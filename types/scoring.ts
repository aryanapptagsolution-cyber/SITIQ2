import { FactorScores } from './site';

export type WeightConfig = Record<keyof FactorScores, number>;

export const DEFAULT_WEIGHTS: WeightConfig = {
    amenitiesScore: 20,
    superchargerDistanceScore: 18,
    highwayDistanceScore: 10,
    teslaUtilization: 15,
    nonTeslaUtilization: 12,
    evGoUtilization: 10,
    avgSessionsPerDay: 15,
};

export interface Preset {
    id: string;
    name: string;
    weights: WeightConfig;
    createdBy: string;
    createdAt: string;
    isSystem: boolean;
    description?: string;
}

export interface ScoreScenarioRequest {
    metro: string;
    weights: WeightConfig;
    page?: number;
    pageSize?: number;
}
