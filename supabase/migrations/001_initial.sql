-- ============================================================================
-- SUPABASE - Minimal Schema for Instantly Webhook Only
-- Purpose: Store reply events from Instantly webhook
-- Local script will query this table to stop sequences
-- ============================================================================

-- ----------------------------------------------------------------------------
-- TABLE: reply_events
-- ONE table to store all email replies from Instantly
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reply_events (
  id BIGSERIAL PRIMARY KEY,

  -- Lead info
  lead_email TEXT NOT NULL,
  company_name TEXT,

  -- Campaign info
  campaign_id TEXT,
  campaign_name TEXT,

  -- Reply info
  replied_at TIMESTAMPTZ DEFAULT NOW(),
  reply_subject TEXT,
  reply_text_snippet TEXT,

  -- For stopping sequences locally
  processed BOOLEAN DEFAULT FALSE,

  -- Raw payload (for debugging)
  payload JSONB,

  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for quick lookups
CREATE INDEX IF NOT EXISTS idx_reply_events_email ON reply_events(lead_email);
CREATE INDEX IF NOT EXISTS idx_reply_events_processed ON reply_events(processed);
CREATE INDEX IF NOT EXISTS idx_reply_events_date ON reply_events(replied_at);

-- ----------------------------------------------------------------------------
-- VIEW: Unprocessed replies (for local script to query)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW unprocessed_replies AS
SELECT
  lead_email,
  company_name,
  campaign_id,
  campaign_name,
  replied_at,
  reply_subject,
  reply_text_snippet
FROM reply_events
WHERE processed = FALSE
ORDER BY replied_at DESC;
