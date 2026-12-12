-- Migration: Add instantly_campaign_id to email_campaigns
-- This allows tracking campaigns created in Instantly.ai v2

-- Add the column
ALTER TABLE email_campaigns ADD COLUMN instantly_campaign_id TEXT;

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_campaigns_instantly_id ON email_campaigns(instantly_campaign_id);
