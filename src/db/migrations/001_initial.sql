-- ============================================================================
-- Outreach Automation System - Initial Schema
-- SQLite Database
-- Version: 1.0.0
-- ============================================================================

-- ============================================================================
-- EMAIL LEADS
-- ============================================================================
CREATE TABLE IF NOT EXISTS email_leads (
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
  -- 'valid', 'invalid', 'unknown', 'pending'

  neverbounce_status TEXT,
  -- 'valid', 'invalid', 'catchall', 'unknown', 'not_checked'

  neverbounce_result TEXT,
  -- JSON string with full NeverBounce response

  -- Enrichment
  company_industry TEXT,
  company_size TEXT,
  company_description TEXT,
  company_founded TEXT,
  company_location TEXT,
  enrichment_data TEXT,
  -- JSON string with additional enrichment data

  -- Campaign reference
  campaign_id INTEGER,

  -- Status
  status TEXT DEFAULT 'new',
  -- 'new', 'contacted', 'replied', 'converted', 'rejected'

  validated INTEGER DEFAULT 0,
  rejected INTEGER DEFAULT 0,
  rejection_reason TEXT,

  -- Timestamps
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for email_leads
CREATE INDEX IF NOT EXISTS idx_email_leads_email ON email_leads(email);
CREATE INDEX IF NOT EXISTS idx_email_leads_status ON email_leads(status);
CREATE INDEX IF NOT EXISTS idx_email_leads_campaign ON email_leads(campaign_id);
CREATE INDEX IF NOT EXISTS idx_email_leads_source ON email_leads(source);
CREATE INDEX IF NOT EXISTS idx_email_leads_validation ON email_leads(validation_status);


-- ============================================================================
-- WHATSAPP LEADS
-- ============================================================================
CREATE TABLE IF NOT EXISTS whatsapp_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name TEXT,
  phone_number TEXT UNIQUE NOT NULL,
  category TEXT,
  whatsapp_link TEXT,
  follow_up_1 TEXT,
  follow_up_2 TEXT,
  list_link TEXT,
  status TEXT DEFAULT 'new',
  validated INTEGER DEFAULT 0,
  rejected INTEGER DEFAULT 0,
  rejection_reason TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_leads_phone ON whatsapp_leads(phone_number);
CREATE INDEX IF NOT EXISTS idx_whatsapp_leads_status ON whatsapp_leads(status);


-- ============================================================================
-- EMAIL CAMPAIGNS
-- ============================================================================
CREATE TABLE IF NOT EXISTS email_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  status TEXT DEFAULT 'active',
  -- 'active', 'paused', 'completed', 'replied', 'bounced', 'failed'

  current_step INTEGER DEFAULT 0,
  total_steps INTEGER DEFAULT 7,

  started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME,
  replied_at DATETIME,

  -- Metadata
  first_email_sent_at DATETIME,
  last_email_sent_at DATETIME,
  total_emails_sent INTEGER DEFAULT 0,

  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (lead_id) REFERENCES email_leads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_campaigns_lead ON email_campaigns(lead_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON email_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_campaigns_replied ON email_campaigns(status)
  WHERE status = 'replied';


-- ============================================================================
-- EMAIL SEQUENCE STEPS
-- ============================================================================
CREATE TABLE IF NOT EXISTS email_sequence_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL,
  step_number INTEGER NOT NULL,

  subject TEXT NOT NULL,
  body TEXT NOT NULL,

  scheduled_date TEXT NOT NULL,
  -- Format: YYYY-MM-DD

  sent_at DATETIME,
  status TEXT DEFAULT 'pending',
  -- 'pending', 'scheduled', 'sending', 'sent', 'failed', 'bounced'

  mailbox_id TEXT,
  instantly_campaign_id TEXT,
  instantly_message_id TEXT,

  error_message TEXT,
  retry_count INTEGER DEFAULT 0,

  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (campaign_id) REFERENCES email_campaigns(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sequence_steps_campaign ON email_sequence_steps(campaign_id);
CREATE INDEX IF NOT EXISTS idx_sequence_steps_scheduled ON email_sequence_steps(scheduled_date, status);
CREATE INDEX IF NOT EXISTS idx_sequence_steps_status ON email_sequence_steps(status);
CREATE INDEX IF NOT EXISTS idx_sequence_steps_mailbox ON email_sequence_steps(mailbox_id);


-- ============================================================================
-- MAILBOXES
-- ============================================================================
CREATE TABLE IF NOT EXISTS mailboxes (
  id TEXT PRIMARY KEY,
  email_address TEXT UNIQUE NOT NULL,
  instantly_api_key TEXT NOT NULL,

  daily_limit INTEGER DEFAULT 70,
  is_active INTEGER DEFAULT 1,

  last_reset_date TEXT DEFAULT CURRENT_DATE,
  today_sent_count INTEGER DEFAULT 0,

  -- Statistics
  total_sent INTEGER DEFAULT 0,
  total_bounced INTEGER DEFAULT 0,
  total_replied INTEGER DEFAULT 0,

  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mailboxes_active ON mailboxes(is_active)
  WHERE is_active = 1;


-- ============================================================================
-- SYSTEM STATE (Checkpoints + Config)
-- ============================================================================
CREATE TABLE IF NOT EXISTS system_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  -- JSON string

  description TEXT,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Initial system state values
INSERT OR IGNORE INTO system_state (key, value, description) VALUES
  ('last_heartbeat', '{"timestamp": null}', 'Last heartbeat timestamp'),
  ('daily_targets', '{"email": 100, "whatsapp": 200}', 'Daily extraction targets'),
  ('last_scrape_run', '{"date": null, "status": "never"}', 'Last scrape run info'),
  ('last_send_run', '{"date": null, "sent_count": 0}', 'Last email send run info');


-- ============================================================================
-- PROCESSED SCRAPER URLS
-- ============================================================================
CREATE TABLE IF NOT EXISTS processed_scraper_urls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scraper_url TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL,

  status TEXT,
  -- 'success', 'no_email', 'disqualified', 'skipped', 'error'

  emails_found INTEGER DEFAULT 0,
  generic_emails INTEGER DEFAULT 0,

  scraped_info TEXT,
  -- JSON string with company details

  reason TEXT,
  -- Why was this URL processed/skipped

  processed_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_processed_urls ON processed_scraper_urls(scraper_url);
CREATE INDEX IF NOT EXISTS idx_processed_source ON processed_scraper_urls(source);
CREATE INDEX IF NOT EXISTS idx_processed_status ON processed_scraper_urls(status);


-- ============================================================================
-- SCRAPER CHECKPOINTS (State Resume)
-- ============================================================================
CREATE TABLE IF NOT EXISTS scraper_checkpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  scraper_key TEXT NOT NULL,
  -- e.g., 'europagesuk', 'kuwaitlocal'

  last_page INTEGER DEFAULT 1,
  last_url TEXT,
  last_category TEXT,

  companies_scraped INTEGER DEFAULT 0,
  emails_found INTEGER DEFAULT 0,

  is_completed INTEGER DEFAULT 0,
  -- Set to 1 when scraper finishes all pages

  error_count INTEGER DEFAULT 0,
  last_error TEXT,

  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

  UNIQUE(source, scraper_key)
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_source ON scraper_checkpoints(source);
CREATE INDEX IF NOT EXISTS idx_checkpoints_key ON scraper_checkpoints(scraper_key);
CREATE INDEX IF NOT EXISTS idx_checkpoints_completed ON scraper_checkpoints(is_completed);


-- ============================================================================
-- SEND LOGS
-- ============================================================================
CREATE TABLE IF NOT EXISTS send_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER,
  campaign_id INTEGER,
  step_id INTEGER,

  mailbox_id TEXT,
  email_to TEXT NOT NULL,
  subject TEXT,

  status TEXT,
  -- 'queued', 'sent', 'failed', 'bounced', 'opened', 'clicked', 'replied'

  error_message TEXT,
  instantly_response TEXT,

  sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (lead_id) REFERENCES email_leads(id),
  FOREIGN KEY (campaign_id) REFERENCES email_campaigns(id),
  FOREIGN KEY (step_id) REFERENCES email_sequence_steps(id)
);

CREATE INDEX IF NOT EXISTS idx_send_logs_date ON send_logs(sent_at);
CREATE INDEX IF NOT EXISTS idx_send_logs_status ON send_logs(status);
CREATE INDEX IF NOT EXISTS idx_send_logs_lead ON send_logs(lead_id);


-- ============================================================================
-- DISCARD LOG
-- ============================================================================
CREATE TABLE IF NOT EXISTS discard_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name TEXT,
  email TEXT,
  phone_number TEXT,
  website TEXT,

  reason TEXT NOT NULL,
  -- 'duplicate', 'invalid_email', 'generic_email', 'no_email', 'wrong_industry', etc.

  source TEXT,
  scraper_url TEXT,
  category TEXT,

  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_discard_date ON discard_log(created_at);
CREATE INDEX IF NOT EXISTS idx_discard_reason ON discard_log(reason);
CREATE INDEX IF NOT EXISTS idx_discard_email ON discard_log(email);


-- ============================================================================
-- WEBHOOK EVENTS (for Instantly.ai reply tracking)
-- ============================================================================
CREATE TABLE IF NOT EXISTS webhook_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  -- 'email_sent', 'email_opened', 'email_clicked', 'email_replied', 'email_bounced'

  event_id TEXT UNIQUE,
  -- External event ID from Instantly

  campaign_id INTEGER,
  step_id INTEGER,
  lead_id INTEGER,

  payload TEXT,
  -- JSON string with full event data

  processed INTEGER DEFAULT 0,
  received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  processed_at DATETIME,

  FOREIGN KEY (campaign_id) REFERENCES email_campaigns(id),
  FOREIGN KEY (step_id) REFERENCES email_sequence_steps(id),
  FOREIGN KEY (lead_id) REFERENCES email_leads(id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_type ON webhook_events(event_type);
CREATE INDEX IF NOT EXISTS idx_webhook_processed ON webhook_events(processed);
CREATE INDEX IF NOT EXISTS idx_webhook_event_id ON webhook_events(event_id);


-- ============================================================================
-- VIEWS (Common Queries)
-- ============================================================================

-- View: Leads ready for sequence generation
CREATE VIEW IF NOT EXISTS vw_leads_for_sequence AS
SELECT
  id,
  company_name,
  email,
  category,
  website,
  company_industry,
  company_size,
  enrichment_data
FROM email_leads
WHERE status = 'new'
  AND rejected = 0
  AND campaign_id IS NULL
  AND email IS NOT NULL;

-- View: Scheduled emails for today
CREATE VIEW IF NOT EXISTS vw_scheduled_today AS
SELECT
  s.id as step_id,
  s.campaign_id,
  s.step_number,
  s.subject,
  s.body,
  s.scheduled_date,
  s.status as step_status,
  s.mailbox_id,
  c.lead_id,
  l.company_name,
  l.email,
  l.category
FROM email_sequence_steps s
JOIN email_campaigns c ON s.campaign_id = c.id
JOIN email_leads l ON c.lead_id = l.id
WHERE s.scheduled_date = DATE(CURRENT_TIMESTAMP)
  AND s.status = 'pending'
  AND c.status = 'active';

-- View: Available mailboxes
CREATE VIEW IF NOT EXISTS vw_available_mailboxes AS
SELECT
  id,
  email_address,
  daily_limit,
  today_sent_count,
  (daily_limit - today_sent_count) as remaining_capacity
FROM mailboxes
WHERE is_active = 1
  AND (today_sent_count < daily_limit OR last_reset_date < DATE(CURRENT_TIMESTAMP))
ORDER BY remaining_capacity DESC;

-- View: Campaign statistics
CREATE VIEW IF NOT EXISTS vw_campaign_stats AS
SELECT
  c.id as campaign_id,
  c.status as campaign_status,
  c.current_step,
  c.total_steps,
  c.started_at,
  l.company_name,
  l.email,
  COUNT(s.id) as total_steps_created,
  SUM(CASE WHEN s.status = 'sent' THEN 1 ELSE 0 END) as emails_sent,
  SUM(CASE WHEN s.status = 'pending' THEN 1 ELSE 0 END) as emails_pending
FROM email_campaigns c
JOIN email_leads l ON c.lead_id = l.id
LEFT JOIN email_sequence_steps s ON s.campaign_id = c.id
GROUP BY c.id;
