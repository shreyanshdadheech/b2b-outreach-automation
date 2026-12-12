-- Fix existing phone numbers and update status
-- Run this in your Supabase SQL Editor

-- Step 1: Clean up phone numbers (remove spaces, dashes, parentheses, etc.)
UPDATE whatsapp_leads
SET phone_number = REGEXP_REPLACE(phone_number, '[^0-9+]', '', 'g')
WHERE phone_number ~ '[^0-9+]';

-- Step 2: Ensure all phones start with +965
UPDATE whatsapp_leads
SET phone_number = '+965' || SUBSTRING(phone_number FROM '\d{8}$')
WHERE phone_number ~ '^\d{8}$';

-- Step 3: Update all 'new' status to 'ready' (for existing valid records)
UPDATE whatsapp_leads
SET status = 'ready',
    validated = true,
    rejected = false
WHERE status = 'new'
  AND phone_number ~ '^\+965\d{8}$'
  AND rejection_reason IS NULL;

-- Step 4: Check for invalid phone numbers and mark them rejected
UPDATE whatsapp_leads
SET status = 'rejected',
    rejected = true,
    validated = false,
    rejection_reason = 'Invalid phone number format'
WHERE phone_number !~ '^\+965\d{8}$';

-- Verify the fixes
SELECT
    status,
    validated,
    rejected,
    COUNT(*) as count
FROM whatsapp_leads
GROUP BY status, validated, rejected
ORDER BY status;
