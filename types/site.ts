export type Bucket = 'immediate' | 'near-term' | 'long-term' | 'gated';
export type DataQualityGrade = 'A' | 'B' | 'C';

export interface FactorScores {
    amenitiesScore: number;
    superchargerDistanceScore: number;
    highwayDistanceScore: number;
    teslaUtilization: number;
    nonTeslaUtilization: number;
    evGoUtilization: number;
    avgSessionsPerDay: number;
}

export const FACTOR_LABELS: Record<keyof FactorScores, string> = {
    amenitiesScore: 'Amenities',
    superchargerDistanceScore: 'Supercharger Distance',
    highwayDistanceScore: 'Highway Distance',
    teslaUtilization: 'Tesla Utilization',
    nonTeslaUtilization: 'Non-Tesla Utilization',
    evGoUtilization: 'EVgo Utilization',
    avgSessionsPerDay: 'Avg Sessions / Day',
};

export interface Site {
    id: string;
    siteId: string;
    businessName: string;
    address: string;
    city: string;
    state: string;
    metro: string;
    zipCode: string;
    lat: number;
    lng: number;
    compositeScore: number;
    factorScores: FactorScores;
    bucket: Bucket;
    dataQualityGrade: DataQualityGrade;
    missingFields: string[];

    // EV-specific metrics
    totalReviews: number;
    averageRating: number;
    nearestSuperchargerMiles: number;
    tierAAmenities: string[];

    // Contact info
    businessWebsite: string;
    businessPhone: string;
    email1: string;
    email2: string;

    // Metadata
    notes: string;
    scoreTimestamp: string;
    rank?: number;
}

export interface SiteListResponse {
    sites: Site[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
}
