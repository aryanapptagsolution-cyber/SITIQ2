-- SiteIQ Migration: Add new columns for EV site dataset
-- Run this in Supabase SQL Editor

-- Add new columns to sites table
ALTER TABLE sites ADD COLUMN IF NOT EXISTS business_name TEXT NOT NULL DEFAULT '';
ALTER TABLE sites ADD COLUMN IF NOT EXISTS zip_code TEXT NOT NULL DEFAULT '';
ALTER TABLE sites ADD COLUMN IF NOT EXISTS total_reviews INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS average_rating DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS nearest_supercharger_miles DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS tier_a_amenities JSONB NOT NULL DEFAULT '[]';
ALTER TABLE sites ADD COLUMN IF NOT EXISTS business_website TEXT NOT NULL DEFAULT '';
ALTER TABLE sites ADD COLUMN IF NOT EXISTS business_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE sites ADD COLUMN IF NOT EXISTS email_1 TEXT NOT NULL DEFAULT '';
ALTER TABLE sites ADD COLUMN IF NOT EXISTS email_2 TEXT NOT NULL DEFAULT '';

-- Drop old columns that are no longer used (skip if they don't exist)
ALTER TABLE sites DROP COLUMN IF EXISTS utility_flag;
ALTER TABLE sites DROP COLUMN IF EXISTS utility_info;
ALTER TABLE sites DROP COLUMN IF EXISTS owner_info;
ALTER TABLE sites DROP COLUMN IF EXISTS data_sources;
ALTER TABLE sites DROP COLUMN IF EXISTS photos;

-- Update the default preset to use new factor weights
UPDATE presets
SET weights = '{"amenitiesScore":20,"superchargerDistanceScore":18,"highwayDistanceScore":10,"teslaUtilization":15,"nonTeslaUtilization":12,"evGoUtilization":10,"avgSessionsPerDay":15}'
WHERE is_system = TRUE AND name = 'Default';

-- If no default preset exists, insert one
INSERT INTO presets (name, weights, is_system, description)
SELECT 'Default',
       '{"amenitiesScore":20,"superchargerDistanceScore":18,"highwayDistanceScore":10,"teslaUtilization":15,"nonTeslaUtilization":12,"evGoUtilization":10,"avgSessionsPerDay":15}',
       TRUE,
       'EV Charger site scoring model'
WHERE NOT EXISTS (SELECT 1 FROM presets WHERE is_system = TRUE AND name = 'Default');

-- Optional: Delete old site data that used the old schema
-- DELETE FROM sites;

-- Add index on business_name for search performance
CREATE INDEX IF NOT EXISTS idx_sites_business_name ON sites(business_name);
