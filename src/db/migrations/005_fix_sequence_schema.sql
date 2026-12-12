-- Migration: Fix sequence columns with correct defaults
-- SQLite doesn't support ALTER COLUMN to change defaults
-- So we need to recreate the table

-- Step 1: Create new table with correct defaults
CREATE TABLE IF NOT EXISTS email_leads_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name TEXT,
  email TEXT UNIQUE NOT NULL,
  category TEXT,
  website TEXT,
  phone_number TEXT,
  country TEXT,
  source TEXT,
  scraper_url TEXT,

  -- Validation
  validation_status TEXT DEFAULT 'unknown',
  neverbounce_status TEXT,
  neverbounce_result TEXT,

  -- Enrichment
  company_industry TEXT,
  company_size TEXT,
  company_description TEXT,
  company_founded TEXT,
  company_location TEXT,
  enrichment_data TEXT,

  -- Campaign reference
  campaign_id INTEGER,

  -- Status
  status TEXT DEFAULT 'new',
  validated INTEGER DEFAULT 0,
  rejected INTEGER DEFAULT 0,
  rejection_reason TEXT,

  -- Timestamps
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

  -- Sequence columns with CORRECT defaults (4-day intervals: 0, 4, 8, 12, 16, 20, 24)
  sequence_step1_subject TEXT,
  sequence_step1_body TEXT,
  sequence_step1_wait_days INTEGER DEFAULT 0,

  sequence_step2_subject TEXT,
  sequence_step2_body TEXT,
  sequence_step2_wait_days INTEGER DEFAULT 4,

  sequence_step3_subject TEXT,
  sequence_step3_body TEXT,
  sequence_step3_wait_days INTEGER DEFAULT 8,

  sequence_step4_subject TEXT,
  sequence_step4_body TEXT,
  sequence_step4_wait_days INTEGER DEFAULT 12,

  sequence_step5_subject TEXT,
  sequence_step5_body TEXT,
  sequence_step5_wait_days INTEGER DEFAULT 16,

  sequence_step6_subject TEXT,
  sequence_step6_body TEXT,
  sequence_step6_wait_days INTEGER DEFAULT 20,

  sequence_step7_subject TEXT,
  sequence_step7_body TEXT,
  sequence_step7_wait_days INTEGER DEFAULT 24,

  -- Metadata with CORRECT model default
  sequence_generated_at DATETIME,
  sequence_model TEXT DEFAULT 'sales-expert',
  is_ai_generated INTEGER DEFAULT 0
);

-- Step 2: Copy data from old table to new table
INSERT INTO email_leads_new
SELECT * FROM email_leads;

-- Step 3: Drop old table
DROP TABLE email_leads;

-- Step 4: Rename new table to original name
ALTER TABLE email_leads_new RENAME TO email_leads;

-- Step 5: Recreate indexes
CREATE INDEX IF NOT EXISTS idx_email_leads_email ON email_leads(email);
CREATE INDEX IF NOT EXISTS idx_email_leads_status ON email_leads(status);
CREATE INDEX IF NOT EXISTS idx_email_leads_campaign ON email_leads(campaign_id);
CREATE INDEX IF NOT EXISTS idx_email_leads_source ON email_leads(source);
CREATE INDEX IF NOT EXISTS idx_email_leads_validation ON email_leads(validation_status);
CREATE INDEX IF NOT EXISTS idx_leads_sequence_generated ON email_leads(sequence_generated_at) WHERE sequence_generated_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_ai_generated ON email_leads(is_ai_generated) WHERE is_ai_generated = 1;
