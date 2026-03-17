import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const authHeader = request.headers.get('authorization');
        const token = authHeader?.replace('Bearer ', '');
        const supabase = createServerSupabase(token);

        const { data: row, error } = await supabase
            .from('sites')
            .select('*')
            .eq('id', id)
            .single();

        if (error || !row) {
            return NextResponse.json({ error: 'Site not found' }, { status: 404 });
        }

        const site = {
            id: row.id,
            siteId: row.site_id,
            businessName: row.business_name ?? '',
            address: row.address,
            city: row.city,
            state: row.state,
            metro: row.metro,
            zipCode: row.zip_code ?? '',
            lat: row.lat,
            lng: row.lng,
            compositeScore: row.composite_score,
            factorScores: row.factor_scores,
            bucket: row.bucket,
            dataQualityGrade: row.data_quality_grade,
            missingFields: row.missing_fields ?? [],
            totalReviews: row.total_reviews ?? 0,
            averageRating: row.average_rating ?? 0,
            nearestSuperchargerMiles: row.nearest_supercharger_miles ?? 0,
            tierAAmenities: row.tier_a_amenities ?? [],
            businessWebsite: row.business_website ?? '',
            businessPhone: row.business_phone ?? '',
            email1: row.email_1 ?? '',
            email2: row.email_2 ?? '',
            notes: row.notes ?? '',
            scoreTimestamp: row.score_timestamp,
            rank: row.rank,
        };

        return NextResponse.json(site);
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal server error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
