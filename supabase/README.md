# Supabase Edge Function - Minimal Setup

## What This Does

The Instantly webhook receiver:
- Receives webhooks from Instantly.ai 24/7
- Stores reply events in ONE table
- Your local script queries this table to stop sequences

---

## Instantly Webhook Schema

The webhook sends these fields:

```json
{
  "timestamp": "2025-01-24T10:30:00Z",
  "event_type": "reply_received",
  "workspace": "uuid",
  "campaign_id": "uuid",
  "campaign_name": "My Campaign",
  "lead_email": "lead@example.com",
  "email_account": "sender@example.com",
  "unibox_url": "https://app.instantly.ai/unibox/...",
  "reply_text_snippet": "Yes, interested...",
  "reply_subject": "Re: Your subject",
  "step": 1
}
```

**We only store `reply_received` events.**

---

## Prerequisites

1. **Supabase Project** - Create at https://supabase.com (free tier)
2. **Supabase CLI** - Install: `npm install -g supabase`

---

## Step 1: Run Database Migration

In Supabase Dashboard → SQL Editor, run this:

```sql
CREATE TABLE IF NOT EXISTS reply_events (
  id BIGSERIAL PRIMARY KEY,
  lead_email TEXT NOT NULL,
  company_name TEXT,
  campaign_id TEXT,
  campaign_name TEXT,
  replied_at TIMESTAMPTZ DEFAULT NOW(),
  reply_subject TEXT,
  reply_text_snippet TEXT,
  processed BOOLEAN DEFAULT FALSE,
  payload JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reply_events_email ON reply_events(lead_email);
CREATE INDEX IF NOT EXISTS idx_reply_events_processed ON reply_events(processed);
CREATE INDEX IF NOT EXISTS idx_reply_events_date ON reply_events(replied_at);
```

---

## Step 2: Deploy Edge Function

```bash
cd supabase
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy instantly-webhook
```

Your webhook URL:
```
https://YOUR_PROJECT_REF.supabase.co/functions/v1/instantly-webhook
```

---

## Step 3: Configure Instantly.ai Webhook

In Instantly.ai Dashboard → Webhooks:

- **URL**: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/instantly-webhook`
- **Events**: Select "All Events"

---

## Step 4: Update Your Local .env

```bash
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_KEY=your-anon-key
```

Get anon-key from: Supabase Dashboard → Project Settings → API

---

## Testing

Test the webhook with curl:

```bash
curl -X POST \
  'https://YOUR_PROJECT_REF.supabase.co/functions/v1/instantly-webhook' \
  -H 'Content-Type: application/json' \
  -d '{
    "event_type": "reply_received",
    "timestamp": "2025-01-24T10:30:00Z",
    "workspace": "test-workspace",
    "campaign_id": "test-campaign",
    "campaign_name": "Test Campaign",
    "lead_email": "test@example.com",
    "company_name": "Test Company",
    "reply_text_snippet": "Yes, interested",
    "reply_subject": "Re: Your subject"
  }'
```

Expected response:
```json
{"success":true}
```

---

## How It Works

```
Instantly.ai → Reply → Supabase Webhook (24/7)
                                    ↓
                            reply_events table
                                    ↓
                            Your Local Script (when you run)
                            npm run check:replies
                                    ↓
                            Updates local SQLite
                            - Stops sequences
                            - Marks lead as replied
```

---

## Commands

```bash
npm run check:replies   # Check Supabase for replies and update SQLite
```
