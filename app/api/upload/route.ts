import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { normalizeWeights, computeCompositeScore } from '@/utils/normalizeWeights';
import { DEFAULT_WEIGHTS } from '@/types/scoring';

// CSV columns that map to factor scores (csv_header → camelCase key)
const FACTOR_COLUMNS: Record<string, string> = {
    amenities_score: 'amenitiesScore',
    supercharger_distance_score: 'superchargerDistanceScore',
    highway_distance_score: 'highwayDistanceScore',
    tesla_utilization: 'teslaUtilization',
    'non-tesla_utilization': 'nonTeslaUtilization',
    'ev_go_utililzation': 'evGoUtilization',
    'avg_sessions_per_day': 'avgSessionsPerDay',
};

function determineBucket(score: number): string {
    if (score >= 9) return 'immediate';
    if (score >= 7) return 'near-term';
    if (score >= 5) return 'long-term';
    return 'gated';
}

function parseNumeric(val: unknown): number {
    if (val === undefined || val === null || val === '') return 0;
    const s = String(val).trim();
    if (s.toLowerCase() === 'not availabe' || s.toLowerCase() === 'not available' || s === 'N/A' || s === 'n/a') return 0;
    const n = Number(s);
    return isNaN(n) ? 0 : n;
}

function parseAddress(fullAddress: string): { address: string; city: string; state: string; zipCode: string; metro: string } {
    // Example: "6700 Richmond Hwy, Alexandria, VA 22306, United States"
    const parts = fullAddress.split(',').map(s => s.trim());

    if (parts.length >= 3) {
        const address = parts[0];
        const city = parts[1];
        // "VA 22306" or "VA 22306"
        const stateZipPart = parts[2].trim();
        const stateZipMatch = stateZipPart.match(/^([A-Z]{2})\s*(\d{5})?/);
        const state = stateZipMatch?.[1] ?? stateZipPart.substring(0, 2);
        const zipCode = stateZipMatch?.[2] ?? '';
        const metro = `${city}, ${state}`;
        return { address, city, state, zipCode, metro };
    }

    return { address: fullAddress, city: '', state: '', zipCode: '', metro: '' };
}

