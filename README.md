# Outreach Automation System

**A complete B2B lead generation and outreach automation platform** that scrapes business contacts from 30+ directories, generates AI-powered email sequences, and automates multi-step campaigns with intelligent reply tracking.

---

## Table of Contents

1. [What This System Does](#what-this-system-does)
2. [Tech Stack](#tech-stack)
3. [Project Structure](#project-structure)
4. [Quick Start](#quick-start)
5. [Detailed Setup](#detailed-setup)
6. [Usage Guide](#usage-guide)
7. [Scrapers](#scrapers)
8. [Email & WhatsApp](#email--whatsapp)
9. [Configuration](#configuration)
10. [Database Schema](#database-schema)
11. [Troubleshooting](#troubleshooting)

---

## What This System Does

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         OUTREACH AUTOMATION SYSTEM                          │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐  │
│  │  30+ Scrapers│───▶│   SQLite    │───▶│   Ollama    │───▶│  Instantly  │  │
│  │  (Email +   │    │   Database  │    │  Llama 3.2  │    │     .ai     │  │
│  │   WhatsApp) │    │             │    │     AI      │    │             │  │
│  └─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘  │
│         │                  │                                      │         │
│         ▼                  ▼                                      ▼         │
│  ┌─────────────┐    ┌─────────────┐                    ┌─────────────┐    │
│  │   500+      │    │   AI-Gen    │                    │   500       │    │
│  │  Leads/Day  │    │   7-Step    │                    │  Emails/Day │    │
│  │  Collected  │    │  Sequences  │                    │   Sent      │    │
│  └─────────────┘    └─────────────┘                    └─────────────┘    │
│                                                             │             │
│                                                             ▼             │
│                                                    ┌─────────────┐        │
│                                                    │   Replies   │        │
│                                                    │  Detected   │        │
│                                                    └─────────────┘        │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Key Features

| Feature | Description |
|---------|-------------|
| **Lead Scraping** | 30+ business directories (Email + WhatsApp leads) |
| **AI Email Sequences** | 7-step personalized emails via Ollama Llama 3.2 |
| **Email Delivery** | 500 emails/day through 8 rotated mailboxes |
| **Reply Detection** | Real-time webhook via Supabase |
| **Database** | SQLite for local state management |
| **Anti-Detection** | Random delays, headers, and browser fingerprinting |

### Master Run Flow

```
PHASE 1: LEAD COLLECTION
  └─▶ Scrape 500+ leads from 30+ sources
  └─▶ Store in email_leads / whatsapp_leads tables

PHASE 2: AI SEQUENCE GENERATION
  └─▶ Fetch new leads
  └─▶ Generate 7-step email sequences via Ollama
  └─▶ Save personalized content per lead

PHASE 3: CAMPAIGN LAUNCH
  └─▶ Create campaigns in Instantly.ai
  └─▶ Add leads with sequences
  └─▶ Activate automated delivery

PHASE 4: AUTOMATED DELIVERY (Instantly)
  └─▶ Day 0:  Email 1 - Initial Outreach
  └─▶ Day 4:  Email 2 - Value Add
  └─▶ Day 8:  Email 3 - Insight/Education
  └─▶ Day 12: Email 4 - Soft Check-in
  └─▶ Day 16: Email 5 - Case Study
  └─▶ Day 20: Email 6 - New Perspective
  └─▶ Day 24: Email 7 - Break-up

PHASE 5: REPLY DETECTION
  └─▶ Recipient replies → Instantly webhook
  └─▶ Webhook → Supabase Edge Function
  └─▶ System polls Supabase → Updates local SQLite
  └─▶ Pauses sequences for replied leads
```

---

## Tech Stack

| Component | Technology | Purpose |
|-----------|------------|---------|
| **Runtime** | Node.js 18+ | JavaScript runtime |
| **Database** | SQLite (better-sqlite3) | Local state management |
| **AI Engine** | Ollama (Llama 3.2 3b) | Email sequence generation |
| **Email Provider** | Instantly.ai API v2 | Delivery & tracking |
| **Webhook** | Supabase Edge Functions | Real-time reply detection |
| **Validation** | NeverBounce (optional) | Email verification |
| **Browser Automation** | Playwright | Web scraping |
| **Sheets Integration** | Google Sheets API | Data export |
| **Scheduling** | node-cron | Task scheduling |

### Dependencies

```json
{
  "@googleapis/sheets": "^13.0.1",      // Google Sheets export
  "@supabase/supabase-js": "^2.39.0",   // Webhook data sync
  "better-sqlite3": "^9.2.2",            // SQLite database
  "dotenv": "^17.2.3",                   // Environment config
  "node-cron": "^3.0.3",                 // Cron jobs
  "ollama": "^0.5.0",                    // AI integration
  "playwright": "^1.57.0",               // Web scraping
  "whois": "^2.16.1"                     // Domain lookup
}
```

---

## Project Structure

```
0utreach_automation_system/
│
├── 📁 data/                          # Database & exports
│   ├── leads.db                      # Main SQLite database
│   ├── outreach.db                   # Outreach database
│   ├── backups/                      # Database backups
│   └── exports/                      # Exported CSV/JSON files
│
├── 📁 src/                           # Main source code
│   │
│   ├── 📁 bootstrap/                 # System initialization
│   │   ├── config.js                 # Config loader & validation
│   │   ├── database.js               # DB initialization
│   │   └── ollama.js                 # Ollama service bootstrap
│   │
│   ├── 📁 config/                    # Configuration files
│   │   ├── sources.config.json       # Scraper sources & regions
│   │   ├── company.json              # Your company information
│   │   ├── mailboxes.json            # Email sending configuration
│   │   ├── sequences.json            # Default email templates
│   │   ├── dailyTargets.json         # Daily scraping targets
│   │   ├── master_ICP.json           # Ideal customer profile
│   │   └── pagination/               # Source-specific pagination configs
│   │
│   ├── 📁 db/                        # Database layer
│   │   ├── sqlite.js                 # SQLite wrapper
│   │   ├── supabase.js              # Supabase integration
│   │   ├── migrations.js            # Migration runner
│   │   └── 📁 repositories/          # Data access layer
│   │       ├── emailLeads.js         # Email leads CRUD
│   │       ├── whatsappLeads.js      # WhatsApp leads CRUD
│   │       ├── campaigns.js          # Campaign management
│   │       ├── sequences.js          # Sequence management
│   │       ├── mailboxes.js          # Mailbox management
│   │       ├── sendLogs.js           # Email sending logs
│   │       ├── webhookEvents.js      # Webhook events
│   │       ├── systemState.js        # System state tracking
│   │       ├── checkpoints.js        # Scraping checkpoints
│   │       ├── processedUrls.js      # URL tracking
│   │       └── discardLog.js         # Rejection logging
│   │
│   ├── 📁 orchestration/             # Core orchestration services
│   │   ├── stateManager.js           # Global state management
│   │   ├── scraperRunner.js          # Scraper execution controller
│   │   ├── scraperCheckpoint.js      # Scraping progress tracking
│   │   ├── campaignLauncher.js       # Campaign launch service
│   │   ├── sendExecutor.js           # Email sending orchestrator
│   │   └── writeQueue.js             # Database write queue
│   │
│   ├── 📁 scrapers/                  # Scraping engines
│   │   ├── index.js                  # Scraper registry
│   │   ├── 📁 email/                 # Email scrapers
│   │   │   └── europagesUK.js        # Europages UK scraper
│   │   └── 📁 whatsapp/              # WhatsApp scrapers (25+ sources)
│   │       ├── kuwaitLocal.js
│   │       ├── yellowPagesKuwait.js
│   │       ├── yellowUAE.js
│   │       ├── yellowPagesUAE.js
│   │       ├── yellowPagesQatar.js
│   │       ├── yellowPagesBahrain.js
│   │       ├── arabLocalSaudi.js
│   │       ├── arabLocalUAE.js
│   │       ├── qatarYP.js
│   │       └── omanYP.js
│   │
│   ├── 📁 services/                  # Core business services
│   │   ├── index.js                  # Service registry
│   │   ├── ollamaService.js          # AI sequence generation
│   │   ├── instantlyService.js       # Email delivery service
│   │   ├── enrichmentService.js      # Lead enrichment
│   │   ├── scheduler.js              # Task scheduling
│   │   ├── sequenceService.js        # Sequence management
│   │   ├── neverBounceService.js     # Email validation
│   │   ├── replyChecker.js           # Reply detection
│   │   └── testServices.js           # Service testing
│   │
│   ├── 📁 utils/                     # Utility functions
│   │   ├── antiDetection.js          # Anti-bot detection
│   │   ├── backup.js                 # System backup utility
│   │   ├── dateUtils.js              # Date utilities
│   │   ├── emailExtractor.js         # Email extraction
│   │   ├── export.js                 # Data export
│   │   ├── googleSheets.js           # Google Sheets integration
│   │   ├── helpers.js                # General helpers
│   │   ├── logger.js                 # Logging system
│   │   └── playwrightAdBlocker.js    # Browser automation
│   │
│   └── 📁 validators/                # Data validation
│       ├── businessValidator.js      # Business data validation
│       ├── emailValidator.js         # Email validation
│       └── phoneValidator.js         # Phone validation
│
├── 📁 ollama/                        # AI model configuration
│   └── sales-prompt.txt              # Custom sales prompt for Llama
│
├── 📁 migrations/                    # SQL migration scripts
│   ├── add_email_leads_table.sql
│   └── alter_email_leads_table.sql
│
├── 📁 extensions/                    # Browser extensions
│   └── setup-ublock.js               # uBlock Origin setup
│
├── 📁 email-scraper/                 # Standalone email scraper
│   ├── email_scraper.py              # Python scraper
│   ├── requirements.txt              # Python dependencies
│   └── standaloneEmailScraper.js     # Node.js scraper
│
├── 📄 package.json                   # Dependencies & scripts
├── 📄 .env.example                   # Environment template
├── 📄 .env                           # Your environment variables
├── 📄 run.js                         # Main scraper runner
├── 📄 scraper.js                     # Legacy scraper
├── 📄 emailScraper.js                # Email scraper
├── 📄 email_sender.js                # Email sender
├── 📄 lead_scraper.js                # Lead scraper
└── 📄 runtime.config.json            # Runtime configuration
```

---

## Quick Start

### Prerequisites

- **Node.js 18+** installed
- **Ollama** installed and running
- **Instantly.ai** account with API key
- **Supabase** project (for webhook - free tier works)

### 5-Minute Setup

```bash
# 1. Clone the repository
git clone <repository-url>
cd 0utreach_automation_system

# 2. Install dependencies
npm install

# 3. Copy environment template
cp .env.example .env

# 4. Edit .env with your API keys
#    - OLLAMA_MODEL=sales-expert (or llama3.2:3b)
#    - SUPABASE_URL=your-project-url
#    - SUPABASE_KEY=your-anon-key

# 5. Initialize database
npm run init-db

# 6. Start Ollama (in separate terminal)
ollama serve

# 7. Test services
npm run test:services
```

---

## Detailed Setup

### 1. Install Ollama and Download Model

**macOS:**
```bash
brew install ollama
ollama pull llama3.2:3b

# Create a custom model alias (optional)
ollama clone sales-expert llama3.2:3b

# Start Ollama service
ollama serve
```

**Linux:**
```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull llama3.2:3b
ollama serve
```

**Windows:**
Download from [ollama.com](https://ollama.com) and install.

**Verify Ollama:**
```bash
curl http://localhost:11434/api/tags
# Should show available models including llama3.2:3b
```

### 2. Configure Instantly.ai Mailboxes

Edit [src/config/mailboxes.json](src/config/mailboxes.json):

```json
{
  "mailboxes": [
    {
      "id": "mailbox1",
      "email_address": "outreach@yourdomain1.com",
      "instantly_api_key": "base64_encoded_credentials",
      "daily_limit": 70,
      "is_active": true
    },
    {
      "id": "mailbox2",
      "email_address": "outreach@yourdomain2.com",
      "instantly_api_key": "base64_encoded_credentials",
      "daily_limit": 70,
      "is_active": true
    }
  ],
  "rotation_strategy": "round_robin",
  "global_daily_limit": 500,
  "reset_time": "00:00",
  "timezone": "Asia/Kolkata"
}
```

**How to get Instantly API key:**
1. Go to Instantly.ai dashboard
2. Settings → API Keys
3. Create new key
4. Encode in Base64 (if required)

### 3. Configure Supabase Webhook

1. **Create Supabase Project:**
   - Go to [supabase.com](https://supabase.com)
   - Create new project (free tier)

2. **Create Webhook Function:**
   - In Supabase Dashboard → Edge Functions
   - Create new function: `instantly-webhook`
   - Use the webhook code from documentation

3. **Configure Instantly Webhook:**
   - In Instantly.ai dashboard → Settings → Webhooks
   - Add: `https://your-project.supabase.co/functions/v1/instantly-webhook`

4. **Update .env:**
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_KEY=your-anon-key
   ```

### 4. Configure Company Information

Edit [src/config/company.json](src/config/company.json):

```json
{
  "name": "Your Company Name",
  "website": "yourwebsite.com",
  "tagline": "Your tagline here",
  "description": "What your company does",
  "services": [
    "Service 1",
    "Service 2",
    "Service 3"
  ],
  "contact": {
    "email": "contact@yourcompany.com",
    "phone": "+1234567890"
  }
}
```

### 5. Configure Scraper Sources

Edit [src/config/sources.config.json](src/config/sources.config.json):

```json
{
  "sources": {
    "kuwaitlocal": {
      "enabled": true,
      "categories": ["technology", "business", "marketing"],
      "max_companies": 100
    },
    "yellowpageskuwait": {
      "enabled": true,
      "categories": ["construction", "trade"],
      "max_companies": 150
    }
  }
}
```

### 6. Initialize Database

```bash
npm run init-db
```

This creates:
- `data/leads.db` with all required tables
- Runs migrations from `migrations/` folder
- Sets up indexes for performance

---

## Usage Guide

### NPM Scripts Available

```bash
# === System Management ===
npm start                    # Start main application
npm run init-db              # Initialize database
npm run db:status            # Check database status
npm run db:reset             # Reset database (CAUTION!)
npm run config:status        # Check configuration status
npm run config:validate      # Validate configuration

# === Ollama AI ===
npm run ollama:status        # Check Ollama service
npm run ollama:start         # Start Ollama service

# === Scraping ===
npm run scrape               # Run all enabled scrapers
npm run kuwaitlocal          # Run KuwaitLocal scraper only
npm run yellowpageskuwait    # Run YellowPages Kuwait only
npm run yellouae             # Run Yello UAE only
npm run yellowpagesuae       # Run YellowPages UAE only
npm run gcc                  # Run all GCC region scrapers

# === Email Operations ===
npm run send                 # Send queued emails
npm run sequences:generate   # Generate AI sequences for leads

# === Monitoring & Reports ===
npm run progress             # Show today's scraping progress
npm run summary              # Show system summary
npm run stats                # Show database statistics
npm run check:replies        # Check for new replies
npm run test:services        # Test all services

# === Data Operations ===
npm run export               # Export leads to file
npm run backup               # Create database backup
```

### Daily Operations Workflow

```bash
# === Morning Checklist ===

# 1. Check Ollama is running
npm run ollama:status

# 2. Check database status
npm run db:status

# 3. Run scrapers to collect new leads
npm run scrape

# 4. Check scraping progress
npm run progress

# 5. Generate AI sequences for new leads
npm run sequences:generate

# 6. Launch campaigns (if not already running)
node src/orchestration/campaignLauncher.js

# 7. Check for replies
npm run check:replies

# === End of Day ===

# Review stats
npm run summary

# Create backup
npm run backup
```

---

## Scrapers

### Email Scrapers

Located in [src/scrapers/email/](src/scrapers/email/)

| Scraper | Source | Region |
|---------|--------|--------|
| europagesUK | Europages UK | UK/Europe |
| yelpusa | Yelp USA | USA |
| yellowpagesusa | YellowPages USA | USA |
| manta | Manta | USA |
| hotfrog | Hotfrog | Global |
| bbb | Better Business Bureau | USA |
| kompass | Kompass | Global |
| paginasamarillas | PaginasAmarillas | Argentina |
| pagesjaunes | PagesJaunes | France |

### WhatsApp Scrapers

Located in [src/scrapers/whatsapp/](src/scrapers/whatsapp/)

#### GCC Region (Kuwait, UAE, Qatar, Bahrain, Oman, Saudi)

| Scraper | File | Country |
|---------|------|---------|
| KuwaitLocal | kuwaitLocal.js | Kuwait |
| YellowPages Kuwait | yellowPagesKuwait.js | Kuwait |
| Yello UAE | yellowUAE.js | UAE |
| YellowPages UAE | yellowPagesUAE.js | UAE |
| YellowPages Qatar | yellowPagesQatar.js | Qatar |
| QatarYP | qatarYP.js | Qatar |
| YellowPages Bahrain | yellowPagesBahrain.js | Bahrain |
| ArabLocal Saudi | arabLocalSaudi.js | Saudi |
| ArabLocal UAE | arabLocalUAE.js | UAE |
| OmanYP | omanYP.js | Oman |

### Running Specific Scrapers

```bash
# Single source
node run.js --source kuwaitlocal

# All GCC sources
node run.js --region GCC

# With custom category
node run.js --source yellouae --category "construction"

# With limit
node run.js --source kuwaitlocal --limit 50
```

### Scraper Features

- **Anti-detection:** Random delays, user-agent rotation
- **Checkpoint system:** Resume from where you left off
- **Parallel execution:** Run multiple scrapers simultaneously
- **Duplicate prevention:** URL and email deduplication
- **Rate limiting:** Configurable delays between requests

---

## Email & WhatsApp

### Email System

**Flow:**
```
Lead Scraped → AI Sequence Generated → Instantly Campaign → Email Sent → Reply Detected
```

**Configuration:** [src/config/mailboxes.json](src/config/mailboxes.json)

**Key Features:**
- 8 mailbox rotation (round-robin)
- 500 emails/day capacity
- 7-step automated sequences
- Open/click tracking
- Automatic reply handling

### WhatsApp System

**Flow:**
```
Lead Scraped → Stored in whatsapp_leads → Manual Outreach
```

**Note:** WhatsApp outreach is manual. Numbers are scraped and stored, but you must send messages manually through WhatsApp Business/Web.

**Data Stored:**
- Phone numbers
- Company information
- Category
- Source

### Email Sequence Structure

| Step | Day | Purpose | Subject Style |
|------|-----|---------|---------------|
| 1 | 0 | Initial Outreach | 3-7 words, <40 chars |
| 2 | 4 | Value Add | Different benefit |
| 3 | 8 | Insight/Education | Industry insight |
| 4 | 12 | Soft Check-in | Acknowledge busy |
| 5 | 16 | Case Study | Success story |
| 6 | 20 | New Perspective | Different angle |
| 7 | 24 | Break-up | Professional closing |

**Email Rules:**
- Subject: 3-7 words, under 40 characters
- Body: 80-150 words max
- No emojis in subject
- Plain text format
- Professional but conversational
- One clear CTA

---

## Configuration

### Environment Variables (.env)

```env
# =============================================================================
# Outreach Automation System - Environment Configuration
# =============================================================================

# -----------------------------------------------------------------------------
# Database
# -----------------------------------------------------------------------------
DB_PATH=./data/leads.db

# -----------------------------------------------------------------------------
# Ollama Configuration
# -----------------------------------------------------------------------------
OLLAMA_HOST=http://localhost:11434
OLLAMA_PORT=11434
OLLAMA_MODEL=sales-expert
OLLAMA_AUTOSTART=true

# -----------------------------------------------------------------------------
# NeverBounce (Email Validation - Optional)
# -----------------------------------------------------------------------------
NEVERBOUNCE_API_KEY=your_neverbounce_api_key_here
NEVERBOUNCE_ENABLED=true

# -----------------------------------------------------------------------------
# Instantly.ai (Email Sending)
# -----------------------------------------------------------------------------
INSTANTLY_API_KEY=your_instantly_api_key_here

# -----------------------------------------------------------------------------
# Supabase (Webhook for replies)
# -----------------------------------------------------------------------------
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your_supabase_anon_key_here

# -----------------------------------------------------------------------------
# Google Sheets (Optional - for export)
# -----------------------------------------------------------------------------
GOOGLE_SHEETS_CREDENTIALS=./config/google-sheets-credentials.json
GOOGLE_SPREADSHEET_ID=your_spreadsheet_id_here

# -----------------------------------------------------------------------------
# Scraper Configuration
# -----------------------------------------------------------------------------
MAX_PARALLEL_SCRAPERS=3
SCRAPER_DELAY_MIN=2000
SCRAPER_DELAY_MAX=5000
HEADLESS=true

# -----------------------------------------------------------------------------
# Email Sending Configuration
# -----------------------------------------------------------------------------
EMAIL_BATCH_SIZE=50
EMAIL_SEND_DELAY=1000
MAX_EMAIL_RETRY=3
DAILY_SEND_LIMIT=560

# -----------------------------------------------------------------------------
# Logging
# -----------------------------------------------------------------------------
LOG_LEVEL=info
LOG_FILE=./logs/outreach.log

# -----------------------------------------------------------------------------
# Development
# -----------------------------------------------------------------------------
DEBUG=false
NODE_ENV=development
```

### Key Config Files

| File | Purpose |
|------|---------|
| [src/config/company.json](src/config/company.json) | Your company info for AI emails |
| [src/config/mailboxes.json](src/config/mailboxes.json) | Email sending configuration |
| [src/config/sequences.json](src/config/sequences.json) | Default email templates |
| [src/config/dailyTargets.json](src/config/dailyTargets.json) | Daily scraping goals |
| [src/config/sources.config.json](src/config/sources.config.json) | Scraper settings |
| [src/config/master_ICP.json](src/config/master_ICP.json) | Ideal customer profile |

---

## Database Schema

### Main Tables

#### email_leads
```sql
CREATE TABLE email_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  category TEXT,
  website TEXT,
  phone TEXT,
  country TEXT,
  source TEXT,
  validation_status TEXT DEFAULT 'unknown',  -- valid, invalid, unknown
  status TEXT DEFAULT 'new',                 -- new, active, replied, rejected
  campaign_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

  -- 7-step sequence storage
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

  -- AI metadata
  is_ai_generated INTEGER DEFAULT 0,
  sequence_model TEXT,
  sequence_generated_at DATETIME
);
```

#### whatsapp_leads
```sql
CREATE TABLE whatsapp_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  category TEXT,
  website TEXT,
  country TEXT,
  source TEXT,
  status TEXT DEFAULT 'new',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

#### email_campaigns
```sql
CREATE TABLE email_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instantly_campaign_id TEXT UNIQUE,
  lead_id INTEGER,
  name TEXT,
  status TEXT,  -- draft, active, paused, completed
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (lead_id) REFERENCES email_leads(id)
);
```

### Useful SQL Queries

```sql
-- Total leads by status
SELECT status, COUNT(*) FROM email_leads GROUP BY status;

-- New leads needing sequences
SELECT COUNT(*) FROM email_leads WHERE status = 'new' AND sequence_step1_body IS NULL;

-- AI-generated vs template sequences
SELECT is_ai_generated, COUNT(*) FROM email_leads GROUP BY is_ai_generated;

-- Recent replies
SELECT * FROM email_leads WHERE status = 'replied' ORDER BY updated_at DESC LIMIT 20;

-- Campaigns by date
SELECT DATE(created_at) as date, COUNT(*) as campaigns
FROM email_campaigns
GROUP BY DATE(created_at)
ORDER BY date DESC;

-- Leads by category
SELECT category, COUNT(*) FROM email_leads GROUP BY category ORDER BY COUNT(*) DESC;

-- Leads by source
SELECT source, COUNT(*) FROM email_leads GROUP BY source ORDER BY COUNT(*) DESC;
```

---

## Troubleshooting

### Ollama Issues

**Problem:** Ollama not responding
```bash
# Check if Ollama is running
curl http://localhost:11434/api/tags

# Restart Ollama
killall ollama
ollama serve

# Verify model is available
ollama list
```

### Database Issues

**Problem:** Database locked or corrupted
```bash
# Reinitialize database (WARNING: Deletes data)
rm data/leads.db
npm run init-db

# Check database integrity
sqlite3 data/leads.db "PRAGMA integrity_check;"
```

### Scraper Issues

**Problem:** Scraper hangs or crashes
```bash
# Check scraper logs
tail -f logs/outreach.log

# Run with headless=false for debugging
HEADLESS=false npm run scrape

# Reduce parallel scrapers
MAX_PARALLEL_SCRAPERS=1 npm run scrape
```

### Email Sending Issues

**Problem:** Emails not sending
```bash
# Test Instantly service
node -e "require('./src/services').testInstantly()"

# Check mailboxes configuration
npm run config:status

# Check send logs
sqlite3 data/leads.db "SELECT * FROM send_logs ORDER BY created_at DESC LIMIT 10"
```

### Webhook Issues

**Problem:** Replies not detected
```bash
# Test webhook endpoint
curl -X POST https://your-project.supabase.co/functions/v1/instantly-webhook \
  -H "Content-Type: application/json" \
  -d '{"test": true}'

# Check Supabase logs in dashboard

# Manually check for replies
npm run check:replies
```

---

## License

ISC

---

## Support

For issues and questions:
1. Check the troubleshooting section above
2. Review the documentation files in the project root
3. Check logs in `logs/outreach.log`
