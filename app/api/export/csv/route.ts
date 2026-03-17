import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';

export async function GET(request: NextRequest) {
    try {
        const authHeader = request.headers.get('authorization');
        const token = authHeader?.replace('Bearer ', '');
        const supabase = createServerSupabase(token);

        const { searchParams } = new URL(request.url);
        const metro = searchParams.get('metro');
        const limit = Number(searchParams.get('limit') ?? '50');

        let query = supabase
            .from('sites')
            .select('site_id, business_name, address, city, state, metro, zip_code, lat, lng, composite_score, factor_scores, bucket, data_quality_grade, total_reviews, average_rating, nearest_supercharger_miles, tier_a_amenities, business_website, business_phone, email_1, email_2, notes, score_timestamp, rank')
            .order('composite_score', { ascending: false })
            .limit(limit);

        if (metro) {
            query = query.eq('metro', metro);
        }

        const { data: sites, error } = await query;

        if (error) {
            return NextResponse.json({ error: error.message }, { status: 500 });
        }

        // Build CSV
        const headers = [
            'business_name', 'address', 'city', 'state', 'metro', 'zip_code', 'lat', 'lng',
            'composite_score', 'bucket', 'data_quality_grade', 'rank',
            'amenities_score', 'supercharger_distance_score', 'highway_distance_score',
            'tesla_utilization', 'non_tesla_utilization', 'evgo_utilization', 'avg_sessions_per_day',
            'total_reviews', 'average_rating', 'nearest_supercharger_miles',
            'tier_a_amenities', 'business_website', 'business_phone', 'email_1', 'email_2', 'notes',
        ];

        const csvRows = [headers.join(',')];
        (sites ?? []).forEach((s) => {
            const fs = s.factor_scores as Record<string, number> | null;
            const amenities = Array.isArray(s.tier_a_amenities) ? s.tier_a_amenities.join('; ') : '';
            csvRows.push([
                `"${s.business_name ?? ''}"`, `"${s.address}"`, s.city, s.state, `"${s.metro}"`, s.zip_code ?? '', s.lat, s.lng,
                s.composite_score?.toFixed(1), s.bucket, s.data_quality_grade, s.rank ?? '',
                fs?.amenitiesScore ?? '', fs?.superchargerDistanceScore ?? '', fs?.highwayDistanceScore ?? '',
                fs?.teslaUtilization ?? '', fs?.nonTeslaUtilization ?? '', fs?.evGoUtilization ?? '', fs?.avgSessionsPerDay ?? '',
                s.total_reviews ?? '', s.average_rating ?? '', s.nearest_supercharger_miles ?? '',
                `"${amenities}"`, `"${s.business_website ?? ''}"`, `"${s.business_phone ?? ''}"`, s.email_1 ?? '', s.email_2 ?? '',
                `"${(s.notes ?? '').replace(/"/g, '""')}"`,
            ].join(','));
        });

        const csv = csvRows.join('\n');

        // Audit log
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
            const { data: profile } = await supabase.from('profiles').select('name, role').eq('id', user.id).single();
            await supabase.from('audit_logs').insert({
                user_id: user.id,
                user_name: profile?.name ?? '',
                user_role: profile?.role ?? '',
                action: 'csv_export',
                details: `Exported top ${limit} sites${metro ? ` for ${metro}` : ''}`,
                status: 'success',
            });
        }

        return new NextResponse(csv, {
            headers: {
                'Content-Type': 'text/csv',
                'Content-Disposition': `attachment; filename="siteiq-export-${Date.now()}.csv"`,
            },
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal server error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