function parseTierAAmenities(val: unknown): string[] {
    if (!val) return [];
    const str = String(val).trim();
    if (!str) return [];
    try {
        const parsed = JSON.parse(str.replace(/'/g, '"'));
        if (Array.isArray(parsed)) return parsed;
    } catch {
        return str.split(',').map(s => s.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, '')).filter(Boolean);
    }
    return [];
}

/**
 * Simple geocoding via Nominatim (OpenStreetMap) — used when longitude is missing.
 * Returns [lat, lng] or null if lookup fails.
 */
async function geocodeAddress(address: string): Promise<[number, number] | null> {
    try {
        const encoded = encodeURIComponent(address);
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encoded}&limit=1`, {
            headers: { 'User-Agent': 'SiteIQ/1.0' },
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && data.length > 0) {
            return [parseFloat(data[0].lat), parseFloat(data[0].lon)];
        }
    } catch {
        // Geocoding failed silently
    }
    return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function parseRows(rawRows: any[]): Promise<{ sites: any[]; errors: string[] }> {
    const errors: string[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sites: any[] = [];

    // Normalise header names (lowercase, trim, replace spaces with underscores)
    const normalised = rawRows.map((row) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const out: Record<string, any> = {};
        for (const [key, val] of Object.entries(row)) {
            out[key.toLowerCase().trim().replace(/\s+/g, '_')] = val;
        }
        return out;
    });

    const weights = normalizeWeights(DEFAULT_WEIGHTS);

    for (let idx = 0; idx < normalised.length; idx++) {
        const row = normalised[idx];
        const rowNum = idx + 2;
        const rowErrors: string[] = [];

        // full_address is required
        const fullAddress = String(row.full_address ?? row.address ?? '');
        if (!fullAddress) {
            rowErrors.push('full_address is empty');
            errors.push(`Row ${rowNum}: ${rowErrors.join(', ')}`);
            continue;
        }

        // Handle the CSV quirk where:
        // - "latitude" column may contain a timezone string (e.g., "America/New_York")
        // - "longitude" column may contain the actual lat number
        // - Real longitude may be missing
        let latVal = parseNumeric(row.latitude ?? row.lat);
        let lngVal = parseNumeric(row.longitude ?? row.lng);

        // Detect timezone string: if latitude looks non-numeric, try longitude as lat
        const rawLatStr = String(row.latitude ?? row.lat ?? '');
        if (rawLatStr && isNaN(Number(rawLatStr))) {
            // Latitude field has timezone — shift: longitude field is actually latitude
            latVal = parseNumeric(row.longitude ?? row.lng);
            lngVal = 0; // mark as missing
        }

        // If still no valid lat, skip row
        if (!latVal || latVal === 0) {
            errors.push(`Row ${rowNum}: latitude is invalid`);
            continue;
        }

        // If longitude is missing/zero, geocode from the address
        if (!lngVal || lngVal === 0) {
            const coords = await geocodeAddress(fullAddress);
            if (coords) {
                latVal = coords[0];
                lngVal = coords[1];
            } else {
                errors.push(`Row ${rowNum}: longitude is missing and geocoding failed`);
                continue;
            }
        }

        // Parse address parts
        const { address, city, state, zipCode, metro } = parseAddress(fullAddress);
        const finalZip = String(row['zip_code'] ?? row.zip ?? zipCode ?? '');

        const factorScores: Record<string, number> = {};
        const missingFields: string[] = [];

        for (const [csvCol, tsKey] of Object.entries(FACTOR_COLUMNS)) {
            if (row[csvCol] !== undefined && row[csvCol] !== '' && row[csvCol] !== null) {
                factorScores[tsKey] = parseNumeric(row[csvCol]);
            } else {
                factorScores[tsKey] = 0;
                missingFields.push(csvCol);
            }
        }

        // Composite score: use total_score from CSV if available, else compute from weights
        let compositeScore = parseNumeric(row.total_score);
        if (!compositeScore) {
            compositeScore = computeCompositeScore(factorScores, weights);
        }
        const bucket = determineBucket(compositeScore);

        // Determine data quality grade based on missing fields
        const dataQualityGrade = missingFields.length === 0 ? 'A' : missingFields.length <= 2 ? 'B' : 'C';

        const businessName = String(row.business_name ?? '');

        sites.push({
            site_id: businessName || `SITE-${String(idx + 1).padStart(4, '0')}`,
            business_name: businessName,
            address,
            city,
            state,
            metro,
            zip_code: finalZip,
            lat: latVal,
            lng: lngVal,
            composite_score: compositeScore,
            factor_scores: factorScores,
            bucket,
            data_quality_grade: dataQualityGrade,
            missing_fields: missingFields,
            total_reviews: parseNumeric(row.total_reviews),
            average_rating: parseNumeric(row.average_rating),
            nearest_supercharger_miles: parseNumeric(row.nearest_tesla_supercharger_miles),
            tier_a_amenities: parseTierAAmenities(row.tier_a_amenities_found),
            business_website: String(row.business_website ?? ''),
            business_phone: String(row.business_phone ?? ''),
            email_1: String(row.email_1 ?? ''),
            email_2: String(row.email_2 ?? ''),
            notes: String(row.reasoning ?? row.notes ?? ''),
            score_timestamp: row.last_scored_at ? new Date(row.last_scored_at).toISOString() : new Date().toISOString(),
        });
    }

    return { sites, errors };
}

export async function POST(request: NextRequest) {
    try {
        const authHeader = request.headers.get('authorization');
        const token = authHeader?.replace('Bearer ', '');
        const supabase = createServerSupabase(token);

        // Verify user is admin/planner
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { data: profile } = await supabase
            .from('profiles')
            .select('role, name')
            .eq('id', user.id)
            .single();

        if (!profile || !['admin', 'planner'].includes(profile.role)) {
            return NextResponse.json({ error: 'Forbidden: admin or planner role required' }, { status: 403 });
        }

        const formData = await request.formData();
        const file = formData.get('file') as File | null;
        if (!file) {
            return NextResponse.json({ error: 'No file provided' }, { status: 400 });
        }

        const fileName = file.name.toLowerCase();
        const buffer = Buffer.from(await file.arrayBuffer());
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let rawRows: any[] = [];

        if (fileName.endsWith('.csv')) {
            const text = buffer.toString('utf-8');
            const result = Papa.parse(text, { header: true, skipEmptyLines: true });
            rawRows = result.data;
        } else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
            const workbook = XLSX.read(buffer, { type: 'buffer' });
            const sheetName = workbook.SheetNames[0];
            rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
        } else {
            return NextResponse.json({ error: 'Unsupported file type. Use CSV, XLSX, or XLS.' }, { status: 400 });
        }

        if (rawRows.length === 0) {
            return NextResponse.json({ error: 'File is empty or has no data rows' }, { status: 400 });
        }

        const { sites, errors } = await parseRows(rawRows);

        if (sites.length === 0) {
            return NextResponse.json({ error: 'No valid rows found', details: errors }, { status: 400 });
        }

        // Create upload record
        const { data: uploadRecord, error: uploadError } = await supabase
            .from('uploads')
            .insert({
                filename: file.name,
                file_type: fileName.endsWith('.csv') ? 'csv' : 'xlsx',
                records_count: sites.length,
                errors_count: errors.length,
                uploaded_by: user.id,
                status: 'completed',
            })
            .select('id')
            .single();

        if (uploadError) {
            return NextResponse.json({ error: 'Failed to create upload record', details: uploadError.message }, { status: 500 });
        }

        // Tag sites with upload_id
        const taggedSites = sites.map((s) => ({ ...s, upload_id: uploadRecord.id }));

        // Batch insert sites
        const { error: insertError } = await supabase.from('sites').insert(taggedSites);

        if (insertError) {
            return NextResponse.json({ error: 'Failed to insert sites', details: insertError.message }, { status: 500 });
        }

        // Update ranks for the metro(s) affected
        const metros = [...new Set(sites.map((s) => s.metro))];
        for (const metro of metros) {
            try {
                await supabase.rpc('update_ranks_for_metro', { target_metro: metro });
            } catch {
                // If RPC doesn't exist yet, skip ranking
            }
        }

        // Audit log
        await supabase.from('audit_logs').insert({
            user_id: user.id,
            user_name: profile.name,
            user_role: profile.role,
            action: 'file_upload',
            details: `Uploaded ${file.name}: ${sites.length} sites inserted, ${errors.length} errors`,
            status: 'success',
        });

        return NextResponse.json({
            success: true,
            inserted: sites.length,
            errors,
            uploadId: uploadRecord.id,
        });
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal server error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
