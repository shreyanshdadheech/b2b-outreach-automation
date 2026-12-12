-- ============================================
-- FIX STATUS CONSTRAINT ERROR
-- Run this in Supabase SQL Editor
-- ============================================

-- Step 1: Drop the old constraint if it exists
DO $$ BEGIN
  ALTER TABLE whatsapp_leads DROP CONSTRAINT IF EXISTS whatsapp_leads_status_check;
EXCEPTION
  WHEN others THEN null;
END $$;

-- Step 2: Add the correct constraint (if not exists)
DO $$ BEGIN
  ALTER TABLE whatsapp_leads ADD CONSTRAINT whatsapp_leads_status_check
    CHECK (status IN ('new', 'ready', 'rejected'));
EXCEPTION
  WHEN duplicate_table THEN null;
END $$;

-- Step 3: Clean up existing phone numbers
UPDATE whatsapp_leads
SET phone_number = REGEXP_REPLACE(phone_number, '[^0-9+]', '', 'g')
WHERE phone_number ~ '[^0-9+]';

-- Step 4: Fix 8-digit numbers (add +965)
UPDATE whatsapp_leads
SET phone_number = '+965' || phone_number
WHERE phone_number ~ '^\d{8}$';

-- Step 5: Update all valid 'new' records to 'ready'
UPDATE whatsapp_leads
SET status = 'ready',
    validated = true
WHERE status = 'new'
  AND phone_number ~ '^\+965\d{8}$';

-- Step 6: Mark invalid phones as rejected
UPDATE whatsapp_leads
SET status = 'rejected',
    validated = false,
    rejected = true,
    rejection_reason = 'Invalid phone format'
WHERE phone_number !~ '^\+965\d{8}$';

-- Verify the results
SELECT
    status,
    validated,
    rejected,
    COUNT(*) as count,
    ARRAY_AGG(DISTINCT phone_number) FILTER (WHERE phone_number IS NOT NULL) as sample_phones
FROM whatsapp_leads
GROUP BY status, validated, rejected
ORDER BY status;

-- Show any remaining problematic phones
SELECT
    id,
    company_name,
    phone_number,
    status,
    'ISSUE: Invalid format' as problem
FROM whatsapp_leads
WHERE phone_number !~ '^\+965\d{8}$'
LIMIT 10;
